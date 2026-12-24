// SPDX-License-Identifier: AGPL-3.0-only
// Where a stroke of the Smooth brush lies on the mesh (CLEANUP.md K18): the vertices within any of its places, by
// their numbers in the engine's own export of the scan it has open. Smoothed as one region, a stroke is one pass over
// the mesh however long it is, no point moves further than the limit, and it fades out only at the stroke's own edge;
// a place at a time each was a pass of its own, and a point under several was moved by each of them.

import { readPointCloud } from '../pointcloud.js'

/** hit(v) for each point (x y z in a row) within any of the spheres, [{ centre, radius }], in order: one pass however many there are. */
export function eachWithin(positions, count, spheres, hit) {
  const cell = Math.max(...spheres.map((s) => s.radius))
  const lo = [0, 1, 2].map((a) => Math.min(...spheres.map((s) => s.centre[a])) - cell)
  const n = [0, 1, 2].map((a) => Math.floor((Math.max(...spheres.map((s) => s.centre[a])) + cell - lo[a]) / cell) + 1)
  // Each sphere in every cell it can reach: a point asks only its own.
  const cells = new Map()
  for (const s of spheres) {
    const at = s.centre.map((v, a) => Math.floor((v - lo[a]) / cell))
    for (let i = at[0] - 1; i <= at[0] + 1; i++)
      for (let j = at[1] - 1; j <= at[1] + 1; j++)
        for (let k = at[2] - 1; k <= at[2] + 1; k++) {
          const key = (i * n[1] + j) * n[2] + k
          const had = cells.get(key)
          if (had) had.push(s)
          else cells.set(key, [s])
        }
  }
  for (let v = 0; v < count; v++) {
    const [x, y, z] = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]]
    const i = Math.floor((x - lo[0]) / cell)
    const j = Math.floor((y - lo[1]) / cell)
    const k = Math.floor((z - lo[2]) / cell)
    if (!(i >= 0 && j >= 0 && k >= 0 && i < n[0] && j < n[1] && k < n[2])) continue
    for (const { centre: c, radius: r } of cells.get((i * n[1] + j) * n[2] + k) ?? [])
      if ((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2 <= r * r) {
        hit(v)
        break
      }
  }
}

/** Their numbers. */
export function withinSpheres(positions, count, spheres) {
  const out = []
  eachWithin(positions, count, spheres, (v) => out.push(v))
  return Uint32Array.from(out)
}

/** The same of a point cloud's file, as the engine wrote it. */
export function verticesWithin(file, spheres) {
  const cloud = readPointCloud(file)
  return withinSpheres(cloud.positions, cloud.count, spheres)
}
