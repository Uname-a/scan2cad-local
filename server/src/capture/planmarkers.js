// SPDX-License-Identifier: AGPL-3.0-only
// Where the markers go, worked out before scanning (CAPTURE.md Y95): from the
// part's size or its CAD part, how many dots, how far apart, on what (the part
// itself, a mat it stands on, or a frame round it that turns with it) and
// where some must stand up. By the rules a finished scan's layout is checked
// by (layout.js, Y66), so that a layout made here passes that check:
//
// - a view wherever the scanner looks holds VIEW_DOTS dots facing it, as many
//   as a place found from nothing needs;
// - no group laid out as another, no dots in a row, none too close: laid out
//   unevenly, checked, and laid out again until nothing is found.
//
// On what:
// - A thin part's two sides are joined by its rim alone, along which either
//   slides, and dots on the one are never seen with dots on the other. A frame
//   round it, its walls standing up, is seen from both sides and turns over
//   with the part.
// - A small part would be covered by the dots it needs, or has no room for
//   them: a mat round it. Its two halves are then joined by shape.
// - Any other part: on itself, where a dot lies flat.
//
// A dot is read up to about 60° from facing the scanner. Looking at the sides
// of a tall part, the dots of a flat mat are past that, so some stand up.

import { readFaces } from '../measured.js'
import { Grid } from '../cloud/grid.js'
import { overSurface } from '../cloud/placeadded.js'
import { mark } from '../../public/i18n.js'
import { checkLayout } from './layout.js'

/** A view's reach (mm) and the dots it must hold: layout.js VIEW_REACH, track.js FIND_AGREE. */
const REACH = 100
const VIEW_DOTS = 5
/** The angle a dot is read to, as its cosine. */
const READ_TO = 0.5
/** A view reads the dots of two faces square to each other, from between them; not much past that. */
const TOGETHER = -0.1
/** Dots stand this far apart at least (mm), and their rims this far from an edge. */
const APART = 18
const EDGE = 1.5
/** Under this thickness (mm), or this share of its middle size, a part is thin. */
const THIN_MM = 10
const THIN_SHARE = 0.08
/** A part no longer than this (mm) is small; so is one whose dots would cover more than this share of it. */
const SMALL = 80
const COVERED = 0.04
/** The mat: from this far off the part to this far (mm); a part taller than this wants dots standing up on it. */
const MAT = [8, 75]
const TALL = 50
/** The frame round a thin part: its gap, how wide its bars are and how high (mm). */
const FRAME = { gap: 8, wide: 25, high: 25 }
/** A thin part longer than this (mm) has dots on itself too: its middle is out of the frame's reach. */
const WIDE = 150
/** Part sizes taken (mm). */
export const SIZES = [3, 5000]
/** Layouts tried for one with nothing to find; of many dots, whose check takes seconds, fewer. */
const TRIES = 12
const TRIES_MANY = 2
const MANY = 150
const VIEWS = 600
const PLACES = 2500
/** The most dots laid out one by one; a part wanting more is told how many. */
const MOST = 500
/** The pieces of a CAD part's edges drawn, at most. */
const MOST_EDGES = 6000
/** The surface a dot serves, mm²: with as many in every view. */
const EACH = (Math.PI * (0.95 * REACH) ** 2) / VIEW_DOTS

const r1 = (v) => Math.round(v * 10) / 10
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** A box's skin as triangles facing out, nine numbers each. */
export function boxSoup([x0, y0, z0], [x1, y1, z1]) {
  const c = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0]
  const quads = [
    [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)],
    [c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)],
    [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)],
    [c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)],
    [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)],
    [c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)],
  ]
  return quads.flatMap(([a, b, d, e]) => [...a, ...b, ...d, ...a, ...d, ...e])
}
/** The twelve edges of a box, six numbers each. */
export function boxEdges(lo, hi) {
  const out = []
  for (let a = 0; a < 3; a++) for (const u of [lo, hi]) for (const v of [lo, hi]) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3]
    const p = [0, 0, 0]
    p[b] = u[b]
    p[c] = v[c]
    const q = [...p]
    p[a] = lo[a]
    q[a] = hi[a]
    out.push(...p, ...q)
  }
  return out
}

