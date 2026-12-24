// SPDX-License-Identifier: AGPL-3.0-only
// Frames left out and put back by hand (CAPTURE.md Y119), on top of the
// frames check's steps (Y71): the stretches and their changes; the check's
// steps and the hand choice together, as fusion takes them; and through the
// bridge, a made-up Revo Scan project whose frame 6 lies 30 mm off, checked,
// frames left out and put back by hand, fused, and the choice still there
// after a restart. The project is only read.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { changeHand, checkStretches, countOf, handMending, handStore, idsOf, toStretches } from '../src/capture/byhand.js'
import { mendingOf } from '../src/capture/mend.js'
import { brandOf } from '../src/capture/addons.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { makeProject, pointsBlob, poseOf, removeMade, snapshot, tempDir } from './revoproject.js'

after(removeMade)
const revopoint = brandOf('revopoint')

test('frame ids as stretches, and back', () => {
  assert.deepEqual(toStretches([7, 3, 4, 5, 9, 4, 10]), [
    [3, 5],
    [7, 7],
    [9, 10],
  ])
  assert.deepEqual([...idsOf([[3, 5], [9, 9]])], [3, 4, 5, 9])
  assert.equal(countOf([[3, 5], [9, 9]]), 4)
  assert.deepEqual(checkStretches([4, [9, 6]]), [
    [4, 4],
    [6, 9],
  ])
  assert.throws(() => checkStretches('1-4'), (e) => e.status === 400)
  assert.throws(() => checkStretches([[1.5, 3]]), (e) => e.status === 400)
  assert.throws(() => checkStretches([[0, 300000]]), (e) => e.status === 400 && /more than 200,000/.test(e.message))
})

test('left out and put back by hand: a frame the check leaves out, put back, is kept; frames not in the scan passed over', () => {
  const checkOut = new Set([9, 10])
  const known = new Set(Array.from({ length: 12 }, (_, i) => i))
  let h = changeHand(null, { leave: [[2, 4]] }, { checkOut, known })
  assert.deepEqual(h, { out: [[2, 4]], kept: [] })
  h = changeHand(h, { back: [[3, 3], [9, 9]] }, { checkOut, known })
  assert.deepEqual(h, { out: [[2, 2], [4, 4]], kept: [[9, 9]] }, 'frame 3 back as it was; frame 9 kept against the check')
  h = changeHand(h, { leave: [[9, 9], [11, 14]] }, { checkOut, known })
  assert.deepEqual(h, { out: [[2, 2], [4, 4], [9, 9], [11, 11]], kept: [] }, 'left out again; 12 to 14 are not frames of the scan')
  assert.deepEqual(changeHand(h, { clear: true, leave: [[5, 5]] }, { checkOut, known }), { out: [[5, 5]], kept: [] })
  // Not checked: the stretches as given, nothing kept.
  assert.deepEqual(changeHand(null, { leave: [[100, 101]], back: [[9, 9]] }), { out: [[100, 101]], kept: [] })
})

test("the check's steps and the hand choice together, as fusion takes them", () => {
  const P = Array.from({ length: 16 }, (_, i) => i)
  const steps = [
    { kind: 'place-again', frames: [5], poses: { 5: P } },
    { kind: 'leave-out', frames: [9, 10] },
  ]
  // The steps alone, as before.
  const alone = handMending(mendingOf(steps), null)
  assert.deepEqual([...alone.skip], [9, 10])
  assert.deepEqual([...alone.poses.keys()], [5])
  assert.deepEqual([alone.left, alone.placed, alone.byHand], [2, 1, 0])
  // Frame 10 put back, 2 and 5 left out by hand: 5 is no longer placed again.
  const both = handMending(mendingOf(steps), { out: [[2, 2], [5, 5]], kept: [[10, 10]] })
  assert.deepEqual([...both.skip].sort((a, b) => a - b), [2, 5, 9])
  assert.equal(both.poses.size, 0)
  assert.deepEqual([both.left, both.placed, both.byHand], [3, 0, 2])
  // The hand alone, no step switched on.
  assert.deepEqual([...handMending(null, { out: [[7, 8]], kept: [] }).skip], [7, 8])
  // Nothing either way: nothing changes.
  assert.equal(handMending(null, { out: [], kept: [[10, 10]] }), null)
  assert.equal(handMending(mendingOf([]), null), null)
})

