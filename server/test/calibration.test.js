// SPDX-License-Identifier: AGPL-3.0-only
// The scanner calibration: the printed part, its scan read back to the scanner's error, and the scan file corrected.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BALLS, partStl, part3mfEntries, partTriangles } from '../src/calpart.js'
import { appliedCalibration, calibrationStep, checkReadings, keptCalibrations, matchBalls, measureCalibration, solveCalibration } from '../src/calibration.js'
import { scanPoints, stretchCloud, stretchScan, unzip } from '../src/scanfile.js'
import { checkStl, readStl } from '../src/verify.js'
import { zipFiles } from '../src/zip.js'
import { frameOf, toFile, toRun } from '../src/hints.js'
import { caliperReferences } from '../src/caliper.js'
import { Settings } from '../src/settings.js'
import { JobStore } from '../src/jobs.js'
import { renderReport } from '../src/report.js'
import { renderInspection } from '../src/inspection.js'

const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} ≉ ${b} (±${e})`)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-cal-'))
test.after(() => fs.rmSync(dir, { recursive: true, force: true }))

/** A repeatable random number, 0 to 1, and one scattered about 0. */
function randoms(seed) {
  let s = seed
  const u = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return (s + 0.5) / 4294967296
  }
  return { u, g: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) }
}

/** A turn about an axis, degrees. */
function turn(axis, deg) {
  const l = Math.hypot(...axis)
  const [x, y, z] = axis.map((v) => v / l)
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const t = 1 - c
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]]
}

/**
 * The calibration part as a scanner gives it: printed (stretched by the
 * printer), laid turned and moved, read by a scanner that scales each file
 * axis, the surface proud and noisy, the underside unseen.
 */
function scanOf({ printer = [1, 1, 1], scanner = [1, 1, 1], R = turn([0, 0, 1], 0), at = [10, -20, 30], noise = 0.02, proud = 0.05, per = 1.2, seed = 7 } = {}) {
  const { u, g } = randoms(seed)
  const out = []
  for (const t of partTriangles()) {
    const [a, b, c] = [0, 3, 6].map((o) => t.slice(o, o + 3))
    const e = b.map((v, i) => v - a[i])
    const f = c.map((v, i) => v - a[i])
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    const area = Math.hypot(...n) / 2
    const unit = n.map((v) => v / (2 * area))
    if (unit[2] < -0.99) continue
    const want = area * per
    let k = Math.floor(want) + (u() < want % 1 ? 1 : 0)
    while (k-- > 0) {
      let [p, q] = [u(), u()]
      if (p + q > 1) [p, q] = [1 - p, 1 - q]
      const d = proud + noise * g()
      const on = a.map((v, i) => (v + p * e[i] + q * f[i]) * printer[i] + unit[i] * d)
      for (let i = 0; i < 3; i++) out.push((R[i][0] * on[0] + R[i][1] * on[1] + R[i][2] * on[2] + at[i]) * scanner[i])
    }
  }
  return Float64Array.from(out)
}

/** What the calipers read on a part printed so, its walls fatter by `fat` and the first layer squashed. */
const readingsOf = ([x, y, z] = [1, 1, 1], fat = 0.12) => ({ x: 126 * x + fat, wx: 16 * x + fat, y: 106 * y + fat, wy: 16 * y + fat, z: 78 * z - 0.15, t: 8 * z - 0.15 })
const stretchOf = (r) => r.axes.factors.map((f) => 1 / f)
const long = (k) => BALLS.map((c, drawn) => ({ drawn, c: c.map((v, i) => v * k[i]) }))

test('the part is one closed solid, in the STL and the 3MF alike', () => {
  const file = path.join(dir, 'part.stl')
  fs.writeFileSync(file, partStl())
  const c = checkStl(file)
  assert.equal(c.manifold, true, JSON.stringify(c))
  const tris = readStl(partStl())
  for (const [k, size] of [126, 106, 78].entries()) {
    const all = tris.flatMap((t) => [t[k], t[k + 3], t[k + 6]])
    near(Math.max(...all) - Math.min(...all), size, 1e-4)
  }
  const zip = zipFiles(part3mfEntries())
  assert.deepEqual(unzip(zip).map((e) => e.name), part3mfEntries().map((e) => e.name))
  const f3 = path.join(dir, 'part.3mf')
  fs.writeFileSync(f3, zip)
  const n = scanPoints(f3).length / 3
  assert.ok(n > 1000 && n < tris.length, `${n} vertices shared by ${tris.length} triangles`)
})

test('the balls lie so that only one way of laying the part fits them', () => {
  const balls = BALLS.map((c) => ({ c }))
  assert.deepEqual(matchBalls(balls).map((p) => p.drawn), BALLS.map((_, i) => i))
  const mirrored = matchBalls(BALLS.map(([x, y, z]) => ({ c: [-x, y, z] })))
  assert.ok(mirrored.length < 5, `${mirrored.length} of a mirrored part matched`)
  // Round things that are not the part's among them, and one ball not scanned.
  const extra = matchBalls([{ c: [20, 20, 90] }, ...balls.slice(1), { c: [-80, 30, 5] }])
  assert.deepEqual(extra.map((p) => p.drawn), [1, 2, 3, 4, 5, 6])
})

test('a scanner 0.3 % long along X: found along X alone, whatever the printer did', () => {
  for (const [seed, printer] of [[7, [1, 1, 1]], [8, [0.996, 1.002, 0.994]]]) {
    const r = measureCalibration(scanOf({ printer, scanner: [1.003, 1, 1], R: turn([0, 0, 1], 3), seed }), readingsOf(printer))
    assert.equal(r.apply, 'axes', JSON.stringify(r))
    assert.equal(r.why, 'differ')
    assert.equal(r.balls, 7)
    stretchOf(r).forEach((s, i) => near(s, [1.003, 1, 1][i], 0.0005, 'xyz'[i]))
    assert.ok(r.axes.u.every((u) => u > 0.0001 && u < 0.002), `uncertainties ${r.axes.u}`)
  }
})

test('the part laid on its side: the error is found along the file’s axis, not the part’s', () => {
  // Turned 90° about Y: the part's height lies along the file's X.
  const r = measureCalibration(scanOf({ scanner: [1.003, 1, 1], R: turn([0, 1, 0], 90) }), readingsOf())
  assert.equal(r.apply, 'axes')
  near(stretchOf(r)[0], 1.003, 0.0006)
  near(stretchOf(r)[1], 1, 0.0005)
})

test('a scanner long in every direction: one scale, however the part lies', () => {
  for (const R of [turn([0, 0, 1], 0), turn([1, 2, 3], 137)]) {
    const r = measureCalibration(scanOf({ scanner: [1.003, 1.003, 1.003], R, seed: 11 }), readingsOf())
    assert.equal(r.apply, 'uniform')
    assert.equal(r.why, 'same')
    near(1 / r.uniform.factor, 1.003, 0.0004)
    assert.ok(r.uniform.u < 0.0008 && r.measurable, JSON.stringify(r.uniform))
  }
})

test('axes that differ, the part laid askew: one scale, and why', () => {
  const r = measureCalibration(scanOf({ scanner: [1.004, 1, 1], R: turn([0, 0, 1], 30) }), readingsOf())
  assert.equal(r.apply, 'uniform')
  assert.equal(r.why, 'turned')
  assert.equal(r.canAxes, false)
})

test('a true scanner: nothing beyond the reading’s own uncertainty', () => {
  const r = measureCalibration(scanOf({ seed: 21 }), readingsOf())
  assert.equal(r.apply, 'uniform')
  assert.equal(r.measurable, false, JSON.stringify(r.uniform))
})

test('the uncertainty holds the truth, with the calipers and the balls scattered', () => {
  const { g } = randoms(99)
  let held = 0
  for (let i = 0; i < 40; i++) {
    const pairs = BALLS.map((b, drawn) => ({ drawn, c: b.map((v) => v * 1.002 + 0.01 * g()) }))
    const readings = Object.fromEntries(Object.entries(readingsOf()).map(([k, v]) => [k, v + 0.02 * g()]))
    const r = solveCalibration(pairs, readings)
    if (Math.abs(1 / r.uniform.factor - 1.002) <= r.uniform.u) held++
  }
  assert.ok(held >= 34, `${held} of 40 within the 95 % given`)
})

test('what cannot be right is refused, said plainly', () => {
  const ok = readingsOf()
  assert.throws(() => checkReadings({ ...ok, y: '' }), /Type what the calipers read for Y/)
  assert.throws(() => checkReadings({ ...ok, x: 162 }), /X reads 162 mm, and is 126 mm as drawn/)
  assert.throws(() => checkReadings({ ...ok, wx: 16.9, x: 122.5 }), /more than 3 %/)
  assert.equal(checkReadings({ ...ok, x: '126,12' }).x, 126.12)
  const cloud = Float64Array.from({ length: 30000 }, (_, i) => ((i * 7919) % 1000) / 10)
  assert.throws(() => measureCalibration(cloud, ok), /Only \d of the part's 7 balls/)
  assert.throws(() => solveCalibration(long([25.4, 25.4, 25.4]), ok), /file's units/)
  // A ball knocked: the balls no longer lie as one part's do.
  const bent = long([1, 1, 1])
  bent[2].c = [bent[2].c[0] + 3, bent[2].c[1], bent[2].c[2] - 2]
  assert.throws(() => solveCalibration(bent, ok), /mm off where the readings put them/)
})

const K = [0.997, 1, 1.002]
const PTS = [[1, 2, 3], [40, 2, 3], [1, 50, 3], [1, 2, 60]]
const FACES = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]
const write = (name, data) => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, data)
  return f
}
const stretched = (name, data) => {
  const src = write(name, data)
  const dst = path.join(dir, 'out', name)
  stretchScan(src, dst, K)
  return { src, dst, bytes: fs.readFileSync(dst) }
}

test('an STL and an OBJ written again, each axis scaled, the rest as it was', () => {
  const bin = Buffer.alloc(84 + 50 * FACES.length)
  bin.write('a scan in mm', 0)
  bin.writeUInt32LE(FACES.length, 80)
  FACES.forEach((f, i) => f.forEach((v, j) => PTS[v].forEach((x, a) => bin.writeFloatLE(x, 96 + 50 * i + 12 * j + 4 * a))))
  const facet = (f) => `facet normal 0 0 1\n outer loop\n${f.map((v) => `  vertex ${PTS[v].join(' ')}`).join('\n')}\n endloop\nendfacet`
  const ascii = `solid s\n${FACES.map(facet).join('\n')}\nendsolid s\n`
  const want = (list) => list.flatMap((i) => PTS[i].map((v, a) => v * K[a]))
  const b = stretched('b.stl', bin)
  want(FACES.flat()).forEach((v, i) => near(scanPoints(b.dst)[i], v, 1e-5))
  assert.ok(b.bytes.subarray(0, 84).equals(bin.subarray(0, 84)) && b.bytes.length === bin.length)
  const a = stretched('a.stl', ascii)
  want(FACES.flat()).forEach((v, i) => near(scanPoints(a.dst)[i], v, 1e-9))
  const obj = `# a scan\nmtllib a.mtl\r\n${PTS.map((p) => `v ${p.join(' ')} 0.1 0.2 0.3`).join('\n')}\nvn 0 0 1\nf 1 3 2\n`
  const o = stretched('o.obj', obj)
  want([0, 1, 2, 3]).forEach((v, i) => near(scanPoints(o.dst)[i], v, 1e-9))
  assert.match(o.bytes.toString(), /^# a scan\nmtllib a\.mtl\r\nv 0\.997 2 3\.006 0\.1 0\.2 0\.3\n[\s\S]*\nvn 0 0 1\nf 1 3 2\n$/)
  assert.throws(() => stretchScan(write('s.step', 'ISO-10303-21;'), path.join(dir, 'out', 's.step'), K), /STEP cannot be scaled/)
})

