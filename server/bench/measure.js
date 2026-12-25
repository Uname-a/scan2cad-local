// SPDX-License-Identifier: AGPL-3.0-only
// Measuring a triangle mesh (an exported STL) the way calipers would, and
// how far points lie from it — plain JavaScript, trusting nothing the engine
// says, to score a model against the sizes a part really has.

import { readStl } from '../src/verify.js'
import fs from 'node:fs'

/** A mesh as a flat array of triangles, 9 numbers each. */
export function meshFromStl(file) {
  const tris = readStl(fs.readFileSync(file))
  const out = new Float64Array(tris.length * 9)
  tris.forEach((t, i) => out.set(t, i * 9))
  return out
}

/**
 * How many holes go through a closed mesh, by its Euler number — each hole takes 2 from it, each separate shell adds 2 —
 * whatever their place or shape: a hole with a skin over it is none, however thin the skin. Corners in one place are one.
 * Null where the mesh is not closed: a side of a triangle with no other beside it, or an odd number of them.
 */
export function holesThrough(M) {
  const ids = new Map()
  const of = new Int32Array(M.length / 3)
  for (let i = 0; i < of.length; i++) {
    const key = `${M[3 * i]},${M[3 * i + 1]},${M[3 * i + 2]}`
    if (!ids.has(key)) ids.set(key, ids.size)
    of[i] = ids.get(key)
  }
  const V = ids.size
  if (!V) return null
  const root = Int32Array.from({ length: V }, (_, i) => i)
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]]
    return i
  }
  const edges = new Map()
  let faces = 0
  for (let t = 0; t < of.length; t += 3) {
    const c = [of[t], of[t + 1], of[t + 2]]
    if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue
    faces++
    for (let k = 0; k < 3; k++) {
      const [a, b] = [c[k], c[(k + 1) % 3]]
      const key = Math.min(a, b) * V + Math.max(a, b)
      edges.set(key, (edges.get(key) ?? 0) + 1)
      root[find(a)] = find(b)
    }
  }
  if ([...edges.values()].some((n) => n % 2)) return null
  let shells = 0
  for (let i = 0; i < V; i++) if (find(i) === i) shells++
  // An edge four triangles meet at is two edges in one place: each counted.
  const pairs = [...edges.values()].reduce((s, n) => s + n / 2, 0)
  return shells - (V - pairs + faces) / 2
}

