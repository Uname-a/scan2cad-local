// SPDX-License-Identifier: AGPL-3.0-only
// Moulded covers and housings (ROADMAP A3): one wall all round, a roof over it,
// open at one end, ribs inside. A profile gives such a part its walls and
// leaves its roof flat and its inside out; a section through it draws the ribs
// into the outline. Here it is made the way it was designed: its outside as a
// solid — the outline drafted as the walls lean, its roof cut to the scan's
// face where that is no plane, its edges rounded — hollowed to its wall by
// Banana Scan's shell, its ribs put in, each cut off at the outside.
//
// What it is, is read off the scan's flat faces (regions.js): walls at the
// part's outside with a face looking back at them one wall behind, all at one
// thickness, the inner faces reaching one end of the part and not the other.
// The roof's inside is often unseen (the cover scanned on its rim): its wall is
// then the others'. It is one more candidate among the route's, kept only where
// it fits the scan clearly better than every profile (pipeline.js).

import { draftFeature, MAX_DEG, MIN_DEG } from './walldraft.js'
import { drawOutline, leaningParameters, regionOf } from './leaningsolid.js'
import { buildRounds, outlineCorners, readRounds, sharpen } from './rounds.js'

const AXES = ['x', 'y', 'z']
const ACROSS = ['yz', 'xz', 'xy']
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (i, s = 1) => [0, 1, 2].map((k) => (k === i ? s : 0))
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}
const round = (v, d = 1000) => Math.round(v * d) / d

/** Fitting this much of the scan, %, no profile is tried beside it; under it, kept where it fits this many points more than them all. */
export const MOULDED_FITS = 95
export const MOULDED_GAIN = 1

/** A wall is thicker than this, mm, and thinner than this share of the part across it. */
const WALL_MIN = 0.4
const WALL_SHARE = 0.2
/** Walls within this of their median are one wall, mm, or this share of it. */
const SAME_MM = 0.15
const SAME_SHARE = 0.1
/** Two faces look at each other within this. */
const COS_OPPOSED = Math.cos((2 * Math.PI) / 180)
/** A wall runs along the pull within this, degrees: the most draft there is. */
const SIN_WALL = Math.sin((MAX_DEG * Math.PI) / 180)
/** A rib's sides lean this much at most, each way alike; less than the least is upright. */
const SIN_RIB = Math.sin((4 * Math.PI) / 180)
const RIB_LEAN = 0.4
/** Round faces share an axis within this, mm and degrees. */
const SAME_AXIS = 0.4
const COS_AXIS = Math.cos((2 * Math.PI) / 180)
/** A face overlaps another by this share of the smaller to be its other side. */
const OVERLAP = 0.4
/** The walls paired are this share of the outside walls' area, on this many sides of the part. */
const PAIRED = 0.6
const MIN_SIDES = 3

const size = (b, k) => b.max[k] - b.min[k]
const shared = (a, b, k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])
/** Whether two faces lie over each other, seen along axis m. */
function over(a, b, m) {
  return [0, 1, 2].every((k) => k === m || shared(a, b, k) >= OVERLAP * Math.min(size(a, k), size(b, k)))
}
/** How far face b lies behind face a, square to them. */
const behind = (a, b) => dot(a.normal, [0, 1, 2].map((k) => a.point[k] - b.point[k])) * 0.5 + dot(b.normal, [0, 1, 2].map((k) => b.point[k] - a.point[k])) * 0.5
const mainAxis = (n) => n.map(Math.abs).reduce((m, v, k, all) => (v > all[m] ? k : m), 0)

/**
 * A cover read off the scan's flat faces: { i (the pull's axis), open (−1 its low end is open, 1 its high), wall, outer,
 * inner (its walls' faces), leanDeg (as draftFeature takes it, positive towards +axis), ribs: [{ n (the axis its sides
 * face), at, t, from (the level its rim stands at), span: [lo, hi] along its length or null from wall to wall, roof:
 * whether it runs up to the roof, to: its top where it does not }] }, or null. faces: regions.json's; ends: the part's
 * extent along X, Y, Z (profile.js faceExtents).
 */
