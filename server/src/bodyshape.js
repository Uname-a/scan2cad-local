// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape read off its faces (PARITY.md X30), whatever the scan
// says: how each face bends, how two faces go on into each other across the
// edge between them, and how thick the material is along a ray. Read with the
// CAD kernel from the part's STEP, as stepfaces.js reads what the view draws,
// so these are the surfaces' own values and not the triangles'; the page
// (public/studio/shapelook.js) colours the part by them.

import fs from 'node:fs'
import { meshOf, theKernel } from './stepfaces.js'

/** Two faces that turn less than this into each other are tangent, degrees: under what a STEP's own rounding and a fitted surface leave. */
export const TANGENT_DEG = 0.5
/** And they bend alike where their bends across the edge differ by less than this share of the greater, or by less than a bend of this radius, mm. */
export const BEND_SHARE = 0.05
export const FLAT_MM = 1000
/** Where along an edge its two faces are read, as shares of it: not at its ends, where three faces meet. */
const PLACES = [0.06, 0.25, 0.5, 0.75, 0.94]
/** How far beside the edge a face's bend is read over, mm, and as a share of the edge where that is short. */
const STEP = 0.02
/** How far under the skin a ray for the thickness starts, mm, and how far it goes at most. */
const UNDER = 1e-3
/** How far off a face its own triangles may stand, mm, with room (stepfaces.js CHORD). */
const NEAR_SKIN = 0.1
const RAY = 1e4
/** The most rays of one asking. */
export const MOST_RAYS = 200

const r5 = (v) => Math.round(v * 1e5) / 1e5
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const add = (a, b, s) => ({ x: a.x + s * b.x, y: a.y + s * b.y, z: a.z + s * b.z })
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const unit = (a) => {
  const l = Math.hypot(a.x, a.y, a.z)
  return l > 1e-12 ? { x: a.x / l, y: a.y / l, z: a.z / l } : null
}
const list = (a) => [r5(a.x), r5(a.y), r5(a.z)]
/** The angle between two unit ways, degrees: by both, exact near none and near a right angle. */
const turned = (a, b) => (Math.atan2(Math.hypot(...Object.values(cross(a, b))), dot(a, b)) * 180) / Math.PI

/**
 * How a face bends square to an edge at p, 1/mm, positive where it bulges out of the material: from its normals a step to either
 * side, as far as the face's surface goes on there. null where it says nothing.
 */
function bendAcross(k, face, p, n, way, step) {
  const near = (s) => {
    try {
      const { u, v } = k.uvFromPoint(face, add(p, way, s * step))
      const q = k.pointOnSurface(face, u, v)
      const by = sub(q, p)
      // The surface ends at the edge: that side answers the edge itself.
      if (Math.hypot(by.x, by.y, by.z) < 0.5 * step) return null
      const m = k.surfaceNormal(face, u, v)
      return { q, m }
    } catch {
      return null
    }
  }
  const [a, b] = [near(-1), near(1)]
  const [from, to] = [a ?? { q: p, m: n }, b ?? { q: p, m: n }]
  if (!a && !b) return null
  const by = sub(to.q, from.q)
  return dot(sub(to.m, from.m), by) / dot(by, by)
}

/** 1 where a face looks the way its surface's own normal does, -1 where it is the surface's other side: the kernel gives a bend by the surface's. */
function lookOf(k, face, { u, v }) {
  const b = k.uvBounds(face)
  const [du, dv] = [(b.uMax - b.uMin) * 1e-3, (b.vMax - b.vMin) * 1e-3]
  const [au, av] = [u + du > b.uMax ? -du : du, v + dv > b.vMax ? -dv : dv]
  const p = k.pointOnSurface(face, u, v)
  const own = cross(sub(k.pointOnSurface(face, u + au, v), p), sub(k.pointOnSurface(face, u, v + av), p))
  return Math.sign(au * av * dot(own, k.surfaceNormal(face, u, v))) || 1
}

/** How two faces meet along an edge: { deg: the most they turn, bends: [a, b], 1/mm, where those differ most }, or null where neither can be read. */
function meeting(k, edge, a, b) {
  const { first, last } = k.curveParameters(edge)
  const step = Math.min(STEP, 0.02 * k.curveLength(edge))
  let deg = null
  let bends = null
  let apart = -1
  for (const s of PLACES) {
    try {
      const at = first + s * (last - first)
      const p = k.curvePointAtParam(edge, at)
      const along = unit(k.curveTangent(edge, at))
      const [na, nb] = [a, b].map((f) => {
        const { u, v } = k.uvFromPoint(f, p)
        return unit(k.surfaceNormal(f, u, v))
      })
      if (!along || !na || !nb) continue
      const here = turned(na, nb)
      deg = Math.max(deg ?? 0, here)
      if (here > TANGENT_DEG) continue
      const way = unit(cross(na, along))
      const [ka, kb] = [bendAcross(k, a, p, na, way, step), bendAcross(k, b, p, nb, way, step)]
      if (ka === null || kb === null) continue
      if (Math.abs(ka - kb) > apart) [apart, bends] = [Math.abs(ka - kb), [ka, kb]]
    } catch {
      /* no normal at such a place (a cone's tip): the others say it */
    }
  }
  return deg === null ? null : { deg, bends }
}

