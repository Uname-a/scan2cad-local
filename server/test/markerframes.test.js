// SPDX-License-Identifier: AGPL-3.0-only
// Marker frames kept by name (capture/markerframes.js, CAPTURE.md Y80): kept, a marker taken away, the origin set on
// the markers, and a scan made on one placed on it as it is taken to clean.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tempDir, removeMade } from './revoproject.js'
import { seeded } from './madeupcheck.js'
import { START_POSES, markerFrames, movePly, withOrigin } from '../src/capture/markerframes.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { importScans } from '../src/cloud/clean.js'
import { markerFilesIn } from '../src/cloud/markerfile.js'
import { captureWords } from '../src/capture/words.js'
import { keptCapture } from '../src/capture/capture.js'
import { translatorFor } from '../src/locale.js'
import { readPointCloud } from '../src/pointcloud.js'
after(removeMade)

const near = (a, b, by = 2e-3) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} is not ${b}`)
/** A mat of n dots, flat, facing up. */
const { gauss } = seeded(5)
const MAT = Array.from({ length: 14 }, (_, i) => ({ p: [25 * (i % 5) + 4 * gauss(), 30 * Math.floor(i / 5) + 4 * gauss(), 0], n: [0, 0, 1] }))
/** A turn about z by deg and one about x by tip, then a move. */
const moved = (p, deg, tip, by) => {
  const [c, s, k, l] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), Math.cos((tip * Math.PI) / 180), Math.sin((tip * Math.PI) / 180)]
  const [x, y, z] = [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]
  return [x + by[0], k * y - l * z + by[1], l * y + k * z + by[2]]
}

test('the origin on a marker, X toward another, the flat by a third or by them all', () => {
  const tipped = MAT.map((m) => ({ p: moved(m.p, 40, 25, [100, -20, 400]), n: moved(m.n, 40, 25, [0, 0, 0]) }))
  const own = withOrigin(tipped, { at: 0, x: 4 })
  near(own[0].p, [0, 0, 0])
  assert.ok(own[4].p[0] > 50 && Math.abs(own[4].p[1]) < 2e-3)
  assert.ok(own.every((m) => Math.abs(m.p[2]) < 0.01 && m.n[2] > 0.999), 'the mat its flat, facing up')
  const three = withOrigin(tipped, { at: 0, x: 4, flat: 11 })
  near([three[0].p[2], three[4].p[2], three[11].p[2]], [0, 0, 0])
  // Every distance as it was.
  for (const [i, j] of [[1, 9], [3, 13]]) assert.ok(Math.abs(Math.hypot(...own[i].p.map((v, a) => v - own[j].p[a])) - Math.hypot(...MAT[i].p.map((v, a) => v - MAT[j].p[a]))) < 1e-3)
  assert.throws(() => withOrigin(MAT, { at: 0, x: 0 }), /Three different/)
  assert.throws(() => withOrigin(MAT, { at: 99 }), /origin/)
  assert.throws(() => withOrigin([[0, 0, 0], [10, 0, 0], [20, 0, 0], [0, 9, 0]].map((p) => ({ p, n: null })), { at: 0, x: 1, flat: 2 }), /in a line/)
})

test('kept in a file, changed, found again by a scan’s markers, forgotten', () => {
  const file = path.join(tempDir('s2c-frames-'), 'marker-frames.json')
  const a = markerFrames(file)
  const f = a.keep({ name: ' Fixture A\n', markers: MAT, from: 'Trial' })
  assert.deepEqual([f.name, f.markers.length], ['Fixture A', 14])
  assert.throws(() => a.keep({ name: 'fixture a', markers: MAT }), /already named/)
  assert.throws(() => a.keep({ name: 'B', markers: MAT.slice(0, 5) }), /6 markers at least/)
  a.change(f.id, { drop: [13], origin: { at: 2, x: 4 } })
  const b = markerFrames(file)
  assert.deepEqual(b.list().map((x) => [x.name, x.count, x.from]), [['Fixture A', 13, 'Trial']])
  const seen = MAT.slice(1, 11).map((m) => moved(m.p, 70, 10, [5, 6, 7]))
  const r = b.matching([{ as: 'a.ply', markers: seen }, { as: 'b.ply', markers: null }])
  assert.deepEqual([r.frame.name, r.placed.length, r.placed[0].matched], ['Fixture A', 1, 10])
  assert.equal(b.matching([{ as: 'x', markers: Array.from({ length: 12 }, () => [90 * gauss(), 90 * gauss(), 90 * gauss()]) }]), null, 'another mat')
  b.remove(f.id)
  assert.deepEqual(markerFrames(file).list(), [])
  assert.throws(() => b.get(f.id), /no longer kept/)
})

/** Points as Revo Scan writes a cloud: binary, each with a normal, up. */
const plyOf = (points) => {
  const b = Buffer.alloc(24 * points.length)
  points.forEach((p, i) => [...p, 0, 0, 1].forEach((v, k) => b.writeFloatLE(v, 24 * i + 4 * k)))
  return Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\ncomment made up\nelement vertex ${points.length}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((n) => `property float ${n}\n`).join('')}end_header\n`), b])
}

