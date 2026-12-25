// SPDX-License-Identifier: AGPL-3.0-only
// Round holes read off the scan itself, for the built-in route
// (pipeline.js profileRoute): its profiles are read on one section through
// the middle of the part, so a hole that does not cross it — a bracket's
// holes, a flange's bolt circle, a shaft's cross hole — is missed.
//
// A hole's wall is a cylinder whose normals point into the hole, toward its
// axis. Two wall points near each other give the axis's direction (the cross
// of their normals, both square to it) and, laid on the plane square to it,
// meet in front of both at the same distance: the centre and the radius.
// The directions many such pairs agree on are taken (a coordinate axis when
// within a few degrees of one: the run's axes are the part's); along each,
// where many pairs agree on a centre there is a hole. Each is fitted again
// on every point of its wall, kept when the wall goes most of the way round,
// and given the depth the scan shows it. A wall that closes round at no depth
// may be a hole seen from one side, or a groove open on one (between two of a
// gear's teeth): it is kept only where what there is of it is round.

import { compareScore } from './profile.js'
import { cutEnds } from './through.js'

/** A small fixed-seed generator: the same scan finds the same holes. */
function rng(seed = 1) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const crossOf = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const m = Math.hypot(a[0], a[1], a[2])
  return m > 1e-12 ? [a[0] / m, a[1] / m, a[2] / m] : null
}
/** Two directions square to d and to each other. */
function basisOf(d) {
  const t = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const e1 = unit(crossOf(d, t))
  return [e1, crossOf(d, e1)]
}
/** A line's direction, one way of the two: its largest part positive. */
function canonical(d) {
  const k = [0, 1, 2].reduce((b, i) => (Math.abs(d[i]) > Math.abs(d[b]) ? i : b), 0)
  return d[k] < 0 ? [-d[0], -d[1], -d[2]] : d
}

/** A circle fitted to points [[x, y], …] by least squares (Kåsa): { c, r, rms }. */
export function fitCircle(pts) {
  const n = pts.length
  if (n < 3) return null
  let mx = 0
  let my = 0
  for (const [x, y] of pts) {
    mx += x / n
    my += y / n
  }
  let suu = 0
  let suv = 0
  let svv = 0
  let suuu = 0
  let svvv = 0
  let suvv = 0
  let svuu = 0
  for (const [x, y] of pts) {
    const u = x - mx
    const v = y - my
    suu += u * u
    suv += u * v
    svv += v * v
    suuu += u * u * u
    svvv += v * v * v
    suvv += u * v * v
    svuu += v * u * u
  }
  const det = suu * svv - suv * suv
  if (Math.abs(det) < 1e-12) return null
  const b1 = (suuu + suvv) / 2
  const b2 = (svvv + svuu) / 2
  const uc = (b1 * svv - b2 * suv) / det
  const vc = (suu * b2 - suv * b1) / det
  const c = [uc + mx, vc + my]
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n)
  const rms = Math.sqrt(pts.reduce((s, [x, y]) => s + (Math.hypot(x - c[0], y - c[1]) - r) ** 2, 0) / n)
  return { c, r, rms }
}

/** The cloud's points as [position, normal] pairs, at most max of them, evenly. */
function pointsOf(cloud, max) {
  const step = Math.max(1, cloud.count / max)
  const out = []
  for (let f = 0; f < cloud.count; f += step) {
    const k = Math.floor(f)
    const n = unit([cloud.normals[3 * k], cloud.normals[3 * k + 1], cloud.normals[3 * k + 2]])
    if (n) out.push([[cloud.positions[3 * k], cloud.positions[3 * k + 1], cloud.positions[3 * k + 2]], n])
  }
  return out
}

