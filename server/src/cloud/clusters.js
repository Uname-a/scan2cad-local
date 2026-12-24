// SPDX-License-Identifier: AGPL-3.0-only
// The pieces of a cloud and what each is (CLEANUP.md K7, K8): points joined
// where they lie within a gap of each other, the table or turntable found as
// the large flat the rest stands on, and each piece scored as the part, the
// base, a loose bit, a fixture or not known — by rule, with no model. K33's
// AI labels build on this table.

import { Grid, eigen3, spacingOf } from './grid.js'
import { Nearby } from './nearby.js'

/**
 * The points a byte a point takes (all without one), sorted by their cell — by z, then y, then x, then number — four
 * whole numbers a point: x, y, z of its cell and its own number. A digit at a time, the lowest first, each point's
 * record moved whole: a cloud's points lie in no order, and reading each from its own place is what takes the time.
 */
function byCell({ positions: P, count: n }, cell, only) {
  const lo = [Infinity, Infinity, Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) if (P[3 * i + a] < lo[a]) lo[a] = P[3 * i + a]
  let m = n
  if (only) {
    m = 0
    for (let i = 0; i < n; i++) if (only[i]) m++
  }
  let at = new Uint32Array(4 * m)
  const top = [0, 0, 0]
  for (let i = 0, o = 0; i < n; i++) {
    if (only && !only[i]) continue
    for (let a = 0; a < 3; a++) {
      at[o + a] = Math.floor((P[3 * i + a] - lo[a]) / cell)
      if (at[o + a] > top[a]) top[a] = at[o + a]
    }
    at[o + 3] = i
    o += 4
  }
  let to = new Uint32Array(4 * m)
  for (let a = 0; a < 3; a++) {
    for (let shift = 0; shift < 32 && top[a] >>> shift; shift += 16) {
      const next = new Uint32Array(Math.min(top[a] >>> shift, 0xffff) + 2)
      for (let o = a; o < at.length; o += 4) next[((at[o] >>> shift) & 0xffff) + 1]++
      for (let d = 1; d < next.length; d++) next[d] += next[d - 1]
      for (let o = 0; o < at.length; o += 4) {
        const t = 4 * next[(at[o + a] >>> shift) & 0xffff]++
        to[t] = at[o]
        to[t + 1] = at[o + 1]
        to[t + 2] = at[o + 2]
        to[t + 3] = at[o + 3]
      }
      ;[at, to] = [to, at]
    }
  }
  return at
}

/** The rows of cells beside a row, each pair of rows once: [dz, dy], the row itself first. */
const ROWS = [[0, 0], [0, 1], [0, 2]]
for (const dz of [1, 2]) for (const dy of [-2, -1, 0, 1, 2]) ROWS.push([dz, dy])

/**
 * The cloud's pieces: points within gap (mm) of each other joined, through a grid of cells gap/√3 wide (so every
 * point of a cell is within gap of every other) and the cells beside each joined where any two of their points are.
 * only: a byte a point, the points to take (the others get −1). Returns { labels: Int32Array (a piece's number,
 * largest first, of equal ones the one with the lowest point first), sizes: [count …] }.
 *
 * The occupied cells are sorted, and each row of them walked beside the rows next to it: a look into a table for each
 * of a cell's 62 neighbours was nearly all of the time on a cloud of millions of points.
 */
export function components(cloud, gap, only = null) {
  const P = cloud.positions
  const pts = byCell(cloud, gap / Math.sqrt(3), only)
  const m = pts.length / 4
  // The cells: each one's first point and x. The rows of them: each one's first cell, y and z.
  const cellAt = new Int32Array(m + 1)
  const cellX = new Uint32Array(m)
  const rowAt = new Int32Array(m + 1)
  const rowY = new Uint32Array(m)
  const rowZ = new Uint32Array(m)
  let cells = 0
  let rows = 0
  for (let t = 0; t < m; t++) {
    const x = pts[4 * t]
    const y = pts[4 * t + 1]
    const z = pts[4 * t + 2]
    const row = !rows || rowY[rows - 1] !== y || rowZ[rows - 1] !== z
    if (!row && cellX[cells - 1] === x) continue
    if (row) {
      rowAt[rows] = cells
      rowY[rows] = y
      rowZ[rows++] = z
    }
    cellAt[cells] = t
    cellX[cells++] = x
  }
  cellAt[cells] = m
  rowAt[rows] = cells
  // Union–find over the cells.
  const parent = new Int32Array(cells)
  for (let c = 0; c < cells; c++) parent[c] = c
  const find = (c) => {
    while (parent[c] !== c) {
      parent[c] = parent[parent[c]]
      c = parent[c]
    }
    return c
  }
  const gap2 = gap * gap
  // Cells of thousands (a gap many times the spacing): the larger's points in a tree, kept for the cells after it, not
  // each tested against each (AUDIT-2026-11-30 C1).
  let treeOf = -1
  let tree = null
  const nearCrowded = (c, o) => {
    if (treeOf !== c && (treeOf === o || cellAt[c + 1] - cellAt[c] < cellAt[o + 1] - cellAt[o])) [c, o] = [o, c]
    if (treeOf !== c) {
      const points = new Float32Array(3 * (cellAt[c + 1] - cellAt[c]))
      for (let t = cellAt[c], k = 0; t < cellAt[c + 1]; t++) for (let a = 0; a < 3; a++) points[k++] = P[3 * pts[4 * t + 3] + a]
      tree = new Nearby(points)
      treeOf = c
    }
    for (let u = cellAt[o]; u < cellAt[o + 1]; u++) {
      const j = 3 * pts[4 * u + 3]
      if (tree.any(P[j], P[j + 1], P[j + 2], gap)) return true
    }
    return false
  }
  /** Whether any point of cell c is within gap of any of cell o. */
  const near = (c, o) => {
    if ((cellAt[c + 1] - cellAt[c]) * (cellAt[o + 1] - cellAt[o]) > 2e5) return nearCrowded(c, o)
    for (let t = cellAt[c]; t < cellAt[c + 1]; t++) {
      const i = 3 * pts[4 * t + 3]
      for (let u = cellAt[o]; u < cellAt[o + 1]; u++) {
        const j = 3 * pts[4 * u + 3]
        const dx = P[i] - P[j]
        const dy = P[i + 1] - P[j + 1]
        const dz = P[i + 2] - P[j + 2]
        if (dx * dx + dy * dy + dz * dz <= gap2) return true
      }
    }
    return false
  }
  // The cells that touch first; then those two apart, which can still hold points within gap of each other, but
  // are mostly of one piece by then.
  for (const far of [false, true]) {
    for (const [dz, dy] of ROWS) {
      const apart = dz === 2 || Math.abs(dy) === 2
      if (apart && !far) continue
      // The row beside goes forward as the row does.
      let q = 0
      for (let r = 0; r < rows; r++) {
        const y = rowY[r] + dy
        const z = rowZ[r] + dz
        while (q < rows && (rowZ[q] < z || (rowZ[q] === z && rowY[q] < y))) q++
        if (q === rows) break
        if (rowZ[q] !== z || rowY[q] !== y) continue
        const reach = far ? 2 : 1
        const end = rowAt[q + 1]
        let first = rowAt[q]
        for (let c = rowAt[r]; c < rowAt[r + 1]; c++) {
          const x = cellX[c]
          while (first < end && cellX[first] < x - reach) first++
          for (let o = q === r ? c + 1 : first; o < end && cellX[o] <= x + reach; o++) {
            // Those that touch were tried the first time round.
            if (far && !apart && Math.abs(cellX[o] - x) < 2) continue
            const a = find(c)
            const b = find(o)
            if (a !== b && near(c, o)) parent[a] = b
          }
        }
      }
    }
  }
  // Each piece's size and lowest point; then the pieces numbered by size, largest first.
  const size = new Int32Array(cells)
  const low = new Int32Array(cells).fill(cloud.count)
  for (let c = 0; c < cells; c++) {
    const r = find(c)
    size[r] += cellAt[c + 1] - cellAt[c]
    low[r] = Math.min(low[r], pts[4 * cellAt[c] + 3])
  }
  const roots = []
  for (let c = 0; c < cells; c++) if (parent[c] === c) roots.push(c)
  roots.sort((a, b) => size[b] - size[a] || low[a] - low[b])
  const number = new Int32Array(cells)
  roots.forEach((r, k) => (number[r] = k))
  const labels = new Int32Array(cloud.count).fill(-1)
  for (let c = 0; c < cells; c++) {
    const k = number[find(c)]
    for (let t = cellAt[c]; t < cellAt[c + 1]; t++) labels[pts[4 * t + 3]] = k
  }
  return { labels, sizes: roots.map((r) => size[r]) }
}

