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
  const step = Math.max(1, Math.floor(P.length / 3 / 1200))
  const some = new Float32Array(3 * Math.floor(P.length / 3 / step))
  for (let i = 0; i < some.length; i += 3) some.set(P.subarray(i * step, i * step + 3), i)
  const sizes = [LEAST, 5, 6, 8, 10, 12]
  const tried = sizes.flatMap((u) => sizes.map((v) => ({ u, v, rms: fitPatch(some, { net: { u, v }, reach, lay })?.rms ?? Infinity })))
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
  return { ...patch, misses, rms: Math.sqrt(sum / count), worst }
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

/** How far past the region a border dragged to a place reaches: % of its extent, as `reach` counts it (half a side), to whole per cent. */
export function reachFor([lo, hi], reach, to) {
  const long = (hi - lo) / (1 + reach / 100)
  const middle = (lo + hi) / 2
  return Math.max(0, Math.min(200, Math.round(((2 * Math.abs(to - middle)) / long - 1) * 100)))
}
