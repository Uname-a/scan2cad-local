// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What a cleanup does to the points themselves (CLEANUP.md K6, K10, K11,
// K12): stray points taken out, doubled layers of passes that did not line
// up taken down to one, the scatter smoothed onto the surface, the cloud
// thinned. Each keeps the points' order (store.js pick), so the result's
// first N points stay an even sample, and each is a function of the cloud
// and its numbers alone, so the list can be played again.

import { Grid, eigen3, gridFor, localFits, spacingOf } from './grid.js'
import { components } from './clusters.js'

const median = (a) => {
  const v = Array.from(a).filter(Number.isFinite).sort((x, y) => x - y)
  return v.length ? v[Math.floor(v.length / 2)] : 0
}

// ---------------------------------------------------------------- K6: stray points

/** The strengths Simple offers, as how many standard deviations past the mean a point's distance may run. */
export const STRAY_SIGMA = { light: 3, medium: 2.2, strong: 1.5 }

/** A point past the limit is kept when its mean distance is within this many times its neighbours'. */
const LOCAL = 1.3

/**
 * The stray points: a byte a point, 1 for a stray. statistical: a point whose mean distance to its k nearest is more
 * than sigma standard deviations past the cloud's mean; radius: a point with fewer than minNeighbours within radius
 * (mm). Both where both are given. Returns { mask, spacing, mean, sd, edges }.
 * - edges (CLEANUP.md K74): a surface's open edge is not a stray. A point there has neighbours on one side only, so
 *   its mean distance runs past the limit, and the scan's open foot, the rim of a bore not scanned through, the edge of
 *   every pass, went (the plate's foot: 1.5 % of the part). A point past the limit is kept when it lies on the plane
 *   of its neighbours and they on it, a flat patch, and its distance is under three times the mean: a floating speck
 *   is a ball of scatter, not a plane, and a lone point off a surface lies off its neighbours' plane. Kept too when its
 *   neighbours are about as far apart as it is (LOCAL): a thinner patch, a crease.
 */
export function strayPoints(cloud, { k = 8, sigma = 2.2, radius = null, minNeighbours = 0, edges = true } = {}) {
  const n = cloud.count
  const spacing = spacingOf(cloud.positions, n)
  const grid = gridFor(cloud, spacing)
  const mask = new Uint8Array(n)
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  const md = new Float32Array(n)
  let sum = 0
  let sum2 = 0
  let m = 0
  // Cell by cell (CLEANUP.md K51): the points of a cell ask after the same cells about them, still in the cache; in
  // the cloud's own order, shuffled, every one missed it (10 million points 152 s, 116 so).
  for (let t = 0; t < n; t++) {
    const i = grid.order[t]
    const f = grid.knn(i, k, idx, d2, 4)
    if (f < k) {
      md[i] = Infinity
      continue
    }
    let s = 0
    for (let a = 0; a < k; a++) s += Math.sqrt(d2[a])
    md[i] = s / k
    sum += md[i]
    sum2 += md[i] * md[i]
    m++
  }
  const mean = m ? sum / m : 0
  const sd = m ? Math.sqrt(Math.max(0, sum2 / m - mean * mean)) : 0
  const limit = mean + sigma * sd
  for (let i = 0; i < n; i++) if (!(md[i] <= limit)) mask[i] = 1
  let kept = 0
  if (edges && m) {
    const P = cloud.positions
    const ke = Math.max(k, 12)
    const ei = new Int32Array(ke)
    const ed = new Float64Array(ke)
    for (let i = 0; i < n; i++) {
      if (!mask[i] || !(md[i] <= 3 * mean)) continue
      const f = grid.knn(i, ke, ei, ed, 4)
      if (f < ke) continue
      // Its neighbours as far apart as it is: a thinner patch of the surface, or an edge or crease, not a point off
      // it (on 3aed2317, with the limit 1.3 times the mean, 1,482 points of the part went, spread over it).
      // Half of them within the limit themselves: a ball of a few points floating, each as far from the rest, is not.
      let nm = 0
      let nc = 0
      let within = 0
      for (let a = 0; a < k; a++) if (Number.isFinite(md[ei[a]])) {
        nm += md[ei[a]]
        nc++
        if (md[ei[a]] <= limit) within++
      }
      if (within >= k / 2 && md[i] <= LOCAL * (nm / nc)) {
        mask[i] = 0
        kept++
        continue
      }
      let cx = 0
      let cy = 0
      let cz = 0
      for (let a = 0; a < f; a++) {
        cx += P[3 * ei[a]]
        cy += P[3 * ei[a] + 1]
        cz += P[3 * ei[a] + 2]
      }
      cx /= f
      cy /= f
      cz /= f
      const c = [0, 0, 0, 0, 0, 0]
      for (let a = 0; a < f; a++) {
        const x = P[3 * ei[a]] - cx
        const y = P[3 * ei[a] + 1] - cy
        const z = P[3 * ei[a] + 2] - cz
        c[0] += x * x
        c[1] += x * y
        c[2] += x * z
        c[3] += y * y
        c[4] += y * z
        c[5] += z * z
      }
      const e = eigen3(c)
      // A flat patch: across it (the least) far under along it (the middle); a line of points is not one.
      if (!(e.values[0] <= 0.02 * e.values[1])) continue
      const nv = e.vectors[0]
      const off = Math.abs(nv[0] * (P[3 * i] - cx) + nv[1] * (P[3 * i + 1] - cy) + nv[2] * (P[3 * i + 2] - cz))
      if (off > 0.25 * md[i]) continue
      mask[i] = 0
      kept++
    }
  }
  if (radius > 0 && minNeighbours > 0) {
    const P = cloud.positions
    for (let i = 0; i < n; i++) {
      if (mask[i]) continue
      let c = -1
      grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], radius, () => ++c < minNeighbours)
      if (c < minNeighbours) mask[i] = 1
    }
  }
  return { mask, spacing, mean, sd, edges: kept }
}

