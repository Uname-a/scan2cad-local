// SPDX-License-Identifier: AGPL-3.0-only
// The open edges of a surface for Studio's view (public/studio/rims.js), from what the engine says of them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chainOf, edgeNet, loopOf } from '../public/studio/edgewalk.js'
import { openEdges, placesOf, rimsOf } from '../public/studio/rims.js'

const near = (a, b, within = 1e-9) => a.every((v, k) => Math.abs(v - b[k]) <= within)

test('a line, an arc by way of its middle, a whole circle, and a curve that bends too little to tell', () => {
  assert.deepEqual(placesOf({ kind: 'line', mid: [1, 0, 0], ends: [[0, 0, 0], [2, 0, 0]] }), [[0, 0, 0], [2, 0, 0]])
  const r = Math.SQRT1_2
  const quarter = placesOf({ kind: 'circle', mid: [r, r, 3], ends: [[1, 0, 3], [0, 1, 3]] })
  assert.ok(near(quarter[0], [1, 0, 3]) && near(quarter.at(-1), [0, 1, 3]) && near(quarter[quarter.length >> 1], [r, r, 3]))
  // The long way round, by the middle on the far side.
  const rest = placesOf({ kind: 'circle', mid: [-r, -r, 3], ends: [[1, 0, 3], [0, 1, 3]] })
  assert.ok(rest.every((p) => Math.abs(Math.hypot(p[0], p[1]) - 1) < 1e-9) && near(rest.at(-1), [0, 1, 3]) && rest.some((p) => near(p, [-r, -r, 3], 0.03)))
  const whole = placesOf({ kind: 'circle', mid: [-2, 0, 1], ends: [[2, 0, 1], [2, 0, 1]], axis: [0, 0, 1] })
  assert.ok(whole.length > 60 && whole.every((p) => Math.abs(Math.hypot(p[0], p[1]) - 2) < 1e-9 && p[2] === 1))
  assert.deepEqual(placesOf({ kind: 'spline', mid: [1, 0, 0], ends: [[0, 0, 0], [2, 0, 0]] }), [[0, 0, 0], [1, 0, 0], [2, 0, 0]])
  assert.equal(placesOf({ kind: 'spline', mid: [1, 0, 0], ends: [[0, 0, 0], [0, 0, 0]] }), null)
})

test('a surface’s rim: every open edge, one between two faces and a hidden body left out, walked round as a loop', () => {
  const at = [[0, 0, 0], [30, 0, 0], [30, 0, 20], [0, 0, 20]]
  const edgeList = at.map((a, i) => ({ index: i, kind: 'line', faces: [i % 2], ends: [a, at[(i + 1) % 4]], mid: a.map((v, k) => (v + at[(i + 1) % 4][k]) / 2) }))
  const json = { bodies: [{ id: 2, edgeList: [{ index: 0, kind: 'line', faces: [1, 4], mid: [1, 0, 0], ends: [[0, 0, 0], [2, 0, 0]] }] }, { id: 5, edgeList }] }
  const rims = rimsOf(json)
  assert.deepEqual(rims.map((r) => [r.body, r.near]), edgeList.map((e) => [5, e.mid]))
  assert.deepEqual(rims[0].ends, [0, 0, 0, 30, 0, 0])
  const net = edgeNet(rims)
  assert.deepEqual(loopOf(net, 0, rims[0].faces[0]).sort(), [0, 1, 2, 3])
  assert.deepEqual(chainOf(net, 0), [0], 'square corners')
  assert.deepEqual(rimsOf(json, new Set([5])), [])
  // By number all of them, one that is not drawn too: whether a surface is closed is told by these.
  const loop = { index: 7, kind: 'spline', faces: [0], length: 30, mid: [5, 0, 9], ends: [[0, 0, 9], [0, 0, 9]] }
  assert.deepEqual(openEdges({ bodies: [{ id: 5, edgeList: [...edgeList.map((e) => ({ ...e, length: 25 })), loop] }] }).map((e) => [e.body, e.edge, e.length]), [[5, 0, 25], [5, 1, 25], [5, 2, 25], [5, 3, 25], [5, 7, 30]])
})

test('a round face’s seam is no open edge, on a tube, on one whose rim is in two arcs, or up to a pole', () => {
  const ring = (z) => ({ kind: 'circle', faces: [0], mid: [-10, 0, z], ends: [[10, 0, z], [10, 0, z]], axis: [0, 0, 1] })
  const arc = (z, y) => ({ kind: 'circle', faces: [0], mid: [0, y, z], ends: [[10, 0, z], [-10, 0, z]], axis: [0, 0, 1] })
  const line = (z) => ({ kind: 'line', faces: [0], mid: [10, 0, (8 + z) / 2], ends: [[10, 0, 8], [10, 0, z]] })
  const mids = (...edgeList) => rimsOf({ bodies: [{ id: 2, edgeList }] }).map((r) => r.near)
  assert.deepEqual(mids(line(20), ring(8), ring(20)), [[-10, 0, 8], [-10, 0, 20]])
  assert.deepEqual(mids(line(20), arc(8, 10), arc(8, -10), ring(20)), [[0, 10, 8], [0, -10, 8], [-10, 0, 20]])
  assert.deepEqual(mids({ kind: 'spline', faces: [0], mid: [7, 0, 15], ends: [[10, 0, 8], [0, 0, 18]] }, ring(8)), [[-10, 0, 8]])
})
