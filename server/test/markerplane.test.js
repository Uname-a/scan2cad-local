// SPDX-License-Identifier: AGPL-3.0-only
// The cutting plane through three markers (CLEANUP.md K66): its maths, the side it cuts, three markers too close or
// in a line refused in words, and the step it makes changed afterwards; and the plane a P3 file holds, placed with its
// scan (K66's other half).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MIN_APART, planeThrough, planeWhy } from '../public/clean/plane3.js'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { writeCloudPly } from '../bench/rawclouds.js'
import { writeMarkerFile, writeP3 } from '../src/cloud/markerfile.js'
import { readState, writeState } from '../src/cloud/clean.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-k66-'))
const close = (a, b, tol = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) <= tol)

/** A cube of points 0 … 20 mm, 1 mm apart: 21³. */
function cube() {
  const pts = []
  for (let x = 0; x <= 20; x++) for (let y = 0; y <= 20; y++) for (let z = 0; z <= 20; z++) pts.push(x, y, z)
  return { positions: Float32Array.from(pts), count: pts.length / 3, colors: null }
}

test('the plane through three markers: its normal (b − a) × (c − a), unit, its point their middle; flip turns it round', () => {
  const r = planeThrough([[0, 0, 5], [20, 0, 5], [0, 20, 5]])
  assert.ok(close(r.normal, [0, 0, 1]))
  assert.ok(close(r.point, [20 / 3, 20 / 3, 5]))
  assert.equal(r.flip, false)
  // The other way round: the markers in the other order, or flipped.
  assert.ok(close(planeThrough([[0, 0, 5], [0, 20, 5], [20, 0, 5]]).normal, [0, 0, -1]))
  assert.ok(close(planeThrough([[0, 0, 5], [20, 0, 5], [0, 20, 5]], true).normal, [0, 0, -1]))
  // A tilted one: the three on x + y + z = 30, the normal along (1, 1, 1).
  const t = planeThrough([[30, 0, 0], [0, 30, 0], [0, 0, 30]])
  const s = 1 / Math.sqrt(3)
  assert.ok(close(t.normal, [s, s, s], 1e-12))
  assert.ok(Math.abs(t.normal.reduce((a, v, i) => a + v * t.point[i], 0) - 30 * s) < 1e-9, 'its point on the plane')
  // Strings of numbers, as a step's JSON may hold them, read as numbers.
  assert.ok(close(planeThrough([['0', '0', '5'], ['20', '0', '5'], ['0', '20', '5']]).normal, [0, 0, 1]))
})

test('the side: a plane selection through markers takes the side its normal points to, flip the other', () => {
  const c = cube()
  const through = [[0, 0, 5.5], [20, 0, 5.5], [0, 20, 5.5]]
  const above = selectionMask(checkSelection({ kind: 'plane', through }), c)
  assert.equal(countSet(above), 21 * 21 * 15, 'z 6 … 20')
  const below = selectionMask(checkSelection({ kind: 'plane', through, flip: true }), c)
  assert.equal(countSet(below), 21 * 21 * 6, 'z 0 … 5')
  // The same plane as point and normal cuts the same points.
  const same = selectionMask(checkSelection({ kind: 'plane', point: [3, 3, 5.5], normal: [0, 0, 1] }), c)
  assert.deepEqual(same, above)
  // The checked selection keeps its markers, so the step can be set again from them.
  const k = checkSelection({ kind: 'plane', through, flip: true })
  assert.deepEqual(k.through, through)
  assert.equal(k.flip, true)
  assert.ok(close(k.normal, [0, 0, -1]))
})

