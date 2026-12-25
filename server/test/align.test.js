// SPDX-License-Identifier: AGPL-3.0-only
// Aligning and merging a cleanup's scans (CLEANUP.md phase 3): the fits by
// shape, by pairs of points and by marker dots on clouds whose true poses are
// known; a symmetric part refused rather than guessed; the merge; poses kept
// with one undo and in kept lists; and a job aligned end to end.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IDENTITY, MAX_INSIDE, applyTo, asGood, compose, fitAll, fitDots, fitSteady, fitTwo, intrusion, invert, isRigid, ofSamples, pairsPose, prepareScan, turnOf, voxelFor } from '../src/cloud/register.js'
import { mergeMask } from '../src/cloud/merge.js'
import { addStep, readState, saveList, setPoses, undo, useList, writeState } from '../src/cloud/clean.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { pick, shuffled } from '../src/cloud/store.js'
import { MOST_MARKERS, markerFilesIn, readMarkerFile, writeMarkerFile } from '../src/cloud/markerfile.js'
import { MOVED_UNDER } from '../src/cloud/align.js'
import { poseOf, rawPieces, rawViews, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff, union } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-align-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A part with something on each side to tell its sides apart: a boss on top, a hole, a notch. */
const PART = diff(union(box([0, 0, 0], [60, 40, 12]), cyl('z', [45, 28, 0], 6, 11, 20)), cyl('z', [15, 15, 0], 4, -1, 13), box([30, -1, 6], [40, 10, 13]))
const CORNERS = [[0, 0, 0], [60, 40, 12], [60, 0, 0], [0, 40, 20]]
/** How far a found move leaves the corners from where they belong, after the scanner's pose (mm, the worst). */
const missBy = (T, truth) => Math.max(...CORNERS.map((p) => Math.hypot(...applyTo(compose(T, truth), ...p).map((v, a) => v - p[a]))))
const shuffledOf = (c, k) => pick(c, { order: shuffled(c.count, k + 1) })

test('poses: composed, inverted, checked rigid; three pairs fit exactly, points along a line refused', () => {
  const m = poseOf([20, -35, 110], [4, -7, 12])
  assert.ok(isRigid(m))
  assert.ok(!isRigid(m.map((v, i) => (i === 0 ? v * 1.1 : v))))
  assert.ok(compose(m, invert(m)).every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-9))
  const from = [[0, 0, 0], [60, 0, 12], [0, 40, 0], [45, 28, 20]]
  const to = from.map((p) => applyTo(m, ...p))
  const r = pairsPose(from, to)
  assert.ok(r.rms < 1e-9, `rms ${r.rms}`)
  assert.ok(r.pose.every((v, i) => Math.abs(v - m[i]) < 1e-9))
  assert.throws(() => pairsPose([[0, 0, 0], [1, 1, 1], [2, 2, 2]], [[0, 0, 0], [1, 1, 1], [2, 2, 2]]), /along a line/)
  assert.throws(() => pairsPose([[0, 0, 0], [1, 0, 0]], [[0, 0, 0], [1, 0, 0]]), /Three pairs/)
})

/** Three scans from three sides, as the scanner put them. */
const VIEWS = { dirs: [[1, 0, 1], [-1, 0, 1], [0, 1, 1]], poses: [poseOf([0, 0, 0], [0, 0, 0]), poseOf([10, -5, 40], [3, 8, -2]), poseOf([-20, 15, 120], [-10, 4, 6])] }

test('by shape: three scans from three sides, each put back within a few hundredths of a millimetre', () => {
  const { scans } = rawViews(PART, VIEWS.dirs, VIEWS.poses, { spacing: 0.6, seed: 9 })
  const sh = scans.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.ok(out[0].fixed && out[0].placed)
  for (const k of [1, 2]) {
    assert.ok(out[k].placed, `scan ${k} not placed: ${out[k].why}`)
    assert.ok(missBy(out[k].T, VIEWS.poses[k]) < 0.05, `scan ${k} missed by ${missBy(out[k].T, VIEWS.poses[k])} mm`)
    assert.ok(turnOf(compose(out[k].T, VIEWS.poses[k])) < 0.05)
    assert.ok(out[k].overlap > 0.5 && out[k].rms < 0.05, `overlap ${out[k].overlap}, rms ${out[k].rms}`)
  }
})

