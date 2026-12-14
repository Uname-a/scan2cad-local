// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The box Prepare the scan keeps, dragged by its sides (public/boxdrag.js):
// where the dots are, which the pointer is on, how far it has gone along a
// side's axis, and the box with the side moved.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_ACROSS, alongLine, handlesOf, moveSide, nearestOnScreen } from '../public/boxdrag.js'

const box = { min: [-10, -20, 0], max: [30, 20, 16] }
const unit = (v) => v.map((x) => x / Math.hypot(...v))

test('a dot at the middle of each side', () => {
  const h = handlesOf(box)
  assert.equal(h.length, 6)
  assert.deepEqual(h[0], { axis: 0, side: 'min', at: [-10, 0, 8] })
  assert.deepEqual(h[1], { axis: 0, side: 'max', at: [30, 0, 8] })
  assert.deepEqual(h[5], { axis: 2, side: 'max', at: [10, 0, 16] })
})

test('the pointer is on the nearest dot within reach, none behind the eye', () => {
  const dots = [[100, 100], null, [110, 100], [400, 300]]
  assert.equal(nearestOnScreen(dots, [108, 101], 14), 2)
  assert.equal(nearestOnScreen(dots, [101, 99], 14), 0)
  assert.equal(nearestOnScreen(dots, [200, 200], 14), -1)
  assert.equal(nearestOnScreen([null, null], [0, 0], 14), -1)
  assert.equal(nearestOnScreen(dots, [414, 300], 14), 3, 'at the edge of reach')
})

test('the pointer’s place along a side’s axis: the nearest of the axis to the line of sight', () => {
  // Looking straight down −Y at the X axis: the place under the pointer.
  const axis = { point: [30, 0, 8], dir: [1, 0, 0] }
  assert.ok(Math.abs(alongLine({ origin: [42, -100, 8], dir: [0, 1, 0] }, axis) - 12) < 1e-9)
  assert.ok(Math.abs(alongLine({ origin: [25, -100, 50], dir: [0, 1, 0] }, axis) + 5) < 1e-9, 'above the axis, and back along it')
  // From an angle, aimed at a point of the axis: that point.
  const eye = [200, -150, 90]
  for (const t of [-40, 0, 7.5, 60]) {
    const aim = [30 + t, 0, 8]
    const got = alongLine({ origin: eye, dir: unit(aim.map((v, i) => v - eye[i])) }, axis)
    assert.ok(Math.abs(got - t) < 1e-6, `${got} for ${t}`)
  }
  // Seen end-on, no drag says how far: nothing.
  assert.equal(alongLine({ origin: [200, 1, 8], dir: unit([-1, 0.05, 0]) }, axis), null)
  // The pointer past where the axis runs out of sight: its nearest place is behind the eye.
  assert.equal(alongLine({ origin: [0, -100, 8], dir: unit([1, -0.3, 0]) }, axis), null)
})

test('a side moved: to a tenth, never through its opposite side, held within what is shown', () => {
  assert.deepEqual(moveSide(box, 0, 'max', 41.234), { min: [-10, -20, 0], max: [41.2, 20, 16] })
  assert.deepEqual(moveSide(box, 2, 'min', 3.96), { min: [-10, -20, 4], max: [30, 20, 16] })
  // Not through the other side, nor up against it.
  assert.equal(moveSide(box, 2, 'min', 99).min[2], 16 - MIN_ACROSS)
  assert.equal(moveSide(box, 0, 'max', -500).max[0], -10 + MIN_ACROSS)
  // Not out of sight.
  assert.equal(moveSide(box, 0, 'max', 1e9, { within: [-50, 80] }).max[0], 80)
  assert.equal(moveSide(box, 0, 'min', -1e9, { within: [-50, 80] }).min[0], -50)
  // Nothing moved: the box itself, so nothing is drawn again.
  assert.equal(moveSide(box, 0, 'max', 30.04), box)
  assert.equal(moveSide(box, 0, 'max', NaN), box)
  // The box given is left as it was.
  const moved = moveSide(box, 1, 'min', -5)
  assert.notEqual(moved.max, box.max)
  assert.deepEqual(box, { min: [-10, -20, 0], max: [30, 20, 16] })
  assert.deepEqual(moved.min, [-10, -5, 0])
})
