// SPDX-License-Identifier: AGPL-3.0-only
// What of a cleanup's mesh is made up rather than scanned, and the mesh files coloured by it (CLEANUP.md K48).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { madeUpOf, MADE_UP_RGB, SCANNED_RGB } from '../src/cloud/madeup.js'
import { cleanDir, readState, writeState } from '../src/cloud/clean.js'
import { writeCloud } from '../src/cloud/store.js'
import { leaveOut, leftOutOf, leftOutWords, noteLeftOut, onlyScanned } from '../src/cloud/onlyscanned.js'
import { writeMeshAs } from '../src/cloud/files.js'

// A 10 mm box, each side a grid of 1 mm squares (1200 triangles), as a binary STL.
function boxStl(file) {
  const tris = []
  const quad = (a, b, c, d) => tris.push([a, b, c], [a, c, d])
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    const [u0, u1, v0, v1] = [i, i + 1, j, j + 1]
    quad([u0, v0, 0], [u0, v1, 0], [u1, v1, 0], [u1, v0, 0])
    quad([u0, v0, 10], [u1, v0, 10], [u1, v1, 10], [u0, v1, 10])
    quad([u0, 0, v0], [u1, 0, v0], [u1, 0, v1], [u0, 0, v1])
    quad([u0, 10, v0], [u0, 10, v1], [u1, 10, v1], [u1, 10, v0])
    quad([0, u0, v0], [0, u0, v1], [0, u1, v1], [0, u1, v0])
    quad([10, u0, v0], [10, u1, v0], [10, u1, v1], [10, u0, v1])
  }
  const b = Buffer.alloc(84 + 50 * tris.length)
  b.writeUInt32LE(tris.length, 80)
  tris.forEach((t, k) => t.forEach((p, c) => p.forEach((x, a) => b.writeFloatLE(x, 84 + 50 * k + 12 + 12 * c + 4 * a))))
  fs.writeFileSync(file, b)
  return tris
}

// The box scanned at 0.3 mm on every side but the top.
function cloudWithoutTop() {
  const pts = []
  const s = 0.3
  for (let u = 0; u <= 10 + 1e-9; u += s) for (let v = 0; v <= 10 + 1e-9; v += s) {
    pts.push([u, v, 0], [u, 0, v], [u, 10, v], [0, u, v], [10, u, v])
  }
  return { positions: Float32Array.from(pts.flat()), count: pts.length }
}

