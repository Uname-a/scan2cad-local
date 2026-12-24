// SPDX-License-Identifier: AGPL-3.0-only
// Where a thing on the scan is looked at from (CLEANUP.md K81), as places.js
// has it for a part's places: from the way most of it is seen, a little to the
// right and above where nothing says otherwise. The part's surface is not there
// to ask, only points, so what stands in front is told by their depth, cell by
// cell. No page is needed here, so the tests read it as it is.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => {
  const l = Math.hypot(...a)
  return a.map((v) => v / l)
}
/** The view's usual way of looking: from the front, the right and above. */
const ISO = unit([0.6, -1, 0.7])
/** The ways tried: it, and 26 round the thing. */
const WAYS = [ISO, ...[-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z]))).filter((d) => d.some(Boolean)).map(unit)]
/** How much of the thing more must be seen for the opposite of the usual way to be the better one. */
const USUAL = 0.2
/** Points judged at most: of the thing, and of the rest. */
const OF_IT = 400
const OF_REST = 30000
/** A cell of the depth: this share of the scan's size. */
const CELL = 0.01

/** The box of points [x y z …]: { centre, radius (half its diagonal) }. */
export function middleOf(P) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) {
    const a = i % 3
    if (P[i] < min[a]) min[a] = P[i]
    if (P[i] > max[a]) max[a] = P[i]
  }
  return { centre: min.map((v, a) => (v + max[a]) / 2), radius: Math.hypot(...max.map((v, a) => v - min[a])) / 2 }
}

/** An even pick of at most so many points of a list, [[x, y, z] …]. */
function some(P, most) {
  const n = P.length / 3
  const m = Math.min(n, most)
  return Array.from({ length: m }, (_, k) => {
    const i = 3 * Math.floor((k * n) / m)
    return [P[i], P[i + 1], P[i + 2]]
  })
}

/**
 * How to look at a thing on a scan: { at (its middle), dir (from there to the eye), reach (mm round it to have in view) }.
 * lit: its points, [x y z …]; cloud: the scan's as the view has them (its own among them or not); size: the scan's,
 * corner to corner.
 */
export function wayTo(lit, cloud, size) {
  const { centre, radius } = middleOf(lit)
  const cell = Math.max(CELL * size, 1e-6)
  // A cell's number, counted from the thing's middle: a scan is some 100 cells across.
  const step = (v) => Math.floor(v / cell) + 2048
  const keyAt = (p, x = 0, y = 0, z = 0) => ((step(p[0] - centre[0]) + x) * 4096 + step(p[1] - centre[1]) + y) * 4096 + step(p[2] - centre[2]) + z
  // Its own points in the cloud hide nothing of it: those in its cells, or the next.
  const own = new Set()
  for (const p of some(lit, Infinity)) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) own.add(keyAt(p, x, y, z))
  const rest = some(cloud, OF_REST).filter((p) => !own.has(keyAt(p)))
  const its = some(lit, OF_IT)
  let best = null
  for (const dir of WAYS) {
    const u = unit(Math.abs(dir[2]) > 0.9 ? [1, 0, 0].map((v, a) => v - dir[0] * dir[a]) : [-dir[1], dir[0], 0])
    const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]]
    const [cu, cv] = [dot(centre, u), dot(centre, v)]
    const cellOf = (p) => step(dot(p, u) - cu) * 4096 + step(dot(p, v) - cv)
    // The nearest to the eye of the rest, in the cells the thing is in.
    const front = new Map(its.map((p) => [cellOf(p), -Infinity]))
    for (const p of rest) {
      const c = cellOf(p)
      const d = front.get(c)
      if (d !== undefined && dot(p, dir) > d) front.set(c, dot(p, dir))
    }
    const seen = its.filter((p) => front.get(cellOf(p)) <= dot(p, dir) + cell).length / its.length
    const score = seen + (USUAL / 2) * dot(dir, ISO)
    if (!best || score > best.score + 1e-9) best = { dir, score }
  }
  return { at: centre, dir: best.dir, reach: Math.max(1.4 * radius, 0.16 * size) }
}
