// SPDX-License-Identifier: AGPL-3.0-only
// What a cleanup's mesh has made up (CLEANUP.md K48) kept out of the part
// modelled from it: the sides and wide holes drawn across where nothing was
// scanned are left open in the copy the part is made from, as a point
// cloud's own are (closecloud.js scannedOf), so no face is fitted to a guess
// and none of it is counted as measured. A side left open is what the
// modelling knows how to close by itself (profile.js closeOpenChains), and
// says to be inferred.
//
// Read from the cleaned points again and not from the marks the view shows
// (madeup.js): those are of what lies off the points alone, and the skin runs
// on past the last of them, turning in. It still does by a spacing or two, so
// a size across a side not scanned stays that much too large, as from a point
// cloud. Everything stays where the person made surface on purpose (a cut
// closed, a side mirrored, a body joined, a wall thickened), which lies off
// the points as well, and where a scan's own triangles were kept: the points
// there are their corners alone. The other side brought across the part's
// mirror plane (otherside.js, K91) was asked for as well: the points laid
// across count as scanned here.
// A mesh made open is left so already, by the same reading.

import fs from 'node:fs'
import path from 'node:path'
import { cleanDir, readState } from './clean.js'
import { across } from './otherside.js'
import { readCloud } from './store.js'
import { weldStl } from './spikes.js'
import { medianSpacing } from '../pointcloud.js'
import { scannedOf, writeMeshStl } from '../closecloud.js'

/** The mesh steps that leave the mesh the one the meshing made: past any other, what lies off the points is the person's. */
const AS_MADE = new Set(['delete', 'keep', 'fillHoles', 'leave', 'bridge', 'smooth', 'simplify', 'islands', 'repair', 'flip', 'scaled'])
/** Made up past this share of the mesh, it is no mesh of these points (moved, scaled): nothing is left out. */
const MOST = 0.6
/** Beside the part's scan: what was left out of it, for its report. */
const LEFT_OUT = 'madeup.json'

/**
 * The binary STL `from` written to `out` without what was drawn across where the points (cloud: { positions, normals,
 * count }) show nothing. Returns { triangles, area (mm²), share (of the mesh's area) }, or null where there is nothing
 * to leave out, or too much: then nothing is written.
 */
export function leaveOut({ from, out, cloud }) {
  const mesh = weldStl(fs.readFileSync(from))
  const { positions: Q, triangles: T } = mesh
  const n = T.length / 3
  if (!n || !cloud.count) return null
  let area = 0
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const u = [Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]]
    const w = [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  }
  // The triangles' own size, as if each were equilateral: a mesh may be coarser than its points.
  const h = Math.sqrt((4 * area) / n / Math.sqrt(3))
  const { scanned, openArea } = scannedOf(mesh, { P: cloud.positions, N: cloud.normals ?? null, n: cloud.count, h, spacing: cloud.spacing ?? medianSpacing(cloud.positions, cloud.count) })
  if (!(openArea > 0) || openArea > MOST * area) return null
  writeMeshStl(out, { positions: Q, triangles: scanned })
  return { triangles: n - scanned.length / 3, area: Math.round(openArea), share: +(openArea / area).toFixed(4) }
}

/** A cloud with itself laid across a mirror plane { point, normal } beside it, and its own spacing: the two together lie closer where both sides were scanned. */
function withAcross({ positions: P, normals: N, count }, plane) {
  const both = (A, opts) => {
    const out = new Float32Array(6 * count)
    out.set(A.subarray(0, 3 * count))
    out.set(across(A, count, plane, opts), 3 * count)
    return out
  }
  return { positions: both(P), normals: N ? both(N, { directions: true }) : null, count: 2 * count, spacing: medianSpacing(P, count) }
}

/** The mesh of the cleanup in jobDir (stl), as the part is to be modelled from it: written to out without what was made up, or null where it goes as it is. */
export function onlyScanned({ jobDir, stl, out }) {
  const { mesh } = readState(jobDir)
  const points = path.join(cleanDir(jobDir), 'result.s2cc')
  if (['scan', 'open'].includes(mesh.method) || !fs.existsSync(points)) return null
  if ((mesh.steps ?? []).some((s) => s.enabled && !AS_MADE.has(s.op))) return null
  const cloud = readCloud(points, { only: ['positions', 'normals'] })
  const other = mesh.current?.otherSide
  return leaveOut({ from: stl, out, cloud: other?.points > 0 ? withAcross(cloud, other) : cloud })
}

/** What was left out of a scan, kept in the part's folder with the scan's name; and read again by its run, where that is the scan it opens. */
export const noteLeftOut = (jobDir, file, left) => fs.writeFileSync(path.join(jobDir, LEFT_OUT), JSON.stringify({ file, ...left }))
export function leftOutOf(jobDir, file) {
  try {
    const n = JSON.parse(fs.readFileSync(path.join(jobDir, LEFT_OUT), 'utf8'))
    return n.file === path.basename(file ?? '') ? n : null
  } catch {
    return null
  }
}
/** The preparation line of the part's report for it. */
export const leftOutWords = (n) => ({
  step: `left open where the cleanup had drawn surface with nothing scanned: ${n.area.toLocaleString('en')} mm², ${+(100 * n.share).toFixed(1)} % of its mesh`,
  note: 'the part is not fitted to it, and its surface there is inferred',
})
