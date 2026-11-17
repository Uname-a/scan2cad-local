// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Measuring in the 3D view: distance, angle, and the circle through three points.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distance, angle, circle, measure, POINTS } from '../public/measure.js'

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

test('a distance and its parts along the axes', () => {
  const d = distance([0, 0, 0], [3, -4, 12])
  assert.equal(d.mm, 13)
  assert.deepEqual([d.dx, d.dy, d.dz], [3, 4, 12])
})

test('the angle at the middle point', () => {
  assert.ok(close(angle([1, 0, 0], [0, 0, 0], [0, 5, 0]), 90))
  assert.ok(close(angle([1, 0, 0], [0, 0, 0], [-1, 1, 0]), 135))
  assert.equal(angle([0, 0, 0], [0, 0, 0], [1, 0, 0]), null)
})

test('the circle through three points on a rim, in any plane', () => {
  // Ø12 round (5, 5, 5), tilted: the plane x + y + z = 15.
  const c = [5, 5, 5]
  const u = [1 / Math.SQRT2, -1 / Math.SQRT2, 0]
  const v = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)]
  const on = (t) => c.map((x, i) => x + 6 * (Math.cos(t) * u[i] + Math.sin(t) * v[i]))
  const k = circle(on(0.2), on(1.9), on(4))
  assert.ok(close(k.r, 6) && close(k.d, 12))
  k.centre.forEach((x, i) => assert.ok(close(x, c[i], 1e-9)))
  assert.ok(close(Math.abs(k.normal[0] + k.normal[1] + k.normal[2]), Math.sqrt(3), 1e-9))
  assert.equal(circle([0, 0, 0], [1, 1, 1], [2, 2, 2]), null, 'in a line')
})

test('a measurement says what it is, and refuses what cannot be measured', () => {
  assert.deepEqual(POINTS, { distance: 2, angle: 3, circle: 3 })
  assert.equal(measure('distance', [[0, 0, 0], [10, 0, 0]]).text, '10.00 mm')
  assert.match(measure('angle', [[1, 0, 0], [0, 0, 0], [0, 1, 0]]).text, /^90\.0°$/)
  const r = measure('circle', [[4, 0, 0], [0, 4, 0], [-4, 0, 0]])
  assert.equal(r.text, 'Ø8.00 mm')
  assert.match(r.detail, /^R4\.00 · centre \(0\.00, 0\.00, 0\.00\)$/)
  assert.equal(measure('circle', [[0, 0, 0], [1, 0, 0], [2, 0, 0]]), null)
  assert.equal(measure('distance', [[0, 0, 0]]), null, 'not enough points')
})
