// SPDX-License-Identifier: AGPL-3.0-only
// A mesh scan's own triangles kept where the cleanup kept every corner
// (CLEANUP.md K24): "as scanned" in a cleanup's mesh, and a mesh scan cleaned
// before a CAD run models it (beforerun.js). Apart from meshing.js, which the
// worker cannot take in (it holds the engine's run).

import fs from 'node:fs'
import path from 'node:path'
import { applyPose, cleanDir, readState } from './clean.js'
import { readCloud } from './store.js'
import { scanTriangles } from '../scanfile.js'
import { MM_PER } from '../units.js'

/**
 * A cleanup's scans' own triangles, those whose three corners are points of the cleaned cloud still, written to
 * clean/mesh-raw.stl (CLEANUP.md K24), as meshing.js's "as scanned" mesh asks, in the worker (work.js). Returns
 * { how, kept, of }.
 */
export function keptTriangles(dir) {
  const state = readState(dir)
  const out = path.join(cleanDir(dir), 'mesh-raw.stl')
  // What was split off a scan (K88) has no file of its own: its triangles are in the one it came from.
  return keptTrianglesOf({ scans: state.scans.filter((s) => !s.made), result: readCloud(path.join(cleanDir(dir), 'result.s2cc')), fileOf: (s) => path.join(dir, 'input', s.name), out })
}

/**
 * The scans' triangles whose three corners are among the cleaned points (result: a cloud as store.js reads it),
 * written to out as a binary STL in mm. A corner is matched by its exact position: read, put in mm and placed as the
 * scans were, it lands on the very same numbers as its point, unless a step moved it. scans: [{ name, units, pose }]
 * (clean.js); fileOf(scan): where its file is. Returns { how, kept, of, cut }, cut: those with some of their corners
 * kept and some taken.
 */
export function keptTrianglesOf({ scans, result, fileOf, out }) {
  // The cleaned points by their exact positions.
  const bits = new Uint32Array(result.positions.buffer, result.positions.byteOffset, result.count * 3)
  const here = new Set()
  for (let i = 0; i < result.count; i++) here.add(`${bits[3 * i]},${bits[3 * i + 1]},${bits[3 * i + 2]}`)
  const tris = []
  let of = 0
  let cut = 0
  for (const s of scans) {
    const file = fileOf(s)
    const read = fs.existsSync(file) ? scanTriangles(file) : null
    if (!read) throw new Error(`${s.name} is a point cloud, not a mesh: "as scanned" keeps a mesh's own triangles, so every scan must be one. Make it closed or open instead.`)
    // As the scan was read (clean.js readScanFile): float32, times its units, then placed.
    const P = Float32Array.from(read.positions)
    const k = MM_PER[s.units] ?? 1
    if (k !== 1) for (let i = 0; i < P.length; i++) P[i] *= k
    applyPose({ positions: P, count: P.length / 3, normals: null }, s.pose)
    const b = new Uint32Array(P.buffer)
    const has = (v) => here.has(`${b[3 * v]},${b[3 * v + 1]},${b[3 * v + 2]}`)
    const T = read.triangles
    of += T.length / 3
    for (let t = 0; t + 2 < T.length; t += 3) {
      const n = has(T[t]) + has(T[t + 1]) + has(T[t + 2])
      if (n === 1 || n === 2) cut++
      if (n === 3) tris.push(P[3 * T[t]], P[3 * T[t] + 1], P[3 * T[t] + 2], P[3 * T[t + 1]], P[3 * T[t + 1] + 1], P[3 * T[t + 1] + 2], P[3 * T[t + 2]], P[3 * T[t + 2] + 1], P[3 * T[t + 2] + 2])
    }
  }
  const kept = tris.length / 9
  if (of && kept < 0.01 * of) throw new Error(`Only ${kept} of the scan's ${of} triangles kept: a step moved its points (smoothing, scaling, a scan moved). Make the mesh closed or open instead, or take those steps off.`)
  // Written as a binary STL, each triangle's normal from its corners.
  const buf = Buffer.alloc(84 + kept * 50)
  buf.writeUInt32LE(kept, 80)
  for (let t = 0; t < kept; t++) {
    const o = 84 + t * 50
    const c = tris.slice(9 * t, 9 * t + 9)
    const u = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
    const v = [c[6] - c[0], c[7] - c[1], c[8] - c[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    for (let a = 0; a < 3; a++) buf.writeFloatLE(n[a] / l, o + 4 * a)
    for (let a = 0; a < 9; a++) buf.writeFloatLE(c[a], o + 12 + 4 * a)
  }
  fs.writeFileSync(out, buf)
  return { how: `the scan's own triangles, ${kept.toLocaleString('en')} of ${of.toLocaleString('en')} kept`, kept, of, cut }
}
