// SPDX-License-Identifier: AGPL-3.0-only
// The copy of a part anyone can open (src/sendcopy.js, src/copymesh.js, public/copyview.js; ROADMAP.md D9): the part
// split fine enough for its readings with nothing coming apart, packed under 10 MB whatever its size, and one page
// that asks for nothing outside itself.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { OcctKernel } from 'occt-wasm'
import { MAX_BYTES, coarser, finer, packCopy } from '../src/copymesh.js'
import { copyPage, sendCopy } from '../src/sendcopy.js'
import { readStepFaces, writeStepFaces } from '../src/stepfaces.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-copy-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

/** A 20 × 10 × 5 box, its corner on the origin, as a STEP. */
const STEP = await (async () => {
  const k = await OcctKernel.init()
  const step = k.exportStep(k.makeBox(20, 10, 5))
  k.releaseAll()
  return step
})()
const BOX = await readStepFaces(STEP)

/** Every side of the triangles by where its ends lie, and how many triangles have it. */
function sides({ positions: P, indices: I }) {
  const at = (i) => [0, 1, 2].map((k) => P[3 * i + k].toFixed(5)).join()
  const n = new Map()
  for (let t = 0; t < I.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const key = [at(I[t + k]), at(I[t + ((k + 1) % 3)])].sort().join(' ')
      n.set(key, (n.get(key) ?? 0) + 1)
    }
  return n
}
const longest = ({ positions: P, indices: I }) => {
  let l = 0
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) l = Math.max(l, Math.hypot(...[0, 1, 2].map((c) => P[3 * I[t + k] + c] - P[3 * I[t + ((k + 1) % 3)] + c])))
  return l
}

test('split for the readings: no side longer than asked, every side still on two triangles, the way each face looks kept', () => {
  const m = finer(BOX, 1, 1e6)
  assert.ok(longest(m) <= 1.0001)
  assert.ok([...sides(m).values()].every((n) => n === 2), 'a side of one triangle is a crack')
  for (let i = 0; i < m.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2]) - 1) < 1e-6)
  // Held at a number of triangles, it is as fine as fits, and as whole.
  const few = finer(BOX, 0.1, 5000)
  assert.ok(few.indices.length / 3 <= 5000 && few.indices.length / 3 > 1500, String(few.indices.length / 3))
  assert.ok([...sides(few).values()].every((n) => n === 2))
})

/** A wavy sheet of n × n squares, 200 mm wide, with a reading on every corner: positive on one half, none on a strip. */
function sheet(n) {
  const positions = new Float32Array(3 * (n + 1) ** 2)
  const normals = new Float32Array(positions.length)
  const readings = new Float32Array(4 * (n + 1) ** 2)
  for (let j = 0, i = 0; j <= n; j++)
    for (let k = 0; k <= n; k++, i++) {
      const [x, y] = [(200 * k) / n, (200 * j) / n]
      positions.set([x, y, 3 * Math.sin(x / 9)], 3 * i)
      normals.set([0, 0, 1], 3 * i)
      readings.set([x, y, positions[3 * i + 2], x < 90 ? 0.4 : x < 110 ? NaN : -0.2], 4 * i)
    }
  const indices = new Uint32Array(6 * n * n)
  for (let j = 0, t = 0; j < n; j++)
    for (let k = 0; k < n; k++) {
      const a = j * (n + 1) + k
      for (const v of [a, a + 1, a + n + 2, a, a + n + 2, a + n + 1]) indices[t++] = v
    }
  return { mesh: { positions, normals, indices, edges: new Float32Array(0) }, readings }
}

test('a part of far more triangles than fit is made coarser, and still fits', () => {
  const { mesh, readings } = sheet(600)
  assert.equal(mesh.indices.length / 3, 720000)
  const less = coarser(mesh, 200000)
  assert.ok(less.indices.length / 3 <= 200000 && less.indices.length / 3 > 60000, String(less.indices.length / 3))
  const got = packCopy(mesh, readings, { T: 0.1 })
  assert.ok(got.bytes.length <= MAX_BYTES, String(got.bytes.length))
  assert.equal(got.bytes.length, 12 * got.about.corners + 12 * got.about.triangles)
})

/** A corner as the view reads it: { at, d (NaN where not read) }. */
const corner = ({ bytes, about }, i) => ({
  at: [0, 1, 2].map((k) => about.min[k] + (bytes.readUInt16LE(12 * i + 2 * k) / 65535) * about.size[k]),
  d: bytes.readInt8(12 * i + 11) ? (bytes.readInt16LE(12 * i + 6) / 32767) * about.dMax : NaN,
})