/** A CAD part's edges to draw, the longest MOST_EDGES of its pieces. */
function drawnEdges(E) {
  const all = []
  for (let o = 0; o + 5 < E.length; o += 6) all.push([Math.hypot(E[o] - E[o + 3], E[o + 1] - E[o + 4], E[o + 2] - E[o + 5]), o])
  if (all.length > MOST_EDGES) all.sort((a, b) => b[0] - a[0])
  return all.slice(0, MOST_EDGES).flatMap(([, o]) => Array.from(E.subarray(o, o + 6)))
}

/** The box a flat list of points fills: [lo, hi]. */
function boxOf(P) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], P[i])
    hi[i % 3] = Math.max(hi[i % 3], P[i])
  }
  return [lo, hi]
}

/** The places of a surface a dot lies flat on, its rim clear of the edges: [{ p, n }], in no order. */
function flatPlaces(soup, markerSize, rand) {
  const s = overSurface(Float32Array.from(soup), 40_000)
  const r = markerSize / 2 + EDGE
  const grid = new Grid(s.P, s.n, r)
  const full = (s.n / s.area) * Math.PI * r * r
  const out = []
  // Where points are too few to tell, no dot fits anyway: a disc is the hundredth of a part 80 mm across.
  for (let i = 0; i < s.n && out.length < PLACES; i++) {
    const p = [s.P[3 * i], s.P[3 * i + 1], s.P[3 * i + 2]]
    const n = [s.N[3 * i], s.N[3 * i + 1], s.N[3 * i + 2]]
    const sides = [0, 0, 0, 0, 0, 0]
    let near = 0
    const u = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]]
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    grid.near(p[0], p[1], p[2], r, (j) => {
      if (n[0] * s.N[3 * j] + n[1] * s.N[3 * j + 1] + n[2] * s.N[3 * j + 2] < 0.97) return
      const d = [s.P[3 * j] - p[0], s.P[3 * j + 1] - p[1], s.P[3 * j + 2] - p[2]]
      if (Math.abs(dot(d, n)) > 0.3) return
      near++
      if (Math.hypot(...d) > 0.5 * r) sides[Math.floor(((Math.atan2(dot(d, v), dot(d, u)) / Math.PI + 1) * 3) % 6)]++
    })
    if (full >= 12 ? near >= 0.85 * full && sides.every((k) => k >= 0.4 * 0.125 * full) : near >= 0.6 * full) out.push({ p, n, rank: rand() })
  }
  return out.sort((a, b) => a.rank - b.rank)
}

/**
 * Dots laid on a surface (soups: what they may lie on) so that every view over it holds enough: [{ p, n }]. The place
 * that serves most views short of dots is taken each time, among some drawn at random, so that no two groups are alike.
 */
function lay(places, rand) {
  const views = places.slice(0, VIEWS).map((v) => ({ ...v, has: 0 }))
  const dots = []
  const serves = (d, v) => dist(d.p, v.p) <= 0.95 * REACH && dot(d.n, v.n) >= TOGETHER
  let left = views.length
  while (left > 0 && dots.length < MOST) {
    let best = null
    let most = 0
    for (let k = 0; k < 60; k++) {
      const c = places[Math.floor(rand() * places.length)]
      if (dots.some((d) => dist(d.p, c.p) < APART)) continue
      let n = 0
      for (const v of views) if (v.has < VIEW_DOTS && serves(c, v)) n++
      if (n > most) [best, most] = [c, n]
    }
    // No room for more: what is still short stays so, and is said.
    if (!best) break
    dots.push({ p: best.p, n: best.n })
    for (const v of views) if (serves(best, v) && ++v.has === VIEW_DOTS) left--
  }
  return { dots, short: left / Math.max(1, views.length) }
}

/** The layout with the fewest findings of some tried: { dots, findings, short }. */
function laidOut(soup, markerSize, stand = (d) => d) {
  let best = null
  for (let k = 0; k < TRIES; k++) {
    const rand = rng(17 + 31 * k)
    const places = flatPlaces(soup, markerSize, rand)
    if (!places.length) return { dots: [], findings: [], short: 1 }
    const { dots, short } = lay(places, rand)
    const up = dots.map(stand)
    const findings = up.length ? checkLayout(up.map((d) => ({ p: d.p, n: d.n })), { markerSize }).findings : []
    const worth = findings.length + 10 * short
    if (!best || worth < best.worth) best = { dots: up, findings, short, worth }
    if (!worth || (up.length > MANY && k + 1 >= TRIES_MANY)) break
  }
  return best
}