test('by shape: a part turned over, sharing only its sides, is put back right or refused, never put wrong', () => {
  const truth = poseOf([180, 0, 30], [5, -12, 40])
  const { pieces } = rawPieces(PART, { spacing: 0.6, seed: 4, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  if (out[1].placed) assert.ok(missBy(out[1].T, truth) < 0.05, `placed wrong, by ${missBy(out[1].T, truth)} mm`)
  else assert.ok(['conflict', 'ambiguous', 'little'].includes(out[1].why), out[1].why)
})

test('by shape: turned over and a little askew, put back right: the best fit tried turned half round as well', () => {
  // Its edges alone match it best turned end for end; turned back half round, the whole of it fits.
  const truth = poseOf([173, 11, 30], [5, -12, 40])
  const { pieces } = rawPieces(PART, { spacing: 0.6, seed: 1, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.ok(out[1].placed, `not placed: ${out[1].why}`)
  assert.ok(missBy(out[1].T, truth) < 0.05, `placed wrong, by ${missBy(out[1].T, truth)} mm`)
})

test('by shape: a thin L turned over, its wall laid on the other and its plate pointing away, is refused, not placed wrong (CLEANUP.md K57)', () => {
  // Seed 7 fitted it 135 mm off, passed: the two plates side by side, neither scan near enough the other's to
  // contradict it. Fitted the other way round, that fit is doubted.
  const thin = union(box([0, 0, 0], [70, 30, 2.5]), box([0, 0, 0], [6, 30, 15]))
  const corners = [[0, 0, 0], [70, 30, 2.5], [70, 0, 0], [0, 30, 15]]
  const truth = poseOf([166, 22, 60], [10, -12, 40])
  const { pieces } = rawPieces(thin, { spacing: 0.6, seed: 7, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[1].T, truth), ...p).map((x, a) => x - p[a]))))
  if (out[1].placed) assert.ok(miss < 0.05, `placed wrong, by ${miss.toFixed(1)} mm`)
  else assert.ok(['conflict', 'ambiguous', 'sheet'].includes(out[1].why), out[1].why)
})

test('by shape: a plate 1 mm thick seen from both sides, its two faces not laid as one (CLEANUP.md K70)', () => {
  // Its faces lie closer than the fit's gate: each point was matched with the nearest of the other's, the far face's
  // as soon as the near one's, and the scan was placed 1.0 mm off on every seed. Now matched only with a point facing
  // its way.
  const sheet = union(box([0, 0, 0], [70, 30, 1]), box([0, 0, 0], [6, 30, 15]))
  const corners = [[0, 0, 0], [70, 30, 1], [70, 0, 0], [0, 30, 15]]
  const truth = poseOf([166, 22, 60], [10, -12, 40])
  const { pieces } = rawPieces(sheet, { spacing: 0.6, seed: 1, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.ok(out[1].placed, out[1].why)
  const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[1].T, truth), ...p).map((x, a) => x - p[a]))))
  assert.ok(miss < 0.15, `placed ${miss.toFixed(2)} mm off`)
})

