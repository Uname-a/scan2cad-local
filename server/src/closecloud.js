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
// open like any scan — without the surface drawn across a side never
// scanned: it is a guess that bows and wanders, and left on it would be
// measured, fitted and scored as if it had been scanned. The scan is open
// there, as a mesh of it would be; small gaps stay closed.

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
 * drawn where there were no points), scanned (the triangles but for what was
 * drawn across a side never scanned), openArea (what those left out cover) }.
 * maxCells bounds the grid.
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
  const mesh = withoutCrumbs(manifoldMesh(surfaceNets(f, dims, o, h)))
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
  return { ...mesh, cell: h, spacing, inferredArea, ...scannedOf(mesh, { P, N, n, h, spacing }) }
}

/** The size under which a piece of the skin apart from the rest is a crumb: Mesh Doctor's own (meshing.js pieceSize). */
export const CRUMB_MM = 3

/**
 * The skin without its crumbs: pieces apart from the rest (no vertex shared) whose box is under CRUMB_MM across, never
 * the largest. Each is closed on its own, so taking it leaves no hole; left, Mesh Doctor found hundreds on a part
 * (282 on the cap) and spent 13 s mending them (CLEANUP.md K45). Returns the mesh with { crumbs: how many went }.
 */
export function withoutCrumbs(mesh, size = CRUMB_MM) {
  const { positions: Q, triangles: T } = mesh
  const nV = Q.length / 3
  const nT = T.length / 3
  const par = new Int32Array(nV)
  for (let i = 0; i < nV; i++) par[i] = i
  const find = (x) => {
    while (par[x] !== x) x = par[x] = par[par[x]]
    return x
  }
  for (let t = 0; t < nT; t++) {
    const r = find(T[3 * t])
    par[find(T[3 * t + 1])] = r
    par[find(T[3 * t + 2])] = r
  }
  const lo = new Map()
  const hi = new Map()
  const count = new Map()
  for (let t = 0; t < nT; t++) {
    const r = find(T[3 * t])
    count.set(r, (count.get(r) ?? 0) + 1)
    if (!lo.has(r)) {
      lo.set(r, [Infinity, Infinity, Infinity])
      hi.set(r, [-Infinity, -Infinity, -Infinity])
    }
    const l = lo.get(r)
    const u = hi.get(r)
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      const x = Q[3 * T[3 * t + k] + a]
      if (x < l[a]) l[a] = x
      if (x > u[a]) u[a] = x
    }
  }
  let biggest = -1
  for (const [r, n] of count) if (biggest < 0 || n > count.get(biggest)) biggest = r
  const crumb = new Set()
  for (const [r, l] of lo) if (r !== biggest && Math.hypot(hi.get(r)[0] - l[0], hi.get(r)[1] - l[1], hi.get(r)[2] - l[2]) < size) crumb.add(r)
  if (!crumb.size) return { ...mesh, crumbs: 0 }
  const kept = new Uint32Array(T.length)
  let n = 0
  for (let t = 0; t < nT; t++) {
    if (crumb.has(find(T[3 * t]))) continue
    kept[n++] = T[3 * t]
    kept[n++] = T[3 * t + 1]
    kept[n++] = T[3 * t + 2]
  }
  return { ...mesh, triangles: kept.slice(0, n), crumbs: crumb.size }
}

/** How far past the last points, in their spacing, the skin goes on at an opening's rim. */
const PAST = 1
/** The most rings of triangles peeled off there: as far as the skin is drawn from the last points, two cells. */
const PEEL = 3

/**
 * The skin without what was drawn across a side never scanned: triangles with
 * no point near, or near only the rim's, facing another way than the points
 * there do (the skin turning in across the opening). A drawn patch smaller
 * than minShare of the skin, a gap between passes, stays; one that touches
 * nothing scanned, a bubble inside the part, goes. Round an opening the skin
 * is peeled back to the last points: carried on past them it would make the
 * part's side longer than it was scanned. Returns { scanned, openArea }.
 */
