// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tracking bench (CAPTURE.md Y59): a scan whose every frame's true place is
// known (made up, or a good scan's own stored poses), spoiled on purpose in the
// ways scanning goes wrong, then tracked, and every frame's place held against
// the truth. Its figures are the bar every tracking item is accepted on.
//
// A scan here: [{ time, markers: [{ position, normal?, quality? }] (in the
// camera), truth: pose }], in order. Nothing is read or written: the caller
// brings the frames.

import { apply, createTracker, invert, compose, fitPlace, placeGap } from './track.js'

/** Repeatable random numbers in [0, 1). */
export function seeded(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

const BLOCK_REACH = 30

/** The median, 95% and worst of some numbers (NaN for none). */
export function quantiles(xs) {
  const s = Float64Array.from(xs).sort()
  const q = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN)
  return { median: q(0.5), p95: q(0.95), worst: s.length ? s[s.length - 1] : NaN }
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/**
 * The ways a scan is spoiled, each (scan, random) → { scan, notes }. notes say what the tracker should do with it:
 * from (frame index the dots are back from), moved (a dot's world place that moved), and so on.
 */
export const SPOILS = {
  clean: (scan) => ({ scan }),
  // Frames lost at random, as on poor Wi-Fi: half of them.
  'half-dropped': (scan, rnd) => ({ scan: scan.filter((f, i) => i === 0 || rnd() >= 0.5) }),
  // A hand over the cameras: every 400 frames, 40 in which at most two dots are seen.
  hand: (scan, rnd) => {
    const back = []
    const out = scan.map((f, i) => {
      if (i < 100 || i % 400 >= 40) return f
      if (i % 400 === 39) back.push(i + 1)
      const keep = f.markers.filter(() => rnd() < 0.15).slice(0, 2)
      return { ...f, markers: keep }
    })
    return { scan: out, notes: { back } }
  },
  // A fast sweep: from a third of the way, 300 frames of which only every eighth arrives.
  'fast-sweep': (scan) => {
    const a = Math.floor(scan.length / 3)
    return { scan: scan.filter((f, i) => i < a || i >= a + 300 || (i - a) % 8 === 0) }
  },
  // A pause: a fifth of the scan gone in the middle, the scanner picked up again somewhere else.
  pause: (scan) => {
    const a = Math.floor(scan.length * 0.4), b = Math.floor(scan.length * 0.6)
    return { scan: scan.filter((f, i) => i < a || i >= b), notes: { back: [a] } }
  },
  // A dot knocked 5 mm from halfway on: it must be named, and no place may follow it.
  'moved-dot': (scan) => {
    const half = Math.floor(scan.length / 2)
    // The dot seen most often in both halves, by its true world place (one first seen after the move has not moved).
    const counts = new Map()
    const key = (w) => w.map((x) => Math.round(x / 2)).join(',')
    for (let i = 0; i < scan.length; i++) for (const m of scan[i].markers) {
      const w = apply(scan[i].truth, m.position)
      const k = key(w)
      const c = counts.get(k) ?? { w, before: 0, after: 0 }
      if (i < half) c.before++
      else c.after++
      counts.set(k, c)
    }
    const top = [...counts.values()].sort((x, y) => Math.min(y.before, y.after) - Math.min(x.before, x.after))[0]
    if (!top) return { scan }
    const shift = [5, 0, 0]
    const out = scan.map((f, i) => {
      if (i < half) return f
      const back = invert(f.truth)
      return {
        ...f,
        markers: f.markers.map((m) => {
          const w = apply(f.truth, m.position)
          if (dist(w, top.w) > 3) return m
          return { ...m, position: apply(back, [w[0] + shift[0], w[1] + shift[1], w[2] + shift[2]]) }
        }),
      }
    })
    return { scan: out, notes: { moved: top.w } }
  },
  // Picked up from the middle with nothing known but the map: found anywhere from the first frame.
  resume: (scan) => ({ scan: scan.slice(Math.floor(scan.length / 2)), notes: { fromMap: true } }),
}

/**
 * Track one spoiled scan and hold every place against the truth. map: known dots in the truth's frame (a global
 * marker map), used when given, and always for 'resume' (built from the scan's first half when not given).
 * Returns the figures: frames, placed, wrong (placed more than `wrongAt` mm off, at any of the frame's dots, once the
 * one rigid move between the scan's world and the truth's is taken out: worldShift, mm, says how large it was), lost,
 * lookAlike, error (median, p95, worst of placed frames, mm), backAfter (frames from the dots' return to a place,
 * per return), moved (events), retried (waiting frames placed afterwards, and how many of those wrong), wrongFrames
 * ({ frame, pose, off, truthJumps, inBlock, state, agree, around: the frames before and after it off by } for each wrong one, so a caller with the frames' points can ask which
 * place they bear out), spoiled and poses (the spoiled scan as tracked: its frames and each one's place, world move
 * taken out, or null), back (the frame indices where the dots came back, as the spoil says), and with solve, solved
 * (the map solved at the end, Y64: error, wrong, rms, ms, poses by frame).
 */
export function runBench(scan, spoil, { seed = 7, map = null, wrongAt = 1, options = {}, solve = false } = {}) {
  const rnd = seeded(seed)
  const { scan: frames, notes = {} } = SPOILS[spoil](scan, rnd)
  let known = map
  if (notes.fromMap && !known) {
    // The first half's dots, by the truth: the map a finished first pass would leave.
    known = []
    for (const f of scan.slice(0, Math.floor(scan.length / 2))) for (const m of f.markers) {
      const w = apply(f.truth, m.position)
      if (!known.some((k) => dist(k, w) < 1)) known.push(w)
    }
  }
  const tracker = createTracker({ ...options, map: known?.length ? known : null, start: known?.length ? null : frames[0].truth })
  let placed = 0, lost = 0, lookAlike = 0
  const firstPlacedAfter = new Map()
  const results = []
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    const r = tracker.step(f.markers, f.time, i)
    results.push(r)
    if (r.pose) {
      placed++
      for (const b of notes.back ?? []) if (i >= b && !firstPlacedAfter.has(b)) firstPlacedAfter.set(b, i - b)
    } else if (r.state === 'look-alike') lookAlike++
    else lost++
  }
  // A scan's world is its own: started on the first frame's true place, it can sit a rigid move off the truth's
  // (the first frame's own small error, carried by every place after). That one move is fitted over the placed
  // frames and taken out before any place is held against the truth. Frames far off are left out of each fit (the
  // truth's own jumps, 438 mm on a real scan, would pull it millimetres away): those more than three times the
  // median off, or wrongAt if larger, by the move fitted before.
  const offBy = (g, pose, f) => {
    let e = 0
    for (const m of f.markers) e = Math.max(e, dist(apply(g, apply(pose, m.position)), apply(f.truth, m.position)))
    return e
  }
  const fitWorld = (poses) => {
    let world = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    for (let pass = 0; pass < 3; pass++) {
      const was = poses.map((p, i) => (p ? offBy(world, p, frames[i]) : null))
      const sorted = was.filter((e) => e !== null).sort((x, y) => x - y)
      const keep = Math.max(wrongAt, 3 * (sorted[Math.floor(sorted.length / 2)] ?? 0))
      const a = [], b = []
      poses.forEach((p, i) => {
        if (!p || was[i] > keep) return
        for (const m of frames[i].markers) {
          a.push(apply(p, m.position))
          b.push(apply(frames[i].truth, m.position))
        }
      })
      if (a.length >= 3) world = fitPlace(a, b) ?? world
    }
    return world
  }
  const world = fitWorld(results.map((r) => r.pose))
  const errors = []
  const off = results.map((r, i) => (r.pose ? offBy(world, r.pose, frames[i]) : null))
  for (const e of off) if (e !== null) errors.push(e)
  // The truth is a scanner's own stored places, and they jump too (Revo Scan's, seen on real scans: 44 mm away and
  // back between frames 0.5 mm apart). A wrong frame whose neighbours on both sides are right, where the truth steps
  // far to reach them and ours a fifth as far at most, is the truth's jump: truthJumps.
  const neighbour = (i, dir) => {
    for (let j = i + dir, k = 0; k < 3 && j >= 0 && j < frames.length; j += dir, k++) if (off[j] !== null && off[j] <= wrongAt) return j
    return -1
  }
  // A wrong frame among wrong neighbours (four in five of the placed frames within BLOCK_REACH either side): a block
  // apart, not a frame. Laser points judged against the surface Revo Scan's neighbouring places make cannot say whose
  // block is off (both blocks hold together inside), only where two blocks meet.
  const inBlock = (i) => {
    let n = 0, apart = 0
    for (let j = Math.max(0, i - BLOCK_REACH); j <= Math.min(frames.length - 1, i + BLOCK_REACH); j++) {
      if (j === i || off[j] === null) continue
      n++
      if (off[j] > wrongAt) apart++
    }
    return n > 0 && apart >= 0.8 * n
  }
  const wrongFrames = []
  results.forEach((r, i) => {
    if (off[i] === null || off[i] <= wrongAt) return
    const pts = frames[i].markers.map((m) => m.position)
    let truthJumps = true
    for (const j of [neighbour(i, -1), neighbour(i, 1)]) {
      if (j < 0) {
        truthJumps = false
        break
      }
      const theirs = placeGap(frames[j].truth, frames[i].truth, pts), ours = placeGap(results[j].pose, r.pose, pts)
      if (!(theirs > 10 && ours * 5 <= theirs)) truthJumps = false
    }
    wrongFrames.push({ frame: frames[i], pose: compose(world, r.pose), off: off[i], truthJumps, inBlock: inBlock(i), state: r.state, agree: r.agree, around: [off[i - 1] ?? null, off[i + 1] ?? null] })
  })
  const wrong = wrongFrames.length
  // The map solved at the end (Y64): every placed frame's solved place held against the truth the same way.
  let solved = null
  if (solve) {
    const r = tracker.solve(solve === true ? {} : solve)
    const poses = results.map(() => null)
    for (const f of r.frames) poses[f.extra] = f.pose
    const w = fitWorld(poses)
    const offAll = poses.map((p, i) => (p ? offBy(w, p, frames[i]) : null))
    const offs = offAll.filter((e) => e !== null)
    // Each solved place in the truth's world, and the frames still apart, as wrongFrames above (judged the same way).
    const world = poses.map((p) => (p ? compose(w, p) : null))
    const wrongFrames = offAll.flatMap((e, i) => (e !== null && e > wrongAt ? [{ frame: frames[i], pose: world[i], off: e, truthJumps: false, inBlock: inBlock(i) }] : []))
    solved = { error: quantiles(offs), wrong: offs.filter((e) => e > wrongAt).length, rms: r.rms, ms: r.ms, paired: r.paired ?? 0, poses, world, off: offAll, wrongFrames }
  }
  const retried = tracker.retry()
  let retriedPlaced = 0, retriedWrong = 0
  for (const r of retried) {
    if (!r.pose) continue
    retriedPlaced++
    if (offBy(world, r.pose, frames[r.extra]) > wrongAt) retriedWrong++
  }
  const worldShift = placeGap(world, Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), frames.flatMap((f) => f.markers.map((m) => apply(f.truth, m.position))).slice(0, 200))
  let movedRight = null
  if (notes.moved) movedRight = tracker.events.some((e) => e.kind === 'moved' && dist(e.at, notes.moved) < 2)
  return {
    spoil,
    frames: frames.length,
    placed,
    wrong,
    lost,
    lookAlike,
    error: quantiles(errors),
    backAfter: [...firstPlacedAfter.values()],
    moved: tracker.events.filter((e) => e.kind === 'moved').length,
    movedRight,
    retried: { placed: retriedPlaced, wrong: retriedWrong, of: retried.length },
    mapDots: tracker.map.confirmedCount,
    worldShift,
    wrongFrames,
    spoiled: frames,
    poses: results.map((r) => (r.pose ? compose(world, r.pose) : null)),
    back: notes.back ?? [],
    solved,
  }
}

