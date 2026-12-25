// SPDX-License-Identifier: AGPL-3.0-only
// Where a cut comes out of the part and how far past it it runs (through.js): through with room to spare, blind to its depth.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BESIDE, PAST_END, ROOM, comesOut, cutEnds, outsOf } from '../src/through.js'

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
/** One hole up z at the middle of all, its wall from and to, read off a scan (guess 0.6) unless said. */
const one = (e, from, to, more = {}) => {
  const { r = 2, guess = 0.6, floors } = more
  return cutEnds({ tryCall: e.tryCall, body: 'B', holes: [{ at: [0, 0, 0], from, to, floors }], dir: [0, 0, 1], r, guess })
}

test('a hole read 1.1 µm short of the top goes on through it with room to spare, at each of a pattern’s places', async () => {
  // The bench flange of 24 Dec: its top at 8.05, its tool ended at 8.0489.
  const e = engine(() => [[0, 8.05]])
  const holes = [0, 1, 2, 3, 4, 5].map((k) => ({ at: [23 * Math.cos(k), 23 * Math.sin(k), 0], from: 0, to: 8.0489 }))
  const cut = (en, more = {}) => cutEnds({ tryCall: en.tryCall, body: 'Body', holes, dir: [0, 0, 1], r: 3.3, ...more })
  near(await cut(e), { from: -ROOM, to: 8.05 + ROOM })
  assert.equal(e.calls.length, 1)
  assert.deepEqual(e.calls[0][1].bodies, ['Body'])
  assert.equal(e.calls[0][1].rays.length, 6 * 21)
  // One of the places under a boss 12 mm high: the extrude they are of ends there, and all keep to it.
  const boss = engine((x, y) => [[0, Math.hypot(x - 23, y) < 6 ? 12 : 8.05]])
  near(await cut(boss), { from: -ROOM, to: 8.0489 })
  // Read off the scan, each by itself: it is told that one tool does not do for them.
  assert.equal((await cut(boss, { guess: 0.6 })).apart, Infinity)
  assert.equal((await cut(e, { guess: 0.6 })).apart, 0)
})

test('a blind hole keeps its depth: by the part that goes on under it, or by the floor the scan shows', async () => {
  const block = engine(() => [[0, 20]])
  near(await one(block, 8, 20, { guess: 0 }), { from: 8, to: 20 + ROOM })
  // Its floor by the scan, 0.4 mm thick or 0.2: a floor, whatever is left under it. And where the scan does not show it, as before.
  for (const at of [0.4, 0.2]) near(await one(block, at + 0.1, 20, { floors: [at, null] }), { from: at, to: 20 + ROOM })
  // The part's underside whole under it, and no floor seen: as deep as the wall was; over a face it nearly reaches, through it.
  near(await one(block, 3, 20, { floors: [3, null] }), { from: 3, to: 20 + ROOM })
  near(await one(block, 0.1, 20, { floors: [0.1, null] }), { from: -ROOM, to: 20 + ROOM })
  near(await one(block, 8, 20), { from: 7.4, to: 20 + ROOM })
  // Extruded to 0.4 mm of the part's underside, exactly: a floor there, though nobody read one.
  near(await one(block, 0.4, 20, { guess: 0 }), { from: 0.4, to: 20 + ROOM })
  // No answer, or a short one: as given.
  assert.deepEqual(await one({ tryCall: async () => null }, 1, 9, { guess: 0 }), { from: 1, to: 9, apart: 0 })
  assert.deepEqual(await one({ tryCall: async () => ({ json: { rays: [] } }) }, 1, 9, { floors: [0.8, null] }), { from: 0.8, to: 9.6, apart: 0 })
})

test('what stands behind the face is not dug into: half way to it at most, though the scan’s hole would run on 0.6 mm unasked', async () => {
  for (const [gap, room] of [[0.3, 0.15], [0.6, 0.3], [2, ROOM]]) near(await one(engine(() => [[0, 8], [8 + gap, 12]]), 0.1, 7.9), { from: -ROOM, to: 8 + room })
  // Behind one of a pattern's places and not the others: room for all is what that one has.
  const holes = [0, 20, 40].map((x) => ({ at: [x, 0, 0], from: 0.1, to: 7.9 }))
  const e = engine((x) => (x > 30 ? [[0, 8], [8.8, 12]] : [[0, 8]]))
  const r = await cutEnds({ tryCall: e.tryCall, body: 'B', holes, dir: [0, 0, 1], r: 2, guess: 0.6 })
  near(r, { from: -ROOM, to: 8.4 })
  assert.equal(r.apart, 0)
  // One of them on a face 3 mm higher, its shelf's underside below that: cut to the higher, the shelf would be dug into.
  const step = engine((x) => (x > 30 ? [[0, 5], [5.8, 12]] : [[0, 8]]))
  const far = await cutEnds({ tryCall: step.tryCall, body: 'B', holes: holes.map((h) => ({ ...h, to: h.at[0] > 30 ? 4.9 : 7.9 })), dir: [0, 0, 1], r: 2, guess: 0.6 })
  assert.ok(Math.abs(far.apart - 2.2) < 1e-6, String(far.apart))
})

test('a mouth in a face that slopes is cut past its high side; a wall that goes on up beside the hole is not nicked', async () => {
  // 30° across the hole: on its rim from 6.8 to 9.2, the wall's highest point seen at 8.9.
  const slope = (x) => 8 + x * Math.tan(Math.PI / 6)
  const high = (await one(engine((x) => [[0, slope(x)]]), 0.1, 8.9)).to
  assert.ok(high >= slope(2) + ROOM && high < slope(2.2) + ROOM, String(high))
  // A step across it, half its mouth 1 mm higher.
  near(await one(engine((x) => [[0, x > 0.5 ? 8.8 : 8]]), 0.1, 7.9), { from: -ROOM, to: 8.8 + ROOM })
  // Beside a wall it stands 0.05 mm off: the hair the numbers can still move by, and no more.
  near(await one(engine((x) => [[0, x > 2.05 ? 20 : 8]]), 0.1, 7.9), { from: -ROOM, to: 8 + BESIDE })
})

test('where one hole comes out, by what is on its rays, and how far past it there is room', () => {
  const at = { wall: 7.999, guess: 0 }
  const plate = [[0, 8]]
  assert.deepEqual(outsOf([plate, []], at), [8, null])
  // More than a floor's thickness past the wall: blind. As much on a scan's, where nothing says that is a floor: scatter.
  assert.equal(outsOf([plate, [[0, 8.4]]], at), null)
  assert.deepEqual(outsOf([plate, [[0, 8.4]]], { wall: 7.6, guess: 0.6 }), [8, 8.4])
  // What begins past the wall's end is another wall, however thick.
  assert.deepEqual(outsOf([[[0, 8], [8.3, 30]]], at), [8])
  assert.deepEqual(comesOut([{ outs: [8], lines: [plate] }]), { exit: 8, room: ROOM, clash: 0 })
  assert.equal(comesOut([{ outs: [8], lines: [[[0, 8], [8.001, 9]]] }]).room, PAST_END)
  assert.equal(comesOut([{ outs: [null], lines: [[]] }]), null)
})