function scannedOf({ positions: Q, triangles: T }, { P, N, n, h, spacing }, { minShare = 0.005 } = {}) {
  // The points by cells of the reach looked in: a triangle's nearest point.
  const reach = Math.max(2 * spacing, 1.2 * h)
  const key = (x, y, z) => `${Math.floor(x / reach)},${Math.floor(y / reach)},${Math.floor(z / reach)}`
  const cells = new Map()
  for (let i = 0; i < n; i++) {
    const k = key(P[3 * i], P[3 * i + 1], P[3 * i + 2])
    const c = cells.get(k)
    if (c) c.push(i)
    else cells.set(k, [i])
  }
  const tn = T.length / 3
  const drawn = new Uint8Array(tn)
  const toPoint = new Float64Array(tn)
  const area = new Float64Array(tn)
  let total = 0
  for (let t = 0; t < tn; t++) {
    const [a, b, c] = [3 * T[3 * t], 3 * T[3 * t + 1], 3 * T[3 * t + 2]]
    const e1 = [Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]]
    const e2 = [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]
    const m = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...m)
    area[t] = l / 2
    total += l / 2
    const p = [0, 1, 2].map((k) => (Q[a + k] + Q[b + k] + Q[c + k]) / 3)
    const at = p.map((v) => Math.floor(v / reach))
    let best = reach
    let near = -1
    // The points facing as the triangle does, of those in reach: at an edge both faces' points are.
    let facing = false
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const q of cells.get(`${at[0] + i},${at[1] + j},${at[2] + k}`) ?? []) {
        const d = Math.hypot(P[3 * q] - p[0], P[3 * q + 1] - p[1], P[3 * q + 2] - p[2])
        if (d >= reach) continue
        if (l > 0 && (m[0] * N[3 * q] + m[1] * N[3 * q + 1] + m[2] * N[3 * q + 2]) / l > 0.5) facing = true
        if (d < best) {
          best = d
          near = q
        }
      }
    }
    toPoint[t] = near < 0 ? Infinity : best
    if (near < 0 || !facing) drawn[t] = 1
  }
  // The drawn patches: triangles sharing an edge, gathered.
  const byEdge = new Map()
  const parent = Int32Array.from({ length: tn }, (_, t) => t)
  const root = (t) => {
    while (parent[t] !== t) t = parent[t] = parent[parent[t]]
    return t
  }
  for (let t = 0; t < tn; t++) {
    if (!drawn[t]) continue
    for (let k = 0; k < 3; k++) {
      const [u, v] = [T[3 * t + k], T[3 * t + ((k + 1) % 3)]]
      const e = u < v ? u * 4294967296 + v : v * 4294967296 + u
      const o = byEdge.get(e)
      if (o === undefined) byEdge.set(e, t)
      else parent[root(t)] = root(o)
    }
  }
  const onScanned = new Uint8Array(Q.length / 3)
  for (let t = 0; t < tn; t++) if (!drawn[t]) for (let k = 0; k < 3; k++) onScanned[T[3 * t + k]] = 1
  const patch = new Map()
  const touches = new Set()
  for (let t = 0; t < tn; t++) {
    if (!drawn[t]) continue
    const r = root(t)
    patch.set(r, (patch.get(r) ?? 0) + area[t])
    if (onScanned[T[3 * t]] || onScanned[T[3 * t + 1]] || onScanned[T[3 * t + 2]]) touches.add(r)
  }
  // 1: an opening's; 2: a bubble's.
  const gone = new Uint8Array(tn)
  let openArea = 0
  for (let t = 0; t < tn; t++) {
    if (!drawn[t]) continue
    const r = root(t)
    gone[t] = !touches.has(r) ? 2 : patch.get(r) > minShare * total ? 1 : 0
    if (gone[t] === 1) openArea += area[t]
  }
  // Peeled back from the openings, a ring at a time, while the skin there lies past the last points.
  const at = new Map()
  for (let t = 0; t < tn; t++) if (!gone[t]) for (let k = 0; k < 3; k++) (at.get(T[3 * t + k]) ?? at.set(T[3 * t + k], []).get(T[3 * t + k])).push(t)
  // No further than the skin could have run on: points strewn at random have sparse places all over, which join up.
  let rim = []
  for (let t = 0; t < tn; t++) if (gone[t] === 1) rim.push(t)
  for (let ring = 0; ring < PEEL && rim.length; ring++) {
    const next = []
    for (const t of rim) {
      for (let k = 0; k < 3; k++) {
        for (const o of at.get(T[3 * t + k]) ?? []) {
          if (gone[o] || toPoint[o] <= PAST * spacing) continue
          gone[o] = 1
          openArea += area[o]
          next.push(o)
        }
      }
    }
    rim = next
  }
  const scanned = []
  for (let t = 0; t < tn; t++) if (!gone[t]) scanned.push(T[3 * t], T[3 * t + 1], T[3 * t + 2])
  return { scanned: Uint32Array.from(scanned), openArea }
}