test('a PLY’s points and normals moved where they stand, its colours and triangles as they were; any other left alone', async () => {
  const file = path.join(tempDir('s2c-move-'), 'm.ply')
  const n = 250000
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${['x', 'y', 'z'].map((a) => `property float ${a}\n`).join('')}property uchar red\n${['nx', 'ny', 'nz'].map((a) => `property float ${a}\n`).join('')}element face 1\nproperty list uchar int vertex_indices\nend_header\n`)
  const body = Buffer.alloc(25 * n + 13, 7)
  for (let i = 0; i < n; i++) [i / 100, 2, 3].forEach((v, k) => (body.writeFloatLE(v, 25 * i + 4 * k), body.writeFloatLE(k === 0 ? 1 : 0, 25 * i + 13 + 4 * k)))
  fs.writeFileSync(file, Buffer.concat([head, body]))
  // A quarter turn about z, then a move.
  const T = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1]
  assert.equal(await movePly(file, T), true)
  const got = fs.readFileSync(file)
  assert.ok(got.subarray(0, head.length).equals(head) && got.length === head.length + body.length)
  const row = (i) => Array.from({ length: 6 }, (_, k) => got.readFloatLE(head.length + 25 * i + 4 * k + (k > 2 ? 1 : 0)))
  for (const i of [0, 1, 167772, 167773, n - 1]) near(row(i), [8, i / 100 + 20, 33, 0, 1, 0])
  assert.deepEqual([got[head.length + 12], ...got.subarray(-13)], Array(14).fill(7))
  for (const text of ['ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n1 2 3\n', 'solid x', got.subarray(0, 5000).toString('latin1')]) {
    fs.writeFileSync(file, text, 'latin1')
    assert.equal(await movePly(file, T), false)
    assert.equal(fs.readFileSync(file, 'latin1'), text)
  }
})

test('a scan made on it, taken to clean, begins in the frame’s own coordinates, and says so', async () => {
  const folder = tempDir('s2c-onframe-')
  fs.mkdirSync(path.join(folder, 'p1'))
  // The scan's points are its markers' places and more of them, turned as the scanner had them.
  const world = MAT.map((m) => m.p)
  const scan = world.map((p) => moved(p, -33, 12, [40, 50, 300]))
  const cloud = Array.from({ length: 300 }, (_, i) => scan[i % 14].map((v) => v + 0.02 * Math.floor(i / 14)))
  fs.writeFileSync(path.join(folder, 'p1', 'cloud.ply'), `ply\nformat ascii 1.0\nelement vertex 300\nproperty float x\nproperty float y\nproperty float z\nend_header\n${cloud.map((p) => p.join(' ')).join('\n')}\n`)
  fs.writeFileSync(path.join(folder, 'p1', 'made.json'), '{}')
  const file = path.join(folder, 'p1', 'cloud.ply')
  const st = fs.statSync(file)
  const project = { id: 'p1', dir: path.join(folder, 'p1'), name: 'Trial', version: '1', known: true, created: 1, edited: 1, markers: file, framesBytes: null, settings: { mode: 'laser' }, scanner: null, scans: [{ kind: 'cloud', name: 'Fused', rel: 'cloud.ply', file, count: 300, faces: null, spacing: 0.1, bytes: st.size, mtime: st.mtimeMs }] }
  const brand = { id: 'made', name: 'Made', software: 'Made Scan', about: '', knownVersions: ['1'], defaultFolder: () => folder, projectStamp: () => 'made.json', readProject: () => project, markerSize: () => 6, companions: () => [], modeWords: () => null, ownWords: () => [], markersOf: () => scan }
  const jobsDir = tempDir('s2c-onframe-jobs-')
  const job = { id: 'j1', purpose: 'clean' }
  const said = []
  const b = makeScannerBridge({
    settings: { get: () => ({ addons: { made: true }, scanners: {}, calibration: { list: [] }, cleaning: {} }), update: () => {} },
    jobs: { dirOf: () => jobsDir, inputPath: (_id, as) => (fs.mkdirSync(path.join(jobsDir, 'input'), { recursive: true }), path.join(jobsDir, 'input', as)), remove: () => {} },
    makeJob: (_body, extra) => Object.assign(job, { capture: keptCapture(extra.capture) }),
    log: (m) => said.push(m),
    brands: [brand],
    devices: false,
  })
  b.watches.get('made').look()
  const ask = async (method, at, body) => {
    let out = null
    await b.route({ method, url: at }, {}, new URL(at, 'http://x'), { send: (_r, status, x) => (out = { status, ...x }), readJson: async () => body })
    return out
  }
  assert.equal((await ask('POST', '/api/scanners/markerframes', { addon: 'made', project: 'p1', name: 'Mat 1' })).markers.length, 14)
  const [kept] = (await ask('GET', '/api/scanners/markerframes')).frames
  const f = await ask('POST', `/api/scanners/markerframes/${kept.id}`, { origin: { at: 0, x: 4 } })
  assert.equal(f.status, 200)
  await b.take('made', { project: 'p1', rel: 'cloud.ply', start: false })
  assert.match(said.join('\n'), /cloud\.ply placed on the marker frame "Mat 1" by 14 markers/)
  assert.match(captureWords(job.capture, translatorFor('en').t), /placed on the marker frame “Mat 1” by 14 markers/)
  const files = markerFilesIn(jobsDir, [{ k: 0, name: 'cloud.ply' }])
  assert.deepEqual([files.frame.name, files.frame.markers.length, files.bad], ['Marker frame Mat 1.mkf', 14, []])
  const [read] = importScans(jobsDir, [path.join(jobsDir, 'input', 'cloud.ply')])
  const T = read.pose
  const at = (p) => [0, 1, 2].map((a) => T[a] * p[0] + T[4 + a] * p[1] + T[8 + a] * p[2] + T[12 + a])
  scan.forEach((p, i) => near(at(p), f.markers[i].p, 0.01))
  near(at(scan[0]), [0, 0, 0], 0.01)
  // Without the file, as ever.
  fs.rmSync(path.join(jobsDir, START_POSES))
  assert.equal(importScans(jobsDir, [path.join(jobsDir, 'input', 'cloud.ply')])[0].pose[12], 0)
  // Taken to model: the copy in its job is moved, the project's own file as it was; one that is no binary PLY is left.
  const before = fs.readFileSync(file)
  Object.assign(job, { purpose: 'cad', capture: null })
  await b.take('made', { project: 'p1', rel: 'cloud.ply', start: false })
  assert.equal(job.capture.onFrame, undefined)
  assert.match(said.at(-2), /no binary PLY/)
  fs.writeFileSync(file, plyOf(cloud))
  const given = fs.readFileSync(file)
  await b.take('made', { project: 'p1', rel: 'cloud.ply', start: false })
  assert.deepEqual([job.capture.onFrame, fs.readFileSync(file).equals(given)], [{ name: 'Mat 1', markers: 14 }, true])
  const placed = readPointCloud(path.join(jobsDir, 'input', 'cloud.ply'))
  scan.forEach((_, i) => near([...placed.positions.slice(3 * i, 3 * i + 3)], f.markers[i].p, 0.01))
  fs.writeFileSync(file, before)
  // To check against a CAD part: laid on that, not moved.
  Object.assign(job, { purpose: 'inspect', capture: null })
  await b.take('made', { project: 'p1', rel: 'cloud.ply', start: false })
  assert.equal(job.capture.onFrame, undefined)
  assert.equal((await ask('DELETE', `/api/scanners/markerframes/${kept.id}`)).ok, true)
  assert.equal((await ask('GET', `/api/scanners/markerframes/${kept.id}`)).status, 404)
  b.stop()
})
