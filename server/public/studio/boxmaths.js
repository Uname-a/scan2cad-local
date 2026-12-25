// SPDX-License-Identifier: AGPL-3.0-only
// A box from one flat face of the scan (PARITY.md X16): the walls beside the
// face say its ways and sizes, their far ends or the face that ends them how
// deep it goes. Walls that go down from the face and look away from its middle
// are a block's, walls that rise from it and look in are a pocket's, whose
// floor was picked. A side no wall was scanned on ends where the face does,
// which is said.

import { cross, dot, unit } from './surfit.js'
import { endsOf, opensAt, squared, wallsBeside } from './wizardmaths.js'

const DEG = Math.PI / 180
/** A wall looks along a side of the box within this, degrees: more is a corner's or another shape's. */
const SIDE_DEG = 10
/** A wall leaning more than this is worth a word, degrees. */
const LEANS_DEG = 0.5
/** The face fills less than this of the box: its outline is another. */
const FILLS = 0.6

/** The heights of places along a way, the outermost few left out as noise. */
function reachOf(P, d) {
  const h = Array.from({ length: P.length / 3 }, (_, i) => dot([P[3 * i], P[3 * i + 1], P[3 * i + 2]], d)).sort((a, b) => a - b)
  const at = (q) => h[Math.round(q * (h.length - 1))]
  return [at(0.003), at(0.997)]
}

/**
 * The box a flat face belongs to: { dir (out of the face), u, v, axis (dir's coordinate axis or null), min, max (each
 * [along u, along v, along dir]), cut, unseen (sides no wall was scanned on), leans (degrees), fills, through (a pocket
 * opened past its rim), endOn (whether a face was scanned at its far end) } or { why: 'walls' }.
 * top: the face as it lies; regionOf(id): a region as it lies; placesOf(ids): { P } places over regions; caps: the flat
 * regions; bounds: the scan's; reach: how far off the walls' end the face that ends them may lie.
 */
export async function boxOf(top, { regionOf, placesOf, caps, bounds, reach }) {
  const { dir, axis } = squared(top.normal, true)
  const middle = (r) => r.at.map((x, i) => x - top.at[i])
  const walls = wallsBeside(top, dir, regionOf)
    .filter((r) => r.kind === 'flat')
    .map((r) => ({ r, looks: Math.sign(dot(r.normal, middle(r))), rises: dot(middle(r), dir) > 0 }))
  const block = walls.filter((w) => w.looks > 0 && !w.rises)
  const pocket = walls.filter((w) => w.looks < 0 && w.rises)
  const area = (list) => list.reduce((s, w) => s + w.r.area, 0)
  const cut = area(pocket) > area(block)
  const own = (cut ? pocket : block).map((w) => w.r)
  if (!own.length) return { why: 'walls' }
  const biggest = own.reduce((a, b) => (b.area > a.area ? b : a))
  const lean = dot(biggest.normal, dir)
  const across = squared(unit(biggest.normal.map((x, i) => x - lean * dir[i])))
  // On a coordinate axis only beside a way that is on one too.
  const u = axis === null && across.axis !== null ? unit(biggest.normal.map((x, i) => x - lean * dir[i])) : across.dir
  const v = cross(dir, u)
  const { P } = await placesOf([top.id])
  const [min, max] = [[], []]
  const taken = []
  let unseen = 0
  for (const [k, way] of [u, v].entries()) {
    const far = reachOf(P, way)
    for (const s of [-1, 1]) {
      const wall = own.filter((r) => dot(r.normal, way) * s * (cut ? -1 : 1) > Math.cos(SIDE_DEG * DEG)).sort((a, b) => b.area - a.area)[0]
      if (wall) taken.push(wall)
      else unseen++
      ;(s < 0 ? min : max)[k] = wall ? dot(wall.at, way) : far[s < 0 ? 0 : 1]
    }
  }
  if (!taken.length) return { why: 'walls' }
  const at = dot(top.at, dir)
  const heights = (await placesOf(taken.map((r) => r.id))).P
  const ends = cut ? endsOf(heights, dir, caps, { floor: at, reach }) : endsOf(heights, dir, caps, { top, reach })
  const through = cut && opensAt(ends, dir, bounds)[1] > 0
  min[2] = cut ? at : ends.lo
  max[2] = cut ? ends.hi : at
  const leans = Math.max(...taken.map((r) => Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(r.normal, dir)))) / DEG)))
  return { dir, u, v, axis, min, max, cut, unseen, leans: leans > LEANS_DEG ? leans : 0, fills: top.area / ((max[0] - min[0]) * (max[1] - min[1])), through, endOn: Boolean(cut ? ends.hiOn : ends.loOn) }
}
/** Whether the face is so much less than the box's side that a box is likely not what it is. */
export const oddBox = (b) => b.fills < FILLS

/** The four corners of the box at a height along dir, in the part's axes, going round. */
export const cornersAt = ({ u, v, dir, min, max }, h) =>
  [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]].map(([a, b]) => [0, 1, 2].map((i) => a * u[i] + b * v[i] + h * dir[i]))