// ---------------------------------------------------------------- K12: simplify

/** One point kept a cell of a grid this wide: the first of each cell in the cloud's order (an even sample stays one). */
function voxelKeep(cloud, cell, mask = new Uint8Array(cloud.count), only = null) {
  const g = new Grid(cloud.positions, cloud.count, cell)
  for (let s = 0; s < g.start.length; s++) {
    if (g.start[s] < 0) continue
    let best = -1
    for (let t = g.start[s], e = t + g.len[s]; t < e; t++) {
      const j = g.order[t]
      if (only && !only[j]) continue
      if (best < 0 || j < best) best = j
    }
    if (best >= 0) mask[best] = 1
  }
  return mask
}

/**
 * The points simplify keeps: a byte a point. uniform: one a cell of `spacing` mm; geometric: the same on smooth
 * ground, and half that spacing where the surface bends (edges, rounds, small features). With ratio (0–1: the share
 * to remove) in place of spacing, the spacing is found that removes about that share.
 */
export function simplifyMask(cloud, { method = 'uniform', spacing = null, ratio = null, count = null } = {}) {
  const n = cloud.count
  let bends = null
  if (method === 'geometric') {
    const sp = spacingOf(cloud.positions, n)
    const fits = localFits(cloud, gridFor(cloud, sp), 12)
    bends = new Uint8Array(n)
    for (let i = 0; i < n; i++) bends[i] = fits.variation[i] > 0.02 ? 1 : 0
  }
  const keepAt = (cell) => {
    if (!bends) return voxelKeep(cloud, cell)
    const flat = new Uint8Array(n)
    for (let i = 0; i < n; i++) flat[i] = bends[i] ^ 1
    const mask = voxelKeep(cloud, cell, new Uint8Array(n), flat)
    return voxelKeep(cloud, cell / 2, mask, bends)
  }
  if (spacing > 0) return { mask: keepAt(spacing), spacing }
  // A count to keep (CLEANUP.md K12), or a share to remove: the cell found by halving the step, from the spacing a
  // surface thinned that much would have.
  const want = count > 0 ? Math.min(n, Math.round(count)) : Math.round(n * (1 - Math.min(0.99, Math.max(0, ratio ?? 0.4))))
  if (want >= n) return { mask: new Uint8Array(n).fill(1), spacing: 0 }
  const base = spacingOf(cloud.positions, n)
  let lo = base * 0.5
  let hi = base / Math.sqrt(Math.max(0.01, want / n)) * 3
  let best = null
  for (let it = 0; it < 12; it++) {
    const cell = Math.sqrt(lo * hi)
    const mask = keepAt(cell)
    let kept = 0
    for (let i = 0; i < n; i++) kept += mask[i]
    if (!best || Math.abs(kept - want) < Math.abs(best.kept - want)) best = { mask, kept, cell }
    if (Math.abs(kept - want) <= Math.max(1, want * 0.01)) break
    if (kept > want) lo = cell
    else hi = cell
  }
  return { mask: best.mask, spacing: best.cell }
}

