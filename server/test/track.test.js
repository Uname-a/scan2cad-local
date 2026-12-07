// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Tracking by markers (CAPTURE.md Y59 to Y67) on made-up scans, where every
// frame's true place is known: held, found anywhere, never a wrong place, a
// look-alike layout refused, a moved dot named.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, compose, fitPlace, invert, placeGap, createMarkerMap, findAnywhere, createTracker } from '../src/capture/track.js'
import { madeUpScan, orbit, runBench, seeded } from '../src/capture/trackbench.js'
import { solveMap } from '../src/capture/mapsolve.js'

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

test('dots shifted a millimetre are named moved, by how far, once they join again; no place follows them', () => {
  // As on a real scan (3c369296: four dots 0.7 to 1.3 mm off later on, by Revo Scan's places as by ours): too little
  // to be called knocked, too much to be matched; they joined the map again beside their old places, as twins.
  const half = 300
  const shifted = [10, 40, 70].map((k) => DOTS[k])
  const scan = SCAN.map((f, i) => {
    if (i < half) return f
    const back = invert(f.truth)
    return {
      ...f,
      markers: f.markers.map((m) => {
        const w = apply(f.truth, m.position)
        return shifted.some((d) => Math.hypot(d[0] - w[0], d[1] - w[1], d[2] - w[2]) < 0.5) ? { ...m, position: apply(back, [w[0] + 1, w[1], w[2]]) } : m
      }),
    }
  })
  const t = createTracker({ start: scan[0].truth })
  const placed = scan.map((f, i) => t.step(f.markers, f.time, i))
  assert.ok(placed.every((r, i) => r.pose && placeGap(r.pose, scan[i].truth, scan[i].markers.map((m) => m.position)) < 0.3))
  const moved = t.events.filter((e) => e.kind === 'moved')
  assert.ok(moved.length >= 1 && moved.length <= shifted.length, `${moved.length} named`)
  for (const e of moved) {
    assert.ok(shifted.some((d) => Math.hypot(d[0] - e.at[0], d[1] - e.at[1], d[2] - e.at[2]) < 0.3), `named at ${e.at}`)
    assert.ok(Math.abs(e.by - 1) < 0.3, `by ${e.by}`)
  }
  // No dot is in the map twice.
  const live = t.map.dots.filter((d) => d.confirmed && !d.moved)
  assert.ok(live.every((d) => live.every((e) => e === d || Math.hypot(e.p[0] - d.p[0], e.p[1] - d.p[1], e.p[2] - d.p[2]) > 2.5)))
})

test('three of the map\'s dots beside new ones hold the place frame to frame when asked, only while they fit tightly', () => {
  // As on a real scan (adf9b15e: three known dots and three new ones, lost for 49 frames while four were needed).
  const run = (spoilKnown, thinHold = true) => {
    const t = createTracker({ start: SCAN[0].truth, thinHold })
    for (const f of SCAN.slice(0, 100)) t.step(f.markers, f.time)
    const f = SCAN[100]
    const back = invert(f.truth)
    const r = seeded(17)
    // Three new dots in view, far from any of the map's.
    const fresh = []
    while (fresh.length < 3) {
      const c = [r() * 120 - 60, r() * 90 - 45, 280 + r() * 20]
      const w = apply(f.truth, c)
      if (DOTS.every((d) => Math.hypot(d[0] - w[0], d[1] - w[1], d[2] - w[2]) > 10)) fresh.push({ position: c, quality: 1 })
    }
    const known = f.markers.slice(0, 3).map((m, k) => (spoilKnown && k === 0 ? { ...m, position: apply(back, apply(f.truth, m.position).map((x, j) => x + (j === 0 ? 0.4 : 0))) } : m))
    return { s: t.step([...known, ...fresh], f.time), f, known }
  }
  const good = run(false)
  assert.equal(good.s.state, 'held')
  assert.ok(placeGap(good.s.pose, good.f.truth, good.known.map((m) => m.position)) < 0.1)
  // One of the three 0.4 mm off: within the usual 0.6, but not tight enough for three alone.
  assert.equal(run(true).s.pose, null)
  // Not asked: four are needed.
  assert.equal(run(false, false).s.pose, null)
})