test('a PLY, text or binary, written again: its points scaled, colours and faces as they were', () => {
  const head = (format, type) => `ply\nformat ${format} 1.0\nelement vertex ${PTS.length}\nproperty uchar red\nproperty ${type} x\nproperty ${type} y\nproperty ${type} z\nelement face ${FACES.length}\nproperty list uchar int vertex_indices\nend_header\n`
  const text = stretched('a.ply', `${head('ascii', 'float')}${PTS.map((p) => `9 ${p.join(' ')}`).join('\n')}\n${FACES.map((f) => `3 ${f.join(' ')}`).join('\n')}\n`)
  assert.match(text.bytes.toString(), /end_header\n9 0\.997 2 3\.006\n9 39\.88 2 3\.006\n[\s\S]*\n3 0 2 1\n/)
  for (const [name, format, type, w, r] of [
    ['l.ply', 'binary_little_endian', 'float', 'writeFloatLE', 'readFloatLE'],
    ['d.ply', 'binary_little_endian', 'double', 'writeDoubleLE', 'readDoubleLE'],
    ['e.ply', 'binary_big_endian', 'float', 'writeFloatBE', 'readFloatBE'],
  ]) {
    const size = type === 'double' ? 8 : 4
    const stride = 1 + 3 * size
    const v = Buffer.alloc(PTS.length * stride)
    PTS.forEach((p, i) => {
      v[i * stride] = 9
      p.forEach((x, a) => v[w](x, i * stride + 1 + a * size))
    })
    const faces = Buffer.alloc(FACES.length * 13, 3)
    const { bytes } = stretched(name, Buffer.concat([Buffer.from(head(format, type)), v, faces]))
    const at = bytes.indexOf('end_header\n') + 11
    PTS.forEach((p, i) => {
      assert.equal(bytes[at + i * stride], 9)
      p.forEach((x, a) => near(bytes[r](at + i * stride + 1 + a * size), x * K[a], 1e-5, name))
    })
    assert.ok(bytes.subarray(at + v.length).equals(faces))
  }
})