test('three markers too close, or nearly in a line, refused in clear words', () => {
  // The same marker twice.
  const same = planeThrough([[0, 0, 0], [0, 0, 0], [30, 10, 0]])
  assert.equal(same.error, 'close')
  assert.match(planeWhy(same), /Two of the three markers are 0\.0 mm apart: pick three different markers/)
  // Two a millimetre apart: too near to set a plane by.
  const near = planeThrough([[0, 0, 0], [1, 0, 0], [0, 40, 0]])
  assert.equal(near.error, 'close')
  assert.ok(near.apart < MIN_APART)
  assert.deepEqual(near.pair, [0, 1])
  // Three along a line, the third 2 mm off it over 100 mm: refused, with how far off and how far it needs to be.
  const line = planeThrough([[0, 0, 0], [100, 0, 0], [50, 2, 0]])
  assert.equal(line.error, 'line')
  assert.match(planeWhy(line), /nearly in a line \(the third 2\.0 mm off it, 5\.0 mm needed\)/)
  // A long thin triangle: 6 mm off a 200 mm side is under 5 % of it.
  assert.equal(planeThrough([[0, 0, 0], [200, 0, 0], [100, 6, 0]]).error, 'line')
  // Exactly in line.
  assert.equal(planeThrough([[0, 0, 0], [10, 10, 10], [20, 20, 20]]).error, 'line')
  // Not three.
  assert.equal(planeThrough([[0, 0, 0], [10, 0, 0]]).error, 'count')
  assert.equal(planeThrough([[0, 0, 0], [10, 0, 0], [0, 'x', 0]]).error, 'count')
  // The service refuses the step with the same words.
  assert.throws(() => checkSelection({ kind: 'plane', through: [[0, 0, 0], [100, 0, 0], [50, 2, 0]] }), /nearly in a line/)
  assert.throws(() => checkSelection({ kind: 'plane', through: [[0, 0, 0], [0.5, 0, 0], [0, 40, 0]] }), /0\.5 mm apart/)
  // A fair triangle is taken.
  assert.equal(planeThrough([[0, 0, 0], [30, 0, 0], [15, 10, 0]]).error, undefined)
})

test('a cut through three markers is a step: undone, changed afterwards to other markers and the other side', async () => {
  const dir = path.join(tmp, 'job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const c = cube()
  writeCloudPly(path.join(dir, 'input', 'cube.ply'), c)
  // Revo Scan's marker file for it: three markers on its side x = 0, and one off the cloud, left out.
  fs.writeFileSync(path.join(dir, 'input', 'cube.mkf'), writeMarkerFile([[0, 4, 4], [0, 16, 4], [0, 4, 16], [-50, 0, 0]]))
  const r = await runClean({ dir, name: 'cube', units: null }, { log: () => {}, stage: () => {} })
  assert.equal(r.status, 'done')
  const jobs = { get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'cube' }), dirOf: () => dir, log: () => {} }
  const clean = new CleanJobs(jobs)
  const layer = 21 * 21
  // The markers for the plane: the marker file's, without the search for dots.
  const m = await clean.analyse('j', 'dots', { listed: true })
  assert.deepEqual(m.dots.map((d) => d.centre), [[0, 4, 4], [0, 16, 4], [0, 4, 16]])
  assert.ok(m.dots.every((d) => d.how === 'file'))
  assert.equal(m.offScan, undefined)
  // A file whose markers all lie off the scan (the mat they were on cut away before it was saved): said, with how many.
  const mkf = path.join(dir, 'input', 'cube.mkf')
  const near = fs.readFileSync(mkf)
  fs.writeFileSync(mkf, writeMarkerFile([[-50, 0, 0], [-50, 30, 0], [80, 0, 0]]))
  for (const listed of [true, false]) {
    const off = await clean.analyse('j', 'dots', { listed })
    assert.deepEqual([off.dots, off.offScan], [[], 3])
  }
  fs.writeFileSync(mkf, near)
  // Through them, (0, 12, 0) × (0, 0, 12) points along +x: flipped, the side x < 0 goes, which is nothing.
  let v0 = await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'plane', through: m.dots.map((d) => d.centre), flip: true } } })
  assert.equal(v0.current.count, c.count)
  v0 = await clean.undo('j')
  assert.equal(v0.steps.length, 0)
  // Everything above z 5.5 cut away.
  let v = await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'plane', through: [[0, 0, 5.5], [20, 0, 5.5], [0, 20, 5.5]], flip: false } } })
  const id = v.added
  assert.equal(v.current.count, 6 * layer)
  assert.deepEqual(v.steps[0].params.selection.through, [[0, 0, 5.5], [20, 0, 5.5], [0, 20, 5.5]])
  // Changed afterwards: through markers at z 10.5, and the side turned round, so below them goes.
  v = await clean.changeStep('j', id, { params: { selection: { kind: 'plane', through: [[0, 0, 10.5], [20, 0, 10.5], [0, 20, 10.5]], flip: true } } })
  assert.equal(v.steps.length, 1)
  assert.equal(v.current.count, 10 * layer, 'z 11 … 20 kept')
  // A change to three in a line is refused, and the step stays as it was.
  await assert.rejects(clean.changeStep('j', id, { params: { selection: { kind: 'plane', through: [[0, 0, 0], [10, 0, 0], [20, 0.5, 0]] } } }), /nearly in a line/)
  v = clean.view('j')
  assert.equal(v.current.count, 10 * layer)
  // Undone: back to the first cut; undone again: nothing cut.
  v = await clean.undo('j')
  assert.equal(v.current.count, 6 * layer)
  v = await clean.undo('j')
  assert.equal(v.current.count, c.count)
})