test('the choices kept in a file stand after it is read again; one that cannot be read is started afresh', () => {
  const dir = tempDir('s2c-byhand-')
  const file = path.join(dir, 'frames-by-hand.json')
  const said = []
  const a = handStore(file)
  a.set('revopoint/p1', { out: [[2, 3]], kept: [] })
  a.set('revopoint/p2', { out: [[1, 1]], kept: [] })
  a.set('revopoint/p2', { out: [], kept: [] })
  const b = handStore(file)
  assert.deepEqual({ out: b.get('revopoint/p1').out, kept: b.get('revopoint/p1').kept }, { out: [[2, 3]], kept: [] })
  assert.equal(b.get('revopoint/p2'), null, 'emptied, gone')
  assert.deepEqual(fs.readdirSync(dir), ['frames-by-hand.json'], 'nothing left beside it')
  fs.writeFileSync(file, '{ not json')
  const c = handStore(file, { log: (l) => said.push(l) })
  assert.equal(c.get('revopoint/p1'), null)
  assert.match(said[0], /could not be read/)
})

const ply = (n) => `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${Array.from({ length: n }, (_, i) => `${i} 0 0`).join('\n')}\n`

/** A fused PLY as fusedPly writes it: { count, mostFrames (the most frames any point was seen by), highest z }. */
function readFused(file) {
  const buf = fs.readFileSync(file)
  const end = buf.indexOf('end_header\n') + 'end_header\n'.length
  const count = Number(/element vertex (\d+)/.exec(buf.toString('latin1', 0, end))[1])
  let mostFrames = 0
  let top = -Infinity
  for (let i = 0; i < count; i++) {
    const o = end + 34 * i
    top = Math.max(top, buf.readFloatLE(o + 8))
    mostFrames = Math.max(mostFrames, buf.readUInt16LE(o + 24))
  }
  return { count, mostFrames, top }
}