// ---------------------------------------------------------------- K11: smoothing

/**
 * The points moved toward the surface their neighbours make: each toward the plane fitted to its k nearest, by
 * strength (0–1), never further than limit (mm); where the surface bends (an edge, a corner) by less, so edges stay
 * sharp. New positions, the rest as they were. Returns { positions, maxMove, medianMove }.
 */
export function smoothPoints(cloud, { strength = 0.5, limit = 0.05, k = 12, keepEdges = true, only = null } = {}) {
  const n = cloud.count
  const P = cloud.positions
  const sp = spacingOf(P, n)
  const grid = gridFor(cloud, sp)
  const out = new Float32Array(P)
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  const moves = new Float32Array(n)
  const fits = localFits(cloud, grid, k)
  for (let i = 0; i < n; i++) {
    // A selection given: the points outside it stay where they are.
    if (only && !only[i]) continue
    const m = grid.knn(i, k, idx, d2)
    if (m < 3) continue
    let cx = P[3 * i]
    let cy = P[3 * i + 1]
    let cz = P[3 * i + 2]
    for (let a = 0; a < m; a++) {
      cx += P[3 * idx[a]]
      cy += P[3 * idx[a] + 1]
      cz += P[3 * idx[a] + 2]
    }
    cx /= m + 1
    cy /= m + 1
    cz /= m + 1
    const nx = fits.normals[3 * i]
    const ny = fits.normals[3 * i + 1]
    const nz = fits.normals[3 * i + 2]
    // Off the fitted plane by this much along its normal.
    const off = (P[3 * i] - cx) * nx + (P[3 * i + 1] - cy) * ny + (P[3 * i + 2] - cz) * nz
    // Where the surface bends, the plane is not it: moved less, the more it bends.
    const bend = keepEdges ? Math.max(0, 1 - fits.variation[i] / 0.04) : 1
    let move = -off * strength * bend
    if (Math.abs(move) > limit) move = Math.sign(move) * limit
    out[3 * i] += move * nx
    out[3 * i + 1] += move * ny
    out[3 * i + 2] += move * nz
    moves[i] = Math.abs(move)
  }
  let maxMove = 0
  for (let i = 0; i < n; i++) if (moves[i] > maxMove) maxMove = moves[i]
  return { positions: out, maxMove, medianMove: median(moves) }
}

// ---------------------------------------------------------------- K10: overlap

/**
 * Where two passes did not line up, the surface is there twice, a little apart: two layers. A point is in a doubled
 * place where its neighbours' offsets along the surface's normal fall in two groups with a gap between them, no
 * further apart than distance (mm). The doubled places are joined into regions, and in each the layer that carries on
 * the surface round it (a quadric fitted to the single-layer ring just outside) is kept, the other taken away. A
 * region with no such ring round it (the whole scan doubled) is decided point by point: the layer more of a wider
 * reach lies in stays. Returns { mask (1: taken away), layered (points in doubled places), regions, spacing, noise }.
 */
