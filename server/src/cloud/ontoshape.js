// SPDX-License-Identifier: AGPL-3.0-only
// The triangles selected on a cleanup's mesh laid onto the plane or the cylinder that fits them (CLEANUP.md K92): for
// putty, a label or a dent on a face that was flat or round. The fit leaves out what lies off the rest, so the dent does
// not pull the face to it; then every corner of the triangles selected goes straight onto the shape. The corners they
// share with their neighbours go with them, so the mesh stays joined. Played, as triangles.js, on the mesh's file.

import fs from 'node:fs'
import { pickMesh, pickTriangles } from '../../public/mesh/meshpick.js'
import { fitPlane } from '../../public/mesh/planefit.js'
import { fitElement } from '../featurefit.js'
import { eigen3 } from './grid.js'
import { stlPositions } from './triangles.js'

export const SHAPES = ['plane', 'cylinder']
/** Half the design's ±0.1 mm: moved further than this, the step says so (the accuracy rule). */
export const HALF_SPEC = 0.05

/** Corners the fit is made from, at most: it is no better for more. */
const MOST = 40_000
/** A face seen over less of its circle than this (degrees) is as well a flat one. */
const LEAST_ARC = 15
/** A triangle facing more than 60° off the shape is not of the face; so many of them (by area) and there is no one face. */
const FACES = 0.5
const MOST_OFF = 0.25

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v) => {
  const l = Math.hypot(...v)
  return l > 0 ? v.map((x) => x / l) : null
}
const r3 = (v) => +v.toFixed(3)

/** A triangle's normal by its corners, its length twice its area. */
function facing(P, t) {
  const o = 9 * t
  return cross([P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]], [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]])
}

/** The cylinder on which the corners lie, begun from the triangles' normals: across all of them its axis. Null for none. */
function cylinderOf(P, picked, Q) {
  const m = [0, 0, 0, 0, 0, 0]
  for (const t of picked) {
    const n = facing(P, t)
    const l = Math.hypot(...n) || 1
    let k = 0
    for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) m[k++] += (n[a] * n[b]) / l
  }
  let axis = eigen3(m).vectors?.[0]
  if (!axis) return null
  // A circle across the axis (Kasa's), then all of it fitted together; twice, the second time from the first's axis.
  let el = null
  for (let round = 0; round < 2; round++) {
    const u = unit(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
    const v = cross(axis, u)
    if (!el) {
      const mid = [0, 0, 0]
      const n = Q.length / 3
      for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) mid[a] += Q[3 * i + a] / n
      let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0]
      for (let i = 0; i < n; i++) {
        const d = [Q[3 * i] - mid[0], Q[3 * i + 1] - mid[1], Q[3 * i + 2] - mid[2]]
        const [x, y] = [dot(d, u), dot(d, v)]
        const z = x * x + y * y
        xx += x * x
        xy += x * y
        yy += y * y
        xz += x * z
        yz += y * z
        zz += z
      }
      const det = xx * yy - xy * xy
      if (!(det > 1e-9 * (xx + yy) ** 2)) return null
      const [a, b] = [(xz * yy - yz * xy) / det / 2, (yz * xx - xz * xy) / det / 2]
      const radius = Math.sqrt(a * a + b * b + zz / n)
      if (!Number.isFinite(radius)) return null
      el = { kind: 'cylinder', axis, at: mid.map((c, i) => c + a * u[i] + b * v[i]), radius }
    }
    // Which way it faces, by the triangles: out from the axis, or in, a bore.
    const out = picked.reduce((s, t) => {
      const d = [0, 1, 2].map((i) => P[9 * t + i] - el.at[i])
      const along = dot(d, el.axis)
      return s + dot(facing(P, t), d.map((x, i) => x - along * el.axis[i]))
    }, 0)
    el = fitElement({ kind: 'cylinder', axis: el.axis, at: el.at, radius: el.radius, side: out < 0 ? 'bore' : 'boss' }, Q)?.element
    if (!el || !(el.radius > 0)) return null
    axis = el.axis
  }
  return el
}

