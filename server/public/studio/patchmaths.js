// SPDX-License-Identifier: AGPL-3.0-only
// One surface fitted through a region of the scan (PARITY.md X23), worked out
// in the page while its net is dragged: heights over the region's own plane as
// a B-spline, by least squares with a little fairing. It is laid the way the
// engine lays its `surface` feature (the long way of the region first, the same
// margin, the same knots), so that what is seen as a slider moves is what the
// engine then builds; the engine's own figures take over once it has.
//
// P: three numbers a place. Heights are along the normal, mm.

import { cross, dot, eigen, unit } from './surfit.js'

export const LEAST = 4
export const MOST = 20
const DEGREE = 3
/** Of a patch as the engine weighs it: how much the fairing counts for, by its smoothness. */
const FAIR = 0.01

/**
 * The region's own directions: { at, u, v, n }, u the long way. n: the height direction if one is given, else the one
 * it is thinnest in, towards out.
 */
export function layOf(P, { normal = null, out = null } = {}) {
  const count = P.length / 3
  const at = [0, 0, 0]
  for (let i = 0; i < P.length; i++) at[i % 3] += P[i] / count
  const S = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < P.length; i += 3) {
    const [x, y, z] = [P[i] - at[0], P[i + 1] - at[1], P[i + 2] - at[2]]
    for (const [k, v] of [x * x, x * y, x * z, y * y, y * z, z * z].entries()) S[k] += v / count
  }
  const axes = eigen(S)
  let n = unit(normal ?? axes[0].vector)
  if (!normal && out && dot(n, out) < 0) n = n.map((v) => -v)
  const flat = (d) => d.map((v, i) => v - dot(d, n) * n[i])
  let u = flat(axes[2].vector)
  if (Math.hypot(...u) < 0.3) u = flat(axes[1].vector)
  u = unit(u)
  return { at, u, v: cross(n, u), n }
}

/** The same with its lines turned over the region, degrees from u towards v. */
export function turnedLay({ at, u, v, n }, deg) {
  if (!deg) return { at, u, v, n }
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const to = unit(u.map((x, i) => c * x + s * v[i]))
  return { at, u: to, v: cross(n, to), n }
}
/** How far a place lies round the region's middle, degrees from u towards v, within ±90: a line runs both ways. */
export function turnTo({ at, u, v }, p) {
  const d = p.map((x, i) => x - at[i])
  const deg = (Math.atan2(dot(d, v), dot(d, u)) * 180) / Math.PI
  return deg > 90 ? deg - 180 : deg <= -90 ? deg + 180 : deg
}

/** An even share of the places, about so many. */
function some(P, most) {
  const step = Math.max(1, Math.floor(P.length / 3 / most))
  const out = new Float32Array(3 * Math.floor(P.length / 3 / step))
  for (let i = 0; i < out.length; i += 3) out.set(P.subarray(i * step, i * step + 3), i)
  return out
}

/** The net its bends are read off. */
const READ = { u: 12, v: 12 }
/** The places have to bend one way by this share of all their bending, and this far over the region, mm, for a way to be told. */
const ONE_WAY = 0.12
const BENDS_MM = 0.02
/**
 * How far the lines of a net are turned to run as the region bends, along its ridges and across them, degrees within ±45:
 * past that it is the other family's turn. 0 where it bends alike all ways, as a dome does, or not enough to tell.
 */
