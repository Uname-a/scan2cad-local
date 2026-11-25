// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A fitted surface as heights over a grid, for the CAD scripts (cadscript.js):
// Banana Scan fits a roof as heights along one of the part's axes and cuts the
// part with it; its STEP export writes solids alone, so the sheet is read by
// rays (reverse.body.probe) and drawn again as a cubic B-spline through them.
// The surface runs the same way, so a grid of a few millimetres gives it back
// to a few microns.

import { wholeAnswer } from './spilled.js'

/** The grid goes this far past the part, mm. */
const MARGIN = 2
/** A ray every so many mm, so many rays at least and at most each way; at most 200 a call. */
const STEP = 2.5
const LEAST = 9
const MOST = 41
const RAYS = 200
/** More of the grid off the sheet than this, and it is no surface to carry on. */
const OFF = 0.3

const span = (lo, hi, n) => Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1))

/**
 * The height of a sheet (a body of the engine's) along axis over the box (its min and max): { axis, us, vs, h: one row a u,
 * a height for each v }, u and v the next two axes in order. Past the sheet's edge it goes on as it runs there. null:
 * most of it not over the sheet.
 */
export async function readHeights(call, { sheet, axis, box }) {
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
  const grid = (k) => {
    const [lo, hi] = [box.min[k] - MARGIN, box.max[k] + MARGIN]
    return span(lo, hi, Math.min(MOST, Math.max(LEAST, Math.ceil((hi - lo) / STEP) + 1)))
  }
  const [us, vs] = [grid(a), grid(b)]
  const size = Math.max(...[0, 1, 2].map((k) => box.max[k] - box.min[k]))
  const rays = us.flatMap((u) =>
    vs.map((v) => {
      const from = [0, 0, 0]
      from[a] = u
      from[b] = v
      from[axis] = box.max[axis] + 10 * size
      return { from, dir: [0, 1, 2].map((k) => (k === axis ? -1 : 0)) }
    }),
  )
  const found = []
  for (let i = 0; i < rays.length; i += RAYS) {
    // A long answer is written to a file past the engine's answer limit (spilled.js).
    const read = wholeAnswer((await call('reverse_body_probe', { rays: rays.slice(i, i + RAYS), bodies: [sheet] })).json)?.rays
    if (!Array.isArray(read)) return null
    for (const r of read) {
      const at = r.hits?.[0]?.at?.[axis]
      found.push(Number.isFinite(at) ? at : null)
    }
  }
  if (found.filter((h) => h === null).length > OFF * rays.length) return null
  const h = us.map((_, i) => found.slice(i * vs.length, (i + 1) * vs.length))
  // Past the edge: on along the row, then down the columns a whole row missed.
  h.forEach((row) => carryOn(row))
  for (let j = 0; j < vs.length; j++) {
    const col = h.map((row) => row[j])
    carryOn(col)
    col.forEach((v, i) => (h[i][j] = v))
  }
  return h.every((row) => row.every(Number.isFinite)) ? { axis, us, vs, h } : null
}

/** A row's missing ends carried on along its last two heights, and a gap inside bridged; left as it is with fewer than two. */
function carryOn(row) {
  const has = row.map((v, k) => (Number.isFinite(v) ? k : -1)).filter((k) => k >= 0)
  if (has.length < 2 || has.length === row.length) return
  const at = (k) => {
    const [p, q] = k < has[0] ? [has[0], has[1]] : k > has.at(-1) ? [has.at(-2), has.at(-1)] : [has.findLast((x) => x < k), has.find((x) => x > k)]
    return row[p] + ((row[q] - row[p]) * (k - p)) / (q - p)
  }
  const filled = row.map((v, k) => (Number.isFinite(v) ? v : at(k)))
  filled.forEach((v, k) => (row[k] = v))
}

/** The knots of a cubic through n evenly spaced points (averaged), and where along them its poles stand (Greville). */
function knotsOf(n) {
  const t = span(0, 1, n)
  const knots = [0, 0, 0, 0]
  for (let j = 1; j <= n - 4; j++) knots.push((t[j] + t[j + 1] + t[j + 2]) / 3)
  knots.push(1, 1, 1, 1)
  return { knots, greville: Array.from({ length: n }, (_, i) => (knots[i + 1] + knots[i + 2] + knots[i + 3]) / 3) }
}

/** The four cubics at t and the first one's number. */
function basis(knots, n, t) {
  let s = 3
  while (s < n - 1 && t >= knots[s + 1]) s++
  const N = [1]
  for (let d = 1; d <= 3; d++) {
    let saved = 0
    for (let r = 0; r < d; r++) {
      const [right, left] = [knots[s + r + 1], knots[s + 1 - d + r]]
      const w = N[r] / (right - left)
      N[r] = saved + (right - t) * w
      saved = (t - left) * w
    }
    N[d] = saved
  }
  return { N, first: s - 3 }
}

/** What solves for a row's poles from its heights: the cubics at its points, inverted. */
function solver(n) {
  const { knots } = knotsOf(n)
  const A = span(0, 1, n).map((t) => {
    const { N, first } = basis(knots, n, t)
    const row = new Array(n).fill(0)
    N.forEach((v, k) => (row[first + k] = v))
    return row
  })
  return (values) => {
    const M = A.map((r, i) => [...r, values[i]])
    for (let c = 0; c < n; c++) {
      let p = c
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
      ;[M[c], M[p]] = [M[p], M[c]]
      for (let r = c + 1; r < Math.min(n, c + 5); r++) {
        const f = M[r][c] / M[c][c]
        if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
      }
    }
    const x = new Array(n).fill(0)
    for (let r = n - 1; r >= 0; r--) {
      let v = M[r][n]
      for (let k = r + 1; k < n; k++) v -= M[r][k] * x[k]
      x[r] = v / M[r][r]
    }
    return x
  }
}

/** The grid as a cubic B-spline through it: { axis, nu, nv, knotsU, knotsV, poles: one row a u of [x, y, z] }. */
export function heightSurface({ axis, us, vs, h }) {
  const [nu, nv] = [us.length, vs.length]
  const [U, V] = [knotsOf(nu), knotsOf(nv)]
  const [su, sv] = [solver(nu), solver(nv)]
  const rows = h.map((row) => sv(row))
  const cols = Array.from({ length: nv }, (_, j) => su(rows.map((r) => r[j])))
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
  const along = (xs, g) => xs[0] + g * (xs.at(-1) - xs[0])
  const poles = U.greville.map((gu, i) =>
    V.greville.map((gv, j) => {
      const p = [0, 0, 0]
      p[a] = along(us, gu)
      p[b] = along(vs, gv)
      p[axis] = cols[j][i]
      return p.map((v) => Number(v.toFixed(6)))
    }),
  )
  return { axis, nu, nv, knotsU: U.knots, knotsV: V.knots, poles }
}

/** A point of the surface, its parameters 0 to 1 each way. */
export function surfaceAt({ nu, nv, knotsU, knotsV, poles }, s, t) {
  const [U, V] = [basis(knotsU, nu, s), basis(knotsV, nv, t)]
  const p = [0, 0, 0]
  U.N.forEach((wu, i) => V.N.forEach((wv, j) => poles[U.first + i][V.first + j].forEach((v, k) => (p[k] += wu * wv * v))))
  return p
}