/** A bridge over one folder of Revo Scan projects, keeping its hand choices in handFile: { bridge, made, said, logged, jobsDir }. */
function bridgeOver(folder, handFile, jobsDir) {
  const data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const made = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${handFile.length}-${made.length + 1}-${Date.now()}`, name: body.name, purpose: body.purpose, ...extra }
    made.push(job)
    return job
  }
  const said = []
  const logged = []
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), log: (l) => logged.push(l), brands: [revopoint], folders: { revopoint: folder }, intervalMs: 60_000, cells: async () => ({ where: 'cpu' }), devices: false, handFile })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('revopoint').look()
  return { bridge, made, said, logged, data }
}

const fusedOf = (jobsDir, job) => {
  const dir = path.join(jobsDir, job.id, 'input')
  return readFused(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.ply'))))
}

test('through the bridge: frames left out and put back by hand, fused with the check’s steps, and kept after a restart', async () => {
  const folder = tempDir('s2c-byhand-revo-')
  // Eight frames of one plane, each seeing the same points; frame 6 stored 30 mm above where it was taken.
  const id = '20261207100000'
  const dir = path.join(folder, id)
  const frames = Array.from({ length: 8 }, (_, i) => {
    const pose = poseOf(4 * i, [i, -i / 2, 0])
    return { pose: i === 6 ? poseOf(4 * i, [i, -i / 2, 30]) : pose, blob: pointsBlob(pose, 3000) }
  })
  fs.cpSync(makeProject({ kind: 'points', frames, lineType: 2 }), dir, { recursive: true })
  const revox = path.join(dir, '20261203120000.revox')
  fs.mkdirSync(path.join(dir, 'pointclouds'))
  fs.writeFileSync(path.join(dir, 'pointclouds', 'f.ply'), ply(5))
  fs.writeFileSync(revox, JSON.stringify({ ...JSON.parse(fs.readFileSync(revox, 'utf8')), point_clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.14mm)', point_count: 5 }] }))
  const before = snapshot(folder)
  const handFile = path.join(tempDir('s2c-byhand-data-'), 'frames-by-hand.json')
  const jobsDir = tempDir('s2c-byhand-jobs-')
  const one = bridgeOver(folder, handFile, jobsDir)
  const take = (b, fuse) => b.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', fuse: { spacing: 0.5, ...fuse } })

  // Nothing by hand yet: none listed, none in the check.
  assert.equal(one.bridge.view().scans[0].byHand, undefined)
  const r = await one.bridge.check('revopoint', { project: id })
  assert.deepEqual(r.steps.map((x) => x.id), ['leave-out:6-6'])
  // The scanner's path: every frame in order, its camera and the middle of what it saw.
  assert.deepEqual(r.path.map((p) => p[0]), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(r.path[2].slice(1, 4), [2, -1, 0])
  assert.ok(Math.abs(r.path[2][6] - 300) < 3, `frame 2 looked at the plane, z ${r.path[2][6]}`)
  assert.ok(r.path[6][6] > 325, 'frame 6 placed 30 mm above it')
  assert.deepEqual(r.hand, { project: id, out: [], kept: [], left: 0, back: 0, at: null })

  // Frames 2 and 3 left out by hand: fused with the check's step, three frames out, five fused on the plane.
  const h = one.bridge.hand('revopoint', { project: id, leave: [[2, 3]] })
  assert.deepEqual([h.out, h.kept, h.left, h.back], [[[2, 3]], [], 2, 0])
  assert.deepEqual(one.bridge.view().scans[0].byHand, { out: 2, kept: 0 })
  const j1 = await take(one.bridge, { mend: ['leave-out:6-6'] })
  assert.deepEqual(j1.capture.mended, { left: 3, placed: 0 })
  assert.match(j1.name, /, mended$/)
  assert.ok(one.logged.some((l) => /3 frames left out \(2 by hand\)/.test(l)), 'said in the log')
  let f = fusedOf(jobsDir, j1)
  assert.equal(f.mostFrames, 5)
  assert.ok(f.top < 315, 'frame 6 not fused')

  // A place fused finer than the rest (Y21), with the same steps; one that is not finer is refused, and nothing is left running.
  const at = [0, 1, 2].map((a) => r.path[0][4 + a])
  const j2 = await take(one.bridge, { mend: ['leave-out:6-6'], fine: { spacing: 0.1, places: [{ at, r: 5 }] } })
  assert.deepEqual([j2.capture.fine, j2.capture.mended], [{ spacing: 0.1, places: 1 }, { left: 3, placed: 0 }])
  assert.match(j2.name, /at 0\.5 mm, 0\.1 mm in places, mended$/)
  await assert.rejects(take(one.bridge, { fine: { spacing: 0.5, places: [{ at, r: 5 }] } }), (e) => e.status === 400 && /finer than the rest/.test(e.message))

  // Frame 6 put back against the check, and frame 2 put back: six frames on the plane, and frame 6 above it.
  const h2 = one.bridge.hand('revopoint', { project: id, back: [[2, 2], [6, 6]] })
  assert.deepEqual([h2.out, h2.kept], [[[3, 3]], [[6, 6]]])
  f = fusedOf(jobsDir, await take(one.bridge, { mend: ['leave-out:6-6'] }))
  assert.equal(f.mostFrames, 6)
  assert.ok(f.top > 325, 'frame 6 fused as Revo Scan placed it')

  // Refused: stretches that are not, frames of a project not listed, the add-on off.
  assert.throws(() => one.bridge.hand('revopoint', { project: id, leave: 'all' }), (e) => e.status === 400)
  assert.throws(() => one.bridge.hand('revopoint', { project: '../x', leave: [1] }), (e) => e.status === 404)
  one.data.addons.revopoint = false
  assert.throws(() => one.bridge.hand('revopoint', { project: id, leave: [1] }), (e) => e.status === 403)
  one.data.addons.revopoint = true
  one.bridge.stop()

  // After a restart: the choice as it was, and the next fusion takes it with no check made (frame 3 out, 6 as kept).
  const two = bridgeOver(folder, handFile, jobsDir)
  assert.deepEqual(two.bridge.handOf('revopoint', id).out, [[3, 3]])
  assert.deepEqual(two.bridge.view().scans[0].byHand, { out: 1, kept: 1 })
  const j3 = await take(two.bridge, {})
  assert.deepEqual(j3.capture.mended, { left: 1, placed: 0 })
  assert.equal(fusedOf(jobsDir, j3).mostFrames, 6)
  // Everything put back: fused as it was.
  assert.deepEqual(two.bridge.hand('revopoint', { project: id, clear: true }).out, [])
  const j4 = await take(two.bridge, {})
  assert.equal(j4.capture.mended, undefined)
  assert.equal(fusedOf(jobsDir, j4).mostFrames, 7)
  assert.equal(two.bridge.view().scans[0].byHand, undefined)
  assert.deepEqual(snapshot(folder), before, 'the project only read')
})