export function flowFor(P, { reach, lay = layOf(P) } = {}) {
  const few = some(P, 1200)
  const patch = fitPatch(few, { net: READ, reach, lay })
  if (!patch) return 0
  const { at, u, v } = lay
  const sides = patch.ranges.map(([lo, hi]) => hi - lo)
  const h = Math.min(...sides) / 12
  // Each place's bending, the part of it that differs by direction as one arrow (a, b) at twice its angle; those at twice
  // that again are summed, so that a ridge and a furrow square to it tell the same way.
  let [re, im, all, count] = [0, 0, 0, 0]
  for (let i = 0; i < few.length; i += 3) {
    const d = [few[i] - at[0], few[i + 1] - at[1], few[i + 2] - at[2]]
    const [x, y] = [dot(d, u), dot(d, v)]
    if (![x, y].every((c, k) => c - 1.5 * h > patch.ranges[k][0] && c + 1.5 * h < patch.ranges[k][1])) continue
    const z = (dx, dy) => heightAt(patch, x + dx * h, y + dy * h)
    const mid = 2 * z(0, 0)
    const a = (z(1, 0) + z(-1, 0) - z(0, 1) - z(0, -1)) / (2 * h * h)
    const b = (z(1, 1) + z(-1, -1) - z(1, -1) - z(-1, 1)) / (4 * h * h)
    const mean = (z(1, 0) + z(-1, 0) + z(0, 1) + z(0, -1) - 2 * mid) / (2 * h * h)
    re += a * a - b * b
    im += 2 * a * b
    all += a * a + b * b + mean * mean
    count++
  }
  const told = Math.hypot(re, im)
  if (!count || told < ONE_WAY * all || (Math.sqrt(told / count) * Math.min(...sides) ** 2) / 8 < BENDS_MM) return 0
  return Math.round((Math.atan2(im, re) * 45) / Math.PI)
}

/** The knots of a clamped B-spline with so many heights over a span. */
export function knotsOf(count, [lo, hi], degree = DEGREE) {
  const inner = count - degree - 1
  return Float64Array.from({ length: count + degree + 1 }, (_, i) => (i <= degree ? lo : i >= count ? hi : lo + ((hi - lo) * (i - degree)) / (inner + 1)))
}

/** Which heights a place on a span goes by, and by how much of each: writes degree + 1 weights into W, answers the first height's number. */
export function weigh(K, count, x, W, degree = DEGREE) {
  let k = degree
  if (x >= K[count]) k = count - 1
  else while (k < count - 1 && x >= K[k + 1]) k++
  W[0] = 1
  for (let s = 1; s <= degree; s++) {
    let kept = 0
    for (let r = 0; r < s; r++) {
      const [right, left] = [K[k + r + 1] - x, x - K[k + 1 - s + r]]
      const w = right + left > 0 ? W[r] / (right + left) : 0
      W[r] = kept + right * w
      kept = left * w
    }
    W[s] = kept
  }
  return k - degree
}

/** A symmetric, positive system in a band solved in place: A holds each row's part from the diagonal on, width numbers a row. Null where it has no answer. */
function banded(A, b, width) {
  const n = b.length
  for (let i = 0; i < n; i++) {
    for (let k = Math.max(0, i - width + 1); k < i; k++) {
      const f = A[k * width + i - k]
      if (!f) continue
      for (let j = 0; j < width - (i - k); j++) A[i * width + j] -= f * A[k * width + i - k + j]
      b[i] -= f * b[k]
    }
    const d = A[i * width]
    if (!(d > 0)) return null
    const root = Math.sqrt(d)
    for (let j = 0; j < width; j++) A[i * width + j] /= root
    b[i] /= root
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = 1; j < width && i + j < n; j++) b[i] -= A[i * width + j] * b[i + j]
    b[i] /= A[i * width]
  }
  return b
}

/** The third (or lower) difference's weights over the heights' own places from i on. */
function steps(places, i, order) {
  let c = [1]
  if (!order) return c
  for (let k = 1; k <= order; k++) {
    const next = Array(k + 1).fill(0)
    c.forEach((w, j) => {
      next[j] -= w
      next[j + 1] += w
    })
    c = next
  }
  // On even places the plain differences do; near a clamped end the places crowd, and are divided by.
  const reach = (places[i + order] - places[i]) / order
  return c.map((w) => w / Math.max(reach, 1e-9) ** order)
}

/**
 * The net that suits a region: the smallest that follows the scan nearly as closely as a fine one does. (The engine's own
 * choice, by size over scatter, comes to its most on any large face.) Tried on some of the places alone.
 */
export function netFor(P, { reach, lay = layOf(P) } = {}) {
  const few = some(P, 1200)
  const sizes = [LEAST, 5, 6, 8, 10, 12]
  const tried = sizes.flatMap((u) => sizes.map((v) => ({ u, v, rms: fitPatch(few, { net: { u, v }, reach, lay })?.rms ?? Infinity })))
  const near = 1.15 * tried.at(-1).rms
  const { u, v } = tried.filter((x) => x.rms <= near).sort((x, y) => x.u * x.v - y.u * y.v || x.rms - y.rms)[0] ?? { u: LEAST, v: LEAST }
  return { u, v }
}