export function meshFromIndexed({ positions: P, triangles: T }) {
  const out = new Float64Array(T.length * 3)
  for (let i = 0; i < T.length; i++) out.set([P[3 * T[i]], P[3 * T[i] + 1], P[3 * T[i] + 2]], 3 * i)
  return out
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/**
 * Where the line o + t·d crosses the mesh, sorted by t: { t, enter } —
 * enter when it goes into the solid there (the face looks back along d).
 * Crossings a hair apart (an edge two triangles share) count once.
 */
export function lineHits(M, o, d) {
  const hits = []
  for (let i = 0; i < M.length; i += 9) {
    const e1x = M[i + 3] - M[i]
    const e1y = M[i + 4] - M[i + 1]
    const e1z = M[i + 5] - M[i + 2]
    const e2x = M[i + 6] - M[i]
    const e2y = M[i + 7] - M[i + 1]
    const e2z = M[i + 8] - M[i + 2]
    const px = d[1] * e2z - d[2] * e2y
    const py = d[2] * e2x - d[0] * e2z
    const pz = d[0] * e2y - d[1] * e2x
    const det = e1x * px + e1y * py + e1z * pz
    if (Math.abs(det) < 1e-12) continue
    const inv = 1 / det
    const tx = o[0] - M[i]
    const ty = o[1] - M[i + 1]
    const tz = o[2] - M[i + 2]
    const u = (tx * px + ty * py + tz * pz) * inv
    if (u < -1e-9 || u > 1 + 1e-9) continue
    const qx = ty * e1z - tz * e1y
    const qy = tz * e1x - tx * e1z
    const qz = tx * e1y - ty * e1x
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv
    if (v < -1e-9 || u + v > 1 + 1e-9) continue
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv
    // The face normal e1 × e2 against d: facing back along d is going in.
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    hits.push({ t, enter: nx * d[0] + ny * d[1] + nz * d[2] < 0 })
  }
  hits.sort((a, b) => a.t - b.t)
  return hits.filter((h, i) => i === 0 || h.t - hits[i - 1].t > 1e-6 || h.enter !== hits[i - 1].enter)
}

/** The solid (or empty) stretches of the line: [{ from, to }], from the crossings. */
function stretches(hits, solid) {
  const out = []
  for (let i = 0; i + 1 < hits.length; i++) {
    const a = hits[i]
    const b = hits[i + 1]
    if (solid ? a.enter && !b.enter : !a.enter && b.enter) out.push({ from: a.t, to: b.t })
  }
  return out
}

/** The stretch holding t = 0, or the nearest within `reach` mm; null when none. */
function around(list, reach = 2) {
  let best = null
  let bestGap = Infinity
  for (const s of list) {
    const gap = s.from <= 0 && s.to >= 0 ? 0 : Math.min(Math.abs(s.from), Math.abs(s.to))
    if (gap < bestGap) {
      best = s
      bestGap = gap
    }
  }
  return best && bestGap <= reach ? best : null
}

/** The solid's length along `dir` through `at`, mm; null when the line misses it. */
export function thickness(M, at, dir) {
  const s = around(stretches(lineHits(M, at, unit(dir)), true))
  return s ? s.to - s.from : null
}

/** The empty space's length along `dir` through `at` (a slot, a gap), mm. */
export function gap(M, at, dir) {
  const s = around(stretches(lineHits(M, at, unit(dir)), false))
  return s ? s.to - s.from : null
}

/** First face to last along the line through `at`, mm: an overall length. */
export function extent(M, at, dir) {
  const h = lineHits(M, at, unit(dir))
  return h.length >= 2 ? h[h.length - 1].t - h[0].t : null
}

/** Least squares circle through 2D points (algebraic, then refined once without outliers). */
export function fitCircle(pts) {
  const solve = (ps) => {
    if (ps.length < 3) return null
    const A = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]
    const b = [0, 0, 0]
    for (const [x, y] of ps) {
      const row = [x, y, 1]
      const rhs = -(x * x + y * y)
      for (let i = 0; i < 3; i++) {
        b[i] += row[i] * rhs
        for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j]
      }
    }
    // Gaussian elimination on 3×3.
    for (let c = 0; c < 3; c++) {
      let p = c
      for (let r = c + 1; r < 3; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
      if (Math.abs(A[p][c]) < 1e-12) return null
      ;[A[c], A[p]] = [A[p], A[c]]
      ;[b[c], b[p]] = [b[p], b[c]]
      for (let r = 0; r < 3; r++) {
        if (r === c) continue
        const f = A[r][c] / A[c][c]
        for (let k = c; k < 3; k++) A[r][k] -= f * A[c][k]
        b[r] -= f * b[c]
      }
    }
    const [D, E, F] = [b[0] / A[0][0], b[1] / A[1][1], b[2] / A[2][2]]
    const cx = -D / 2
    const cy = -E / 2
    const r2 = cx * cx + cy * cy - F
    if (!(r2 > 0)) return null
    const r = Math.sqrt(r2)
    const res = ps.map(([x, y]) => Math.hypot(x - cx, y - cy) - r)
    const rms = Math.sqrt(res.reduce((s, e) => s + e * e, 0) / res.length)
    return { cx, cy, r, rms, res }
  }
  let c = solve(pts)
  if (!c) return null
  const cut = 3 * Math.max(c.rms, 0.01)
  const kept = pts.filter((_, i) => Math.abs(c.res[i]) <= cut)
  if (kept.length < pts.length && kept.length >= 3) c = solve(kept) ?? c
  return { cx: c.cx, cy: c.cy, r: c.r, rms: c.rms, n: pts.length }
}

