// SPDX-License-Identifier: AGPL-3.0-only
// Which face of the part each of its readings lies on, read off the part's own
// STEP (stepfaces.js) in place of asking the engine for it point by point
// (reverse.body.probe): exact, that took 0.15 s a point on a threaded body, two
// thirds of the bench bolt's whole run (GPU.md GP19).
//
// The readings lie on the engine's own triangles of the part, a few hundredths
// of a millimetre off its surface, and so do the STEP's: right at an edge the
// nearer face may be the other one of the two, by either way of asking.

import fs from 'node:fs'
import { parseFaces } from '../public/facemesh.js'
import { nearestOn, triangleTree } from '../public/mesh/signed.js'

/** A point further than this from every face lies on none, mm. */
const REACH = 0.5

/**
 * Each point's face: { list: the faces ({ kind, by: the feature that made it, where known }), face: its number for each
 * point (−1: on none), off: how far from it, mm (NaN) }. points: x, y, z each; file: the part's faces.bin.
 */
export function facesUnder(points, file) {
  const b = fs.readFileSync(file)
  const part = parseFaces(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const soup = new Float32Array(3 * part.indices.length)
  part.indices.forEach((c, i) => soup.set(part.positions.subarray(3 * c, 3 * c + 3), 3 * i))
  const tree = triangleTree(soup)
  const n = points.length / 3
  const face = new Int32Array(n).fill(-1)
  const off = new Float32Array(n).fill(NaN)
  for (let i = 0; i < n; i++) {
    const at = nearestOn(tree, [points[3 * i], points[3 * i + 1], points[3 * i + 2]], null, REACH)
    if (!at) continue
    face[i] = part.faceOf[at.triangle]
    off[i] = Math.abs(at.d)
  }
  return { list: part.faces.map(({ kind, by }) => ({ kind, ...(by === undefined ? {} : { by }) })), face, off }
}