test('a 3MF written again, unless parts are turned inside it; a point cloud in memory, its normals with it', () => {
  const { src, dst } = stretched('m.3mf', zipFiles(part3mfEntries()))
  const [a, b] = [scanPoints(src), scanPoints(dst)]
  assert.equal(a.length, b.length)
  a.forEach((v, i) => near(b[i], v * K[i % 3], 1e-9, '3mf'))
  const turned = part3mfEntries().map((e) => ({ ...e, data: Buffer.from(e.data.toString().replace('<item objectid="1"/>', '<item objectid="1" transform="0 1 0 -1 0 0 0 0 1 0 0 0"/>')) }))
  assert.throws(() => stretched('t.3mf', zipFiles(turned)), /turned or moved/)
  const cloud = { positions: new Float32Array([1, 2, 3]), normals: new Float32Array([Math.SQRT1_2, 0, Math.SQRT1_2]), count: 1, spacing: 0.2, radii: new Float32Array([0.3]) }
  stretchCloud(cloud, K)
  assert.ok(!cloud.spacing && !cloud.radii, 'how far apart its points were is so no more')
  cloud.positions.forEach((v, i) => near(v, (i + 1) * K[i], 1e-6))
  near(Math.hypot(...cloud.normals), 1, 1e-6)
  assert.ok(cloud.normals[0] > cloud.normals[2], 'the normal leans to the axis made shorter')
})