/**
 * A surface fitted: { lay, net, ranges, knots, heights, misses, rms, worst }, or null where the net is too fine for what is
 * there. reach: how far past the region it goes, % of its extent, half each side.
 */
export function fitPatch(P, { net, reach = 35, smooth = 0.01, lay = layOf(P) } = {}) {
  const count = P.length / 3
  if (count < 16) return null
  const { at, u, v, n } = lay
  const [U, V, H] = [new Float64Array(count), new Float64Array(count), new Float64Array(count)]
  for (let i = 0; i < count; i++) {
    const p = [P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]]
    U[i] = dot(p, u)
    V[i] = dot(p, v)
    H[i] = dot(p, n)
  }
  const range = (X) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (const x of X) {
      lo = Math.min(lo, x)
      hi = Math.max(hi, x)
    }
    return [lo, Math.max(hi, lo + 1e-6)]
  }
  const [ru, rv] = [range(U), range(V)]
  const [wide, long] = [ru[1] - ru[0], rv[1] - rv[0]]
  const grown = ([lo, hi]) => [lo - ((hi - lo) * reach) / 200, hi + ((hi - lo) * reach) / 200]
  const ranges = [grown(ru), grown(rv)]
  const [nu, nv] = [Math.max(DEGREE + 1, net.u), Math.max(DEGREE + 1, net.v)]
  const [ku, kv] = [knotsOf(nu, ranges[0]), knotsOf(nv, ranges[1])]
  const width = DEGREE * nv + DEGREE + 1
  const A = new Float64Array(nu * nv * width)
  const b = new Float64Array(nu * nv)
  const [wu, wv] = [new Float64Array(DEGREE + 1), new Float64Array(DEGREE + 1)]
  const add = (ids, w, k) => {
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) if (ids[j] >= ids[i]) A[ids[i] * width + ids[j] - ids[i]] += k * w[i] * w[j]
  }
  const ids = new Int32Array((DEGREE + 1) ** 2)
  const all = new Float64Array(ids.length)
  for (let i = 0; i < count; i++) {
    const [a, c] = [weigh(ku, nu, U[i], wu), weigh(kv, nv, V[i], wv)]
    for (let r = 0, k = 0; r <= DEGREE; r++) for (let s = 0; s <= DEGREE; s++, k++) {
      ids[k] = (a + r) * nv + c + s
      all[k] = wu[r] * wv[s]
      b[ids[k]] += all[k] * H[i]
    }
    add(ids, all, 1)
  }
  // Fairness: how the bending changes, every way, over the patch.
  const middles = (K, m) => Float64Array.from({ length: m }, (_, i) => (K[i + 1] + K[i + 2] + K[i + 3]) / 3)
  const [mu, mv] = [middles(ku, nu), middles(kv, nv)]
  const cell = ((ranges[0][1] - ranges[0][0]) / (nu - 1)) * ((ranges[1][1] - ranges[1][0]) / (nv - 1))
  const weight = smooth * (wide * long) ** 2 * FAIR * cell
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    for (const [o, q, times] of [[3, 0, 1], [0, 3, 1], [2, 1, 3], [1, 2, 3]]) {
      if (i + o >= nu || j + q >= nv) continue
      const [cu, cv] = [steps(mu, i, o), steps(mv, j, q)]
      add(cu.flatMap((_, r) => cv.map((__, s) => (i + r) * nv + j + s)), cu.flatMap((x) => cv.map((y) => x * y)), weight * times)
    }
  }
  let trace = 0
  for (let i = 0; i < nu * nv; i++) trace += A[i * width]
  for (let i = 0; i < nu * nv; i++) A[i * width] += Math.max(1e-10 * (trace / (nu * nv)), 1e-12)
  const heights = banded(A, b, width)
  if (!heights || !heights.every(Number.isFinite)) return null
  const patch = { lay, net: { u: nu, v: nv }, ranges, knots: [ku, kv], heights }
  const misses = new Float32Array(count)
  let [sum, worst] = [0, 0]
  for (let i = 0; i < count; i++) {
    misses[i] = H[i] - heightAt(patch, U[i], V[i])
    sum += misses[i] ** 2
    worst = Math.max(worst, Math.abs(misses[i]))
  }
  return { ...patch, reach, misses, rms: Math.sqrt(sum / count), worst }
}

