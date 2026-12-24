// SPDX-License-Identifier: AGPL-3.0-only
// What a cleanup does to the points themselves (CLEANUP.md K6, K10, K11,
// K12): stray points taken out, doubled layers of passes that did not line
// up taken down to one, the scatter smoothed onto the surface, the cloud
// thinned. Each keeps the points' order (store.js pick), so the result's
// first N points stay an even sample, and each is a function of the cloud
// and its numbers alone, so the list can be played again.

import { Grid, eigen3, gridFor, localFits, spacingOf } from './grid.js'
import { components } from './clusters.js'
import { eachKnn } from './card.js'
import { Nearby } from './nearby.js'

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
 * (mm). Both where both are given. hair: the strands off a surface's open edges too (strandPoints; true, or its
 * numbers). Returns { mask, spacing, mean, sd, edges, strands (taken by hair alone) }.
 * - edges (CLEANUP.md K74): a surface's open edge is not a stray. A point there has neighbours on one side only, so
 *   its mean distance runs past the limit, and the scan's open foot, the rim of a bore not scanned through, the edge of
 *   every pass, went (the plate's foot: 1.5 % of the part). A point past the limit is kept when it lies on the plane
 *   of its neighbours and they on it, a flat patch, and its distance is under three times the mean: a floating speck
 *   is a ball of scatter, not a plane, and a lone point off a surface lies off its neighbours' plane. Kept too when its
 *   neighbours are about as far apart as it is (LOCAL): a thinner patch, a crease.
 */
export function strayPoints(cloud, { k = 8, sigma = 2.2, radius = null, minNeighbours = 0, edges = true, hair = false } = {}) {
  const n = cloud.count
  const spacing = spacingOf(cloud.positions, n)
  const grid = gridFor(cloud, spacing)
  const mask = new Uint8Array(n)
  const md = new Float32Array(n)
  let sum = 0
  let sum2 = 0
  let m = 0
  // Cell by cell (CLEANUP.md K51): the points of a cell ask after the same cells about them, still in the cache; in
  // the cloud's own order, shuffled, every one missed it (10 million points 152 s, 116 so). On the graphics card where
  // there is one (GPU.md GP15).
  eachKnn(grid, k, 4, (i, f, idx, d2) => {
    if (f < k) {
      md[i] = Infinity
      return
    }
    let s = 0
    for (let a = 0; a < k; a++) s += Math.sqrt(d2[a])
    md[i] = s / k
    sum += md[i]
    sum2 += md[i] * md[i]
    m++
  })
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
    // Many spacings wide, it is asked of a tree: cell by cell, 50 mm took 24 ms a point (AUDIT-2026-11-30 C1).
    const wide = radius > 4 * grid.cell ? new Nearby(P.slice(0, 3 * n)) : null
    for (let t = 0; t < n; t++) {
      const i = grid.order[t]
      if (mask[i]) continue
      let c = -1
      if (wide) c += wide.count(P[3 * i], P[3 * i + 1], P[3 * i + 2], radius, minNeighbours + 1)
      else grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], radius, () => ++c < minNeighbours)
      if (c < minNeighbours) mask[i] = 1
    }
  }
  let strands = 0
  if (hair) {
    const h = strandPoints(cloud, { spacing, grid, ...(hair === true ? {} : hair) })
    for (let i = 0; i < n; i++) if (h.mask[i] && !mask[i]) {
      mask[i] = 1
      strands++
    }
  }
  return { mask, spacing, mean, sd, edges: kept, strands }
}

/**
 * The cloud's usual count within r of a point (the strand rule's, CLEANUP.md K6): the median over every n/samples-th
 * point of how many others lie within r, the same number strandPoints works out. Read through boxes r wide round the
 * points sampled, in one pass over the cloud (the item click, K64, asks it of 2 million points: about 0.6 s).
 */
export function usualCount(cloud, r, samples = 20000) {
  const n = cloud.count
  const P = cloud.positions
  if (!n || !(r > 0)) return 0
  const step = Math.max(1, Math.floor(n / samples))
  const K = 2 ** 17
  const box = (v) => Math.floor(v / r) + K / 2
  const lists = new Map()
  for (let i = 0; i < n; i += step) {
    const bx = box(P[3 * i])
    const by = box(P[3 * i + 1])
    const bz = box(P[3 * i + 2])
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const k = ((bx + dx) * K + by + dy) * K + bz + dz
      if (!lists.has(k)) lists.set(k, [])
    }
  }
  for (let i = 0; i < n; i++) lists.get((box(P[3 * i]) * K + box(P[3 * i + 1])) * K + box(P[3 * i + 2]))?.push(i)
  const r2 = r * r
  const counts = []
  for (let i = 0; i < n; i += step) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    const bx = box(x)
    const by = box(y)
    const bz = box(z)
    let c = -1
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of lists.get(((bx + dx) * K + by + dy) * K + bz + dz)) if ((P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2 <= r2) c++
    }
    counts.push(c)
  }
  return median(counts)
}