/** Whether a part of this size is thin, small, or neither: 'frame', 'mat' or 'part'. */
export function carrierFor([a, b, c]) {
  const [low, mid, long] = [a, b, c].sort((x, y) => x - y)
  if (low < THIN_MM || low < THIN_SHARE * mid) return 'frame'
  return long <= SMALL ? 'mat' : 'part'
}

/**
 * The markers laid out for a part: size [length, width, height] in mm as it lies, or faces (its CAD part's faces.bin,
 * in its own axes). Returns { on: 'part' | 'mat' | 'frame', size, dots: [{ p, n, up }], apart (the middle distance to
 * the nearest other, mm), many (how many a part too large to lay out one by one wants, its dots then empty), short (the share of views with too few), findings (how many the check of Y66 has left),
 * edges (the part's, six numbers each), frame (the frame's, or null), markerMm }. up: one that stands up.
 */
export function planMarkers({ size = null, faces = null, markerSize = 6 }) {
  let soup
  let edges
  if (faces) {
    const part = readFaces(faces)
    soup = part.soup
    edges = drawnEdges(part.edges ?? [])
  } else {
    if (!Array.isArray(size) || size.length !== 3 || size.some((v) => !(Number(v) >= SIZES[0] && Number(v) <= SIZES[1]))) throw Object.assign(new Error(`The part's length, width and height, ${SIZES[0]} to ${SIZES[1]} mm each.`), { status: 400 })
    const hi = size.map(Number)
    soup = boxSoup([0, 0, 0], hi)
    edges = boxEdges([0, 0, 0], hi)
  }
  const [lo, hi] = boxOf(soup)
  const dims = hi.map((v, a) => v - lo[a])
  let on = carrierFor(dims)
  let got = null
  let frame = null
  const area = overSurface(Float32Array.from(soup), 100).area
  if (on !== 'mat' && area / EACH > 0.8 * MOST) {
    return { on, size: dims.map(r1), dots: [], many: Math.round(area / EACH / 50) * 50, apart: r1(0.7 * Math.sqrt(EACH)), short: 0, findings: 0, edges: edges.map(r1), frame: null, markerMm: markerSize }
  }
  if (on === 'part') {
    got = laidOut(soup, markerSize)
    // No room for them, or too much of it under them: round it instead.
    if (got.short > 0.25 || got.dots.length * Math.PI * (markerSize / 2) ** 2 > COVERED * area) on = 'mat'
  }
  if (on === 'mat') {
    // The part stands on its lowest side, the table round it. Laid out as a ring of four strips.
    const [a, b] = MAT
    const z = lo[2]
    const flat = (x0, y0, x1, y1) => boxSoup([x0, y0, z], [x1, y1, z]).slice(0, 18)
    const ring = [
      ...flat(lo[0] - b, lo[1] - b, hi[0] + b, lo[1] - a),
      ...flat(lo[0] - b, hi[1] + a, hi[0] + b, hi[1] + b),
      ...flat(lo[0] - b, lo[1] - a, lo[0] - a, hi[1] + a),
      ...flat(hi[0] + a, lo[1] - a, hi[0] + b, hi[1] + a),
    ]
    // Every third stands up beside a tall part, half as high as it, facing away from it as well as up.
    const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]
    let k = 0
    const stand = (d) => {
      if (dims[2] <= TALL || k++ % 3) return d
      const w = [d.p[0] - mid[0], d.p[1] - mid[1]]
      const l = Math.hypot(...w) || 1
      return { p: [d.p[0], d.p[1], z + dims[2] / 2], n: [(w[0] / l) * Math.SQRT1_2, (w[1] / l) * Math.SQRT1_2, Math.SQRT1_2], up: true }
    }
    got = laidOut(ring, markerSize, (d) => stand(d))
  }
  if (on === 'frame') {
    // The bars stand up along the part's thinnest way, their walls seen from both of its sides.
    const t = dims.indexOf(Math.min(...dims))
    const mid = (lo[t] + hi[t]) / 2
    const bars = []
    const [u, v] = [(t + 1) % 3, (t + 2) % 3]
    const { gap, wide, high } = FRAME
    const bar = (u0, u1, v0, v1) => {
      const [p, q] = [[0, 0, 0], [0, 0, 0]]
      ;[p[u], q[u], p[v], q[v], p[t], q[t]] = [u0, u1, v0, v1, mid - high / 2, mid + high / 2]
      bars.push([p, q])
    }
    bar(lo[u] - gap - wide, hi[u] + gap + wide, lo[v] - gap - wide, lo[v] - gap)
    bar(lo[u] - gap - wide, hi[u] + gap + wide, hi[v] + gap, hi[v] + gap + wide)
    bar(lo[u] - gap - wide, lo[u] - gap, lo[v] - gap, hi[v] + gap)
    bar(hi[u] + gap, hi[u] + gap + wide, lo[v] - gap, hi[v] + gap)
    frame = bars.flatMap(([p, q]) => boxEdges(p, q))
    const skin = bars.flatMap(([p, q]) => boxSoup(p, q))
    got = laidOut(Math.max(...dims) > WIDE ? [...skin, ...soup] : skin, markerSize, (d) => (Math.abs(d.n[t]) < READ_TO ? { ...d, up: true } : d))
  }
  const near = got.dots.map((d) => got.dots.reduce((m, e) => (e === d ? m : Math.min(m, dist(d.p, e.p))), Infinity)).sort((x, y) => x - y)
  return {
    on,
    size: dims.map(r1),
    dots: got.dots.map((d) => ({ p: d.p.map(r1), n: d.n.map((x) => Math.round(x * 100) / 100), up: Boolean(d.up) })),
    apart: near.length > 1 ? r1(near[near.length >> 1]) : null,
    short: Math.round(got.short * 100) / 100,
    findings: got.findings.length,
    edges: edges.map(r1),
    frame: frame?.map(r1) ?? null,
    markerMm: markerSize,
  }
}

