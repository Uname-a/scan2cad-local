// SPDX-License-Identifier: AGPL-3.0-only
// Triangles taken off a cleanup's mesh (STUDIO.md W11): the mesh's steps "Delete the selection" and "Keep only the
// selection". The step holds what was drawn on the mesh; the triangles are found again from that each time it is
// played (public/clean/meshpick.js, the code the page lights them by), on the mesh as the steps before it left it. The
// engine's own delete takes a surface by its vertices, only where all three of a triangle's are in it, and has no
// shape on screen: so the mesh's file is rewritten here without them, the rest of it byte for byte as it was, and the
// engine opens that. In a worker of its own: a mesh may have millions of triangles.

import fs from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { pickMesh, pickTriangles } from '../../public/clean/meshpick.js'

/** An STL's corners, nine numbers a triangle; binary, as the engine and this app write them. */
export function stlPositions(buf) {
  const n = buf.length >= 84 ? buf.readUInt32LE(80) : -1
  if (n < 0 || 84 + 50 * n !== buf.length) throw new Error('Triangles are taken off a binary STL.')
  const P = new Float32Array(9 * n)
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) P[9 * t + k] = buf.readFloatLE(96 + 50 * t + 4 * k)
  return P
}

/**
 * The rims taking triangles off a mesh leaves, gone: a byte a triangle, 1 taken: [{ edges, perimeter, centre, whole }].
 * whole: a hole that was not there at all; not whole, a rim the mesh had already, made larger by it. A rim the taking
 * did not touch is not among them. A rim that comes by a corner twice is one for each time round, as the engine counts
 * them: a hole whose rim pinches to a corner is two that touch there.
 */
export function newRims(mesh, gone) {
  const { of } = mesh.corners
  const P = mesh.positions
  let size = 1024
  while (size < 6 * mesh.count) size *= 2
  // Each edge by its two corners: how many triangles have it, how many of those stay, a corner it starts at in one of those.
  const table = new Int32Array(size).fill(-1)
  const lo = new Uint32Array(3 * mesh.count)
  const hi = new Uint32Array(3 * mesh.count)
  const all = new Uint8Array(3 * mesh.count)
  const left = new Uint8Array(3 * mesh.count)
  const from = new Uint32Array(3 * mesh.count)
  let edges = 0
  for (let t = 0; t < mesh.count; t++) {
    for (let k = 0; k < 3; k++) {
      const c = 3 * t + k
      const a = of[c]
      const b = of[3 * t + ((k + 1) % 3)]
      if (a === b) continue
      const l = Math.min(a, b)
      const h = Math.max(a, b)
      let s = Math.imul(l, 73856093) ^ Math.imul(h, 19349663)
      s = (s ^ (s >>> 15)) & (size - 1)
      let e = table[s]
      while (e >= 0 && !(lo[e] === l && hi[e] === h)) {
        s = (s + 1) & (size - 1)
        e = table[s]
      }
      if (e < 0) {
        e = edges++
        table[s] = e
        lo[e] = l
        hi[e] = h
      }
      if (all[e] < 255) all[e]++
      if (!gone[t]) {
        if (left[e] < 255) left[e]++
        from[e] = c
      }
    }
  }
  // The open edges, each from the corner it leaves in the triangle it is of.
  const out = new Map()
  const open = []
  for (let e = 0; e < edges; e++) {
    if (left[e] !== 1) continue
    const c = from[e]
    const to = c % 3 === 2 ? c - 2 : c + 1
    const edge = { a: c, to: of[to], fresh: all[e] > 1, used: false }
    open.push(edge)
    const at = out.get(of[c])
    if (at) at.push(edge)
    else out.set(of[c], [edge])
  }
  const rims = []
  const close = (loop) => {
    const rim = { edges: 0, perimeter: 0, centre: [0, 0, 0], whole: true }
    let any = false
    for (const e of loop) {
      rim.edges++
      if (e.fresh) any = true
      else rim.whole = false
      const b = e.a % 3 === 2 ? e.a - 2 : e.a + 1
      const l = Math.hypot(...[0, 1, 2].map((i) => P[3 * b + i] - P[3 * e.a + i]))
      rim.perimeter += l
      for (let i = 0; i < 3; i++) rim.centre[i] += (l * (P[3 * b + i] + P[3 * e.a + i])) / 2
    }
    if (!any) return
    rim.centre = rim.centre.map((v) => v / (rim.perimeter || 1))
    rims.push(rim)
  }
  for (const first of open) {
    if (first.used) continue
    // The way walked, and where on it each corner was left: back at one, the way since is a rim of its own.
    const way = []
    const seen = new Map()
    for (let e = first; e; e = out.get(e.to)?.find((x) => !x.used)) {
      e.used = true
      seen.set(of[e.a], way.length)
      way.push(e)
      const at = seen.get(e.to)
      if (at === undefined) continue
      const loop = way.splice(at)
      for (const x of loop) seen.delete(of[x.a])
      close(loop)
    }
    if (way.length) close(way)
  }
  return rims
}

/**
 * The triangles a selection takes, taken off a mesh's file (or, with keep, all the others): { before, removed, left,
 * rims (newRims, with rims asked) }. to is written only where some were taken; none left is refused.
 */
export function takeTriangles({ from, to, selection, keep = false, rims = false }) {
  const buf = fs.readFileSync(from)
  const mesh = pickMesh(stlPositions(buf))
  const gone = pickTriangles(mesh, selection)
  if (keep) for (let t = 0; t < mesh.count; t++) gone[t] ^= 1
  let removed = 0
  for (let t = 0; t < mesh.count; t++) if (gone[t]) removed++
  const left = mesh.count - removed
  if (!left) throw new Error(keep ? 'The selection has nothing of the mesh to keep.' : 'It would take away all of the mesh.')
  if (removed) {
    const out = Buffer.alloc(84 + 50 * left)
    buf.copy(out, 0, 0, 80)
    out.writeUInt32LE(left, 80)
    let o = 84
    for (let t = 0; t < mesh.count; t++) if (!gone[t]) o += buf.copy(out, o, 84 + 50 * t, 134 + 50 * t)
    fs.writeFileSync(to, out)
  }
  return { before: mesh.count, removed, left, rims: rims && removed ? newRims(mesh, gone) : [] }
}

/** takeTriangles in a worker; cancelling stops it. */
export function takeTrianglesApart(args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const cancelled = () => Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    if (signal?.aborted) return reject(cancelled())
    const w = new Worker(new URL(import.meta.url), { workerData: { takeTriangles: args } })
    const onAbort = () => {
      reject(cancelled())
      w.terminate()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    w.on('message', (m) => (m.error === undefined ? resolve(m.result) : reject(new Error(m.error))))
    w.once('error', reject)
    w.once('exit', (code) => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error(`The worker taking triangles off the mesh stopped before it finished (exit ${code})`))
    })
  })
}

if (!isMainThread && workerData?.takeTriangles) {
  try {
    parentPort.postMessage({ result: takeTriangles(workerData.takeTriangles) })
  } catch (err) {
    parentPort.postMessage({ error: err.message })
  }
}
