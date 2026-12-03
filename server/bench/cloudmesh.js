// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// How closely a mesh follows the cloud it was made from (CLEANUP.md K46), for
// scans with no true shape: each of an even pick of the cloud's points to the
// nearest triangle (the share within ±0.1 mm, the median, the 95th
// percentile), and the mesh back to the cloud (the share of its triangles
// lying over 1 mm from any point: what is drawn across where nothing was
// scanned, or a thin wall filled solid).

import { scanPoints, scanTriangles } from '../src/scanfile.js'
import { Grid } from '../src/cloud/grid.js'

/** The closest point to p on the triangle a, b, c (Ericson, Real-Time Collision Detection 5.1.5). */
function closest(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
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

const round = (x, n) => +x.toFixed(n)

/** { within01 (%), median, p95, max (mm) } of distances. */
function spread(d) {
  d.sort((x, y) => x - y)
  const q = (f) => d[Math.floor(f * (d.length - 1))]
  return { within01: round((100 * d.filter((x) => x <= 0.1).length) / d.length, 1), median: round(q(0.5), 3), p95: round(q(0.95), 3), max: round(q(1), 2) }
}

/**
 * The mesh in meshFile measured against the cloud in cloudFile (any format the app reads): { triangles, cloud: {
 * within01, median, p95, max }, overOneMm (% of the mesh over 1 mm from any point), measuredIn (s) }. picks: how many of the
 * cloud's points, and of the mesh's triangles, are measured (evenly spread).
 */
export function cloudToMesh(cloudFile, meshFile, { picks = 30000 } = {}) {
  const t0 = Date.now()
  const C = scanPoints(cloudFile, 2_000_000)
  const nC = C.length / 3
  const M = scanTriangles(meshFile)
  let tri = M.positions
  if (M.triangles) {
    const I = M.triangles
    tri = new Float32Array(I.length * 3)
    for (let k = 0; k < I.length; k++) for (let a = 0; a < 3; a++) tri[3 * k + a] = M.positions[3 * I[k] + a]
  }
  const nT = tri.length / 9
  if (!nC || !nT) throw new Error(`Nothing to measure: ${nC} points, ${nT} triangles.`)
  // Triangles found by their centroids: each point looks at those whose centroid is within the longest edge.
  const cent = new Float32Array(nT * 3)
  let longest = 0
  for (let t = 0; t < nT; t++) {
    for (let a = 0; a < 3; a++) cent[3 * t + a] = (tri[9 * t + a] + tri[9 * t + 3 + a] + tri[9 * t + 6 + a]) / 3
    for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) longest = Math.max(longest, Math.hypot(tri[9 * t + i] - tri[9 * t + j], tri[9 * t + i + 1] - tri[9 * t + j + 1], tri[9 * t + i + 2] - tri[9 * t + j + 2]))
  }
  const reach = Math.min(longest, 12) + 1
  const byCentre = new Grid(cent, nT, reach / 2)
  const corner = (t, k) => [tri[9 * t + 3 * k], tri[9 * t + 3 * k + 1], tri[9 * t + 3 * k + 2]]
  const toMesh = []
  const nP = Math.min(picks, nC)
  for (let j = 0; j < nP; j++) {
    const i = Math.floor((j * nC) / nP)
    const p = [C[3 * i], C[3 * i + 1], C[3 * i + 2]]
    let best = Infinity
    byCentre.near(p[0], p[1], p[2], reach, (t) => {
      const q = closest(p, corner(t, 0), corner(t, 1), corner(t, 2))
      best = Math.min(best, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))
    })
    toMesh.push(best)
  }
  // The mesh back to the cloud, by its triangles' centroids: past 3 mm counts as past 1 mm, which is all that is asked.
  const points = new Grid(C, nC, 1)
  let over = 0
  const nB = Math.min(picks, nT)
  for (let j = 0; j < nB; j++) {
    const t = Math.floor((j * nT) / nB)
    let best = Infinity
    points.near(cent[3 * t], cent[3 * t + 1], cent[3 * t + 2], 3, (k, d2) => {
      if (d2 < best) best = d2
    })
    if (best > 1) over++
  }
  return { triangles: nT, cloud: spread(toMesh), overOneMm: round((100 * over) / nB, 1), measuredIn: round((Date.now() - t0) / 1000, 1) }
}
