// SPDX-License-Identifier: AGPL-3.0-only
// The whole scan in Studio's window (PARITY.md X12): its poses, the cut made in
// the page, where a dragged or turned plane lies, what the engine is asked for,
// and the scan written out once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { askFit, frameAt, levelsOf, makeCalls, piecePlaces, reachAlong } from '../public/studio/cutmaths.js'
import { handleOf, numberFor } from '../public/studio/handlemath.js'
import { cutOf } from '../public/studio/meshcut.js'
import { after, back, between, columns, placed, pointed } from '../public/studio/rigid.js'
import { poseOf, wholeScan } from '../src/studioscan.js'

const close = (a, b, by = 1e-9) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${a} is not ${b}`))
const Z90 = { r: [0, -1, 0, 1, 0, 0, 0, 0, 1], t: [10, 0, 5] }

test('a pose goes there and back, and the move between two is the one after the other', () => {
  close(placed(Z90, [1, 2, 3]), [8, 1, 8])
  close(placed(back(Z90), placed(Z90, [1, 2, 3])), [1, 2, 3])
  close(pointed(Z90, [1, 0, 0]), [0, 1, 0])
  const X90 = { r: [1, 0, 0, 0, 0, -1, 0, 1, 0], t: [0, 7, 0] }
  close(placed(between(Z90, X90), placed(Z90, [1, 2, 3])), placed(X90, [1, 2, 3]))
  close(placed(after(X90, Z90), [1, 2, 3]), placed(X90, placed(Z90, [1, 2, 3])))
  assert.equal(between(Z90, { ...Z90 }), null)
  assert.equal(between(null, null), null)
  assert.deepEqual(columns(null), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  assert.deepEqual(poseOf({ appliedAlignment: { rotation: Z90.r, translation: Z90.t } }), Z90)
  assert.equal(poseOf({ appliedAlignment: null }), null)
})

/** A box 0..a, 0..b, 0..c as triangles. */
function box(a, b, c) {
  const v = [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]]
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
  return Float32Array.from(quads.flatMap(([p, q, r, s]) => [p, q, r, p, r, s]).flatMap((i) => v[i]))
}

test('the cut of a box is its outline, whichever way the plane lies, and none beside it', () => {
  const P = box(30, 20, 10)
  const long = (E) => {
    let l = 0
    for (let i = 0; i < E.length; i += 6) l += Math.hypot(E[i + 3] - E[i], E[i + 4] - E[i + 1], E[i + 5] - E[i + 2])
    return l
  }
  const at = cutOf(P, { origin: [0, 0, 4], normal: [0, 0, 1] })
  assert.ok(Math.abs(long(at) - 100) < 1e-4)
  for (let i = 2; i < at.length; i += 3) assert.ok(Math.abs(at[i] - 4) < 1e-6)
  const s = Math.SQRT1_2
  assert.ok(Math.abs(long(cutOf(P, { origin: [5, 0, 0], normal: [s, 0, s] })) - 2 * (20 + 5 * Math.SQRT2)) < 1e-3)
  assert.equal(cutOf(P, { origin: [0, 0, 11], normal: [0, 0, 1] }).length, 0)
  // Through corners alone: each triangle cut at most once, no piece of it lost.
  assert.ok(Math.abs(long(cutOf(P, { origin: [0, 0, 0], normal: [2 / Math.hypot(2, 3), -3 / Math.hypot(2, 3), 0] })) - 2 * (10 + Math.hypot(30, 20))) < 1e-3)
})

const Z = { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }

test('a plane goes along its normal, or round the axis it goes through', () => {
  close(frameAt(Z, { at: 4 }).origin, [0, 0, 4])
  const r = { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 0, 1], normal: [0, -1, 0] }
  const q = frameAt(r, { turn: 90 })
  close(q.basisU, [0, 1, 0])
  close(q.normal, [1, 0, 0])
  close(q.basisV, [0, 0, 1])
  const { least, most } = reachAlong({ min: [-1, 2, 3], max: [4, 5, 9] }, [0, 0, 1], [0, 0, -1])
  assert.deepEqual([least, most], [-8, -2])
  assert.deepEqual(levelsOf([4, 1.00001, 1, 4], 9), [1, 4])
  assert.deepEqual(levelsOf([], 9), [9])
})

test('the handle of the cut: an arrow along the normal from below nought up, a dot round the axis', () => {
  const h = handleOf('cut', { value: { at: -3 }, cut: { at: [1, 2, 0], dir: [0, 0, 1], most: 8 } })
  assert.deepEqual([h.shape, h.path, h.along, h.whole], ['arrow', 'at', -3, false])
  assert.equal(numberFor(h, -4.26, 0.5), -4.5)
  assert.equal(numberFor(h, 20, 0.5), 8)
  const d = handleOf('cut', { value: { angleDeg: 0 }, cut: { turn: { centre: [0, 0, 0], axis: [0, 0, 1], start: [5, 0, 0] }, most: 360 } })
  assert.deepEqual([d.shape, d.path, numberFor(d, 0.2, 1)], ['turn', 'angleDeg', 0])
  assert.equal(handleOf('cut', { value: {}, cut: null }), null)
})

test('what the engine is asked: the cut fitted, a band, the half of one through an axis, and further levels laid on the first', () => {
  assert.deepEqual(askFit({ plane: { kind: 'world', axis: 'z' }, offsets: [2], tolerance: 0.1 }), { plane: { kind: 'world', axis: 'z' }, offsets: [2], pieces: true, tolerance: 0.1, closeGaps: 0.5 })
  assert.equal(askFit({ plane: 'XY', offsets: [0], tolerance: 0.1, detail: 0.8 }).detail, 0.8)
  // As the box asked before there was more to say.
  const [one] = makeCalls({ plane: { kind: 'bodyFace', body: 1, face: 2 }, offsets: [0], inside: -0.25, tolerance: 0.1 })
  assert.deepEqual(one, { tool: 'reverse_feature_add', args: { feature: { kind: 'sketch', plane: { kind: 'bodyFace', body: 1, face: 2 }, sketch: { fit: { chains: 'all', closeGaps: 0.5, tolerance: 0.1, level: -0.25 } } } } })
  const fit = (how) => makeCalls({ plane: { kind: 'world', axis: 'z' }, offsets: [3], tolerance: 0.1, ...how })[0].args.feature
  assert.equal(fit({}).plane.offset, 3)
  assert.deepEqual(fit({ band: 2 }).sketch.fit.through, { depth: [-2, 2] })
  assert.deepEqual(fit({ half: true }).sketch.fit.within.min, [0, -100000])
  assert.deepEqual(fit({ accept: true }).sketch.fit.accept, { sigmas: 3 })
  const [first, second] = makeCalls({ plane: { kind: 'world', axis: 'z' }, offsets: [1, 4.5], tolerance: 0.1 })
  assert.equal(first.args.feature.plane.offset, 1)
  assert.equal(second.tool, 'reverse_sketch_edit')
  assert.deepEqual([second.args.add.fit.level, second.args.add.fit.share], [3.5, 0.1])
})

test('a piece drawn on the half that is taken: cut off at the axis', () => {
  assert.deepEqual(piecePlaces({ kind: 'line', a: [-2, 0], b: [2, 4] }, true), [[[0, 2], [2, 4]]])
  assert.deepEqual(piecePlaces({ kind: 'line', a: [-2, 0], b: [-1, 4] }, true), [])
  const [run, ...more] = piecePlaces({ kind: 'arc', center: [0, 0], radius: 5, start: 0, sweep: Math.PI }, true)
  assert.equal(more.length, 0)
  assert.ok(run.every(([u]) => u >= -1e-9))
  close(run.at(-1), [0, 5], 0.02)
  assert.equal(piecePlaces({ kind: 'line', a: [-2, 0], b: [-1, 4] })[0].length, 2)
})

test('the scan is written out once: not for a pose, and again where the scan itself is another', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-scan-'))
  let scan = { fileName: 'a.stl', vertices: 30, triangles: 56, appliedAlignment: null }
  let scale = 1
  let writes = 0
  const call = async (tool, args) => {
    if (tool === 'session_state') return { json: { scan } }
    if (tool === 'scan_nearest') return { json: { point: [args.at.vertex * scale, 0, 0] } }
    writes++
    fs.writeFileSync(args.path, 'stl')
    return {}
  }
  const one = await wholeScan({ dir, call })
  assert.deepEqual([one.n, one.pose, one.triangles], [1, null, 56])
  scan = { ...scan, appliedAlignment: { rotation: Z90.r, translation: Z90.t } }
  assert.equal(await wholeScan({ dir, had: one, call }), one)
  scale = 2
  const two = await wholeScan({ dir, had: one, call })
  assert.deepEqual([two.n, two.pose, writes, fs.existsSync(one.file), fs.existsSync(two.file)], [2, Z90, 4, false, true])
  scan = null
  assert.equal(await wholeScan({ dir, had: two, call }), null)
})
