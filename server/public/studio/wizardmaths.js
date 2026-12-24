// SPDX-License-Identifier: AGPL-3.0-only
// The wizards without the page (PARITY.md X16): from regions of the scan to the
// numbers of a sketch and a feature. Which way walls are pulled, where they end,
// which of a cut's chains they stand on and which side of it is solid; the axis
// of turned faces, and the half profile closed on it. Places and directions in
// the part's axes, mm; [u, v] on a plane as its frame has them.

import { cross, dot, pulledAlong, turnedAbout, unit } from './surfit.js'
import { piecePlaces } from './cutmaths.js'

const DEG = Math.PI / 180
/** A direction nearer a coordinate axis than this is that axis: as the part stands, its faces were meant square. */
const SQUARE_DEG = 0.3
/** An axis is a coordinate axis where it also passes the origin so near, mm. */
const THROUGH_MM = 0.05
/** A face square to a direction looks along it within so much. */
const CAP_DEG = 3

export const angleBetween = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) / DEG

/** The coordinate axis a direction is, and how far off it lies: { axis: 0 | 1 | 2 | null, dir, off }. The direction turned to run up its largest axis unless keep. */
export function squared(dir, keep = false) {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(dir[i]) > Math.abs(dir[m]) ? i : m), 0)
  const s = keep || dir[k] > 0 ? 1 : -1
  const d = dir.map((v) => v * s)
  const e = [0, 0, 0]
  e[k] = Math.sign(d[k])
  const off = angleBetween(d, e)
  return off < SQUARE_DEG ? { axis: k, dir: e, off } : { axis: null, dir: d, off }
}

/** The middle of the places at one end: their heights sorted, the outermost hundredth left out as noise. */
function endsAlong(P, dir) {
  const h = new Float64Array(P.length / 3)
  for (let i = 0; i < h.length; i++) h[i] = P[3 * i] * dir[0] + P[3 * i + 1] * dir[1] + P[3 * i + 2] * dir[2]
  h.sort()
  const at = (q) => h[Math.min(h.length - 1, Math.max(0, Math.round(q * (h.length - 1))))]
  return { lo: at(0.002), hi: at(0.998) }
}

/**
 * What is to be pulled, from the regions chosen: { kind: 'top' | 'walls', dir, axis, off, draftDeg, top } or { why }.
 * chosen: regions as they lie (regions.js lying); N: normals over them. One flat face, or flat faces that all look the
 * same way or back, is a top; else they are walls.
 */
export function pullOf(chosen, N) {
  const flats = chosen.filter((r) => r.kind === 'flat')
  if (flats.length === chosen.length && flats.length) {
    const top = [...flats].sort((a, b) => b.area - a.area)[0]
    if (flats.every((r) => Math.abs(dot(r.normal, top.normal)) > Math.cos(CAP_DEG * DEG))) return { kind: 'top', ...squared(top.normal, true), draftDeg: 0, top }
  }
  if (chosen.length === 1 && chosen[0].kind === 'round') return { kind: 'walls', ...squared(chosen[0].axis), draftDeg: 0 }
  if (chosen.length === 1 && chosen[0].kind === 'pulled') return { kind: 'walls', ...squared(chosen[0].dir), draftDeg: chosen[0].draftDeg ?? 0 }
  const got = pulledAlong(N)
  if (!got || got.off > 4) return { why: 'ways' }
  return { kind: 'walls', ...squared(got.dir), draftDeg: got.draftDeg, off: got.off }
}

/** The regions beside a flat face that stand on it: walls for the wizard where the top was chosen. */
export function wallsBeside(top, dir, regionOf) {
  const wall = (r) => r && r.id !== top.id && (r.kind === 'flat' ? Math.abs(dot(r.normal, dir)) < 0.35 : ['round', 'cone', 'pulled', 'turned'].includes(r.kind) && !(r.kind === 'round' && Math.abs(dot(r.axis, dir)) < 0.35))
  const out = new Map()
  for (const m of top.near) {
    const r = regionOf(m.id)
    if (wall(r)) out.set(r.id, r)
    // A round or a chamfer between the face and its wall: the wall is what lies beyond it.
    else if (r && !(r.kind === 'flat' && Math.abs(dot(r.normal, dir)) > 0.95)) for (const n of r.near) if (wall(regionOf(n.id))) out.set(n.id, regionOf(n.id))
  }
  return [...out.values()]
}

