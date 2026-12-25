// SPDX-License-Identifier: AGPL-3.0-only
// The scan against a shape that is still being dragged (PARITY.md X29): what the
// light ghost stands for as signed distances, so that every point of the scan
// is read again at each step of the drag, without the engine. Positive outside
// the shape, negative in it, as the part's own readings are.
//
// A prism (an extrude) or a turned outline (a revolve) is read once a drag on
// its outline, which does not change, and then only on how far it goes; the
// part and it are joined, cut or crossed by the lesser or the greater of the
// two distances. A round is read in the plane square to its edge: past the arc
// the faces go on flat, so what the part had there before does not matter.
// Plain functions, for the worker (live.worker.js) and the tests.

import { colourOf } from '../deviation.js'
import { rmsReach } from '../mesh/signed.js'

/** Past this there is no reading, as with the part's own (mesh/signed.js), mm. */
export const REACH = 2
/** The histogram's bars, over the colours' range and one more at each end for all beyond. */
export const BARS = 40

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const n = Math.hypot(...a)
  return a.map((x) => x / n)
}

/** Two readings of the part no further apart are of the same face, mm: its triangles stray from its round faces by less. */
const SAME = 0.05

/** Two directions square to one and to each other. */
function across(n) {
  const u = unit(cross(Math.abs(n[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0], n))
  return [u, cross(n, u)]
}

/** Signed distances of places (x, y side by side) to closed outlines, runs of [x, y]: negative within, holes and all. */
export function outlineField(places, runs) {
  const segments = Float64Array.from(runs.flatMap((r) => r.slice(1).flatMap((q, i) => [...r[i], ...q])))
  const n = places.length / 2
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = places[2 * i]
    const y = places[2 * i + 1]
    let best = Infinity
    let within = false
    for (let o = 0; o < segments.length; o += 4) {
      const ax = segments[o]
      const ay = segments[o + 1]
      const dx = segments[o + 2] - ax
      const dy = segments[o + 3] - ay
      const long = dx * dx + dy * dy
      const s = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0
      const ex = x - ax - s * dx
      const ey = y - ay - s * dy
      const d = ex * ex + ey * ey
      if (d < best) best = d
      if (ay > y !== ay + dy > y && x < ax + (dx * (y - ay)) / dy) within = !within
    }
    out[i] = within ? -Math.sqrt(best) : Math.sqrt(best)
  }
  return out
}

/** Two bounds together: how far outside the corner of both, or how deep within the nearer. */
const both = (a, b) => (a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b))

/**
 * An extrude: { at (a place in the outline's plane), dir (the way it goes), rim (runs of places) }. 
 * Answers d({ from, to }) → a distance for every point. An end that lies in a face of the part (a boss's foot, a pocket's
 * mouth) is no surface once the two are one, so it does not count there: p, the part's own reading, says where it does.
 */
function prism(P, { at, dir, rim }) {
  const [u, v] = across(dir)
  const flat = (p) => [dot(sub(p, at), u), dot(sub(p, at), v)]
  const n = P.length / 3
  const uv = new Float32Array(2 * n)
  const z = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const q = [P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]]
    uv[2 * i] = dot(q, u)
    uv[2 * i + 1] = dot(q, v)
    z[i] = dot(q, dir)
  }
  const side = outlineField(uv, rim.map((r) => r.map(flat)))
  return ({ from, to }) => {
    return (i, p, op) => {
      const ends = [from - z[i], z[i] - to].filter((e) => op === 'new' || !(Math.abs(e) < REACH && Math.abs(p - (op === 'cut' ? e : -e)) < SAME))
      return both(side[i], Math.max(-Infinity, ...ends))
    }
  }
}

/** A revolve: { centre, axis, start (a place on the outline, where its angle is 0), rim }. Answers d(deg). */
function turned(P, { centre, axis, start, rim }) {
  const from = sub(start, centre)
  const e = unit(sub(from, axis.map((x) => x * dot(from, axis))))
  const f = cross(axis, e)
  const n = P.length / 3
  const rz = new Float32Array(2 * n)
  const turn = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const q = [P[3 * i] - centre[0], P[3 * i + 1] - centre[1], P[3 * i + 2] - centre[2]]
    const [x, y] = [dot(q, e), dot(q, f)]
    rz[2 * i] = Math.hypot(x, y)
    rz[2 * i + 1] = dot(q, axis)
    turn[i] = Math.atan2(y, x)
  }
  const side = outlineField(rz, rim.map((r) => r.map((p) => [dot(sub(p, centre), e), dot(sub(p, centre), axis)])))
  return ({ deg }) => {
    if (deg >= 360) return (i) => side[i]
    const half = (deg * Math.PI) / 360
    return (i) => {
      // How far past the nearer of its two ends, as an angle, and so across.
      let off = Math.abs(turn[i] - half)
      if (off > Math.PI) off = 2 * Math.PI - off
      const by = off - half
      return both(side[i], rz[2 * i] * Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, by))))
    }
  }
}

/** Where an edge's pieces meet, a point past the end of both is taken by the nearer up to this, mm: outside a bend there is a gap. */
const JOINT = 0.5

