// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import { closeOpenChains } from '../src/profile.js'
import { closeTurned, closingWords } from '../src/turnedclose.js'

const line = (id, a, b) => ({ id, kind: 'line', a, b })
/** Points of the scan along a wall, the air on the side of n. */
const seen = (a, b, n, count = 20) => Array.from({ length: count }, (_, k) => ({ p: [a[0] + ((k + 0.5) / count) * (b[0] - a[0]), a[1] + ((k + 0.5) / count) * (b[1] - a[1])], n }))

// A cap, its underside not scanned: the outside whole, the top's rim, and of the hollow under it the first 10 mm in short pieces.
const box = { min: [0, 0], max: [20, 34] }
const cap = [line(1, [16, 0.1], [16, 34]), line(2, [16, 34], [13, 34]), line(3, [13, 34], [13, 26]), line(4, [13, 26], [12.3, 25.5]), line(5, [12.3, 25.5], [12.2, 24.4])]
const capSeen = [...seen([16, 0], [16, 34], [1, 0]), ...seen([16, 34], [13, 34], [0, 1]), ...seen([13, 34], [13, 26], [-1, 0])]

test('a wall seen for a millimetre is not carried on for 24: the hollow is closed across to the axis', () => {
  const was = closeOpenChains(cap, box, { only: 'longest', samples: capSeen })
  assert.equal(was.set[5].b[1], 0, 'carried on down to the bottom before')
  const c = closeTurned(cap, box, { samples: capSeen })
  assert.equal(c.closed, 1)
  assert.equal(c.set[5], undefined)
  assert.ok(c.add.some((l) => l.a[1] === 24.4 && l.b[1] === 24.4 && l.b[0] === 0), JSON.stringify(c.add))
  assert.ok(c.other.made < 0.8 * c.other.was)
  assert.match(closingWords(c.other), /across to the axis: \d+ mm² of its surface made up, not \d+/)
})

test('a bore seen for most of its depth runs on through, and a profile with nothing carried on is closed as before', () => {
  const bore = [line(1, [16, 0.1], [16, 34]), line(2, [16, 34], [5, 34]), line(3, [5, 34], [5, 12])]
  const samples = [...seen([16, 0], [16, 34], [1, 0]), ...seen([5, 34], [5, 12], [-1, 0])]
  assert.deepEqual(closeTurned(bore, box, { samples }), closeOpenChains(bore, box, { only: 'longest', samples }))
  // Its middle alone unseen, a cross hole's half circle beside it: bridged, the circle dropped.
  const through = [line(1, [8, 13], [8, 20]), line(2, [8, 20], [15, 20]), line(3, [15, 20], [15, 8]), line(4, [15, 8], [30, 8]), line(5, [30, 8], [30, 0.3]), line(6, [8, 4], [8, 0.2]), { id: 7, kind: 'arc', c: [0, 16], r: 0.4, start: -Math.PI / 2, sweep: Math.PI }]
  const flange = { min: [0, 0], max: [30.05, 20.05] }
  assert.deepEqual(closeTurned(through, flange), closeOpenChains(through, flange, { only: 'longest' }))
})

test('a ring open over its foot is left open, no floor drawn across it to the axis', () => {
  // As on one Revo capture: the ring's outside, top and bore, and its foot not scanned, both ends on a round.
  const ring = [{ id: 1, kind: 'arc', c: [16.2, 2.4], r: 2.2, start: -0.4, sweep: 0.4 + Math.PI / 2 }, line(2, [16.2, 4.6], [16.2, 20]), line(3, [16.2, 20], [12.4, 20]), line(4, [12.4, 20], [12.4, 6]), { id: 5, kind: 'arc', c: [9.4, 6], r: 3, start: 0, sweep: -0.8 }]
  const foot = { min: [0, 0], max: [20, 20.1] }
  const samples = [...seen([16.2, 4.6], [16.2, 20], [1, 0]), ...seen([16.2, 20], [12.4, 20], [0, 1]), ...seen([12.4, 20], [12.4, 6], [-1, 0])]
  const was = closeOpenChains(ring, foot, { only: 'longest', samples })
  assert.equal(was.closed, 0)
  assert.deepEqual(closeTurned(ring, foot, { samples }), was)
})

test('a core seen inside a sleeve is joined in, the part on the side of it the scan’s normals say', () => {
  const sleeve = [line(1, [12.3, 3.3], [12.3, 2.4]), line(2, [12.3, 2.4], [16, 0.2]), line(3, [16, 0.2], [16, 34])]
  const core = [line(4, [10.8, 22], [10.8, 37]), line(5, [10.8, 37], [10, 37.1])]
  const bounds = { min: [0, 0], max: [22, 37.2] }
  const samples = [...seen([16, 0.2], [16, 34], [1, 0]), ...seen([10.8, 22], [10.8, 37], [1, 0])]
  const c = closeTurned([...sleeve, ...core], bounds, { samples })
  assert.equal(c.other.joined, 1)
  assert.deepEqual(c.drop, [])
  // From the sleeve's end down the gap to the core's lower end, and from its top to the axis.
  assert.ok(c.add.some((l) => l.a.join() === '16,34' && l.b.join() === '10.8,22'), JSON.stringify(c.add))
  assert.ok(c.add.some((l) => l.a[1] === 37.2 && l.b.join() === '0,37.2'), JSON.stringify(c.add))
  // Its surface facing the axis, it is a bore: joined by its top.
  const hollow = closeTurned([...sleeve, line(4, [10.8, 22], [10.8, 34])], bounds, { samples: [...seen([16, 0.2], [16, 34], [1, 0]), ...seen([10.8, 22], [10.8, 34], [-1, 0])] })
  assert.ok(hollow.add.some((l) => l.a.join() === '16,34' && l.b.join() === '10.8,34'), JSON.stringify(hollow.add))
})