test('by shape: a fit refused for a doubt is still offered, made fine, for the person to judge; never placed', () => {
  // A plate 2.5 mm thick turned over: its top lies over its bottom, the far side of a sheet, which its edges alone
  // hold to it (K70), so it is not placed, but the fit is there to be looked at. Too little in common offers nothing.
  // (The 1 mm plate's seed 3 was doubted so before K70, another fit nearly as good; judged both ways, it is placed
  // right.)
  const thin = union(box([0, 0, 0], [70, 30, 2.5]), box([0, 0, 0], [6, 30, 15]))
  const truth = poseOf([166, 22, 60], [10, -12, 40])
  const { pieces } = rawPieces(thin, { spacing: 0.6, seed: 2, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.equal(out[1].placed, false)
  assert.ok(['conflict', 'ambiguous', 'sheet'].includes(out[1].why), out[1].why)
  assert.ok(out[1].doubt && isRigid(out[1].doubt.T), 'no fit offered')
  assert.equal(out[1].doubt.from, 0)
  assert.ok(out[1].doubt.overlap > 0.1 && out[1].doubt.rms < 0.5, JSON.stringify({ ...out[1].doubt, T: undefined }))
  assert.ok(out[1].T.every((x, i) => x === IDENTITY[i]), 'moved though not placed')
  assert.equal(out[0].doubt, null)
})

test('by shape: the far side of a thin plate, over the near side, is not read as passing inside it', () => {
  // A 2.5 mm plate with a wall at one end, its top scanned and its bottom: at the true pose the top lies 2.5 mm behind
  // the bottom's surface, facing the other way — the part as it is (read 43 % inside before).
  const thin = union(box([0, 0, 0], [70, 30, 2.5]), box([0, 0, 0], [6, 30, 15]))
  const truth = poseOf([152, 44, 120], [20, -12, 40])
  const { pieces } = rawPieces(thin, { spacing: 0.6, seed: 4, pose: truth })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const [top, under] = sh.map((c) => prepareScan(c.positions, c.count, v))
  assert.ok(intrusion(top, truth, under, 1.5 * v, 6 * v) < MAX_INSIDE, `${intrusion(top, truth, under, 1.5 * v, 6 * v)}`)
  // Passed through it instead (the top lowered through the plate to 2 mm below its bottom): read as out of place.
  const through = truth.slice()
  for (let a = 0; a < 3; a++) through[12 + a] -= 4.5 * truth[8 + a]
  assert.ok(intrusion(top, through, under, 1.5 * v, 6 * v) > MAX_INSIDE, `${intrusion(top, through, under, 1.5 * v, 6 * v)}`)
})

test('by shape: a plain cylinder fits as well turned any way, and is refused rather than guessed', () => {
  const { pieces } = rawPieces(cyl('z', [0, 0, 0], 20, 0, 30), { spacing: 0.6, seed: 5 })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 5000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.equal(out[1].placed, false)
  assert.equal(out[1].why, 'ambiguous')
})

test('by marker dots: matched by the distances among them, a dot missing on one', () => {
  const truth = poseOf([10, 170, -40], [8, 3, -20])
  const dots = [[3, 5, 12], [50, 8, 12], [20, 33, 12], [58, 38, 12], [10, 25, 12], [33, 20, 12], [41, 2, 0]]
  const seen = dots.slice(1).map((p, i) => applyTo(truth, ...p).map((x, a) => x + (((i * 7 + a * 3) % 5) - 2) * 0.01))
  const f = fitDots(seen, dots)
  assert.ok(f && f.matched === 6, `matched ${f?.matched}`)
  assert.ok(f.rms < 0.05)
  assert.ok(missBy(f.T, truth) < 0.1)
  assert.equal(fitDots(seen.slice(0, 2), dots), null)
})

test('marker dots by the hundred: the work of a fit is bounded, dots shared late in the list still found (AUDIT-2026-11-30 F5)', () => {
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const truth = poseOf([10, 170, -40], [8, 3, -20])
  const sheet = (n) => Array.from({ length: n }, () => [600 * rnd(), 600 * rnd(), 20 * rnd()])
  // On an even grid every pair fits hundreds of others: 480 of them took a minute, and more by the power of 4.6.
  const lattice = Array.from({ length: 480 }, (_, i) => [15 * (i % 22), 15 * Math.floor(i / 22), 0])
  const budget = { left: 2e6 }
  const t0 = Date.now()
  const g = fitDots(lattice.map((p) => applyTo(truth, ...p)), lattice, { budget })
  assert.ok(Date.now() - t0 < 20_000, `${Date.now() - t0} ms`)
  assert.ok(g && g.matched === 480, `matched ${g?.matched}`)
  assert.ok(budget.left <= 0 && budget.left > -1e6, `${budget.left} left`)
  // None left of the shared work: a fit still tries pairs at random. The last 60 of 300 are on both scans.
  const own = sheet(240)
  const both = sheet(60)
  const f = fitDots([...own, ...both], [...sheet(200), ...both].map((p) => applyTo(truth, ...p)), { budget: { left: 0 } })
  assert.ok(f && !f.ambiguous && f.matched >= 60, `matched ${f?.matched}`)
  assert.ok(CORNERS.every((p) => Math.hypot(...applyTo(f.T, ...p).map((v, a) => v - applyTo(truth, ...p)[a])) < 0.2))
  // The same markers seen by many scans: past the most a fit takes, one of each place is enough.
  const many = Array.from({ length: 20 }, () => own.map((p) => p.map((v) => v + 0.02 * rnd()))).flat()
  const m = fitDots(own.map((p) => applyTo(truth, ...p)), many)
  assert.ok(m && m.matched === 240 && !m.ambiguous, `matched ${m?.matched}`)
})

test('a marker file of more markers than a scan holds is refused, and said (AUDIT-2026-11-30 F5)', () => {
  const dir = path.join(tmp, 'mkf-many')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  const list = (n) => Array.from({ length: n }, (_, i) => [i, 2 * i, 0])
  assert.equal(readMarkerFile(writeMarkerFile(list(MOST_MARKERS))).length, MOST_MARKERS)
  fs.writeFileSync(path.join(dir, 'input', 'fuse.mkf'), writeMarkerFile(list(MOST_MARKERS + 1)))
  fs.writeFileSync(path.join(dir, 'input', 'a_markers.txt'), list(MOST_MARKERS + 1).map((p) => p.join(' ')).join('\n'))
  const r = markerFilesIn(dir, [{ k: 0, name: 'a.ply' }])
  assert.equal(r.frame, null)
  assert.equal(r.byScan.size, 0)
  assert.deepEqual(r.bad, ['a_markers.txt (2,001 markers, more than the 2,000 a scan holds)', 'fuse.mkf (2,001 markers, more than the 2,000 a scan holds)'])
})

test('Revo Scan marker files: a scan’s own list by its name; two sharing two markers placed through the mat’s frame', async () => {
  const dir = path.join(tmp, 'mkf')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const truth = VIEWS.poses[2]
  const { scans } = rawViews(PART, [VIEWS.dirs[0], VIEWS.dirs[2]], [VIEWS.poses[0], truth], { spacing: 0.8, seed: 5 })
  writeCloudPly(path.join(dir, 'input', 'a_top.ply'), scans[0])
  writeCloudPly(path.join(dir, 'input', 'b_under.ply'), scans[1])
  // A mat of 90 markers round the part; the top saw its left side, the underside its right, two in common.
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = Array.from({ length: 90 }, () => [-120 + 300 * rnd(), -130 + 300 * rnd(), -0.5])
  const mid = mat.filter((p) => p[0] > 25 && p[0] < 35).slice(0, 2)
  const jitter = (p, i) => p.map((x, a) => x + (((i * 7 + a * 3) % 5) - 2) * 0.01)
  const left = [...mat.filter((p) => p[0] < 25), ...mid].map((p, i) => jitter(applyTo(VIEWS.poses[0], ...p), i))
  const right = [...mat.filter((p) => p[0] > 35), ...mid].map((p, i) => jitter(applyTo(truth, ...p), i))
  assert.ok(left.length > 20 && right.length > 20 && mid.length === 2)
  fs.writeFileSync(path.join(dir, 'input', 'a_top.mkf'), writeMarkerFile(left))
  fs.writeFileSync(path.join(dir, 'input', 'B_UNDER.mkf'), writeMarkerFile(right))
  fs.writeFileSync(path.join(dir, 'input', 'notes.mkf'), Buffer.from('not markers'))
  assert.deepEqual(readMarkerFile(writeMarkerFile(left)), left)
  await runClean({ dir, name: 'part' }, { log: () => {}, stage: () => {} })
  assert.equal(readState(dir).scans.length, 2, 'a marker file is not a scan')
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: () => {} })
  // Two markers in common: not placed.
  let p = await clean.align('j', { how: 'markers' })
  assert.deepEqual(p.bad, ['notes.mkf'])
  assert.equal(p.frame, null)
  assert.ok(p.scans.every((s) => s.listed))
  assert.equal(p.scans.find((s) => !s.fixed).placed, false)
  // The mat measured on its own, in a frame of its own (a global-marker project's fuse.mkf): each fitted onto it.
  const own = poseOf([30, -60, 145], [200, 40, -15])
  fs.writeFileSync(path.join(dir, 'input', 'fuse.mkf'), writeMarkerFile(mat.map((q) => applyTo(own, ...q))))
  p = await clean.align('j', { how: 'markers' })
  assert.ok(p.frame?.used && p.frame.name === 'fuse.mkf' && p.frame.markers === 90, JSON.stringify(p.frame))
  // Nothing locked: the frame on the scan that fits it best, held still (the underside, with more markers); the top
  // placed on the underside.
  assert.equal(p.frame.on, 1)
  const top = p.scans.find((s) => s.k === 0)
  assert.ok(top.placed && !top.fixed && top.matched >= 20, JSON.stringify(top))
  // It lies on the other scan as it should: not moved on the mat (K59).
  assert.ok(top.onOthers > 0.5 && !top.moved, JSON.stringify(top))
  assert.ok(missBy(invert(top.delta), truth) < 0.1, `missed by ${missBy(invert(top.delta), truth)} mm`)
  // The top locked: the frame placed where it stands, the underside on it.
  await clean.changeScan('j', 0, { locked: true })
  p = await clean.align('j', { how: 'markers' })
  assert.equal(p.frame.on, 0)
  const under = p.scans.find((s) => s.k === 1)
  assert.ok(under.placed && !under.fixed && under.matched >= 20, JSON.stringify(under))
  assert.ok(missBy(under.delta, truth) < 0.1, `missed by ${missBy(under.delta, truth)} mm`)
})