/**
 * A round face round `axis` in the plane through `at`: rays from `at` out to
 * the first face (`side: 'inner'`, a hole), or from outside in to the first
 * face (`'outer'`, a boss or shaft), a circle fitted to where they land.
 * { diameter, centre, rms, rays } or null when too few rays find it.
 */
export function diameter(M, at, axis, { side = 'inner', expect = null, rays = 72, pick = 'fit' } = {}) {
  const a = unit(axis)
  const u = unit(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]))
  const v = cross(a, u)
  const reach = expect ? expect * 0.8 + 3 : 100
  const pts = []
  for (let i = 0; i < rays; i++) {
    const th = (2 * Math.PI * i) / rays
    const w = [0, 1, 2].map((k) => Math.cos(th) * u[k] + Math.sin(th) * v[k])
    let p = null
    if (side === 'inner') {
      // From the axis out, the first face must be a wall going into solid: from inside solid there is no hole here.
      const h = lineHits(M, at, w).find((x) => x.t > 1e-6)
      if (h && h.enter && h.t <= reach) p = h.t
    } else {
      const o = [0, 1, 2].map((k) => at[k] + w[k] * reach)
      const back = w.map((x) => -x)
      const h = lineHits(M, o, back).find((x) => x.t > 1e-6)
      if (h && h.t < reach) p = reach - h.t
    }
    if (p !== null) pts.push([p * Math.cos(th), p * Math.sin(th)])
  }
  if (pts.length < rays * 0.6) return null
  // A thread's crest or root: the farthest or nearest the face comes to the axis through at, not a circle.
  if (pick !== 'fit') {
    const radii = pts.map(([x, y]) => Math.hypot(x, y))
    return { diameter: 2 * (pick === 'max' ? Math.max(...radii) : Math.min(...radii)), centre: at, rms: null, rays: pts.length }
  }
  const c = fitCircle(pts)
  if (!c || c.rms > Math.max(0.1, 0.1 * c.r)) return null
  return { diameter: 2 * c.r, centre: [0, 1, 2].map((k) => at[k] + c.cx * u[k] + c.cy * v[k]), rms: c.rms, rays: pts.length }
}

/** The distance between two round faces' axes, measured square to the first axis. */
export function spacing(M, a, b, opts = {}) {
  const ca = diameter(M, a.at, a.axis, { side: a.side ?? 'inner', expect: a.expect ?? null, ...opts })
  const cb = diameter(M, b.at, b.axis, { side: b.side ?? 'inner', expect: b.expect ?? null, ...opts })
  if (!ca || !cb) return null
  const d = sub(cb.centre, ca.centre)
  const ax = unit(a.axis)
  const along = dot(d, ax)
  return Math.hypot(d[0] - along * ax[0], d[1] - along * ax[1], d[2] - along * ax[2])
}

/** The closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a)
  const ac = sub(c, a)
  const ap = sub(p, a)
  const d1 = dot(ab, ap)
  const d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b)
  const d3 = dot(ab, bp)
  const d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]
  }
  const cp = sub(p, c)
  const d5 = dot(ab, cp)
  const d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]
  }
  const den = 1 / (va + vb + vc)
  const v = vb * den
  const w = vc * den
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]
}

/**
 * How far points lie from the mesh: (p) → distance, mm, or Infinity past
 * `reach` (only the triangles near p are looked at, from a grid).
 */