export function readShell(faces, ends, round_ = []) {
  const planes = (faces ?? []).filter((f) => f.kind === 'plane' && Array.isArray(f.normal) && Array.isArray(f.point) && f.box)
  let best = null
  for (const i of [2, 0, 1]) {
    const walls = planes.filter((f) => Math.abs(f.normal[i]) <= SIN_WALL)
    // Outside: nothing of the part past the face, but for its lean.
    const outside = walls.filter((f) => {
      const m = mainAxis(f.normal)
      const e = ends[m]
      const past = f.normal[m] > 0 ? e.hi - f.box.max[m] : f.box.min[m] - e.lo
      return Math.abs(f.normal[m]) > 0.9 && past < 0.02 * (e.hi - e.lo) + 0.3
    })
    const pairs = []
    for (const o of outside) {
      const m = mainAxis(o.normal)
      const most = WALL_SHARE * (ends[m].hi - ends[m].lo)
      const back = walls
        .filter((f) => f !== o && dot(f.normal, o.normal) <= -COS_OPPOSED && over(o.box, f.box, m))
        .map((f) => ({ o, f, m, t: behind(o, f) }))
        .filter((p) => p.t >= WALL_MIN && p.t <= most)
        .sort((p, q) => p.t - q.t)[0]
      if (back) pairs.push(back)
    }
    // A round wall: an outside and an inside on one axis along the pull, the outside at the part's own.
    for (const o of round_.filter((c) => isWall(c, i, 'boss'))) {
      const [m, n] = [0, 1, 2].filter((k) => k !== i)
      if ([m, n].some((k) => Math.abs(2 * reachOf(o) - (ends[k].hi - ends[k].lo)) > 0.04 * (ends[k].hi - ends[k].lo) + 0.6)) continue
      const level = (o.box.min[i] + o.box.max[i]) / 2
      const back = round_.filter((c) => isWall(c, i, 'bore') && coaxial(o, c, i)).map((f) => ({ o: asWall(o, i), f: asWall(f, i), m: 'round', t: radiusAt(o, i, level) - radiusAt(f, i, level) })).filter((p) => p.t >= WALL_MIN && p.t <= WALL_SHARE * (ends[m].hi - ends[m].lo)).sort((p, q) => p.t - q.t)[0]
      if (back) pairs.push(back)
    }
    if (!pairs.length) continue
    const wall = median(pairs.map((p) => p.t))
    const same = pairs.filter((p) => Math.abs(p.t - wall) <= Math.max(SAME_MM, SAME_SHARE * wall))
    const area = (fs) => [...new Set(fs)].reduce((n, f) => n + f.area, 0)
    const whole = same.some((p) => p.m === 'round')
    if (!whole && area(same.map((p) => p.o)) < PAIRED * area(outside)) continue
    const sides = new Set(same.map((p) => (p.m === 'round' ? 'round' : `${p.m}${p.o.normal[p.m] > 0}`)))
    if (!whole && sides.size < MIN_SIDES) continue
    const inner = [...new Set(same.map((p) => p.f))]
    const lo = median(inner.map((f) => f.box.min[i])) - ends[i].lo
    const hi = ends[i].hi - median(inner.map((f) => f.box.max[i]))
    // Open at the end its inside walls reach; a tube reaches both, and is a profile.
    if (Math.min(lo, hi) > 0.5 * wall + 0.5 || Math.max(lo, hi) < 0.8 * wall) continue
    const open = lo < hi ? -1 : 1
    const outer = same.map((p) => p.o)
    // Each leans in going away from its open end, or stands upright: a wall that leans out is no mould's.
    const lean = median(outer.map((f) => f.leanDeg ?? (Math.asin(f.normal[i]) * 180) / Math.PI))
    const leanDeg = Math.abs(lean) >= MIN_DEG ? round(lean, 10) : 0
    const total = area(same.map((p) => p.o))
    if (best && best.total >= total) continue
    best = { i, open, wall: round(median(same.map((p) => p.t))), outer, inner, leanDeg, total, ...(whole ? { round: true } : {}) }
  }
  if (!best) return null
  const shell = { ...best }
  delete shell.total
  return { ...shell, ribs: readRibs(planes, shell, ends), bosses: readBosses(round_, shell, ends) }
}

/** A round face's widest reach from its axis, its radius at a level along axis i, and whether two stand on one axis. */
const along = (c, i) => Math.abs(c.axis?.[i] ?? 0) >= COS_AXIS
function radiusAt(c, i, level) {
  if (c.kind !== 'cone') return c.radius
  // Narrowing along its axis by its half angle, from its centre.
  return c.radius - (level - c.centre[i]) * Math.sign(c.axis[i]) * Math.tan((c.halfAngle * Math.PI) / 180)
}
const reachOf = (c) => Math.max(...[0, 1, 2].filter((k) => !along(c, k)).map((k) => (c.box.max[k] - c.box.min[k]) / 2))
const coaxial = (a, b, i) => along(b, i) && [0, 1, 2].every((k) => k === i || Math.abs(a.centre[k] - b.centre[k]) < SAME_AXIS)
const isWall = (c, i, side) => (c.kind === 'cylinder' || c.kind === 'cone') && c.side === side && along(c, i) && c.box && c.radius > 0 && (c.kind !== 'cone' || Math.abs(c.halfAngle) <= MAX_DEG)
/** A round face as a wall's: its lean as draftFeature takes it — looking up the pull where it narrows upwards. */
const asWall = (c, i) => ({ ...c, leanDeg: c.kind === 'cone' ? c.halfAngle * Math.sign(c.axis[i]) * (c.side === 'boss' ? 1 : -1) : 0, normal: [0, 0, 0], point: c.centre })

