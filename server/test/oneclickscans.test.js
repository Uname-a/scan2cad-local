// SPDX-License-Identifier: AGPL-3.0-only
// Several scans of one part in the one click (CLEANUP.md K76): placed on one
// another and merged with no question; a scan that cannot be placed for sure
// left out by a step of its own and said, the self-check not counting it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { poseOf, rawViews, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff, union } from '../bench/shapes.js'
import { readState } from '../src/cloud/clean.js'
import { writeMarkerFile } from '../src/cloud/markerfile.js'
import { applyTo, compose, invert } from '../src/cloud/register.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { BUILT_IN } from '../src/cloud/cleanpresets.js'
import { markersElsewhere } from '../src/cloud/placescans.js'
import { unsureText } from '../public/clean/unsure.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oneclickscans-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A part with something on each side to tell its sides apart (as align.test.js): a boss on top, a hole, a notch. */
const PART = diff(union(box([0, 0, 0], [60, 40, 12]), cyl('z', [45, 28, 0], 6, 11, 20)), cyl('z', [15, 15, 0], 4, -1, 13), box([30, -1, 6], [40, 10, 13]))
const DIRS = [[1, 0, 1], [-1, 0, 1]]
const POSES = [poseOf([0, 0, 0], [0, 0, 0]), poseOf([10, -5, 40], [3, 8, -2])]
const CORNERS = [[0, 0, 0], [60, 40, 12], [60, 0, 0], [0, 40, 20]]
/** The two views, each its own sample of the surface, as two scans are: not the same points twice. */
const views = (seed) => DIRS.map((d, k) => rawViews(PART, [d], [POSES[k]], { spacing: 0.6, seed: seed + k }).scans[0])
const standard = { ...BUILT_IN.find((p) => p.id === 'standard'), mesh: false }

function job(name, clouds) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  clouds.forEach((c, k) => writeCloudPly(path.join(dir, 'input', `scan${k + 1}.ply`), c, { withNormals: true }))
  return dir
}

/** How far scan b stands from where it belongs against scan a, at the part's corners (mm, the worst). */
function missBy(st, a, b) {
  // A scan's file is the part moved by the scanner's pose; its kept pose takes it back, up to one move for all.
  const found = compose(invert(st.scans[a].pose), st.scans[b].pose)
  const truth = compose(POSES[a], invert(POSES[b]))
  return Math.max(...CORNERS.map((p) => Math.hypot(...applyTo(found, ...p).map((v, i) => v - applyTo(truth, ...p)[i]))))
}