test('the plane a P3 file holds: offered as it stands, moved and turned with its scan, none from an .mkf', async () => {
  const dir = path.join(tmp, 'p3job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'cube.ply'), cube())
  // Shining's P3 beside the scan: its markers, and a cutting plane through (5, 0, 10) facing +x.
  fs.writeFileSync(path.join(dir, 'input', 'cube.p3'), writeP3([[0, 4, 4], [0, 16, 4], [0, 4, 16]], { point: [5, 0, 10], normal: [2, 0, 0] }))
  const r = await runClean({ dir, name: 'cube', units: null }, { log: () => {}, stage: () => {} })
  assert.equal(r.status, 'done')
  const jobs = { get: () => ({ id: 'p', purpose: 'clean', status: 'done', name: 'cube' }), dirOf: () => dir, log: () => {} }
  const clean = new CleanJobs(jobs)
  let { planes } = await clean.analyse('p', 'planes')
  assert.equal(planes.length, 1)
  assert.equal(planes[0].name, 'cube.p3')
  assert.ok(close(planes[0].point, [5, 0, 10], 1e-6))
  assert.ok(close(planes[0].normal, [1, 0, 0], 1e-6), 'made a unit normal')
  // The scan turned a quarter round z and moved 100 mm along x (an alignment): the plane goes with it.
  const state = readState(dir)
  state.scans[0].pose = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 100, 0, 0, 1]
  writeState(dir, state)
  ;({ planes } = await clean.analyse('p', 'planes'))
  assert.ok(close(planes[0].point, [100, 5, 10], 1e-6))
  assert.ok(close(planes[0].normal, [0, 1, 0], 1e-6))
  // A Revo Scan .mkf holds no plane: none offered.
  const other = path.join(tmp, 'mkfjob')
  fs.mkdirSync(path.join(other, 'input'), { recursive: true })
  fs.mkdirSync(path.join(other, 'out'), { recursive: true })
  writeCloudPly(path.join(other, 'input', 'cube.ply'), cube())
  fs.writeFileSync(path.join(other, 'input', 'cube.mkf'), writeMarkerFile([[0, 4, 4], [0, 16, 4], [0, 4, 16]]))
  assert.equal((await runClean({ dir: other, name: 'cube', units: null }, { log: () => {}, stage: () => {} })).status, 'done')
  const clean2 = new CleanJobs({ get: () => ({ id: 'm', purpose: 'clean', status: 'done', name: 'cube' }), dirOf: () => other, log: () => {} })
  assert.deepEqual((await clean2.analyse('m', 'planes')).planes, [])
  assert.throws(() => clean2.analyse('m', 'nothing'), /pieces, dots, planes or check/)
})