/** Where two wall points' normals meet on the plane square to d, in front of both at one distance: { c (3-D, on the plane through p), r } or null. */
function meet(p, q, d, minR, maxR) {
  const [e1, e2] = basisOf(d)
  const P = [dot(p[0], e1), dot(p[0], e2)]
  const Q = [dot(q[0], e1), dot(q[0], e2)]
  const np = [dot(p[1], e1), dot(p[1], e2)]
  const nq = [dot(q[1], e1), dot(q[1], e2)]
  const mp = Math.hypot(np[0], np[1])
  const mq = Math.hypot(nq[0], nq[1])
  if (mp < 0.7 || mq < 0.7) return null
  np[0] /= mp
  np[1] /= mp
  nq[0] /= mq
  nq[1] /= mq
  const cross = np[0] * nq[1] - np[1] * nq[0]
  if (Math.abs(cross) < 0.26) return null
  const dx = Q[0] - P[0]
  const dy = Q[1] - P[1]
  const s = (dx * nq[1] - dy * nq[0]) / cross
  const u = (dx * np[1] - dy * np[0]) / cross
  if (!(s > minR && u > minR) || s > maxR || Math.abs(s - u) > 0.1 * s) return null
  return { r: (s + u) / 2 }
}

/**
 * The directions round walls run along: from pairs of near points, each
 * pair's direction the cross of their normals where their normals meet in
 * front of both. Returns [{ dir, votes }], most votes first; a direction
 * within snapDeg of a coordinate axis is that axis.
 */
export function holeDirections(pts, { near = 3, seeds = 15000, pairs = 6, minR = 0.5, maxR = 30, minVotes = 40, mergeDeg = 8, snapDeg = 5, seed = 7 } = {}) {
  const grid = new Map()
  const key = (x, y, z) => `${Math.floor(x / near)},${Math.floor(y / near)},${Math.floor(z / near)}`
  for (const p of pts) {
    const g = key(...p[0])
    if (!grid.has(g)) grid.set(g, [])
    grid.get(g).push(p)
  }
  const rand = rng(seed)
  const from = pts.length <= seeds ? pts : Array.from({ length: seeds }, () => pts[Math.floor(rand() * pts.length)])
  const cosMerge = Math.cos((mergeDeg * Math.PI) / 180)
  const groups = []
  for (const p of from) {
    const [x, y, z] = p[0].map((v) => Math.floor(v / near))
    const around = []
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) around.push(...(grid.get(`${x + dx},${y + dy},${z + dz}`) ?? []))
    for (let t = 0; t < pairs && around.length > 1; t++) {
      const q = around[Math.floor(rand() * around.length)]
      if (Math.abs(dot(p[1], q[1])) > 0.94) continue
      const d = unit(crossOf(p[1], q[1]))
      if (!d || !meet(p, q, d, minR, maxR)) continue
      const c = canonical(d)
      const g = groups.find((h) => Math.abs(dot(unit(h.sum), c)) > cosMerge)
      if (g) {
        const sgn = dot(g.sum, c) < 0 ? -1 : 1
        g.sum = [g.sum[0] + sgn * c[0], g.sum[1] + sgn * c[1], g.sum[2] + sgn * c[2]]
        g.votes++
      } else groups.push({ sum: c, votes: 1 })
    }
  }
  const cosSnap = Math.cos((snapDeg * Math.PI) / 180)
  const out = []
  for (const g of groups.filter((h) => h.votes >= minVotes).sort((a, b) => b.votes - a.votes)) {
    let dir = canonical(unit(g.sum))
    const k = [0, 1, 2].find((i) => Math.abs(dir[i]) > cosSnap)
    if (k !== undefined) dir = [0, 1, 2].map((i) => (i === k ? 1 : 0))
    const same = out.find((o) => Math.abs(dot(o.dir, dir)) > cosMerge)
    if (same) same.votes += g.votes
    else out.push({ dir, votes: g.votes })
  }
  return out
}

/** A wall closes round where this much of a slice of its depth is there. On
 *  real scans every hole that had a ring at all had one all round at some
 *  depth, however much of the rest was missing; the grooves between the Artec
 *  gear's helical teeth reached 0.67. */
const CLOSED = 0.9
const SLICES = 5
const SLICE_BINS = 18
/** Else it must lie this near a circle (of its radius, or mm): those grooves
 *  lay 0.046 to 0.119 of theirs off, a hole seen in part 0.024. */
const ROUND = 0.03
const ROUND_MM = 0.04

