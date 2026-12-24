// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan", phase 0 (CLEANUP.md K1, K2, K3, K5): colour and intensity
// kept by every reader, the cleanup's cloud files, selections over every
// point, and a cleanup job's list of steps played on a raw cloud whose truth
// is known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { medianSpacing, readPointCloud, thin, textColumns } from '../src/pointcloud.js'
import { lasFile, e57File } from './cloudfiles.js'
import { concat, pick, readCloud, readHeader, shuffled, writeCloud } from '../src/cloud/store.js'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { CleanJobs, cleanedName, packPoints, runClean } from '../src/cloud/cleanjobs.js'
import { importScans, interleaved, readState, replay } from '../src/cloud/clean.js'
import { LABEL, poseOf, rawCloud, rawPieces, writeCloudPly } from '../bench/rawclouds.js'
import { box, diff, cyl } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-clean-'))
const file = (name, data) => {
  const f = path.join(tmp, name)
  fs.writeFileSync(f, data)
  return f
}
/** The widest of a cloud's extents along x and y. */
const boundsSpan = (P, n) => Math.max(...[0, 1].map((a) => {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, P[3 * i + a])
    hi = Math.max(hi, P[3 * i + a])
  }
  return hi - lo
}))
const grid = (n = 12) => {
  const pts = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) pts.push([i * 0.5, j * 0.5, 0.25 * i])
  return pts
}

// ---------------------------------------------------------------- K2: colour and intensity