test('merge: where two scans hold one surface the better seen stays; beyond the overlap nothing goes', () => {
  // Two scans of a flat 40 × 20: the first, rough, on x 0–30; the second, smooth, on x 10–40.
  const pts = []
  const scan = []
  let s = 1
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  for (const [k, x0, x1, noise, o] of [[0, 0, 30, 0.08, 0], [1, 10, 40, 0.01, 0.17]]) {
    for (let x = x0 + o; x <= x1; x += 0.4) {
      for (let y = o; y <= 20; y += 0.4) {
        pts.push(x, y, rnd() * noise)
        scan.push(k)
      }
    }
  }
  const cloud = { positions: Float32Array.from(pts), scan: Uint8Array.from(scan), count: scan.length }
  const r = mergeMask(cloud)
  let goneOverlap = 0
  let goneElsewhere = 0
  let secondGone = 0
  for (let i = 0; i < cloud.count; i++) {
    if (!r.mask[i]) continue
    const x = cloud.positions[3 * i]
    if (cloud.scan[i] === 1) secondGone++
    else if (x > 11 && x < 29) goneOverlap++
    else if (x < 9) goneElsewhere++
  }
  assert.ok(goneOverlap > 1500, `only ${goneOverlap} of the rough scan's overlap went`)
  assert.equal(goneElsewhere, 0)
  assert.ok(secondGone < 100, `${secondGone} of the smooth scan went`)
  // One scan: nothing to merge.
  assert.equal(mergeMask({ ...cloud, scan: new Uint8Array(cloud.count) }).mask.reduce((a, b) => a + b, 0), 0)
})

test('poses: kept with one undo, refused when locked or not rigid, and in kept lists by the scan’s name', () => {
  const m = poseOf([0, 0, 90], [10, 0, 0])
  let s = { scans: [{ k: 0, name: 'a.ply', pose: [...IDENTITY], locked: true }, { k: 1, name: 'b.ply', pose: [...IDENTITY], locked: false }], steps: [], undo: [], redo: [], saved: [], mesh: { steps: [] } }
  assert.throws(() => setPoses(s, { 0: m }), /locked/)
  assert.throws(() => setPoses(s, { 1: m.map((v) => v * 2) }), /turns and moves/)
  s = setPoses(s, { 1: m })
  assert.deepEqual(s.scans[1].pose, m)
  s = addStep(s, { op: 'strays', params: {} }).state
  s = saveList(s, 'placed')
  s = undo(undo(s))
  assert.deepEqual(s.scans[1].pose, [...IDENTITY])
  assert.equal(s.steps.length, 0)
  s = useList(s, 'placed')
  assert.deepEqual(s.scans[1].pose, m)
  assert.equal(s.steps.length, 1)
})