export function distanceTo(M, reach = 2) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < M.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], M[i + k])
      hi[k] = Math.max(hi[k], M[i + k])
    }
  }
  const span = [0, 1, 2].map((k) => hi[k] - lo[k] + 1e-6)
  const cell = Math.max(reach / 2, Math.cbrt((span[0] * span[1] * span[2]) / 1e6), 0.25)
  const n = span.map((s) => Math.max(1, Math.ceil(s / cell)))
  const idx = (i, j, k) => (k * n[1] + j) * n[0] + i
  const clampC = (x, k) => Math.min(n[k] - 1, Math.max(0, Math.floor((x - lo[k]) / cell)))
  const count = new Int32Array(n[0] * n[1] * n[2] + 1)
  const ranges = []
  for (let t = 0; t < M.length; t += 9) {
    const r = [0, 1, 2].map((k) => [clampC(Math.min(M[t + k], M[t + 3 + k], M[t + 6 + k]), k), clampC(Math.max(M[t + k], M[t + 3 + k], M[t + 6 + k]), k)])
    ranges.push(r)
    for (let k = r[2][0]; k <= r[2][1]; k++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let i = r[0][0]; i <= r[0][1]; i++) count[idx(i, j, k) + 1]++
  }
  for (let c = 1; c < count.length; c++) count[c] += count[c - 1]
  const fill = count.slice()
  const list = new Int32Array(count[count.length - 1])
  ranges.forEach((r, ti) => {
    for (let k = r[2][0]; k <= r[2][1]; k++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let i = r[0][0]; i <= r[0][1]; i++) list[fill[idx(i, j, k)]++] = ti * 9
  })
  const seen = new Int32Array(M.length / 9).fill(-1)
  let query = 0
  return (p) => {
    query++
    let best = Infinity
    const r = [0, 1, 2].map((k) => [Math.floor((p[k] - reach - lo[k]) / cell), Math.floor((p[k] + reach - lo[k]) / cell)])
    for (let k = Math.max(0, r[2][0]); k <= Math.min(n[2] - 1, r[2][1]); k++) {
      for (let j = Math.max(0, r[1][0]); j <= Math.min(n[1] - 1, r[1][1]); j++) {
        for (let i = Math.max(0, r[0][0]); i <= Math.min(n[0] - 1, r[0][1]); i++) {
          const c = idx(i, j, k)
          for (let q = count[c]; q < count[c + 1]; q++) {
            const t = list[q]
            if (seen[t / 9] === query) continue
            seen[t / 9] = query
            const x = closestOnTriangle(p, [M[t], M[t + 1], M[t + 2]], [M[t + 3], M[t + 4], M[t + 5]], [M[t + 6], M[t + 7], M[t + 8]])
            const d = Math.hypot(x[0] - p[0], x[1] - p[1], x[2] - p[2])
            if (d < best) best = d
          }
        }
      }
    }
    return best <= reach ? best : Infinity
  }
}

/** About `count` points spread over the mesh by area (seeded, so the same each time). */
export function sampleMesh(M, count, random = Math.random) {
  const areas = new Float64Array(M.length / 9)
  let total = 0
  for (let t = 0, i = 0; t < M.length; t += 9, i++) {
    const n = cross([M[t + 3] - M[t], M[t + 4] - M[t + 1], M[t + 5] - M[t + 2]], [M[t + 6] - M[t], M[t + 7] - M[t + 1], M[t + 8] - M[t + 2]])
    total += Math.hypot(n[0], n[1], n[2]) / 2
    areas[i] = total
  }
  const out = []
  for (let s = 0; s < count; s++) {
    const x = random() * total
    let lo = 0
    let hi = areas.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (areas[mid] < x) lo = mid + 1
      else hi = mid
    }
    const t = lo * 9
    let a = random()
    let b = random()
    if (a + b > 1) {
      a = 1 - a
      b = 1 - b
    }
    out.push([0, 1, 2].map((k) => M[t + k] + a * (M[t + 3 + k] - M[t + k]) + b * (M[t + 6 + k] - M[t + k])))
  }
  return { points: out, area: total }
}

/** A closed mesh's volume, mm³. */
export function meshVolume(M) {
  let v = 0
  for (let t = 0; t < M.length; t += 9) v += dot([M[t], M[t + 1], M[t + 2]], cross([M[t + 3], M[t + 4], M[t + 5]], [M[t + 6], M[t + 7], M[t + 8]]))
  return v / 6
}