/** Surface nets on a grid of signed values (negative inside): a vertex per cell the surface crosses, a quad per crossed grid edge. */
/** How far inside its cell a surface-nets vertex is held, in cells. */
const INSET = 0.01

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
    // Held a hair inside its own cell: where the surface passes through a grid node, the cells round it all put their
    // vertex on it, and their triangles had no area, faults Mesh Doctor spent 14 s mending (CLEANUP.md K45). A
    // hundredth of a cell moves none further than that.
    const inside = (x) => Math.min(1 - INSET, Math.max(INSET, x))
    pos.push(o[0] + (i + inside(sx / m)) * h, o[1] + (j + inside(sy / m)) * h, o[2] + (k + inside(sz / m)) * h)
  }
  const tris = []
  // A triangle's shape: its area over its longest edge squared (0 for a sliver).
  const shape = (a, b, c) => {
    const ux = pos[3 * b] - pos[3 * a], uy = pos[3 * b + 1] - pos[3 * a + 1], uz = pos[3 * b + 2] - pos[3 * a + 2]
    const vx = pos[3 * c] - pos[3 * a], vy = pos[3 * c + 1] - pos[3 * a + 1], vz = pos[3 * c + 2] - pos[3 * a + 2]
    const wx = vx - ux, wy = vy - uy, wz = vz - uz
    const L = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz)
    return L > 0 ? Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2 / L : 0
  }
  // Each quad cut along the diagonal that leaves the better triangles: the other could leave a sliver, a fault Mesh
  // Doctor then mends (CLEANUP.md K45).
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) [b, d] = [d, b]
    if (Math.min(shape(a, b, c), shape(a, c, d)) >= Math.min(shape(a, b, d), shape(b, c, d))) tris.push(a, b, c, a, c, d)
    else tris.push(a, b, d, b, c, d)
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

/**
 * A grid's surface made manifold. Surface nets puts one vertex in a cell however the surface crosses it, so where two
 * sides of a thin wall, or two parts of the skin, meet in one cell, an edge is four triangles' and a vertex two fans'
 * (Merge_05 at a 0.51 mm cell: 1,758 such edges), which Mesh Doctor counts as faults and mends by cutting holes. Here
 * each such edge's four triangles are paired round it, two by two, so that each pair closes off a wedge of the
 * outside (the skin carries on past the place on either side), and every vertex is given a copy for each fan of
 * triangles that meet at it across ordinary edges. An STL has no vertices of its own, its corners joined where they
 * fall on the same spot, so a copy is moved nudge of the way to its own fan's middle, to stay apart. An edge of three triangles, or
 * five or more, is left as it is. Returns { positions, triangles, split: the edges paired }.
 */
