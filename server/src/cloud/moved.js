// SPDX-License-Identifier: AGPL-3.0-only
// How far the cleanup moved what was scanned (CLEANUP.md K84), for the view's
// colours: smoothing moves points, meshing lays a surface near them, and a mesh
// step moves that. Not how far a point is from where it should be: from where
// it was read.

import fs from 'node:fs'
import path from 'node:path'
import { loadScans, pointsInBox, resultFile, stepContext } from './clean.js'
import { Grid } from './grid.js'
import { fitPlane } from './clusters.js'
import { playedScans, playStep } from './scanlist.js'
import { readCloud } from './store.js'
import { stlCorners } from '../verify.js'

/** The steps that move every point on purpose: what was read is moved with them, so they are not counted. */
const ON_PURPOSE = new Set(['place', 'scale'])
const spacingOf = (state) => Math.max(0.02, ...state.scans.map((s) => Number(s.spacing) || 0))
/** The largest of a list below which 95 % of it lies, and the largest. */
function spreadOf(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort()
  return { most: v.length ? +v[v.length - 1].toFixed(4) : 0, p95: v.length ? +v[Math.floor(0.95 * (v.length - 1))].toFixed(4) : 0 }
}

/**
 * For the view's points (the first `first`, or those inside box): how far each lies from the nearest point as read, mm;
 * NaN where none is within reach, as where a marker dot was filled. A step that only takes points away moves none, and
 * they read 0. Returns { values, reach, most, p95 }.
 */
export function pointsMoved(jobDir, state, { first, box = null }) {
  let read = loadScans(jobDir, playedScans(state))
  const ctx = stepContext(jobDir, state)
  for (const step of state.steps) if (step.enabled && ON_PURPOSE.has(step.op)) read = playStep(read, step, ctx).cloud
  const shown = box ? pointsInBox(jobDir, box, first) : readCloud(resultFile(jobDir), { first, only: ['positions'] })
  const reach = Math.max(0.5, 4 * spacingOf(state))
  const grid = new Grid(read.positions, read.count, Math.max(0.05, 1.5 * spacingOf(state)))
  const values = new Float32Array(shown.count)
  const d2 = [0]
  for (let i = 0; i < shown.count; i++) {
    const p = 3 * i
    values[i] = grid.closest(shown.positions[p], shown.positions[p + 1], shown.positions[p + 2], reach, d2) < 0 ? NaN : Math.sqrt(d2[0])
  }
  // What the file's rounding makes of a point left alone is no move.
  for (let i = 0; i < values.length; i++) if (values[i] < 1e-4) values[i] = 0
  return { values, reach: +reach.toFixed(3), ...spreadOf(values) }
}

/**
 * For each triangle of the mesh written, in its STL's order: how far its middle lies off the cleaned points' surface
 * there, mm; NaN where no points are near (made up, madeup.js). The surface is the points' own planes near it, those
 * that face as the triangle does, weighed by how near they are: one point's scatter is not the surface's. Returns
 * { values, reach, most, p95 }.
 */
export function meshMoved(jobDir, state, stl) {
  const cloud = readCloud(resultFile(jobDir), { only: ['positions', 'normals'] })
  const C = stlCorners(fs.readFileSync(path.join(jobDir, 'out', stl)))
  const { positions: P, normals: N } = cloud
  const n = Math.floor(C.length / 9)
  const spacing = spacingOf(state)
  const reach = Math.max(0.3, 2.5 * spacing)
  const grid = new Grid(P, cloud.count, reach)
  const values = new Float32Array(n)
  const near = []
  for (let t = 0; t < n; t++) {
    const o = 9 * t
    const c = [0, 1, 2].map((a) => (C[o + a] + C[o + 3 + a] + C[o + 6 + a]) / 3)
    const u = [0, 1, 2].map((a) => C[o + 3 + a] - C[o + a])
    const v = [0, 1, 2].map((a) => C[o + 6 + a] - C[o + a])
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...f)
    let sum = 0
    let off = 0
    near.length = 0
    grid.near(c[0], c[1], c[2], reach, (j, d2) => {
      if (!N) {
        near.push(j)
        return
      }
      const q = 3 * j
      const along = l ? (N[q] * f[0] + N[q + 1] * f[1] + N[q + 2] * f[2]) / (l * (Math.hypot(N[q], N[q + 1], N[q + 2]) || 1)) : 1
      // Either way round: a scan's normals can be turned in.
      if (Math.abs(along) < 0.8) return
      const w = Math.exp((-2.5 * d2) / (reach * reach)) + 1e-6
      sum += w
      off += (w * Math.sign(along) * ((c[0] - P[q]) * N[q] + (c[1] - P[q + 1]) * N[q + 1] + (c[2] - P[q + 2]) * N[q + 2])) / (Math.hypot(N[q], N[q + 1], N[q + 2]) || 1)
    })
    if (!N && near.length >= 4) {
      const plane = fitPlane(P, near)
      if (plane) [sum, off] = [1, plane.normal[0] * (c[0] - plane.point[0]) + plane.normal[1] * (c[1] - plane.point[1]) + plane.normal[2] * (c[2] - plane.point[2])]
    }
    values[t] = sum ? Math.abs(off / sum) : NaN
  }
  return { values, reach: +reach.toFixed(3), ...spreadOf(values) }
}