/** Most of a top's outline stands on walls that go down at least so far: this share of it. */
const MOST_OF_IT = 0.75
/** What stands less than this share of the tallest wall is a strip along an edge, not a wall. */
const STRIP = 0.15
/** Shallower than the deepest wall by more than this share: another step's wall is among them. */
const STEP = 0.25
/**
 * How a face's own walls stand to it (at: its height; walls: [{ lo, hi, area }], each wall's heights): { basin: true }
 * where they rise from it, a pocket's floor, else { floor }: the height the face's own step ends at where a few of the walls
 * go on to the next one, or null where they end together.
 */
export function standing(walls, at) {
  const tall = Math.max(...walls.map((w) => w.hi - w.lo))
  const wide = walls
    .filter((w) => w.hi - w.lo >= STRIP * tall)
    .map((w) => ({ lo: w.lo, width: w.area / Math.max(w.hi - w.lo, 0.1), rises: w.hi - at > at - w.lo }))
    .sort((a, b) => a.lo - b.lo)
  const sum = (list) => list.reduce((s, w) => s + w.width, 0)
  if (sum(wide.filter((w) => w.rises)) > sum(wide) / 2) return { basin: true, floor: null }
  const deepest = wide[0].lo
  let so = 0
  const most = wide.find((w) => (so += w.width) >= MOST_OF_IT * sum(wide)) ?? wide.at(-1)
  const step = STEP * (at - deepest)
  if (most.lo - deepest < step) return { basin: false, floor: null }
  return { basin: false, floor: Math.min(...wide.filter((w) => w.lo > most.lo - step / 2).map((w) => w.lo)) }
}

/**
 * Where walls begin and end along dir: { lo, hi, loOn, hiOn (the flat region that ends them there, or null) }. top: the
 * height of the face chosen, above which no wall counts; floor: where its walls end (standing). caps: flat regions as they lie; reach: how far off its end a
 * cap may lie, for the round between.
 */
export function endsOf(P, dir, caps, { top = null, floor = null, reach = 1 } = {}) {
  let { lo, hi } = endsAlong(P, dir)
  if (floor !== null) lo = floor
  const high = (r) => dot(r.at, dir)
  if (top) hi = high(top)
  const near = (at, way) =>
    caps
      .filter((r) => dot(r.normal, dir) * way > Math.cos(CAP_DEG * DEG) && Math.abs(high(r) - at) < reach)
      .sort((a, b) => Math.abs(high(a) - at) - reach * Math.min(1, a.area / 1e4) - (Math.abs(high(b) - at) - reach * Math.min(1, b.area / 1e4)))[0] ?? null
  const hiOn = top ?? near(hi, 1) ?? near(hi, -1)
  const loOn = near(lo, -1) ?? near(lo, 1)
  return { lo: loOn ? high(loOn) : lo, hi: hiOn ? high(hiOn) : hi, loOn, hiOn }
}

/** A cut goes on by this where it opens, mm: ending on the face itself it could leave a skin as thin as the scan's noise. */
export const OPENS_MM = 1
/** How far past each end of its walls a cut goes, [low, high]: on where a face ends them that looks away from it, or where nothing was seen but the scan ends there too, or
 * (rims) where every face beside the walls is met over an outer edge, as round a hole across a shaft. */
export function opensAt({ lo, hi, loOn, hiOn }, dir, bounds, rims = false) {
  const corners = Array.from({ length: 8 }, (_, k) => dot([0, 1, 2].map((i) => ((k >> i) & 1 ? bounds.max[i] : bounds.min[i])), dir))
  const opens = (on, way, gap) => (on ? dot(on.normal, dir) * way > 0 : rims || gap < OPENS_MM)
  return [opens(loOn, -1, lo - Math.min(...corners)), opens(hiOn, 1, Math.max(...corners) - hi)].map((yes) => (yes ? OPENS_MM : 0))
}