test('a job: two scans of a part, aligned as a proposal, kept, merged; the gaps measured', async () => {
  const dir = path.join(tmp, 'job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const truth = VIEWS.poses[2]
  const { scans } = rawViews(PART, [VIEWS.dirs[0], VIEWS.dirs[2]], [VIEWS.poses[0], truth], { spacing: 0.6, seed: 4 })
  writeCloudPly(path.join(dir, 'input', 'a_top.ply'), scans[0])
  writeCloudPly(path.join(dir, 'input', 'b_under.ply'), scans[1])
  await runClean({ dir, name: 'part' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: () => {} })
  // The top held still (locked), the underside placed: nothing kept yet.
  await clean.changeScan('j', 0, { locked: true })
  const p = await clean.align('j', { how: 'auto' })
  const under = p.scans.find((x) => x.k === 1)
  assert.ok(under.placed, `not placed: ${under.why}`)
  assert.ok(missBy(under.delta, truth) < 0.1, `missed by ${missBy(under.delta, truth)} mm`)
  assert.deepEqual(readState(dir).scans[1].pose, [...IDENTITY])
  // Kept: the cloud played again from the scans so placed; then merged.
  let v = await clean.setPoses('j', { 1: under.pose })
  assert.ok(missBy(v.scans[1].pose, truth) < 0.1)
  const before = v.current.count
  const g = await clean.gaps('j', { first: 20000 })
  assert.equal(g.values.length, Math.min(20000, before))
  assert.ok(g.scans.every((x) => x.overlap > 0.2), JSON.stringify(g.scans))
  v = await clean.addStep('j', { op: 'merge', params: {} })
  assert.ok(v.current.count < before && v.current.count > before * 0.5, `${before} → ${v.current.count}`)
  // Undone: back where it stood before it was kept.
  await clean.undo('j')
  v = await clean.undo('j')
  assert.deepEqual(v.scans[1].pose, [...IDENTITY])
  // Three pairs on it, the fine fit after.
  const at = [[0, 0, 12], [60, 40, 12], [0, 40, 0], [45, 28, 20]]
  const pr = await clean.align('j', { how: 'pairs', move: 1, pairs: at.map((q) => ({ from: applyTo(truth, ...q).map((x) => x + 0.3), to: q })), fine: true })
  assert.ok(pr.rms < 1, `pairs rms ${pr.rms}`)
  assert.ok(pr.fine?.used, JSON.stringify(pr.fine))
  assert.ok(missBy(pr.delta, truth) < 0.1, `missed by ${missBy(pr.delta, truth)} mm`)
  writeState(dir, readState(dir))
})

test('markers picked by hand: a mat laid out in rows, refused by itself as ambiguous, placed right by three picks in any order (CLEANUP.md K69)', async () => {
  const dir = path.join(tmp, 'mkf-picked')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const truth = VIEWS.poses[2]
  const { scans } = rawViews(PART, [VIEWS.dirs[0], VIEWS.dirs[2]], [VIEWS.poses[0], truth], { spacing: 0.8, seed: 5 })
  writeCloudPly(path.join(dir, 'input', 'a_top.ply'), scans[0])
  writeCloudPly(path.join(dir, 'input', 'b_under.ply'), scans[1])
  // A mat of markers in rows 20 mm apart: the top saw columns 0 to 3, the underside 1 to 4. Matched by the distances
  // alone, one column along lays four columns on four, the truth three on three: the automatic match is refused.
  const at = (c, r) => [-50 + 20 * c, -40 + 20 * r, -0.5]
  const cells = (c0, c1) => Array.from({ length: (c1 - c0 + 1) * 5 }, (_, i) => [c0 + Math.floor(i / 5), i % 5])
  fs.writeFileSync(path.join(dir, 'input', 'a_top.mkf'), writeMarkerFile(cells(0, 3).map(([c, r]) => applyTo(VIEWS.poses[0], ...at(c, r)))))
  fs.writeFileSync(path.join(dir, 'input', 'b_under.mkf'), writeMarkerFile(cells(1, 4).map(([c, r]) => applyTo(truth, ...at(c, r)))))
  await runClean({ dir, name: 'part' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: () => {} })
  const auto = (await clean.align('j', { how: 'markers' })).scans.find((s) => !s.fixed)
  assert.ok(!auto.placed && auto.ambiguous, JSON.stringify(auto))
  // Clicked near three markers on the underside and four on the top (one more), in another order, a millimetre or so
  // off their centres.
  const off = (p, i) => p.map((x, a) => x + [0.9, -0.7, 0.4][(i + a) % 3])
  const from = [[1, 0], [3, 1], [2, 4]].map(([c, r], i) => off(applyTo(truth, ...at(c, r)), i))
  const to = [[2, 4], [3, 3], [1, 0], [3, 1]].map(([c, r], i) => off(applyTo(VIEWS.poses[0], ...at(c, r)), i))
  const r = await clean.align('j', { how: 'picked', move: 1, onto: 0, from, to, fine: false })
  assert.deepEqual(r.snapped, [3, 4])
  assert.equal(r.picked, 3)
  // Placed on every marker the two share, three columns of five.
  assert.equal(r.matched, 15, JSON.stringify(r))
  assert.ok(r.rms < 0.01, JSON.stringify(r))
  assert.ok(missBy(r.delta, truth) < 0.05, `missed by ${missBy(r.delta, truth)} mm`)
  // Picks that are not the same markers on each: refused.
  await assert.rejects(clean.align('j', { how: 'picked', move: 1, onto: 0, from, to: [[0, 0], [0, 1], [3, 4]].map(([c, rr]) => applyTo(VIEWS.poses[0], ...at(c, rr))), fine: false }), /do not match/)
  await assert.rejects(clean.align('j', { how: 'picked', move: 1, onto: 0, from: from.slice(0, 2), to, fine: false }), /Three markers at least/)
})

test('a part moved on its mat between scans: the markers fit, the part does not lie on the other, and it is said (CLEANUP.md K59)', async () => {
  const dir = path.join(tmp, 'mkf-moved')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const truth = VIEWS.poses[2]
  const { scans } = rawViews(PART, [VIEWS.dirs[0], VIEWS.dirs[2]], [VIEWS.poses[0], truth], { spacing: 0.8, seed: 5 })
  // The part slid 60 mm along the mat before the second scan; the mat did not move.
  const slid = applyTo(truth, 60, 0, 0).map((x, a) => x - applyTo(truth, 0, 0, 0)[a])
  for (let i = 0; i < scans[1].count; i++) for (let a = 0; a < 3; a++) scans[1].positions[3 * i + a] += slid[a]
  writeCloudPly(path.join(dir, 'input', 'a_top.ply'), scans[0])
  writeCloudPly(path.join(dir, 'input', 'b_under.ply'), scans[1])
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = Array.from({ length: 90 }, () => [-120 + 300 * rnd(), -130 + 300 * rnd(), -0.5])
  fs.writeFileSync(path.join(dir, 'input', 'a_top.mkf'), writeMarkerFile(mat.map((q) => applyTo(VIEWS.poses[0], ...q))))
  fs.writeFileSync(path.join(dir, 'input', 'b_under.mkf'), writeMarkerFile(mat.map((q) => applyTo(truth, ...q))))
  await runClean({ dir, name: 'part' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: () => {} })
  const p = await clean.align('j', { how: 'markers' })
  const placed = p.scans.find((s) => !s.fixed)
  assert.ok(placed.placed && placed.matched >= 20, JSON.stringify(placed))
  assert.ok(placed.onOthers < MOVED_UNDER && placed.moved, JSON.stringify(placed))
})

test('a pair fitted from two samples at least, the fit they agree on taken (K58)', () => {
  const { scans } = rawViews(PART, VIEWS.dirs.slice(0, 2), VIEWS.poses.slice(0, 2), { spacing: 0.6, seed: 9 })
  const sh = scans.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const [a, b] = sh.map((c) => prepareScan(c.positions, c.count, v))
  const f = fitSteady(a, b, { seed: 5 })
  assert.ok(f && f.samples >= 2 && f.samples <= 3, `samples ${f?.samples}`)
  assert.ok(!f.ambiguous && f.overlap > 0.3, `overlap ${f.overlap}`)
  // The one taken is one of its samples, the same as the first where the first two agree.
  const first = fitTwo(a, b, { seed: 5 })
  if (f.samples === 2) assert.ok(Math.hypot(...[12, 13, 14].map((q) => f.T[q] - first.T[q])) < 2 * v)
})

/** The points of a cloud for which keep(x, y, z) holds, x y z as the part stood before pose moved it. */
const keepWhere = (c, pose, keep) => {
  const back = invert(pose)
  const mask = new Uint8Array(c.count)
  for (let i = 0; i < c.count; i++) mask[i] = keep(...applyTo(back, c.positions[3 * i], c.positions[3 * i + 1], c.positions[3 * i + 2])) ? 1 : 0
  return pick(c, { mask })
}

test('by shape: a sheet seen from each side, each scan seeing part of its walls, is offered, not placed: its edges alone hold it across the sheet (CLEANUP.md K70)', () => {
  // As Revo's Merge_01, a 2.1 mm sheet turned over: each scan sees one face and the walls of its edges and holes part
  // way down, so the two share only a band of wall, all of it facing across the sheet. Its best fit was offered 64 mm
  // off, turned the wrong way over, its faces laid as one (scored on any point near, not one facing its way, and
  // judged one way round only); this sheet, once found, was placed 0.6 mm off along its normal. Its outline is not
  // the same turned over (a notch on one side): one that is cannot be told from its two faces laid as one.
  const holes = [10, 22, 34, 46].map((x, k) => cyl('z', [x, k % 2 ? 13 : 7, 0], 2.5, -1, 3))
  const sheet = diff(union(box([0, 0, 0], [56, 20, 2]), cyl('z', [56, 7, 0], 7, 0, 2)), ...holes, box([18, -1, -1], [30, 5, 3]))
  const corners = [[0, 0, 0], [63, 7, 2], [0, 20, 0], [56, 20, 2]]
  const truth = poseOf([175, 12, 70], [10, -12, 40])
  const { pieces } = rawPieces(sheet, { spacing: 0.4, seed: 2, pose: truth })
  const top = keepWhere(pieces[0], IDENTITY, (x, y, z) => z > 0.6)
  const under = keepWhere(pieces[1], truth, (x, y, z) => z < 1.4)
  const sh = [top, under].map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  const missOf = (T) => Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(T, truth), ...p).map((x, a) => x - p[a]))))
  assert.equal(out[1].placed, false)
  assert.equal(out[1].why, 'sheet')
  assert.ok(out[1].doubt && missOf(out[1].doubt.T) < 1, `offered ${out[1].doubt && missOf(out[1].doubt.T).toFixed(2)} mm off`)
  assert.ok(out[1].T.every((x, i) => x === IDENTITY[i]), 'moved though not placed')
})