test('packed: each corner where it was, with the reading on it, and none where the scan was not near', () => {
  const { mesh, readings } = sheet(100)
  const got = packCopy(mesh, readings, { T: 0.1 })
  assert.ok(Math.abs(got.about.dMax - 0.4) < 1e-6)
  let seen = 0
  for (let i = 0; i < got.about.corners; i++) {
    const { at, d } = corner(got, i)
    assert.ok(Math.abs(at[2] - 3 * Math.sin(at[0] / 9)) < 0.05)
    if (at[0] < 88) assert.ok(Math.abs(d - 0.4) < 1e-3)
    else if (at[0] > 92 && at[0] < 108) assert.ok(Number.isNaN(d))
    else if (at[0] > 112) assert.ok(Math.abs(d + 0.2) < 1e-3)
    seen++
  }
  assert.ok(seen > 10000)
  // Without readings the part is packed as it is, plain.
  const plain = packCopy(BOX, null)
  assert.equal(plain.about.range, null)
  assert.equal(plain.about.triangles, 12)
  assert.equal(plain.about.segments, 12)
  assert.ok(Number.isNaN(corner(plain, 0).d))
})

const RESULT = {
  name: 'Lid </script><b>two</b>',
  scanFile: 'lid.stl',
  status: 'not_done',
  finished: '2026-12-24T10:00:00Z',
  tolerance: { T: 0.1, why: 'given' },
  review: { withinT: 97.5, rms: 0.031, p95: 0.08 },
  agent: { model: 'maker/some-model', usage: { turns: 9, costKnown: true, cost: 1.23 } },
  step: { file: 'lid.step' },
  deviationMap: { reference: { count: 4 }, tolerance: 0.1 },
}

test('the page holds everything it shows, and its policy lets it fetch nothing; what was typed stays text', () => {
  const { mesh, readings } = sheet(40)
  const html = copyPage(RESULT, packCopy(mesh, readings), {})
  assert.match(html, /default-src 'none'/)
  const own = html.replace(/id="mesh">[^<]*</, '')
  assert.doesNotMatch(own, /https?:|(?:src|href)="(?!data:)|\bimport\b|fetch\(|XMLHttpRequest/)
  assert.ok(!html.includes('<b>two</b>') && html.includes('&lt;b&gt;two&lt;/b&gt;'))
  assert.match(html, /97\.5 %/)
  assert.match(html, /Not met/)
  // Who modelled it and at what price is the sender's own affair.
  assert.doesNotMatch(html, /some-model|1\.23/)
  // The view's own source came across whole: it parses alone.
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  assert.equal(scripts.length, 1)
  assert.doesNotThrow(() => new vm.Script(scripts[0]))
  // In inches where sizes are shown so, and plain where no readings are kept.
  assert.match(copyPage(RESULT, packCopy(mesh, readings), { sizes: 'in' }), /±0\.0039 in/)
  const plain = copyPage(RESULT, packCopy(BOX, null), {})
  assert.doesNotMatch(plain, /id="colours"|id="legend"/)
  assert.match(plain, /without the deviation’s colours/)
})

/** Banana Scan's readings file: x, y, z, the deviation, and whether it counts. */
function writeReadings(file, rows) {
  const body = Buffer.alloc(17 * rows.length)
  rows.forEach(([x, y, z, d], i) => {
    ;[x, y, z, d ?? 0].forEach((v, k) => body.writeFloatLE(v, 17 * i + 4 * k))
    body.writeUInt8(d === null ? 0 : 1, 17 * i + 16)
  })
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`, 'latin1'), body]))
}

test('made of a finished part’s own files; none for a part with no STEP; the colours left out once their readings are cleared', async () => {
  const dir = path.join(root, 'job')
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const args = { dir, brand: null, readFaces: (a) => writeStepFaces(a) }
  assert.equal(await sendCopy(args), null, 'nothing made yet')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(RESULT))
  assert.equal(await sendCopy(args), null, 'its STEP is gone')
  fs.writeFileSync(path.join(dir, 'out', 'lid.step'), STEP)
  const rows = []
  for (let x = 0.25; x < 20; x += 0.5) for (let y = 0.25; y < 10; y += 0.5) rows.push([x, y, 5, -0.3], [x, y, 0, null])
  writeReadings(path.join(dir, 'deviation-reference.ply'), rows)
  const html = await sendCopy(args)
  assert.match(html, /id="colours"/)
  // The engine has the part's own side positive where the part stands out: turned round, the scan stands outside it.
  assert.match(html, /"dMax":0\.3/)
  assert.ok(html.length < 1e7)
  fs.rmSync(path.join(dir, 'deviation-reference.ply'))
  assert.doesNotMatch(await sendCopy(args), /id="colours"/)
})