/** Whether walls meet all that is beside them over outer edges: a hole open at both ends, with no floor. */
export function allRims(walls) {
  const own = new Set(walls.map((r) => r.id))
  const edges = walls.flatMap((r) => r.near.filter((m) => !own.has(m.id) && Math.abs(m.angleDeg) > 20))
  return edges.length > 0 && edges.every((m) => m.angleDeg > 0)
}

const flat = (f, p) => {
  const w = p.map((v, i) => v - f.origin[i])
  return [dot(w, f.basisU), dot(w, f.basisV)]
}
/** A chain's pieces as one run of points on its sheet. */
export const chainPoints = (c) => (c.pieces ?? []).flatMap((p) => piecePlaces(p).flat())
function offRun(pts, q) {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    const d = [b[0] - a[0], b[1] - a[1]]
    const l = d[0] ** 2 + d[1] ** 2
    const k = l ? Math.min(1, Math.max(0, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l)) : 0
    const e = Math.hypot(a[0] + k * d[0] - q[0], a[1] + k * d[1] - q[1])
    if (e < best) best = e
  }
  return best
}
export function insideRun(pts, q) {
  let on = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]]
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on
  }
  return on
}

/**
 * The chains of a cut that walls stand on: [{ chain, pts, out (the walls look out of it), seat: a place on it, solid: a
 * place just on the side where the scan's material is }]. P, N: places over the walls; f: the cut's frame; at: its height
 * along the frame's normal; band: how far off it a place may lie; tol: how far off the chain.
 */
export function chainsUnder(chains, P, N, f, { at = 0, band, tol }) {
  const runs = chains.map((chain) => ({ chain, pts: chainPoints(chain), hits: [] })).filter((c) => c.pts.length > 2)
  for (let i = 0; i < P.length; i += 3) {
    const p = [P[i], P[i + 1], P[i + 2]]
    const h = dot(p.map((v, k) => v - f.origin[k]), f.normal) - at
    if (Math.abs(h) > band) continue
    const q = flat(f, p)
    const n = [N[i] * f.basisU[0] + N[i + 1] * f.basisU[1] + N[i + 2] * f.basisU[2], N[i] * f.basisV[0] + N[i + 1] * f.basisV[1] + N[i + 2] * f.basisV[2]]
    const l = Math.hypot(...n)
    if (l < 0.5) continue
    let best = null
    for (const c of runs) {
      const off = offRun(c.pts, q)
      if (off < tol && (!best || off < best.off)) best = { c, off }
    }
    if (best) best.c.hits.push({ q, n: n.map((v) => v / l) })
  }
  const step = Math.max(2 * tol, 0.2)
  return runs
    .filter((c) => c.hits.length > 1)
    .map(({ chain, pts, hits }) => {
      const out = hits.reduce((s, { q, n }) => s + (insideRun(pts, [q[0] - step * n[0], q[1] - step * n[1]]) ? 1 : 0) - (insideRun(pts, [q[0] + step * n[0], q[1] + step * n[1]]) ? 1 : 0), 0) >= 0
      const h = hits[Math.floor(hits.length / 2)]
      const side = (s) => [h.q[0] + s * step * h.n[0], h.q[1] + s * step * h.n[1]]
      return { chain, pts, out, hits: hits.length, seat: h.q, solid: side(-1), hollow: side(1) }
    })
}

/** Of several cuts the cleanest: every chain that counts closed, and the fewest pieces; the middle one where they are alike. cuts: [{ at, under: chainsUnder(…) }]. */
export function cleanest(cuts) {
  const mid = (cuts.length - 1) / 2
  const cost = (c, i) => {
    if (!c.under.length) return Infinity
    return c.under.reduce((s, x) => s + (x.chain.closed ? 0 : 1000) + x.chain.pieces.length, 0) + 0.1 * Math.abs(i - mid)
  }
  return cuts.map((c, i) => ({ c, k: cost(c, i) })).sort((a, b) => a.k - b.k).filter((x) => x.k < Infinity)[0]?.c ?? null
}

/** The taper as the engine takes it, positive where the profile grows smaller along dir; 0 for walls that stand straight. N: the walls' normals; out: they look out of the profile. */
export function taperOf(draftDeg, N, dir, out) {
  if (!(draftDeg > 0.25)) return 0
  let s = 0
  for (let i = 0; i < N.length; i += 3) s += N[i] * dir[0] + N[i + 1] * dir[1] + N[i + 2] * dir[2]
  return Math.round((s > 0 ? 1 : -1) * (out ? 1 : -1) * draftDeg * 100) / 100
}