/** The most of any one slice of a hole's depth whose wall is there, 0 to 1, by all the cloud's points: the thinned ones leave gaps in a small wall's ring. */
export function closedRound(cloud, { start, end, radius }) {
  const d = unit(end.map((v, k) => v - start[k]))
  if (!d) return 0
  const [e1, e2] = basisOf(d)
  const span = Math.hypot(...end.map((v, k) => v - start[k]))
  const band = Math.max(0.25, 0.12 * radius)
  const slices = Array.from({ length: SLICES }, () => new Set())
  for (let i = 0; i < cloud.count; i++) {
    const p = [0, 1, 2].map((k) => cloud.positions[3 * i + k] - start[k])
    const t = dot(p, d)
    if (t < 0 || t > span) continue
    const x = dot(p, e1)
    const y = dot(p, e2)
    const r = Math.hypot(x, y)
    if (r < 1e-6 || Math.abs(r - radius) > band) continue
    const n = [0, 1, 2].map((k) => cloud.normals[3 * i + k])
    if (-(dot(n, e1) * x + dot(n, e2) * y) / r < 0.8) continue
    slices[Math.min(SLICES - 1, Math.floor((t / span) * SLICES))].add(Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * SLICE_BINS) % SLICE_BINS)
  }
  return Math.max(...slices.map((b) => b.size)) / SLICE_BINS
}

/** Whether a hole is one, by its wall: whole, round, or closed round at some depth; else it is a groove, open on one side. */
const isHole = (cloud, h) => h.cover >= CLOSED || h.rms <= Math.max(ROUND_MM, ROUND * h.radius) || closedRound(cloud, h) >= CLOSED

/** A hole's floor: points this far within its wall facing back up it, by its radius; this near its wall's end, mm, short of it and past it; so many, in so many of eight sectors. */
const FLOOR_IN = 0.9
const FLOOR_NEAR = [0.5, 1.5]
const FLOOR_POINTS = 12
const FLOOR_SECTORS = 5

/**
 * The floors the scan shows at a hole's two ends, each as mm past the end of the wall it shows (start, end), or null
 * where it shows none — the hole goes through there, or the scanner did not see down it. null where neither has one.
 */
export function holeFloors(cloud, { start, end, radius }) {
  const d = unit(end.map((v, k) => v - start[k]))
  if (!d) return null
  const [e1, e2] = basisOf(d)
  const span = Math.hypot(...end.map((v, k) => v - start[k]))
  const seen = [[], []]
  for (let i = 0; i < cloud.count; i++) {
    const p = [0, 1, 2].map((k) => cloud.positions[3 * i + k] - start[k])
    const t = dot(p, d)
    const faces = dot([0, 1, 2].map((k) => cloud.normals[3 * i + k]), d)
    if (Math.abs(faces) < 0.9) continue
    // Facing up the hole: the start's floor looks along it, the end's back.
    const e = faces > 0 ? 0 : 1
    const past = e ? t - span : -t
    if (past < -FLOOR_NEAR[0] || past > FLOOR_NEAR[1]) continue
    const [x, y] = [dot(p, e1), dot(p, e2)]
    if (Math.hypot(x, y) > FLOOR_IN * radius) continue
    seen[e].push([past, Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 8) % 8])
  }
  const floors = seen.map((list) => (list.length >= FLOOR_POINTS && new Set(list.map((s) => s[1])).size >= FLOOR_SECTORS ? list.map((s) => s[0]).sort((a, b) => a - b)[list.length >> 1] : null))
  return floors.some((f) => f !== null) ? floors : null
}

/**
 * The round holes square to one direction. Returns [{ dir, axisPoint (on
 * the axis, where it crosses the plane through the origin), radius, from,
 * to (along dir from axisPoint), points, cover, rms }].
 */