/** The bosses inside a shell: round faces looking out, standing up along the pull, each with its pilot hole where it has one. */
function readBosses(round_, { i, open, wall, inner, outer }, ends) {
  const [m, n] = [0, 1, 2].filter((k) => k !== i)
  const size_ = Math.min(ends[m].hi - ends[m].lo, ends[n].hi - ends[n].lo)
  const rim = open < 0 ? ends[i].lo : ends[i].hi
  const roofAt = open < 0 ? Math.max(...inner.map((f) => f.box.max[i])) : Math.min(...inner.map((f) => f.box.min[i]))
  const mine = new Set([...outer, ...inner].map((f) => f.id))
  return (round_ ?? [])
    .filter((c) => isWall(c, i, 'boss') && !mine.has(c.id) && 2 * c.radius < 0.3 * size_)
    // Inside it: no nearer the part's outside than its wall.
    .filter((c) => [m, n].every((k) => c.centre[k] - c.radius > ends[k].lo + 0.5 * wall && c.centre[k] + c.radius < ends[k].hi - 0.5 * wall))
    // Whole, not a corner's round: its faces all round it.
    .filter((c) => Math.max(...[m, n].map((k) => c.box.max[k] - c.box.min[k])) > 1.6 * c.radius)
    .map((c) => {
      const [from, top] = open < 0 ? [c.box.min[i], c.box.max[i]] : [c.box.max[i], c.box.min[i]]
      const hole = round_.find((h) => h.side === 'bore' && h.kind === 'cylinder' && coaxial(c, h, i) && h.radius < c.radius - 0.2)
      const level = (from + top) / 2
      const deep = hole ? (open < 0 ? hole.box.max[i] : hole.box.min[i]) : null
      const roof = open < 0 ? top > roofAt - wall - 1 : top < roofAt + wall + 1
      return { at: c.centre.map((v) => round(v)), r: round(radiusAt(c, i, level)), leanDeg: c.kind === 'cone' && c.halfAngle >= RIB_LEAN ? round(c.halfAngle * Math.sign(c.axis[i]), 10) : 0, level: round(level), from: round(Math.abs(from - rim) < 0.5 ? rim : from), ...(roof ? { roof: true } : { to: round(top) }), ...(hole ? { hole: { r: round(hole.radius), to: round(deep) } } : {}) }
    })
}

/** The ribs inside a shell: upright faces looking away from each other, less than a wall or two apart, none of them the shell's. */
function readRibs(planes, { i, open, wall, outer, inner }, ends) {
  const taken = new Set([...outer, ...inner])
  const sides = planes.filter((f) => !taken.has(f) && Math.abs(f.normal[i]) <= SIN_RIB && Math.max(...f.normal.map(Math.abs)) > 0.999)
  const found = []
  for (const a of sides) {
    const m = mainAxis(a.normal)
    if (a.normal[m] < 0) continue
    for (const b of sides) {
      if (dot(a.normal, b.normal) > -Math.cos((8 * Math.PI) / 180) || !over(a.box, b.box, m)) continue
      const t = behind(a, b)
      if (!(t >= WALL_MIN && t <= 1.5 * wall)) continue
      // Its sides' lean, each way alike: in going up from the rim, as a mould needs it.
      const lean = ((Math.asin(a.normal[i]) + Math.asin(b.normal[i])) * 90) / Math.PI
      found.push({ n: m, at: (a.point[m] + b.point[m]) / 2, t, lean, level: (a.point[i] + b.point[i]) / 2, faces: [a, b] })
    }
  }
  // A rib other ribs cross is as many faces: one rib where they lie in line.
  const ribs = []
  for (const f of found.sort((p, q) => p.at - q.at)) {
    const had = ribs.find((r) => r.n === f.n && Math.abs(r.at - f.at) < 0.2 && Math.abs(r.t - f.t) < 0.3)
    if (had) had.all.push(f)
    else ribs.push({ n: f.n, at: f.at, t: f.t, all: [f] })
  }
  const read = ribs.map((r) => {
    const u = [0, 1, 2].find((k) => k !== i && k !== r.n)
    const boxes = r.all.flatMap((f) => f.faces.map((x) => x.box))
    const [ulo, uhi] = [Math.min(...boxes.map((b) => b.min[u])), Math.max(...boxes.map((b) => b.max[u]))]
    const [ilo, ihi] = [Math.min(...boxes.map((b) => b.min[i])), Math.max(...boxes.map((b) => b.max[i]))]
    const across = inner.filter((f) => mainAxis(f.normal) === u)
    const near = (f) => (f.normal[u] > 0 ? ulo - f.box.max[u] : f.box.min[u] - uhi) < wall + 0.5
    // A round inside is reached where the rib's end is a wall's reach of it, at the rib's own place across.
    const ring = inner.find((f) => f.radius > 0)
    const onRing = (e) => ring && Math.hypot(e - ring.centre[u], r.at - ring.centre[r.n]) > ring.radius - wall - 0.5
    const reaches = (s) => across.some((f) => Math.sign(f.normal[u]) === s && near(f)) || onRing(s > 0 ? ulo : uhi)
    const [from, top] = open < 0 ? [ilo, ihi] : [ihi, ilo]
    // Up to the roof: as far as the walls' inside, or nearly.
    const roofAt = open < 0 ? Math.max(...inner.map((f) => f.box.max[i])) : Math.min(...inner.map((f) => f.box.min[i]))
    const roof = open < 0 ? top > roofAt - wall - 1 : top < roofAt + wall + 1
    return {
      n: r.n,
      u,
      at: round(median(r.all.map((f) => f.at))),
      t: round(median(r.all.map((f) => f.t))),
      ...(Math.abs(median(r.all.map((f) => f.lean))) >= RIB_LEAN ? { leanDeg: round(median(r.all.map((f) => f.lean)), 10), level: round(median(r.all.map((f) => f.level))) } : {}),
      from: round(from),
      span: [reaches(1) ? null : round(ulo), reaches(-1) ? null : round(uhi)],
      ...(roof ? { roof: true } : { to: round(top) }),
    }
  })
  // A face's readings stop short of its edge by a cell or so: ribs whose rims stand within half a millimetre of each
  // other, or of the part's own rim, stand at the furthest of them.
  const rim = open < 0 ? ends[i].lo : ends[i].hi
  for (const r of read) r.level = [rim, ...read.map((x) => x.from)].filter((v) => Math.abs(v - r.from) < 0.5).reduce((m, v) => (open < 0 ? Math.min(m, v) : Math.max(m, v)))
  return read.map(({ level, ...r }) => ({ ...r, from: round(level) }))
}

