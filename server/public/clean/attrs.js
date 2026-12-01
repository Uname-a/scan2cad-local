// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What the cleanup's view colours a cloud by, besides its own colour (CLEANUP.md
// K4): for each point of the sample shown, how far apart its neighbours lie
// (thin or doubled places stand out) and how rough the surface is round it
// (the scatter off a plane fitted to its neighbours: noise and specks stand
// out). Worked out here, on the points the view holds, in a worker
// (attrs.worker.js) so the page keeps turning.

/** The k nearest neighbours of each point through a uniform grid: Int32Array(n × k), −1 where fewer. */
export function neighbours(P, n, k) {
  let lo = [Infinity, Infinity, Infinity]
  let hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = P[3 * i + a]
    if (v < lo[a]) lo[a] = v
    if (v > hi[a]) hi[a] = v
  }
  const size = hi.map((v, a) => Math.max(v - lo[a], 1e-6))
  // Cells about as wide as the spacing a surface of the box's skin would have, twice over.
  const area = 2 * (size[0] * size[1] + size[1] * size[2] + size[2] * size[0])
  const cell = Math.max(1e-6, 2 * Math.sqrt(area / Math.max(n, 1)))
  const dims = size.map((s) => Math.min(1024, Math.max(1, Math.floor(s / cell) + 1)))
  const c = size.map((s, a) => s / dims[a] + 1e-9)
  const cellOf = (i, a) => Math.min(dims[a] - 1, Math.floor((P[3 * i + a] - lo[a]) / c[a]))
  const key = new Int32Array(n)
  const counts = new Map()
  for (let i = 0; i < n; i++) {
    const kk = cellOf(i, 0) + dims[0] * (cellOf(i, 1) + dims[1] * cellOf(i, 2))
    key[i] = kk
    counts.set(kk, (counts.get(kk) ?? 0) + 1)
  }
  const start = new Map()
  let s = 0
  for (const [kk, m] of counts) {
    start.set(kk, s)
    s += m
  }
  const fill = new Map(start)
  const order = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const at = fill.get(key[i])
    order[at] = i
    fill.set(key[i], at + 1)
  }
  const out = new Int32Array(n * k).fill(-1)
  const bd = new Float64Array(k)
  const bi = new Int32Array(k)
  for (let i = 0; i < n; i++) {
    const cx = cellOf(i, 0)
    const cy = cellOf(i, 1)
    const cz = cellOf(i, 2)
    let found = 0
    for (let r = 1; r <= 3 && found < k; r++) {
      found = 0
      bd.fill(Infinity)
      for (let z = Math.max(0, cz - r); z <= Math.min(dims[2] - 1, cz + r); z++) {
        for (let y = Math.max(0, cy - r); y <= Math.min(dims[1] - 1, cy + r); y++) {
          for (let x = Math.max(0, cx - r); x <= Math.min(dims[0] - 1, cx + r); x++) {
            const kk = x + dims[0] * (y + dims[1] * z)
            const st = start.get(kk)
            if (st === undefined) continue
            const en = st + counts.get(kk)
            for (let t = st; t < en; t++) {
              const j = order[t]
              if (j === i) continue
              const d = (P[3 * j] - P[3 * i]) ** 2 + (P[3 * j + 1] - P[3 * i + 1]) ** 2 + (P[3 * j + 2] - P[3 * i + 2]) ** 2
              if (d >= bd[k - 1]) continue
              let p = k - 1
              while (p > 0 && bd[p - 1] > d) {
                bd[p] = bd[p - 1]
                bi[p] = bi[p - 1]
                p--
              }
              bd[p] = d
              bi[p] = j
              if (found < k) found++
            }
          }
        }
      }
    }
    for (let a = 0; a < found; a++) out[i * k + a] = bi[a]
  }
  return out
}

/** The smallest eigenvalue of a symmetric 3 × 3 [xx, xy, xz, yy, yz, zz] (closed form). */
function smallestEigenvalue([a, b, c, d, e, f]) {
  const p1 = b * b + c * c + e * e
  const q = (a + d + f) / 3
  if (p1 < 1e-30) return Math.min(a, d, f)
  const p2 = (a - q) ** 2 + (d - q) ** 2 + (f - q) ** 2 + 2 * p1
  const p = Math.sqrt(p2 / 6)
  const B = [(a - q) / p, b / p, c / p, (d - q) / p, e / p, (f - q) / p]
  const det = B[0] * (B[3] * B[5] - B[4] * B[4]) - B[1] * (B[1] * B[5] - B[4] * B[2]) + B[2] * (B[1] * B[4] - B[3] * B[2])
  const r = Math.max(-1, Math.min(1, det / 2))
  const phi = Math.acos(r) / 3
  return q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3)
}

/**
 * For each point: spacing (mm, the mean distance to its k nearest) and roughness (mm, the RMS distance of it and its
 * neighbours from the plane fitted through them). { spacing: Float32Array(n), roughness: Float32Array(n) }.
 */
export function pointAttrs(P, n, k = 10) {
  const nb = neighbours(P, n, k)
  const spacing = new Float32Array(n)
  const roughness = new Float32Array(n)
  const cov = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    let m = 1
    let sx = P[3 * i]
    let sy = P[3 * i + 1]
    let sz = P[3 * i + 2]
    let dist = 0
    for (let a = 0; a < k; a++) {
      const j = nb[i * k + a]
      if (j < 0) break
      sx += P[3 * j]
      sy += P[3 * j + 1]
      sz += P[3 * j + 2]
      dist += Math.hypot(P[3 * j] - P[3 * i], P[3 * j + 1] - P[3 * i + 1], P[3 * j + 2] - P[3 * i + 2])
      m++
    }
    spacing[i] = m > 1 ? dist / (m - 1) : NaN
    if (m < 4) {
      roughness[i] = NaN
      continue
    }
    const mx = sx / m
    const my = sy / m
    const mz = sz / m
    cov.fill(0)
    for (let a = -1; a < k; a++) {
      const j = a < 0 ? i : nb[i * k + a]
      if (j < 0) break
      const dx = P[3 * j] - mx
      const dy = P[3 * j + 1] - my
      const dz = P[3 * j + 2] - mz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    roughness[i] = Math.sqrt(Math.max(0, smallestEigenvalue(cov.map((v) => v / m))))
  }
  return { spacing, roughness }
}

/** The values' 5th and 95th percentiles (a sample of them), the range a colour scale spans. */
export function spanOf(values) {
  const v = []
  const step = Math.max(1, Math.floor(values.length / 20000))
  for (let i = 0; i < values.length; i += step) if (Number.isFinite(values[i])) v.push(values[i])
  if (!v.length) return [0, 1]
  v.sort((a, b) => a - b)
  const lo = v[Math.floor(v.length * 0.05)]
  const hi = v[Math.min(v.length - 1, Math.floor(v.length * 0.95))]
  return [lo, hi > lo ? hi : lo + 1e-6]
}