/** The pieces' boxes and middles: [{ count, min, max, centre }], in the order of sizes. */
export function piecesOf(cloud, { labels, sizes }) {
  const out = sizes.map((count) => ({ count, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], sum: [0, 0, 0] }))
  const P = cloud.positions
  for (let i = 0; i < cloud.count; i++) {
    const k = labels[i]
    if (k < 0) continue
    const o = out[k]
    for (let a = 0; a < 3; a++) {
      const v = P[3 * i + a]
      if (v < o.min[a]) o.min[a] = v
      if (v > o.max[a]) o.max[a] = v
      o.sum[a] += v
    }
  }
  return out.map(({ sum, ...o }) => ({ ...o, centre: sum.map((v) => v / o.count) }))
}

/** The piece each seed point lies in (the nearest point's), −1 where none is within reach. */
export function pieceAt(cloud, labels, seeds, reach = 5) {
  const P = cloud.positions
  return seeds.map((s) => {
    let best = -1
    let bd = reach * reach
    for (let i = 0; i < cloud.count; i++) {
      const d = (P[3 * i] - s[0]) ** 2 + (P[3 * i + 1] - s[1]) ** 2 + (P[3 * i + 2] - s[2]) ** 2
      if (d < bd && labels[i] >= 0) {
        bd = d
        best = labels[i]
      }
    }
    return best
  })
}

// ---------------------------------------------------------------- K7: isolation

/**
 * The points isolation takes away: a byte a point. The pieces joined within gap; every piece with fewer points than
 * rate % of the largest goes, but those holding a `keep` seed, and those holding a `remove` seed go whatever their
 * size. Returns { mask, pieces, kept, removed: [piece …] }.
 */
export function isolationMask(cloud, { gap = null, rate = 15, keep = [], remove = [] } = {}) {
  const sp = spacingOf(cloud.positions, cloud.count)
  const g = gap > 0 ? gap : Math.max(4 * sp, 0.5)
  const comp = components(cloud, g)
  const largest = comp.sizes[0] ?? 0
  const kept = new Set(pieceAt(cloud, comp.labels, keep, Math.max(5, 10 * sp)).filter((k) => k >= 0))
  const gone = new Set(pieceAt(cloud, comp.labels, remove, Math.max(5, 10 * sp)).filter((k) => k >= 0))
  const out = comp.sizes.map((size, k) => !kept.has(k) && (gone.has(k) || size < (rate / 100) * largest))
  const mask = new Uint8Array(cloud.count)
  for (let i = 0; i < cloud.count; i++) if (comp.labels[i] >= 0 && out[comp.labels[i]]) mask[i] = 1
  return { mask, pieces: comp.sizes.length, gap: g, removed: out.map((o, k) => (o ? k : -1)).filter((k) => k >= 0) }
}

/**
 * Walls and background (CLEANUP.md K8): what lies further than `distance` (mm) from the part, taken away. The part is
 * the largest piece (pieces joined within `gap`, as isolation joins them), or the piece a point in `keep` is on; it
 * stays whole, and so does whatever comes within `distance` of it (a clamp against it, a speck beside it: other
 * steps' work). Distances are measured to the part thinned to points a quarter of `distance` apart, so they are true
 * to that. Returns { mask (1: taken away), part (its points), gap }.
 */
