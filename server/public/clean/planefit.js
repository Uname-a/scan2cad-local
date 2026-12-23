// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The cutting plane set by what is on the scan (STUDIO.md W9): fitted to the points selected, or through three clicked
// places. Plain arithmetic, so it can be checked without a browser. A plane through three markers is plane3.js: its
// markers are kept with the step, and held to a wider triangle.

const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]

/** The three directions of a symmetric 3 × 3 matrix and how much each holds, the least first (Jacobi's rotations). */
function directions(m) {
  const a = m.map((r) => [...r])
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 40; sweep++) {
    // The largest number off the diagonal, turned to nothing.
    const [p, q] = [[0, 1], [0, 2], [1, 2]].reduce((b, c) => (Math.abs(a[c[0]][c[1]]) > Math.abs(a[b[0]][b[1]]) ? c : b))
    if (Math.abs(a[p][q]) < 1e-14 * (Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]))) break
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q])
    const t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.hypot(th, 1))
    const c = 1 / Math.hypot(t, 1)
    const s = t * c
    for (let k = 0; k < 3; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]]
    for (let k = 0; k < 3; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]]
    for (let k = 0; k < 3; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]]
  }
  return [0, 1, 2].map((k) => ({ size: Math.max(0, a[k][k]), dir: [v[0][k], v[1][k], v[2][k]] })).sort((x, y) => x.size - y.size)
}

/**
 * The plane nearest a list of points (x y z x y z …): { point, normal (unit) }, or null where they set none (under ten,
 * or in a line). Fitted again without what lies far off it, so a few stray points in a selection do not tilt it.
 */
export function fitPlane(P) {
  const n = Math.floor(P.length / 3)
  if (n < 10) return null
  let plane = null
  // How far off the plane a point may lie to count in the next fit.
  let reach = Infinity
  for (let round = 0; round < 6; round++) {
    const c = [0, 0, 0]
    let k = 0
    const counts = (i) => !plane || Math.abs((P[3 * i] - plane.point[0]) * plane.normal[0] + (P[3 * i + 1] - plane.point[1]) * plane.normal[1] + (P[3 * i + 2] - plane.point[2]) * plane.normal[2]) <= reach
    const used = []
    for (let i = 0; i < n; i++) {
      if (!counts(i)) continue
      used.push(i)
      k++
      for (let a = 0; a < 3; a++) c[a] += P[3 * i + a]
    }
    if (k < 10) break
    for (let a = 0; a < 3; a++) c[a] /= k
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    for (const i of used) {
      const d = [P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]]
      for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) m[r][s] += d[r] * d[s]
    }
    const dirs = directions(m)
    // In a line, or all in one place: any plane through it would do as well.
    if (!(dirs[1].size > 1e-6 * dirs[2].size) || !(dirs[2].size > 0)) return null
    plane = { point: c, normal: dirs[0].dir }
    // Two and a half times the scatter off it, taken as the middle distance so the strays do not widen it themselves.
    const offs = used.map((i) => Math.abs((P[3 * i] - c[0]) * dirs[0].dir[0] + (P[3 * i + 1] - c[1]) * dirs[0].dir[1] + (P[3 * i + 2] - c[2]) * dirs[0].dir[2])).sort((x, y) => x - y)
    reach = Math.max(1e-6, 2.5 * 1.4826 * offs[Math.floor(offs.length / 2)])
  }
  return plane
}

/** The plane through three clicked places: { point (their middle), normal (unit) }, or null where they are nearly in a line. */
export function planeOfThree([a, b, c]) {
  const [u, v, w] = [[a, b], [a, c], [b, c]].map(([p, q]) => q.map((x, i) => x - p[i]))
  const n = cross(u, v)
  const twice = Math.hypot(...n)
  const longest = Math.max(...[u, v, w].map((s) => Math.sqrt(dot(s, s))))
  // The triangle's least height: under a fiftieth of its longest side, a click a little off would swing the plane.
  if (!(longest > 0) || twice / longest < 0.02 * longest) return null
  return { point: a.map((x, i) => (x + b[i] + c[i]) / 3), normal: n.map((x) => x / twice) }
}
