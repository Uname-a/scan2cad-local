// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Spikes taken off a mesh (CLEANUP.md K71), as Creality Scan and Shining's
// programs offer when meshing: a vertex standing out of the surface round it
// (or sunk into it) in a narrow cone, a stray point the mesher joined in, is
// put back among its neighbours. A real corner is not one: a box's corner
// has 270° of faces round it and a vertex here under 150°, and it stands out
// from the ring round it by more than one and a half of the ring's edges.
// A sharp tip finer than about 20° (half-angle) is taken as a spike too;
// scanners do not see one that fine.
import fs from 'node:fs'
import { writeMeshStl } from '../closecloud.js'

/** The faces round a vertex add up to less than this at it: a narrow cone. */
const ANGLE_SUM = (150 * Math.PI) / 180
/** And it stands this many of the ring's edges off the ring's middle. */
const STANDS_OUT = 1.5
/** Rounds: a spike of two vertices loses its tip in the first, the vertex under it in the second. */
const ROUNDS = 3

/**
 * An STL's corners joined into vertices, by their exact coordinates: { positions, triangles }. A table of its own
 * rather than a Map of strings, for meshes of millions of triangles.
 */
export function weldStl(buf) {
  const binary = buf.length >= 84 && 84 + 50 * buf.readUInt32LE(80) === buf.length
  if (!binary) throw new Error('Spikes are taken off a binary STL.')
  const n = buf.readUInt32LE(80)
  const corners = 3 * n
  let size = 1
  while (size < 2 * corners) size *= 2
  const table = new Int32Array(size).fill(-1)
  const bits = new Uint32Array(3 * corners)
  const pos = new Float32Array(3 * corners)
  const tri = new Uint32Array(corners)
  const f = new Float32Array(1)
  const u = new Uint32Array(f.buffer)
  let count = 0
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const o = 84 + 50 * t + 12 + 12 * k
      const x = buf.readFloatLE(o)
      const y = buf.readFloatLE(o + 4)
      const z = buf.readFloatLE(o + 8)
      f[0] = x
      const a = u[0]
      f[0] = y
      const b = u[0]
      f[0] = z
      const c = u[0]
      let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (size - 1)
      let v = table[h]
      while (v >= 0 && !(bits[3 * v] === a && bits[3 * v + 1] === b && bits[3 * v + 2] === c)) {
        h = (h + 1) & (size - 1)
        v = table[h]
      }
      if (v < 0) {
        v = count++
        table[h] = v
        bits[3 * v] = a
        bits[3 * v + 1] = b
        bits[3 * v + 2] = c
        pos[3 * v] = x
        pos[3 * v + 1] = y
        pos[3 * v + 2] = z
      }
      tri[3 * t + k] = v
    }
  }
  return { positions: pos.slice(0, 3 * count), triangles: tri }
}

/**
 * The spikes of a mesh put back among their neighbours, in place: { moved (vertices moved), largest (the furthest a
 * vertex moved, mm) }. positions: Float32Array, triangles: Uint32Array, three a face.
 */
export function despike({ positions: P, triangles: T }) {
  const nv = P.length / 3
  const nf = T.length / 3
  // The faces round each vertex.
  const start = new Uint32Array(nv + 1)
  for (let i = 0; i < T.length; i++) start[T[i] + 1]++
  for (let v = 0; v < nv; v++) start[v + 1] += start[v]
  const fill = start.slice(0, nv)
  const faces = new Uint32Array(T.length)
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) faces[fill[T[3 * f + k]]++] = f
  let moved = 0
  let largest = 0
  const seen = new Map()
  let check = null
  for (let round = 0; round < ROUNDS; round++) {
    const next = []
    const list = check ?? Array.from({ length: nv }, (_, v) => v)
    const moves = []
    for (const v of list) {
      const a = 3 * v
      const deg = start[v + 1] - start[v]
      if (deg < 3) continue
      let sum = 0
      let link = 0
      let mx = 0
      let my = 0
      let mz = 0
      // Interior only: each neighbour in exactly two of its faces (an edge of the mesh's own has one).
      seen.clear()
      for (let j = start[v]; j < start[v + 1]; j++) {
        const f = faces[j]
        let b = T[3 * f]
        let c = T[3 * f + 1]
        if (b === v) [b, c] = [T[3 * f + 1], T[3 * f + 2]]
        else if (c === v) [b, c] = [T[3 * f + 2], T[3 * f]]
        // b and c the face's other two corners, either way round.
        seen.set(b, (seen.get(b) ?? 0) + 1)
        seen.set(c, (seen.get(c) ?? 0) + 1)
        const ux = P[3 * b] - P[a]
        const uy = P[3 * b + 1] - P[a + 1]
        const uz = P[3 * b + 2] - P[a + 2]
        const wx = P[3 * c] - P[a]
        const wy = P[3 * c + 1] - P[a + 1]
        const wz = P[3 * c + 2] - P[a + 2]
        const lu = Math.hypot(ux, uy, uz)
        const lw = Math.hypot(wx, wy, wz)
        if (!(lu > 0 && lw > 0)) {
          sum = Infinity
          break
        }
        sum += Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy + uz * wz) / (lu * lw))))
        link += Math.hypot(P[3 * b] - P[3 * c], P[3 * b + 1] - P[3 * c + 1], P[3 * b + 2] - P[3 * c + 2])
        mx += P[3 * b] + P[3 * c]
        my += P[3 * b + 1] + P[3 * c + 1]
        mz += P[3 * b + 2] + P[3 * c + 2]
      }
      if (!(sum < ANGLE_SUM)) continue
      let interior = true
      for (const k of seen.values()) if (k !== 2) interior = false
      if (!interior) continue
      mx /= 2 * deg
      my /= 2 * deg
      mz /= 2 * deg
      link /= deg
      const d = Math.hypot(P[a] - mx, P[a + 1] - my, P[a + 2] - mz)
      if (d > STANDS_OUT * link) moves.push([v, mx, my, mz, d])
    }
    if (!moves.length) break
    for (const [v, x, y, z, d] of moves) {
      P[3 * v] = x
      P[3 * v + 1] = y
      P[3 * v + 2] = z
      moved++
      if (d > largest) largest = d
      // The next round looks again at the moved vertex's neighbours.
      for (let j = start[v]; j < start[v + 1]; j++) for (let k = 0; k < 3; k++) next.push(T[3 * faces[j] + k])
    }
    check = [...new Set(next)]
  }
  return { moved, largest: +largest.toFixed(3) }
}

/** The spikes taken off an STL, written to another: { moved, largest, vertices }. */
export function despikeStl(inFile, outFile) {
  const mesh = weldStl(fs.readFileSync(inFile))
  const did = despike(mesh)
  writeMeshStl(outFile, mesh)
  return { ...did, vertices: mesh.positions.length / 3 }
}