/** A round wall's points lie within this of its cone, mm, face it within this, and go round at least so far (36 sectors). */
const ROUND_NEAR = 0.25
const ROUND_FACING = 0.9
const ROUND_SECTORS = 30
const ROUND_BAND = 5

/**
 * A round wall along axis i read off the scan's points — its outside, the part's own there, and the inside looking back at
 * it — as regions.json would have them ({ kind: 'cone' | 'cylinder', side, axis, centre, radius, halfAngle, box, id }): a
 * drafted one is cut into strips by the face reader, its ribs' feet and its draft in the way. [] where there is none.
 * cloud: { positions, normals, count }; ends: the part's extent.
 */
export function roundWalls(cloud, i, ends) {
  const [m, n] = [0, 1, 2].filter((k) => k !== i)
  const [P, N] = [cloud.positions, cloud.normals]
  const [wm, wn] = [ends[m].hi - ends[m].lo, ends[n].hi - ends[n].lo]
  // Round seen along the pull: as wide as it is deep.
  if (Math.abs(wm - wn) > 0.04 * Math.max(wm, wn) || !N) return []
  const R = (wm + wn) / 4
  const c0 = [(ends[m].lo + ends[m].hi) / 2, (ends[n].lo + ends[n].hi) / 2]
  const fit = (side, near) => {
    let c = [...c0]
    let cone = near
    let kept = []
    for (let pass = 0; pass < 4; pass++) {
      kept = []
      for (let q = 0; q < cloud.count; q++) {
        if (Math.abs(N[3 * q + i]) > 0.2) continue
        const [x, y] = [P[3 * q + m] - c[0], P[3 * q + n] - c[1]]
        const r = Math.hypot(x, y)
        if (r < 1e-6) continue
        const facing = (N[3 * q + m] * x + N[3 * q + n] * y) / r
        if ((side === 'boss' ? facing : -facing) < ROUND_FACING) continue
        const h = P[3 * q + i]
        if (Math.abs(r - cone(h)) > (pass ? ROUND_NEAR : ROUND_BAND)) continue
        kept.push([x, y, r, h])
      }
      if (kept.length < 200) return null
      // The first pass takes the nearest skin only: the outermost of the outside's, the outermost of the inside's.
      if (!pass) {
        const top = kept.map((k) => k[2]).sort((p, q) => p - q)[Math.floor(0.9 * kept.length)]
        kept = kept.filter((k) => Math.abs(k[2] - top) < 1)
        if (kept.length < 200) return null
      }
      // r = r0 + k h, the centre moved by what is left once and twice round it.
      const S = kept.reduce((a, [x, y, r, h]) => ((a.h += h), (a.hh += h * h), (a.r += r), (a.rh += r * h), (a.n++), a), { h: 0, hh: 0, r: 0, rh: 0, n: 0 })
      const det = S.n * S.hh - S.h * S.h
      const k = det ? (S.n * S.rh - S.h * S.r) / det : 0
      const r0 = (S.r - k * S.h) / S.n
      let [dx, dy] = [0, 0]
      for (const [x, y, r, h] of kept) {
        dx += (2 * (r - r0 - k * h) * x) / r / S.n
        dy += (2 * (r - r0 - k * h) * y) / r / S.n
      }
      c = [c[0] + dx, c[1] + dy]
      cone = (h) => r0 + k * h
      cone.k = k
    }
    const sectors = new Set(kept.map(([x, y]) => Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 35.999)))
    if (sectors.size < ROUND_SECTORS) return null
    const hs = kept.map((k) => k[3]).sort((p, q) => p - q)
    const [lo, hi] = [hs[Math.floor(0.005 * hs.length)], hs[Math.floor(0.995 * hs.length)]]
    const mid = (lo + hi) / 2
    const centre = [0, 0, 0]
    centre[m] = c[0]
    centre[n] = c[1]
    centre[i] = mid
    const most = Math.max(cone(lo), cone(hi))
    const [min, max] = [[0, 0, 0], [0, 0, 0]]
    for (const [a, v] of [[m, c[0]], [n, c[1]]]) [min[a], max[a]] = [v - most, v + most]
    ;[min[i], max[i]] = [lo, hi]
    // A cone's axis runs the way it narrows.
    const deg = (Math.atan(cone.k) * 180) / Math.PI
    const leans = Math.abs(deg) >= MIN_DEG
    return { id: `round ${side}`, kind: leans ? 'cone' : 'cylinder', side, axis: unit(i, leans && deg > 0 ? -1 : 1), centre, radius: cone(mid), ...(leans ? { halfAngle: Math.abs(deg) } : {}), area: 2 * Math.PI * cone(mid) * (hi - lo), box: { min, max } }
  }
  const outer = fit('boss', () => R)
  if (!outer) return []
  const inner = fit('bore', (h) => radiusAt(outer, i, h) - ROUND_BAND + 0.3)
  return inner ? [outer, inner] : []
}