/** The strand rule's numbers (CLEANUP.md K6, hair), in the cloud's spacings and its usual count within REACH. */
export const STRAND = { reach: 8, sparse: 0.35, ordinary: 0.4, nearest: 4, line: 0.3, lines: 0.5, link: 5, length: 20 }

/**
 * The strands that stand off a surface's open edges along the scanner's rays ("hair", CLEANUP.md K6): a byte a
 * point, 1 for a strand's. On Revo Scan's fused clouds, where a surface ends against a gap the depth smears outward
 * in its own plane: lines of points one or two wide, a fringe of them a millimetre or two apart, often 10–20 mm long
 * (59c08636, a sink: its deck's edges and the box's foot). Each is dense along itself, so the stray test's mean
 * distance holds it, and its neighbours are as sparse as it is, so the open-edge rule (K74) keeps it as a thinner
 * patch. What tells it is the surface about it, at a larger reach (s the spacing, the numbers STRAND's):
 * - sparse: within reach (8 s) it has under `sparse` of the cloud's usual count (the median over a sample): a
 *   fringe, a strand's tip, a speck; a surface's open edge has half its usual count;
 * - standing off: no point of ordinary count (`ordinary` of the usual) within reach: a surface's own edge row, ragged
 *   or not, lies beside its surface, so nothing within 8 s (1.5 mm on the sink) of a surface goes;
 * - long: the points so found joined within `link` s, a piece under `length` s across (about 4 mm) is kept: the
 *   ragged rim of a hole in a sparsely scanned patch leaves pieces of a few points, a fringe pieces of tens;
 * - of lines: half its points at least (`lines`) line-shaped, their `nearest` few along one line (λ₁ under `line` ×
 *   λ₂). The nearest, not those within a radius: a surface scanned at twice the spacing of the rest (a coarser pass
 *   merged in) is as sparse and as far from the rest, but its points' nearest lie about them, 2-D (under 40 % of a
 *   made one's points read as lines; of the sink's strands, 93 % lie in pieces over half).
 * usual: the usual count, where the caller knows it (the item click, K64, gives the points round a piece's sparse
 * places and the whole cloud's usual count, usualCount). only: a byte a point, the only points that may be strands; the others are
 * still counted round them. Returns { mask, count, usual }.
 */