export function holesAlong(pts, dir, { minR = 0.5, maxR = 30, side = 0.3, near = 3, seeds = 12000, pairs = 6, cell = 0.4, minVotes = 25, minCover = 0.66, seed = 11 } = {}) {
  const [e1, e2] = basisOf(dir)
  // The wall candidates on the plane square to dir: [u, v, along, nu, nv].
  const S = []
  for (const [p, n] of pts) {
    if (Math.abs(dot(n, dir)) > side) continue
    const nu = dot(n, e1)
    const nv = dot(n, e2)
    const m = Math.hypot(nu, nv)
    S.push([dot(p, e1), dot(p, e2), dot(p, dir), nu / m, nv / m])
  }
  if (S.length < minVotes) return []
  const grid = new Map()
  for (const p of S) {
    const g = `${Math.floor(p[0] / near)},${Math.floor(p[1] / near)},${Math.floor(p[2] / near)}`
    if (!grid.has(g)) grid.set(g, [])
    grid.get(g).push(p)
  }
  const rand = rng(seed)
  const from = S.length <= seeds ? S : Array.from({ length: seeds }, () => S[Math.floor(rand() * S.length)])
  const votes = new Map()
  for (const p of from) {
    const [gx, gy, gz] = [p[0], p[1], p[2]].map((v) => Math.floor(v / near))
    const around = []
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) around.push(...(grid.get(`${gx + dx},${gy + dy},${gz + dz}`) ?? []))
    for (let t = 0; t < pairs && around.length > 1; t++) {
      const q = around[Math.floor(rand() * around.length)]
      const cross = p[3] * q[4] - p[4] * q[3]
      if (Math.abs(cross) < 0.26) continue
      const dx = q[0] - p[0]
      const dy = q[1] - p[1]
      const s = (dx * q[4] - dy * q[3]) / cross
      const u = (dx * p[4] - dy * p[3]) / cross
      if (!(s > minR && u > minR) || s > maxR || Math.abs(s - u) > 0.1 * s) continue
      const c = [p[0] + s * p[3], p[1] + s * p[4]]
      const g = `${Math.floor(c[0] / cell)},${Math.floor(c[1] / cell)}`
      const v = votes.get(g) ?? { n: 0, c: [0, 0], r: 0 }
      v.n++
      v.c[0] += c[0]
      v.c[1] += c[1]
      v.r += (s + u) / 2
      votes.set(g, v)
    }
  }
  // Peaks: cells with enough votes, the cells round a stronger one taken into it.
  const peaks = [...votes.entries()].filter(([, v]) => v.n >= minVotes).sort((x, y) => y[1].n - x[1].n)
  const taken = new Set()
  const holes = []
  for (const [g] of peaks) {
    if (taken.has(g)) continue
    const [gx, gy] = g.split(',').map(Number)
    let n = 0
    const c = [0, 0]
    let r = 0
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const h = `${gx + dx},${gy + dy}`
        const w = votes.get(h)
        if (!w || taken.has(h)) continue
        taken.add(h)
        n += w.n
        c[0] += w.c[0]
        c[1] += w.c[1]
        r += w.r
      }
    }
    const guess = { c: [c[0] / n, c[1] / n], r: r / n }
    // Every point of its wall: at the radius, its normal toward the centre.
    const band = Math.max(0.25, 0.12 * guess.r)
    const wall = S.filter(([x, y, , nx, ny]) => {
      const d = Math.hypot(guess.c[0] - x, guess.c[1] - y)
      return Math.abs(d - guess.r) < band && d > 1e-6 && (nx * (guess.c[0] - x) + ny * (guess.c[1] - y)) / d > 0.8
    })
    if (wall.length < minVotes) continue
    const fit = fitCircle(wall.map((p) => [p[0], p[1]]))
    if (!fit || fit.r < minR || fit.r > maxR || fit.rms > Math.max(0.1, 0.05 * fit.r)) continue
    const bins = new Set(wall.map(([x, y]) => Math.floor(((Math.atan2(y - fit.c[1], x - fit.c[0]) + Math.PI) / (2 * Math.PI)) * 36) % 36))
    const cover = bins.size / 36
    if (cover < minCover) continue
    if (holes.some((h) => Math.hypot(h.c[0] - fit.c[0], h.c[1] - fit.c[1]) < 0.5 * Math.max(h.radius, fit.r))) continue
    // How deep the scan shows it: its wall's extent along the axis, the odd stray left out.
    const hs = wall.map((p) => p[2]).sort((x, y) => x - y)
    const q = (f) => hs[Math.min(hs.length - 1, Math.max(0, Math.floor(f * (hs.length - 1))))]
    holes.push({ c: fit.c, radius: fit.r, from: q(0.01), to: q(0.99), points: wall.length, cover, rms: fit.rms })
  }
  return holes.map(({ c, ...h }) => ({ dir, axisPoint: [0, 1, 2].map((k) => c[0] * e1[k] + c[1] * e2[k]), ...h }))
}

