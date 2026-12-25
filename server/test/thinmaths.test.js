// SPDX-License-Identifier: AGPL-3.0-only
// A wall along an open line of a sketch (studio/thinmaths.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NoWall, beside, chainsOf, drawnLoop, entitiesOf, lengthOf, longer, reachOf, wallOf } from '../public/studio/thinmaths.js'

const line = (a, b, more = {}) => ({ kind: 'line', a, b, ...more })
const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off, `${a}, not ${b}`)
/** The area an outline goes round, its arcs in short pieces. */
const area = (loop) => {
  const P = drawnLoop(loop)
  return Math.abs(P.slice(1).reduce((s, q, i) => s + P[i][0] * q[1] - q[0] * P[i][1], 0) / 2)
}

test('lines drawn in any order and direction are one chain, a circle and a closed one stand apart, construction does not count', () => {
  const { chains, curves } = chainsOf([line([10, 0], [0, 0]), line([15, 12], [15, 5]), { kind: 'arc', c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }, line([0, 50], [9, 50], { construction: true }), { kind: 'circle', c: [50, 0], r: 4 }, { kind: 'spline', pts: [[0, 0], [1, 1]] }])
  assert.equal(curves, 1)
  assert.deepEqual(chains.map((c) => [c.pieces.length, c.closed]), [[1, true], [3, false]])
  near(lengthOf(chains[1]), 17 + (5 * Math.PI) / 2)
  // Three lines from one place are three chains.
  assert.equal(chainsOf([line([0, 0], [5, 0]), line([0, 0], [0, 5]), line([0, 0], [-5, -5])]).chains.length, 3)
  assert.deepEqual(chainsOf([line([0, 0], [5, 0]), line([5, 0], [5, 5]), line([5, 5], [0, 0])]).chains.map((c) => c.closed), [true])
})

test('the outline: a corner sharp on both sides, a tangent arc run through, each side as asked', () => {
  const bent = { pieces: [line([0, 0], [10, 0]), line([10, 0], [10, 8])], closed: false }
  const { loops, inside } = wallOf(bent, 2, 'both')
  assert.equal(loops[0].length, 6)
  near(area(loops[0]), 36)
  assert.deepEqual(inside, [5, 0])
  near(area(wallOf(bent, 2, 'left').loops[0]), 2 * 18 - 4)
  near(area(wallOf(bent, 2, 'right').loops[0]), 2 * 18 + 4)
  const round = { pieces: [line([0, 0], [10, 0]), { kind: 'arc', c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }, line([15, 5], [15, 12])], closed: false }
  near(area(wallOf(round, 1, 'both').loops[0]), 17 + (5 * Math.PI) / 2, 0.05)
  // Arcs go to the engine counter-clockwise.
  assert.ok(entitiesOf([wallOf(round, 1, 'both')]).every((e) => e.kind !== 'arc' || e.sweep > 0))
})

test('a line meeting an arc at an angle, and a ring', () => {
  const chain = { pieces: [line([-10, 0], [0, 0]), { kind: 'arc', c: [5, 0], r: 5, start: Math.PI, sweep: -Math.PI / 2 }], closed: false }
  const [one] = [beside(chain, 1)]
  near(Math.hypot(one[0].b[0] - 5, one[0].b[1]), 6)
  near(one[0].b[1], 1)
  const [ring] = chainsOf([{ kind: 'circle', c: [0, 0], r: 10 }]).chains
  const w = wallOf(ring, 2, 'both')
  assert.deepEqual(entitiesOf([w]).map((e) => [e.kind, e.r]), [['circle', 9], ['circle', 11]])
  near(Math.hypot(...w.inside), 10)
})

test('what takes no wall says why', () => {
  const why = (chain, thick, side = 'both') => {
    try {
      wallOf(chain, thick, side)
      return null
    } catch (err) {
      assert.ok(err instanceof NoWall)
      return err.message
    }
  }
  assert.equal(why({ pieces: [{ kind: 'arc', c: [0, 0], r: 1, start: 0, sweep: 2 }], closed: false }, 3), 'round')
  assert.equal(why({ pieces: [line([0, 0], [10, 0]), line([10, 0], [10, 1]), line([10, 1], [20, 1]), line([20, 1], [20, 0.5])], closed: false }, 6), 'short')
  assert.equal(why({ pieces: [line([0, 0], [10, 0]), line([10, 0], [2, 0])], closed: false }, 1), 'corner')
})

test('ends carried on to the part', () => {
  const chain = longer({ pieces: [line([0, 0], [10, 0]), { kind: 'arc', c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }], closed: false }, [2, 3])
  assert.deepEqual(chain.pieces[0].a, [-2, 0])
  assert.equal(chain.pieces.length, 3)
  near(chain.pieces[2].b[1], 8)
  const hit = (...list) => list.map(([t, way]) => ({ t, way }))
  // A leaning wall: as far as its last corner goes in.
  near(reachOf([hit([4, 'enter'], [6, 'leave']), hit([4.5, 'enter'], [6.5, 'leave'])]), 4.7)
  near(reachOf([hit([4, 'enter'], [4.1, 'leave'])]), 4.05)
  assert.equal(reachOf([hit([1, 'leave']), hit([1, 'leave'])]), 0)
  assert.equal(reachOf([hit([4, 'enter']), []]), null)
})