export function overlapMask(cloud, { distance = null, k = 24 } = {}, ctx = null) {
  const n = cloud.count
  const P = cloud.positions
  // What the caller has worked out already for these points (analyse.js), else worked out here.
  const own = ctx && ctx.count === n
  const spacing = own ? ctx.spacing : spacingOf(P, n)
  const grid = own ? ctx.grid : gridFor(cloud, spacing)
  const fits = own ? ctx.fits : localFits(cloud, grid, 12)
  // The scan's own scatter, on a single layer: the median point's.
  const step = Math.max(1, Math.floor(n / 50000))
  const noise = median(fits.scatter.filter((_, i) => i % step === 0))
  const dmax = distance > 0 ? distance : Math.max(4 * spacing, 0.5)
  const gapMin = Math.max(5 * noise, 0.5 * spacing, 0.03)
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  const off = new Float64Array(k + 1)
  const cov = [0, 0, 0, 0, 0, 0]
  const doubled = new Uint8Array(n)
  // The normal each doubled point was judged by, to part the doubled places by the way they face.
  const facing = new Float32Array(n * 3)
  // Point by point, for a region with nothing round it: 1 where this point's layer has less of the wider reach.
  const fallback = new Uint8Array(n)
  let layered = 0
  for (let i = 0; i < n; i++) {
    // Two layers make a point's nearest scatter well past a single surface's: only those are looked at closely.
    if (!(fits.scatter[i] > 2 * noise)) continue
    const m = grid.knn(i, k, idx, d2)
    if (m < 8) continue
    // The normal of all k (both layers, where there are two): steadier than the 12 nearest's, which tilts across them.
    let cx = P[3 * i]
    let cy = P[3 * i + 1]
    let cz = P[3 * i + 2]
    for (let a = 0; a < m; a++) {
      cx += P[3 * idx[a]]
      cy += P[3 * idx[a] + 1]
      cz += P[3 * idx[a] + 2]
    }
    cx /= m + 1
    cy /= m + 1
    cz /= m + 1
    cov.fill(0)
    for (let a = -1; a < m; a++) {
      const j = a < 0 ? i : idx[a]
      const dx = P[3 * j] - cx
      const dy = P[3 * j + 1] - cy
      const dz = P[3 * j + 2] - cz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    const [nx, ny, nz] = eigen3(cov).vectors[0]
    off[0] = 0
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      off[a + 1] = (P[3 * j] - P[3 * i]) * nx + (P[3 * j + 1] - P[3 * i + 1]) * ny + (P[3 * j + 2] - P[3 * i + 2]) * nz
    }
    const o = Array.from(off.subarray(0, m + 1)).sort((x, y) => x - y)
    if (o[o.length - 1] - o[0] > dmax + 2 * gapMin) continue
    let gap = 0
    let at = -1
    for (let a = 1; a < o.length; a++) {
      if (o[a] - o[a - 1] > gap) {
        gap = o[a] - o[a - 1]
        at = a
      }
    }
    // Both layers with a few points each, and the gap clear of the scatter.
    if (gap < gapMin || at < 3 || o.length - at < 3) continue
    // Each layer thin (a surface seen twice), not the next face round an edge spread out along the normal; and the
    // neighbours facing the same way.
    const sd = (from, to) => {
      let s1 = 0
      let s2 = 0
      for (let a = from; a < to; a++) {
        s1 += o[a]
        s2 += o[a] * o[a]
      }
      const c = to - from
      return Math.sqrt(Math.max(0, s2 / c - (s1 / c) ** 2))
    }
    const spread = Math.max(sd(0, at), sd(at, o.length))
    if (spread > Math.max(3 * noise, 0.02) || gap < 3 * spread) continue
    let agree = 0
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      agree += Math.abs(fits.normals[3 * j] * nx + fits.normals[3 * j + 1] * ny + fits.normals[3 * j + 2] * nz)
    }
    if (agree / m < 0.9) continue
    doubled[i] = 1
    facing[3 * i] = nx
    facing[3 * i + 1] = ny
    facing[3 * i + 2] = nz
    layered++
    const lower = 0 < o[at] - gap / 2
    const level = lower ? (o[at] + o[o.length - 1]) / 2 : (o[0] + o[at - 1]) / 2
    const R = Math.max(6 * spacing, 3 * Math.sqrt(d2[m - 1]))
    let here = 0
    let there = 0
    const px = P[3 * i]
    const py = P[3 * i + 1]
    const pz = P[3 * i + 2]
    grid.near(px, py, pz, R, (j) => {
      const t = (P[3 * j] - px) * nx + (P[3 * j + 1] - py) * ny + (P[3 * j + 2] - pz) * nz
      if (Math.abs(t) < gap / 2) here++
      else if (Math.abs(t - level) < gap / 2) there++
    })
    if (here < there) fallback[i] = 1
  }
  const mask = new Uint8Array(n)
  if (!layered) return { mask, layered, regions: 0, spacing, noise }
  // The doubled places as regions, each one way facing (a doubled corner is three regions, one a face) and joined
  // within reach, each decided by the ring of single-layer surface round it.
  const reach = Math.max(4 * spacing, gapMin * 2)
  const members = []
  const left = new Uint8Array(doubled)
  for (let seed = 0; seed < n; seed++) {
    if (!left[seed]) continue
    const f = [facing[3 * seed], facing[3 * seed + 1], facing[3 * seed + 2]]
    const way = new Uint8Array(n)
    for (let i = seed; i < n; i++) {
      if (left[i] && Math.abs(facing[3 * i] * f[0] + facing[3 * i + 1] * f[1] + facing[3 * i + 2] * f[2]) > 0.9) {
        way[i] = 1
        left[i] = 0
      }
    }
    const { labels, sizes } = components(cloud, reach, way)
    const lists = sizes.map(() => [])
    for (let i = 0; i < n; i++) if (labels[i] >= 0) lists[labels[i]].push(i)
    members.push(...lists)
  }
  let regions = 0
  const report = []
  for (const list of members) {
    if (list.length < 10) {
      for (const i of list) mask[i] = fallback[i]
      continue
    }
    regions++
    // The region's way: its points' normals, each turned to agree with the first's.
    const N = fits.normals
    const r0 = list[0]
    const rn = [0, 0, 0]
    for (const i of list) {
      const sgn = N[3 * i] * N[3 * r0] + N[3 * i + 1] * N[3 * r0 + 1] + N[3 * i + 2] * N[3 * r0 + 2] < 0 ? -1 : 1
      for (let a = 0; a < 3; a++) rn[a] += sgn * N[3 * i + a]
    }
    const rl = Math.hypot(...rn) || 1
    // The ring: single-layer points just outside, facing the region's way (not another face round an edge).
    const ring = new Set()
    for (const i of list) {
      grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, (j) => {
        if (doubled[j] || ring.has(j)) return
        if (Math.abs(N[3 * j] * rn[0] + N[3 * j + 1] * rn[1] + N[3 * j + 2] * rn[2]) / rl > 0.85) ring.add(j)
      })
    }
    // A surface through the region's both layers runs between them: each point's side of it is its layer, and the
    // side the ring (the surface carrying on outside) lies on, by its median, is the layer to keep.
    const mid = quadricOf(P, list)
    const sides = mid ? [...ring].map((j) => mid.at(P[3 * j], P[3 * j + 1], P[3 * j + 2])).sort((a, b) => a - b) : []
    const ringSide = sides.length >= 10 ? sides[Math.floor(sides.length / 2)] : 0
    if (!mid || Math.abs(ringSide) < gapMin / 3) {
      for (const i of list) mask[i] = fallback[i]
      report.push({ points: list.length, ring: ring.size, by: 'point' })
      continue
    }
    let took = 0
    for (const i of list) {
      const t = mid.at(P[3 * i], P[3 * i + 1], P[3 * i + 2])
      if (Math.sign(t) !== Math.sign(ringSide) && Math.abs(t) > gapMin / 4) {
        mask[i] = 1
        took++
      }
    }
    // The layer's rim, where too few neighbours showed two layers: points just round the region, facing its way, as
    // far off the kept layer's level as the taken layer is.
    const level = -ringSide
    for (const i of list) {
      grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, (j) => {
        if (mask[j] || doubled[j]) return
        if (Math.abs(N[3 * j] * rn[0] + N[3 * j + 1] * rn[1] + N[3 * j + 2] * rn[2]) / rl < 0.85) return
        const t = mid.at(P[3 * j], P[3 * j + 1], P[3 * j + 2])
        if (Math.sign(t) === Math.sign(level) && Math.abs(t - ringSide) > gapMin && Math.abs(t - level) < Math.abs(t - ringSide)) {
          mask[j] = 1
          took++
        }
      })
    }
    report.push({ points: list.length, ring: ring.size, ringSide: +ringSide.toFixed(4), took })
  }
  return { mask, layered, regions, report, spacing, noise }
}