/**
 * The round holes of a scan, in any direction: { dir, start, end, radius,
 * points, cover, rms } each, start and end the ends of the wall the scan
 * shows on its axis, and floors (holeFloors) where it shows one; largest wall first. One hole found along two near
 * directions is kept once, along the one it fits best. cloud: { positions,
 * normals, count }.
 */
export function scanHoles(cloud, { maxPoints = 60000, ...opts } = {}) {
  if (!cloud?.count) return []
  const pts = pointsOf(cloud, maxPoints)
  const out = []
  for (const { dir } of holeDirections(pts, opts)) {
    for (const h of holesAlong(pts, dir, opts)) {
      const at = (t) => h.axisPoint.map((v, k) => v + t * dir[k])
      out.push({ dir, start: at(h.from), end: at(h.to), radius: h.radius, points: h.points, cover: h.cover, rms: h.rms })
    }
  }
  // The same hole along another direction: axes within 15°, each passing within the radius of the other's middle.
  const mid = (h) => h.start.map((v, k) => (v + h.end[k]) / 2)
  const off = (h, p) => {
    const d = p.map((v, k) => v - h.start[k])
    const t = dot(d, h.dir)
    return Math.hypot(d[0] - t * h.dir[0], d[1] - t * h.dir[1], d[2] - t * h.dir[2])
  }
  const kept = []
  for (const h of out.sort((x, y) => x.rms - y.rms)) {
    if (kept.some((k) => Math.abs(dot(k.dir, h.dir)) > Math.cos((15 * Math.PI) / 180) && off(k, mid(h)) < k.radius && off(h, mid(k)) < h.radius)) continue
    kept.push(h)
  }
  return kept
    .filter((h) => isHole(cloud, h))
    .sort((x, y) => y.points - x.points)
    .map((h) => {
      const floors = holeFloors(cloud, h)
      return floors ? { ...h, floors } : h
    })
}

/** Whether the body already has a bore on the hole's axis: a cylinder face of its radius, square to the same axis, through its line. */
export function hasBore(faces, hole) {
  const mid = hole.start.map((v, k) => (v + hole.end[k]) / 2)
  return (faces ?? []).some((f) => {
    if (f.kind !== 'cylinder' || f.side === 'boss' || !Array.isArray(f.axis)) return false
    if (Math.abs(f.radius - hole.radius) > Math.max(0.1, 0.05 * hole.radius)) return false
    if (Math.abs(dot(unit(f.axis) ?? [0, 0, 0], hole.dir)) < 0.98) return false
    const p = f.center ?? f.centroid
    if (!Array.isArray(p)) return false
    const d = p.map((v, k) => v - mid[k])
    const t = dot(d, hole.dir)
    return Math.hypot(d[0] - t * hole.dir[0], d[1] - t * hole.dir[1], d[2] - t * hole.dir[2]) < Math.max(0.5, 0.25 * hole.radius)
  })
}

/**
 * The scan's holes the body lacks, drilled into it: each on a line element
 * along its axis, as deep as the scan shows its wall: to the floor it shows
 * at an end, else on past the face it comes out at (through.js cutEnds), or
 * margin more where the part goes on. Kept when the part is no further from the scan for them (the review's
 * share within ±T falls by no more than half a point); else taken off again.
 * holes: scanHoles(cloud) when already found (scanwork.js finds them off the
 * service's thread). Returns { found, drilled, kept, withinT } or null with no holes found.
 */
