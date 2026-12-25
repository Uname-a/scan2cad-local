// SPDX-License-Identifier: AGPL-3.0-only
// An open surface's triangles made ready to draw (PARITY.md X24): shaded as
// the one smooth sheet it is, and coloured by how far the scan lies off it, as
// the part's faces are. For the worker (sheet.worker.js) and the tests.

import { readingGrid, refine, surfaceArea } from '../deviation.js'
import { nearestOn, triangleTree } from '../mesh/signed.js'

/** Past this there is no reading, as with the part's own, mm. */
const REACH = 2
/** Triangles that turn less than this into each other are of one smooth face. */
const SMOOTH = Math.cos((35 * Math.PI) / 180)
/** A point this near the sheet is on it whichever way it lies; one further off is read where it stands out of the sheet, not beside its rim. */
const ON = 0.02
const OUT = Math.cos((30 * Math.PI) / 180)
/** The most triangles it is drawn with. */
const MOST = 120_000

/** Each triangle's normal, not made unit: as long as twice its area. */
function normalsOf(P) {
  const N = new Float32Array(P.length / 3)
  for (let o = 0; o < P.length; o += 9) {
    const [ax, ay, az] = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]]
    const [bx, by, bz] = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]
    N.set([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx], o / 3)
  }
  return N
}

/** A normal for every corner, its neighbours' round the same place taken with it where they turn no more than an edge would. */
export function smoothNormals(P) {
  const N = normalsOf(P)
  const at = new Map()
  for (let c = 0; c < P.length; c += 3) {
    const key = `${P[c]} ${P[c + 1]} ${P[c + 2]}`
    const list = at.get(key)
    if (list) list.push((c / 9) | 0)
    else at.set(key, [(c / 9) | 0])
  }
  const out = new Float32Array(P.length)
  for (let c = 0; c < P.length; c += 3) {
    const own = 3 * ((c / 9) | 0)
    const long = Math.hypot(N[own], N[own + 1], N[own + 2]) || 1
    let [x, y, z] = [0, 0, 0]
    for (const i of at.get(`${P[c]} ${P[c + 1]} ${P[c + 2]}`)) {
      const o = 3 * i
      const l = Math.hypot(N[o], N[o + 1], N[o + 2])
      if (!l || (N[o] * N[own] + N[o + 1] * N[own + 1] + N[o + 2] * N[own + 2]) / (l * long) < SMOOTH) continue
      x += N[o]
      y += N[o + 1]
      z += N[o + 2]
    }
    const l = Math.hypot(x, y, z)
    out.set(l ? [x / l, y / l, z / l] : [N[own] / long, N[own + 1] / long, N[own + 2] / long], c)
  }
  return out
}

/** The scan's points P that lie over the sheet, each at its foot there with how far off it stands: x, y, z, d. Positive on the side the sheet faces. */
export function readSheet(soup, P) {
  const tree = triangleTree(soup)
  const N = normalsOf(soup)
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (let i = 0; i < soup.length; i++) {
    low[i % 3] = Math.min(low[i % 3], soup[i])
    high[i % 3] = Math.max(high[i % 3], soup[i])
  }
  const out = []
  for (let i = 0; i < P.length; i += 3) {
    const p = [P[i], P[i + 1], P[i + 2]]
    if (p.some((v, k) => !(v > low[k] - REACH && v < high[k] + REACH))) continue
    const hit = nearestOn(tree, p, null, REACH)
    if (!hit) continue
    const off = p.map((v, k) => v - hit.foot[k])
    const n = N.subarray(3 * hit.triangle, 3 * hit.triangle + 3)
    const by = Math.hypot(...off)
    const along = off[0] * n[0] + off[1] * n[1] + off[2] * n[2]
    if (by > ON && Math.abs(along) < OUT * by * Math.hypot(...n)) continue
    out.push(...hit.foot, along < 0 ? -by : by)
  }
  return Float32Array.from(out)
}

/** The sheet as its colours need it: { positions, normals, d: one a corner, NaN where the scan has nothing }. */
export function colouredSheet(soup, P) {
  const readings = readSheet(soup, P)
  const area = surfaceArea(soup)
  const spacing = readings.length ? Math.sqrt(area / (readings.length / 4)) : 0
  const { positions } = refine(soup, soup, Math.max(2 * spacing, Math.sqrt((2.5 * area) / MOST)), MOST)
  const d = new Float32Array(positions.length / 3).fill(NaN)
  if (readings.length) {
    const reach = 1.6 * spacing
    const grid = readingGrid(readings, reach)
    for (let i = 0; i < d.length; i++) d[i] = grid.at(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], reach)
  }
  return { positions, normals: smoothNormals(positions), d }
}
