// SPDX-License-Identifier: AGPL-3.0-only
// The part and its readings packed small, for the copy to send (sendcopy.js,
// ROADMAP.md D9): its STEP's faces (stepfaces.js), each split fine enough to
// carry the readings on it. A corner is 12 bytes (its place in the box, the
// reading there, which way the face looks and whether the scan was near), a
// triangle 12, an edge's piece 12. The file they go in stays under 10 MB: past
// that the colours are carried more coarsely, and in the end the shape is too.
// Seconds on a large part: run in a worker (scanwork.js copyMeshApart).

import fs from 'node:fs'
import { defaultRange, readingGrid } from '../public/deviation.js'
import { parseFaces } from '../public/facemesh.js'
import { packReadings, readDeviationPly } from './deviation.js'

/** The mesh's bytes at most: a third more as text in the page, which stays under 10 MB. */
export const MAX_BYTES = 6.6e6
const MAX_TRIANGLES = 220_000
const MAX_SEGMENTS = 60_000

const longest = (P, a, b) => Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2])

/**
 * The triangles split until no side is longer than h, or until more would pass max: { positions, normals, indices }.
 * A side is split in its middle for both triangles on it, so none opens; the longest first, so a mesh that stops at max
 * is as fine everywhere as it got.
 */
export function finer({ positions, normals, indices }, h, max) {
  let P = Array.from(positions)
  let N = Array.from(normals)
  let I = Array.from(indices)
  const side = (a, b) => longest(P, 3 * a, 3 * b)
  const top = () => {
    let l = 0
    for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) l = Math.max(l, side(I[t + k], I[t + ((k + 1) % 3)]))
    return l
  }
  /** How many triangles a pass at this length leaves. */
  const after = (limit) => {
    let n = I.length / 3
    for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) if (side(I[t + k], I[t + ((k + 1) % 3)]) > limit) n++
    return n
  }
  for (;;) {
    const was = top()
    let limit = Math.max(h, was / 2)
    while (limit < was && after(limit) > max) limit *= 1.1
    if (limit >= was) break
    const mids = new Map()
    const mid = (a, b) => {
      if (side(a, b) <= limit) return -1
      const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a
      let m = mids.get(key)
      if (m === undefined) {
        m = P.length / 3
        mids.set(key, m)
        for (let k = 0; k < 3; k++) P.push((P[3 * a + k] + P[3 * b + k]) / 2)
        const n = [0, 1, 2].map((k) => N[3 * a + k] + N[3 * b + k])
        const l = Math.hypot(...n) || 1
        for (let k = 0; k < 3; k++) N.push(n[k] / l)
      }
      return m
    }
    const next = []
    for (let t = 0; t < I.length; t += 3) {
      let [a, b, c] = [I[t], I[t + 1], I[t + 2]]
      let [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)]
      const n = (ab >= 0) + (bc >= 0) + (ca >= 0)
      if (n === 0) next.push(a, b, c)
      else if (n === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
      else {
        // Turned round until the one split side, or the one whole side, is a to b.
        while (n === 1 ? ab < 0 : ab >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab]
        if (n === 1) next.push(a, ab, c, ab, b, c)
        else next.push(c, ca, bc, ca, a, b, ca, b, bc)
      }
    }
    I = next
  }
  return { positions: P, normals: N, indices: I }
}

/**
 * A mesh of more triangles than max made coarser: its corners drawn together on a grid, one place for all in a cell
 * whatever face they are of, so no face comes away from the next.
 */
export function coarser({ positions, normals, indices }, max) {
  if (indices.length / 3 <= max) return { positions, normals, indices }
  const min = [0, 1, 2].map((k) => {
    let v = Infinity
    for (let i = k; i < positions.length; i += 3) v = Math.min(v, positions[i])
    return v
  })
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k])
    const u = [0, 1, 2].map((k) => positions[b + k] - positions[a + k])
    const v = [0, 1, 2].map((k) => positions[c + k] - positions[a + k])
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  // A flat sheet on a grid has two triangles a cell.
  for (let cell = Math.sqrt((2 * area) / max); ; cell *= 1.15) {
    const cells = new Map()
    const corners = new Map()
    const P = []
    const N = []
    const of = new Uint32Array(positions.length / 3)
    for (let i = 0; i < of.length; i++) {
      const key = Math.round((positions[3 * i] - min[0]) / cell) + 2 ** 17 * (Math.round((positions[3 * i + 1] - min[1]) / cell) + 2 ** 17 * Math.round((positions[3 * i + 2] - min[2]) / cell))
      let place = cells.get(key)
      if (place === undefined) cells.set(key, (place = i))
      // A corner of its own for each way the faces look there, so an edge stays sharp.
      const way = 125 * place + Math.round(2 * normals[3 * i]) + 2 + 5 * (Math.round(2 * normals[3 * i + 1]) + 2) + 25 * (Math.round(2 * normals[3 * i + 2]) + 2)
      let c = corners.get(way)
      if (c === undefined) {
        corners.set(way, (c = P.length / 3))
        for (let k = 0; k < 3; k++) {
          P.push(positions[3 * place + k])
          N.push(normals[3 * i + k])
        }
      }
      of[i] = c
    }
    const I = []
    const same = (a, b) => P[3 * a] === P[3 * b] && P[3 * a + 1] === P[3 * b + 1] && P[3 * a + 2] === P[3 * b + 2]
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [of[indices[t]], of[indices[t + 1]], of[indices[t + 2]]]
      if (!same(a, b) && !same(b, c) && !same(c, a)) I.push(a, b, c)
    }
    if (I.length / 3 <= max) return { positions: P, normals: N, indices: I }
  }
}