test('the frame carries the correction: hints and caliper readings stay on their spots', () => {
  const f = frameOf({ appliedAlignment: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [5, -3, 2] } }, 25.4, K)
  const q = [1, 2, 3]
  toFile(toRun(q, f), f).forEach((v, i) => near(v, q[i], 1e-12))
  // An inch along the file's X, turned to the run's Y, is 25.4 × 0.997 mm.
  near(toRun([1, 0, 0], f)[1] - toRun([0, 0, 0], f)[1], 25.4 * 0.997, 1e-9)
  const [ref] = caliperReferences([{ a: [0, 0, 0], b: [1, 0, 0], true: 25 }], 25.4, K)
  near(ref.points[1][0], 25.4 * 0.997, 1e-9)
  // Without one, the frame is as it always was.
  assert.equal('stretch' in frameOf(null, 1), false)
  assert.deepEqual(toFile([1, 2, 3], { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }), [1, 2, 3])
})

test('kept in settings: each whole and dated, found by its id; a damaged one dropped; reset keeps them', () => {
  const r = solveCalibration(long([1.003, 1, 1]), readingsOf())
  const file = path.join(dir, 'settings.json')
  const s = new Settings(file)
  assert.deepEqual(s.get().calibration, { use: '', list: [] })
  s.update({ calibration: { use: 'cal-1', list: [{ ...r, id: 'cal-1', name: 'MetroY', created: '2026-11-23T10:00:00.000Z' }, { id: 'cal-2', name: 'no factor' }, { ...r, id: 'cal-1', name: 'twice' }, { ...r, id: 'none', name: 'reserved' }] } })
  const back = new Settings(file).get().calibration
  assert.equal(back.use, 'cal-1')
  assert.deepEqual(back.list.map((c) => c.name), ['MetroY'])
  assert.equal(back.list[0].apply, 'axes')
  assert.equal(back.list[0].created, '2026-11-23T10:00:00.000Z')
  s.reset()
  assert.equal(s.get().calibration.list.length, 1)
  // Removed while the default: no default left.
  s.update({ calibration: { list: [] } })
  assert.equal(s.get().calibration.use, '')
  assert.equal(keptCalibrations([{ ...r, id: 'a', name: 'x', axes: null, apply: 'axes' }])[0].apply, 'uniform')
  assert.deepEqual(keptCalibrations('no'), [])
})