test('PLY: colour as bytes, as 16 bits and as fractions; intensity; none where it has none', () => {
  const pts = grid()
  const head = (props) => `ply\nformat ascii 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\n${props}end_header\n`
  const a = readPointCloud(file('c8.ply', head('property uchar red\nproperty uchar green\nproperty uchar blue\nproperty float intensity\n') + pts.map((p, i) => `${p.join(' ')} 200 ${i % 256} 7 ${i / 10}`).join('\n')))
  assert.deepEqual([...a.colors.subarray(0, 6)], [200, 0, 7, 200, 1, 7])
  assert.equal(a.intensity[30], 3)
  const b = readPointCloud(file('c16.ply', head('property ushort red\nproperty ushort green\nproperty ushort blue\n') + pts.map((p) => `${p.join(' ')} 65535 32896 0`).join('\n')))
  assert.deepEqual([...b.colors.subarray(0, 3)], [255, 128, 0])
  const c = readPointCloud(file('cf.ply', head('property float red\nproperty float green\nproperty float blue\n') + pts.map((p) => `${p.join(' ')} 1 0.5 0`).join('\n')))
  assert.deepEqual([...c.colors.subarray(0, 3)], [255, 128, 0])
  // One channel alone is no colour (the reader's old test: a lone uchar red).
  const d = readPointCloud(file('c1.ply', head('property uchar red\n') + pts.map((p) => `${p.join(' ')} 9`).join('\n')))
  assert.equal(d.colors, null)
  assert.equal(d.intensity, null)
  // Binary, with normals between.
  const props = 'property float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nproperty uchar red\nproperty uchar green\nproperty uchar blue\n'
  const body = Buffer.alloc(pts.length * 27)
  pts.forEach((p, i) => {
    p.forEach((v, k) => body.writeFloatLE(v, i * 27 + 4 * k))
    body.writeFloatLE(1, i * 27 + 20)
    body.set([10, 20, 30], i * 27 + 24)
  })
  const e = readPointCloud(file('cb.ply', Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\n${props}end_header\n`), body])))
  assert.deepEqual([...e.colors.subarray(-3)], [10, 20, 30])
  assert.equal(e.normals[2], 1)
})

test('text clouds: the columns after x y z told apart', () => {
  const pts = grid()
  assert.deepEqual(textColumns(pts.map((p) => [...p, 200, 120, 40])), { normals: -1, colors: 3, intensity: -1 })
  assert.deepEqual(textColumns(pts.map((p) => [...p, 0, 0, 1])), { normals: 3, colors: -1, intensity: -1 })
  assert.deepEqual(textColumns(pts.map((p) => [...p, 0, 0, 1, 255, 0, 9])), { normals: 3, colors: 6, intensity: -1 })
  assert.deepEqual(textColumns(pts.map((p, i) => [...p, -1200 + i, 10, 20, 30])), { normals: -1, colors: 4, intensity: 3 })
  assert.deepEqual(textColumns(pts.map((p, i) => [...p, i / 7])), { normals: -1, colors: -1, intensity: 3 })
  assert.deepEqual(textColumns(pts.map((p) => [...p, 0.2, 0.4, 0.6])), { normals: -1, colors: 3, intensity: -1 })
  // A PTS: its count line first, then x y z intensity r g b.
  const pts7 = readPointCloud(file('s.pts', `${pts.length}\n${pts.map((p, i) => `${p.join(' ')} ${i - 50} 1 2 3`).join('\n')}\n`))
  assert.deepEqual([...pts7.colors.subarray(0, 3)], [1, 2, 3])
  assert.equal(pts7.intensity[0], -50)
  const xyzrgb = readPointCloud(file('c.xyz', pts.map((p) => `${p.join(',')},250,5,0`).join('\n')))
  assert.deepEqual([...xyzrgb.colors.subarray(0, 3)], [250, 5, 0])
  assert.equal(xyzrgb.normals, null)
})

test('PTX: intensity and colour; PCD: packed rgb, as a float’s bits and as an integer, and intensity', () => {
  const head = ['3', '1', '0 0 0', '1 0 0', '0 1 0', '0 0 1', '1 0 0 0', '0 1 0 0', '0 0 1 0', '0 0 0 1']
  const many = Array.from({ length: 40 }, (_, k) => k)
  const ptx = readPointCloud(file('a.ptx', [...['120', '1', ...head.slice(2)], ...many.flatMap((k) => [`${k} 1 2 0.5 9 8 7`, `${k} 2 2 0.25 1 2 3`, `${k} 3 2 0.75 4 5 6`])].join('\n')))
  assert.equal(ptx.count, 120)
  assert.deepEqual([...ptx.colors.subarray(0, 6)], [9, 8, 7, 1, 2, 3])
  assert.equal(ptx.intensity[1], 0.25)
  const n = 150
  const bits = (r, g, b) => (r << 16) | (g << 8) | b
  const asFloat = (u) => {
    const dv = new DataView(new ArrayBuffer(4))
    dv.setUint32(0, u)
    return dv.getFloat32(0)
  }
  const ascii = `VERSION .7\nFIELDS x y z rgb intensity\nSIZE 4 4 4 4 4\nTYPE F F F F F\nCOUNT 1 1 1 1 1\nWIDTH ${n}\nHEIGHT 1\nPOINTS ${n}\nDATA ascii\n${Array.from({ length: n }, (_, i) => `${i} 0 0 ${asFloat(bits(250, 100, 5)).toExponential(9)} ${i * 2}`).join('\n')}\n`
  const pa = readPointCloud(file('a.pcd', ascii))
  assert.deepEqual([...pa.colors.subarray(0, 3)], [250, 100, 5])
  assert.equal(pa.intensity[3], 6)
  const rec = Buffer.alloc(n * 16)
  for (let i = 0; i < n; i++) {
    rec.writeFloatLE(i, i * 16)
    rec.writeUInt32LE(bits(1, 2, 3), i * 16 + 12)
  }
  const pb = readPointCloud(file('b.pcd', Buffer.concat([Buffer.from(`FIELDS x y z rgba\nSIZE 4 4 4 4\nTYPE F F F U\nCOUNT 1 1 1 1\nWIDTH ${n}\nHEIGHT 1\nPOINTS ${n}\nDATA binary\n`), rec])))
  assert.deepEqual([...pb.colors.subarray(-3)], [1, 2, 3])
  assert.equal(pb.intensity, null)
})

test('LAS: intensity in every format, colour in those that have it, 16-bit or bytes in 16 bits', () => {
  const pts = grid().map((p) => p.map((v) => v + 1))
  const deep = readPointCloud(file('c.las', lasFile({ format: 2, points: pts, colors: pts.map(() => [65535, 0, 32896]), intensity: pts.map((_, i) => i) })))
  assert.deepEqual([...deep.colors.subarray(0, 3)], [255, 0, 128])
  assert.equal(deep.intensity[10], 10)
  const bytes = readPointCloud(file('b.las', lasFile({ format: 3, points: pts, colors: pts.map(() => [200, 100, 50]) })))
  assert.deepEqual([...bytes.colors.subarray(0, 3)], [200, 100, 50])
  const none = readPointCloud(file('n.las', lasFile({ format: 0, points: pts })))
  assert.equal(none.colors, null)
  assert.ok(none.intensity)
})

test('E57: colour by its range and intensity, kept through each scan', () => {
  const pts = grid().map((p) => p.map((v) => v + 1))
  const f = file('c.e57', e57File({ scans: [{ points: pts, colors: pts.map((_, i) => [i % 256, 128, 255]), intensity: pts.map((_, i) => i / 10) }, { points: pts, colors: pts.map(() => [1, 2, 3]), intensity: pts.map(() => 0.5) }] }))
  const c = readPointCloud(f)
  assert.equal(c.count, pts.length * 2)
  assert.deepEqual([...c.colors.subarray(3, 6)], [1, 128, 255])
  assert.deepEqual([...c.colors.subarray(-3)], [1, 2, 3])
  assert.ok(Math.abs(c.intensity[5] - 0.5) < 1e-6)
  // A scan without colour drops it for the whole cloud rather than leave its points black.
  const g = readPointCloud(file('d.e57', e57File({ scans: [{ points: pts, colors: pts.map(() => [9, 9, 9]) }, { points: pts }] })))
  assert.equal(g.colors, null)
})

test('thinning averages colour and intensity with the points', () => {
  const pts = grid(60)
  const n = pts.length
  const c = thin({ positions: Float32Array.from(pts.flat()), normals: null, colors: new Uint8Array(n * 3).fill(100), intensity: new Float32Array(n).fill(4), count: n }, 900)
  assert.ok(c.count <= 900)
  assert.equal(c.colors.length, c.count * 3)
  assert.equal(c.colors[7], 100)
  assert.equal(c.intensity[c.count - 1], 4)
})

// ---------------------------------------------------------------- the cloud files

test('cleanup cloud files: written and read whole, the first N alone, shuffled, picked and joined', () => {
  const n = 1000
  const cloud = { count: n, positions: Float32Array.from({ length: n * 3 }, (_, i) => i), colors: Uint8Array.from({ length: n * 3 }, (_, i) => i % 256), intensity: Float32Array.from({ length: n }, (_, i) => -i) }
  const f = path.join(tmp, 'a.s2cc')
  writeCloud(f, cloud, { note: 'x' })
  const h = readHeader(f)
  assert.equal(h.count, n)
  assert.equal(h.note, 'x')
  assert.deepEqual(h.bounds.max, [2997, 2998, 2999])
  const all = readCloud(f)
  assert.deepEqual(all.positions, cloud.positions)
  assert.deepEqual(all.intensity, cloud.intensity)
  const some = readCloud(f, { first: 10, only: ['colors'] })
  assert.equal(some.positions, undefined)
  assert.deepEqual([...some.colors], [...cloud.colors.subarray(0, 30)])
  const order = shuffled(n, 3)
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i))
  assert.deepEqual(shuffled(n, 3), order, 'the same seed, the same order')
  const mixed = pick(cloud, { order })
  assert.equal(mixed.positions[0], cloud.positions[order[0] * 3])
  assert.equal(mixed.intensity[5], -order[5])
  const kept = pick(cloud, { mask: Uint8Array.from({ length: n }, (_, i) => (i % 2 ? 1 : 0)) })
  assert.equal(kept.count, 500)
  const both = concat([cloud, { count: 2, positions: new Float32Array(6), colors: new Uint8Array(6) }])
  assert.equal(both.count, n + 2)
  assert.equal(both.intensity, undefined, 'intensity only where every scan has it')
  assert.equal(both.scan[n + 1], 1)
  const grey = concat([{ count: 1, positions: new Float32Array(3) }, { count: 1, positions: new Float32Array(3), colors: Uint8Array.of(1, 2, 3) }])
  assert.deepEqual([...grey.colors], [170, 170, 170, 1, 2, 3], 'a scan without colour shown grey beside one with')
  assert.throws(() => writeCloud(f, { count: 3, positions: new Float64Array(9) }), /not 9 numbers/)
})

// ---------------------------------------------------------------- selections

/** A camera looking down −z from z = 100 at the origin, as three.js's projection × view: orthographic, ±50 across. */
function topCamera() {
  // Orthographic: x, y scaled by 1/50; z (view depth 0 … 200) to −1 … 1. Column-major.
  return [1 / 50, 0, 0, 0, 0, 1 / 50, 0, 0, 0, 0, 1 / 100, 0, 0, 0, -0, 1]
}

test('selections over every point: box, sphere, plane, a scan, joined and inverted, on screen through and seen only', () => {
  // Two layers: z = 10 (nearer the camera) and z = −10, each a 21 × 21 grid.
  const P = []
  for (const z of [10, -10]) for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) P.push(i, j, z)
  const cloud = { count: P.length / 3, positions: Float32Array.from(P), scan: Uint8Array.from({ length: P.length / 3 }, (_, i) => (i < 441 ? 0 : 1)) }
  const count = (sel) => countSet(selectionMask(sel, cloud))
  assert.equal(count({ kind: 'box', min: [-2, -2, 0], max: [2, 2, 20] }), 25)
  assert.equal(count({ kind: 'sphere', centre: [0, 0, 10], radius: 1 }), 5)
  assert.equal(count({ kind: 'plane', point: [0, 0, 0], normal: [0, 0, -5] }), 441)
  assert.equal(count({ kind: 'scan', scan: 1 }), 441)
  assert.equal(count({ kind: 'all', invert: true }), 0)
  assert.equal(count({ kind: 'many', op: 'and', parts: [{ kind: 'scan', scan: 0 }, { kind: 'box', min: [0, 0, -20], max: [20, 20, 20] }] }), 121)
  // On screen, x and y in −1 … 1 for −50 … 50 mm: the middle 4 mm square.
  const matrix = topCamera()
  // The camera looks from +z: depth grows away from it, so nearer (z = 10) is smaller depth. Here depth = z/100 flipped.
  matrix[10] = -1 / 100
  const rect = { kind: 'screen', shape: 'rect', points: [[-0.041, -0.041], [0.041, 0.041]], matrix }
  assert.equal(count(rect), 50, 'through: both layers')
  assert.equal(count({ ...rect, through: false, viewport: [800, 800] }), 25, 'seen only: the near layer')
  const tri = { kind: 'screen', shape: 'polygon', points: [[-0.2, -0.2], [0.2, -0.2], [0, 0.2]], matrix }
  // A triangle 20 mm across and 20 mm high: about 200 points of each layer's 1 mm grid.
  assert.ok(count(tri) > 360 && count(tri) < 440, `${count(tri)}`)
  assert.throws(() => checkSelection({ kind: 'screen', shape: 'rect', points: [[0, 0]], matrix }), /two corners/)
  assert.throws(() => checkSelection({ kind: 'nothing' }), /Not a kind/)
  assert.throws(() => checkSelection({ kind: 'plane', point: [0, 0, 0], normal: [0, 0, 0] }), /cannot be zero/)
})

/** A perspective camera's projection × view, column-major as three.js keeps it: at eye, looking at target, z up. */
function perspective(eye, target, { fov = 35, aspect = 1, near = 0.5, far = 5000 } = {}) {
  const sub = (a, b) => a.map((v, i) => v - b[i])
  const norm = (a) => a.map((v) => v / Math.hypot(...a))
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const z = norm(sub(eye, target))
  const x = norm(cross([0, 0, 1], z))
  const y = cross(z, x)
  // View: rows x, y, z, moved by −eye.
  const V = [[...x, -dot(x, eye)], [...y, -dot(y, eye)], [...z, -dot(z, eye)], [0, 0, 0, 1]]
  const f = 1 / Math.tan((fov * Math.PI) / 360)
  const Pm = [[f / aspect, 0, 0, 0], [0, f, 0, 0], [0, 0, (far + near) / (near - far), (2 * far * near) / (near - far)], [0, 0, -1, 0]]
  const out = []
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out.push(Pm[r].reduce((s, v, k) => s + v * V[k][c], 0))
  return out
}

test('seen only, through a perspective camera at a slant: a whole face, nothing of one 3 mm behind it', () => {
  const P = []
  for (const z of [0, -3, -10]) for (let i = -50; i <= 50; i++) for (let j = -50; j <= 50; j++) P.push(i, j, z)
  const cloud = { count: P.length / 3, positions: Float32Array.from(P) }
  const matrix = perspective([60, -100, 70], [0, 0, 0], { aspect: 300 / 316 })
  const rect = { kind: 'screen', shape: 'rect', points: [[-0.3, -0.3], [0.3, 0.3]], matrix, viewport: [300, 316] }
  const through = countSet(selectionMask(rect, cloud))
  const seen = selectionMask({ ...rect, through: false }, cloud)
  // Every point seen is on the front face, and the front face's points in the shape are all seen.
  let front = 0
  for (let i = 0; i < cloud.count; i++) if (seen[i]) assert.equal(P[3 * i + 2], 0, `a point ${P[3 * i + 2]} mm down taken`)
  for (let i = 0; i < cloud.count; i++) if (P[3 * i + 2] === 0 && selectionMask({ ...rect, through: true }, { count: 1, positions: Float32Array.of(P[3 * i], P[3 * i + 1], 0) })[0]) front++
  assert.equal(countSet(seen), front)
  assert.ok(front > 1000 && through > 2.5 * front, `${front} of ${through}`)
})

// ---------------------------------------------------------------- K5: raw clouds with the truth known

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

test('a raw cloud: the part, the table, a clamp, specks, a doubled patch and marker dots, each point labelled', () => {
  const c = rawCloud(plate, { spacing: 0.5, seed: 4, table: 'table', clamp: true, specks: 6, doubled: { share: 0.05, offset: 0.3 }, markers: [{ d: 6, n: 3 }, { d: 3, n: 2 }] })
  const by = (l) => c.labels.filter((x) => x === l).length
  for (const l of ['part', 'table', 'clamp', 'speck', 'doubled', 'marker']) assert.ok(by(LABEL[l]) > 0, l)
  assert.equal(c.truth.markers.length, 5)
  // Nothing of the part's underside: no part point at its bottom facing down.
  for (let i = 0; i < c.count; i++) if (c.labels[i] === LABEL.part) assert.ok(c.positions[3 * i + 2] > 0.2 || Math.abs(c.normals[3 * i + 2]) < 0.9)
  // A marker's middle is white and stands 0.1 mm proud.
  const m = c.truth.markers[0]
  let white = 0
  for (let i = 0; i < c.count; i++) if (c.labels[i] === LABEL.marker && c.colors[3 * i] > 200) white++
  assert.ok(white > 10)
  assert.ok(m.normal.some((v) => Math.abs(v) > 0.99))
  // The same seed, the same cloud.
  assert.deepEqual(rawCloud(plate, { spacing: 0.5, seed: 4, table: 'table', clamp: true, specks: 6, doubled: { share: 0.05, offset: 0.3 }, markers: [{ d: 6, n: 3 }, { d: 3, n: 2 }] }).positions, c.positions)
  // Holes where a scanner program took the dots out, and nothing raised.
  const h = rawCloud(plate, { spacing: 0.5, seed: 4, table: null, markers: [{ d: 6, n: 2 }], markerHoles: true })
  assert.equal(h.truth.markers.length, 2)
  assert.equal(h.labels.filter((x) => x === LABEL.marker).length, 0, 'no dot left, only its ring')
  assert.ok(h.count < rawCloud(plate, { spacing: 0.5, seed: 4, table: null }).count)
})

test('a part in two pieces at a known pose: the pose takes the second back onto the first', () => {
  const { pieces, pose } = rawPieces(box([0, 0, 0], [30, 20, 10]), { spacing: 0.8, seed: 2 })
  assert.equal(pieces.length, 2)
  assert.deepEqual(poseOf([0, 0, 0], [1, 2, 3]), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1])
  // The second piece's points, put back by the pose's inverse (a rotation: its transpose), lie on the box.
  const R = [pose[0], pose[1], pose[2], pose[4], pose[5], pose[6], pose[8], pose[9], pose[10]]
  const T = [pose[12], pose[13], pose[14]]
  let worst = 0
  const p = pieces[1].positions
  for (let i = 0; i < pieces[1].count; i += 7) {
    const v = [p[3 * i] - T[0], p[3 * i + 1] - T[1], p[3 * i + 2] - T[2]]
    const q = [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]]
    const out = Math.min(Math.abs(q[0]), Math.abs(q[0] - 30), Math.abs(q[1]), Math.abs(q[1] - 20), Math.abs(q[2]), Math.abs(q[2] - 10))
    worst = Math.max(worst, out)
  }
  assert.ok(worst < 0.15, `${worst}`)
})

test('several scans interleaved in proportion: any first N hold each in its share', () => {
  const order = interleaved([300, 100, 600])
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 1000 }, (_, i) => i))
  for (const n of [10, 100, 555]) {
    const from = [0, 0, 0]
    for (const i of order.subarray(0, n)) from[i < 300 ? 0 : i < 400 ? 1 : 2]++
    assert.ok(Math.abs(from[0] - 0.3 * n) <= 1 && Math.abs(from[1] - 0.1 * n) <= 1 && Math.abs(from[2] - 0.6 * n) <= 1, `${n}: ${from}`)
  }
  // Each scan's own points stay in their order.
  const second = [...order].filter((i) => i >= 300 && i < 400)
  assert.deepEqual(second, Array.from({ length: 100 }, (_, i) => 300 + i))
})

// ---------------------------------------------------------------- K1: a cleanup job

test('a cleanup job: its scans read, steps added, switched off, undone, kept by name, its points and selections', async () => {
  const dir = path.join(tmp, 'job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const raw = rawCloud(plate, { spacing: 0.6, seed: 9, table: 'table', specks: 4 })
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), raw)
  // A second scan, a mesh's vertices: an STL of one triangle well away.
  const stl = Buffer.alloc(84 + 50)
  stl.writeUInt32LE(1, 80)
  ;[[0, 0, 100], [1, 0, 100], [0, 1, 100]].forEach((v, k) => v.forEach((x, a) => stl.writeFloatLE(x, 84 + 12 + k * 12 + a * 4)))
  fs.writeFileSync(path.join(dir, 'input', 'speck.stl'), stl)
  const lines = []
  const stages = []
  const r = await runClean({ dir, name: 'plate', units: null }, { log: (l) => lines.push(l), stage: (s) => stages.push(s) })
  assert.equal(r.status, 'done')
  assert.equal(r.clean.scans, 2)
  assert.equal(r.clean.points, raw.count + 3)
  assert.ok(fs.existsSync(path.join(dir, 'out', cleanedName('plate'))))
  assert.ok(lines.some((l) => /plate\.ply: .* points .*with colour/.test(l)), lines.join('\n'))
  const jobs = { get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }), dirOf: () => dir, log: () => {} }
  const clean = new CleanJobs(jobs)
  let v = clean.view('j')
  assert.equal(v.ready, true)
  assert.equal(v.scans.length, 2)
  assert.equal(v.current.count, raw.count + 3)
  assert.ok(v.ops.some((o) => o.op === 'delete'))
  // The table: everything within 0.3 mm of its height, taken by a plane under it.
  const table = raw.labels.filter((l) => l === LABEL.table).length
  v = await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'plane', point: [0, 0, raw.truth.tableZ + 0.15], normal: [0, 0, -1] }, note: 'the table' } })
  const tableStep = v.added
  const afterTable = v.current.count
  assert.ok(Math.abs(raw.count + 3 - afterTable - table) < table * 0.02, `${raw.count + 3 - afterTable} of ${table}`)
  // The far triangle's three points: everything above the part. Added last, it is played on the result alone; played
  // from the scans, the list leaves the same points.
  v = await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'box', min: [-1, -1, 50], max: [5, 5, 150] } } })
  assert.equal(v.current.count, afterTable - 3)
  assert.equal(v.current.steps.at(-1).did.removed, 3)
  assert.equal(v.current.steps.length, 2, 'the earlier step’s count kept')
  const fast = readCloud(path.join(dir, 'clean', 'result.s2cc'))
  const whole = replay(dir, readState(dir))
  const slow = readCloud(path.join(dir, 'clean', 'result.s2cc'))
  assert.equal(whole.count, fast.count)
  assert.deepEqual(slow.positions, fast.positions)
  // The scans' points are shuffled once, as read: the sample's first points are from all over the part.
  const first = readCloud(path.join(dir, 'clean', 'result.s2cc'), { first: 1000 })
  assert.ok(boundsSpan(first.positions, 1000) > 55, 'the first thousand span the 60 mm plate')
  // Off, then on again: the list played each time.
  v = await clean.changeStep('j', tableStep, { enabled: false })
  assert.equal(v.current.count, raw.count)
  v = await clean.undo('j')
  assert.equal(v.current.count, afterTable - 3)
  v = await clean.redo('j')
  assert.equal(v.current.count, raw.count)
  v = await clean.undo('j')
  assert.equal(v.current.count, afterTable - 3)
  v = await clean.saveList('j', 'tidy')
  assert.equal(v.saved.length, 1)
  v = await clean.removeStep('j', tableStep)
  assert.equal(v.steps.length, 1)
  // What the kept list leaves, beside the list as it stands: played, and nothing of the cleanup changed (K94).
  const beside = await clean.points('j', { max: 5000, list: 'tidy' })
  assert.equal(beside.total, afterTable - 3)
  assert.equal(beside.count, 5000)
  assert.deepEqual(beside.positions, fast.positions.slice(0, 15000))
  assert.deepEqual(clean.view('j').steps, v.steps)
  assert.equal(clean.view('j').current.count, v.current.count)
  assert.throws(() => clean.points('j', { list: 'nope' }), /No list kept/)
  v = await clean.useList('j', 'tidy')
  assert.equal(v.steps.length, 2)
  assert.equal(v.current.count, afterTable - 3)
  v = await clean.forgetList('j', 'tidy')
  assert.equal(v.saved.length, 0)
  assert.equal(v.steps.length, 2, 'the steps it was used for stay')
  await assert.rejects(clean.changeStep('j', 'nope', { enabled: false }), /No such step/)
  await assert.rejects(clean.addStep('j', { op: 'melt', params: {} }), /Not an operation/)
  // The view's points: an even sample, and the selection's count over all of them with its marks on the sample.
  const pts = await clean.points('j', { max: 2000 })
  assert.equal(pts.count, 2000)
  assert.equal(pts.total, afterTable - 3)
  const packed = packPoints(pts)
  assert.equal(packed.readUInt32LE(0), 2000)
  assert.equal(packed.readUInt32LE(8), 3, 'colour and scan')
  const sel = await clean.select('j', { kind: 'box', min: [0, 0, 7], max: [60, 40, 9] }, 2000)
  assert.ok(sel.count > 1000 && sel.count < pts.total)
  assert.equal(sel.first.length, 2000)
  // The box of all it selects (CLEANUP.md K73): the plate's top, 60 by 40.
  assert.ok(sel.size.size[0] > 59 && sel.size.size[0] < 60.5 && sel.size.size[1] > 39 && sel.size.size[1] < 40.5, JSON.stringify(sel.size))
  assert.ok(sel.size.min[2] >= 7 && sel.size.max[2] <= 9)
  assert.equal((await clean.select('j', { kind: 'box', min: [500, 500, 500], max: [501, 501, 501] }, 10)).size, null)
  const inBox = await clean.points('j', { max: 1e6, box: { min: [0, 0, 7], max: [60, 40, 9] } })
  assert.equal(inBox.count, sel.count)
  // The state on disk names its steps, the job's scans and what playing them left.
  const s = readState(dir)
  assert.equal(s.steps[0].note ?? s.steps[0].params.note, 'the table')
  assert.equal(s.steps[0].by, 'person')
  // A job not a cleanup, or one whose run is under way, is refused.
  const busy = new CleanJobs({ ...jobs, get: () => ({ id: 'j', purpose: 'clean', status: 'running' }) })
  await assert.rejects(busy.undo('j'), /being read/)
  assert.throws(() => new CleanJobs({ ...jobs, get: () => ({ id: 'j', purpose: 'cad' }) }).view('j'), /not a cleanup/)
})

test("a large scan's spacing read against every point, not a sample's own (K51)", () => {
  // 1.6 million points 0.1 mm apart on a plane, in no order: a sample of 200,000 of them, one in eight, mostly lies
  // farther than that from the next, as the import read before.
  const side = 1265
  const n = side * side
  const order = shuffled(n, 3)
  const P = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    P[3 * i] = (order[i] % side) * 0.1
    P[3 * i + 1] = Math.floor(order[i] / side) * 0.1
  }
  const dir = fs.mkdtempSync(path.join(tmp, 'spacing-'))
  const ply = path.join(dir, 'plane.ply')
  writeCloudPly(ply, { positions: P, count: n })
  const [scan] = importScans(dir, [ply])
  assert.ok(Math.abs(scan.spacing - 0.1) < 0.002, `spacing ${scan.spacing}`)
  assert.ok(medianSpacing(P.subarray(0, 600000), 200000) > 0.13)
})
