// SPDX-License-Identifier: AGPL-3.0-only
// A scan's frames mended before it is fused again (CAPTURE.md Y71, the first
// use of the mending pass Y63 plans): every frame the scanner's program saved
// checked against what the other frames saw, and those that do not belong
// found. Shared by every scanner add-on whose brand reads its program's frames
// (addons.js Brand openFrames).
//
//  1. All frames fused coarsely (CHECK_SPACING, 1 mm): each cell knows how
//     many frames put a point in it, its surface and its normal.
//  2. Each frame's points, a sample of them, looked up there: the share that
//     lands where two other frames or more saw the surface, and how far off
//     that surface they lie along its normal.
//  3. A frame that lands on nothing the others saw is proposed to be left out;
//     one that lies off them by more than the scan's own spread (a shifted
//     copy, a doubled layer: a frame placed wrongly) is placed again on them,
//     point to plane, and left out where it cannot be. Frames of one kind
//     within GAP of each other are one step: the moment the part was knocked
//     is one change, said in words (stepSay) the window translates.
//  4. Where the frames kept their markers, every frame is also placed by them
//     alone (markerPlaces: the tracker of Y59 to Y64, the map solved and each
//     frame's dots paired again, brought into the program's world). A frame
//     the surface cannot take, or one whose points lie clearly closer to the
//     others' surface by its markers' place than by the program's, is placed
//     again there: a step of its own kind of words.
//  5. A depth frame (full field) sees a whole patch, much of it flat, and
//     flat faces hide a frame moved along them: the median says nothing. So a
//     depth frame is also read by the root mean square of its distances, in
//     which the edges count. Apart from its markers' place by more than the
//     scan's frames are (DEPTH_APART), it is placed by them where that brings
//     its points nearer; with no marker place, it is placed on the surface
//     again to see, and is wrong where that moves it (DEPTH_MOVED) and takes
//     a clear part of the distance away (DEPTH_BETTER). Its markers' place is
//     taken before the surface's: they hold it every way, a flat patch does
//     not.
//
// Nothing is changed by the check: it proposes steps, each of which can be
// switched off, and fusion (fuse.js) takes the ones switched on (skip, poses).
// The program's project is only read, through the brand's copy.

import { mark } from '../../public/i18n.js'
import { Cells, YIELD_EVERY, breathe, cellsToCloud } from './fuse.js'
import { apply, compose, createTracker, fitPlace, placeGap } from './track.js'

/** The check's cell size, mm: coarse, so that every frame of a surface shares cells with its neighbours. */
export const CHECK_SPACING = 1
/** The points of a frame looked at, at most: an even sample. */
export const SAMPLE = 1500
/** Below this share of its points on what the others saw, a frame lands on nothing. */
export const LANDS = 0.2
/** A frame lying off the others by more than this many times the scan's own spread (and 0.1 mm) is placed wrongly. */
export const OFF_TIMES = 4
/** Frames of one kind no further apart than this, in the scan's order, are one step. */
export const GAP = 3
/** Frames with four markers or more needed before the frames are placed by their markers. */
export const MARKER_FRAMES = 10
/** A frame's markers' place this far from the program's (mm, over its markers) is looked at; nearer, nothing to say. */
export const MARKER_APART = 0.5
/** Placed by its markers, a frame's points must lie this many times nearer the surface than by the program's place. */
export const MARKER_NEARER = 1.5

/** A depth frame this far from its markers' place (mm, over its markers), and six times the scan's median, is looked at. */
export const DEPTH_APART = 0.12
/** Without a marker place: a depth frame the surface moves this far (mm, over its points), leaving no more than DEPTH_BETTER of its distances' root mean square and taking DEPTH_TAKEN mm out of it (the difference of the squares), is placed wrongly. */
export const DEPTH_MOVED = 0.2
export const DEPTH_BETTER = 0.85
export const DEPTH_TAKEN = 0.015

const fail = (message, code = 'mend-refused') => Object.assign(new Error(message), { code })
const median = (a) => {
  if (!a.length) return null
  const s = Float64Array.from(a).sort()
  return s[Math.floor((s.length - 1) / 2)]
}
const round = (v, d = 4) => Number(v.toFixed(d))

