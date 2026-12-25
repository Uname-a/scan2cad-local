// SPDX-License-Identifier: AGPL-3.0-only
// The holes of an outline left solid in it, for they are drilled after along their own axis (holeregions.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drilledAfter, solidInside } from '../src/holeregions.js'

/** A 40 × 40 slab from 0 to 20 along z, cut half way: its outline and the holes the cut shows, each [min, max] of its box. */
const frame = { origin: [0, 0, 10], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
const plate = (...holes) => [{ key: 'plate', holes: holes.length, min: [-20, -20], max: [20, 20] }, ...holes.map(([min, max], k) => ({ key: `h${k}`, holes: 0, min, max }))]
const filled = (regions, holes, more = {}) => drilledAfter({ regions, solid: ['plate'], frame, i: 2, lo: 0, hi: 20, holes, ...more })
const rad = Math.PI / 180

test('a leaning hole is left to be drilled: whole, or the piece the cut leaves where it runs across its floor', () => {
  // Ø8, 25° off z in x, its axis through the cut's middle: its section there 8 wide and 8 / cos 25° long.
  const d = [Math.sin(25 * rad), 0, Math.cos(25 * rad)]
  const hole = (from, to) => ({ dir: d, start: d.map((v, k) => v * from + [0, 0, 10][k]), end: d.map((v, k) => v * to + [0, 0, 10][k]), radius: 4 })
  const half = 4 / Math.cos(25 * rad)
  const whole = [[-half, -4], [half, 4]]
  assert.deepEqual(filled(plate(whole), [hole(-10, 10)]), ['h0'], 'one that goes through: no straight cut makes it')
  // The bench's hexes: blind, its floor across the cut: only what is on this side of it.
  const piece = [[0.8, -4], [half, 4]]
  assert.deepEqual(filled(plate(piece), [hole(0.4, 12)]), ['h0'])
  // A hexagon's corners stand out of the round it is read as.
  assert.deepEqual(filled(plate([[1.5, -3.8], [1.155 * half, 3.8]]), [hole(0.4, 12)]), ['h0'])
  // Its floor well above the cut: the section's hole there is another's.
  assert.deepEqual(filled(plate(whole), [hole(9, 14)]), [])
  // A pocket the hole opens into, larger than it; and a small hole inside it.
  assert.deepEqual(filled(plate([[-9, -4], [half, 4]], [[1, 1], [2, 2]]), [hole(-10, 10)]), [])
})

test('an upright hole stays in the outline, unless the scan shows it shut inside the slab', () => {
  const box = [[-3, -3], [3, 3]]
  const hole = (more) => ({ dir: [0, 0, 1], start: [0, 0, 0.1], end: [0, 0, 19.9], radius: 3, ...more })
  assert.deepEqual(filled(plate(box), [hole()]), [])
  const shut = { start: [0, 0, 0.6], floors: [0.2, null], shut: [true, false] }
  assert.deepEqual(filled(plate(box), [hole(shut)]), ['h0'], 'a floor 0.4 mm thick')
  // Whichever way the hole was read.
  assert.deepEqual(filled(plate(box), [{ dir: [0, 0, -1], start: [0, 0, 19.9], end: [0, 0, 0.6], radius: 3, floors: [null, 0.2], shut: [false, true] }]), ['h0'])
  // A counterbore's step is a floor with a hole in it; and a floor at the slab's own end is that end's.
  assert.deepEqual(filled(plate(box), [hole({ ...shut, shut: [false, false] })]), [])
  assert.deepEqual(filled(plate(box), [hole({ start: [0, 0, 0.2], floors: [0.1, null], shut: [true, false] })]), [])
  // No holes read, or a sketch the engine gives no frame of: as it was.
  assert.deepEqual([filled(plate(box), null), filled(plate(box), [hole(shut)], { frame: null })], [[], []])
  // A peg is no hole: what is not inside another's outline is left alone.
  assert.deepEqual(drilledAfter({ regions: [{ key: 'peg', holes: 0, min: [-3, -3], max: [3, 3] }], solid: [], frame, i: 2, lo: 0, hi: 20, holes: [hole(shut)] }), [])
})

test('whether an extrude is solid inside a circle: by the point it was picked at, or by its region’s key', () => {
  const sketch = { regions: [{ key: 'a', inside: [10, 10] }, { key: 'b', inside: [0, 0] }] }
  assert.equal(solidInside({ regions: ['a'] }, sketch, [0, 0], 3), false)
  assert.equal(solidInside({ regions: ['a', 'b@2'] }, sketch, [0, 0], 3), true)
  assert.equal(solidInside({ regions: [{ at: [1, 1] }] }, null, [0, 0], 3), true)
  assert.equal(solidInside({ regionPick: { given: 'all', keys: ['b'] } }, sketch, [0, 0], 3), true)
  assert.equal(solidInside({ regions: 'all' }, sketch, [0, 0], 3), false)
  assert.equal(solidInside(null, null, [0, 0], 3), false)
})
