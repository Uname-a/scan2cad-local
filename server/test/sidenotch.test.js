// SPDX-License-Identifier: AGPL-3.0-only
// What is cut into a moulded part's side: told from a boss of its own, and drawn as the straight cut it is, out past the
// side it is in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cornersOf, cutAway, cutOf, cutPolygons, onOtherWalls, outside, samePlace } from '../src/sidenotch.js'

/** A polygon as the scan has it: a point each half millimetre along its sides. */
const scanned = (corners) =>
  corners.flatMap((a, k) => {
    const b = corners[(k + 1) % corners.length]
    const n = Math.ceil(2 * Math.hypot(b[0] - a[0], b[1] - a[1]))
    return Array.from({ length: n }, (_, j) => [0, 1].map((q) => a[q] + ((b[q] - a[q]) * j) / n))
  })
const block = [[-30, -20], [30, -20], [30, 20], [-30, 20]]
const notched = [[-30, -20], [10, -20], [10, -17], [14, -17], [14, -20], [30, -20], [30, 20], [-30, 20]]
const cornered = [[-30, -20], [30, -20], [30, 12], [22, 12], [22, 20], [-30, 20]]
const stepped = [[-30, -20], [5, -20], [5, 20], [-30, 20]]
const draw = (part, whole = block, by = 0) => cutPolygons({ corners: part, whole, by, points: { part: scanned(part), whole: scanned(whole) } })

test('something cut out of a side is told from the whole outline and from a boss of its own', () => {
  const of = (part, by = 0) => cutAway(scanned(part), scanned(block), by, 0.12)
  assert.deepEqual([notched, cornered, stepped].map((p) => of(p)?.length), [1, 1, 1])
  assert.equal(of(block), null, 'the same again')
  assert.equal(of([[-5, -5], [5, -5], [5, 5], [-5, 5]]), null, 'a boss')
  assert.equal(of([[-30, -20], [34, -20], [34, 20], [-30, 20]]), null, 'wider')
  // Its walls drawn in 0.3 mm all round by their lean.
  assert.equal(of(notched.map(([u, v]) => [u - 0.3 * Math.sign(u) * (Math.abs(u) === 30), v - 0.3 * Math.sign(v) * (Math.abs(v) === 20)]), -0.3).length, 1)
})

test('a notch, a corner and a step are drawn from the part’s side out past it', () => {
  assert.deepEqual(draw(notched), [[[10, -21], [10, -17], [14, -17], [14, -21]]])
  const [corner] = draw(cornered)
  assert.deepEqual(corner, [[31, 12], [22, 12], [22, 21], [31, 21]])
  const [step] = draw(stepped)
  assert.equal(step.length, 4)
  for (const p of [[29, 19], [29, -19], [5.1, 0], [30.5, 20.5]]) assert.ok(outside(p, step) < 0, String(p))
  assert.ok(outside([4.9, 0], step) > 0)
  // The way round it was drawn makes no difference, nor where the loop begins.
  assert.equal(draw([...notched].reverse())[0].length, 4)
  assert.equal(draw([...notched.slice(3), ...notched.slice(0, 3)])[0].length, 4)
  // Two notches, two cuts; a corner gone and a notch, the corner with its own.
  const two = [...notched.slice(0, 6), [30, 20], [4, 20], [4, 15], [0, 15], [0, 20], [-30, 20]]
  const cuts = draw(two)
  const places = cutAway(scanned(two), scanned(block), 0, 0.12)
  assert.deepEqual([cuts.length, places.length], [2, 2])
  assert.deepEqual(places.map((p) => cuts.indexOf(cutOf(cuts, p))).sort(), [0, 1])
  assert.equal(cutOf(cuts, [[25, 0], [26, 0]]), null)
  assert.deepEqual([samePlace(places[0], places[0].map(([u, v]) => [u + 0.03, v])), samePlace(...places)], [true, false])
  assert.deepEqual(draw([...notched.slice(0, 5), ...cornered.slice(1)]).map((p) => p.length), [4, 4])
})

test('what straight cuts do not make is none', () => {
  assert.equal(draw(block), null)
  assert.equal(cutPolygons({ corners: null, whole: block, by: 0, points: { part: [], whole: [] } }), null)
  // The scan has a second place cut away that the drawing does not.
  assert.equal(cutPolygons({ corners: notched, whole: block, by: 0, points: { part: scanned([...notched.slice(0, 6), [30, 10], [20, 10], [20, 20], [-30, 20]]), whole: scanned(block) } }), null)
})

test('walls that are another outline’s carried on are laid on them, the rest left', () => {
  // A tray's hollow over a rib: the one between the rib and the end stands 3 mm lower, its walls drawn in by the lean.
  const upper = [[-26, -16], [26, -16], [26, 16], [-26, 16]]
  const lower = [[-25.898, -15.897], [-9.2, -15.899], [-9.2, 15.902], [-25.9, 15.904]]
  const laid = onOtherWalls(lower, [{ corners: upper, by: -0.1 }])
  assert.deepEqual(laid.on, [0])
  assert.deepEqual(laid.corners.map((p) => p.map((v) => Number(v.toFixed(6)) || 0)), [[-25.9, -15.9], [-9.2, -15.9], [-9.2, 15.9], [-25.9, 15.9]])
  assert.equal(onOtherWalls(lower, [{ corners: upper, by: -0.5 }]), null, 'none of them is')
  assert.equal(onOtherWalls(lower, []), null)
})

test('a sketch’s corners in turn, whichever way its lines were drawn', () => {
  const frame = { origin: [0, 0, 5], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const line = (id, a, b) => ({ id, kind: 'line', a, b })
  const listed = { frame, sketch: { entities: [line(1, [0, 0], [4, 0]), line(2, [4, 3], [4, 0]), line(3, [4, 3], [0, 3]), line(4, [0, 0], [0, 3])] } }
  assert.deepEqual(cornersOf(listed, 2), [[4, 0], [4, 3], [0, 3], [0, 0]])
  assert.equal(cornersOf({ frame, sketch: { entities: [...listed.sketch.entities.slice(0, 3), { id: 4, kind: 'arc' }] } }, 2), null)
  assert.equal(cornersOf({ frame, sketch: { entities: listed.sketch.entities.slice(0, 3) } }, 2), null, 'open')
})