/** A point beside an edge rounded at a radius: s, t how far along its two faces it lies, m, o how far off them. */
function besideRound({ half, out }, radius, s, t, m, o) {
  const back = radius / Math.tan(half)
  // Past the arc's end on a face, that face.
  if (s >= back || t >= back) return s >= back && (t < back || Math.abs(m) < Math.abs(o)) ? m : o
  // How far off the round's middle, by how far off each face's line through it: the two lines lie at the edge's angle.
  const [p, q] = [m + out * radius, o + out * radius]
  const c = Math.cos(2 * half)
  return out * (Math.sqrt(Math.max(0, (p * p + q * q + 2 * c * p * q) / Math.max(1e-9, 1 - c * c))) - radius)
}

/**
 * Rounds along edges: strips, a list of { a, b (a straight piece's ends), sides: [s, t] (square to it, into its two faces),
 * normals: [m, n] (theirs, out of the part) }. Answers d({ radius, was: the one the edge has in the part, 0 where it is sharp }):
 * NaN where a point is beside none of them, or nearer to something else of the part.
 */
function rounds(P, strips) {
  const n = P.length / 3
  // For each point the piece it lies beside, and where in the plane square to it: along each face, and off each.
  const beside = new Int32Array(n).fill(-1)
  const at = new Float32Array(4 * n)
  const ends = new Map()
  const name = (p) => p.map((x) => Math.round(x * 1e3)).join()
  for (const { a, b } of strips) for (const p of [a, b]) ends.set(name(p), (ends.get(name(p)) ?? 0) + 1)
  const slack = (p) => (ends.get(name(p)) > 1 ? JOINT : 1e-6)
  const made = strips.map(({ a, b, sides: [s, t], normals: [m, o] }) => {
    const along = sub(b, a)
    const long = Math.hypot(...along)
    const half = Math.acos(Math.max(-1, Math.min(1, dot(s, t)))) / 2
    // An outer edge's faces fall away from each other's.
    return { a, dir: along.map((x) => x / long), long, before: slack(a), after: slack(b), s, t, m, o, half, out: dot(m, t) < 0 ? 1 : -1 }
  })
  for (let i = 0; i < n; i++) {
    let best = Infinity
    for (let k = 0; k < made.length; k++) {
      const e = made[k]
      const x = P[3 * i] - e.a[0]
      const y = P[3 * i + 1] - e.a[1]
      const z = P[3 * i + 2] - e.a[2]
      const w = x * e.dir[0] + y * e.dir[1] + z * e.dir[2]
      if (w < -e.before || w > e.long + e.after) continue
      const past = Math.max(0, -w, w - e.long)
      const d = x * x + y * y + z * z - w * w + past * past
      if (d >= best) continue
      best = d
      beside[i] = k
      at[4 * i] = x * e.s[0] + y * e.s[1] + z * e.s[2]
      at[4 * i + 1] = x * e.t[0] + y * e.t[1] + z * e.t[2]
      at[4 * i + 2] = x * e.m[0] + y * e.m[1] + z * e.m[2]
      at[4 * i + 3] = x * e.o[0] + y * e.o[1] + z * e.o[2]
    }
  }
  return ({ radius, was = 0 }) => {
    const upto = made.map((e) => Math.max(radius, was) / Math.tan(e.half) + 1e-3)
    return (i, p) => {
      if (beside[i] < 0) return NaN
      const e = made[beside[i]]
      const most = upto[beside[i]]
      const [s, t, m, o] = [at[4 * i], at[4 * i + 1], at[4 * i + 2], at[4 * i + 3]]
      if (s > most || t > most) return NaN
      const v = besideRound(e, radius, s, t, m, o)
      // The part's reading there is not of this edge's faces: of a wall's other side, say.
      const had = besideRound(e, was, s, t, m, o)
      const own = Number.isNaN(p) ? Math.abs(had) > REACH - SAME : Math.abs(p - had) < SAME
      return own || (!Number.isNaN(p) && Math.abs(v) < Math.abs(p)) ? v : NaN
    }
  }
}

const SHAPES = { prism, turned, rounds }
/** The points read for a shape: size → (i, p: the part's own reading there, op) → its distance; what: { shape, … } as above, strips for the rounds. */
export const fieldOf = (P, what) => SHAPES[what.shape](P, what.shape === 'rounds' ? what.strips : what)

/** Every point's reading with the shape so far: d0 the part's own (NaN: none known there); op as the feature has it, 'replace' for a round. Also those it is about: mask, 1 a point. */
export function readings(d0, at, op) {
  const n = d0.length
  const d = new Float32Array(n)
  const mask = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const p = d0[i]
    const s = at(i, p, op)
    let v
    if (op === 'replace') v = Number.isNaN(s) ? p : s
    // Too far from the part to be read: outside it, or for a cut deep in it.
    else if (Number.isNaN(p)) v = op === 'cut' ? -s : s
    else if (op === 'cut') v = Math.max(p, -s)
    else if (op === 'intersect') v = Math.max(p, s)
    else v = Math.min(p, s)
    d[i] = Math.abs(v) > REACH ? NaN : v
    if (op === 'replace' ? !Number.isNaN(s) : Math.abs(s) <= REACH) mask[i] = 1
  }
  return { d, mask }
}

