// SPDX-License-Identifier: AGPL-3.0-only
// What of a cleanup's mesh is made up rather than scanned (CLEANUP.md K48): a
// triangle whose middle lies further than a reach from every point of the
// cleaned cloud. Sides drawn across what was not scanned, holes filled and
// bridges are; what lies on the points is not. The reach is the closure's own
// (closecloud.js scannedOf): twice the points' spacing, or a little over a
// triangle's size where the mesh is the coarser.

import fs from 'node:fs'
import path from 'node:path'
import { stlCorners } from '../verify.js'
import { Grid } from './grid.js'

/** Each triangle of a cleanup's mesh as written, 1 where made up rather than scanned: a byte each, in the job's clean folder. */
export const madeUpFile = (dir) => path.join(dir, 'clean', 'mesh-madeup.bin')

/** The colours the mesh's files give it: grey where scanned, amber where made up (the app's colour for inferred). */
export const SCANNED_RGB = [191, 196, 204]
export const MADE_UP_RGB = [242, 158, 33]

/**
 * The STL's triangles, each marked: { flags (Uint8Array, 1 where made up, in the STL's order), area (mm² made up),
 * share (of the mesh's area), reach (mm) }. cloud: { positions, count }, the cleaned points; spacing: theirs.
 */
export function madeUpOf(stlFile, cloud, { spacing }) {
  const c = stlCorners(fs.readFileSync(stlFile))
  const nT = Math.floor(c.length / 9)
  const area = new Float64Array(nT)
  let total = 0
  for (let t = 0; t < nT; t++) {
    const o = 9 * t
    const u = [c[o + 3] - c[o], c[o + 4] - c[o + 1], c[o + 5] - c[o + 2]]
    const v = [c[o + 6] - c[o], c[o + 7] - c[o + 1], c[o + 8] - c[o + 2]]
    area[t] = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    total += area[t]
  }
  // A triangle's size from the mean area, as if each were equilateral.
  const edge = nT ? Math.sqrt((4 * (total / nT)) / Math.sqrt(3)) : 0
  const reach = Math.max(2 * (Number(spacing) || 0.3), 1.2 * edge)
  const flags = new Uint8Array(nT)
  let made = 0
  if (!cloud?.count) {
    flags.fill(1)
    return { flags, area: total, share: nT ? 1 : 0, reach }
  }
  const grid = new Grid(cloud.positions, cloud.count, reach)
  for (let t = 0; t < nT; t++) {
    const o = 9 * t
    const x = (c[o] + c[o + 3] + c[o + 6]) / 3
    const y = (c[o + 1] + c[o + 4] + c[o + 7]) / 3
    const z = (c[o + 2] + c[o + 5] + c[o + 8]) / 3
    let near = false
    grid.near(x, y, z, reach, () => {
      near = true
      return false
    })
    if (!near) {
      flags[t] = 1
      made += area[t]
    }
  }
  return { flags, area: made, share: total > 0 ? made / total : 0, reach }
}

/**
 * Each vertex's colour from the nearest of the cleaned points within reach (CLEANUP.md K53): 3 bytes a vertex, the
 * scanned grey where none is near. cloud: { positions, colors, count }; null where it has no colours.
 */
export function nearestColours(positions, count, cloud, reach) {
  if (!cloud?.colors || !cloud.count) return null
  const grid = new Grid(cloud.positions, cloud.count, reach)
  const out = new Uint8Array(3 * count)
  for (let i = 0; i < count; i++) {
    let best = -1
    let bd = Infinity
    grid.near(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], reach, (j, d2) => {
      if (d2 < bd) {
        bd = d2
        best = j
      }
    })
    for (let a = 0; a < 3; a++) out[3 * i + a] = best < 0 ? SCANNED_RGB[a] : cloud.colors[3 * best + a]
  }
  return out
}

/** A vertex made up where any triangle it is a corner of is: per vertex of an indexed mesh, from per-triangle flags. */
export function madeUpVertices(triangles, count, flags) {
  const out = new Uint8Array(count)
  for (let t = 0; t < triangles.length / 3; t++) if (flags[t]) for (let k = 0; k < 3; k++) out[triangles[3 * t + k]] = 1
  return out
}
