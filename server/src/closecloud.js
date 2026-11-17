// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A point cloud closed into one solid skin, here, when the engine's wrap
// cannot: a part scanned standing on its end leaves that end open, and a
// ball rolled round the points gets in through the opening and carves the
// part hollow at every size.
//
// Inside and outside are told by the points' normals (Revo Scan writes them,
// facing out): near the points the surface is each point's own tangent
// plane; away from them, a point is inside where the points' generalised
// winding number round it is over a half (Barill et al., "Fast winding
// numbers for soups and clouds", 2018) — which closes an opening the
// scanner left with the surface that spans its rim. The skin is drawn
// through a grid (surface nets) and written as an STL for Banana Scan to
// open like any scan.

import fs from 'node:fs'
import { localRadii, medianSpacing } from './pointcloud.js'

const FOUR_PI = 4 * Math.PI

/** A tree of the points for the winding number: far clusters count as one dipole. */
function windingTree(P, N, area, n) {
  const idx = Int32Array.from({ length: n }, (_, i) => i)
  const nodes = []
  const build = (lo, hi) => {
    let cx = 0, cy = 0, cz = 0, A = 0, dx = 0, dy = 0, dz = 0
    for (let k = lo; k < hi; k++) {
      const i = idx[k]
      const a = area[i]
      cx += a * P[3 * i]; cy += a * P[3 * i + 1]; cz += a * P[3 * i + 2]; A += a
      dx += a * N[3 * i]; dy += a * N[3 * i + 1]; dz += a * N[3 * i + 2]
    }
    cx /= A; cy /= A; cz /= A
    let r = 0
    const lo3 = [Infinity, Infinity, Infinity]
    const hi3 = [-Infinity, -Infinity, -Infinity]
    for (let k = lo; k < hi; k++) {
      const i = idx[k]
      r = Math.max(r, Math.hypot(P[3 * i] - cx, P[3 * i + 1] - cy, P[3 * i + 2] - cz))
      for (let a = 0; a < 3; a++) {
        lo3[a] = Math.min(lo3[a], P[3 * i + a])
        hi3[a] = Math.max(hi3[a], P[3 * i + a])
      }
    }
    const node = { c: [cx, cy, cz], d: [dx, dy, dz], r, lo, hi, kids: null }
    nodes.push(node)
    if (hi - lo > 24) {
      // Split along the longest side at its middle (median by partial sort).
      const ax = [0, 1, 2].reduce((b, a) => (hi3[a] - lo3[a] > hi3[b] - lo3[b] ? a : b), 0)
      const part = Array.from(idx.subarray(lo, hi)).sort((a, b) => P[3 * a + ax] - P[3 * b + ax])
      idx.set(part, lo)
      const mid = (lo + hi) >> 1
      node.kids = [build(lo, mid), build(mid, hi)]
    }
    return node
  }
  const root = build(0, n)
  const wind = (node, x, y, z) => {
    const ex = node.c[0] - x, ey = node.c[1] - y, ez = node.c[2] - z
    const dist = Math.hypot(ex, ey, ez)
    if (node.r < 0.4 * dist) return (node.d[0] * ex + node.d[1] * ey + node.d[2] * ez) / (FOUR_PI * dist * dist * dist)
    if (node.kids) return wind(node.kids[0], x, y, z) + wind(node.kids[1], x, y, z)
    let w = 0
    for (let k = node.lo; k < node.hi; k++) {
      const i = idx[k]
      const qx = P[3 * i] - x, qy = P[3 * i + 1] - y, qz = P[3 * i + 2] - z
      const d = Math.max(Math.hypot(qx, qy, qz), 1e-9)
      w += (area[i] * (N[3 * i] * qx + N[3 * i + 1] * qy + N[3 * i + 2] * qz)) / (FOUR_PI * d * d * d)
    }
    return w
  }
  return (x, y, z) => wind(root, x, y, z)
}

/**
 * The cloud { positions, normals (outward), count } as a closed mesh:
 * { positions, triangles, cell, inferredArea (mm², file units²: surface
 * drawn where there were no points) }. maxCells bounds the grid.
 */
