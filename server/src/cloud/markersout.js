// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleaned scan's markers, to write as Shining's P3 or Revo Scan's .mkf
// beside it (CLEANUP.md K62), so the scan goes back into the maker's program
// with its markers. In the cleaned scan's frame (its scans as placed): those
// a markers step took off the points, else those found on them now and those
// the scans' own marker files list. Each with its normal: the marker file's
// where it has one, else the surface's round it.

import { readState, resultFile } from './clean.js'
import { readCloud } from './store.js'
import { markersPlaced } from './markerfile.js'
import { analyseDots } from './analyse.js'
import { smallestEigenvector } from '../pointcloud.js'

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The surface's normal round c: the plane through the points within r of it, null where under six. */
function surfaceNormal(cloud, c, r) {
  const P = cloud.positions
  const near = []
  for (let i = 0; i < cloud.count; i++) {
    const d = Math.hypot(P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2])
    if (d <= r) near.push(i)
  }
  if (near.length < 6) return null
  const m = [0, 0, 0]
  for (const i of near) for (let a = 0; a < 3; a++) m[a] += P[3 * i + a] / near.length
  const cov = [0, 0, 0, 0, 0, 0]
  for (const i of near) {
    const x = P[3 * i] - m[0]
    const y = P[3 * i + 1] - m[1]
    const z = P[3 * i + 2] - m[2]
    cov[0] += x * x
    cov[1] += x * y
    cov[2] += x * z
    cov[3] += y * y
    cov[4] += y * z
    cov[5] += z * z
  }
  let n = smallestEigenvector(cov)
  // Facing as the points' own normals do, where they have them; else as the fit gives it.
  const N = cloud.normals
  if (N) {
    let s = 0
    for (const i of near) s += N[3 * i] * n[0] + N[3 * i + 1] * n[1] + N[3 * i + 2] * n[2]
    if (s < 0) n = n.map((v) => -v)
  }
  return n
}

/** The cleaned scan's markers: [{ centre, normal }] (mm). */
export function cleanedMarkers(jobDir) {
  const state = readState(jobDir)
  const placed = markersPlaced(jobDir, state.scans)
  const taken = (state.current?.steps ?? []).flatMap((s) => s.did?.dots ?? [])
  if (!taken.length) return analyseDots(jobDir).dots.map((d) => ({ centre: d.centre, normal: d.normal ?? null }))
  const cloud = readCloud(resultFile(jobDir), { only: ['positions', 'normals'] })
  return taken.map((d) => {
    const listed = placed.find((m) => m.normal && dist(m.centre, d.centre) < 0.6 * (d.d || 6))
    return { centre: d.centre, normal: listed?.normal ?? surfaceNormal(cloud, d.centre, Math.max(1.5 * (d.d || 6), 3)) }
  })
}