test('by shape: a sheet seen from each side is not laid turned over on itself, its two faces as one (CLEANUP.md K70)', () => {
  // At this pose and seed its underside, turned over, lay 70 % on its top and passed through nothing (the truth 23 %,
  // its walls alone): placed 82 mm off. A sheet's pair fit is now checked the other way round, which lands near the
  // truth: refused.
  const holes = [10, 22, 34, 46].map((x, k) => cyl('z', [x, k % 2 ? 13 : 7, 0], 2.5, -1, 3))
  const sheet = diff(union(box([0, 0, 0], [56, 20, 2]), cyl('z', [56, 7, 0], 7, 0, 2)), ...holes, box([18, -1, -1], [30, 5, 3]))
  const corners = [[0, 0, 0], [63, 7, 2], [0, 20, 0], [56, 20, 2]]
  const truth = poseOf([166, 22, 60], [10, -12, 40])
  const { pieces } = rawPieces(sheet, { spacing: 0.4, seed: 1, pose: truth })
  const sh = [keepWhere(pieces[0], IDENTITY, (x, y, z) => z > 0.6), keepWhere(pieces[1], truth, (x, y, z) => z < 1.4)].map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[1].T, truth), ...p).map((x, a) => x - p[a]))))
  if (out[1].placed) assert.ok(miss < 0.1 + 0.4, `placed ${miss.toFixed(1)} mm off`)
  else assert.ok(['ambiguous', 'conflict', 'sheet'].includes(out[1].why), out[1].why)
})

/** A cup with a ring of twelve lugs, as Revo's Merge_03: it fits nearly as well turned a lug along. */
const lugs = Array.from({ length: 12 }, (_, k) => {
  const a = (k * Math.PI) / 6
  const [x, y] = [24 * Math.cos(a), 24 * Math.sin(a)]
  return box([x - 2.5, y - 2.5, 8], [x + 2.5, y + 2.5, 14])
})
const CUP = diff(union(cyl('z', [0, 0, 0], 22, 0, 30), ...lugs), cyl('z', [0, 0, 0], 19, 2, 31))
const CUP_CORNERS = [[22, 0, 0], [-22, 0, 30], [0, 26.5, 14], [0, -22, 30]]

/** Marker dots in a ring about (cx, cy) at height z, radii r0 to r1, as on a turntable or a frame. */
const ringOf = (count, [cx, cy], r0, r1, z, seed) => {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  return Array.from({ length: count }, () => {
    const a = 2 * Math.PI * rnd()
    const r = r0 + (r1 - r0) * rnd()
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), z]
  })
}

