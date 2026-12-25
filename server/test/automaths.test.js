// SPDX-License-Identifier: AGPL-3.0-only
// Automatic surface (public/studio/automaths.js, PARITY.md X25): the way that suits, the time, and what the engine's answer says is wrong.
import test from 'node:test'
import assert from 'node:assert/strict'
import { digitsFor, FEWEST, farMore, MOST, PLACES, paceAfter, patchesAt, placeOf, readingOf, secondsFor, spanFor, suitsBy, troublesOf } from '../public/studio/automaths.js'

test('a part mostly flat and round is laid out by its edges, a freeform shape evenly', () => {
  assert.equal(suitsBy([]), null)
  assert.deepEqual(suitsBy([{ kind: 'flat', area: 60 }, { kind: 'round', area: 30 }, { kind: 'free', area: 10 }]), { way: 'mechanical', made: 0.9 })
  assert.equal(suitsBy([{ kind: 'flat', area: 40 }, { kind: 'free', area: 60 }]).way, 'organic')
})

test('the time told holds what the engine took on real scans, and follows this computer’s pace', () => {
  // Patches and seconds, as measured: a screw, a wedge, a flange, a plate, a bracket.
  for (const [n, s] of [[376, 45], [320, 46], [471, 66], [398, 64], [460, 105]]) {
    const [lo, hi] = spanFor(n)
    assert.ok(lo <= s && s <= hi, `${n}: ${s} s, told ${lo} to ${hi}`)
  }
  assert.equal(secondsFor(undefined), secondsFor(400))
  let pace = 1
  for (let i = 0; i < 6; i++) pace = paceAfter(pace, 400, 3 * secondsFor(400))
  assert.ok(Math.abs(pace - 3) < 0.05)
})

test('a shape that took many more patches than asked for is told, a few more are not', () => {
  assert.equal(farMore(60, 295), true)
  assert.equal(farMore(60, 46), false)
  assert.equal(farMore(400, 520), false)
  assert.equal(farMore(null, 900), false)
})

test('a size on a tiny part is not said as nothing', () => {
  assert.deepEqual([[1.34, 2], [0.25, 2], [0.00042, 2], [0.03, 1], [0, 2]].map(([v, usual]) => digitsFor(v, usual)), [2, 2, 5, 3, 2])
})

test('the slider goes from the fewest to the most, never back', () => {
  const all = Array.from({ length: PLACES + 1 }, (_, i) => patchesAt(i))
  assert.deepEqual([all[0], all.at(-1)], [FEWEST, MOST])
  assert.ok(all.every((n, i) => !i || n >= all[i - 1]))
  assert.ok(Math.abs(patchesAt(placeOf(400)) - 400) <= 50)
})

test('each place that is not right is listed, the engine’s words left out', () => {
  const json = {
    closed: true,
    complete: false,
    layout: { patches: 417, holesFilled: 1, filledPct: 0.4 },
    follows: { max: 0.76, limit: 0.375, within: [{ mm: 0.05, pct: 88.9 }, { mm: 0.1, pct: 95.5 }], missed: { places: 13, pct: 0.38, worst: [{ at: [1, 2, 3], off: 0.76, area: 4 }] }, bodyToScan: { max: 1.2, at: [4, 5, 6] } },
    folded: { patches: 28, worst: [{ at: [7, 8, 9], area: 0.2 }], sides: 1, worstSides: [{ at: [1, 1, 1], angle: 170, scan: 3 }] },
  }
  assert.deepEqual(troublesOf(json).map((x) => x.kind), ['missed', 'made', 'folded', 'turned'])
  const r = readingOf(json)
  assert.deepEqual([r.patches, r.mm, r.pct, r.max, r.closed, r.whole, r.holes, r.missed, r.folded], [417, 0.1, 95.5, 0.76, true, false, 1, 13, 28])
  assert.equal(readingOf({ layout: { leftOutPct: 3.28 } }).leftPct, 3.28)
  // As good as it gets: nothing past the limit.
  assert.deepEqual(troublesOf({ ...json, folded: undefined, follows: { ...json.follows, missed: { places: 0, pct: 0 }, bodyToScan: { max: 0.2, at: [0, 0, 0] } } }), [])
  assert.deepEqual(troublesOf({ layout: { left: [{ at: [1, 0, 0], why: 'x' }] } }), [{ kind: 'left', at: [1, 0, 0] }])
  assert.deepEqual(troublesOf(null), [])
})
