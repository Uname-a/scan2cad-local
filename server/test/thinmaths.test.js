// SPDX-License-Identifier: AGPL-3.0-only
// A wall along the line of a sketch (studio/thinmaths.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chainsOf, movedBy, reachOf, runsOf, sidesOf } from '../public/studio/thinmaths.js'

const line = (a, b, more = {}) => ({ kind: 'line', a, b, ...more })
const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off, `${a}, not ${b}`)

test('lines drawn in any order and direction are one chain, a circle and a closed one stand apart, construction does not count', () => {
  const { chains, curves } = chainsOf([line([10, 0], [0, 0]), line([15, 12], [15, 5]), { kind: 'arc', c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }, line([0, 50], [9, 50], { construction: true }), { kind: 'circle', c: [50, 0], r: 4 }, { kind: 'spline', pts: [[0, 0], [1, 1]] }])
  assert.equal(curves, 1)
  assert.deepEqual(chains.map((c) => [c.pieces.length, c.closed]), [[1, true], [3, false]])
  // Three lines from one place are three chains.
  assert.equal(chainsOf([line([0, 0], [5, 0]), line([0, 0], [0, 5]), line([0, 0], [-5, -5])]).chains.length, 3)
  assert.deepEqual(chainsOf([line([0, 0], [5, 0]), line([5, 0], [5, 5]), line([5, 5], [0, 0])]).chains.map((c) => c.closed), [true])
})

test('the band beside a line: a corner sharp on both sides, a round moved out and in, each side as asked', () => {
  const bent = { run: [[0, 0], [10, 0], [10, 8]], closed: false }
  const [l, r] = sidesOf(2, 'both').map((by) => movedBy(bent, by))
  const want = (got, list) => got.forEach((p, i) => p.forEach((x, k) => near(x, list[i][k])))
  want(l, [[0, 1], [9, 1], [9, 8]])
  want(r, [[0, -1], [11, -1], [11, 8]])
  assert.deepEqual([sidesOf(2, 'left'), sidesOf(2, 'right')], [[2, 0], [0, -2]])
  const [ring] = runsOf([{ kind: 'circle', c: [0, 0], r: 10 }])
  assert.equal(ring.closed, true)
  for (const p of movedBy(ring, 1)) near(Math.hypot(...p), 9, 0.01)
})

test('how far an end goes on until it is in the part', () => {
  const hit = (...list) => list.map(([t, way]) => ({ t, way }))
  // A leaning wall: as far as its last corner goes in.
  near(reachOf([hit([4, 'enter'], [6, 'leave']), hit([4.5, 'enter'], [6.5, 'leave'])], 0.2), 4.7)
  near(reachOf([hit([4, 'enter'], [4.1, 'leave'])], 0.2), 4.05)
  // Only half way through what it met, however far it was to go.
  near(reachOf([hit([4, 'enter'], [6, 'leave'])], Infinity), 5)
  assert.equal(reachOf([hit([1, 'leave']), hit([1, 'leave'])]), 0)
  assert.equal(reachOf([hit([4, 'enter']), []]), null)
})
