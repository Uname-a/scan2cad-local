// SPDX-License-Identifier: AGPL-3.0-only
// Where a cut comes out of the part and how far past it it runs (through.js): through with room to spare, blind to its depth.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PAST_END, ROOM, comesOut, cutEnds } from '../src/through.js'

/** An engine that knows one thing: where a line along z is inside the part, by its x and y: inside(x, y) → [[z in, z out], …]. */
const engine = (inside) => {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool !== 'reverse_body_probe') return null
    return {
      json: {
        rays: args.rays.map(({ from, dir }) => {
          const up = dir[2] > 0 ? 1 : -1
          const hits = inside(from[0], from[1]).flatMap(([a, b]) => [
            { t: (a - from[2]) * up, way: up > 0 ? 'enter' : 'leave' },
            { t: (b - from[2]) * up, way: up > 0 ? 'leave' : 'enter' },
          ])
          return { hits: hits.sort((p, q) => p.t - q.t) }
        }),
      },
    }
  }
  return { tryCall, calls }
}
const near = (got, want) => assert.ok(Math.abs(got.from - want.from) < 1e-6 && Math.abs(got.to - want.to) < 1e-6, `${JSON.stringify(got)} not ${JSON.stringify(want)}`)

test('a hole read 1.1 µm short of the top goes on through it with room to spare, at each of a pattern’s places', async () => {
  // The bench flange of 24 Dec: its top at 8.05, its tool ended at 8.0489.
  const e = engine(() => [[0, 8.05]])
  const places = [0, 1, 2, 3, 4, 5].map((k) => [23 * Math.cos(k), 23 * Math.sin(k), 0])
  near(await cutEnds({ tryCall: e.tryCall, body: 'Body', places, dir: [0, 0, 1], r: 3.3, from: 0, to: 8.0489 }), { from: -ROOM, to: 8.05 + ROOM })
  assert.equal(e.calls.length, 1)
  assert.deepEqual(e.calls[0][1].bodies, ['Body'])
  assert.equal(e.calls[0][1].rays.length, 6 * 13)
  // One of the places under a boss 12 mm high: it is blind there, and all keep to it.
  const boss = engine((x, y) => [[0, Math.hypot(x - 23, y) < 6 ? 12 : 8.05]])
  near(await cutEnds({ tryCall: boss.tryCall, body: 'Body', places, dir: [0, 0, 1], r: 3.3, from: 0, to: 8.0489 }), { from: -ROOM, to: 8.0489 })
})

test('a blind hole keeps its depth: by the part that goes on under it, or by the floor the scan shows', async () => {
  const e = engine(() => [[0, 20]])
  near(await cutEnds({ tryCall: e.tryCall, body: 'B', places: [[0, 0, 0]], dir: [0, 0, 1], r: 2, from: 8, to: 20 }), { from: 8, to: 20 + ROOM })
  // A floor 0.2 mm thick that the scan shows is a floor.
  near(await cutEnds({ tryCall: e.tryCall, body: 'B', places: [[0, 0, 0]], dir: [0, 0, 1], r: 2, from: 0.2, to: 20, blind: [true, false] }), { from: 0.2, to: 20 + ROOM })
  assert.deepEqual(await cutEnds({ tryCall: async () => assert.fail('nothing to ask'), body: 'B', places: [[0, 0, 0]], dir: [0, 0, 1], r: 2, from: 1, to: 9, blind: [true, true] }), { from: 1, to: 9 })
  // No answer: as given.
  assert.deepEqual(await cutEnds({ tryCall: async () => null, body: 'B', places: [[0, 0, 0]], dir: [0, 0, 1], r: 2, from: 1, to: 9 }), { from: 1, to: 9 })
})

test('it runs no further than half way to what stands behind the face, and a hair where the wall goes on beside it', () => {
  const plate = [[0, 8]]
  assert.deepEqual(comesOut([plate], [plate], 7.999), { exit: 8, room: ROOM })
  // A second wall 0.4 mm behind the first.
  const two = comesOut([[[0, 8], [8.4, 12]]], [[[0, 8], [8.4, 12]]], 7.999)
  assert.ok(Math.abs(two.room - 0.2) < 1e-9 && two.exit === 8)
  // A pocket's hole that opens on the pocket's floor, its wall going on up beside it.
  assert.deepEqual(comesOut([plate], [[[0, 12]], plate], 7.999), { exit: 8, room: PAST_END })
  // A face that slopes: past its higher side.
  assert.equal(comesOut([plate], [[[0, 8.2]], [[0, 7.8]]], 7.999).exit, 8.2)
  // More than a floor's thickness under it: blind. No material on any line: nothing to go by.
  assert.equal(comesOut([plate, [[0, 8.4]]], [plate], 8), null)
  assert.equal(comesOut([[]], [[]], 5), null)
})
