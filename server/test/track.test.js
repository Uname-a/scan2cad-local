// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Tracking by markers (CAPTURE.md Y59 to Y67) on made-up scans, where every
// frame's true place is known: held, found anywhere, never a wrong place, a
// look-alike layout refused, a moved dot named.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, fitPlace, invert, placeGap, createMarkerMap, findAnywhere, createTracker } from '../src/capture/track.js'
import { madeUpScan, orbit, runBench, seeded } from '../src/capture/trackbench.js'

const rnd = seeded(11)
const DOTS = []
while (DOTS.length < 140) {
  const p = [rnd() * 260 - 130, rnd() * 260 - 130, rnd() * 20]
  if (DOTS.every((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) > 9)) DOTS.push(p)
}
const SCAN = madeUpScan({ dots: DOTS, frames: 600 })

test('a placement is fitted back from the points it moved', () => {
  const truth = orbit(0.37)
  const a = [[0, 0, 300], [40, 5, 280], [-30, 20, 310], [10, -35, 295]]
  const b = a.map((p) => apply(truth, p))
  const fit = fitPlace(a, b)
  assert.ok(placeGap(fit, truth, a) < 1e-9)
  assert.ok(placeGap(invert(invert(truth)), truth, a) < 1e-9)
})

test('a clean scan is held frame to frame, every place within a tenth of a millimetre', () => {
  const b = runBench(SCAN, 'clean')
  assert.equal(b.placed, b.frames)
  assert.equal(b.wrong, 0)
  assert.ok(b.error.p95 < 0.1, `95% ${b.error.p95}`)
  assert.equal(b.moved, 0)
})

test('spoiled scans: never a wrong place, and held again as soon as four dots are back', () => {
  for (const spoil of ['half-dropped', 'hand', 'fast-sweep', 'pause', 'resume']) {
    const b = runBench(SCAN, spoil)
    assert.equal(b.wrong, 0, spoil)
    assert.equal(b.lookAlike, 0, spoil)
    assert.equal(b.moved, 0, spoil)
    for (const after of b.backAfter) assert.ok(after <= 1, `${spoil}: back after ${after} frames`)
    assert.ok(b.error.p95 < 0.1, `${spoil}: 95% ${b.error.p95}`)
    // Lost only where the hand left fewer than four dots; those wait, and are not placed afterwards either.
    if (spoil === 'hand') {
      assert.ok(b.lost > 0 && b.placed + b.lost === b.frames)
      assert.equal(b.retried.placed, 0)
    } else assert.equal(b.placed, b.frames, spoil)
  }
})

test('a dot knocked 5 mm is named, and no place follows it', () => {
  const b = runBench(SCAN, 'moved-dot')
  assert.equal(b.movedRight, true)
  assert.equal(b.moved, 1)
  assert.equal(b.wrong, 0)
  assert.equal(b.placed, b.frames)
})

test('dots on something else in view, drifting slowly, never join the map nor lead a place astray', () => {
  // Ten more dots, among the part's, sliding 0.4 mm a frame (as on real scans: a second body, 0.2 to 0.5 mm a frame).
  const r2 = seeded(9)
  const body = Array.from({ length: 10 }, () => [r2() * 160 - 80, r2() * 160 - 80, r2() * 20])
  const scan = SCAN.map((f, i) => {
    const back = invert(f.truth)
    const extra = body.map((d) => apply(back, [d[0] + 0.4 * i, d[1], d[2]])).filter((c) => c[2] > 180 && c[2] < 420 && Math.abs(c[0]) < c[2] / 4 && Math.abs(c[1]) < c[2] / 5.3)
    return { ...f, markers: [...f.markers, ...extra.map((position) => ({ position, quality: 1 }))] }
  })
  assert.ok(scan.some((f) => f.markers.length > SCAN[0].markers.length + 2))
  const b = runBench(scan, 'clean')
  assert.equal(b.wrong, 0)
  assert.equal(b.placed, b.frames)
  assert.ok(b.mapDots <= DOTS.length, `map ${b.mapDots} dots for ${DOTS.length} on the part`)
})

test('found anywhere from five dots with nothing known, from four when asked; dots from somewhere else are not placed', () => {
  const map = createMarkerMap(DOTS)
  for (const n of [5, 4]) {
    let found = 0
    for (const f of SCAN.filter((_, i) => i % 50 === 0)) {
      const some = f.markers.slice(0, n).map((m) => ({ p: m.position }))
      const r = findAnywhere(map, some, n === 4 ? { agree: 4 } : {})
      if (r.pose) {
        found++
        assert.ok(placeGap(r.pose, f.truth, some.map((s) => s.p)) < 0.3)
      }
    }
    assert.ok(found >= 10, `${n} dots: found ${found} of 12`)
  }
  // Four alone are not enough by default: three dots fit somewhere by chance in a big map, and a fourth may.
  assert.equal(findAnywhere(map, SCAN[0].markers.slice(0, 4).map((m) => ({ p: m.position }))).pose, null)
  // Too few to say.
  assert.equal(findAnywhere(map, SCAN[0].markers.slice(0, 3).map((m) => ({ p: m.position })), { agree: 4 }).why, 'too-few')
  // A layout the map does not have.
  const r2 = seeded(5)
  const strange = Array.from({ length: 8 }, () => ({ p: [r2() * 120 - 60, r2() * 90 - 45, 280 + r2() * 30] }))
  assert.equal(findAnywhere(map, strange).pose, null)
})

test('on a regular grid, where many places fit as well, no place is taken', () => {
  const grid = []
  for (let x = -90; x <= 90; x += 15) for (let y = -90; y <= 90; y += 15) grid.push([x, y, 0])
  const map = createMarkerMap(grid)
  const truth = orbit(0.1)
  const back = invert(truth)
  const seen = grid.map((p) => apply(back, p)).filter((c) => Math.abs(c[0]) < 25 && Math.abs(c[1]) < 25).map((p) => ({ p }))
  assert.ok(seen.length >= 6)
  const r = findAnywhere(map, seen)
  assert.equal(r.pose, null)
  assert.equal(r.why, 'look-alike')
  // A tracker held on the grid stays on the true place frame to frame; found anywhere it would refuse.
  const t = createTracker({ map: grid, start: null })
  assert.equal(t.step(seen.map((s) => s.p), 0).state, 'look-alike')
})