export function farMask(cloud, { distance = 10, gap = null, keep = [] } = {}) {
  const n = cloud.count
  const P = cloud.positions
  const sp = spacingOf(P, n)
  const g = gap > 0 ? gap : Math.max(4 * sp, 0.5)
  const comp = components(cloud, g)
  const named = pieceAt(cloud, comp.labels, keep, Math.max(5, 10 * sp)).filter((k) => k >= 0)
  const part = named.length ? new Set(named) : new Set([0])
  // The part thinned: one point a cell a quarter of the distance wide.
  const cell = Math.max(distance / 4, sp)
  const seen = new Set()
  const pts = []
  let partCount = 0
  for (let i = 0; i < n; i++) {
    if (!part.has(comp.labels[i])) continue
    partCount++
    const key = `${Math.floor(P[3 * i] / cell)},${Math.floor(P[3 * i + 1] / cell)},${Math.floor(P[3 * i + 2] / cell)}`
    if (seen.has(key)) continue
    seen.add(key)
    pts.push(P[3 * i], P[3 * i + 1], P[3 * i + 2])
  }
  const mask = new Uint8Array(n)
  if (!pts.length) return { mask, part: 0, gap: g }
  const thin = Float32Array.from(pts)
  const grid = new Grid(thin, thin.length / 3, distance)
  const r2 = distance * distance
  for (let i = 0; i < n; i++) {
    if (part.has(comp.labels[i])) continue
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    let near = false
    grid.near(x, y, z, distance, (j) => {
      near = (thin[3 * j] - x) ** 2 + (thin[3 * j + 1] - y) ** 2 + (thin[3 * j + 2] - z) ** 2 <= r2
      return !near
    })
    if (!near) mask[i] = 1
  }
  return { mask, part: partCount, gap: g }
}

// ---------------------------------------------------------------- K8: the base

/** A seeded random source (mulberry32): the same plane found every time the list is played. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The plane fitted to points (least squares): { point, normal }. */
export function fitPlane(P, list) {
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
  return { point: c, normal: eigen3(cov).vectors[0] }
}

/** Two unit vectors in the plane square to n. */
function inPlane(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const u = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]
  const l = Math.hypot(...u)
  const uu = u.map((x) => x / l)
  return [uu, [n[1] * uu[2] - n[2] * uu[1], n[2] * uu[0] - n[0] * uu[2], n[0] * uu[1] - n[1] * uu[0]]]
}

/**
 * The base the part stood on: of the largest flats (RANSAC on the cloud's first `sample` points, an even sample), the
 * one that runs out past everything else on at least three sides, with everything else on one side of it. Returns
 * { point, normal (toward the part), inliers (in the sample), tolerance, margins } or null where nothing is a base.
 */
export function findBase(cloud, { tolerance = null, sample = 200000, seed = 7 } = {}) {
  const P = cloud.positions
  const m = Math.min(cloud.count, sample)
  if (m < 100) return null
  const sp = spacingOf(P, m)
  const tol = tolerance > 0 ? tolerance : Math.max(3 * sp * 0.5, 0.15)
  const rand = rng(seed)
  let free = Array.from({ length: m }, (_, i) => i)
  const candidates = []
  // The three largest flats, one after another, each found among what the ones before left.
  for (let round = 0; round < 3 && free.length > 100; round++) {
    let best = null
    for (let it = 0; it < 400; it++) {
      const a = free[Math.floor(rand() * free.length)]
      const b = free[Math.floor(rand() * free.length)]
      const c = free[Math.floor(rand() * free.length)]
      const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
      const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
      const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(...nrm)
      if (l < 1e-9) continue
      const n = nrm.map((x) => x / l)
      const d0 = n[0] * P[3 * a] + n[1] * P[3 * a + 1] + n[2] * P[3 * a + 2]
      let score = 0
      // Counted on a share of the free points, for speed; the best then counted whole.
      for (let k = 0; k < free.length; k += 4) {
        const i = free[k]
        if (Math.abs(n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d0) <= tol) score++
      }
      if (!best || score > best.score) best = { n, d0, score }
    }
    if (!best) break
    let inl = free.filter((i) => Math.abs(best.n[0] * P[3 * i] + best.n[1] * P[3 * i + 1] + best.n[2] * P[3 * i + 2] - best.d0) <= tol)
    // Refitted to its points, and its points counted again by the refitted plane.
    const f = fitPlane(P, inl)
    const d1 = f.normal[0] * f.point[0] + f.normal[1] * f.point[1] + f.normal[2] * f.point[2]
    inl = free.filter((i) => Math.abs(f.normal[0] * P[3 * i] + f.normal[1] * P[3 * i + 1] + f.normal[2] * P[3 * i + 2] - d1) <= tol)
    if (inl.length < 0.05 * m) break
    candidates.push({ ...f, d: d1, inliers: inl })
    const set = new Set(inl)
    free = free.filter((i) => !set.has(i))
  }
  for (const c of candidates) {
    const n = c.normal
    const set = new Set(c.inliers)
    // Which side the rest is on: the base has (nearly) all of it on one side.
    let above = 0
    let below = 0
    const [u, v] = inPlane(n)
    const box = (list) => {
      const b = [Infinity, -Infinity, Infinity, -Infinity]
      for (const i of list) {
        const x = P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]
        const y = P[3 * i] * v[0] + P[3 * i + 1] * v[1] + P[3 * i + 2] * v[2]
        b[0] = Math.min(b[0], x)
        b[1] = Math.max(b[1], x)
        b[2] = Math.min(b[2], y)
        b[3] = Math.max(b[3], y)
      }
      return b
    }
    const rest = []
    for (let i = 0; i < m; i++) {
      if (set.has(i)) continue
      const t = n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - c.d
      if (t > tol) above++
      else if (t < -tol) below++
      if (Math.abs(t) > tol) rest.push(i)
    }
    if (rest.length < 50) continue
    const side = above >= below ? 1 : -1
    if (Math.min(above, below) > 0.05 * (above + below)) continue
    // It runs out past the rest, seen square to it: on three sides at least, by 2 mm or 3 % of its size.
    const bb = box(c.inliers)
    const rb = box(rest.filter((i) => side * (n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - c.d) > 0))
    const margin = Math.max(2, 0.03 * Math.max(bb[1] - bb[0], bb[3] - bb[2]))
    const margins = [rb[0] - bb[0], bb[1] - rb[1], rb[2] - bb[2], bb[3] - rb[3]]
    if (margins.filter((x) => x >= margin).length < 3) continue
    const normal = n.map((x) => x * side)
    // The band taken: four times the base's own scatter about the plane, not the width the search allowed, so as
    // little of the part's foot as can be goes with it.
    let ss = 0
    for (const i of c.inliers) ss += (n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - c.d) ** 2
    const rms = Math.sqrt(ss / c.inliers.length)
    const band = Math.min(tol, Math.max(4 * rms, 0.08))
    return { point: c.point, normal, tolerance: +band.toFixed(4), rms: +rms.toFixed(4), inliers: c.inliers.length, of: m, margins: margins.map((x) => Math.round(x * 10) / 10) }
  }
  return null
}