const withBox = (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'madeup-'))
  try {
    const stl = path.join(dir, 'mesh.stl')
    const tris = boxStl(stl)
    return fn({ dir, stl, tris, marks: madeUpOf(stl, cloudWithoutTop(), { spacing: 0.3 }) })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('the side that was not scanned is made up, the scanned ones are not', () => withBox(({ tris, marks }) => {
  assert.equal(marks.flags.length, tris.length)
  const top = (t) => t.every((p) => p[2] === 10)
  tris.forEach((t, k) => {
    if (!top(t)) assert.equal(marks.flags[k], 0, `triangle ${k} is scanned`)
  })
  // The top's middle is far from every scanned point; its rim lies by the sides' points.
  const middle = tris.findIndex((t) => top(t) && t.every((p) => p[0] >= 4 && p[0] <= 6 && p[1] >= 4 && p[1] <= 6))
  assert.equal(marks.flags[middle], 1)
  const rim = tris.findIndex((t) => top(t) && t.some((p) => p[0] === 0) && t.some((p) => p[1] === 0))
  assert.equal(marks.flags[rim], 0)
  assert.ok(marks.share > 0.03 && marks.share < 1 / 6, `share ${marks.share}`)
  assert.ok(marks.area > 0 && marks.area < 100)
}))

test('with no points the whole mesh is made up', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'madeup-'))
  try {
    const stl = path.join(dir, 'mesh.stl')
    boxStl(stl)
    const m = madeUpOf(stl, { positions: new Float32Array(0), count: 0 }, { spacing: 0.3 })
    assert.equal(m.share, 1)
    assert.ok(m.flags.every((f) => f === 1))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// The PLY's vertices: position and colour (null when it has none).
function readPly(file) {
  const b = fs.readFileSync(file)
  const end = b.indexOf('end_header\n') + 'end_header\n'.length
  const head = b.subarray(0, end).toString('latin1')
  const n = Number(/element vertex (\d+)/.exec(head)[1])
  const coloured = head.includes('property uchar red')
  const size = coloured ? 15 : 12
  const out = []
  for (let i = 0; i < n; i++) {
    const o = end + size * i
    const p = [0, 1, 2].map((a) => b.readFloatLE(o + 4 * a))
    out.push({ p, c: coloured ? [b[o + 12], b[o + 13], b[o + 14]] : null })
  }
  return { head, vertices: out }
}

const at = (vs, x, y, z) => vs.find((v) => v.p[0] === x && v.p[1] === y && v.p[2] === z)

test('the PLY is coloured amber where made up and grey where scanned', () => withBox(({ dir, stl, marks }) => {
  const file = path.join(dir, 'mesh.ply')
  writeMeshAs(stl, file, 'ply', { madeUp: marks.flags })
  const { head, vertices } = readPly(file)
  assert.match(head, /amber where made up/)
  assert.deepEqual(at(vertices, 5, 5, 10).c, MADE_UP_RGB)
  assert.deepEqual(at(vertices, 5, 5, 0).c, SCANNED_RGB)
  // Without the marks, or with marks for another mesh, no colour at all.
  writeMeshAs(stl, file, 'ply')
  assert.equal(readPly(file).vertices[0].c, null)
  writeMeshAs(stl, file, 'ply', { madeUp: marks.flags.subarray(1) })
  assert.equal(readPly(file).vertices[0].c, null)
}))

test('the OBJ carries the colour after each vertex', () => withBox(({ dir, stl, marks }) => {
  const file = path.join(dir, 'mesh.obj')
  writeMeshAs(stl, file, 'obj', { madeUp: marks.flags })
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const v = (x, y, z) => lines.find((l) => l.startsWith(`v ${x} ${y} ${z} `))?.split(' ').slice(4).map(Number)
  assert.deepEqual(v(5, 5, 10), MADE_UP_RGB.map((x) => Number((x / 255).toFixed(3))))
  assert.deepEqual(v(5, 5, 0), SCANNED_RGB.map((x) => Number((x / 255).toFixed(3))))
}))

test('the GLB gets a COLOR_0 that its buffer holds', () => withBox(({ dir, stl, marks }) => {
  const file = path.join(dir, 'mesh.glb')
  const { vertices } = writeMeshAs(stl, file, 'glb', { madeUp: marks.flags })
  const b = fs.readFileSync(file)
  assert.equal(b.readUInt32LE(8), b.length)
  const jsonLen = b.readUInt32LE(12)
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'))
  const binLen = b.readUInt32LE(20 + jsonLen)
  assert.equal(binLen, json.buffers[0].byteLength)
  assert.equal(20 + jsonLen + 8 + binLen, b.length)
  const acc = json.accessors[json.meshes[0].primitives[0].attributes.COLOR_0]
  assert.equal(acc.count, vertices)
  const view = json.bufferViews[acc.bufferView]
  assert.equal(view.byteLength, 12 * vertices)
  assert.equal(view.byteOffset + view.byteLength, binLen)
  const bin = 20 + jsonLen + 8
  const cols = new Float32Array(b.buffer.slice(b.byteOffset + bin + view.byteOffset, b.byteOffset + bin + view.byteOffset + view.byteLength))
  const pos = new Float32Array(b.buffer.slice(b.byteOffset + bin, b.byteOffset + bin + 12 * vertices))
  const idx = (x, y, z) => [...Array(vertices).keys()].find((i) => pos[3 * i] === x && pos[3 * i + 1] === y && pos[3 * i + 2] === z)
  const top = idx(5, 5, 10)
  const bottom = idx(5, 5, 0)
  // Linear: amber's red near 0.89, its blue small; the grey all near 0.5–0.6.
  assert.ok(cols[3 * top] > 0.85 && cols[3 * top + 2] < 0.05)
  assert.ok(cols[3 * bottom] > 0.5 && cols[3 * bottom] < 0.65)
}))

test('a coloured scan: each vertex takes its nearest point’s colour, made up still amber (CLEANUP.md K53)', () => withBox(({ dir, stl, marks }) => {
  const cloud = cloudWithoutTop()
  // The bottom red, the sides blue.
  cloud.colors = new Uint8Array(3 * cloud.count)
  for (let i = 0; i < cloud.count; i++) cloud.colors.set(cloud.positions[3 * i + 2] === 0 ? [200, 30, 30] : [30, 30, 200], 3 * i)
  const file = path.join(dir, 'mesh.ply')
  writeMeshAs(stl, file, 'ply', { madeUp: marks.flags, colours: { cloud, reach: marks.reach } })
  const { head, vertices } = readPly(file)
  assert.match(head, /the points' colours, amber where made up/)
  assert.deepEqual(at(vertices, 5, 5, 0).c, [200, 30, 30])
  assert.deepEqual(at(vertices, 10, 5, 5).c, [30, 30, 200])
  assert.deepEqual(at(vertices, 5, 5, 10).c, MADE_UP_RGB)
  // A cloud with no colours: as before, grey and amber.
  writeMeshAs(stl, file, 'ply', { madeUp: marks.flags, colours: { cloud: cloudWithoutTop(), reach: marks.reach } })
  assert.deepEqual(at(readPly(file).vertices, 5, 5, 0).c, SCANNED_RGB)
}))

// The same box's points with the way each faces.
function facing(cloud) {
  const N = new Float32Array(3 * cloud.count)
  for (let i = 0; i < cloud.count; i++) {
    const [x, y, z] = cloud.positions.subarray(3 * i, 3 * i + 3)
    const n = z === 0 ? [0, 0, -1] : y === 0 ? [0, -1, 0] : y === 10 ? [0, 1, 0] : x === 0 ? [-1, 0, 0] : [1, 0, 0]
    N.set(n, 3 * i)
  }
  return { ...cloud, normals: N }
}

test('the part is modelled from the mesh without its made-up side: left open to the last points', () => withBox(({ dir, stl, tris }) => {
  const out = path.join(dir, 'part.stl')
  const top = (t) => t.every((p) => p[2] === 10)
  // Which way the points face known: the whole of the top goes, its rim beside the sides' points too.
  const left = leaveOut({ from: stl, out, cloud: facing(cloudWithoutTop()) })
  assert.deepEqual(left, { triangles: 200, area: 100, share: 0.1667 })
  const b = fs.readFileSync(out)
  const kept = tris.filter((t) => !top(t))
  assert.equal(b.readUInt32LE(80), kept.length)
  kept.forEach((t, k) => assert.equal(b.readFloatLE(84 + 50 * k + 12), t[0][0]))
  fs.rmSync(out)
  // Not known: what lies off the points goes, then its rim ring by ring, and nothing of the sides.
  const cloud = cloudWithoutTop()
  assert.equal(leaveOut({ from: stl, out, cloud }).triangles, 200)
  fs.rmSync(out)
  // Points of another place, or none: as it is, and nothing is written.
  assert.equal(leaveOut({ from: stl, out, cloud: { ...cloud, positions: cloud.positions.map((x) => x + 50) } }), null)
  assert.equal(leaveOut({ from: stl, out, cloud: { positions: new Float32Array(0), count: 0 } }), null)
  assert.ok(!fs.existsSync(out))
}))

test('a cleanup: what the person made on purpose is no guess, nor is a scan’s own triangles', () => withBox(({ dir, stl }) => {
  const ask = () => onlyScanned({ jobDir: dir, stl, out: path.join(dir, 'part.stl') })
  const mesh = (m) => {
    const s = readState(dir)
    writeState(dir, { ...s, mesh: { ...s.mesh, ...m } })
  }
  fs.mkdirSync(cleanDir(dir), { recursive: true })
  mesh({ method: 'closed', steps: [] })
  assert.equal(ask(), null, 'no cleaned points kept')
  writeCloud(path.join(cleanDir(dir), 'result.s2cc'), facing(cloudWithoutTop()))
  assert.equal(ask().triangles, 200)
  mesh({ steps: [{ id: 'a', op: 'smooth', params: {}, enabled: true }] })
  assert.equal(ask().triangles, 200)
  mesh({ steps: [{ id: 'b', op: 'mirror', params: {}, enabled: true }] })
  assert.equal(ask(), null)
  mesh({ steps: [{ id: 'b', op: 'mirror', params: {}, enabled: false }] })
  assert.equal(ask().triangles, 200)
  // The other side brought across a mirror plane (K91): asked for, so it stays; none brought, and the top is a guess again.
  mesh({ steps: [], current: { otherSide: { point: [5, 5, 5], normal: [0, 0, 1], points: 100 } } })
  assert.equal(ask(), null)
  mesh({ current: { otherSide: { point: [5, 5, 5], normal: [0, 0, 1], points: 0 } } })
  assert.equal(ask().triangles, 200)
  for (const method of ['scan', 'open']) {
    mesh({ method, steps: [] })
    assert.equal(ask(), null, method)
  }
}))

test('what was left out is said in the part’s report, for the scan it was left out of alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'madeup-'))
  try {
    assert.equal(leftOutOf(dir, 'x.stl'), null)
    noteLeftOut(dir, 'x.stl', { triangles: 10, area: 1200, share: 0.123 })
    assert.equal(leftOutOf(dir, path.join('input', 'y.stl')), null)
    const n = leftOutOf(dir, path.join('input', 'x.stl'))
    assert.match(leftOutWords(n).step, /1,200 mm², 12\.3 % of its mesh/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
