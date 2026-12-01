// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scans merged where they overlap (CLEANUP.md K30): once placed, two scans
// that saw the same surface hold it twice, a little apart — their noise and
// whatever error is left in the fit. In each small cell of space the scans
// there are weighed: the denser and the less scattered is the better seen, and
// the others' points there are taken out, but only where the better one has a
// point near enough to stand for them, so no gap opens where it stops. Points
// outside the overlap are not touched; the scans themselves stay as they are,
// the step only shapes the result.

import { Grid, eigen3, spacingOf } from './grid.js'

/** The coarsest of the scans' own spacings, each on up to 50,000 of its points (the first: an even sample). */
function scanSpacing(P, scan, n) {
  const lists = new Map()
  for (let i = 0; i < n; i++) {
    let l = lists.get(scan[i])
    if (!l) lists.set(scan[i], (l = []))
    if (l.length < 150000) l.push(P[3 * i], P[3 * i + 1], P[3 * i + 2])
  }
  let worst = 0
  for (const l of lists.values()) if (l.length >= 30) worst = Math.max(worst, spacingOf(Float32Array.from(l), l.length / 3))
  return worst || spacingOf(P, n)
}

/**
 * The points a merge takes out (1), and what it found: { mask, overlapped (points in cells several scans share),
 * cells, spacing }. cloud.scan: each point's scan. cell: the cells' width (mm; four spacings where not given).
 */
export function mergeMask(cloud, { cell = null } = {}) {
  const n = cloud.count
  const P = cloud.positions
  const scan = cloud.scan
  const mask = new Uint8Array(n)
  if (!scan || n < 10) return { mask, overlapped: 0, cells: 0, spacing: 0 }
  let one = true
  for (let i = 1; i < n && one; i++) if (scan[i] !== scan[0]) one = false
  if (one) return { mask, overlapped: 0, cells: 0, spacing: 0 }
  // Each scan's own spacing (two scans laid together lie closer than either), the coarsest of them.
  const spacing = scanSpacing(P, scan, n)
  const w = cell > 0 ? cell : Math.max(4 * spacing, 1e-3)
  const big = new Grid(P, n, w)
  // The scan each point's cell is best seen by (255: one scan alone there).
  const better = new Uint8Array(n).fill(255)
  let overlapped = 0
  let cells = 0
  const stats = new Map()
  const size = big.start.length
  for (let s = 0; s < size; s++) {
    const st = big.start[s]
    if (st < 0) continue
    const len = big.len[s]
    stats.clear()
    for (let t = st; t < st + len; t++) {
      const i = big.order[t]
      let a = stats.get(scan[i])
      if (!a) {
        a = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        stats.set(scan[i], a)
      }
      const x = P[3 * i]
      const y = P[3 * i + 1]
      const z = P[3 * i + 2]
      a[0]++
      a[1] += x
      a[2] += y
      a[3] += z
      a[4] += x * x
      a[5] += x * y
      a[6] += x * z
      a[7] += y * y
      a[8] += y * z
      a[9] += z * z
    }
    if (stats.size < 2) continue
    cells++
    // Each scan here: its points over how scattered they lie off their plane — the better seen, the higher.
    let best = -1
    let bestScore = -Infinity
    for (const [k, a] of stats) {
      const m = a[0]
      if (m < 3) continue
      const mx = a[1] / m
      const my = a[2] / m
      const mz = a[3] / m
      const cov = [a[4] / m - mx * mx, a[5] / m - mx * my, a[6] / m - mx * mz, a[7] / m - my * my, a[8] / m - my * mz, a[9] / m - mz * mz]
      const scatter = Math.sqrt(Math.max(0, eigen3(cov).values[0]))
      const score = m / Math.max(scatter, 0.02 * spacing)
      if (score > bestScore) {
        bestScore = score
        best = k
      }
    }
    if (best < 0) continue
    for (let t = st; t < st + len; t++) {
      const i = big.order[t]
      better[i] = best
      overlapped++
    }
  }
  // A point of another scan goes where the better one has a point within two spacings of it: so nothing opens.
  const fine = new Grid(P, n, Math.max(2 * spacing, 1e-4))
  const reach = 2 * spacing
  for (let i = 0; i < n; i++) {
    const b = better[i]
    if (b === 255 || scan[i] === b) continue
    let covered = false
    fine.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, (j) => {
      if (scan[j] === b) {
        covered = true
        return false
      }
    })
    if (covered) mask[i] = 1
  }
  return { mask, overlapped, cells, spacing }
}
