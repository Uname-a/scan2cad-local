// SPDX-License-Identifier: AGPL-3.0-only
// A patch network drawn over the scan (public/studio/networkmaths.js, PARITY.md X26).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bendsOf, curvesOf, mayClose, pulledOut, refusedCurve, runOf, spansFrom, spansNow, underPointer } from '../public/studio/networkmaths.js'

const net = {
  nodes: [{ id: 1, at: [0, 0, 0] }, { id: 2, at: [10, 0, 0] }, { id: 3, at: [10, 10, 0] }],
  curves: [{ id: 7, from: 1, to: 2, via: [[5, 1, 0]] }, { id: 8, from: 2, to: 3 }],
}
/** Ten pixels a millimetre, seen from above. */
const onPage = ([x, y]) => [10 * x, 10 * y]

test('under the pointer: a point before the line it is on, a line between, and nothing beside them', () => {
  assert.deepEqual(runOf(net.curves[0], net), [[0, 0, 0], [5, 1, 0], [10, 0, 0]])
  assert.deepEqual(underPointer([103, 4], { net }, onPage, 10), { kind: 'node', id: 2, at: [10, 0, 0] })
  assert.deepEqual(underPointer([52, 12], { net }, onPage, 10), { kind: 'grip', curve: 7, index: 0, at: [5, 1, 0] })
  assert.deepEqual(underPointer([102, 50], { net }, onPage, 10), { kind: 'curve', curve: 8, at: [10, 5, 0] })
  assert.equal(underPointer([130, 50], { net }, onPage, 10), null)
  const drafts = [{ points: [[0, 0, 0], [0, 10, 0]] }]
  assert.equal(underPointer([2, 98], { net, drafts }, onPage, 10).kind, 'draft')
  assert.deepEqual(underPointer([2, 50], { net, drafts }, onPage, 10), { kind: 'draftCurve', index: 0, at: [0, 5, 0] })
})

test('the engine is asked once the curves drawn can close a region, however they are cut up', () => {
  const [a, b, c, d] = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]]
  assert.equal(mayClose([{ points: [a, b, c] }]), false)
  assert.equal(mayClose([{ points: [a, b, c] }, { points: [c, d] }]), false)
  assert.equal(mayClose([{ points: [a, b, c] }, { points: [c, d] }, { points: [d, [0.2, 0.1, 0]] }]), true)
  assert.equal(mayClose([{ points: [a, b, c, d, a] }]), true)
})

test('a curve pulled out is the three other sides of the next patch', () => {
  const out = pulledOut(runOf(net.curves[0], net), [0, -8, 1])
  assert.deepEqual(out.map((x) => x.points), [[[0, 0, 0], [0, -8, 1]], [[0, -8, 1], [5, -7, 1], [10, -8, 1]], [[10, -8, 1], [10, 0, 0]]])
  assert.deepEqual(curvesOf([{ points: [[0, 0, 0], [1, 0, 0]], crease: true }, out[0]]), [{ points: [[0, 0, 0], [1, 0, 0]], crease: true }, { points: out[0].points }])
})

test('the wheel’s spans start from what the patch beside the curve has, and stay within the engine’s', () => {
  const patches = [{ patch: 0, net: [6, 9], sides: [[7], [8], [20], [21]] }]
  assert.deepEqual([spansNow(7, patches), spansNow(8, patches), spansNow(99, patches)], [6, 9, null])
  assert.deepEqual([spansFrom(null, 6, 1), spansFrom(3, 6, -1), spansFrom(2, 6, -1), spansFrom(20, 6, 1), spansFrom(null, null, 1)], [7, 2, 2, 20, 5])
})

test('the curve a refusal names is the one left out; one that names none leaves none out', () => {
  assert.equal(refusedCurve('curves[5]: points 8 and 9 land on one node (41) with nothing between'), 5)
  assert.equal(refusedCurve('The curves cross.'), Infinity)
  assert.equal(refusedCurve(undefined), Infinity)
})

test('how a scan bends: a ball by its radius, bulging; turned inside out, hollow; a flat sheet not at all', () => {
  const at = (i, j) => [5 * Math.sin((i * Math.PI) / 40) * Math.cos((j * Math.PI) / 40), 5 * Math.sin((i * Math.PI) / 40) * Math.sin((j * Math.PI) / 40), 5 * Math.cos((i * Math.PI) / 40)]
  const grid = (from, to, place, turned = false) => {
    const out = []
    for (let i = from; i < to; i++) for (let j = 0; j < 20; j++) for (const c of [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]]) for (const p of turned ? c.reverse() : c) out.push(...place(...p))
    return Float32Array.from(out)
  }
  const ball = bendsOf(grid(10, 30, at))
  assert.equal(ball.P.length, 3 * 21 * 21)
  // Away from the sheet's edge, where the ways round a point are not all there.
  const inner = ({ P, bend }) => [...bend].filter((_, i) => Math.abs(P[3 * i + 2]) < 2.3 && P[3 * i] > 0.35 * P[3 * i + 1] && P[3 * i + 1] > 0.35 * P[3 * i])
  assert.ok(inner(ball).length > 80 && inner(ball).every((v) => Math.abs(v - 0.2) < 0.01))
  const hollow = bendsOf(grid(10, 30, at, true))
  assert.ok(inner(hollow).every((v) => Math.abs(v + 0.2) < 0.01))
  assert.ok(bendsOf(grid(0, 20, (i, j) => [i, j, 3])).bend.every((v) => Math.abs(v) < 1e-6))
})
