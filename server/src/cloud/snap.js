// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A picked point moved onto what it was meant for (CLEANUP.md K26): the
// centre of a marker dot, or of a round hole's rim (a bore's or a marker's
// hole), where the click lands near one. Pairs picked so are true to the
// feature, not to where the pointer fell, so three marker dots or three holes
// picked by hand place a scan as markers would (K27). Looked for on the
// points round the click alone, so it answers at once on any cloud.

import { findDots } from './dots.js'
import { fitPlane } from './clusters.js'
import { Grid, gridFor, localFits, spacingOf } from './grid.js'
import { nearEdges } from './register.js'

/** A circle fitted to points in a plane (Kåsa's algebraic fit): { cx, cy, r, rms }, or null. */
export function fitCircle(xs, ys) {
  const n = xs.length
  if (n < 6) return null
  // x² + y² + D x + E y + F = 0, least squares through the normal equations.
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sxz = 0, syz = 0, sz = 0
  for (let i = 0; i < n; i++) {
    const x = xs[i]
    const y = ys[i]
    const z = x * x + y * y
    sxx += x * x
    sxy += x * y
    syy += y * y
    sx += x
    sy += y
    sxz += x * z
    syz += y * z
    sz += z
  }
  // [sxx sxy sx; sxy syy sy; sx sy n] [D E F] = -[sxz syz sz]
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]
  const b = [-sxz, -syz, -sz]
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  const d = det(A)
  if (Math.abs(d) < 1e-12) return null
  const col = (k) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)))
  const [D, E, F] = [0, 1, 2].map((k) => det(col(k)) / d)
  const cx = -D / 2
  const cy = -E / 2
  const r2 = cx * cx + cy * cy - F
  if (!(r2 > 0)) return null
  const r = Math.sqrt(r2)
  let e = 0
  for (let i = 0; i < n; i++) e += (Math.hypot(xs[i] - cx, ys[i] - cy) - r) ** 2
  return { cx, cy, r, rms: Math.sqrt(e / n) }
}

/** A click within this (mm) of a marker a marker file lists lands on its centre. */
const LISTED_REACH = 3

/**
 * Where a click at `point` should land: { at, kind: 'dot' | 'hole', d (its width, mm) }, or null to leave it as it
 * fell. cloud: the cleaned cloud (positions, colours). reach: how far round the click to look, mm. listed: markers'
 * centres the scans' marker files give (K69: Revo Scan cuts its markers out of its points), taken first where one
 * lies within LISTED_REACH of the click.
 */
export function snapAt(cloud, point, { reach = 8, listed = [] } = {}) {
  const P = cloud.positions
  const [px, py, pz] = point.map(Number)
  let near = null
  let nd = LISTED_REACH
  for (const c of listed) {
    const d = Math.hypot(c[0] - px, c[1] - py, c[2] - pz)
    if (d < nd) {
      nd = d
      near = c
    }
  }
  if (near) return { at: near.map((v) => +v.toFixed(4)), kind: 'dot', d: null }
  // The points round the click.
  const idx = []
  const r2 = reach * reach
  for (let i = 0; i < cloud.count; i++) {
    const dx = P[3 * i] - px
    const dy = P[3 * i + 1] - py
    const dz = P[3 * i + 2] - pz
    if (dx * dx + dy * dy + dz * dz <= r2) idx.push(i)
  }
  if (idx.length < 30) return null
  const local = {
    count: idx.length,
    positions: Float32Array.from(idx.flatMap((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]])),
    colors: cloud.colors ? Uint8Array.from(idx.flatMap((i) => [cloud.colors[3 * i], cloud.colors[3 * i + 1], cloud.colors[3 * i + 2]])) : null,
    normals: null,
  }
  // A marker dot under it: its centre.
  try {
    const dots = findDots(local, { find: ['shape', 'colour', 'holes'] }).dots
    const near = dots.filter((d) => Math.hypot(d.centre[0] - px, d.centre[1] - py, d.centre[2] - pz) <= d.d / 2 + 1).sort((a, b) => a.score - b.score).pop()
    if (near) return { at: near.centre.map((v) => +v.toFixed(4)), kind: 'dot', d: near.d }
  } catch {
    /* too few points for the dot finder */
  }
  // A round rim near it: the points where the surface stops or turns sharply, a circle fitted to them across the
  // plane round the click.
  const sp = spacingOf(local.positions, local.count)
  const grid = gridFor(local, sp)
  const fits = localFits(local, grid, 12)
  const edge = nearEdges(local.positions, fits.normals, local.count, new Grid(local.positions, local.count, 3 * sp), 3 * sp)
  const L = local.positions
  const plane = fitPlane(L, Array.from({ length: local.count }, (_, i) => i))
  const n = plane.normal
  // Edge points well inside the ball looked in (its own border reads as an edge), and near the clicked surface's
  // height (a bore's wall further down turns sharply too).
  const inner = reach - Math.max(1.5, 3 * sp)
  const hClick = (px - plane.point[0]) * n[0] + (py - plane.point[1]) * n[1] + (pz - plane.point[2]) * n[2]
  const rim = []
  for (let i = 0; i < local.count; i++) {
    if (!(edge[i] || fits.variation[i] > 0.05)) continue
    if (Math.hypot(L[3 * i] - px, L[3 * i + 1] - py, L[3 * i + 2] - pz) > inner) continue
    const h = (L[3 * i] - plane.point[0]) * n[0] + (L[3 * i + 1] - plane.point[1]) * n[1] + (L[3 * i + 2] - plane.point[2]) * n[2]
    if (Math.abs(h - hClick) > Math.max(1, 4 * sp)) continue
    rim.push(i)
  }
  if (rim.length < 12) return null
  const ref = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  let u = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]]
  const lu = Math.hypot(...u)
  u = u.map((x) => x / lu)
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
  const o = plane.point
  const xs = rim.map((i) => (L[3 * i] - o[0]) * u[0] + (L[3 * i + 1] - o[1]) * u[1] + (L[3 * i + 2] - o[2]) * u[2])
  const ys = rim.map((i) => (L[3 * i] - o[0]) * v[0] + (L[3 * i + 1] - o[1]) * v[1] + (L[3 * i + 2] - o[2]) * v[2])
  const c = fitCircle(xs, ys)
  if (!c || c.r < 0.5 || c.r > reach || c.rms > 0.15 * c.r) return null
  // The click within the rim (or just past it), and the rim seen most of the way round.
  const qx = (px - o[0]) * u[0] + (py - o[1]) * u[1] + (pz - o[2]) * u[2]
  const qy = (px - o[0]) * v[0] + (py - o[1]) * v[1] + (pz - o[2]) * v[2]
  if (Math.hypot(qx - c.cx, qy - c.cy) > 1.3 * c.r) return null
  const sectors = new Set(xs.map((x, k) => Math.floor(((Math.atan2(ys[k] - c.cy, x - c.cx) + Math.PI) / (2 * Math.PI)) * 12) % 12))
  if (sectors.size < 8) return null
  // The centre on the plane, at the rim's own height.
  const h = rim.reduce((s, i) => s + (L[3 * i] - o[0]) * n[0] + (L[3 * i + 1] - o[1]) * n[1] + (L[3 * i + 2] - o[2]) * n[2], 0) / rim.length
  const at = [0, 1, 2].map((a) => +(o[a] + c.cx * u[a] + c.cy * v[a] + h * n[a]).toFixed(4))
  return { at, kind: 'hole', d: +(2 * c.r).toFixed(3) }
}
