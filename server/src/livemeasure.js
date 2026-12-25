// SPDX-License-Identifier: AGPL-3.0-only
// The scan against a part tried live (live.js), in about a second where the
// engine's own comparison takes many: each of the scan's points by its signed
// distance to the part's surface — the same points, and the same sign, as the
// engine's scan-side readings (deviation-scan.ply: positive where the scan
// stands outside the part). Checked against those on kept parts. The part as
// kept is always the engine's measure.
//
// How a point is read is public/mesh/signed.js.

import fs from 'node:fs'
import path from 'node:path'
import { measureScan, rmsReach, signedDistance } from '../public/mesh/signed.js'
import { readDeviationPly } from './deviation.js'
import { readCloudPly } from './scancheck.js'
import { stlCorners } from './verify.js'
import { placed, pointed } from '../public/studio/rigid.js'

export { SEARCH_MM, measureScan, nearestOn, signedDistance, triangleTree } from '../public/mesh/signed.js'

/**
 * A tried part's readings for the 3D view, as the kept part's are given
 * (x, y, z, d as float32 each): scan, on the scan's points; reference, on the
 * part, at their feet. stl: its file; the scan's points from the kept part's
 * readings (deviation-scan.ply), their normals from scan-points.ply where it
 * holds the same points; move: the scan moved since they were read (rigid.js). points: a cloud to measure instead, with its
 * normals, a PLY of the engine's (the mesh edited in Studio). Written to live-scan.bin and live-reference.bin in
 * dir; returns { readings, measured }, and with T, mm, fit: { withinT, rms } over every point, the ones with none of the
 * part near counted as off, and rms over those rmsReach has near it, as the engine's score has both (profile.js
 * compareScore): a point no surface near looks the way of, as on a boss's side where the part has none, by the nearest.
 */
export function measureLive({ stl, jobDir, dir, move = null, max = 250000, points = null, T = null }) {
  const scan = points ? readCloudPly(points) : readDeviationPly(path.join(jobDir, 'deviation-scan.ply'))
  const normals = points ? scan.normals : sameNormals(path.join(jobDir, 'scan-points.ply'), scan)
  if (move) {
    for (const [list, by] of [[scan.positions, placed], [normals, pointed]]) for (let i = 0; i < (list?.length ?? 0); i += 3) list.set(by(move, [list[i], list[i + 1], list[i + 2]]), i)
  }
  const { values, feet, tree } = measureScan(scan.positions, normals, stlCorners(fs.readFileSync(stl)))
  const step = Math.max(1, Math.ceil(scan.count / max))
  const onScan = new Float32Array(4 * Math.ceil(scan.count / step))
  const onPart = []
  let measured = 0
  for (let i = 0, j = 0; i < scan.count; i += step, j++) {
    onScan.set(scan.positions.subarray(3 * i, 3 * i + 3), 4 * j)
    onScan[4 * j + 3] = values[i]
    if (Number.isNaN(values[i])) continue
    measured++
    onPart.push(feet[3 * i], feet[3 * i + 1], feet[3 * i + 2], values[i])
  }
  const save = (name, a) => fs.writeFileSync(path.join(dir, name), Buffer.from(a.buffer, a.byteOffset, a.byteLength))
  save('live-scan.bin', onScan)
  save('live-reference.bin', Float32Array.from(onPart))
  return { readings: onScan.length / 4, measured, ...(T ? { fit: fitOf(values, T, (i, reach) => signedDistance(tree, ...scan.positions.subarray(3 * i, 3 * i + 3), reach)) } : {}) }
}

function fitOf(values, T, nearest) {
  const reach = rmsReach(T)
  let [hits, read, sum] = [0, 0, 0]
  for (let i = 0; i < values.length; i++) {
    const v = Math.abs(values[i]) <= reach ? values[i] : nearest(i, reach)
    if (!(Math.abs(v) <= reach)) continue
    read++
    sum += v * v
    if (Math.abs(v) <= T) hits++
  }
  return values.length ? { withinT: Math.round((1000 * hits) / values.length) / 10, rms: read ? Math.sqrt(sum / read) : null } : null
}

/** The normals of scan-points.ply, where it holds the readings' points in their order; else null. */
function sameNormals(file, scan) {
  try {
    const c = readCloudPly(file)
    if (c.count !== scan.count) return null
    for (let i = 0; i < 3 * c.count; i++) if (Math.abs(c.positions[i] - scan.positions[i]) > 1e-3) return null
    return c.normals
  } catch {
    return null
  }
}