/**
 * The points a base takes: those within its tolerance of the plane, and everything beyond it, away from the part;
 * plus, above it, anything within `above` mm (putty, the fuzz where the part meets it). A byte a point.
 */
export function baseMask(cloud, { point, normal, tolerance, above = 0, keepWalls = true, spacing = null }) {
  const P = cloud.positions
  const d = normal[0] * point[0] + normal[1] * point[1] + normal[2] * point[2]
  const top = tolerance + Math.max(0, above)
  const mask = new Uint8Array(cloud.count)
  let taken = 0
  for (let i = 0; i < cloud.count; i++) if (normal[0] * P[3 * i] + normal[1] * P[3 * i + 1] + normal[2] * P[3 * i + 2] - d <= top) {
    mask[i] = 1
    taken++
  }
  // Raised on purpose (above), the band is what was asked for.
  if (!keepWalls || above > 0 || !taken || taken === cloud.count) return mask
  keepWallFeet(cloud, mask, { normal, d, top, spacing })
  return mask
}

/**
 * The part's own walls where they stand on the base, given back to it (the base step shaved a part's foot: 553 points
 * of the bracket in the AI model's trial, the bottom 0.1 mm of every side). A point in the band is the part's when the
 * part carries straight on above it: the points just over the band, seen down the plane's normal, mark where the walls
 * stand, and a point of the band within a cell or so of one (cells a quarter of the point spacing) stays. The table
 * round the foot lies beside the walls, not under them, so it goes; a strip of it about half a spacing wide would stay
 * with the foot, and a mesh made of it flares out there (a plate 8 mm thick came out 9.6, K80): with normals, a point
 * that faces as the base does is the base's, a wall's faces across it. Only what stands within twelve spacings of the base marks a wall: the table under an overhang higher
 * than that still goes.
 */
function keepWallFeet(cloud, mask, { normal, d, top, spacing }) {
  const P = cloud.positions
  const n = cloud.count
  const sp = spacing > 0 ? spacing : spacingOf(P, n)
  if (!(sp > 0)) return
  // Two directions in the plane.
  const [nx, ny, nz] = normal
  const ref = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  let u = [ny * ref[2] - nz * ref[1], nz * ref[0] - nx * ref[2], nx * ref[1] - ny * ref[0]]
  const lu = Math.hypot(...u)
  u = u.map((x) => x / lu)
  const v = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]]
  // Cells a quarter spacing wide, a point's own and the eight round it looked at: a wall's points fall on both sides
  // of a cell's edge with the noise, and the table half a spacing out is not reached.
  const cell = 0.25 * sp
  const OFF = 2 ** 25
  const W = 2 ** 26
  const ij = (i) => {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    return [Math.floor((u[0] * x + u[1] * y + u[2] * z) / cell) + OFF, Math.floor((v[0] * x + v[1] * y + v[2] * z) / cell) + OFF]
  }
  // A cell's number: its two indices, offset to stay positive, in one float (exact below 2^53).
  const key = (i) => {
    const [a, b] = ij(i)
    return a * W + b
  }
  const slab = top + 12 * sp
  const walls = new Set()
  for (let i = 0; i < n; i++) {
    if (mask[i]) continue
    const h = nx * P[3 * i] + ny * P[3 * i + 1] + nz * P[3 * i + 2] - d
    if (h <= slab) walls.add(key(i))
  }
  if (!walls.size) return
  const N = cloud.normals
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue
    // Within some 30° of the base's own normal (a wall leaning in as far as 60° keeps its foot).
    if (N && nx * N[3 * i] + ny * N[3 * i + 1] + nz * N[3 * i + 2] > 0.86 * Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2])) continue
    const [a, b] = ij(i)
    for (let da = -1; da <= 1 && mask[i]; da++) {
      for (let db = -1; db <= 1; db++) {
        if (walls.has((a + da) * W + b + db)) {
          mask[i] = 0
          break
        }
      }
    }
  }
}

/**
 * Each piece told apart by rule, with how sure: 'base' (the found base's own points), 'part' (the largest piece off
 * it), 'loose' (under 1 % of the part), 'fixture' (a large piece against the base or the part), 'unknown'. The pieces
 * are the cloud's with the base taken out. Returns { base, pieces: [{ k, count, min, max, centre, kind, sure }],
 * labels } — labels a piece number a point, −1 for the base's points. A marker piece that is the mat, not a block, has
 * mat: true.
 */