/** A rib's end face is looked for this near where its sides' readings stop, mm, and read off this many points at least. */
const END_NEAR = 0.8
const END_POINTS = 8

/**
 * Where the scan shows a rib's free end or top itself, it stands there: its sides' readings stop a cell short. Not its
 * rim, which looks the way a cover is laid down and is seldom seen but for its corners.
 * samples(frame, opts): the scan's points in the rib, on a plane through it (profile.js sketchSamples).
 */
export async function settleRibs(shell, samples) {
  const { i, open } = shell
  const ribs = []
  for (const r of shell.ribs) {
    const rib = { ...r, span: [...r.span] }
    const origin = [0, 0, 0]
    origin[r.n] = r.at
    const pts = await samples({ origin, normal: unit(r.n), basisU: unit(r.u), basisV: unit(i) }, { band: Math.max(0.1, r.t / 2 - 0.15), max: 20000 })
    // The face at an end: its points near where the sides stop, looking on from there.
    const endAt = (k, at, way) => {
      const on = pts.filter((p) => p.n[k] * way > 0.8 && Math.abs(p.p[k] - at) < END_NEAR).map((p) => p.p[k])
      return on.length >= END_POINTS ? round(median(on)) : at
    }
    if (Number.isFinite(r.to)) rib.to = endAt(1, r.to, -open)
    for (const [e, way] of [[0, -1], [1, 1]]) if (r.span[e] !== null) rib.span[e] = endAt(0, r.span[e], way)
    ribs.push(rib)
  }
  // A boss's rim: where its round wall ends, the furthest of its points but for a stray or two.
  const bosses = []
  for (const b of shell.bosses ?? []) {
    const [m, n] = [0, 1, 2].filter((k) => k !== i)
    const hs = (await samples({ origin: b.at.map((v, k) => (k === i ? 0 : v)), normal: unit(m), basisU: unit(n), basisV: unit(i) }, { band: 0.6 * b.r, max: 20000 }))
      .filter((p) => Math.abs(p.n[1]) < 0.3 && Math.abs(Math.abs(p.p[0]) - b.r) < 0.3 * b.r && Math.sign(p.n[0]) === Math.sign(p.p[0]) && Math.abs(p.p[1] - b.from) < END_NEAR)
      .map((p) => p.p[1])
      .sort((p, q) => open * (q - p))
    bosses.push(hs.length >= END_POINTS ? { ...b, from: round(open < 0 ? Math.min(b.from, hs[2]) : Math.max(b.from, hs[2])) } : b)
  }
  return { ...shell, ribs, ...(shell.bosses ? { bosses } : {}) }
}

/** A shell in words: "a 2 mm wall, open at its low end along Z, drafted 1.5°, 3 ribs". */
export function shellWords(s) {
  return `a ${round(s.wall, 100)} mm wall, open at its ${s.open < 0 ? 'low' : 'high'} end along ${AXES[s.i].toUpperCase()}${s.leanDeg ? `, drafted ${Math.abs(s.leanDeg)}°` : ''}${s.ribs.length ? `, ${s.ribs.length} rib${s.ribs.length === 1 ? '' : 's'}` : ''}${s.bosses?.length ? `, ${s.bosses.length} boss${s.bosses.length === 1 ? '' : 'es'}` : ''}`
}

/**
 * What another reading of the same scan makes of its cover, in words, or null where both are one: mine with the regions
 * corrected by hand, theirs as the run read them itself; null for no cover.
 */
export function readOtherwise(mine, theirs) {
  const words = (s) => (s ? `a moulded cover, ${shellWords(s)}` : 'no moulded cover')
  if (words(mine) !== words(theirs)) return `With the regions corrected by hand the scan reads as ${words(mine)}; as the run read them itself, as ${words(theirs)}`
  const same = (k) => JSON.stringify(mine?.[k] ?? null) === JSON.stringify(theirs?.[k] ?? null)
  const other = ['ribs', 'bosses'].filter((k) => !same(k))
  return other.length ? `With the regions corrected by hand the cover’s ${other.join(' and ')} are read to another size or place than the run read them itself` : null
}

const ok = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/** The top surface is fitted this far in from the part's outside, mm, or this share of the part, where its edge is round. */
const ROOF_IN = 0.12
/** A roof faces the pull within this, degrees; it is flat where one face square to the pull is this share of it. */
const ROOF_DEG = 40
const ROOF_FLAT = 0.5
const COS_FLAT = Math.cos((0.7 * Math.PI) / 180)
/**
 * A round of the outside no larger than the wall and this, mm, goes on after the hollow is made: moved in by the wall it
 * has no radius left, and the engine's shell, its hollow then cornered where the outside is round, ran for minutes and
 * did not build (a made cap of R1 under a 2 mm wall).
 */
const PAST_WALL = 0.25
/** How far off the middle of the walls its outline is cut again, a share of their height. */
const OTHER_CUT = 0.2
/** A cover's outline fills this much of the box round it. */
const FILLED = 0.4