/** p placed by a pose (4 × 4 row-major), into out at o. */
function place(m, x, y, z, out, o) {
  out[o] = m[0] * x + m[1] * y + m[2] * z + m[3]
  out[o + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]
  out[o + 2] = m[8] * x + m[9] * y + m[10] * z + m[11]
}

/** The middle of a frame's sample, placed by its pose: [x, y, z]. */
function lookedAt(sample, pose) {
  const w = new Float64Array(3)
  const sum = [0, 0, 0]
  const n = sample.length / 3
  for (let i = 0; i < n; i++) {
    place(pose, sample[3 * i], sample[3 * i + 1], sample[3 * i + 2], w, 0)
    sum[0] += w[0]
    sum[1] += w[1]
    sum[2] += w[2]
  }
  return n ? sum.map((v) => v / n) : [pose[3], pose[7], pose[11]]
}

/** A hundred of a sample's points as [x, y, z], to say how far apart two places of a frame are. */
function pointsOf(sample) {
  const n = sample.length / 3
  const step = Math.max(1, Math.floor(n / 100))
  const out = []
  for (let i = 0; i < n; i += step) out.push([sample[3 * i], sample[3 * i + 1], sample[3 * i + 2]])
  return out
}

/** An even sample of a frame's points, at most `most`, in its camera: Float32Array. */
export function sampleOf(points, most) {
  const n = points.length / 3
  if (n <= most) return Float32Array.from(points)
  const out = new Float32Array(3 * most)
  for (let j = 0; j < most; j++) {
    const i = Math.floor(((j + 0.5) * n) / most)
    out[3 * j] = points[3 * i]
    out[3 * j + 1] = points[3 * i + 1]
    out[3 * j + 2] = points[3 * i + 2]
  }
  return out
}

/**
 * The coarse surface all frames make: cells with how many frames saw each, its point and its normal. near(x, y, z)
 * gives the nearest cell's point within the 27 round (x, y, z) that two other frames or more saw, as
 * { q: [x, y, z], n: [nx, ny, nz], d } or null.
 */
export function surfaceOf(cells) {
  const sums = cells.sums()
  const cloud = cellsToCloud(sums)
  const s = cells.s
  const P = cloud.positions
  const N = cloud.normals
  const F = sums.frames
  // cellsToCloud keeps every cell with weight, in order: cell c is point c.
  const near = (x, y, z, { others = 2 } = {}) => {
    const ix = Math.floor(x / s)
    const iy = Math.floor(y / s)
    const iz = Math.floor(z / s)
    let best = -1
    let bd = Infinity
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const k = cells.at(ix + a, iy + b, iz + c)
          // A frame counts itself in the cells it filled: two others are three.
          if (k < 0 || F[k] < others + 1) continue
          const d = (P[3 * k] - x) ** 2 + (P[3 * k + 1] - y) ** 2 + (P[3 * k + 2] - z) ** 2
          if (d < bd) {
            bd = d
            best = k
          }
        }
    if (best < 0) return null
    return { q: [P[3 * best], P[3 * best + 1], P[3 * best + 2]], n: [N[3 * best], N[3 * best + 1], N[3 * best + 2]] }
  }
  return { near, cells: sums.count }
}

/** How a frame's sample sits on the surface, placed by pose: { lands (share on it), off and rms (the median |distance| along the normal and their root mean square, mm; null for none) }. */
export function reading(sample, pose, surface) {
  const w = new Float64Array(3)
  const d = []
  const n = sample.length / 3
  for (let i = 0; i < n; i++) {
    place(pose, sample[3 * i], sample[3 * i + 1], sample[3 * i + 2], w, 0)
    const hit = surface.near(w[0], w[1], w[2])
    if (!hit) continue
    d.push(Math.abs((w[0] - hit.q[0]) * hit.n[0] + (w[1] - hit.q[1]) * hit.n[1] + (w[2] - hit.q[2]) * hit.n[2]))
  }
  return { lands: n ? d.length / n : 0, off: median(d), rms: d.length ? Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length) : null }
}

/** The solution of the 6 × 6 system A x = b (A symmetric, damped), by elimination; null where it is singular. */
function solve6(A, b) {
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < 6; c++) {
    let p = c
    for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < 6; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[6] / row[i])
}