const [AU, AV] = [new Float64Array(DEGREE + 1), new Float64Array(DEGREE + 1)]
/** The patch's height at a place on its plane. */
export function heightAt({ net, knots, heights }, x, y) {
  const [a, c] = [weigh(knots[0], net.u, x, AU), weigh(knots[1], net.v, y, AV)]
  let h = 0
  for (let r = 0; r <= DEGREE; r++) for (let s = 0; s <= DEGREE; s++) h += AU[r] * AV[s] * heights[(a + r) * net.v + c + s]
  return h
}
/** A place on its plane as one on the patch, mm. */
export function placeAt(patch, x, y) {
  const { at, u, v, n } = patch.lay
  const h = heightAt(patch, x, y)
  return at.map((c, i) => c + x * u[i] + y * v[i] + h * n[i])
}

/** Its net as lines to draw: at each knot between the ends, both ways, and its border. fine: places a line. */
export function netLines(patch, fine = 40) {
  const { ranges: [[u0, u1], [v0, v1]], knots, net } = patch
  const inner = (K, m) => [...K.subarray(DEGREE + 1, m)]
  const run = (f) => Array.from({ length: fine + 1 }, (_, i) => f(i / fine))
  const up = (x) => run((k) => placeAt(patch, x, v0 + k * (v1 - v0)))
  const across = (y) => run((k) => placeAt(patch, u0 + k * (u1 - u0), y))
  return { border: [up(u0), up(u1), across(v0), across(v1)], lines: [...inner(knots[0], net.u).map(up), ...inner(knots[1], net.v).map(across)] }
}

/** The net's edges by the engine's names, as netLines gives them. */
export const EDGES = ['u0', 'u1', 'v0', 'v1']
/** Places along an edge of the patch, clear of its ends: { at, normal: the way the patch faces there, out: the way past the edge }. reach: how far the patch goes past its region, %, left off: the edge is then the region's own. */
export function alongEdge(patch, edge, { count = 9, reach = 0 } = {}) {
  const { ranges, lay: { u, v, n } } = patch
  const own = ([lo, hi]) => [lo, hi].map((x, k) => x + ((k ? -1 : 1) * ((hi - lo) * reach)) / (200 + 2 * reach))
  const [[u0, u1], [v0, v1]] = ranges.map(own)
  const on = (k) => (edge[0] === 'u' ? [edge === 'u0' ? u0 : u1, v0 + k * (v1 - v0)] : [u0 + k * (u1 - u0), edge === 'v0' ? v0 : v1])
  const out = (edge[0] === 'u' ? u : v).map((c) => (edge[1] === '1' ? c : -c))
  // Read just inside, where the patch's weights reach both ways.
  const [hu, hv] = [1e-3 * (u1 - u0), 1e-3 * (v1 - v0)]
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = on((i + 1) / (count + 1))
    const [p, q] = [Math.max(u0 + hu, Math.min(u1 - hu, x)), Math.max(v0 + hv, Math.min(v1 - hv, y))]
    const [du, dv] = [(heightAt(patch, p + hu, q) - heightAt(patch, p - hu, q)) / (2 * hu), (heightAt(patch, p, q + hv) - heightAt(patch, p, q - hv)) / (2 * hv)]
    return { at: placeAt(patch, x, y), normal: unit(n.map((c, k) => c - du * u[k] - dv * v[k])), out }
  })
}

/** The bend between the patch and a face up to which its edge is held tangent at first, not only touching, degrees. */
const SMOOTH = 40
/** Of the places along an edge, so many lie by the one face. */
const MOSTLY = 0.5
/**
 * The face an edge of the patch lies by: along: alongEdge's; found: what the engine says is nearest each (reverse_body_probe:
 * { body, face: { fingerprint }, distance, normal }); far: how far off one may lie, mm. { body, name, face, mode, off } or null.
 */