export function manifoldMesh({ positions: Q, triangles: T }, nudge = 0.1) {
  const tn = T.length / 3
  const next = (c) => c - (c % 3) + ((c % 3) + 1) % 3
  // Each edge's half-edges, a corner c being the edge from T[c] to T[next(c)].
  const edges = new Map()
  for (let c = 0; c < 3 * tn; c++) {
    const u = T[c], v = T[next(c)]
    const e = u < v ? u * 4294967296 + v : v * 4294967296 + u
    const l = edges.get(e)
    if (l) l.push(c)
    else edges.set(e, [c])
  }
  const parent = Int32Array.from({ length: 3 * tn }, (_, c) => c)
  const root = (c) => {
    while (parent[c] !== c) c = parent[c] = parent[parent[c]]
    return c
  }
  const join = (a, b) => {
    a = root(a)
    b = root(b)
    if (a !== b) parent[b] = a
  }
  // Two triangles joined across an edge they run along either way: the corners at each end are one vertex.
  const link = (c1, c2) => {
    join(c1, next(c2))
    join(next(c1), c2)
  }
  const sub = (a, b) => [Q[3 * a] - Q[3 * b], Q[3 * a + 1] - Q[3 * b + 1], Q[3 * a + 2] - Q[3 * b + 2]]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  // Which way the triangles face: out where the skin's signed volume is positive.
  let vol = 0
  for (let t = 0; t < tn; t++) vol += dot([Q[3 * T[3 * t]], Q[3 * T[3 * t] + 1], Q[3 * T[3 * t] + 2]], cross(sub(T[3 * t + 1], T[3 * t]), sub(T[3 * t + 2], T[3 * t])))
  const out = vol >= 0 ? 1 : -1
  let split = 0
  // Each edge paired: a corner of its first pair, and the second pair's two.
  const pairs = []
  for (const l of edges.values()) {
    if (l.length === 2) {
      if (T[l[0]] === T[next(l[1])]) link(l[0], l[1])
      continue
    }
    if (l.length !== 4) continue
    // Round the edge, by the angle of each triangle's third corner about it.
    const u = Math.min(T[l[0]], T[next(l[0])])
    const v = Math.max(T[l[0]], T[next(l[0])])
    const d = sub(v, u)
    const dl = Math.hypot(...d) || 1
    const ax = d.map((x) => x / dl)
    const off = (c) => {
      const r = sub(T[next(next(c))], u)
      const s = dot(r, ax)
      return [r[0] - s * ax[0], r[1] - s * ax[1], r[2] - s * ax[2]]
    }
    const e1 = off(l[0])
    const e1l = Math.hypot(...e1) || 1
    const b1 = e1.map((x) => x / e1l)
    const b2 = cross(ax, b1)
    const round = l.map((c) => {
      const r = off(c)
      return { c, a: Math.atan2(dot(r, b2), dot(r, b1)), fwd: T[c] === u }
    }).sort((p, q) => p.a - q.a)
    // Paired with a neighbour round the edge that runs it the other way: of the two ways, the one that can (two
    // sheets crossing alternate, so either can), else the one whose wedges are the outside.
    const can = [0, 1].filter((f) => round[f].fwd !== round[f + 1].fwd && round[(f + 2) % 4].fwd !== round[(f + 3) % 4].fwd)
    if (!can.length) continue
    let first = can[0]
    if (can.length === 2) {
      // The wedge from round[0] to round[1]: outside where round[0] faces into it.
      const mid = (round[0].a + round[1].a) / 2
      const bis = [0, 1, 2].map((k) => Math.cos(mid) * b1[k] + Math.sin(mid) * b2[k])
      const c0 = round[0].c
      const n0 = cross(sub(T[next(c0)], T[c0]), sub(T[next(next(c0))], T[c0]))
      first = out * dot(n0, bis) > 0 ? 0 : 1
    }
    link(round[first].c, round[first + 1].c)
    link(round[(first + 2) % 4].c, round[(first + 3) % 4].c)
    pairs.push(round[first].c, round[(first + 2) % 4].c, round[(first + 3) % 4].c)
    split++
  }
  // A vertex for each set of corners joined; a vertex of several, each copy nudged towards its own triangles.
  const id = new Int32Array(3 * tn).fill(-1)
  const copies = new Map()
  let count = 0
  const at = []
  for (let c = 0; c < 3 * tn; c++) {
    const r = root(c)
    if (id[r] < 0) {
      id[r] = count++
      at.push(T[c])
      copies.set(T[c], (copies.get(T[c]) ?? 0) + 1)
    }
  }
  const P = new Float64Array(3 * count)
  const pull = new Float64Array(3 * count)
  const fan = new Uint32Array(count)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = Q[3 * at[i] + k]
  const tris = new Uint32Array(3 * tn)
  for (let c = 0; c < 3 * tn; c++) {
    const i = id[root(c)]
    tris[c] = i
    if (copies.get(T[c]) > 1) {
      const t = c - (c % 3)
      fan[i]++
      for (let k = 0; k < 3; k++) pull[3 * i + k] += (Q[3 * T[t] + k] + Q[3 * T[t + 1] + k] + Q[3 * T[t + 2] + k]) / 3 - Q[3 * T[c] + k]
    }
  }
  for (let i = 0; i < count; i++) {
    if (copies.get(at[i]) < 2) continue
    for (let k = 0; k < 3; k++) P[3 * i + k] += (nudge * pull[3 * i + k]) / fan[i]
  }
  // An edge paired whose ends are still one vertex each (the skin goes on round them, so no copy parts it): the second
  // pair's edge split at its middle, nudged towards that pair's triangles, so the two pairs no longer share an edge.
  const more = []
  const mids = []
  for (let j = 0; j < pairs.length; j += 3) {
    const [a, b1, b2] = [pairs[j], pairs[j + 1], pairs[j + 2]]
    const x = tris[b1], y = tris[next(b1)]
    if (!((tris[a] === x && tris[next(a)] === y) || (tris[a] === y && tris[next(a)] === x))) continue
    const w1 = tris[next(next(b1))], w2 = tris[next(next(b2))]
    const m = count + mids.length / 3
    const mid = [0, 1, 2].map((k) => (P[3 * x + k] + P[3 * y + k]) / 2)
    mids.push(...mid.map((v, k) => v + nudge * ((P[3 * w1 + k] + P[3 * w2 + k]) / 2 - v)))
    // x→y in b1's triangle, y→x in b2's: each made two, through m.
    tris[next(b1)] = m
    more.push(m, y, w1)
    tris[next(b2)] = m
    more.push(m, x, w2)
  }
  if (!mids.length) return { positions: P, triangles: tris, split }
  const all = new Float64Array(P.length + mids.length)
  all.set(P)
  all.set(mids, P.length)
  const allT = new Uint32Array(tris.length + more.length)
  allT.set(tris)
  allT.set(more, tris.length)
  return { positions: all, triangles: allT, split }
}

/** A mesh as a binary STL. */
export function writeMeshStl(file, { positions: P, triangles: T }) {
  const n = T.length / 3
  const buf = Buffer.alloc(84 + n * 50)
  buf.write('Scan2CAD Local: point cloud meshed', 0, 'latin1')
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