/** The answer in words, for the page: [{ key, vars }]. */
export function planSay(r) {
  if (r.many) return [{ key: mark('A large part: about {n} dots, {mm} mm from one to the next and never in rows, too many to lay out here one by one. Wherever the scanner looks, five of them in view.'), vars: { n: r.many, mm: Math.round(r.apart) } }]
  const n = r.dots.length
  const up = r.dots.filter((d) => d.up).length
  const out = []
  if (r.on === 'part') out.push({ key: mark('On the part itself: {n} dots, about {mm} mm from one to the next, where it is flat and clear of the edges.'), vars: { n, mm: Math.round(r.apart) } })
  if (r.on === 'mat') {
    out.push({ key: mark('On a mat round the part, not on it: {n} dots, about {mm} mm from one to the next. The part must not move on the mat. Turned over, it is scanned again as a second scan, and the two are joined by their shape.'), vars: { n, mm: Math.round(r.apart) } })
    if (up) out.push({ key: mark('{up} of them stand up on blocks, about half as high as the part: from the side, dots lying flat are seen too steeply to be read.'), vars: { up } })
  }
  if (r.on === 'frame') out.push({ key: mark('On a frame round the part, fixed to it: {n} dots, {up} of them on its standing sides. The part is thin: its two sides share only the rim, so what is seen from both sides must hold them together. Turn the frame over with the part.'), vars: { n, up } })
  if (r.short > 0) out.push({ key: mark('Over {pct} % of it a view holds fewer than five dots: there is no room for more. Pass slowly there, from a side with more dots in view.'), vars: { pct: Math.max(1, Math.round(100 * r.short)) } })
  out.push(r.findings ? { key: mark('Checked as a scan’s own markers are: {n} places are not ideal, so stick a further dot unevenly near any row or group that looks like another.'), vars: { n: r.findings } } : { key: mark('Uneven on purpose, and checked as a scan’s own markers are: no row, and no group laid out like another. A dot need only be near its place.'), vars: {} })
  return out
}