export function besideOf(along, found, far) {
  const faces = new Map()
  found.forEach((f, i) => {
    if (typeof f?.face !== 'number' || !(Math.abs(f.distance) <= far)) return
    const key = JSON.stringify([f.body, f.face])
    if (!faces.has(key)) faces.set(key, { ...f, places: [] })
    faces.get(key).places.push({ off: Math.abs(f.distance), deg: f.normal ? (Math.acos(Math.min(1, Math.abs(dot(f.normal, along[i].normal)))) * 180) / Math.PI : 90 })
  })
  const best = [...faces.values()].sort((a, b) => b.places.length - a.places.length || a.places[0].off - b.places[0].off)[0]
  if (!best || best.places.length < MOSTLY * along.length) return null
  const middle = (key) => best.places.map((p) => p[key]).sort((a, b) => a - b)[best.places.length >> 1]
  return { body: best.body, name: best.name, face: best.face, mode: middle('deg') < SMOOTH ? 'tangent' : 'contact', off: middle('off') }
}

/**
 * Rows of places as the engine measures them from the bodies, probe(places) giving a reading each or null. One place it cannot
 * measure from fails all it was asked with: then row by row, and place by place in the row it is in, that one left empty.
 */
export async function probedRows(rows, probe) {
  const all = await probe(rows.flat())
  if (all) return rows.map((row, k) => all.slice(k * row.length, (k + 1) * row.length))
  const out = []
  for (const row of rows) {
    let got = await probe(row)
    if (!got) {
      got = []
      for (const p of row) got.push((await probe([p]))?.[0] ?? {})
    }
    out.push(got)
  }
  return out
}

/** Over so much, mm, the region is taken onto the face its edge stops short of: the engine calls an edge on a face within 0.05. */
const INTO = 0.06
/** So near the surface as it goes on, mm, the scan there is the same skin. */
const SAME_SKIN = 0.5
/**
 * How far past the edge the face beside it begins, mm: along: alongEdge's; nearest: the face's own nearest place to each.
 * The engine holds an edge to a face it lies on, and a region of the scan ends a hair before the face that goes on from it.
 * 0 where it lies on the face already.
 */
export function shortOf(along, nearest) {
  const off = along.map(({ at, out }, i) => (nearest[i] ? dot(nearest[i].map((v, k) => v - at[k]), out) : 0))
  const most = Math.max(...off)
  return most > 0 ? most + INTO : 0
}
/** The vertex of the scan that carries a region that far past its edge and least further, near the edge's middle place: cloud: the engine's vertices, x, y, z each. Null where there is none within reach, mm. */
export function vertexPast(cloud, { at, normal, out }, by, reach) {
  const to = at.map((v, k) => v + by * out[k])
  let best = null
  let least = Infinity
  for (let i = 0; i < cloud.length; i += 3) {
    const [x, y, z] = [cloud[i] - to[0], cloud[i + 1] - to[1], cloud[i + 2] - to[2]]
    const past = x * out[0] + y * out[1] + z * out[2]
    if (past < 0 || past >= least || x * x + y * y + z * z > reach * reach) continue
    if (Math.abs(x * normal[0] + y * normal[1] + z * normal[2]) <= SAME_SKIN) [best, least] = [i / 3, past]
  }
  return best
}

/**
 * Why the engine could not hold an edge, by its words: { edge: its number as the box has it, or null, why: 'square' (the face
 * stands across the surface there) | 'short' (the face runs along a part of it) | 'away' (it cannot be laid on the face) }, or null for anything else.
 */
export function heldWhy(text) {
  const why = /stands along the surface/.test(text) ? 'square' : /ends before it|has no face beside it/.test(text) ? 'short' : /cannot be held on that face/.test(text) ? 'away' : null
  const i = ['u0', 'u1', 'v0', 'v1'].indexOf(/edge ([uv][01])/.exec(text)?.[1])
  return why && { edge: i < 0 ? null : i + 1, why }
}

/** How far past the region a border dragged to a place reaches: % of its extent, as `reach` counts it (half a side), to whole per cent. */
export function reachFor([lo, hi], reach, to) {
  const long = (hi - lo) / (1 + reach / 100)
  const middle = (lo + hi) / 2
  return Math.max(0, Math.min(200, Math.round(((2 * Math.abs(to - middle)) / long - 1) * 100)))
}
