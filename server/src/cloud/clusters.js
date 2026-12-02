// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The pieces of a cloud and what each is (CLEANUP.md K7, K8): points joined
// where they lie within a gap of each other, the table or turntable found as
// the large flat the rest stands on, and each piece scored as the part, the
// base, a loose bit, a fixture or not known — by rule, with no model. K33's
// AI labels build on this table.

import { Grid, eigen3, spacingOf } from './grid.js'

/**
 * The cloud's pieces: points within gap (mm) of each other joined, through a grid of cells gap/√3 wide (so every
 * point of a cell is within gap of every other) and the cells beside each joined where any two of their points are.
 * only: a byte a point, the points to take (the others get −1). Returns { labels: Int32Array (a piece's number,
 * largest first), sizes: [count …] }.
 */
export function components(cloud, gap, only = null) {
  const n = cloud.count
  const P = cloud.positions
  const cell = gap / Math.sqrt(3)
  const g = new Grid(P, n, cell)
  const slots = g.start.length
  // Union–find over the occupied cells.
  const parent = new Int32Array(slots).fill(-1)
  const used = new Uint8Array(slots)
  for (let s = 0; s < slots; s++) {
    if (g.start[s] < 0) continue
    if (only) {
      let any = false
      for (let t = g.start[s], e = t + g.len[s]; t < e && !any; t++) any = only[g.order[t]] === 1
      if (!any) continue
    }
    used[s] = 1
    parent[s] = s
  }
  const find = (s) => {
    while (parent[s] !== s) {
      parent[s] = parent[parent[s]]
      s = parent[s]
    }
    return s
  }
  const gap2 = gap * gap
  const slotAt = (x, y, z) => {
    // The grid's own lookup, by a point's cell coordinates.
    let s = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & g.mask
    for (;;) {
      if (g.start[s] < 0) return -1
      if (g.kx[s] === x && g.ky[s] === y && g.kz[s] === z) return s
      s = (s + 1) & g.mask
    }
  }
  for (let s = 0; s < slots; s++) {
    if (!used[s]) continue
    const x = g.kx[s]
    const y = g.ky[s]
    const z = g.kz[s]
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          // Each pair once; cells two apart can still hold points within gap of each other.
          if (dz < 0 || (dz === 0 && (dy < 0 || (dy === 0 && dx <= 0)))) continue
          const o = slotAt(x + dx, y + dy, z + dz)
          if (o < 0 || !used[o]) continue
          const a = find(s)
          const b = find(o)
          if (a === b) continue
          // Joined where any point of one is within gap of any of the other.
          let near = false
          for (let t = g.start[s], e = t + g.len[s]; t < e && !near; t++) {
            const i = g.order[t]
            if (only && !only[i]) continue
            for (let u = g.start[o], f = u + g.len[o]; u < f; u++) {
              const j = g.order[u]
              if (only && !only[j]) continue
              if ((P[3 * i] - P[3 * j]) ** 2 + (P[3 * i + 1] - P[3 * j + 1]) ** 2 + (P[3 * i + 2] - P[3 * j + 2]) ** 2 <= gap2) {
                near = true
                break
              }
            }
          }
          if (near) parent[a] = b
        }
      }
    }
  }
  // Each point's piece, then the pieces numbered by size, largest first.
  const root = new Int32Array(n).fill(-1)
  for (let s = 0; s < slots; s++) {
    if (!used[s]) continue
    const r = find(s)
    for (let t = g.start[s], e = t + g.len[s]; t < e; t++) {
      const i = g.order[t]
      if (!only || only[i]) root[i] = r
    }
  }
  const count = new Map()
  for (let i = 0; i < n; i++) if (root[i] >= 0) count.set(root[i], (count.get(root[i]) ?? 0) + 1)
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1])
  const number = new Map(ranked.map(([r], k) => [r, k]))
  const labels = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) if (root[i] >= 0) labels[i] = number.get(root[i])
  return { labels, sizes: ranked.map(([, c]) => c) }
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
      if (!near && (thin[3 * j] - x) ** 2 + (thin[3 * j + 1] - y) ** 2 + (thin[3 * j + 2] - z) ** 2 <= r2) near = true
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
 * round the foot lies beside the walls, not under them, so it goes; a strip of it about half a spacing wide stays with
 * the foot. Only what stands within twelve spacings of the base marks a wall: the table under an overhang higher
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
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue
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
 * labels } — labels a piece number a point, −1 for the base's points.
 */
export function scorePieces(cloud, { gap = null } = {}) {
  const sp = spacingOf(cloud.positions, cloud.count)
  const base = findBase(cloud)
  const off = new Uint8Array(cloud.count).fill(1)
  if (base) {
    const m = baseMask(cloud, base)
    for (let i = 0; i < cloud.count; i++) off[i] = m[i] ^ 1
  }
  const comp = components(cloud, gap > 0 ? gap : Math.max(4 * sp, 0.5), off)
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
    if (k === 0) return round({ kind: 'part', sure: boxes.length === 1 ? 1 : Math.min(1, 0.5 + (b.count - (boxes[1]?.count ?? 0)) / b.count / 2) })
    const share = b.count / part.count
    if (share < 0.01) return round({ kind: 'loose', sure: +Math.min(1, 1 - share * 50).toFixed(2) })
    // A large piece against the part (its box meets the part's) or standing on the base: a clamp, a stand.
    const touches = [0, 1, 2].every((a) => b.min[a] <= part.max[a] + 3 * sp && b.max[a] >= part.min[a] - 3 * sp)
    const stands = base && lowest[k] < base.tolerance * 4 + 1
    if (touches || stands) return round({ kind: 'fixture', sure: touches && stands ? 0.7 : 0.5 })
    return round({ kind: 'unknown', sure: 0.3 })
  })
  return { base, pieces, labels: comp.labels, spacing: sp }
}