// ---- turned

/** The axis of turned regions: { at, dir, axis (0, 1, 2 or null: a coordinate axis through the origin), off, pitch } or { why }. */
export function axisFor(chosen, P, N) {
  const one = chosen.length === 1 && chosen[0].axis ? { at: chosen[0].at, axis: chosen[0].axis, off: 0, pitch: 0 } : turnedAbout(P, N)
  if (!one || !(one.off < 5)) return { why: 'axis' }
  const { axis, dir } = squared(one.axis)
  // The place on it nearest the origin.
  const k = dot(one.at, dir)
  const foot = one.at.map((v, i) => v - k * dir[i])
  return { at: foot, dir, axis: axis !== null && Math.hypot(...foot) < THROUGH_MM ? axis : null, off: one.off, pitch: one.pitch }
}
/**
 * The chains of a half cut through the axis that turned walls stand on, a hole across the axis left out: [{ chain,
 * seat, pieces, hits (how many of the places) }]. places: the walls' own [radius, height] on the sheet; box: { min, max } on it.
 */
export function turnedUnder(chains, places, { min, max }, tol) {
  const inside = ([u, v]) => u >= min[0] && u <= max[0] && v >= min[1] && v <= max[1]
  const runs = chains.map((chain) => ({ chain, pts: chainPoints(chain), hits: [] })).filter((c) => c.pts.some(inside))
  for (const q of places) {
    let best = null
    for (const c of runs) {
      const off = offRun(c.pts, q)
      if (off < tol && (!best || off < best.off)) best = { c, off }
    }
    if (best) best.c.hits.push(q)
  }
  return runs
    .filter((c) => c.hits.length > Math.max(1, 0.01 * places.length))
    .map(({ chain, hits }) => {
      const pieces = chain.pieces.filter((p) => piecePlaces(p).flat().some(inside)).length
      return { chain, seat: hits[Math.floor(hits.length / 2)], pieces, hits: hits.length }
    })
}
/** Whether turned walls look away from their axis, as a shaft's do, and not to it, as a bore's. */
export function looksOut(P, N, { at, dir }) {
  let s = 0
  for (let i = 0; i < P.length; i += 3) {
    const w = [P[i] - at[0], P[i + 1] - at[1], P[i + 2] - at[2]]
    const k = dot(w, dir)
    const r = w.map((v, j) => v - k * dir[j])
    const l = Math.hypot(...r)
    if (l > 1e-6) s += (r[0] * N[i] + r[1] * N[i + 1] + r[2] * N[i + 2]) / l
  }
  return s > 0
}

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
/** Directions this near are one, cosine: 15°. */
const ONE_WAY = Math.cos(15 * DEG)
/**
 * The lines that join two loose ends over what was not scanned. An end is [u, v] and, where its piece's way on is known,
 * [u, v, du, dv]: two walls that run on side by side go as far as the longer one and are joined square there, two that
 * would meet meet, and else the join is straight.
 */
export function joined(a, b) {
  const w = [b[0] - a[0], b[1] - a[1]]
  const l = Math.hypot(...w)
  const [p, q] = [a.slice(0, 2), b.slice(0, 2)]
  const straight = [{ a: p, b: q }]
  if (a.length < 4 || b.length < 4 || l < 1e-9) return straight
  const [da, db] = [a.slice(2), b.slice(2)]
  let c = null
  if (da[0] * db[0] + da[1] * db[1] > ONE_WAY) {
    const s = w[0] * da[0] + w[1] * da[1]
    c = s > 0 ? [a[0] + s * da[0], a[1] + s * da[1]] : [b[0] - s * db[0], b[1] - s * db[1]]
  } else {
    const k = da[0] * db[1] - da[1] * db[0]
    const s = (w[0] * db[1] - w[1] * db[0]) / k
    const t = (w[0] * da[1] - w[1] * da[0]) / k
    if (Math.abs(k) > 0.05 && s > 0 && t > 0 && s + t < 2 * l) c = [a[0] + s * da[0], a[1] + s * da[1]]
  }
  return !c || far(c, p) < 0.02 || far(c, q) < 0.02 ? straight : [{ a: p, b: c }, { a: c, b: q }]
}
/** Two runs made one by a line over the shortest gap between them, till one is left: { run, lines }. */
function oneRun(ends) {
  const runs = ends.map(([a, b]) => [a, b])
  const lines = []
  while (runs.length > 1) {
    let best = null
    for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) for (const m of [0, 1]) for (const n of [0, 1]) if (!best || far(runs[i][m], runs[j][n]) < best.d) best = { i, j, m, n, d: far(runs[i][m], runs[j][n]) }
    const { i, j, m, n } = best
    lines.push(...joined(runs[i][m], runs[j][n]))
    runs[i] = [runs[i][1 - m], runs[j][1 - n]]
    runs.splice(j, 1)
  }
  return { run: runs[0], lines }
}
const total = (lines) => lines.reduce((s, l) => s + far(l.a, l.b), 0)

