// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Selection by hand (CLEANUP.md K65): a lasso's inside looked up in a grid
// says what the exact test says, corner by corner, for every point; and a cut
// along a line (a polygon run far past the view) selects one side whole.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countSet, polygonTest, selectionMask } from '../src/cloud/select.js'

function rng(seed) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

function exactInside(poly, x, y) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

test('a lasso looked up in a grid says what the exact test says', () => {
  const r = rng(7)
  const shapes = {
    // A wobbly lasso of 300 corners, and one that crosses itself (a figure of eight).
    wobbly: Array.from({ length: 300 }, (_, i) => {
      const a = (i / 300) * 2 * Math.PI
      const rad = 0.6 * (1 + 0.25 * Math.sin(7 * a) + 0.1 * Math.sin(31 * a))
      return [rad * Math.cos(a), rad * Math.sin(a)]
    }),
    eight: Array.from({ length: 200 }, (_, i) => {
      const a = (i / 200) * 2 * Math.PI
      return [0.8 * Math.sin(a), 0.5 * Math.sin(2 * a)]
    }),
    // A line's cut: one side of a line, far past the view.
    line: [[-1e4, -1e4 * 0.3 + 0.1], [1e4, 1e4 * 0.3 + 0.1], [1e4 - 3e3, 1e4 * 0.3 + 1e4], [-1e4 - 3e3, -1e4 * 0.3 + 1e4]],
  }
  for (const [name, poly] of Object.entries(shapes)) {
    const inside = polygonTest(poly)
    let wrong = 0
    for (let k = 0; k < 200000; k++) {
      const x = (r() - 0.5) * 5
      const y = (r() - 0.5) * 5
      if (inside(x, y) !== exactInside(poly, x, y)) wrong++
    }
    assert.equal(wrong, 0, name)
  }
})

test('a cut along a line selects one side, front and back', () => {
  // Points on a grid in z = 0, seen from above with an orthographic camera of half-width 100 mm.
  const P = []
  for (let x = -90; x <= 90; x += 2) for (let y = -90; y <= 90; y += 2) P.push(x, y, 0, x, y, -50)
  const cloud = { count: P.length / 3, positions: Float32Array.from(P) }
  const s = 1 / 100
  // Orthographic, looking down −z from z = 100: x and y scaled by s, depth into [−1, 1].
  const matrix = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, -0.01, 0, 0, 0, 0, 1]
  // The line x = 0.51 (51 mm, between the grid's columns), the side past it.
  const points = [[0.51, -1e4], [0.51, 1e4], [1e4, 1e4], [1e4, -1e4]]
  const mask = selectionMask({ kind: 'screen', shape: 'polygon', points, matrix, through: true }, cloud)
  let want = 0
  for (let i = 0; i < cloud.count; i++) if (P[3 * i] > 50) want++
  assert.equal(countSet(mask), want)
  for (let i = 0; i < cloud.count; i++) assert.equal(mask[i], P[3 * i] > 50 ? 1 : 0)
})