/** A small turn (rx, ry, rz, radians) and shift as a pose, composed before m: the new pose. */
function nudge(m, x) {
  const [rx, ry, rz, tx, ty, tz] = x
  const a = Math.hypot(rx, ry, rz)
  const [kx, ky, kz] = a > 0 ? [rx / a, ry / a, rz / a] : [1, 0, 0]
  const c = Math.cos(a)
  const s = Math.sin(a)
  const v = 1 - c
  const R = [kx * kx * v + c, kx * ky * v - kz * s, kx * kz * v + ky * s, ky * kx * v + kz * s, ky * ky * v + c, ky * kz * v - kx * s, kz * kx * v - ky * s, kz * ky * v + kx * s, kz * kz * v + c]
  const out = new Array(16).fill(0)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) out[4 * i + j] = R[3 * i] * m[j] + R[3 * i + 1] * m[4 + j] + R[3 * i + 2] * m[8 + j]
    out[4 * i + 3] += [tx, ty, tz][i]
  }
  out[15] = 1
  return out
}

/**
 * A frame placed again on the surface the others make, from its pose: point to plane, a few rounds, damped so that a
 * shape that does not hold a direction (a flat face) leaves it as it was. { pose, rounds } or null where too few of its
 * points have the surface near. soft (mm): a point this far off counts half, one further off less still; by default all
 * within reach count alike.
 */
export function placeAgain(sample, pose, surface, { rounds = 20, reach = 3 * CHECK_SPACING, soft = Infinity } = {}) {
  let m = Array.from(pose)
  const w = new Float64Array(3)
  const n = sample.length / 3
  let r = 0
  for (; r < rounds; r++) {
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0))
    const b = new Array(6).fill(0)
    let used = 0
    let lever = 0
    for (let i = 0; i < n; i++) {
      place(m, sample[3 * i], sample[3 * i + 1], sample[3 * i + 2], w, 0)
      const hit = surface.near(w[0], w[1], w[2])
      if (!hit) continue
      const [nx, ny, nz] = hit.n
      const e = (w[0] - hit.q[0]) * nx + (w[1] - hit.q[1]) * ny + (w[2] - hit.q[2]) * nz
      if (Math.abs(e) > reach) continue
      // d e / d (turn, shift): (w × n, n).
      const J = [w[1] * nz - w[2] * ny, w[2] * nx - w[0] * nz, w[0] * ny - w[1] * nx, nx, ny, nz]
      const h = 1 / (1 + (e / soft) ** 2)
      for (let a = 0; a < 6; a++) {
        b[a] -= h * J[a] * e
        for (let c = 0; c < 6; c++) A[a][c] += h * J[a] * J[c]
      }
      used++
      lever += w[0] * w[0] + w[1] * w[1] + w[2] * w[2]
    }
    if (used < 30) return null
    // Damped, so that a direction the shape does not hold (along a flat face, about its normal) stays as it was: the
    // turn's terms by the square of the points' distance from the origin, which their lever is.
    for (let a = 0; a < 6; a++) A[a][a] = A[a][a] * (1 + 1e-3) + 1e-3 * used * (a < 3 ? lever / used : 1)
    const x = solve6(A, b)
    if (!x) return null
    m = nudge(m, x)
    if (Math.hypot(x[3], x[4], x[5]) < 1e-4 && Math.hypot(x[0], x[1], x[2]) < 1e-7) break
  }
  return { pose: m, rounds: r + 1 }
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/**
 * Every frame placed by its markers alone (CAPTURE.md Y59 to Y64): tracked in order, the map solved at the end with each
 * frame's dots paired again, and the places brought into the program's world by one rigid move (fitted to the frames'
 * markers as both place them, frames over 1 mm apart, or three times the median, left out of the fit after the first round). frames: [{ pose (the
 * program's), markers: [{ position, normal?, quality? }] }] in the scan's order; globalMarkers: the scan's global
 * markers, [[x, y, z]], when it was scanned on them (the frames are then placed on those from the first). Returns
 * { poses: Map index → pose, placed, of (frames with markers), apartMm (median of every placed frame's distance
 * from the program's place over its markers) }, or null with fewer than MARKER_FRAMES frames of four markers.
 */