/**
 * Open runs of an outline closed over what was not scanned (a part's underside): { lines, gap (their
 * length) }, the shortest first. ends: the open runs' ends [[a, b], …] on the sheet. A run whose own ends are the
 * nearest to each other is closed by itself, so of several outlines each keeps its own.
 */
export function bridged(ends) {
  const lines = []
  let left = ends
  while (left.length) {
    const own = left.map(([a, b]) => far(a, b))
    const i = left.findIndex(([a, b], k) => left.every((r, m) => m === k || r.every((p) => far(p, a) >= own[k] && far(p, b) >= own[k])))
    if (i < 0) {
      const { run, lines: joins } = oneRun(left)
      lines.push(...joins, ...joined(...run))
      break
    }
    lines.push(...joined(...left[i]))
    left = left.filter((_, k) => k !== i)
  }
  return { lines, gap: total(lines) }
}

/**
 * The half profile closed: on the axis (u 0), or a hollow part's off it: { lines, gap (the length of those over what was
 * not scanned) }. ends: the open runs' ends [[a, b], …] on the sheet, a closed run in none. tol: an end so near the
 * axis is on it; cut: what is taken out goes to the axis always; corners: the outline's own, which say whether it is a
 * hollow part's or a mere wall; grow: how far a cut goes on past its lower and its upper end.
 */
export function closedOnAxis(ends, tol = 0.05, { cut = false, corners = [], grow = [0, 0] } = {}) {
  if (!ends.length) return { lines: [], gap: 0 }
  const { run, lines: joins } = oneRun(ends)
  const [a, b] = run
  const l = far(a, b)
  const beside = (p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l
  if (!cut && l < Math.abs(a[0]) + Math.abs(b[0]) && corners.some((p) => beside(p) > 0.1 * l)) {
    const lines = [...joins, ...joined(a, b)]
    return { lines, gap: total(lines) }
  }
  const foot = (p) => [0, p[1]]
  const lines = [...joins, ...[a, b].filter((p) => Math.abs(p[0]) > tol).map((p) => ({ a: p.slice(0, 2), b: foot(p) }))]
  const gap = total(lines)
  const [down, up] = a[1] < b[1] ? [a, b] : [b, a]
  const on = (p, by) => {
    const line = by && lines.find((l) => l.a[0] === p[0] && l.a[1] === p[1] && l.b[0] === 0)
    if (!line) return foot(p)
    line.a = [p[0], p[1] + by]
    line.b = [0, p[1] + by]
    lines.push({ a: p.slice(0, 2), b: line.a })
    return line.b
  }
  const [low, high] = [on(down, -grow[0]), on(up, grow[1])]
  const feet = down === a ? { a: low, b: high } : { a: high, b: low }
  return { lines: [...lines, { ...feet, axis: true }], gap }
}

/** A direction square to another, for a plane through an axis. */
export const besides = (d) => unit(cross(Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], d))

/** Stations along an axis: n heights from one end to the other, a little inside each. */
export const stationsOf = (lo, hi, n, inset = 0.02) => Array.from({ length: n }, (_, i) => Math.round((lo + (hi - lo) * (inset + ((1 - 2 * inset) * i) / (n - 1))) * 1000) / 1000)
