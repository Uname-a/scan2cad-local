// SPDX-License-Identifier: AGPL-3.0-only
// The flat of a slice (CLEANUP.md K87): its axes, the mesh's line in it, and
// the point nearest a click. No page and no three.js, so the service lays the
// points out by the same axes and the tests read it.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a) || 1
  return a.map((x) => x / l)
}

/** The flat's axes for a plane that faces along normal: up is Z as near as it can be, Y for a level plane, and u to the right as seen from where the normal points. */
export function flatAxes(normal) {
  const n = unit(normal)
  const up = Math.abs(n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]
  const u = unit(cross(up, n))
  return { n, u, v: cross(n, u) }
}

/** Where a place of the flat is in the scan, and the other way round. */
export const fromFlat = ({ point, u, v }, [a, b]) => [0, 1, 2].map((i) => point[i] + a * u[i] + b * v[i])
export function toFlat({ point, u, v }, p) {
  const d = [0, 1, 2].map((i) => p[i] - point[i])
  return [dot(d, u), dot(d, v)]
}

/** The line in which the plane cuts a mesh of single triangles (nine numbers each): four numbers a piece, a b then a b. */
export function cutLine(corners, { point, normal, u, v }) {
  const n = unit(normal)
  const off = dot(n, point)
  const out = []
  const h = [0, 0, 0]
  for (let o = 0; o + 8 < corners.length; o += 9) {
    for (let k = 0; k < 3; k++) h[k] = corners[o + 3 * k] * n[0] + corners[o + 3 * k + 1] * n[1] + corners[o + 3 * k + 2] * n[2] - off
    // A corner on the plane counts as above it, so that an edge met there is met once.
    const above = (h[0] >= 0) + (h[1] >= 0) + (h[2] >= 0)
    if (above === 0 || above === 3) continue
    for (let k = 0; k < 3; k++) {
      const m = (k + 1) % 3
      if (h[k] >= 0 === h[m] >= 0) continue
      const f = h[k] / (h[k] - h[m])
      const p = [0, 1, 2].map((i) => corners[o + 3 * k + i] + f * (corners[o + 3 * m + i] - corners[o + 3 * k + i]))
      out.push(...toFlat({ point, u, v }, p))
    }
  }
  return Float32Array.from(out)
}

/** The number of the point of flat nearest [a, b] within reach and let through by ok, or -1. */
export function nearestFlat(flat, [a, b], reach, ok = () => true) {
  let best = -1
  let d2 = reach * reach
  for (let i = 0; 2 * i < flat.length; i++) {
    const x = flat[2 * i] - a
    const y = flat[2 * i + 1] - b
    const d = x * x + y * y
    if (d > d2 || !ok(i)) continue
    best = i
    d2 = d
  }
  return best
}