export function markerPlaces(frames, globalMarkers = []) {
  if (frames.filter((f) => f.markers?.length >= 4).length < MARKER_FRAMES) return null
  const first = frames.find((f) => f.markers?.length)
  const tracker = createTracker(globalMarkers.length >= 4 ? { map: globalMarkers } : { start: Float64Array.from(first.pose) })
  let of = 0
  frames.forEach((f, k) => {
    if (!f.markers?.length) return
    of++
    tracker.step(f.markers, k, k)
  })
  const solved = tracker.solve()
  const ours = new Map(solved.frames.map((f) => [f.extra, f.pose]))
  if (!ours.size) return null
  let world = IDENTITY
  for (let round = 0; round < 3; round++) {
    const a = []
    const b = []
    const gaps = round ? new Map([...ours].map(([k, pose]) => [k, placeGap(compose(world, pose), frames[k].pose, frames[k].markers.map((m) => m.position))])) : null
    const most = round ? Math.min(1, Math.max(0.05, 3 * median([...gaps.values()]))) : Infinity
    for (const [k, pose] of ours) {
      const ms = frames[k].markers.map((m) => m.position)
      if (round && gaps.get(k) > most) continue
      for (const m of ms) {
        a.push(apply(pose, m))
        b.push(apply(frames[k].pose, m))
      }
    }
    if (a.length < 3) break
    world = fitPlace(a, b) ?? world
  }
  const poses = new Map()
  const apart = []
  for (const [k, pose] of ours) {
    const p = Array.from(compose(world, pose))
    poses.set(k, p)
    apart.push(placeGap(p, frames[k].pose, frames[k].markers.map((m) => m.position)))
  }
  return { poses, placed: poses.size, of, apartMm: round(median(apart), 3) }
}

/**
 * A project's frames checked (the brand's reader, open, read through a copy in workDir): { frames (how many have
 * points), spacing, spreadMm (the scan's own: the median of the frames' median distance off the surface), steps:
 * [{ id, kind: 'leave-out' | 'place-again', frames: [ids], why, poses? }], readings: [{ id, lands, off }], path: [[id,
 * camera x, y, z, looked-at x, y, z]] (Y119: the scanner's path, every frame with points, in order) }. A step's
 * id names its kind and frames, the same on each check of the same frames. Options: spacing, sample, onProgress({
 * done, total, stage }), signal.
 */
