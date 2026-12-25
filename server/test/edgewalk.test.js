// SPDX-License-Identifier: AGPL-3.0-only
// The part's edges walked (PARITY.md X40, public/studio/edgewalk.js), what a click takes (takes.js) and a window's sums (windowmaths.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { chainOf, cornersOf, edgeNet, loopOf, middleOf, runOf } from '../public/studio/edgewalk.js'
import { takesOf } from '../public/studio/takes.js'
import { clipped, holds, takesSoup, windowOf } from '../public/studio/windowmaths.js'

/** A plate's top: a rectangle 40 × 20 with its corners round, R 5; face 0 the top, 1–4 the sides, 5–8 the corners; and the upright edges between them. */
function plate({ round = true } = {}) {
  const [X, Y, R] = [20, 10, round ? 5 : 0]
  const line = (faces, a, b) => ({ faces, ends: [...a, ...b] })
  const list = [
    line([0, 1], [-X + R, -Y, 0], [X - R, -Y, 0]),
    line([0, 2], [X, -Y + R, 0], [X, Y - R, 0]),
    line([0, 3], [X - R, Y, 0], [-X + R, Y, 0]),
    line([0, 4], [-X, Y - R, 0], [-X, -Y + R, 0]),
  ]
  if (!round) return [...list, line([1, 2], [X, -Y, 0], [X, -Y, -8])]
  const mids = [[X - R, -Y + R, -90], [X - R, Y - R, 0], [-X + R, Y - R, 90], [-X + R, -Y + R, 180]]
  mids.forEach(([x, y, from], c) => {
    const at = (k) => [x + R * Math.cos(((from + 10 * k) * Math.PI) / 180), y + R * Math.sin(((from + 10 * k) * Math.PI) / 180), 0]
    // The pieces in no order, some the other way round, as triangles give them.
    const pieces = Array.from({ length: 9 }, (_, k) => (k % 2 ? [...at(k), ...at(k + 1)] : [...at(k + 1), ...at(k)]))
    list.push({ faces: [0, 5 + c], ends: [pieces[4], pieces[0], ...pieces.slice(1, 4), ...pieces.slice(5)].flat() })
  })
  return [...list, line([1, 5], [X - R, -Y, 0], [X - R, -Y, -8])]
}

test('an edge is walked from end to end whatever the order of its pieces, and the way it leaves by is the curve’s own', () => {
  const r = runOf(plate()[4])
  assert.equal(r.places.length, 10)
  assert.equal(r.closed, false)
  // It begins where the front side ends: it leaves there along −X.
  const front = r.ends.find((e) => Math.abs(e.at[1] + 10) < 1e-9)
  assert.ok(front.out[0] < -0.999, `leaves by ${front.out}`)
})

test('a tangent chain goes round the round corners and not down the upright edge', () => {
  const net = edgeNet(plate())
  assert.deepEqual(chainOf(net, 0).sort(), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(chainOf(net, 8), [8])
})

test('at sharp corners a chain is the edge itself, and the loop still goes round the face', () => {
  const net = edgeNet(plate({ round: false }))
  assert.deepEqual(chainOf(net, 0), [0])
  assert.deepEqual(loopOf(net, 0, 0).sort(), [0, 1, 2, 3])
  assert.equal(cornersOf(net).length, 5)
  assert.equal(cornersOf(net, [0]).length, 2)
})

test('a circle is its own chain and loop, with no corner', () => {
  const at = (k) => [3 * Math.cos((k * Math.PI) / 12), 3 * Math.sin((k * Math.PI) / 12), 0]
  const net = edgeNet([{ faces: [0, 9], ends: Array.from({ length: 24 }, (_, k) => [...at(k), ...at((k + 1) % 24)]).flat() }])
  assert.equal(net.runs[0].closed, true)
  assert.deepEqual(chainOf(net, 0), [0])
  assert.deepEqual(loopOf(net, 0, 0), [0])
  assert.equal(cornersOf(net).length, 0)
  assert.ok(Math.abs(Math.hypot(...middleOf(net.runs[0])) - 3) < 1e-9, 'its middle lies on it')
})

test('what a click takes: set by the person, set by a tool’s field, and back', () => {
  let told = 0
  const t = takesOf(() => told++)
  assert.ok(t.may('face') && t.may('edge') && !t.may('body') && !t.may('corner') && !t.may('scan'))
  t.toggle('face')
  assert.ok(!t.may('face') && t.changed())
  t.begin('edge', false)
  assert.ok(t.may('edge') && !t.may('region') && !t.changed())
  assert.equal(t.toggle('edge'), false, 'the only thing the field takes')
  assert.equal(t.toggle('face'), false, 'the field has no use for it')
  t.end()
  assert.ok(!t.may('face'), 'as the person had it')
  t.usual()
  assert.ok(t.may('face') && !t.changed())
  t.begin('point', false)
  assert.ok(t.may('scan') && t.may('face') && !t.may('corner'))
  t.toggle('corner')
  t.toggle('face')
  assert.ok(t.may('corner') && !t.may('face'))
  t.end()
  t.begin('element', true)
  assert.ok(t.may('element') && t.may('region'))
  t.end()
  t.only('edge')
  assert.deepEqual(t.rows().filter((r) => r.on).map((r) => r.id), ['edge'])
  t.only('edge')
  assert.equal(t.changed(), false)
  assert.ok(told > 0)
})

test('a window: to the right whole, to the left touched, and a line clipped to it', () => {
  const w = windowOf([10, 40], [30, 20])
  assert.deepEqual(w, { x0: 10, y0: 20, x1: 30, y1: 40, touch: false })
  assert.equal(windowOf([30, 20], [10, 40]).touch, true)
  assert.ok(holds(w, [10, 20]) && !holds(w, [9, 30]))
  assert.deepEqual(clipped(w, [12, 22], [28, 38]), [0, 1])
  // Across it from side to side: neither end in it, and yet it touches.
  assert.deepEqual(clipped(w, [0, 30], [40, 30]), [0.25, 0.75])
  assert.equal(clipped(w, [0, 10], [40, 10]), null)
  assert.equal(clipped(w, [0, 30], [20, 60]), null)
})

test('a window over an open surface takes it by its triangles: whole, or where any comes in', () => {
  const at = (x, y) => [x, y]
  const small = [12, 22, 0, 18, 22, 0, 12, 30, 0]
  const [over, beside] = [[0, 0, 0, 100, 0, 0, 0, 100, 0], [31, 20, 0, 60, 20, 0, 60, 40, 0]]
  const [whole, touch] = [windowOf([10, 40], [30, 20]), windowOf([30, 20], [10, 40])]
  assert.deepEqual([small, over, beside, [...small, ...beside], []].map((s) => takesSoup(whole, s, at)), [true, false, false, false, false])
  // The large one holds the window whole: none of its sides comes in.
  assert.deepEqual([small, over, beside, [...small, ...beside], []].map((s) => takesSoup(touch, s, at)), [true, true, false, true, false])
})