/**
 * The shell built: its outside as a solid, its edges rounded, hollowed, its ribs put in. fitProfile(sketch, sectionId,
 * { chains }): the route's own sketch off a section (pipeline.js). Returns { body, features (made, in order), roof:
 * 'flat' | 'freeform', rounds, ribs } or null with nothing left behind.
 */
export async function buildShell({ shell, ends, faces, tryCall, fitProfile, log = () => {}, name = 'Body shell' }) {
  const { i, open, wall, outer, inner, leanDeg } = shell
  const made = []
  const add = async (feature, what = null) => {
    const r = await tryCall('reverse_feature_add', { feature, detail: 'none' }, { quiet: true })
    if (!ok(r)) {
      if (Number.isFinite(r?.json?.id)) await tryCall('reverse_feature_remove', { feature: feature.name, detail: 'none' }, { quiet: true })
      if (what) log(`The moulded part's ${what} would not build`)
      return null
    }
    made.push(feature.name)
    return r
  }
  const undo = async () => {
    for (const feature of [...made].reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    return null
  }
  const up = -open
  const [m, n] = [0, 1, 2].filter((k) => k !== i)
  const rim = open < 0 ? ends[i].lo : ends[i].hi
  const roofFaces = faces.filter((f) => f.kind === 'plane' && f.normal[i] * up > Math.cos((ROOF_DEG * Math.PI) / 180) && (open < 0 ? f.box.min[i] > inner[0].box.min[i] + wall : f.box.max[i] < inner[0].box.max[i] - wall))
  const level = median(outer.map((f) => (f.box.min[i] + f.box.max[i]) / 2))
  // Cut at the middle of its walls; a little lower and higher where a noisy scan leaves the fit untidy (leaningsolid.js).
  const tall = median(outer.map((f) => f.box.max[i] - f.box.min[i]))
  const cut = (at, called) => async () => {
    const sec = (await tryCall('section_cut', { across: ACROSS[i], offset: round(at), name: called }, { quiet: true }))?.json?.section
    return sec?.id ? { section: sec.id, chains: 'largest' } : null
  }
  const sketch = 'Sketch shell'
  const listed = await drawOutline({ tryCall, fitProfile, sketch, cuts: [cut(level, 'Shell outline'), cut(level - OTHER_CUT * tall, 'Shell outline 2'), cut(level + OTHER_CUT * tall, 'Shell outline 3')] })
  if (!listed) return null
  made.push(sketch)
  if (!listed.regions?.length || !listed.frame) return undo()
  // Its corners rounded by no more than the wall are drawn sharp, and rounded once it is hollow.
  await sharpen(tryCall, sketch, outlineCorners(listed.sketch).filter((c) => c.r <= wall + PAST_WALL))
  const top = roofFaces.length ? (open < 0 ? Math.max(...roofFaces.map((f) => f.box.max[i]), ends[i].hi) : Math.min(...roofFaces.map((f) => f.box.min[i]), ends[i].lo)) : open < 0 ? ends[i].hi : ends[i].lo
  // A roof all at one level is the end of the extrusion; else the scan's face cuts it off, from a little past it.
  const [largest] = [...roofFaces].sort((p, q) => q.area - p.area)
  const flat = largest && largest.normal[i] * up > COS_FLAT && largest.area >= ROOF_FLAT * roofFaces.reduce((a, f) => a + f.area, 0)
  const end = flat ? round(largest.point[i]) : top + 2 * up
  const o = listed.frame.origin[i]
  const sg = Math.sign(listed.frame.normal[i]) || 1
  const extent = { kind: 'distance', from: round((rim - o) * sg), to: round((end - o) * sg) }
  if (extent.from > extent.to) [extent.from, extent.to] = [extent.to, extent.from]
  if (!(await add({ kind: 'extrude', name, sketchId: sketch, regions: await regionOf(tryCall, sketch, listed), extent, op: 'new' }, 'outside'))) return undo()
  // The whole outline, not a run of it: a wall the scan leaves open closes round its own two skins.
  const box = (await tryCall('reverse_body_describe', { body: name, edges: false, where: { minArea: 1e9 } }, { quiet: true }))?.json?.bodies?.[0]
  const filled = box ? box.volume / (Math.abs(end - rim) * [m, n].reduce((a, k) => a * (ends[k].hi - ends[k].lo), 1)) : 0
  if (!box || filled < FILLED || [m, n].some((k) => Math.abs(box.bounds.min[k] - ends[k].lo) > 1 || Math.abs(box.bounds.max[k] - ends[k].hi) > 1)) {
    log(`Moulded: ${shellWords(shell)} — but its outline is open on the scan`)
    return undo()
  }
  if (leanDeg) {
    const fs = (await tryCall('reverse_body_describe', { body: name, edges: false, where: { kind: 'plane' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? []) ?? []
    const round_ = (await tryCall('reverse_body_describe', { body: name, edges: false }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? []).filter((f) => f.kind === 'cylinder') ?? []
    const walls = fs.filter((f) => Math.abs(f.normal?.[i]) < 0.02)
    // A round outline has no flat wall: its round ones leaned.
    if (!walls.length) walls.push(...round_)
    if (walls.length) await add({ ...draftFeature({ body: name, i, at: o, turn: 1, groups: [{ faces: walls, deg: leanDeg }] }), name: 'Shell draft' }, 'draft')
  }
  let roof = 'flat'
  if (!flat) {
    const inset = (k) => Math.min(6, ROOF_IN * (ends[k].hi - ends[k].lo))
    const box = { min: [0, 0, 0], max: [0, 0, 0] }
    for (const k of [m, n]) [box.min[k], box.max[k]] = [ends[k].lo + inset(k), ends[k].hi - inset(k)].map((v) => round(v))
    const from = open < 0 ? Math.min(...inner.map((f) => f.box.max[i])) : Math.max(...inner.map((f) => f.box.min[i]))
    ;[box.min[i], box.max[i]] = [round(from), round(top + 2 * up)].sort((a, b) => a - b)
    const r = await add({ kind: 'surface', name: 'Shell roof', region: { box, normal: { dir: unit(i, up), withinDeg: ROOF_DEG } }, fit: { robust: true, normal: unit(i, up) }, shape: 'freeform' }, 'roof')
    if (!r) return undo()
    if (!(await add({ kind: 'split', name: 'Shell top', body: name, tools: ['Shell roof'], keep: 'largest' }, 'roof cut'))) return undo()
    roof = 'freeform'
  }
  // Its edges rounded before it is hollowed: the shell gives the inside its own, a wall less. Not the rim's: the scan ends there.
  const atRim = (p) => Math.abs(p[i] - rim) < 0.2
  const found = await readRounds({ tryCall, body: name, skip: atRim })
  const of = (list) => list.filter((e) => !atRim(e.mid))
  const larger = (e) => Math.min(...[e.radius].flat()) > wall + PAST_WALL
  const rounds = await buildRounds({ tryCall, body: name, running: of(found.running).filter(larger), one: of(found.one).filter(larger), taken: new Set(made), log })
  made.push(...rounds.map((r) => r.feature))
  // The ribs, drawn past the walls and cut off in the middle of them, and put in once it is hollow. (Cut off at the
  // outside itself they would split its faces where they end.)
  const ribs = []
  for (const [k, rib] of shell.ribs.entries()) {
    const [sk, body] = [`Sketch rib ${k + 1}`, `Rib ${k + 1}`]
    const mark = made.length
    const lo = [0, 0, 0]
    const hi = [0, 0, 0]
    lo[i] = hi[i] = rib.from
    lo[rib.n] = round(rib.at - rib.t / 2)
    hi[rib.n] = round(rib.at + rib.t / 2)
    lo[rib.u] = rib.span[0] ?? round(ends[rib.u].lo - 1)
    hi[rib.u] = rib.span[1] ?? round(ends[rib.u].hi + 1)
    const to = round((rib.to ?? end) - rib.from)
    const built =
      (await add({ kind: 'sketch', name: sk, plane: { kind: 'world', axis: AXES[i], offset: rib.from }, sketch: { shapes: [{ kind: 'rectangle', from: lo, to: hi, world: true }] } })) &&
      (await add({ kind: 'extrude', name: body, sketchId: sk, regions: 'all', extent: { kind: 'distance', from: Math.min(0, to), to: Math.max(0, to) }, op: 'new' }))
    if (built) ribs.push({ body, from: rib.from })
    else {
      log(`A rib would not build: left out`)
      for (const feature of made.splice(mark).reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    }
    // Its sides leaned, about the level they were read at.
    if (built && rib.leanDeg) {
      const sides_ = ((await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'plane' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? []) ?? []).filter((f) => Math.abs(f.normal?.[rib.n]) > 0.99)
      if (sides_.length) await add({ ...draftFeature({ body, i, at: rib.level, turn: 1, groups: [{ faces: sides_, deg: rib.leanDeg }] }), name: `${body} draft` })
    }
  }
  // Bosses stand with the ribs: cut off with them, joined with them.
  for (const [k, b] of (shell.bosses ?? []).entries()) {
    const [sk, body] = [`Sketch boss ${k + 1}`, `Boss ${k + 1}`]
    const mark = made.length
    const center = [...b.at]
    center[i] = b.from
    const to = round((b.to ?? end) - b.from)
    const built =
      (await add({ kind: 'sketch', name: sk, plane: { kind: 'world', axis: AXES[i], offset: b.from }, sketch: { shapes: [{ kind: 'circle', center, world: true, radius: b.r }] } })) &&
      (await add({ kind: 'extrude', name: body, sketchId: sk, regions: 'all', extent: { kind: 'distance', from: Math.min(0, to), to: Math.max(0, to) }, op: 'new' }))
    if (built) ribs.push({ body, from: b.from })
    else {
      log(`A boss would not build: left out`)
      for (const feature of made.splice(mark).reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    }
    // Its round side leaned as the scan's cone leans, about the level its radius was read at.
    if (built && b.leanDeg) {
      const side = ((await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((x) => x.faceList ?? []) ?? []).filter((f) => f.kind === 'cylinder')
      if (side.length) await add({ ...draftFeature({ body, i, at: b.level, turn: 1, groups: [{ faces: side, deg: b.leanDeg }] }), name: `${body} draft` })
    }
  }
  if (ribs.length) {
    // One that stands at the rim, or within the half wall the middle leaves there, by the outside itself.
    const high = ribs.filter((r) => Math.abs(r.from - rim) > wall / 2 + 0.05)
    // By its id: by its name an offset kept beside its body is the body.
    const middle = high.length ? (await add({ kind: 'offsetBody', name: 'Shell middle', body: name, distance: -round(wall / 2, 100), keep: true }))?.json?.id : null
    // Each by itself: ribs that do not meet join into several bodies, of which one would be cut off and the rest lost.
    for (const r of ribs) {
      const core = middle && high.includes(r) ? middle : name
      if (!(await add({ kind: 'boolean', name: `${r.body} cut off`, op: 'intersect', body: r.body, tool: core, keep: core === name || r !== high.at(-1) }, 'ribs'))) return undo()
    }
  }
  const under = (await tryCall('reverse_body_describe', { body: name, edges: false, where: { kind: 'plane', between: [unit(i, open)], withinDeg: 1 } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? []).find((f) => Math.abs(f.centroid[i] - rim) < 0.05)
  if (!under || !(await add({ kind: 'shell', name: 'Shell', body: name, faces: [under.fingerprint ?? under.index], thickness: round(wall, 100) }, 'inside'))) return undo()
  const small = await buildRounds({ tryCall, body: name, running: of(found.running).filter((e) => !larger(e)), one: of(found.one).filter((e) => !larger(e)), taken: new Set(made), log })
  made.push(...small.map((r) => r.feature))
  rounds.push(...small)
  // An edge of the outside rounded by no more than the wall comes out sharp inside, where a moulding seldom is: the
  // inside's own rounds are read off the scan along the edges the hollow left, before the ribs run into them.
  const sharpIn = await readRounds({ tryCall, body: name, where: { madeBy: 'Shell' }, skip: atRim })
  const inside = await buildRounds({ tryCall, body: name, running: of(sharpIn.running), one: of(sharpIn.one), taken: new Set([...made, ...rounds.map((r) => r.feature)]), log: (m) => log(`Inside the hollow: ${m}`) })
  made.push(...inside.map((r) => r.feature))
  rounds.push(...inside)
  // The roof's sheet has done its work: hidden, it is not exported with the part.
  if (roof === 'freeform') await tryCall('reverse_body_set', { body: 'Shell roof', visible: false }, { quiet: true })
  if (ribs.length && !(await add({ kind: 'boolean', name: 'Ribs joined', op: 'join', body: name, tool: ribs.length > 1 ? ribs.map((r) => r.body) : ribs[0].body }, 'ribs'))) return undo()
  // Its pilot holes, drilled from the rim as deep as the scan shows them.
  for (const [k, b] of (shell.bosses ?? []).entries()) {
    if (!b.hole || !made.includes(`Boss ${k + 1}`)) continue
    const center = [...b.at]
    center[i] = b.from
    const to = round(b.hole.to - b.from)
    if (await add({ kind: 'sketch', name: `Sketch pilot ${k + 1}`, plane: { kind: 'world', axis: AXES[i], offset: b.from }, sketch: { shapes: [{ kind: 'circle', center, world: true, radius: b.hole.r }] } })) await add({ kind: 'extrude', name: `Pilot ${k + 1}`, sketchId: `Sketch pilot ${k + 1}`, regions: 'all', extent: { kind: 'distance', from: Math.min(0, to) - 0.5, to: Math.max(0, to) + (to < 0 ? 0.5 : 0) }, op: 'cut', target: name })
  }
  // The rounds at the ribs' and the bosses' feet, read off the scan.
  if (ribs.length) {
    const feet = await readRounds({ tryCall, body: name, where: { madeBy: 'Ribs joined' }, skip: atRim })
    const foot = await buildRounds({ tryCall, body: name, running: [], one: feet.one.filter((e) => e.radius < wall), taken: new Set([...made, ...rounds.map((r) => r.feature)]), log })
    made.push(...foot.map((r) => r.feature))
    rounds.push(...foot)
  }
  return {
    body: name,
    features: made,
    sketch,
    roof,
    rounds,
    ribs: shell.ribs.length,
    bosses: (shell.bosses ?? []).length,
    wall: round(wall, 100),
    // As leaningsolid.js has an outline: its outside, from the rim to a flat roof, for its numbers (shellParameters).
    ...(flat ? { roofAt: end, outside: { feature: name, lo: Math.min(rim, end), hi: Math.max(rim, end), o, sg, past: [0, 0], drafts: made.includes('Shell draft') ? [{ feature: 'Shell draft', deg: [leanDeg] }] : [] } } : {}),
  }
}

/**
 * The numbers of a shell to change on the results page: its wall (dimensions.js); under a flat roof with no ribs or bosses
 * reaching up to it, its two levels and its draft too, and those of what stands on the roof (leaningsolid.js: standing).
 */
export const shellParameters = (made, i = 2, standing = null) => {
  const more = made.outside && !made.ribs && !made.bosses ? leaningParameters({ i, items: [made.outside, ...(standing?.items ?? [])] }) : { parameters: [], updates: [] }
  return {
    parameters: [{ name: 'wall', expression: String(made.wall), comment: 'The wall of the moulded part, read off the scan between its inside and its outside' }, ...more.parameters],
    updates: [{ feature: 'Shell', set: { exprs: { thickness: 'wall' } } }, ...more.updates],
  }
}