export function scorePieces(cloud, { gap = null, why = null } = {}) {
  const sp = spacingOf(cloud.positions, cloud.count)
  const base = findBase(cloud)
  const off = new Uint8Array(cloud.count).fill(1)
  if (base) {
    const m = baseMask(cloud, base)
    for (let i = 0; i < cloud.count; i++) off[i] = m[i] ^ 1
  }
  const g = gap > 0 ? gap : Math.max(4 * sp, 0.5)
  const comp = components(cloud, g, off)
  // Marker blocks round the part (a set of them, and pieces of the mat joining them) are not the part, however large:
  // the part is the largest piece that is not one, put first.
  const marker = markerPieces(cloud, comp, sp, g, why, base)
  // Of them, the mat (not blocks): where it lies on the base, or in pieces in a plane of its own.
  const mats = new Set(marker.mats ?? [])
  if (marker.size) partFirst(comp, comp.sizes.findIndex((_, k) => !marker.has(k)), marker, mats)
  for (const k of matInPieces(cloud, comp, sp, marker, why)) {
    marker.add(k)
    mats.add(k)
  }
  // No base found, and the largest piece a sheet that another stands on: the table, apart from the part (K75).
  const table = new Set()
  const apart = base ? null : tableApart(cloud, comp, sp, marker)
  if (apart) {
    table.add(0)
    partFirst(comp, apart.part, marker, mats, table)
  }
  const boxes = piecesOf(cloud, comp)
  // How near each piece comes to the base: its lowest point's height over the plane.
  const lowest = boxes.map(() => Infinity)
  if (base) {
    const P = cloud.positions
    const n = base.normal
    const d = n[0] * base.point[0] + n[1] * base.point[1] + n[2] * base.point[2]
    for (let i = 0; i < cloud.count; i++) {
      const k = comp.labels[i]
      if (k < 0) continue
      const h = n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d
      if (h < lowest[k]) lowest[k] = h
    }
  }
  const part = boxes[0]
  const pieces = boxes.map((b, k) => {
    const round = (o) => ({ k, count: b.count, min: b.min.map((v) => +v.toFixed(3)), max: b.max.map((v) => +v.toFixed(3)), centre: b.centre.map((v) => +v.toFixed(3)), ...o })
    if (k === 0) return round({ kind: 'part', sure: boxes.length === 1 ? 1 : Math.max(0.5, Math.min(1, 0.5 + (b.count - Math.max(0, ...boxes.slice(1).filter((_, j) => !marker.has(j + 1) && !table.has(j + 1)).map((x) => x.count))) / b.count / 2)) })
    if (marker.has(k)) return round({ kind: 'marker', sure: 0.8, ...(mats.has(k) ? { mat: true } : {}) })
    if (table.has(k)) return round({ kind: 'base', sure: 0.7, apart: true })
    const share = b.count / part.count
    if (share < 0.01) return round({ kind: 'loose', sure: +Math.min(1, 1 - share * 50).toFixed(2) })
    // A large piece against the part (its box meets the part's) or standing on the base: a clamp, a stand.
    const touches = [0, 1, 2].every((a) => b.min[a] <= part.max[a] + 3 * sp && b.max[a] >= part.min[a] - 3 * sp)
    const stands = base && lowest[k] < base.tolerance * 4 + 1
    if (touches || stands) return round({ kind: 'fixture', sure: touches && stands ? 0.7 : 0.5 })
    return round({ kind: 'unknown', sure: 0.3 })
  })
  return { base, pieces, labels: comp.labels, spacing: sp, ...(apart ? { tableApart: apart.plane } : {}) }
}

/** A sheet: this share of its points at least on one plane. */
const SHEET_ON_PLANE = 0.7
/** The piece standing on it: this share of the sheet's size at least, this share of it on one side. */
const ON_SHEET_LEAST = 0.05
const ON_SHEET_SIDE = 0.95
/** The pieces after the largest looked at for one standing on it. */
const ON_SHEET_PIECES = 8
/** Points of a piece judged at most: an even pick. */
const SHEET_SAMPLE = 4000

/**
 * The table, a piece apart from the part (CLEANUP.md K74, K75): no base was found, because the scan saw something past
 * the table as well (its far side, a wall), and the table, larger than the part, was taken for it. On f3759c9c: a
 * table of 89,171 points, 90 % of them on one plane, the part (51,748) apart from it, 0.6 mm over it. The largest
 * piece is a table when most of it lies on one plane and another piece, not a marker block, stands on one side of it,
 * its foot within a few millimetres, the plane running out past it on all four sides. A part with a face that large
 * is one piece with what stands on that face, so is not taken. Returns { part: the piece standing on it, plane } or
 * null.
 */
function tableApart(cloud, comp, sp, marker) {
  if (comp.sizes.length < 2 || marker.has(0)) return null
  const P = cloud.positions
  const look = Math.min(comp.sizes.length, ON_SHEET_PIECES + 1)
  const step = comp.sizes.slice(0, look).map((c) => Math.max(1, Math.floor(c / SHEET_SAMPLE)))
  const seen = new Int32Array(look)
  const lists = Array.from({ length: look }, () => [])
  for (let i = 0; i < cloud.count; i++) {
    const k = comp.labels[i]
    if (k < 0 || k >= look) continue
    if (seen[k]++ % step[k] === 0) lists[k].push(i)
  }
  const sheet = lists[0]
  if (sheet.length < 100) return null
  const tol = Math.max(1.5 * sp, 0.15)
  const rand = rng(11)
  let best = null
  for (let it = 0; it < 200; it++) {
    const [a, b, c] = [0, 1, 2].map(() => sheet[Math.floor(rand() * sheet.length)])
    const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
    const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
    const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...nrm)
    if (l < 1e-9) continue
    const n = nrm.map((x) => x / l)
    const d0 = n[0] * P[3 * a] + n[1] * P[3 * a + 1] + n[2] * P[3 * a + 2]
    let score = 0
    for (const i of sheet) if (Math.abs(n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d0) <= tol) score++
    if (!best || score > best.score) best = { n, d0, score }
  }
  if (!best || best.score < SHEET_ON_PLANE * sheet.length) return null
  const on = sheet.filter((i) => Math.abs(best.n[0] * P[3 * i] + best.n[1] * P[3 * i + 1] + best.n[2] * P[3 * i + 2] - best.d0) <= tol)
  const f = fitPlane(P, on)
  const n = f.normal
  const d = n[0] * f.point[0] + n[1] * f.point[1] + n[2] * f.point[2]
  const [u, v] = inPlane(n)
  const box = (list) => {
    const bx = [Infinity, -Infinity, Infinity, -Infinity]
    for (const i of list) {
      const x = P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]
      const y = P[3 * i] * v[0] + P[3 * i + 1] * v[1] + P[3 * i + 2] * v[2]
      bx[0] = Math.min(bx[0], x)
      bx[1] = Math.max(bx[1], x)
      bx[2] = Math.min(bx[2], y)
      bx[3] = Math.max(bx[3], y)
    }
    return bx
  }
  const foot = box(on)
  const margin = Math.max(2, 0.03 * Math.max(foot[1] - foot[0], foot[3] - foot[2]))
  const near = Math.max(5, 10 * sp)
  for (let k = 1; k < look; k++) {
    if (marker.has(k) || comp.sizes[k] < ON_SHEET_LEAST * comp.sizes[0] || lists[k].length < 50) continue
    let up = 0
    let low = Infinity
    let high = -Infinity
    for (const i of lists[k]) {
      const t = n[0] * P[3 * i] + n[1] * P[3 * i + 1] + n[2] * P[3 * i + 2] - d
      if (t > 0) up++
      low = Math.min(low, t)
      high = Math.max(high, t)
    }
    const side = up >= lists[k].length - up ? 1 : -1
    if (Math.max(up, lists[k].length - up) < ON_SHEET_SIDE * lists[k].length) continue
    // Its foot within reach of the plane, on its side.
    if ((side > 0 ? Math.max(0, low) : Math.max(0, -high)) > near) continue
    const b = box(lists[k])
    if (!(b[0] - foot[0] >= margin && foot[1] - b[1] >= margin && b[2] - foot[2] >= margin && foot[3] - b[3] >= margin)) continue
    // The band taken: the width it was found in. The part stands apart from it, so none of its foot lies within.
    return { part: k, plane: { point: f.point.map((x) => +x.toFixed(3)), normal: n.map((x) => +(x * side).toFixed(4)), tolerance: +tol.toFixed(3) } }
  }
  return null
}