/** The surface's area, mm². */
function areaOf({ positions: P, indices: I }) {
  let area = 0
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]]
    const [ux, uy, uz] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const [vx, vy, vz] = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return area
}

/**
 * The part and its readings packed for the view (see the top; copyview.js reads it): { bytes, about }, about =
 * { min, size, corners, triangles, segments, dMax, range }. mesh: as facemesh.js parseFaces gives it; readings: x, y, z
 * and d each, d positive where the scan stands outside the part, or null for a part shown plain. T: the tolerance.
 */
export function packCopy(mesh, readings, { T = 0.1, max = MAX_TRIANGLES, bytes: most = MAX_BYTES } = {}) {
  const P0 = mesh.positions
  const min = [Infinity, Infinity, Infinity]
  const top = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P0.length; i++) {
    min[i % 3] = Math.min(min[i % 3], P0[i])
    top[i % 3] = Math.max(top[i % 3], P0[i])
  }
  const size = top.map((v, k) => Math.max(v - min[k], 1e-3))
  const segments = mesh.edges.length / 6 <= MAX_SEGMENTS ? mesh.edges.length / 6 : 0
  let m = coarser(mesh, max)
  let grid = null
  let radius = 0
  if (readings?.length) {
    const area = areaOf(m)
    const spacing = Math.sqrt(area / (readings.length / 4))
    radius = 1.6 * spacing
    grid = readingGrid(readings, radius)
    m = finer(m, Math.max(2 * spacing, Math.sqrt((2.5 * area) / max)), max)
  }
  const corners = m.positions.length / 3
  const length = 12 * corners + 4 * m.indices.length + 12 * segments
  if (length > most && max > 2000) return packCopy(mesh, readings, { T, max: Math.floor(max * Math.max(0.3, Math.min(0.95, (0.97 * most) / length))), bytes: most })
  const d = new Float32Array(corners).fill(NaN)
  let dMax = 0
  if (grid)
    for (let i = 0; i < corners; i++) {
      d[i] = grid.at(m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2], radius)
      if (!Number.isNaN(d[i])) dMax = Math.max(dMax, Math.abs(d[i]))
    }
  dMax = Math.max(dMax, 1e-3)
  const out = Buffer.alloc(length)
  const at = (v, k) => Math.max(0, Math.min(65535, Math.round(((v - min[k]) / size[k]) * 65535)))
  let o = 0
  for (let i = 0; i < corners; i++, o += 12) {
    for (let k = 0; k < 3; k++) {
      out.writeUInt16LE(at(m.positions[3 * i + k], k), o + 2 * k)
      out.writeInt8(Math.max(-127, Math.min(127, Math.round(127 * m.normals[3 * i + k]) || 0)), o + 8 + k)
    }
    const read = !Number.isNaN(d[i])
    out.writeInt16LE(read ? Math.round((d[i] / dMax) * 32767) : 0, o + 6)
    out.writeInt8(read ? 127 : 0, o + 11)
  }
  for (const i of m.indices) o = out.writeUInt32LE(i, o)
  for (let i = 0; i < 6 * segments; i++) o = out.writeUInt16LE(at(mesh.edges[i], i % 3), o)
  const values = grid ? Float32Array.from({ length: readings.length / 4 }, (_, i) => readings[4 * i + 3]) : null
  return { bytes: out, about: { min, size, corners, triangles: m.indices.length / 3, segments, dMax, range: values ? defaultRange(values, T) : null } }
}

/** packCopy on a job's own files, in the worker (scanwork.js copyMeshApart): faces.bin, and the part's readings or null. */
export function copyMesh({ faces, readings, T }) {
  const f = fs.readFileSync(faces)
  const mesh = parseFaces(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength))
  return packCopy(mesh, readings ? packReadings(readDeviationPly(readings), { max: 600000, flip: true }) : null, { T })
}