/** What two faces that meet so are to each other: 'contact', 'tangent' or 'curvature' (they bend alike too). */
export function meetKind({ deg, bends }) {
  if (deg > TANGENT_DEG) return 'contact'
  if (!bends) return 'tangent'
  const [a, b] = bends
  const off = Math.abs(a - b)
  return off <= 1 / FLAT_MM || off <= BEND_SHARE * Math.max(Math.abs(a), Math.abs(b)) ? 'curvature' : 'tangent'
}

/**
 * A STEP's shape: { bends: for each corner of the triangles stepfaces.js gives, the least and the greatest bend there, 1/mm, positive where the
 * part bulges (null: it says nothing there), edges: [{ faces: [a, b], kind, deg, bends: [a, b] | null, at: its middle, length,
 * ends: six numbers a segment }] }. An edge of one face alone (a round face's seam) is none.
 */
export async function readBodyShape(text) {
  const k = await theKernel()
  try {
    const shape = k.importStep(text)
    const { mesh, handles, groups } = meshOf(k, shape)
    const { positions: P, indices } = mesh
    const bends = new Array((2 * P.length) / 3).fill(0)
    for (const { i, from, count } of groups) {
      if (k.surfaceType(handles[i]) === 'plane') continue
      const b = k.uvBounds(handles[i])
      const out = -lookOf(k, handles[i], { u: (b.uMin + b.uMax) / 2, v: (b.vMin + b.vMax) / 2 })
      for (const c of new Set(indices.subarray(3 * from, 3 * (from + count)))) {
        let two = [null, null]
        try {
          const { u, v } = k.uvFromPoint(handles[i], { x: P[3 * c], y: P[3 * c + 1], z: P[3 * c + 2] })
          const { min, max } = k.surfaceCurvature(handles[i], u, v)
          if (Number.isFinite(min) && Number.isFinite(max)) two = [out * min, out * max].map(r5).sort((x, y) => x - y)
        } catch {
          /* a sphere's pole */
        }
        bends[2 * c] = two[0]
        bends[2 * c + 1] = two[1]
      }
    }
    const place = new Map(groups.map(({ i }, n) => [i, n]))
    const { offsets, values } = k.ancestorsIndexed(shape, 'edge', 'face')
    const wire = k.wireframe(shape, { source: 'triangulation' })
    const ends = new Map()
    for (let g = 0; g < wire.edgeCount; g++) {
      const [from, n] = [wire.edgeGroups[3 * g], wire.edgeGroups[3 * g + 1]]
      const run = []
      for (let i = from; i + 5 < from + n; i += 3) for (let c = 0; c < 6; c++) run.push(r5(wire.points[i + c]))
      ends.set(wire.edgeGroupsIndexed[g], run)
    }
    const edges = k.getSubShapes(shape, 'edge').flatMap((edge, e) => {
      const on = [...new Set(values.slice(offsets[e], offsets[e + 1]))].filter((i) => place.has(i))
      if (on.length !== 2 || !ends.get(e)?.length) return []
      const got = meeting(k, edge, handles[on[0]], handles[on[1]])
      if (!got) return []
      const { first, last } = k.curveParameters(edge)
      return [{ faces: on.map((i) => place.get(i)), kind: meetKind(got), deg: Math.round(got.deg * 1000) / 1000, bends: got.bends?.map(r5) ?? null, at: list(k.curvePointAtParam(edge, (first + last) / 2)), length: r5(k.curveLength(edge)), ends: ends.get(e) }]
    })
    return { bends, edges }
  } finally {
    k.releaseAll()
  }
}

/**
 * How far the material goes from places on the skin, each { at, dir: into the material, face: its number as stepfaces.js counts them }: [mm, or
 * null where the ray meets nothing]. A place on a round face's triangles lies a little off the face itself: its own face is looked for
 * both ways, and the wall counted from there.
 */
export async function readWalls(text, rays) {
  const k = await theKernel()
  try {
    const shape = k.importStep(text)
    const { groups } = rays.some((r) => Number.isInteger(r.face)) ? meshOf(k, shape) : { groups: [] }
    const cast = (from) => k.castRays(shape, from.map(({ p, d, s = 1 }) => ({ origin: p, direction: { x: s * RAY * d.x, y: s * RAY * d.y, z: s * RAY * d.z } })))
    const start = rays.map(({ at, dir }) => {
      const d = unit({ x: dir[0], y: dir[1], z: dir[2] })
      return { d, p: add({ x: at[0], y: at[1], z: at[2] }, d, UNDER) }
    })
    const [there, back] = [cast(start), cast(start.map((x) => ({ ...x, s: -1 })))]
    const mine = (i, hit) => hit && hit.distance <= NEAR_SKIN && hit.face === groups[rays[i].face]?.i
    // A hollow face lies on past the triangles: the wall begins where the ray meets it.
    const past = start.map(({ p, d }, i) => (mine(i, there[i]) ? { d, p: add(p, d, there[i].distance + UNDER) } : null))
    const on = cast(past.filter(Boolean))
    let next = 0
    return start.map((_, i) => {
      const hit = past[i] ? on[next++] : there[i]
      if (!hit) return null
      return r5(hit.distance + (past[i] || !mine(i, back[i]) ? UNDER : back[i].distance))
    })
  } finally {
    k.releaseAll()
  }
}

/** Off the service's thread (scanwork.js): the STEP in a file, its shape; with rays, the thicknesses along them. */
export async function bodyShapeOf({ step, rays = null }) {
  const text = fs.readFileSync(step, 'utf8')
  return rays ? { walls: await readWalls(text, rays) } : readBodyShape(text)
}