/** What readings come to: { read, within (share of them within ±T, %), rms (of those within near, mm), bars: how many in each, the first and last all beyond ±R }; only: a mask. */
export function tellOf(d, T, R, only = null, near = rmsReach(T)) {
  const bars = new Array(BARS + 2).fill(0)
  let read = 0
  let within = 0
  let sum = 0
  let summed = 0
  for (let i = 0; i < d.length; i++) {
    const v = d[i]
    if (v !== v || (only && !only[i])) continue
    read++
    if (Math.abs(v) <= T) within++
    if (Math.abs(v) <= near) (sum += v * v), summed++
    bars[v <= -R ? 0 : v >= R ? BARS + 1 : 1 + Math.min(BARS - 1, Math.floor(((v + R) / (2 * R)) * BARS))]++
  }
  return { read, within: read ? (100 * within) / read : null, rms: summed ? Math.sqrt(sum / summed) : null, bars }
}

/** Over this many points a spot is a place, not a stray reading. */
const PLACE_POINTS = 3
/**
 * Where the scan lies over ±T from the part, the largest places first: [{ n, kind: 'missing' (the scan stands out of the part) or
 * 'excess', maxDepth, mean, at: the point furthest off, points }], as the engine's review has them (public/places.js). P, d: the points and their
 * readings; far(p): how far a point with none lies, signed. For the scan as opened while the engine holds its mesh edited (dock.js).
 */
export function worstPlaces(P, d, { T, far, most = 8 }) {
  const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (let i = 0; i < P.length; i++) (lo[i % 3] = Math.min(lo[i % 3], P[i])), (hi[i % 3] = Math.max(hi[i % 3], P[i]))
  // Cells some three points wide, the scan's surface taken for that of its box.
  const [x, y, z] = hi.map((v, k) => v - lo[k])
  const size = Math.max(1e-3, 3 * Math.sqrt((2 * (x * y + y * z + z * x)) / Math.max(1, d.length)))
  const cells = new Map()
  const key = (c, side) => `${side}|${c.join()}`
  for (let i = 0; i < d.length; i++) {
    let v = d[i]
    if (Math.abs(v) <= T) continue
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
    const c = p.map((q, k) => Math.floor((q - lo[k]) / size))
    if (v !== v) {
      // One of a cell read for all that have no reading there.
      const k = key(c, 'far')
      if (!cells.has(k)) cells.set(k, far(p))
      v = cells.get(k)
      if (!(Math.abs(v) > T)) continue
    }
    const k = key(c, v > 0 ? '+' : '-')
    const cell = cells.get(k) ?? { c, side: v > 0 ? '+' : '-', points: 0, sum: 0, worst: 0, at: null }
    cell.points++
    cell.sum += v
    if (Math.abs(v) > Math.abs(cell.worst)) Object.assign(cell, { worst: v, at: p })
    cells.set(k, cell)
  }
  const places = []
  const seen = new Set()
  for (const [k, first] of cells) {
    if (!first?.c || seen.has(k)) continue
    seen.add(k)
    const place = { points: 0, sum: 0, worst: 0, at: null }
    for (const stack = [first]; stack.length;) {
      const { c, side, points, sum, worst, at } = stack.pop()
      place.points += points
      place.sum += sum
      if (Math.abs(worst) > Math.abs(place.worst)) Object.assign(place, { worst, at })
      for (let q = 0; q < 27; q++) {
        const by = key([c[0] + (q % 3) - 1, c[1] + (Math.floor(q / 3) % 3) - 1, c[2] + Math.floor(q / 9) - 1], side)
        const next = seen.has(by) ? null : cells.get(by)
        if (next) seen.add(by), stack.push(next)
      }
    }
    if (place.points >= PLACE_POINTS) places.push(place)
  }
  return places
    .sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum))
    .slice(0, most)
    .map(({ points, sum, worst, at }, i) => ({ n: i + 1, kind: worst > 0 ? 'missing' : 'excess', maxDepth: Math.abs(worst), mean: sum / points, at, points }))
}

/** The colours of readings, three numbers each; those outside only as if not read. */
export function coloursOf(d, T, R, only = null) {
  const out = new Float32Array(3 * d.length)
  const none = colourOf(NaN, T, R)
  const within = colourOf(0, T, R)
  // Past the tolerance by a table: a colour worked out for each point takes most of a step of the drag.
  const STEPS = 256
  const past = [-1, 1].map((s) => Array.from({ length: STEPS + 1 }, (_, k) => colourOf(s * (T + ((R - T) * k) / STEPS + 1e-9), T, R)))
  for (let i = 0; i < d.length; i++) {
    const v = d[i]
    const a = Math.abs(v)
    const c = v !== v || (only && !only[i]) ? none : a <= T ? within : past[v > 0 ? 1 : 0][Math.min(STEPS, Math.round(((a - T) / (R - T)) * STEPS))]
    out[3 * i] = c[0]
    out[3 * i + 1] = c[1]
    out[3 * i + 2] = c[2]
  }
  return out
}