/**
 * A quadric surface through points, in the frame of their plane: z = a x² + b xy + c y² + d x + e y + f (least
 * squares). Returns { at(x, y, z) → signed distance along the frame's normal (near enough for a gently curved ring),
 * rms } or null where it cannot be fitted.
 */
export function quadricOf(P, list) {
  const c = [0, 0, 0]
  for (const i of list) for (let a = 0; a < 3; a++) c[a] += P[3 * i + a]
  for (let a = 0; a < 3; a++) c[a] /= list.length
  const cov = [0, 0, 0, 0, 0, 0]
  for (const i of list) {
    const d = [P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]]
    cov[0] += d[0] * d[0]
    cov[1] += d[0] * d[1]
    cov[2] += d[0] * d[2]
    cov[3] += d[1] * d[1]
    cov[4] += d[1] * d[2]
    cov[5] += d[2] * d[2]
  }
  const e = eigen3(cov)
  const [n, u, v] = [e.vectors[0], e.vectors[2], e.vectors[1]]
  const local = (x, y, z) => {
    const d = [x - c[0], y - c[1], z - c[2]]
    return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2], d[0] * n[0] + d[1] * n[1] + d[2] * n[2]]
  }
  const A = Array.from({ length: 6 }, () => new Float64Array(7))
  for (const i of list) {
    const [x, y, z] = local(P[3 * i], P[3 * i + 1], P[3 * i + 2])
    const row = [x * x, x * y, y * y, x, y, 1]
    for (let r = 0; r < 6; r++) {
      for (let s = 0; s < 6; s++) A[r][s] += row[r] * row[s]
      A[r][6] += row[r] * z
    }
  }
  // Gaussian elimination with partial pivoting.
  for (let col = 0; col < 6; col++) {
    let piv = col
    for (let r = col + 1; r < 6; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    if (Math.abs(A[piv][col]) < 1e-12) return null
    ;[A[col], A[piv]] = [A[piv], A[col]]
    for (let r = 0; r < 6; r++) {
      if (r === col) continue
      const f = A[r][col] / A[col][col]
      for (let s = col; s < 7; s++) A[r][s] -= f * A[col][s]
    }
  }
  const q = A.map((r, i) => r[6] / r[i])
  const at = (x, y, z) => {
    const [lx, ly, lz] = local(x, y, z)
    return lz - (q[0] * lx * lx + q[1] * lx * ly + q[2] * ly * ly + q[3] * lx + q[4] * ly + q[5])
  }
  let ss = 0
  for (const i of list) ss += at(P[3 * i], P[3 * i + 1], P[3 * i + 2]) ** 2
  // A point on the surface from frame coordinates (x, y), and the frame: to lay new points on it.
  const point = (x, y) => {
    const z = q[0] * x * x + q[1] * x * y + q[2] * y * y + q[3] * x + q[4] * y + q[5]
    return [0, 1, 2].map((a) => c[a] + x * u[a] + y * v[a] + z * n[a])
  }
  return { at, rms: Math.sqrt(ss / list.length), q, frame: { c, u, v, n }, local, point }
}