/** A made-up scan: dots on a part, a camera sweeping over it, every frame's truth known. For the tests. */
export function madeUpScan({ dots, frames = 600, seed = 3, noise = 0.03, view = 90, near = 180, far = 420, path = null } = {}) {
  const rnd = seeded(seed)
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd())
  const out = []
  for (let i = 0; i < frames; i++) {
    const truth = path ? path(i / frames) : orbit(i / frames)
    const back = invert(truth)
    const markers = []
    for (const d of dots) {
      const c = apply(back, d)
      if (c[2] < near || c[2] > far || Math.abs(c[0]) > (c[2] * view) / 360 || Math.abs(c[1]) > (c[2] * view) / 480) continue
      markers.push({ position: [c[0] + noise * gauss(), c[1] + noise * gauss(), c[2] + noise * gauss()], quality: 1 })
    }
    out.push({ time: i, markers, truth })
  }
  return out
}

/** A camera 300 mm above the origin looking down, circling once and turning as it goes. */
export function orbit(t) {
  const a = 2 * Math.PI * t
  const look = [[Math.cos(a), -Math.sin(a), 0], [-Math.sin(a), -Math.cos(a), 0], [0, 0, -1]] // camera x, y, z in world
  const pos = [60 * Math.cos(a), 60 * Math.sin(a), 300]
  const m = new Float64Array(16)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) m[4 * i + j] = look[j][i]
    m[4 * i + 3] = pos[i]
  }
  m[15] = 1
  return m
}

export { compose }
