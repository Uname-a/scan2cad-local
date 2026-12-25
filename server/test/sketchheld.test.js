// SPDX-License-Identifier: AGPL-3.0-only
// What of a sketch is held, and the sizes that hold the rest (PARITY.md X14, public/sketchheld.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heldOf, offersOf, sizesFor, slackOf, tracesOf } from '../public/sketchheld.js'

const frame = { origin: [0, 0, 3], basisU: [1, 0, 0], basisV: [0, 1, 0] }
const line = (id, a, b, more = {}) => ({ id, kind: 'line', a, b, ...more })
const join = (id, e, f) => ({ id, kind: 'coincident', p: { entity: e, at: 'b' }, q: { entity: f, at: 'a' } })
/** A plate w by h about (x, y), as a fit leaves it: ends joined, nothing else; with its holes. */
const plate = (w = 48.03, h = 37.98, [x, y] = [0.02, -4.01], fitted = 80) => {
  const c = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2 + 0.01], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]]
  return {
    frame,
    pieces: [0, 1, 2, 3].map((i) => line(i + 1, c[i], c[(i + 1) % 4], { fitted })).concat({ id: 5, kind: 'circle', c: [12.02, 3.98], r: 3.29, fitted: 40 }),
    relations: [0, 1, 2, 3].map((i) => join(10 + i, i + 1, ((i + 1) % 4) + 1)),
  }
}
const with_ = (sheet, add) => ({ ...sheet, relations: [...sheet.relations, ...add] })
const readings = new Map([1, 2, 3, 4, 5].map((id) => [id, { n: 60, rms: 0.04, max: 0.1 }]))

test('fitted pieces are held by the scan alone; drawn ones are free; a fixed one is held', () => {
  const s = plate()
  let h = heldOf(s)
  assert.deepEqual([h.scan, h.free, h.over], [5, 0, 0])
  assert.equal(h.ways, 4 * 4 - 8 + 3, 'four corners two ways each, and the hole three')
  h = heldOf({ ...s, pieces: s.pieces.map((e) => ({ ...e, fitted: undefined })) })
  assert.deepEqual([h.scan, h.free], [0, 5])
  h = heldOf({ frame, relations: [], pieces: [line(1, [0, 0], [1, 0], { fixed: true })] })
  assert.deepEqual([h.of.get(1), h.ways], ['held', 0])
})

test('the plate goes from fitted to fully held in one step, at its round sizes, each told', () => {
  const s = plate()
  const { add, chosen } = sizesFor(s, { readings, T: 0.1, next: 20 })
  const h = heldOf(with_(s, add.map((c) => (c.value === undefined ? c : { ...c }))))
  assert.equal(h.ways, 0)
  assert.equal(h.scan + h.free, 0)
  assert.equal(add.length, chosen.length)
  assert.deepEqual(add.map((c) => c.id), add.map((_, i) => 20 + i))
  const sizes = add.filter((c) => c.value !== undefined).map((c) => c.value)
  assert.ok(sizes.includes(48) && sizes.includes(38), String(sizes))
  const hole = add.find((c) => c.kind === 'diameter')
  assert.equal(hole.value, 6.6)
  assert.equal(add.filter((c) => c.kind === 'horizontal' || c.kind === 'vertical').length, 4)
  assert.ok(chosen.filter((c) => c.how === 'round').every((c) => Math.abs(c.v - c.was) <= 0.1))
})

test('a ledge of a few microns is left its size: the walls beside it are not both put at the round one', () => {
  const c = [[0, 0], [48.004, 0], [48.004, 20], [47.997, 20], [47.997, 38], [0, 38]]
  const s = { frame, pieces: c.map((p, i) => line(i + 1, p, c[(i + 1) % 6])), relations: c.map((_, i) => join(10 + i, i + 1, ((i + 1) % 6) + 1)) }
  const { add } = sizesFor(s, { T: 0.1, next: 20 })
  assert.equal(heldOf(with_(s, add)).ways, 0)
  const across = add.filter((x) => x.kind === 'distance' && x.value > 40).map((x) => x.value)
  assert.ok(!across.includes(48), String(across))
  assert.ok(add.some((x) => x.value === 38), 'what does not touch it is still put round')
})

test('a slanted line and a rounded corner, held too; a curve is left and named', () => {
  const s = {
    frame,
    pieces: [line(1, [0.3, 0.4], [30.2, 0.41]), { id: 2, kind: 'arc', c: [30.2, 5.4], r: 4.99, start: -Math.PI / 2, sweep: 1.2 }, line(3, [34.85, 3.59], [40, 17]), { id: 4, kind: 'spline', pts: [[0, 30], [5, 35], [10, 30]] }],
    relations: [join(10, 1, 2), join(11, 2, 3), { id: 12, kind: 'tangent', a: 1, b: 2 }],
  }
  const { add, curves } = sizesFor(s, { T: 0.1, next: 20 })
  const h = heldOf(with_(s, add))
  assert.deepEqual([h.ways, h.of.get(4)], [6, 'free'], 'the curve’s three points, and nothing else')
  assert.deepEqual(curves, [4])
  assert.ok(add.some((c) => c.kind === 'angle'))
  assert.ok(add.some((c) => c.kind === 'radius' && c.value === 5))
})

test('a size too many is over-held, by the dimension and not the relation; one not met as well', () => {
  const s = with_(plate(48, 38, [0, 0]), [])
  s.pieces[0].b = [24, -19]
  s.pieces[1].a = [24, -19]
  const sized = with_(s, sizesFor(s, { readings, next: 20 }).add)
  let h = heldOf(with_(sized, [{ id: 90, kind: 'length', entity: 3, value: 48 }]))
  assert.deepEqual(h.again, [90])
  assert.equal(h.of.get(3), 'over')
  h = heldOf(with_(s, [{ id: 91, kind: 'length', entity: 3, value: 50 }]))
  assert.deepEqual(h.unmet, [91])
})

test('what a dimension may be: as measured, round, standard; within the scatter only', () => {
  const s = plate()
  const d = { kind: 'diameter', entity: 5 }
  const slack = slackOf(d, s.pieces, readings, 0.1)
  assert.equal(slack, 0.04)
  assert.deepEqual(offersOf(d, 6.58, slack).map((o) => [o.how, o.v]), [['measured', 6.58], ['round', 6.6]])
  assert.deepEqual(offersOf(d, 6.71, slack).map((o) => [o.how, o.v]), [['measured', 6.71], ['round', 6.7], ['standard', 6.76]])
  assert.deepEqual(offersOf({ kind: 'length', entity: 1 }, 12.234, 0.01).map((o) => o.how), ['measured'], 'nothing round so near')
  assert.deepEqual(offersOf({ kind: 'length', entity: 1 }, 25.38, 0.05, { inch: true }).map((o) => o.v), [25.38, 25.4])
})

test('the part’s planes in a sheet: none for the one it lies along', () => {
  assert.deepEqual(tracesOf(frame).map((t) => t.plane), ['yz', 'zx'])
  assert.deepEqual(tracesOf(null), [])
})
