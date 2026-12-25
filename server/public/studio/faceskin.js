// SPDX-License-Identifier: AGPL-3.0-only
// The part's faces as a form's picks need them after the pick (PARITY.md X22,
// X18): a face's outline and places spread over it with the way it looks there,
// taken as it is picked, for the part may be another by the time it is asked;
// and the face a feature names by what it is like, found among those in the
// view. Plain functions of the triangles shell-stage.js has (facemesh.js).

import { outline } from '../facemesh.js'

const sub = (a, b) => a.map((x, k) => x - b[k])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** About so many places over a face, and no nearer to each other than this, mm. */
const PLACES = 400
const LEAST = 1

/** Places over a face about evenly: { P, N (flat, three numbers each), within: as far as any place of the face lies from one of them }. */
export function placesOver({ faces, positions, normals, indices }, i) {
  const { tris: [from, n], area } = faces[i]
  const step = Math.max(LEAST, Math.sqrt(area / PLACES))
  const [P, N] = [[], []]
  const at = (list, k) => [list[3 * k], list[3 * k + 1], list[3 * k + 2]]
  let owed = 0
  for (let t = from; t < from + n; t++) {
    const three = [0, 1, 2].map((k) => indices[3 * t + k])
    const [a, b, c] = three.map((k) => at(positions, k))
    const [na, nb, nc] = three.map((k) => at(normals, k))
    const big = Math.hypot(...cross(sub(b, a), sub(c, a))) / 2
    // So many cells a side that each is no longer than a step; of small triangles only some, by their share of the area.
    const long = Math.max(...[sub(b, a), sub(c, b), sub(a, c)].map((d) => Math.hypot(...d)))
    const cells = Math.max(1, Math.ceil(long / step))
    owed += big / (step * step)
    if (cells === 1 && owed < 1 && P.length) continue
    owed = 0
    for (let u = 0; u < cells; u++)
      for (let v = 0; v < cells - u; v++) {
        const [p, q] = [(u + 1 / 3) / cells, (v + 1 / 3) / cells]
        const mix = (x, y, z) => x.map((w, k) => w * (1 - p - q) + y[k] * p + z[k] * q)
        P.push(...mix(a, b, c))
        N.push(...mix(na, nb, nc))
      }
  }
  return { P, N, within: Math.max(1.5, 1.5 * step) }
}

/** A face as a pick keeps it: { at, way, ends (its outline, six numbers a piece), over: placesOver }. */
export const skinOf = (read, i) => (read?.faces[i] ? { at: read.faces[i].at, way: read.faces[i].way, ends: outline(read, [i]), over: placesOver(read, i) } : null)

/** The number in the view of a face the engine tells by what it is like ({ centroid, dir, kind }), or null: of one kind, looking the same way, the nearest within reach. */
export function likeFace(read, like, reach = 1) {
  if (!read || !Array.isArray(like?.centroid)) return null
  let best = null
  read.faces.forEach((f, i) => {
    if (like.kind && f.kind && like.kind !== f.kind) return
    if (f.kind === 'plane' && Array.isArray(like.dir) && dot(like.dir, f.way) < 0.999) return
    const off = Math.hypot(...sub(f.at, like.centroid))
    if (off <= reach && (!best || off < best.off)) best = { i, off }
  })
  return best?.i ?? null
}
