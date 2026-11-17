// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's two readings of the scan (pipeline.js profileRoute):
// which of a section's closed regions are the part — the outlines, not the
// holes inside them — and how far the part runs along an axis, from the end
// faces the scanner saw rather than the extremes of its noise.

/**
 * The regions of a sketch fitted to every chain of a section (the engine's
 * reverse.feature.list: { key, area, inside, holes, min, max }) that are
 * solid: a region inside another's hole is a hole, one inside that a boss
 * in the hole again, and so on — told by nesting, an even depth solid.
 * Specks under minShare of the largest region are left out. Returns keys.
 */
export function solidRegions(regions, { minShare = 0.01 } = {}) {
  const rs = (regions ?? []).filter((r) => r && r.key != null && Array.isArray(r.min) && Array.isArray(r.max))
  if (!rs.length) return []
  const largest = Math.max(...rs.map((r) => Number(r.area) || 0))
  const within = (b, a) => b !== a && a.holes > 0 && a.min[0] <= b.min[0] + 1e-6 && a.min[1] <= b.min[1] + 1e-6 && a.max[0] >= b.max[0] - 1e-6 && a.max[1] >= b.max[1] - 1e-6 && (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]) > (b.max[0] - b.min[0]) * (b.max[1] - b.min[1])
  return rs
    .filter((r) => rs.filter((a) => within(r, a)).length % 2 === 0)
    .filter((r) => (Number(r.area) || 0) >= minShare * largest)
    .map((r) => r.key)
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}

/**
 * Along each axis, where the part ends: the middle level of the points on a
 * flat face facing out at each end (within band mm of the scan's extreme),
 * else the scan's bounds there. cloud: { positions, normals, count } in the
 * run's axes. Returns [{ lo, hi, from: [lo, hi] }] for x, y, z.
 */
export function faceExtents(cloud, bounds, { band = 1, facing = 0.95, minPoints = 30 } = {}) {
  return [0, 1, 2].map((a) => {
    const lo = []
    const hi = []
    if (cloud?.count) {
      const P = cloud.positions
      const N = cloud.normals
      for (let i = 0; i < cloud.count; i++) {
        const c = P[3 * i + a]
        const n = N[3 * i + a]
        if (n > facing && c > bounds.max[a] - band) hi.push(c)
        else if (n < -facing && c < bounds.min[a] + band) lo.push(c)
      }
    }
    const l = lo.length >= minPoints ? median(lo) : null
    const h = hi.length >= minPoints ? median(hi) : null
    return { lo: l ?? bounds.min[a], hi: h ?? bounds.max[a], from: [l === null ? 'bounds' : 'face', h === null ? 'bounds' : 'face'] }
  })
}