// ---------------------------------------------------------------- marker blocks

// The blocks a scan with markers is made round the part (Revopoint's: small
// polyhedra, a sticker on each face) come out as pieces of their own: their
// black faces and the stickers' black rings scan poorly, so a block is a few
// flat faces and the stickers' white discs, apart from the rest; where the mat
// under them scanned too, a few are joined by bits of it into one piece, which
// can be larger than the part. By shape alone (the scans carry no colour, and
// the stickers are no longer proud of the faces): a block is small and nearly
// all of it lies on a few planes, three of them at least a face's share; a
// chain is a plane (the mat) with blocks standing on it. Taken only as a set
// (two blocks at least): one small faceted piece alone may be the part.
// Measured 2 December 2026 on the Revo Scan projects in testdata/revo, against
// the markers Revo Scan recorded (marker_framework.mkf): every piece carrying
// them was a block or a chain of them, and no part was taken for one.

/** A marker block is no wider than this, mm: Revopoint's measure about 25 to 30 across in their scans. */
export const BLOCK_MAX = 40
/** …and no smaller than this whole: a flat part's small bosses are not blocks standing on a mat. */
const BLOCK_MIN = 12
/** At least this share of a block's points lies on its planes (12 at most: a dodecahedron's faces)… */
const BLOCK_ON_PLANES = 0.85
/** …three of them holding this share each at least: faces, not a plate with an edge. */
const BLOCK_FACE = 0.08
/**
 * A chain: its largest plane (the mat) holds this share at least, the rest stands on one side of it (this share at
 * least), and blocks are this share of the rest at least.
 */
const MAT_SHARE = 0.15
const ONE_SIDE = 0.95
const CHAIN_BLOCKS = 0.85
/** A piece lying within this of the base everywhere (mm), among marker blocks, is the mat they stand on. */
const MAT_OVER = 2
/**
 * With the base, a piece's size is read without this share of its points at each end: a scan's edges trail spikes.
 * Not without it: on 823b16bf a part of 45 mm standing on a bit of mat came to 39.4 so, a block.
 */
const SIZE_TRIM = 0.05
/** The points a piece is judged on at most: an even pick of them. */
const BLOCK_SAMPLE = 3000
/** The pieces judged at most, largest first, each at least this share of the largest. */
const BLOCK_PIECES = 24
const BLOCK_LEAST = 0.01

/**
 * The planes most of a set of points lies on, largest first (greedy RANSAC, seeded): [{ share, normal, d }] of the
 * points list (indices into P), each holding `least` of them at least, `most` of them.
 */
function planesOf(P, list, tol, rand, { most = 12, least = 0.03, tries = 200 } = {}) {
  const n = list.length
  const left = new Uint8Array(n).fill(1)
  let remaining = n
  const out = []
  while (out.length < most && remaining >= Math.max(3, least * n)) {
    const free = []
    for (let j = 0; j < n; j++) if (left[j]) free.push(j)
    let best = null
    for (let t = 0; t < tries; t++) {
      const [a, b, c] = [0, 1, 2].map(() => list[free[Math.floor(rand() * free.length)]])
      const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
      const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
      const nr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(...nr)
      if (l < 1e-9) continue
      const N = nr.map((x) => x / l)
      const d = N[0] * P[3 * a] + N[1] * P[3 * a + 1] + N[2] * P[3 * a + 2]
      let count = 0
      for (let k = 0; k < free.length; k += 2) {
        const i = list[free[k]]
        if (Math.abs(N[0] * P[3 * i] + N[1] * P[3 * i + 1] + N[2] * P[3 * i + 2] - d) <= tol) count++
      }
      if (!best || count > best.count) best = { count, N, d }
    }
    if (!best) break
    let count = 0
    for (const j of free) {
      const i = list[j]
      if (Math.abs(best.N[0] * P[3 * i] + best.N[1] * P[3 * i + 1] + best.N[2] * P[3 * i + 2] - best.d) <= tol) {
        left[j] = 0
        count++
      }
    }
    if (count < least * n) break
    out.push({ share: count / n, normal: best.N, d: best.d })
    remaining -= count
  }
  return out
}

/** An even pick of at most `max` of a list. */
const evenPick = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, j) => list[Math.floor((j * list.length) / max)]))

/** The spread of values without SIZE_TRIM of them at each end. */
function spread(values) {
  values.sort((a, b) => a - b)
  const t = Math.floor(SIZE_TRIM * (values.length - 1))
  return values[values.length - 1 - t] - values[t]
}

/**
 * The size of points (indices into P) on the base (up, its normal), mm, without the outermost (spread): the larger of
 * the height and the footprint's longer side with the footprint turned to its narrowest (every 5°).
 */