export async function drillScanHoles({ cloud, holes: found = null, body, T, withinT, tryCall, log = () => {}, margin = 0.6, max = 40 }) {
  const holes = found ?? scanHoles(cloud)
  if (!holes.length) return null
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  const missing = holes.filter((h) => !hasBore(faces, h)).slice(0, max)
  const r4 = (v) => Number(v.toFixed(4))
  const made = []
  for (const [k, h] of missing.entries()) {
    const n = k + 1
    const long = Math.hypot(...h.start.map((v, i) => v - h.end[i]))
    const along = h.end.map((v, i) => (v - h.start[i]) / long)
    const [a, b] = [0, 1].map((e) => h.floors?.[e] ?? margin)
    const ends = await cutEnds({ tryCall, body, places: [h.start], dir: along, r: h.radius, from: -a, to: long + b, blind: [0, 1].map((e) => Number.isFinite(h.floors?.[e])) })
    const [start, end] = [ends.from, ends.to].map((t) => h.start.map((v, i) => r4(v + t * along[i])))
    const p0 = (await tryCall('element_construct', { kind: 'point', method: 'point-coords', params: start, name: `Hole ${n} start` }, { quiet: true }))?.json?.element?.id
    const p1 = p0 ? (await tryCall('element_construct', { kind: 'point', method: 'point-coords', params: end, name: `Hole ${n} end` }, { quiet: true }))?.json?.element?.id : null
    const line = p1 ? (await tryCall('element_construct', { kind: 'line', method: 'line-two-points', refs: [p0, p1], name: `Hole ${n} axis` }, { quiet: true }))?.json?.element?.id : null
    const depth = (ends.to - ends.from) / 2
    const f = line ? await tryCall('reverse_feature_add', { feature: { kind: 'hole', name: `Hole ${n}`, body, axis: { kind: 'element', id: line }, radius: r4(h.radius), depth: r4(depth) }, detail: 'none' }, { quiet: true }) : null
    if (f && (f.json?.status ?? 'ok') === 'ok') made.push({ n, elements: [p0, p1, line], hole: h })
    else {
      if (f) await tryCall('reverse_feature_remove', { feature: `Hole ${n}`, detail: 'none' }, { quiet: true })
      for (const element of [p0, p1]) if (element) await tryCall('element_remove', { element }, { quiet: true })
    }
  }
  const said = (h) => `Ø${(2 * h.radius).toFixed(2)}`
  if (!made.length) {
    log(`Holes read off the scan: ${holes.length}, all of them on the part already${missing.length ? ' or not drilled' : ''}`)
    return { found: holes.length, drilled: 0, kept: false, withinT }
  }
  // Read by the comparison alone, as the route reads its bodies (profile.js compareScore).
  const after = compareScore((await tryCall('reverse_body_compare', { tolerance: T, bodies: [body], detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1
  const kept = after >= withinT - 0.5
  if (kept) {
    for (const m of made) for (const element of m.elements) await tryCall('element_set_visible', { element, visible: false }, { quiet: true })
    log(`Drilled ${made.length} hole${made.length === 1 ? '' : 's'} read off the scan (${made.map((m) => said(m.hole)).join(', ')}): ${after}% within ±${T} mm (was ${withinT}%)`)
  } else {
    for (const m of made) {
      await tryCall('reverse_feature_remove', { feature: `Hole ${m.n}`, detail: 'none' }, { quiet: true })
      for (const element of m.elements.slice(0, 2)) await tryCall('element_remove', { element }, { quiet: true })
    }
    log(`Holes read off the scan (${made.map((m) => said(m.hole)).join(', ')}) left off: the part came out further from the scan with them (${after}% against ${withinT}%)`)
  }
  // Each hole's place among those read, its feature and its elements: for a pattern of them to stand in their place (details.js drilledPatternItems).
  return { found: holes.length, drilled: made.length, kept, withinT: kept ? after : withinT, holes: made.map((m) => ({ diameter: Number((2 * m.hole.radius).toFixed(3)), dir: m.hole.dir.map(r4), index: holes.indexOf(m.hole), feature: `Hole ${m.n}`, elements: m.elements })) }
}
