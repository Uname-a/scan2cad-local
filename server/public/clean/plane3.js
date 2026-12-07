// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The cutting plane through three markers (CLEANUP.md K66), shared by the page and the service: the page shows it as
// the markers are picked, the service cuts by it (select.js, a plane selection with `through`).
//
// The plane's normal is (b − a) × (c − a), turned round with flip; its point the three markers' middle. Three
// markers too close or nearly in a line set a plane badly: a marker found 0.05 mm off tilts a plane 5 mm across by
// 0.6°, past the ±0.5° the parts are made to. So two markers at least MIN_APART apart, and the third at least
// MIN_OFF off the line through the other two and at least OFF_SHARE of the longest side.

/** Two markers closer than this (mm) are the same marker, or too near to set a plane by. */
export const MIN_APART = 2
/** The third marker off the line through the other two by at least this (mm)… */
export const MIN_OFF = 5
/** …and by at least this share of the longest side (about 3° at the triangle's narrowest). */
export const OFF_SHARE = 0.05

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]]
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
const len = (v) => Math.hypot(v[0], v[1], v[2])

/**
 * The plane through three points: { point, normal (unit), through, flip } or { error, … } where it cannot be set:
 * 'count' (not three points of x, y, z), 'close' (two of them apart by `apart` mm, the pair `pair`), 'line' (the
 * third `off` mm off the line through the other two, `need` mm wanted).
 */
export function planeThrough(points, flip = false) {
  if (!Array.isArray(points) || points.length !== 3 || !points.every((p) => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(Number(v))))) return { error: 'count' }
  const [a, b, c] = points.map((p) => p.map(Number))
  const sides = [
    [0, 1, len(sub(b, a))],
    [1, 2, len(sub(c, b))],
    [0, 2, len(sub(c, a))],
  ]
  const shortest = sides.reduce((m, s) => (s[2] < m[2] ? s : m))
  if (shortest[2] < MIN_APART) return { error: 'close', apart: shortest[2], pair: [shortest[0], shortest[1]] }
  const n = cross(sub(b, a), sub(c, a))
  const twice = len(n)
  const longest = Math.max(...sides.map((s) => s[2]))
  // The triangle's least height: twice its area over its longest side.
  const off = twice / longest
  const need = Math.max(MIN_OFF, OFF_SHARE * longest)
  if (off < need) return { error: 'line', off, need }
  const s = flip ? -1 : 1
  return { point: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], normal: n.map((v) => (s * v) / twice), through: [a, b, c], flip: Boolean(flip) }
}

/** The service's words for a plane refused (the page says the same in its own language). */
export function planeWhy(r) {
  if (r.error === 'count') return 'A plane through markers needs three of them, x y z each.'
  if (r.error === 'close') return `Two of the three markers are ${r.apart.toFixed(1)} mm apart: pick three different markers, at least ${MIN_APART} mm apart.`
  if (r.error === 'line') return `The three markers lie nearly in a line (the third ${r.off.toFixed(1)} mm off it, ${r.need.toFixed(1)} mm needed): pick markers spread as a triangle.`
  return ''
}