export function strandPoints(cloud, { spacing = null, grid = null, usual: given = null, only = null, ...opts } = {}) {
  const o = { ...STRAND, ...opts }
  const n = cloud.count
  const P = cloud.positions
  const s = spacing ?? spacingOf(P, n)
  const mask = new Uint8Array(n)
  if (n < 16 || !(s > 0)) return { mask, count: 0, usual: 0 }
  const fine = grid ?? gridFor(cloud, s)
  const reach = o.reach * s
  // Counts within reach on a grid of cells half its width (the fine grid's would read 9³ cells a point).
  const coarse = new Grid(P, n, reach / 2)
  const countAt = (i, cap) => {
    let c = -1
    coarse.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, () => ++c < cap)
    return c
  }
  let usual = given
  if (!(usual > 0)) {
    const sample = []
    const step = Math.max(1, Math.floor(n / 20000))
    for (let i = 0; i < n; i += step) sample.push(countAt(i, Infinity))
    usual = median(sample)
  }
  const sparse = o.sparse * usual
  const ordinary = Math.ceil(o.ordinary * usual)
  // Each point's count, stopped at ordinary (all the rule asks of it), worked out when first asked (−1 till then).
  const count = new Int32Array(n).fill(-1)
  const countOf = (i) => (count[i] >= 0 ? count[i] : (count[i] = countAt(i, ordinary)))
  const near = new Int32Array(o.nearest)
  const nd = new Float64Array(o.nearest)
  const found = new Uint8Array(n)
  const lineish = new Uint8Array(n)
  let candidates = 0
  for (let t = 0; t < n; t++) {
    const i = coarse.order[t]
    if (only && !only[i]) continue
    if (!(countOf(i) < sparse)) continue
    const x0 = P[3 * i]
    const y0 = P[3 * i + 1]
    const z0 = P[3 * i + 2]
    // Line-shaped: its nearest few (as many as there are within reach), whatever their distance, so a surface
    // sampled sparsely reads as the 2-D scatter it is.
    const m = fine.knn(i, o.nearest, near, nd, Math.ceil(o.reach / 2))
    if (m >= 2) {
      let cx = x0
      let cy = y0
      let cz = z0
      for (let a = 0; a < m; a++) {
        cx += P[3 * near[a]]
        cy += P[3 * near[a] + 1]
        cz += P[3 * near[a] + 2]
      }
      cx /= m + 1
      cy /= m + 1
      cz /= m + 1
      const c = [0, 0, 0, 0, 0, 0]
      for (let a = -1; a < m; a++) {
        const j = a < 0 ? i : near[a]
        const x = P[3 * j] - cx
        const y = P[3 * j + 1] - cy
        const z = P[3 * j + 2] - cz
        c[0] += x * x
        c[1] += x * y
        c[2] += x * z
        c[3] += y * y
        c[4] += y * z
        c[5] += z * z
      }
      const e = eigen3(c)
      if (e.values[1] < o.line * e.values[2]) lineish[i] = 1
    } else lineish[i] = 1
    // Standing off: no point of ordinary count within reach.
    let off = true
    coarse.near(x0, y0, z0, reach, (j) => {
      if (countOf(j) >= ordinary) off = false
      return off
    })
    if (!off) continue
    found[i] = 1
    candidates++
  }
  // Long: pieces of what was found, joined within link spacings, at least length spacings across.
  if (candidates) {
    const { labels, sizes } = components(cloud, o.link * s, found)
    const lo = new Float64Array(sizes.length * 3).fill(Infinity)
    const hi = new Float64Array(sizes.length * 3).fill(-Infinity)
    for (let i = 0; i < n; i++) {
      const l = labels[i]
      if (l < 0) continue
      for (let a = 0; a < 3; a++) {
        if (P[3 * i + a] < lo[3 * l + a]) lo[3 * l + a] = P[3 * i + a]
        if (P[3 * i + a] > hi[3 * l + a]) hi[3 * l + a] = P[3 * i + a]
      }
    }
    const len = o.length * s
    const lines = new Float64Array(sizes.length)
    for (let i = 0; i < n; i++) if (labels[i] >= 0) lines[labels[i]] += lineish[i]
    let c = 0
    for (let i = 0; i < n; i++) {
      const l = labels[i]
      if (l < 0 || lines[l] < o.lines * sizes[l]) continue
      if (Math.hypot(hi[3 * l] - lo[3 * l], hi[3 * l + 1] - lo[3 * l + 1], hi[3 * l + 2] - lo[3 * l + 2]) < len) continue
      mask[i] = 1
      c++
    }
    return { mask, count: c, usual }
  }
  return { mask, count: 0, usual }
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
  const moves = new Float32Array(n)
  const fits = localFits(cloud, grid, k)
  // A selection given: the points outside it stay where they are.
  eachKnn(grid, k, 3, (i, m, idx) => {
    if (m < 3) return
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
  }, { only })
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
  const off = new Float64Array(k + 1)
  const cov = [0, 0, 0, 0, 0, 0]
  const doubled = new Uint8Array(n)
  // The normal each doubled point was judged by, to part the doubled places by the way they face.
  const facing = new Float32Array(n * 3)
  // Point by point, for a region with nothing round it: 1 where this point's layer has less of the wider reach.
  const fallback = new Uint8Array(n)
  let layered = 0
  // Two layers make a point's nearest scatter well past a single surface's: only those are looked at closely.
  const only = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (fits.scatter[i] > 2 * noise) only[i] = 1
  eachKnn(grid, k, 3, (i, m, idx, d2) => {
    if (m < 8) return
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
    if (o[o.length - 1] - o[0] > dmax + 2 * gapMin) return
    let gap = 0
    let at = -1
    for (let a = 1; a < o.length; a++) {
      if (o[a] - o[a - 1] > gap) {
        gap = o[a] - o[a - 1]
        at = a
      }
    }
    // Both layers with a few points each, and the gap clear of the scatter.
    if (gap < gapMin || at < 3 || o.length - at < 3) return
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
    if (spread > Math.max(3 * noise, 0.02) || gap < 3 * spread) return
    let agree = 0
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      agree += Math.abs(fits.normals[3 * j] * nx + fits.normals[3 * j + 1] * ny + fits.normals[3 * j + 2] * nz)
    }
    if (agree / m < 0.9) return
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
  }, { only })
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