function sizeOf(P, list, up) {
  const along = (a) => spread(list.map((i) => a[0] * P[3 * i] + a[1] * P[3 * i + 1] + a[2] * P[3 * i + 2]))
  const ref = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  let u = [up[1] * ref[2] - up[2] * ref[1], up[2] * ref[0] - up[0] * ref[2], up[0] * ref[1] - up[1] * ref[0]]
  const lu = Math.hypot(...u)
  u = u.map((x) => x / lu)
  const v = [up[1] * u[2] - up[2] * u[1], up[2] * u[0] - up[0] * u[2], up[0] * u[1] - up[1] * u[0]]
  let foot = Infinity
  for (let deg = 0; deg < 90; deg += 5) {
    const c = Math.cos((deg * Math.PI) / 180)
    const s = Math.sin((deg * Math.PI) / 180)
    const a = [0, 1, 2].map((k) => c * u[k] + s * v[k])
    const b = [0, 1, 2].map((k) => -s * u[k] + c * v[k])
    foot = Math.min(foot, Math.max(along(a), along(b)))
  }
  return Math.max(along(up), foot)
}

/** The box's largest side, mm, of points (indices into P). */
function widthOf(P, list) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const i of list) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], P[3 * i + a])
      hi[a] = Math.max(hi[a], P[3 * i + a])
    }
  }
  return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
}

/**
 * Whether points (indices into P) are a marker block by shape: small, and nearly all on a few planes, three faces at
 * least. Its size: with the base (up, its normal), its height and its footprint turned to its narrowest, without the
 * outermost points (SIZE_TRIM); else the box on the axes. On 63920be9 two blocks of four, tilted on the axes and
 * trailing spikes, measured 40 and 53 mm on the axes, and stayed.
 */
function blockShaped(P, list, tol, rand, why = null, { faces = 3, up = null } = {}) {
  const pick = evenPick(list, BLOCK_SAMPLE)
  const width = list.length < 30 ? 0 : up ? sizeOf(P, pick, up) : widthOf(P, list)
  if (list.length < 30 || width > BLOCK_MAX || (faces >= 3 && width < BLOCK_MIN)) {
    why?.push({ n: list.length, width: +width.toFixed(1), block: false })
    return false
  }
  const planes = planesOf(P, pick, tol, rand)
  const block = planes.reduce((s, p) => s + p.share, 0) >= BLOCK_ON_PLANES && planes.filter((p) => p.share >= BLOCK_FACE).length >= faces
  why?.push({ n: list.length, width: +width.toFixed(1), planes: planes.map((p) => +p.share.toFixed(2)), block })
  return block
}

/**
 * How many marker blocks a piece is joined from by a mat (its largest plane taken away, what stood on it is blocks):
 * 0 where it is not such a chain.
 */
function blocksInChain(P, list, tol, gap, rand, why = null, up = null) {
  const pick = evenPick(list, BLOCK_SAMPLE)
  // Tried more often than a block's faces: a mat of a fifth of the points has three of them in a try 1 time in 100.
  const [mat] = planesOf(P, pick, tol, rand, { most: 1, tries: 800 })
  why?.push({ mat: mat ? +mat.share.toFixed(2) : 0 })
  if (!mat || mat.share < MAT_SHARE) return 0
  // What is off the mat, as points of its own, joined as the pieces are.
  const height = (i) => mat.normal[0] * P[3 * i] + mat.normal[1] * P[3 * i + 1] + mat.normal[2] * P[3 * i + 2] - mat.d
  const off = list.filter((i) => Math.abs(height(i)) > 2 * tol)
  if (off.length < 30) return 0
  const over = off.filter((i) => height(i) > 0).length
  why?.push({ oneSide: +(Math.max(over, off.length - over) / off.length).toFixed(2) })
  if (Math.max(over, off.length - over) < ONE_SIDE * off.length) return 0
  const sub = new Float32Array(off.length * 3)
  off.forEach((i, j) => sub.set(P.subarray(3 * i, 3 * i + 3), 3 * j))
  const parts = components({ positions: sub, count: off.length }, gap)
  const members = parts.sizes.map(() => [])
  for (let j = 0; j < off.length; j++) if (parts.labels[j] >= 0) members[parts.labels[j]].push(off[j])
  // Blocks, and beside one at least, what is left of others seen on a face or two (small, and flat to the last).
  let blocks = 0
  let inBlocks = 0
  let seenInPart = 0
  for (const m of members) {
    if (m.length < 0.03 * off.length) break
    if (blockShaped(P, m, tol, rand, why, { up })) {
      blocks++
      inBlocks += m.length
    } else if (blockShaped(P, m, tol, rand, why, { faces: 1, up })) seenInPart += m.length
  }
  why?.push({ off: off.length, inBlocks, seenInPart })
  return blocks && inBlocks + seenInPart >= CHAIN_BLOCKS * off.length ? blocks : 0
}

/**
 * The pieces (numbers in comp, largest first) that are marker blocks, or chains of them on bits of a mat, or with the
 * base (the plane the scan stood on), a mat lying on it (within MAT_OVER everywhere): a Set, empty unless two blocks at
 * least are found, and never every piece of a size to judge.
 */
