// SPDX-License-Identifier: AGPL-3.0-only
// A wall along the line of a sketch (studio/thinmaths.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chainsOf, curveEndsOf, endRays, endsOf, freeEnds, movedBy, reachOf, runsOf, sidesOf, tailsAt, tailsOf } from '../public/studio/thinmaths.js'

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

test('an end on another piece of the sketch is none: the foot of a T, a Y, and where a curve goes on', () => {
  const at = (list) => list.map((e) => e.at.map((x) => Math.round(x)))
  const ids = (list) => list.map((e) => [e.piece.id, e.end])
  const tee = [line([-20, 0], [20, 0], { id: 1 }), line([0, 0], [0, 15], { id: 2 })]
  assert.deepEqual(ids(endsOf(tee)), [[1, 'a'], [1, 'b'], [2, 'b']])
  const wye = [[20, 0], [-10, 15], [-10, -15]].map((b, i) => line([0, 0], b, { id: i + 1 }))
  assert.deepEqual(ids(endsOf(wye)), [[1, 'b'], [2, 'b'], [3, 'b']])
  // On a round and on a whole circle too; one that stops short of them is an end.
  const ring = { kind: 'circle', id: 9, c: [0, 0], r: 5 }
  assert.deepEqual(ids(endsOf([ring, line([5, 0], [12, 0], { id: 1 })])), [[1, 'b']])
  assert.deepEqual(ids(endsOf([ring, line([5.5, 0], [12, 0], { id: 1 })])), [[1, 'a'], [1, 'b']])
  const curve = { kind: 'spline', id: 3, pts: [[-5, 0], [0, 2], [6, 8], [10, 9]] }
  assert.deepEqual(ids(endsOf([line([-20, 0], [-5, 0], { id: 1 }), curve])), [[1, 'a']])
  assert.deepEqual(at(curveEndsOf([line([-20, 0], [-5, 0], { id: 1 }), curve])), [[10, 9]])
  const [a, b] = curveEndsOf([curve])
  assert.deepEqual(at([a, b]), [[-5, 0], [10, 9]])
  assert.ok(a.dir[0] < 0 && b.dir[0] > 0)
  assert.deepEqual(curveEndsOf([{ ...curve, closed: true }, { ...curve, construction: true }]), [])
})

test('the pieces that carry a line on are told from what was drawn: straight on, and held to it', () => {
  const held = (kind, a, b) => ({ kind, a, b })
  const drawn = [line([0, 0], [10, 0], { id: 1 }), { kind: 'arc', id: 2, c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }]
  const on = [line([0, 0], [-4, 0], { id: 3 }), line([15, 5], [15, 9], { id: 4 })]
  const constraints = [held('parallel', 3, 1), held('tangent', 4, 2)]
  const ids = (s) => tailsOf(s).map((x) => x.id)
  assert.deepEqual(ids({ entities: [...drawn, ...on], constraints }).sort(), [3, 4])
  // One line carried on at both its ends, the newest end told first: the line itself is none of them.
  const both = { entities: [drawn[0], on[0], line([10, 0], [12, 0], { id: 7 })], constraints: [held('parallel', 3, 1), held('parallel', 7, 1)] }
  assert.deepEqual(tailsOf(both), [{ id: 3, on: 1, at: 'a' }, { id: 7, on: 1, at: 'b' }])
  assert.deepEqual(tailsAt(tailsOf(both), { piece: drawn[0], end: 'b' }), [7])
  // Carried on twice: both go, the last one first.
  const twice = { entities: [...drawn, on[0], line([-4, 0], [-6, 0], { id: 5 })], constraints: [held('parallel', 3, 1), held('parallel', 5, 3)] }
  assert.deepEqual(ids(twice), [5, 3])
  assert.deepEqual(tailsAt(tailsOf(twice), { piece: drawn[0], end: 'a' }), [3, 5])
  assert.deepEqual(tailsAt(tailsOf(twice), { piece: drawn[1], end: 'b' }), [])
  // Held by nothing, or round a corner, it is a line like others.
  assert.deepEqual(tailsOf({ entities: [...drawn, ...on], constraints: [] }), [])
  assert.deepEqual(tailsOf({ entities: [drawn[0], line([10, 0], [10, 6], { id: 6 })], constraints: [held('parallel', 6, 1)] }), [])
  assert.deepEqual(tailsOf({ entities: [drawn[0]] }), [])
})

test('an end that stands free is told by what lies ahead from just inside it', () => {
  const frame = { origin: [0, 0, 5], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
  const { rays, ends } = endRays({ thin: { thickness: 2, side: 'both' }, extent: { kind: 'distance', from: 0, to: 8 }, draftDeg: 0 }, { frame, entities: [line([0, 0], [10, 0], { id: 1 })] })
  assert.deepEqual([ends, rays.length], [2, 12])
  rays[0].from.forEach((x, k) => near(x, [0.3, 0.98, 5.05][k]))
  assert.deepEqual(rays[0].dir.map((x) => x + 0), [-1, 0, 0])
  const [inPart, free] = [[{ t: 1.9, way: 'leave' }], [{ t: 0.3, way: 'leave' }]]
  assert.equal(freeEnds([...Array(6).fill(inPart), ...Array(6).fill(free)], ends), 1)
  // One corner of it out is an end that does not reach; one that begins in the air was cut off since, and is none.
  assert.equal(freeEnds([...Array(5).fill(inPart), free, ...Array(6).fill([{ t: 2, way: 'enter' }])], ends), 1)
  assert.equal(freeEnds(Array(12).fill(inPart), ends), 0)
  assert.equal(endRays({ thin: { thickness: 2 }, extent: { kind: 'distance', from: 0, to: 8 } }, { frame, entities: [{ kind: 'circle', id: 1, c: [0, 0], r: 4 }] }).ends, 0)
})