export async function checkFrames(projectDir, { open, workDir, spacing = CHECK_SPACING, sample = SAMPLE, onProgress, signal, checkDisk } = {}) {
  if (typeof open !== 'function') throw new Error("checkFrames needs the brand's frame reader (open).")
  const r = await open(projectDir, checkDisk ? { workDir, checkDisk } : { workDir })
  try {
    const { kind, ids } = r.info
    if (!kind) throw fail('These saved frames hold neither laser points nor depth: there is nothing to check.')
    // 1. Every frame fused coarsely, a sample of each kept with its pose.
    const cells = new Cells(spacing)
    const kept = []
    let done = 0
    for (const f of r.frames()) {
      if (signal?.aborted) throw fail('Cancelled', 'cancelled')
      done++
      if (!f.points.length) continue
      cells.add(f.points, f.weights ?? null, f.pose, kept.length)
      kept.push({ id: f.id, pose: Array.from(f.pose), sample: sampleOf(f.points, sample), markers: typeof r.markers === 'function' ? r.markers(f.id) : null })
      if (done % 50 === 0) onProgress?.({ done, total: ids.length, stage: 'reading' })
      if (done % YIELD_EVERY === 0) await breathe()
    }
    if (kept.length < 3) throw fail('Fewer than three frames have points: there are not enough to check one against the others.')
    const surface = surfaceOf(cells)
    // 2. Each frame against the others.
    const readings = []
    for (const [i, k] of kept.entries()) {
      if (signal?.aborted) throw fail('Cancelled', 'cancelled')
      if (i % 100 === 0) onProgress?.({ done: i, total: kept.length, stage: 'checking' })
      if (i % (4 * YIELD_EVERY) === 0) await breathe()
      readings.push({ id: k.id, ...reading(k.sample, k.pose, surface) })
    }
    const spread = median(readings.filter((x) => x.lands >= 0.5 && x.off !== null).map((x) => x.off)) ?? 0
    const offLimit = Math.max(0.1, OFF_TIMES * spread)
    // 4 (before 3, which uses it). Every frame placed by its markers, where they were kept.
    onProgress?.({ done: 0, total: kept.length, stage: 'markers' })
    await breathe()
    const byMarkers = markerPlaces(kept, typeof r.globalMarkers === 'function' ? r.globalMarkers() : [])
    const depth = kind === 'depth'
    // A place a frame may be put in: most of its points on the others' surface, as near as the scan's own spread. A
    // depth frame moved along a face can land a few more points than in its right place: a tenth fewer will do there.
    const takes = (after, x) => after && after.lands >= Math.max(0.5, (depth ? 0.9 : 1) * x.lands) && after.off !== null && after.off <= Math.max(2 * spread, 0.05)
    // 5. A depth frame's own test, where the median finds it well: the place it should have, or null.
    const gapOf = (i) => placeGap(byMarkers.poses.get(i), kept[i].pose, kept[i].markers.map((m) => m.position))
    const apartLimit = byMarkers ? Math.max(DEPTH_APART, 6 * byMarkers.apartMm) : 0
    const depthPlace = (i, x, ours, mine) => {
      if (ours) return takes(mine, x) && gapOf(i) > apartLimit && mine.rms < x.rms ? { by: 'markers', after: mine, pose: ours } : null
      const again = placeAgain(kept[i].sample, kept[i].pose, surface)
      const after = again && reading(kept[i].sample, again.pose, surface)
      if (!takes(after, x) || after.rms > DEPTH_BETTER * x.rms || x.rms ** 2 - after.rms ** 2 < DEPTH_TAKEN ** 2) return null
      return placeGap(again.pose, kept[i].pose, pointsOf(kept[i].sample)) > DEPTH_MOVED ? { after, pose: again.pose } : null
    }
    // 3. What does not belong: left out, or placed again where it can be (on the surface, or by its markers).
    const verdicts = []
    for (const [i, x] of readings.entries()) {
      if (signal?.aborted) throw fail('Cancelled', 'cancelled')
      const ours = byMarkers?.poses.get(i)
      const mine = ours && reading(kept[i].sample, ours, surface)
      if (x.lands < LANDS) {
        if (takes(mine, x)) verdicts.push({ i, kind: 'place-again', by: 'markers', why: 'nothing', off: x.off, after: mine.off, pose: ours })
        else verdicts.push({ i, kind: 'leave-out', why: 'nothing', lands: x.lands })
        continue
      }
      if (!(x.off > offLimit)) {
        // Lying on the others well enough, but by its markers clearly nearer them, from a place apart.
        if (takes(mine, x) && x.off > 0.06 && x.off >= MARKER_NEARER * mine.off && gapOf(i) > MARKER_APART) verdicts.push({ i, kind: 'place-again', by: 'markers', why: 'off', off: x.off, after: mine.off, pose: ours })
        else if (depth) {
          await breathe()
          const p = depthPlace(i, x, ours, mine)
          if (p) verdicts.push({ i, kind: 'place-again', by: p.by, why: 'off', off: x.rms, after: p.after.rms, pose: p.pose })
        }
        continue
      }
      await breathe()
      const again = placeAgain(kept[i].sample, kept[i].pose, surface)
      const after = again && reading(kept[i].sample, again.pose, surface)
      if (takes(after, x) && !(takes(mine, x) && (depth ? mine.rms < x.rms : mine.off < after.off))) verdicts.push({ i, kind: 'place-again', why: 'off', off: x.off, after: after.off, pose: again.pose })
      else if (takes(mine, x)) verdicts.push({ i, kind: 'place-again', by: 'markers', why: 'off', off: x.off, after: mine.off, pose: ours })
      else verdicts.push({ i, kind: 'leave-out', why: 'off', off: x.off })
    }
    // Frames of one kind close together (GAP) are one step: a knock spoils a stretch, with good frames among it.
    const steps = []
    for (const v of verdicts) {
      const last = steps.at(-1)
      if (last && last.kind === v.kind && last.by === v.by && v.i - last.at <= GAP) {
        last.list.push(v)
        last.at = v.i
      } else steps.push({ kind: v.kind, by: v.by, at: v.i, list: [v] })
    }
    return {
      frames: kept.length,
      spacing,
      spreadMm: round(spread),
      offLimitMm: round(offLimit),
      cells: surface.cells,
      // Placed by their markers (Y22's reading of the program's places): how many, and how far from the program's.
      markers: byMarkers ? { placed: byMarkers.placed, of: byMarkers.of, apartMm: byMarkers.apartMm } : null,
      steps: steps.map((s) => {
        const frames = s.list.map((v) => kept[v.i].id)
        const offs = s.list.filter((v) => v.why === 'off')
        const say = stepSay({ kind: s.kind, by: s.by, frames, nothing: s.list.length - offs.length, off: offs.length, offMm: offs.length ? round(s.kind === 'place-again' ? median(offs.map((v) => v.off)) : Math.max(...offs.map((v) => v.off)), 3) : null, afterMm: s.kind === 'place-again' ? round(median(s.list.map((v) => v.after)), 3) : null })
        const why = say.key.replace(/\{(\w+)\}/g, (_, k) => String(say.vars[k]))
        return {
          id: `${s.kind}${s.by ? `-by-${s.by}` : ''}:${frames[0]}-${frames.at(-1)}`,
          kind: s.kind,
          ...(s.by ? { by: s.by } : {}),
          frames,
          why,
          say,
          ...(s.kind === 'place-again' ? { poses: Object.fromEntries(s.list.map((v) => [kept[v.i].id, v.pose.map((x) => Number(x.toPrecision(12)))])) } : {}),
        }
      }),
      readings: readings.map((x) => ({ id: x.id, lands: round(x.lands, 3), off: x.off === null ? null : round(x.off) })),
      // The scanner's path (Y119): each frame's camera, and the middle of what it saw, placed as the program placed it.
      path: kept.map((k) => [k.id, ...[3, 7, 11].map((j) => round(k.pose[j], 2)), ...lookedAt(k.sample, k.pose).map((v) => round(v, 2))]),
    }
  } finally {
    r.close()
  }
}