test('a few dots, one out of line within the usual 0.6 mm: the place is fitted to the others', () => {
  // As on real scans (2e8df7b4: seven dots, one 0.46 off, the place 1.8 mm from where the other six put it).
  const t = createTracker({ start: SCAN[0].truth })
  for (const f of SCAN.slice(0, 100)) t.step(f.markers, f.time)
  const f = SCAN[100]
  const six = f.markers.slice(0, 6)
  const spoilt = six.map((m, k) => (k === 0 ? { ...m, position: apply(invert(f.truth), apply(f.truth, m.position).map((x, j) => x + (j === 0 ? 0.5 : 0))) } : m))
  const s = t.step(spoilt, f.time)
  assert.equal(s.state, 'held')
  assert.equal(s.agree, 5)
  // Fitted to all six, the place is pulled: further than the others alone leave it.
  const nearest = (m) => DOTS.reduce((b, d) => (Math.hypot(...apply(f.truth, m.position).map((x, j) => x - d[j])) < Math.hypot(...apply(f.truth, m.position).map((x, j) => x - b[j])) ? d : b))
  const all = fitPlace(spoilt.map((m) => m.position), six.map(nearest))
  const pts = six.map((m) => m.position)
  assert.ok(placeGap(s.pose, f.truth, pts) < 0.06, `held ${placeGap(s.pose, f.truth, pts).toFixed(3)} mm off`)
  assert.ok(placeGap(all, f.truth, pts) > 2 * placeGap(s.pose, f.truth, pts))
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

test('a sparse scan, four to eight dots in view: new dots steady in view help hold until they join, and it is never lost', () => {
  // As on a real scan (0dc4fe29): the first dots leave the view before new ones have waited long enough to join the
  // map; without their help, 39 of these 500 frames were lost.
  const r = seeded(33)
  const dots = []
  while (dots.length < 70) {
    const p = [r() * 1200 - 600, r() * 100 - 50, r() * 10]
    if (dots.every((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) > 27)) dots.push(p)
  }
  const strip = (t) => new Float64Array([1, 0, 0, -500 + 1000 * t, 0, -1, 0, 0, 0, 0, -1, 250, 0, 0, 0, 1])
  const scan = madeUpScan({ dots, frames: 500, noise: 0.03, path: strip, near: 150, far: 400 })
  assert.ok(scan.every((f) => f.markers.length >= 4) && scan.some((f) => f.markers.length === 4))
  const b = runBench(scan, 'clean')
  assert.equal(b.wrong, 0)
  assert.equal(b.placed, b.frames)
  assert.ok(b.error.p95 < 0.25, `95% ${b.error.p95}`)
})

test('the map solved: places and dots put back from sightings of a map and places spoiled on purpose', () => {
  const truth = SCAN.slice(0, 200).map((f) => f.truth)
  const r = seeded(4)
  const jiggle = (s) => (r() - 0.5) * s
  // A small turn about z by a, then about x by b, and a shift.
  const spoil = (a, b, t) => {
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b)
    return Float64Array.from([ca, -sa, 0, t[0], cb * sa, cb * ca, -sb, t[1], sb * sa, sb * ca, cb, t[2], 0, 0, 0, 1])
  }
  const frames = SCAN.slice(0, 200).map((f, j) => ({
    // Each frame's sightings exact; its place off by up to 0.5 mm and a little turn, all but the first.
    pose: j ? compose(spoil(jiggle(0.004), jiggle(0.004), [jiggle(1), jiggle(1), jiggle(1)]), f.truth) : f.truth,
    obs: [],
    held: j === 0,
  }))
  // Each frame's sightings exact (the true dot, seen from the true place); the map's dots off by up to half a mm.
  const dots = DOTS.map((p) => [p[0] + jiggle(1), p[1] + jiggle(1), p[2] + jiggle(1)])
  SCAN.slice(0, 200).forEach((f, j) => {
    for (const m of f.markers) {
      const w = apply(f.truth, m.position)
      let d = 0
      for (let k = 1; k < DOTS.length; k++) if (Math.hypot(DOTS[k][0] - w[0], DOTS[k][1] - w[1]) < Math.hypot(DOTS[d][0] - w[0], DOTS[d][1] - w[1])) d = k
      frames[j].obs.push([apply(invert(f.truth), DOTS[d]), d])
    }
  })
  const s = solveMap(frames, dots)
  assert.ok(s.rms.before > 0.2 && s.rms.after < 1e-6, `rms ${s.rms.before} → ${s.rms.after}`)
  let worst = 0
  s.poses.forEach((p, j) => (worst = Math.max(worst, placeGap(p, truth[j], SCAN[j].markers.map((m) => m.position)))))
  assert.ok(worst < 1e-6, `worst place ${worst}`)
  // A dot of a map given at the start does not move.
  const held = solveMap(frames.map((f) => ({ ...f, held: false })), dots, { heldDots: dots.map((_, k) => k) })
  assert.deepEqual(held.dots, dots)
})

test('the map solved: a frame placed on part of its dots while the map was off is paired again on the solved map', () => {
  // As on a real scan (28772269 frame 5: four of seven dots on a map five frames old, 1.4 mm off; on the solved map
  // six fit). Three of the frame's dots 1 mm off in the map when it is placed, put right afterwards.
  const run = (again) => {
    const t = createTracker({ start: SCAN[0].truth })
    for (const f of SCAN.slice(0, 100)) t.step(f.markers, f.time, f.time)
    const f = SCAN[100]
    const seven = f.markers.slice(0, 7)
    const theirs = seven.slice(0, 3).map((m) => t.map.nearest(apply(f.truth, m.position), 0.6))
    const was = theirs.map((d) => d.p.slice())
    theirs.forEach((d) => t.map.place(d, d.p.map((x, j) => x + (j === 1 ? 1 : 0))))
    const s = t.step(seven, f.time, f.time)
    theirs.forEach((d, k) => t.map.place(d, was[k]))
    const solved = t.solve({ again })
    return { s, solved, pose: solved.frames.find((x) => x.extra === 100).pose, pts: seven.map((m) => m.position), f }
  }
  const once = run(false), twice = run(true)
  assert.equal(twice.s.agree, 4)
  assert.ok(twice.solved.paired >= 1)
  const gap = (x) => placeGap(x.pose, x.f.truth, x.pts)
  assert.ok(gap(twice) < 0.1, `paired again: ${gap(twice).toFixed(3)} mm off`)
  assert.ok(gap(once) > 2 * gap(twice), `solved once: ${gap(once).toFixed(3)} mm off`)
})

test('a long strip scanned out and back: the map solved at the end drifts less from the first frame', () => {
  // A strip seen 120 mm at a time drifts as it goes (Y64). Held against the truth from the first frame, with no rigid
  // move taken out: a strip this narrow cannot pin its own bend (solved from the true places it still sits a mm off),
  // so a move fitted afterwards takes out part of each bend and leaves the rest to chance.
  const r = seeded(21)
  const dots = []
  while (dots.length < 320) {
    const p = [r() * 1600 - 800, r() * 140 - 70, r() * 10]
    if (dots.every((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) > 9)) dots.push(p)
  }
  const strip = (t) => new Float64Array([1, 0, 0, t < 0.5 ? -700 + 2800 * t : 2100 - 2800 * t, 0, -1, 0, 0, 0, 0, -1, 250, 0, 0, 0, 1])
  const scan = madeUpScan({ dots, frames: 300, noise: 0.05, path: strip, near: 150, far: 400 })
  const t = createTracker({ start: scan[0].truth })
  const tracked = scan.map((f, i) => t.step(f.markers, f.time, i).pose)
  assert.ok(tracked.every(Boolean))
  const solved = t.solve()
  const median = (poses) => {
    const off = poses.map((p, j) => placeGap(p, scan[j].truth, scan[j].markers.map((m) => m.position))).sort((x, y) => x - y)
    return off[off.length >> 1]
  }
  assert.ok(solved.rms.after < solved.rms.before)
  assert.ok(median(solved.frames.map((f) => f.pose)) < 0.7 * median(tracked), `median ${median(tracked)} → ${median(solved.frames.map((f) => f.pose))}`)
  // With a global map given, the solve leaves its dots where they are.
  const g = createTracker({ map: DOTS })
  for (const f of SCAN.slice(0, 50)) g.step(f.markers, f.time)
  const was = g.map.dots.slice(0, DOTS.length).map((d) => d.p.slice())
  assert.ok(g.solve().frames.length === 50)
  assert.ok(g.map.dots.slice(0, DOTS.length).every((d, k) => d.p.every((x, i) => x === was[k][i])))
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

test('found from nothing on a dot left out: refused when another dot falls just beside a map dot', () => {
  // 12a751e2 frame 1650 (a hand over the cameras just before): the true place took all six dots but fitted 0.304 mm,
  // over the limit, two map dots there loose; found from nothing, five dots were fitted, one left out of line, and the
  // four left put the sixth, the nearest the camera, 1.3 mm from its map dot: a place 1.2 mm off.
  const pose = orbit(0.2)
  const seen = [[0, 0, 400], [-60, 40, 300], [40, 10, 350], [10, -45, 330], [-30, -20, 360], [55, -40, 380]].map((p) => ({ p }))
  const on = (k, dx = 0) => apply(pose, seen[k].p).map((x, j) => x + (j === 0 ? dx : 0))
  const dots = [on(0), on(1, 1.3), on(2), on(3, 0.5), on(4), on(5)]
  const pts = seen.map((s) => s.p)
  // Without the sixth, the four fit and the dot out of line is all that is left: found, as before (0d749793).
  const five = findAnywhere(createMarkerMap(dots), seen.filter((_, k) => k !== 1), { agree: 4 })
  assert.ok(five.pose && placeGap(five.pose, pose, pts) < 1e-6, five.why)
  assert.equal(five.agree, 4)
  // With it, the dot left out and the one beside a map dot are two near misses for four dots: no place.
  const six = findAnywhere(createMarkerMap(dots), seen, { agree: 4 })
  assert.equal(six.pose, null)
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
  // A layout that repeats under a quarter turn: refused while the turned place fits as well, taken when the true place
  // fits much better (adf9b15e: six frames refused, the turned place's dots 0.24 to 0.36 mm off, the true one's 0.01
  // to 0.15).
  const square = (spoil) => [[20 + spoil, 20, 0], [-20, 20, 0], [-20, -20, 0], [20, -20, 0], [0, 0, 0]]
  const view = Float64Array.from([1, 0, 0, 3, 0, -1, 0, 2, 0, 0, -1, 300, 0, 0, 0, 1])
  for (const [spoil, taken] of [[0, false], [0.35, true]]) {
    const dots = square(spoil)
    const seenSq = dots.map((p) => ({ p: apply(invert(view), p) }))
    const f = findAnywhere(createMarkerMap(dots), seenSq)
    assert.equal(!!f.pose, taken, `${spoil} mm out of square: ${f.why ?? 'found'}`)
    if (taken) assert.ok(placeGap(f.pose, view, seenSq.map((s) => s.p)) < 1e-6)
  }
  // Four dots laid out as four others 300 mm away: refused with nothing known, told apart by where the scanner just was
  // (f5b05836: 351 mm apart, a scan moving too fast between frames to be held, 24 frames refused).
  const four = [[0, 0, 0], [30, 5, 0], [10, 40, 0], [-25, 20, 0]]
  const twinMap = [...four, ...four.map((p) => [p[0] + 300, p[1], p[2]]), [50, -30, 0], [-40, -35, 0], [60, 45, 0]]
  const at = (x) => Float64Array.from([1, 0, 0, x, 0, -1, 0, 0, 0, 0, -1, 300, 0, 0, 0, 1])
  const sees = (pose, dots) => dots.map((p) => apply(invert(pose), p))
  const onTwins = createTracker({ map: twinMap })
  assert.equal(onTwins.step(sees(at(0), [...four, [50, -30, 0], [-40, -35, 0], [60, 45, 0]]), 0).state, 'found')
  const next = onTwins.step(sees(at(20), four), 1)
  assert.equal(next.state, 'found')
  assert.ok(placeGap(next.pose, at(20), sees(at(20), four)) < 1e-6)
  assert.equal(createTracker({ map: twinMap }).step(sees(at(20), four), 1).state, 'look-alike')
  // A tracker held on the grid stays on the true place frame to frame; found anywhere it would refuse.
  const t = createTracker({ map: grid, start: null })
  assert.equal(t.step(seen.map((s) => s.p), 0).state, 'look-alike')
})
