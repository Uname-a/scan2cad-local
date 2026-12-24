// SPDX-License-Identifier: AGPL-3.0-only
// The view the sketch and the scan under it share (public/sketchview.js,
// STUDIO.md W67): panned, zoomed and turned, a place on the sheet stays the
// same place for both; the scan's place under the pointer; a wall's edges.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lookOf, onScreen, onSheet, panned, placedOn, scanUnder, sheetMatrix, toSheetMatrix, turned, wallEdges, zoomed } from '../public/sketchview.js'

const near = (a, b, eps = 1e-9) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps), `${a} is not ${b}`)
const SQUARE = { c: [3, -2], k: 20, turn: null }

test('square: panned and zoomed, a place stays under the pointer', () => {
  near(onSheet(SQUARE, 40, -20), [5, -1])
  near(onScreen(SQUARE, [5, -1]), [40, -20, 0])
  // Its depth does not move it on the screen: no perspective.
  near(onScreen(SQUARE, [5, -1, -7]).slice(0, 2), [40, -20])
  const p = panned(SQUARE, 12, 5)
  near(onSheet(p, 52, -15), [5, -1])
  const z = zoomed(p, 63, 52, -15)
  assert.equal(z.k, 63)
  near(onSheet(z, 52, -15), [5, -1])
  assert.equal(z.turn, null)
})

test('turned: the sheet as the picture draws it, and the pointer’s place on it, are the scan’s own', () => {
  let v = turned(SQUARE, 60, 35)
  const { r, up, n } = lookOf(v.turn)
  near([r, up, n].map((d) => Math.hypot(...d)), [1, 1, 1])
  near([r[0] * up[0] + r[1] * up[1] + r[2] * up[2]], [0])
  v = zoomed(panned(v, 30, -14), 31, 5, 9)
  const at = onScreen(v, [5, -1])
  near(onSheet(v, at[0], at[1]), [5, -1])
  // The picture: (u, −v) through the matrix, then its middle at (c, −c) and k pixels a millimetre.
  const [a, b, c, d, e, f] = sheetMatrix(v).slice(7, -1).split(' ').map(Number)
  const [x, y] = [a * 5 + c * 1 + e, b * 5 + d * 1 + f]
  near([(x - v.c[0]) * v.k, (y + v.c[1]) * v.k], at.slice(0, 2))
  // A place off the sheet goes the way of the eye.
  assert.ok(onScreen(v, [5, -1, 4])[2] > at[2])
  // On its edge no place can be told; never past the pole.
  assert.equal(onSheet({ ...SQUARE, turn: { yaw: Math.PI / 2, pitch: 0, w: 0 } }, 1, 1), null)
  assert.equal(turned(SQUARE, 0, 1e6).turn.pitch, Math.PI / 2)
  assert.equal(sheetMatrix(SQUARE), '')
})

test('the part’s axes to the sheet’s: along its u and v, and off it along u × v', () => {
  const m = toSheetMatrix({ origin: [0, -3, 0], basisU: [0, 0, 1], basisV: [1, 0, 0] })
  near([...placedOn(m, Float32Array.from([7, -3, 2, 7, 1, 2]))], [2, 7, 0, 2, 7, 4])
})

test('the scan under the pointer: a corner by it, a triangle’s inside, nothing past the depth asked for', () => {
  const v = { c: [0, 0], k: 10, turn: null }
  const points = Float32Array.from([1, 1, -2, 5, 5, -8])
  near(scanUnder(v, { points }, [13, -12]), [1, 1, -2])
  assert.equal(scanUnder(v, { points }, [30, -30]), null)
  assert.equal(scanUnder(v, { points }, [50, -50], { within: 5 }), null)
  near(scanUnder(v, { points }, [50, -50], { within: 9 }), [5, 5, -8])
  const tri = { points: Float32Array.from([0, 0, -1, 20, 0, -1, 0, 20, -1]), mesh: true }
  near(scanUnder(v, tri, [50, -40]), [5, 4, -1])
  assert.equal(scanUnder(v, tri, [150, -140]), null)
  // Turned, of two that lie behind each other the one in front is meant, though the other is nearer the pointer.
  const t = { ...v, turn: { yaw: 0.5, pitch: 0, w: 0 } }
  const { n } = lookOf(t.turn)
  const back = Float32Array.from([0, 0, 0, ...n.map((x) => 30 * x)])
  near(scanUnder(t, { points: back }, [0, 0]), n.map((x) => 30 * x), 1e-5)
})

test('a wall square to the sheet is drawn by its edges, a face along it is not', () => {
  const wall = [0, 0, 0, 5, 0, 0, 5, 0, -4]
  const face = [0, 0, 0, 5, 0, 0, 0, 5, 0]
  const e = wallEdges(Float32Array.from([...wall, ...face, 1, 1, 1, 1, 1, 1, 1, 1, 1]))
  assert.equal(e.length, 18)
  assert.deepEqual([...e.slice(0, 6)], [0, 0, 0, 5, 0, 0])
})
