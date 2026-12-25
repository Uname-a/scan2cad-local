// SPDX-License-Identifier: AGPL-3.0-only
// Cylinders, cones and balls by their numbers (public/studio/roundmaths.js, PARITY.md X11), and the numbers of a fit held to what was meant.
import test from 'node:test'
import assert from 'node:assert/strict'
import { givenOf, outlineOf, paramsOf, whyNotOf } from '../public/studio/roundmaths.js'
import { numbersOf } from '../public/studio/asmeantmaths.js'

const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a}, not ${b}`)
const bounds = { min: [0, 0, 0], max: [40, 30, 12] }

test('with nothing picked it begins as a cylinder up the middle of the scan, with a fit picked as that fit', () => {
  assert.deepEqual(givenOf(null, bounds), { kind: 'cylinder', d: 6, halfAngle: 15, length: 12, at: [20, 15, 6], dir: [0, 0, 1] })
  const tiny = givenOf(null, { min: [0, 0, 0], max: [0.8, 0.9, 0.42] })
  assert.deepEqual([tiny.d, tiny.length], [0.2, 0.4])
  assert.deepEqual(tiny.at, [0.4, 0.45, 0.21])
  assert.deepEqual(givenOf(null, { min: [-20.0077, 0.0013, 0], max: [20.0112, 30, 17.0009] }).at, [0, 15, 8.5])
  const cone = givenOf({ kind: 'cone', center: [1, 2, 3], axis: [0.00001, 0, 1], radius: 4.00004, halfAngle: 12.5, length: 9 }, bounds)
  assert.deepEqual(cone, { kind: 'cone', d: 8.0001, halfAngle: 12.5, length: 9, at: [1, 2, 3], dir: [0, 0, 1] })
  assert.equal(givenOf({ kind: 'circle', center: [0, 0, 0], normal: [1, 0, 0], radius: 5 }, bounds).kind, 'cylinder')
  // A direction off an axis by more than a scan's scatter is kept as it is.
  near(givenOf({ kind: 'cylinder', center: [0, 0, 0], axis: [0, Math.sin(0.01), Math.cos(0.01)], radius: 5, length: 5 }, bounds).dir[1], Math.sin(0.01), 1e-8)
})

test('numbers that make nothing are said: no size, no way, a cone past its point', () => {
  const good = { kind: 'cone', d: 10, halfAngle: 15, length: 12, at: [0, 0, 0], dir: [0, 0, 1] }
  assert.equal(whyNotOf(good), null)
  assert.match(whyNotOf({ ...good, d: NaN }), /diameter/)
  assert.match(whyNotOf({ ...good, length: 0 }), /length/)
  assert.match(whyNotOf({ ...good, dir: [0, 0, 0] }), /which way/)
  assert.match(whyNotOf({ ...good, halfAngle: 90 }), /90°/)
  // tan 15° × 40 / 2 = 5.36, over the radius of 5.
  assert.match(whyNotOf({ ...good, length: 40 }), /point/)
  // A ball has neither.
  assert.equal(whyNotOf({ ...good, kind: 'sphere', length: NaN, dir: [0, 0, 0] }), null)
})

test('the engine is given a kind’s own numbers and no others, and the outline has its size at both ends', () => {
  const it = { kind: 'cone', d: 10, halfAngle: 45, length: 4, at: [1, 2, 3], dir: [0, 0, 2] }
  assert.deepEqual(paramsOf(it), { d: 10, halfAngle: 45, length: 4, nx: 0, ny: 0, nz: 2, cx: 1, cy: 2, cz: 3 })
  assert.deepEqual(paramsOf({ ...it, kind: 'sphere' }), { d: 10, cx: 1, cy: 2, cz: 3 })
  assert.equal('halfAngle' in paramsOf({ ...it, kind: 'cylinder' }), false)
  const all = outlineOf(it).flat()
  const far = (z) => Math.max(...all.filter((p) => Math.abs(p[2] - z) < 1e-6).map(([x, y]) => Math.hypot(x - 1, y - 2)))
  near(far(1), 3, 1e-6)
  near(far(5), 7, 1e-6)
})

test('a fit held to what was meant is a cylinder or cone as long as its faces, measured at the middle', () => {
  const P = Float64Array.from([5, 0, 2, 0, 5, 10, -5, 0, 6])
  const c = numbersOf({ kind: 'round', P }, { at: [0, 0, 0], axis: [0, 0, 1], r: 5 })
  assert.deepEqual([c.kind, c.d, c.length, c.at], ['cylinder', 10, 8, [0, 0, 6]])
  // A cone's place is where its radius is r; 45°, it is 6 wider in radius at the middle.
  const k = numbersOf({ kind: 'cone', P }, { at: [0, 0, 0], axis: [0, 0, 1], r: 5, halfAngle: 45 })
  assert.equal(k.kind, 'cone')
  near(k.d, 22)
  assert.equal(numbersOf({ kind: 'ball', P }, { r: 3, at: [1, 1, 1] }).d, 6)
})
