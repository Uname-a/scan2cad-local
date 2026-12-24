// SPDX-License-Identifier: AGPL-3.0-only
// What a cleanup's mesh has made up (madeup.js, CLEANUP.md K48) kept out of
// the part modelled from it: the sides and wide holes drawn across where
// nothing was scanned are left open in the copy the part is made from, so no
// face is fitted to a guess, and none of it is counted as measured. A scan open
// on a side is what the modelling knows how to close by itself (profile.js
// closeOpenChains), and says to be inferred.
//
// Patches no wider than the holes the run fills by itself (Settings, "Fill
// holes under") stay: a marker dot's, a speck's. So does everything where the
// person made surface on purpose (a cut closed, a side mirrored, a body joined,
// a wall thickened), which lies off the points as well, and where a scan's own
// triangles were kept: the points there are the triangles' corners alone.

import fs from 'node:fs'
import path from 'node:path'
import { readState } from './clean.js'
import { madeUpFile } from './madeup.js'
import { weldStl } from './spikes.js'

/** The mesh steps that leave the mesh the one the meshing made: past any other, what lies off the points is the person's. */
const AS_MADE = new Set(['delete', 'keep', 'fillHoles', 'leave', 'bridge', 'smooth', 'simplify', 'islands', 'repair', 'flip', 'scaled'])
/** Made up past this share of the mesh, the marks are not of a mesh of these points (moved, scaled): nothing is left out. */
const MOST = 0.6
/** Beside the part's scan: what was left out of it, for its report. */
export const LEFT_OUT = 'madeup.json'

/**
 * The binary STL `from` written to `out` without the made-up patches (flags: 1 a triangle, in its order) wider than
 * `across` mm. Returns { triangles, area (mm²), share (of the mesh's area), patches }, or null where there is nothing
 * to leave out, or too much: then nothing is written.
 */
export function leaveOut({ from, out, flags, across }) {
  const buf = fs.readFileSync(from)
  const { positions: P, triangles: T } = weldStl(buf)
  const n = T.length / 3
  if (flags.length !== n) return null
  // The made-up triangles joined at their corners into patches, each with its box.
  const head = new Int32Array(P.length / 3).fill(-1)
  const up = new Int32Array(n).fill(-1)
  const root = (t) => {
    while (up[t] !== t) t = up[t] = up[up[t]]
    return t
  }
  for (let t = 0; t < n; t++) {
    if (!flags[t]) continue
    up[t] = t
    for (let k = 0; k < 3; k++) {
      const v = T[3 * t + k]
      if (head[v] < 0) head[v] = t
      else up[root(t)] = root(head[v])
    }
  }
  const boxes = new Map()
  const areaOf = (t) => {
    const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]].map((v) => 3 * v)
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  }
  let whole = 0
  for (let t = 0; t < n; t++) {
    const area = areaOf(t)
    whole += area
    if (!flags[t]) continue
    const r = root(t)
    if (!boxes.has(r)) boxes.set(r, { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0, triangles: 0 })
    const b = boxes.get(r)
    b.area += area
    b.triangles++
    for (let k = 0; k < 3; k++) {
      for (let d = 0; d < 3; d++) {
        const x = P[3 * T[3 * t + k] + d]
        if (x < b.lo[d]) b.lo[d] = x
        if (x > b.hi[d]) b.hi[d] = x
      }
    }
  }
  const wide = new Map([...boxes].filter(([, b]) => Math.hypot(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]) > across))
  const area = [...wide.values()].reduce((s, b) => s + b.area, 0)
  if (!wide.size || area > MOST * whole) return null
  const gone = [...wide.values()].reduce((s, b) => s + b.triangles, 0)
  const left = Buffer.alloc(84 + 50 * (n - gone))
  buf.copy(left, 0, 0, 80)
  left.writeUInt32LE(n - gone, 80)
  let at = 84
  for (let t = 0; t < n; t++) {
    if (flags[t] && wide.has(root(t))) continue
    buf.copy(left, at, 84 + 50 * t, 134 + 50 * t)
    at += 50
  }
  fs.writeFileSync(out, left)
  return { triangles: gone, area: Math.round(area), share: +(area / whole).toFixed(4), patches: wide.size }
}

/** The mesh of the cleanup in dir (stl), as the part is to be modelled from it: written to out without what was made up, or null where it goes as it is. */
export function onlyScanned({ jobDir, stl, out, across = 8 }) {
  const { mesh } = readState(jobDir)
  const file = madeUpFile(jobDir)
  if (mesh.method === 'scan' || !fs.existsSync(file)) return null
  if ((mesh.steps ?? []).some((s) => s.enabled && !AS_MADE.has(s.op))) return null
  return leaveOut({ from: stl, out, flags: new Uint8Array(fs.readFileSync(file)), across })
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
  step: `left open where the cleanup had drawn surface with nothing scanned: ${n.area.toLocaleString('en')} mm² in ${n.patches} place${n.patches === 1 ? '' : 's'}, ${+(100 * n.share).toFixed(1)} % of its mesh`,
  note: 'the part is not fitted to it, and its surface there is inferred',
})