/**
 * A step in words, as the window and the reports say it: { key (English, marked for translation), vars }. kind, by
 * ('markers': placed by its markers, not on the surface), frames
 * (ids), nothing and off (how many land on nothing, how many lie off), offMm (placed again: their median; left out: the
 * most), afterMm (placed again: their median after).
 */
export function stepSay({ kind, by = null, frames, nothing, off, offMm, afterMm }) {
  const vars = { n: frames.length, first: frames[0], last: frames.at(-1), nothing, off, mm: offMm, after: afterMm }
  const one = frames.length === 1
  if (kind === 'place-again' && by === 'markers') return { key: one ? mark('Frame {first} placed again by its markers: it now lies {after} mm off the other frames’ surface.') : mark('{n} frames from {first} to {last} placed again by their markers: they now lie {after} mm off the other frames’ surface.'), vars }
  if (kind === 'place-again') return { key: one ? mark('Frame {first} lay {mm} mm off the other frames’ surface: placed again on it, {after} mm.') : mark('{n} frames from {first} to {last} lay {mm} mm off the other frames’ surface: placed again on it, {after} mm.'), vars }
  if (one) return { key: nothing ? mark('Frame {first} left out: it lands on nothing the other frames saw.') : mark('Frame {first} left out: it lies {mm} mm off the other frames’ surface and could not be placed on it.'), vars }
  if (!off) return { key: mark('{n} frames from {first} to {last} left out: they land on nothing the other frames saw.'), vars }
  if (!nothing) return { key: mark('{n} frames from {first} to {last} left out: they lie up to {mm} mm off the other frames’ surface and could not be placed on it.'), vars }
  return { key: mark("{n} frames from {first} to {last} left out: {nothing} land on nothing the other frames saw, the other {off} lie up to {mm} mm off their surface and could not be placed on it."), vars }
}

/** The steps switched on, as fusion takes them (fuse.js fuseFrames): { skip: Set of frame ids, poses: Map id → pose }. */
export function mendingOf(steps) {
  const skip = new Set()
  const poses = new Map()
  for (const s of steps ?? []) {
    if (s.kind === 'leave-out') for (const id of s.frames) skip.add(id)
    else if (s.kind === 'place-again') for (const [id, pose] of Object.entries(s.poses ?? {})) poses.set(Number(id), pose)
  }
  return { skip, poses }
}