test('two scans of one part: placed by shape, merged, then tidied and checked, no question asked', async () => {
  const scans = views(9)
  const dir = job('two', scans)
  const lines = []
  await runClean({ dir, name: 'two', cleanPreset: standard }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.equal(st.preset.played, true, lines.join('\n'))
  assert.equal(st.preset.aligned.placed, 2, JSON.stringify(st.preset))
  assert.ok(missBy(st, 0, 1) < 0.1, `placed ${missBy(st, 0, 1)} mm off`)
  const merge = st.steps.find((s) => s.op === 'merge')
  assert.ok(merge && merge.by === 'app' && merge.enabled)
  assert.ok(!st.steps.some((s) => s.op === 'delete' && s.params.selection?.kind === 'scan'))
  assert.ok(st.preset.partKept >= 0.99, JSON.stringify(st.preset))
  assert.deepEqual(st.preset.unsure, [])
  assert.ok(lines.some((l) => /^Aligned: 2 of 2 scans placed, merged/.test(l)), lines.join('\n'))
  // One undo takes the tidying back, the next the placing.
  assert.ok(st.undo.length >= 2)
})

test('a scan of something else among them: left out by its own step, said unsure, not counted against the part', async () => {
  const scans = views(9)
  // A turned peg, nothing in common with the part.
  const peg = rawViews(cyl('z', [200, 0, 0], 5, 0, 30), [[0, 0, 1]], [poseOf([0, 0, 0], [0, 0, 0])], { spacing: 0.6, seed: 3 }).scans[0]
  const dir = job('other', [...scans, peg])
  const lines = []
  await runClean({ dir, name: 'other', cleanPreset: standard }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.equal(st.preset.played, true, lines.join('\n'))
  assert.equal(st.preset.aligned.placed, 2, JSON.stringify(st.preset.aligned))
  assert.ok(missBy(st, 0, 1) < 0.1, `placed ${missBy(st, 0, 1)} mm off`)
  const drop = st.steps.find((s) => s.op === 'delete' && s.params.selection?.kind === 'scan')
  assert.ok(drop && drop.params.selection.scan === 2 && drop.enabled, JSON.stringify(st.steps))
  const u = st.preset.unsure.find((x) => x.why === 'unplaced')
  assert.ok(u && u.name === 'scan3.ply' && u.at === null, JSON.stringify(st.preset.unsure))
  assert.equal(st.preset.unsure[0].why, 'unplaced')
  // Its step is not tried again, nor the part judged with the peg in it.
  assert.ok(!st.preset.tried.some((x) => x.id === drop.id))
  assert.ok(st.preset.partKept >= 0.99, JSON.stringify(st.preset))
  assert.ok(lines.some((l) => l === 'Unsure: the scan scan3.ply not placed for sure: left out'), lines.join('\n'))
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
  assert.equal(unsureText(u, t), 'the scan scan3.ply not placed for sure: left out')
})

test('placed by their marker files, the mat moved 1 mm under the part between them: fitted closely by shape after', async () => {
  const scans = views(21)
  const dir = job('markers', scans)
  // A mat of 40 markers round the part, all seen by both; for the second the part stood 1 mm along x on it.
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = Array.from({ length: 40 }, () => [-60 + 180 * rnd(), -60 + 160 * rnd(), -0.5])
  fs.writeFileSync(path.join(dir, 'input', 'scan1.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[0], ...p))))
  fs.writeFileSync(path.join(dir, 'input', 'scan2.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[1], p[0] + 1, p[1], p[2]))))
  const lines = []
  await runClean({ dir, name: 'markers', cleanPreset: standard }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.ok(lines.some((l) => l === 'By their marker files: 2 of 2 scans placed'), lines.join('\n'))
  assert.ok(lines.some((l) => /^Fitted closely after their markers: 1 of 1 moved, 2 kept placed/.test(l)), lines.join('\n'))
  assert.equal(st.preset.aligned.byMarkers, 2)
  assert.ok(missBy(st, 0, 1) < 0.1, `placed ${missBy(st, 0, 1)} mm off`)
})

test('placed by markers, a shape the close fit slides along: not settled, left out, the markers place offered (K70)', async () => {
  // A plain round bar seen from two sides: the shape holds it neither along its length nor round it.
  const bar = cyl('z', [0, 0, 0], 10, 0, 80)
  const scans = [[1, 0, 0], [0, 1, 0]].map((d, k) => rawViews(bar, [d], [POSES[k]], { spacing: 0.6, seed: 31 + k }).scans[0])
  const dir = job('slides', scans)
  // The part stood 1 mm along its length on the mat for the second.
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = Array.from({ length: 40 }, () => [-60 + 120 * rnd(), -60 + 120 * rnd(), -0.5])
  fs.writeFileSync(path.join(dir, 'input', 'scan1.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[0], ...p))))
  fs.writeFileSync(path.join(dir, 'input', 'scan2.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[1], p[0], p[1], p[2] + 1))))
  const lines = []
  await runClean({ dir, name: 'slides', cleanPreset: standard }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.ok(lines.some((l) => l === 'By their marker files: 2 of 2 scans placed'), lines.join('\n'))
  assert.ok(lines.some((l) => /^scan2\.ply: fitted closely, the fit not settled/.test(l)), lines.join('\n'))
  assert.equal(st.preset.aligned.placed, 1, JSON.stringify(st.preset.aligned))
  const drop = st.steps.find((s) => s.op === 'delete' && s.params.selection?.kind === 'scan')
  assert.ok(drop && drop.params.selection.scan === 1 && drop.enabled, JSON.stringify(st.steps))
  // What is offered is where the markers put it.
  const offered = st.preset.aligned.offered[1]
  assert.ok(offered, JSON.stringify(st.preset.aligned))
  const at = compose(invert(st.scans[0].pose), offered)
  const markers = compose(POSES[0], invert(POSES[1]))
  const off = Math.hypot(...applyTo(at, 0, 0, 40).map((v, i) => v - applyTo(markers, 0, 0, 40)[i]))
  assert.ok(Math.abs(off - 1) < 0.05, `offered ${off} mm from the part's place (the markers': 1)`)
})

test('the markers’ place is not kept where it passes through the others, though the shape is open between two places of its own (CLEANUP.md K58)', () => {
  // The plate below: laid turned over by its markers, 9 % through the other; its shape fits as well at two places.
  const plate = { pose: [], apart: 21.8, spacing: 0.6, shared: 0, ambiguous: true, here: { overlap: 0.91, inside: 0.094, score: -0.97 }, there: { overlap: 0.3, inside: 0, score: 0.3 } }
  assert.equal(markersElsewhere(plate), true)
  assert.equal(markersElsewhere({ ...plate, ambiguous: false }), true)
  // A round part, its shape open between its turns: the markers' place passes through nothing, and is kept.
  assert.equal(markersElsewhere({ ...plate, here: { overlap: 0.38, inside: 0.01, score: 0.18 } }), false)
})

test('placed by markers, the part turned over on the mat between scans: not placed so, its shape decides (K76)', async () => {
  // A D-shaped plate 40 mm across and 4 mm thick (Revo's Merge_02), a notch in its round side, alike turned over about
  // its length; a low boss on top tells its faces apart. One scan from above, one from below, both seeing the round side.
  const plate = diff(union(box([-20, -20, 0], [0, 20, 4]), cyl('z', [0, 0, 0], 20, 0, 4), cyl('z', [4, 6, 0], 7, 4, 5.5)), box([16, -3, -1], [21, 3, 5]))
  const scans = [[1, 0, 2], [1, 0, -2]].map((d, k) => rawViews(plate, [d], [POSES[k]], { spacing: 0.3, seed: 41 + k }).scans[0])
  const dir = job('turned', scans)
  // The plate turned over on the mat for the second (half round its length, through its middle): the mat, in the
  // plate's frame, turned with it; its markers then lay the plate's underside where its top was.
  const F = poseOf([180, 0, 0], [0, 0, 4])
  let seed = 5
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = Array.from({ length: 40 }, () => [-70 + 140 * rnd(), -70 + 140 * rnd(), -0.5])
  fs.writeFileSync(path.join(dir, 'input', 'scan1.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[0], ...p))))
  fs.writeFileSync(path.join(dir, 'input', 'scan2.mkf'), writeMarkerFile(mat.map((p) => applyTo(POSES[1], ...applyTo(F, ...p)))))
  const lines = []
  await runClean({ dir, name: 'turned', cleanPreset: standard }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.ok(lines.some((l) => l === 'By their marker files: 2 of 2 scans placed'), lines.join('\n'))
  assert.ok(lines.some((l) => /^scan2\.ply: where its markers put it, it passes [\d.]+ % through the others; its shape lays it .* none of its markers on theirs: the part moved on the mat, left to its shape$/.test(l)), lines.join('\n'))
  assert.equal(st.preset.aligned.byMarkers, 0, JSON.stringify(st.preset.aligned))
  // Placed right by its shape, or left out with the markers' place offered: never placed turned over (21.8 mm off).
  // The scans share only the rim, 4 mm tall: by it the plate is laid within half a millimetre at its far corners.
  const corners = [[-20, -20, 0], [-20, 20, 4], [20, 0, 0], [4, 6, 5.5]]
  const found = compose(invert(st.scans[0].pose), st.scans[1].pose)
  const truth = compose(POSES[0], invert(POSES[1]))
  const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(found, ...p).map((v, i) => v - applyTo(truth, ...p)[i]))))
  const left = st.steps.some((s) => s.op === 'delete' && s.enabled && s.params.selection?.kind === 'scan' && s.params.selection.scan === 1)
  if (left) assert.ok(st.preset.aligned.offered[1], JSON.stringify(st.preset.aligned))
  else assert.ok(miss < 0.5, `placed ${miss} mm off\n${lines.join('\n')}`)
  assert.equal(st.preset.aligned.placed, left ? 1 : 2, JSON.stringify(st.preset.aligned))
})