test('by shape: a cup with a ring of lugs, seen from two sides, is placed right or refused, never placed a lug along (CLEANUP.md K70)', () => {
  // As Revo's cup (Merge_03), placed turned 30° about its axis on one seed of four and doubted on none.
  const poses = [poseOf([0, 0, 0], [0, 0, 0]), poseOf([8, -6, 37], [4, 9, -3])]
  const { scans } = rawViews(CUP, [[1, 0, 0.4], [-0.5, 0.86, 0.4]], poses, { spacing: 0.5, seed: 3 })
  const sh = scans.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  const miss = Math.max(...CUP_CORNERS.map((p) => Math.hypot(...applyTo(compose(out[1].T, poses[1]), ...p).map((x, a) => x - p[a]))))
  if (out[1].placed) assert.ok(miss < 0.1 + 0.5, `placed ${miss.toFixed(2)} mm off`)
  else assert.ok(['ambiguous', 'conflict', 'sheet', 'little'].includes(out[1].why), out[1].why)
})

test('two fits told apart by what passes inside only where the count can tell (CLEANUP.md K58)', () => {
  const n = 7774
  const fit = (overlap, within, rms = 0.2) => ({ overlap, inside: within / n, scatter: Math.sqrt(within) / n, score: overlap - (20 * within) / n, rms })
  // Revo's cup and its turntable, two turns of it: 14 points inside against 21, placed 70 mm off as told apart.
  assert.ok(asGood(fit(0.111, 21), fit(0.111, 14)))
  // Where much passes inside, or little lies on the other, it is told as before.
  assert.ok(!asGood(fit(0.111, 100), fit(0.111, 14)))
  assert.ok(!asGood(fit(0.9, 590), fit(0.35, 5)))
  assert.ok(!asGood(fit(0.3, 0), fit(0.5, 0)))
  // As good, but for a point or two past what may pass inside: still another place it could be.
  assert.ok(asGood(fit(0.6, 0.0205 * n), fit(0.6, 0.0185 * n)))
  assert.ok(!asGood(fit(0.6, 0.0205 * n, 0.4), fit(0.6, 0.0185 * n)))
})

test('of a pair’s samples: the fit two agree on, in doubt where either is or where the third is as good elsewhere (CLEANUP.md K58)', () => {
  const fit = (at, overlap, inside, more) => ({ at, overlap, inside, score: overlap - 20 * inside, scatter: 0.0005, rms: 0.1, ambiguous: false, ...more })
  const same = (a, b) => (!a && !b) || Boolean(a && b && a.at === b.at)
  const of = (...runs) => ofSamples(runs, same)
  const [good, again, poor] = [fit(1, 0.35, 0), fit(1, 0.34, 0), fit(2, 0.2, 0)]
  assert.deepEqual([of(again, good).overlap, of(again, good).ambiguous], [0.35, false])
  assert.deepEqual([of(good, poor, again).at, of(good, poor, again).ambiguous], [1, false])
  // One of the two found a rival as good, the better scored did not.
  assert.equal(of(good, { ...again, ambiguous: true }).ambiguous, true)
  // The third elsewhere as good; all three apart; nothing found by two, or by any.
  assert.deepEqual([of(good, fit(2, 0.36, 0), again).at, of(good, fit(2, 0.36, 0), again).ambiguous], [2, true])
  assert.deepEqual([of(good, poor, fit(3, 0.1, 0)).at, of(good, poor, fit(3, 0.1, 0)).ambiguous], [1, true])
  assert.equal(of(null, good, null), null)
  assert.equal(of(null, null), null)
})

test('by shape: a round table seen under a cup, and by itself with strays about it, fits at any turn: offered, never placed (CLEANUP.md K58)', () => {
  // As Revo's cup: the two scans share the turntable alone, and the strays that happen to pass inside it told one turn
  // from the next. It was placed 79 mm off.
  let s = 7919
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const off = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  const at = (r, t, z) => [r * Math.cos(t), r * Math.sin(t), z]
  const spots = Array.from({ length: 14 }, () => at(45 * Math.sqrt(rnd()), 2 * Math.PI * rnd(), 0))
  const table = (from) => {
    const out = []
    for (let i = 0; i < 12723; i++) {
      const r = 45 * Math.sqrt(rnd())
      const t = 2 * Math.PI * rnd()
      if (r > from) out.push(at(r, t, 0.03 * off()))
    }
    for (let i = 0; i < 2828; i++) {
      const t = 2 * Math.PI * rnd()
      out.push([(45 + 0.03 * off()) * Math.cos(t), (45 + 0.03 * off()) * Math.sin(t), -5 * rnd()])
    }
    return out
  }
  const first = table(18).filter((p) => !spots.some((h) => Math.hypot(p[0] - h[0], p[1] - h[1]) < 4))
  for (let i = 0; i < 15834; i++) {
    const t = 2 * Math.PI * rnd()
    first.push(at(18 + (Math.cos(12 * t) > 0.5 ? 1.5 : 0) + 0.03 * off(), t, 70 * rnd()))
  }
  const second = table(30)
  for (let i = 0; i < 20; i++) {
    const p = at(30 + 15 * rnd(), 2 * Math.PI * rnd(), (rnd() < 0.5 ? -1 : 1) * (3 + 5 * rnd()))
    for (let k = 0; k < 6; k++) second.push(p.map((x) => x + 0.8 * off()))
  }
  const pose = poseOf([5, 12, 110], [4, -9, 6])
  const sh = [first, second.map((p) => applyTo(pose, ...p))].map((l, k) => shuffledOf({ positions: Float32Array.from(l.flat()), count: l.length }, k))
  const v = voxelFor(sh[0].positions, sh[0].count, 2500)
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  assert.equal(out[1].placed, false, 'placed at a turn nothing tells')
  assert.equal(out[1].why, 'ambiguous')
})