export function closeCloud({ positions: P, normals: N, count: n }, { maxCells = 8e6 } = {}) {
  const spacing = medianSpacing(P, n)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], P[3 * i + a])
    hi[a] = Math.max(hi[a], P[3 * i + a])
  }
  const span = [0, 1, 2].map((a) => hi[a] - lo[a])
  let h = Math.max(1.5 * spacing, 1e-6)
  while (((span[0] + 8 * h) * (span[1] + 8 * h) * (span[2] + 8 * h)) / (h * h * h) > maxCells) h *= 1.1
  const R = 2 * h
  const o = lo.map((c) => c - 4 * h)
  const dims = span.map((s) => Math.ceil((s + 8 * h) / h) + 1)
  const [nx, ny, nz] = dims
  const G = nx * ny * nz
  const gi = (i, j, k) => (k * ny + j) * nx + i
  // Near the points: each grid node's nearest point within R, and the signed distance to its tangent plane.
  const best = new Float32Array(G).fill(Infinity)
  const f = new Float32Array(G)
  const reach = Math.ceil(R / h)
  for (let p = 0; p < n; p++) {
    const px = P[3 * p], py = P[3 * p + 1], pz = P[3 * p + 2]
    const ci = Math.round((px - o[0]) / h), cj = Math.round((py - o[1]) / h), ck = Math.round((pz - o[2]) / h)
    for (let k = Math.max(0, ck - reach); k <= Math.min(nz - 1, ck + reach); k++) {
      const z = o[2] + k * h
      for (let j = Math.max(0, cj - reach); j <= Math.min(ny - 1, cj + reach); j++) {
        const y = o[1] + j * h
        for (let i = Math.max(0, ci - reach); i <= Math.min(nx - 1, ci + reach); i++) {
          const x = o[0] + i * h
          const d = Math.hypot(x - px, y - py, z - pz)
          const g = gi(i, j, k)
          if (d < R && d < best[g]) {
            best[g] = d
            f[g] = (x - px) * N[3 * p] + (y - py) * N[3 * p + 1] + (z - pz) * N[3 * p + 2]
          }
        }
      }
    }
  }
  // Away from them: the winding number, on a coarser grid and read between its nodes.
  const radii = localRadii(P, n, 6)
  const area = new Float32Array(n)
  for (let i = 0; i < n; i++) area[i] = (Math.PI * radii[i] * radii[i]) / 6
  const W = windingTree(P, N, area, n)
  const s = 3
  const cd = dims.map((d) => Math.ceil((d - 1) / s) + 1)
  const cw = new Float32Array(cd[0] * cd[1] * cd[2])
  for (let k = 0; k < cd[2]; k++) for (let j = 0; j < cd[1]; j++) for (let i = 0; i < cd[0]; i++) {
    cw[(k * cd[1] + j) * cd[0] + i] = W(o[0] + i * s * h, o[1] + j * s * h, o[2] + k * s * h)
  }
  const wAt = (i, j, k) => {
    const fx = i / s, fy = j / s, fz = k / s
    const i0 = Math.min(cd[0] - 2, Math.floor(fx)), j0 = Math.min(cd[1] - 2, Math.floor(fy)), k0 = Math.min(cd[2] - 2, Math.floor(fz))
    const tx = fx - i0, ty = fy - j0, tz = fz - k0
    const c = (a, b, d) => cw[((k0 + d) * cd[1] + (j0 + b)) * cd[0] + (i0 + a)]
    const x00 = c(0, 0, 0) * (1 - tx) + c(1, 0, 0) * tx
    const x10 = c(0, 1, 0) * (1 - tx) + c(1, 1, 0) * tx
    const x01 = c(0, 0, 1) * (1 - tx) + c(1, 0, 1) * tx
    const x11 = c(0, 1, 1) * (1 - tx) + c(1, 1, 1) * tx
    return (x00 * (1 - ty) + x10 * ty) * (1 - tz) + (x01 * (1 - ty) + x11 * ty) * tz
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const g = gi(i, j, k)
    if (best[g] === Infinity) f[g] = wAt(i, j, k) > 0.5 ? -R : R
  }
  // The grid's border is outside, whatever the winding said.
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) f[gi(i, j, k)] = R
  }
  const mesh = surfaceNets(f, dims, o, h)
  // Surface drawn where there were no points: its triangles' area, a vertex or more far from any.
  const far = (v) => best[gi(...[0, 1, 2].map((a) => Math.min(dims[a] - 1, Math.max(0, Math.round((mesh.positions[3 * v + a] - o[a]) / h)))))] === Infinity
  let inferredArea = 0
  const T = mesh.triangles
  const Q = mesh.positions
  for (let t = 0; t < T.length; t += 3) {
    if (!far(T[t]) && !far(T[t + 1]) && !far(T[t + 2])) continue
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const e1 = [Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]]
    const e2 = [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]
    inferredArea += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2
  }
  return { ...mesh, cell: h, spacing, inferredArea }
}