/** How much of the circle round a cylinder the corners are over, degrees. */
function arcOf(el, Q) {
  const u = unit(cross(el.axis, Math.abs(el.axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const v = cross(el.axis, u)
  const seen = new Uint8Array(360)
  for (let i = 0; i < Q.length / 3; i++) {
    const d = [Q[3 * i] - el.at[0], Q[3 * i + 1] - el.at[1], Q[3 * i + 2] - el.at[2]]
    seen[Math.floor(((Math.atan2(dot(d, v), dot(d, u)) / Math.PI + 1) * 180) % 360)] = 1
  }
  // The widest gap, round the circle; the rest is what they are over.
  const at = [...seen.keys()].filter((k) => seen[k])
  return 360 - Math.max(...at.map((k, i) => ((at[(i + 1) % at.length] - k + 359) % 360)))
}

/**
 * The triangles a selection takes laid on the shape that fits them: P (nine numbers a triangle, changed in place).
 * Returns { did: { shape, triangles, corners, max, median (how far they moved, mm), radius? (a cylinder's), side?, past
 * (whether further than half the spec) }, changed: the triangles that have a corner moved }.
 */
export function ontoShape(mesh, selection, shape) {
  const P = mesh.positions
  const { of, count } = mesh.corners
  const mask = pickTriangles(mesh, selection)
  const picked = []
  for (let t = 0; t < mesh.count; t++) if (mask[t]) picked.push(t)
  if (!picked.length) throw new Error('The selection has no triangle of the mesh.')
  const moved = new Uint8Array(count)
  const at = new Uint32Array(count)
  const corners = []
  for (const t of picked) for (let k = 0; k < 3; k++) {
    const c = of[3 * t + k]
    if (moved[c]) continue
    moved[c] = 1
    at[c] = 3 * t + k
    corners.push(c)
  }
  if (corners.length < 12) throw new Error('Too few triangles to fit a shape to: select more of the face.')
  const step = Math.max(1, Math.ceil(corners.length / MOST))
  const Q = new Float64Array(3 * Math.ceil(corners.length / step))
  for (let i = 0, j = 0; i < corners.length; i += step, j++) for (let a = 0; a < 3; a++) Q[3 * j + a] = P[3 * at[corners[i]] + a]

  let project
  let normalAt
  const did = { shape, triangles: picked.length, corners: corners.length }
  if (shape === 'cylinder') {
    const el = cylinderOf(P, picked, Q)
    if (!el) throw new Error('No cylinder fits what is selected.')
    const arc = arcOf(el, Q)
    if (arc < LEAST_ARC) throw new Error(`What is selected is over ${Math.round(arc)}° of a circle, too little to say how round it is: select more of it, or make it flat.`)
    const s = el.side === 'bore' ? -1 : 1
    const across = (p) => {
      const d = [p[0] - el.at[0], p[1] - el.at[1], p[2] - el.at[2]]
      const z = dot(d, el.axis)
      return { z, d: d.map((x, i) => x - z * el.axis[i]) }
    }
    project = (p) => {
      const { z, d } = across(p)
      const l = Math.hypot(...d)
      return l > 0 ? d.map((x, i) => el.at[i] + z * el.axis[i] + (x * el.radius) / l) : p
    }
    normalAt = (p) => (unit(across(p).d) ?? [0, 0, 0]).map((x) => s * x)
    Object.assign(did, { radius: r3(el.radius), side: el.side })
  } else {
    const plane = fitPlane(Q)
    if (!plane) throw new Error('What is selected sets no plane.')
    const sum = [0, 0, 0]
    for (const t of picked) facing(P, t).forEach((x, i) => (sum[i] += x))
    const n = dot(sum, plane.normal) < 0 ? plane.normal.map((x) => -x) : plane.normal
    project = (p) => {
      const h = (p[0] - plane.point[0]) * n[0] + (p[1] - plane.point[1]) * n[1] + (p[2] - plane.point[2]) * n[2]
      return p.map((x, i) => x - h * n[i])
    }
    normalAt = () => n
  }
  // Two faces of the part, or both sides of a wall, are not one to lay on a shape: they would be pressed together.
  let [all, off] = [0, 0]
  for (const t of picked) {
    const n = facing(P, t)
    const l = Math.hypot(...n)
    const o = 9 * t
    all += l
    if (dot(n, normalAt([0, 1, 2].map((i) => (P[o + i] + P[o + 3 + i] + P[o + 6 + i]) / 3))) < FACES * l) off += l
  }
  if (off > MOST_OFF * all) throw new Error(`What is selected is no one ${shape === 'cylinder' ? 'round' : 'flat'} face: ${Math.round((100 * off) / all)} % of it faces another way. Select one face, only what is seen of it.`)

  const far = new Float64Array(corners.length)
  const to = new Float32Array(3 * corners.length)
  const index = new Int32Array(count).fill(-1)
  corners.forEach((c, i) => {
    const p = [P[3 * at[c]], P[3 * at[c] + 1], P[3 * at[c] + 2]]
    const q = project(p)
    to.set(q, 3 * i)
    index[c] = i
    far[i] = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
  })
  const changed = []
  for (let t = 0; t < mesh.count; t++) {
    let any = false
    for (let k = 0; k < 3; k++) {
      const i = index[of[3 * t + k]]
      if (i < 0) continue
      any = true
      for (let a = 0; a < 3; a++) P[9 * t + 3 * k + a] = to[3 * i + a]
    }
    if (any) changed.push(t)
  }
  far.sort()
  const max = far.at(-1)
  return { did: { ...did, max: r3(max), median: r3(far[far.length >> 1]), past: max > HALF_SPEC }, changed }
}

/** ontoShape on an STL: from read, to written, all but the triangles with a corner moved byte for byte as they were. */
export function ontoShapeStl(from, to, selection, shape) {
  const buf = fs.readFileSync(from)
  const mesh = pickMesh(stlPositions(buf))
  const { did, changed } = ontoShape(mesh, selection, shape)
  const P = mesh.positions
  for (const t of changed) {
    const n = unit(facing(P, t)) ?? [0, 0, 0]
    for (let a = 0; a < 3; a++) buf.writeFloatLE(n[a], 84 + 50 * t + 4 * a)
    for (let k = 0; k < 9; k++) buf.writeFloatLE(P[9 * t + k], 96 + 50 * t + 4 * k)
  }
  fs.writeFileSync(to, buf)
  return did
}