test('by shape: a plate turned over between scans is found where another fit hides the one passing inside (CLEANUP.md K58)', () => {
  // As Revo's D-shaped plate: laid turned over it passes through the other, and turned half round from there it is
  // right; a fit beside the other, passing through nothing, kept that from being tried. It was offered 25 mm off.
  const plate = diff(union(box([0, 0, 0], [28, 40, 10]), cyl('z', [28, 20, 0], 20, 0, 10)), cyl('z', [24, 20, 0], 13, 7, 11))
  const pose = poseOf([166, 22, 60], [10, -12, 40])
  const { pieces } = rawPieces(plate, { spacing: 0.4, seed: 4, pose })
  const sh = pieces.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 2500)
  const [, at] = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0] })
  const T = at.placed ? at.T : at.doubt?.T
  assert.ok(T, `nothing offered: ${at.why}`)
  const miss = Math.max(...[[0, 0, 0], [48, 20, 10], [0, 40, 0], [28, 0, 10]].map((p) => Math.hypot(...applyTo(compose(T, pose), ...p).map((x, a) => x - p[a]))))
  assert.ok(miss < 0.1 + 0.4, `${at.placed ? 'placed' : 'offered'} ${miss.toFixed(2)} mm off`)
})

test('by shape and markers: the cup its shape leaves open, its turn told by the turntable’s markers; the cup turned on them, never placed so (CLEANUP.md K70)', () => {
  // Revo's cup: by shape its scans fit as well at every turn of 30°; the markers its first and third scans share (32)
  // tell the turn. Where the cup was turned on the turntable between the scans, the markers put it 37° off, and the
  // shape does not agree.
  const poses = [poseOf([0, 0, 0], [0, 0, 0]), poseOf([8, -6, 37], [4, 9, -3])]
  const { scans } = rawViews(CUP, [[1, 0, 0.4], [-0.5, 0.86, 0.4]], poses, { spacing: 0.5, seed: 3 })
  const sh = scans.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const prepared = sh.map((c) => prepareScan(c.positions, c.count, v))
  const table = ringOf(24, [0, 0], 30, 60, -0.5, 11)
  const missOf = (T) => Math.max(...CUP_CORNERS.map((p) => Math.hypot(...applyTo(compose(T, poses[1]), ...p).map((x, a) => x - p[a]))))
  const kept = fitAll(prepared, { fixed: [0], markers: (i) => table.map((p) => applyTo(poses[i], ...p)) })
  assert.ok(kept[1].placed, `not placed: ${kept[1].why}`)
  assert.ok(missOf(kept[1].T) < 0.1 + 0.5, `placed ${missOf(kept[1].T).toFixed(2)} mm off`)
  const turned = poseOf([0, 0, -37], [0, 0, 0])
  const moved = fitAll(prepared, { fixed: [0], markers: (i) => table.map((p) => applyTo(poses[i], ...(i ? applyTo(turned, ...p) : p))) })
  if (moved[1].placed) assert.ok(missOf(moved[1].T) < 0.1 + 0.5, `placed ${missOf(moved[1].T).toFixed(2)} mm off`)
  else assert.ok(['ambiguous', 'conflict', 'little'].includes(moved[1].why), moved[1].why)
})

test('by shape and markers: a sheet’s far side, held in a frame of markers turned over with it, placed by them; turned in the frame alone, still offered (CLEANUP.md K70)', () => {
  // Its shape holds the far side only by the walls of its edges, loosely along its normal (offered 0.6 mm off);
  // markers both scans see, where the part did not move on them, hold it.
  const holes = [10, 22, 34, 46].map((x, k) => cyl('z', [x, k % 2 ? 13 : 7, 0], 2.5, -1, 3))
  const sheet = diff(union(box([0, 0, 0], [56, 20, 2]), cyl('z', [56, 7, 0], 7, 0, 2)), ...holes, box([18, -1, -1], [30, 5, 3]))
  const corners = [[0, 0, 0], [63, 7, 2], [0, 20, 0], [56, 20, 2]]
  const truth = poseOf([175, 12, 70], [10, -12, 40])
  const { pieces } = rawPieces(sheet, { spacing: 0.4, seed: 2, pose: truth })
  const top = keepWhere(pieces[0], IDENTITY, (x, y, z) => z > 0.6)
  const under = keepWhere(pieces[1], truth, (x, y, z) => z < 1.4)
  const sh = [top, under].map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const prepared = sh.map((c) => prepareScan(c.positions, c.count, v))
  const frame = ringOf(16, [30, 10], 42, 55, 1, 5)
  const missOf = (T) => Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(T, truth), ...p).map((x, a) => x - p[a]))))
  const held = fitAll(prepared, { fixed: [0], markers: (i) => (i ? frame.map((p) => applyTo(truth, ...p)) : frame) })
  assert.ok(held[1].placed, `not placed: ${held[1].why}`)
  assert.ok(held[1].byMarkers >= 4, `by ${held[1].byMarkers} markers`)
  assert.ok(missOf(held[1].T) < 0.1 + 0.4, `placed ${missOf(held[1].T).toFixed(2)} mm off`)
  // Turned over in the frame alone: half round its long axis, through its middle.
  const flip = compose(poseOf([0, 0, 0], [28, 10, 1]), compose(poseOf([180, 0, 0], [0, 0, 0]), poseOf([0, 0, 0], [-28, -10, -1])))
  const loose = fitAll(prepared, { fixed: [0], markers: (i) => (i ? frame.map((p) => applyTo(truth, ...applyTo(flip, ...p))) : frame) })
  assert.equal(loose[1].placed, false)
  assert.equal(loose[1].why, 'sheet')
})