/** Surface nets on a grid of signed values (negative inside): a vertex per cell the surface crosses, a quad per crossed grid edge. */
export function surfaceNets(f, [nx, ny, nz], o, h) {
  const gi = (i, j, k) => (k * ny + j) * nx + i
  const cx = nx - 1, cy = ny - 1, cz = nz - 1
  const ci = (i, j, k) => (k * cy + j) * cx + i
  const cellVert = new Int32Array(cx * cy * cz).fill(-1)
  const pos = []
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const v = new Float64Array(8)
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let neg = 0
    for (let c = 0; c < 8; c++) {
      v[c] = f[gi(i + C[c][0], j + C[c][1], k + C[c][2])]
      if (v[c] < 0) neg++
    }
    if (neg === 0 || neg === 8) continue
    let sx = 0, sy = 0, sz = 0, m = 0
    for (const [a, b] of E) {
      if (v[a] < 0 === v[b] < 0) continue
      const t = v[a] / (v[a] - v[b])
      sx += C[a][0] + t * (C[b][0] - C[a][0])
      sy += C[a][1] + t * (C[b][1] - C[a][1])
      sz += C[a][2] + t * (C[b][2] - C[a][2])
      m++
    }
    cellVert[ci(i, j, k)] = pos.length / 3
    pos.push(o[0] + (i + sx / m) * h, o[1] + (j + sy / m) * h, o[2] + (k + sz / m) * h)
  }
  const tris = []
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) tris.push(a, d, c, a, c, b)
    else tris.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < cz; k++) for (let j = 1; j < cy; j++) for (let i = 0; i < cx; i++) {
    const a = f[gi(i, j, k)], b = f[gi(i + 1, j, k)]
    if (a < 0 !== b < 0) quad(cellVert[ci(i, j - 1, k - 1)], cellVert[ci(i, j, k - 1)], cellVert[ci(i, j, k)], cellVert[ci(i, j - 1, k)], !(a < 0))
  }
  for (let k = 1; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 1; i < cx; i++) {
    const a = f[gi(i, j, k)], b = f[gi(i, j + 1, k)]
    if (a < 0 !== b < 0) quad(cellVert[ci(i - 1, j, k - 1)], cellVert[ci(i - 1, j, k)], cellVert[ci(i, j, k)], cellVert[ci(i, j, k - 1)], !(a < 0))
  }
  for (let k = 0; k < cz; k++) for (let j = 1; j < cy; j++) for (let i = 1; i < cx; i++) {
    const a = f[gi(i, j, k)], b = f[gi(i, j, k + 1)]
    if (a < 0 !== b < 0) quad(cellVert[ci(i - 1, j - 1, k)], cellVert[ci(i, j - 1, k)], cellVert[ci(i, j, k)], cellVert[ci(i - 1, j, k)], !(a < 0))
  }
  return { positions: Float64Array.from(pos), triangles: Uint32Array.from(tris) }
}

/** A closed mesh as a binary STL. */
export function writeMeshStl(file, { positions: P, triangles: T }) {
  const n = T.length / 3
  const buf = Buffer.alloc(84 + n * 50)
  buf.write('Scan2CAD Local: point cloud closed', 0, 'latin1')
  buf.writeUInt32LE(n, 80)
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50
    const [a, b, c] = [3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2]]
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...nn) || 1
    for (let k = 0; k < 3; k++) buf.writeFloatLE(nn[k] / l, o + 4 * k)
    for (const [q, v] of [a, b, c].entries()) for (let k = 0; k < 3; k++) buf.writeFloatLE(P[v + k], o + 12 + 12 * q + 4 * k)
  }
  fs.writeFileSync(file, buf)
}