test('what a run says of it', () => {
  const r = solveCalibration(long([1.003, 1, 1]), readingsOf())
  const [c] = keptCalibrations([{ ...r, id: 'cal-1', name: 'MetroY', created: '2026-11-23T10:00:00.000Z' }])
  const a = appliedCalibration(c)
  assert.match(calibrationStep(a).step, /scanner calibration "MetroY" of 2026-11-23: X ×0\.99701 \(-0\.299 %\), Y ×1\.00000/)
  const one = appliedCalibration({ ...c, apply: 'uniform' }, { calipers: true })
  assert.equal(one.factors.length, 1)
  assert.equal(one.calipers, true)
})

test('a job takes the calibration said, else the one new scans take, else none; a run gets it whole, or hears it is gone', async () => {
  const r = solveCalibration(long([1.003, 1, 1]), readingsOf())
  const settings = new Settings(path.join(dir, 'jobs-settings.json'))
  settings.update({ calibration: { use: 'cal-a', list: ['cal-a', 'cal-b'].map((id) => ({ ...r, id, name: id, created: '2026-11-23T10:00:00.000Z' })) } })
  const specs = []
  const store = new JobStore({ dir: path.join(dir, 'jobs'), engine: {}, settings, runners: { run: async (spec) => (specs.push(spec), { status: 'done', warnings: [], calibration: spec.calibration && appliedCalibration(spec.calibration) }) } })
  const made = [undefined, 'cal-b', 'none', 'not-there'].map((calibration) => store.create({ name: 'part.stl', calibration }))
  assert.deepEqual(made.map((j) => j.calibration), ['cal-a', 'cal-b', null, 'cal-a'])
  const finish = async (id) => {
    fs.writeFileSync(path.join(store.dirOf(id), 'input', 'part.stl'), 'x')
    store.start(id)
    for (let i = 0; i < 200 && ['queued', 'running'].includes(store.get(id).status); i++) await new Promise((ok) => setTimeout(ok, 10))
  }
  await finish(made[1].id)
  assert.equal(specs[0].calibration.name, 'cal-b')
  assert.equal(specs[0].calibrationMissing, false)
  assert.equal(store.get(made[1].id).result.calibration.name, 'cal-b')
  await finish(made[2].id)
  assert.equal(specs[1].calibration, null)
  assert.equal(specs[1].calibrationMissing, false)
  settings.update({ calibration: { list: [] } })
  await finish(made[0].id)
  assert.equal(specs[2].calibration, null)
  assert.equal(specs[2].calibrationMissing, true)
})

test('the report and the inspection report say which calibration, and by how much', () => {
  const r = solveCalibration(long([1.003, 1, 1]), readingsOf())
  const [c] = keptCalibrations([{ ...r, id: 'cal-1', name: 'MetroY <1>', created: '2026-11-23T10:00:00.000Z' }])
  const result = { name: 'bracket', status: 'not_done', scanFile: 'bracket.ply', tolerance: { T: 0.1 }, review: { withinT: 92.5 }, finished: '2026-11-23T10:00:00Z', warnings: [], prep: [], calibration: appliedCalibration(c) }
  assert.match(renderReport(result), /| Scanner calibration | "MetroY <1>" of 2026-11-23 applied to the scan: X ×0.99701 .* uncertainty ±0.d+ % (95 %) |/)
  const html = renderInspection(result, { outDir: dir, base: 'bracket', sections: [], lang: 'en', brand: null })
  assert.match(html, /Scanner calibration “MetroY &lt;1&gt;” of 2026-11-23 applied to the scan: X ×0.99701/)
  result.calibration = appliedCalibration({ ...c, apply: 'uniform' }, { calipers: true })
  assert.match(renderReport(result), /left out: the caliper readings/)
  assert.match(renderInspection(result, { outDir: dir, base: 'bracket', sections: [], lang: 'de', brand: null }), /nicht angewendet/)
})
