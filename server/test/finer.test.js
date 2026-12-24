// SPDX-License-Identifier: AGPL-3.0-only
// Places of a scan fused again finer than the rest (CAPTURE.md Y21): dense in the place and as asked round it, no
// point in both, the same points as a whole scan fused at each distance; what is no place refused; and in the window
// the point a click means and what a take is given.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { finerOf, fuseFrames, partFrame } from '../src/capture/fuse.js'
import { openFrames } from '../src/capture/brands/revopoint/frames.js'
import { keptCapture } from '../src/capture/capture.js'
import { captureWords } from '../src/capture/words.js'
import { fineFor, fineWrong, placeWords, placesOf, pointAt } from '../public/app/finer.js'
import { makeProject, offPlane, pointsBlob, poseOf, removeMade, tempDir } from './revoproject.js'

after(removeMade)

test('a place fused finer: dense there, as asked elsewhere, no point in both, nothing moved', async () => {
  const poses = [poseOf(0), poseOf(8, [3, -2, 1.5]), poseOf(-15, [-6, 4, -2])]
  const project = makeProject({ kind: 'points', frames: poses.map((pose) => ({ pose, blob: pointsBlob(pose, 4000) })), lineType: 2 })
  const fuse = (more) => fuseFrames(project, { open: openFrames, workDir: tempDir('s2c-finer-'), ...more }).then((r) => ({ ...r, P: Array.from({ length: r.cloud.count }, (_, i) => [...r.cloud.positions.subarray(3 * i, 3 * i + 3)]) }))
  const all = await fuse({ spacing: 4 })
  // A place round the middle of what was scanned.
  const mid = [0, 1, 2].map((a) => all.P.reduce((s, p) => s + p[a], 0) / all.P.length)
  const at = all.P.reduce((b, p) => (Math.hypot(...p.map((v, a) => v - mid[a])) < Math.hypot(...b.map((v, a) => v - mid[a])) ? p : b))
  const r = 12
  const off = (p) => Math.hypot(...p.map((v, a) => v - at[a]))
  const fine = finerOf({ spacing: 0.5, places: [{ at, r }] }, 4)
  const got = await fuse({ spacing: 4, fine })
  const near = got.P.filter((p) => off(p) <= r)
  assert.equal(got.info.fine, near.length, 'every fine point in the place, every other outside it')
  // Inside, what the whole scan fused at 0.5 mm has there but for the cells cut by its edge; outside, what 4 mm has.
  const key = (p) => p.map((v) => v.toFixed(3)).join()
  const whole = new Set((await fuse({ spacing: 0.5 })).P.map(key))
  const inner = near.filter((p) => off(p) < r - 1)
  assert.ok(inner.length > 5 * all.P.filter((p) => off(p) < r - 1).length && inner.every((p) => whole.has(key(p))), `${inner.length} points in the place`)
  const coarse = new Set(all.P.map(key))
  assert.ok(got.P.filter((p) => off(p) > r + 7).every((p) => coarse.has(key(p))))
  assert.ok(got.P.every((p) => offPlane(p) < 0.02), 'all on the plane')
  for (const k of ['normals', 'frames', 'angle', 'scatter']) assert.equal(got.cloud[k].length, (k === 'normals' ? 3 : 1) * got.cloud.count)
  const none = await fuse({ spacing: 4, fine: finerOf({ spacing: 0.5, places: [{ at: [900, 0, 0], r: 3 }] }, 4) })
  assert.deepEqual([none.cloud.count, none.info.fine], [all.cloud.count, 0])
  assert.match(none.info.warnings.join(), /No frame saw anything in the places/)
})

test('a frame parted keeps every point once, its weights with it', () => {
  const I = [1, 0, 0, 10, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const { near, far } = partFrame(new Float32Array([0, 0, 0, 5, 0, 0, -1, 0, 0]), new Float32Array([1, 2, 3]), I, [{ at: [10, 0, 0], r: 2 }])
  assert.deepEqual([[...near.points], [...near.weights], [...far.points], [...far.weights]], [[0, 0, 0, -1, 0, 0], [1, 3], [5, 0, 0], [2]])
})

test('what is no place, or not finer, is refused; none is none', () => {
  const p = { at: [0, 0, 0], r: 5 }
  assert.equal(finerOf(null, 0.3), null)
  assert.equal(finerOf({ spacing: 0.1, places: [] }, 0.3), null)
  for (const bad of [{ spacing: 0.3, places: [p] }, { spacing: 0.01, places: [p] }, { spacing: 0.1, places: [{ at: [0, 0], r: 5 }] }, { spacing: 0.1, places: [{ at: [0, 0, null], r: 0 }] }, { spacing: 0.1, places: Array(13).fill(p) }]) assert.throws(() => finerOf(bad, 0.3), (e) => e.status === 400)
})

test('kept with the job, and said in its report', () => {
  const c = keptCapture({ from: 'revopoint', software: 'Revo Scan', version: '6.1', kind: 'cloud', spacing: 0.3, fused: true, fine: { spacing: 0.08, places: 2 } })
  assert.deepEqual(c.fine, { spacing: 0.08, places: 2 })
  assert.match(captureWords(c, (k, v = {}) => k.replace(/\{(\w+)\}/g, (_, x) => v[x])), /at 0\.3 mm; finer in 2 marked places, at 0\.08 mm/)
  assert.equal('fine' in keptCapture({ from: 'revopoint', kind: 'cloud', fused: true }), false)
})

test('in the window: half the scan’s distance at first, a step unticked left out, and the point a click means', () => {
  const f = placesOf('revopoint/a', 0.3)
  assert.deepEqual([f.spacing, fineFor('revopoint/a')], [0.15, null])
  f.places.push({ at: [1, 2, 3], r: 5 }, { at: [9, 9, 9], r: 2, off: true })
  assert.deepEqual(fineFor('revopoint/a'), { spacing: 0.15, places: [{ at: [1, 2, 3], r: 5 }] })
  assert.equal(placeWords(f, f.places[0]), 'Finer at 1.0, 2.0, 3.0, 5.0 mm round it: 0.15 mm apart')
  assert.equal(fineWrong(fineFor('revopoint/a'), 0.3), null)
  assert.match(fineWrong(fineFor('revopoint/a'), 0.15), /have to be finer/)
  assert.equal(placesOf('revopoint/b', 0.05).spacing, 0.05)
  // Three points under the click: the one in front, not the one behind nor one out of reach.
  const seen = [{ x: 10, y: 10, depth: 0.9 }, { x: 12, y: 11, depth: 0.4 }, { x: 40, y: 10, depth: 0.1 }, null]
  assert.equal(pointAt(4, (i) => seen[i], 10, 10), 1)
  assert.equal(pointAt(4, (i) => seen[i], 100, 100), -1)
})