export function markerPieces(cloud, comp, spacing, gap, why = null, base = null) {
  const P = cloud.positions
  const largest = comp.sizes[0] ?? 0
  const judged = comp.sizes.map((c, k) => k).filter((k) => comp.sizes[k] >= Math.max(30, BLOCK_LEAST * largest)).slice(0, BLOCK_PIECES)
  if (judged.length < 2) return new Set()
  const wanted = new Set(judged)
  const members = new Map(judged.map((k) => [k, []]))
  for (let i = 0; i < cloud.count; i++) if (wanted.has(comp.labels[i])) members.get(comp.labels[i]).push(i)
  const tol = Math.max(0.15, 2 * spacing)
  const rand = rng(11)
  const up = base?.normal ?? null
  const mats = new Set()
  const blocks = new Set(judged.filter((k) => blockShaped(P, members.get(k), tol, rand, why && (why[k] = []), { up })))
  if (blocks.size < 2) return new Set()
  // Chains only where blocks stand alone too: a mat with blocks on it is then theirs.
  const out = new Set(blocks)
  for (const k of judged) if (!blocks.has(k) && blocksInChain(P, members.get(k), tol, gap, rand, why && (why[`chain ${k}`] = []), up) > 0) out.add(k)
  if (base) {
    const d = up[0] * base.point[0] + up[1] * base.point[1] + up[2] * base.point[2]
    const heights = (k) => evenPick(members.get(k), BLOCK_SAMPLE).map((i) => up[0] * P[3 * i] + up[1] * P[3 * i + 1] + up[2] * P[3 * i + 2] - d)
    // The mat they stand on, where it lies on the base: a sheet a millimetre or so over it everywhere (63920be9: 29,069
    // points along one edge, 0.6 to 1.1 mm up, left with the part). Only among blocks: alone, a sheet may be the part.
    for (const k of judged) {
      if (out.has(k)) continue
      const top = Math.max(...heights(k))
      if (why) why[`mat ${k}`] = { top: +top.toFixed(2) }
      if (top <= MAT_OVER) {
        out.add(k)
        mats.add(k)
      }
    }
    // A block seen on a face or two (small, flat to the last), standing on the base clear of the part's box: as a
    // chain takes them beside a block (63920be9: one 77 % on its top face, left with the part).
    const part = judged.find((k) => !out.has(k))
    const boxOf = (k) => {
      const lo = [Infinity, Infinity, Infinity]
      const hi = [-Infinity, -Infinity, -Infinity]
      for (const i of evenPick(members.get(k), BLOCK_SAMPLE)) for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], P[3 * i + a])
        hi[a] = Math.max(hi[a], P[3 * i + a])
      }
      return { lo, hi }
    }
    const pb = part === undefined ? null : boxOf(part)
    for (const k of judged) {
      if (out.has(k) || k === part || !pb) continue
      const b = boxOf(k)
      const clear = [0, 1, 2].some((a) => b.lo[a] > pb.hi[a] + gap || b.hi[a] < pb.lo[a] - gap)
      const stands = Math.min(...heights(k)) <= MAT_OVER
      if (clear && stands && blockShaped(P, members.get(k), tol, rand, why && (why[`seen ${k}`] = []), { faces: 1, up })) out.add(k)
    }
  }
  // The part is left, whatever, and is no block: the largest piece left outnumbers every block standing alone (a
  // part among them as small as they are, or of their shape, leaves the scan as it is).
  const part = judged.find((k) => !out.has(k))
  if (part === undefined || comp.sizes[part] <= Math.max(...[...blocks].map((k) => comp.sizes[k]))) return new Set()
  out.mats = mats
  return out
}

/** The pieces renumbered with the part (number `k`) first, the rest in their order; `marker` renumbered with them. */
function partFirst(comp, k, ...sets) {
  if (k <= 0) return
  const order = [k, ...comp.sizes.map((_, j) => j).filter((j) => j !== k)]
  const to = new Int32Array(order.length)
  order.forEach((old, now) => (to[old] = now))
  for (let i = 0; i < comp.labels.length; i++) if (comp.labels[i] >= 0) comp.labels[i] = to[comp.labels[i]]
  comp.sizes = order.map((old) => comp.sizes[old])
  for (const set of sets) {
    const was = [...set]
    set.clear()
    for (const old of was) set.add(to[old])
  }
}

/** A piece of the mat in pieces: this many points at least, flat to this share, and this many of them in one plane. */
const MAT_LEAST = 100
const MAT_FLAT = 0.9
const MAT_GROUP = 3
/** The pieces looked at for it at most, largest first. */
const MAT_PIECES = 80
/** The part lies on that plane for less than this share of it: the mat is beside the part, not a face of it. */
const MAT_PART_ON = 0.05

/**
 * The marker mat in pieces (fac429a2: a lattice of its printed lines, the scanner seeing the lines and not the white
 * between, in 746 pieces): flat pieces, not the part (number 0) nor taken already, three or more of them lying in one
 * plane that the part does not lie on. The pieces' numbers, the largest such group; [] where there is none. A plate
 * part's own pieces lie in its plane, and stay.
 */
function matInPieces(cloud, comp, spacing, taken, why = null) {
  const P = cloud.positions
  const cands = comp.sizes.map((_, k) => k).filter((k) => k > 0 && !taken.has(k) && comp.sizes[k] >= MAT_LEAST).slice(0, MAT_PIECES)
  if (cands.length < MAT_GROUP) return []
  const wanted = new Set([0, ...cands])
  const members = new Map([...wanted].map((k) => [k, []]))
  for (let i = 0; i < cloud.count; i++) if (wanted.has(comp.labels[i])) members.get(comp.labels[i]).push(i)
  const tol = Math.max(0.15, 2 * spacing)
  const rand = rng(13)
  const sample = new Map([...members].map(([k, m]) => [k, evenPick(m, 1500)]))
  const onPlane = (k, pl) => {
    const m = sample.get(k)
    let on = 0
    for (const i of m) if (Math.abs(pl.normal[0] * P[3 * i] + pl.normal[1] * P[3 * i + 1] + pl.normal[2] * P[3 * i + 2] - pl.d) <= 2 * tol) on++
    return m.length ? on / m.length : 0
  }
  const flats = []
  for (const k of cands) {
    const [pl] = planesOf(P, sample.get(k), tol, rand, { most: 1, tries: 100 })
    if (pl && pl.share >= MAT_FLAT) flats.push({ k, pl })
  }
  let best = []
  let bestCount = 0
  for (const f of flats) {
    const group = flats.filter((g) => Math.abs(g.pl.normal[0] * f.pl.normal[0] + g.pl.normal[1] * f.pl.normal[1] + g.pl.normal[2] * f.pl.normal[2]) > 0.98 && onPlane(g.k, f.pl) >= MAT_FLAT)
    const count = group.reduce((s, g) => s + comp.sizes[g.k], 0)
    if (group.length >= MAT_GROUP && count > bestCount && onPlane(0, f.pl) < MAT_PART_ON) {
      best = group.map((g) => g.k)
      bestCount = count
    }
  }
  if (why) why.matInPieces = { flats: flats.length, taken: best.length, points: bestCount }
  return best
}
