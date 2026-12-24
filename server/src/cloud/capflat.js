// SPDX-License-Identifier: AGPL-3.0-only
// The flat face a mesh's cut is closed with, drawn over with better triangles (STUDIO.md W69). The engine closes the
// cut from corner to corner of its rim, and where many of those lie in a line it leaves triangles of no area: 35 to 193
// of them on a mesh of 85,732 (of the Revo scan helle2), which Mesh Doctor then counts as faults. Its own repair mends
// most, but not all, and here and there leaves two triangles on the same three corners instead. In a flat face there
// is a sure way: two triangles that share an edge are the halves of a four-sided piece, and can as well be halved the
// other way. Each pair is, for as long as that makes the thinner of the two less thin: no corner is moved or added, the
// rim and the face's area stay as they are, and nothing off the face is touched.

import fs from 'node:fs'
import { pickMesh } from '../../public/clean/meshpick.js'
import { stlPositions } from './triangles.js'

/**
 * The mesh's triangles that lie in a plane ({ point, normal }), halved the other way where that is better, in positions
 * (nine numbers a triangle) themselves: the numbers of the triangles changed.
 */
export function evenFlat(positions, { point, normal }) {
  const mesh = pickMesh(positions)
  const P = positions
  const l = Math.hypot(...normal)
  const n = normal.map((v) => v / l)
  let largest = 0
  for (let i = 0; i < P.length; i++) largest = Math.max(largest, Math.abs(P[i]))
  // Corners are held as 32-bit numbers: that much off the plane is on it.
  const tol = Math.max(largest * 1e-6, 1e-6)
  const { of } = mesh.corners
  const at = new Map()
  const tris = []
  const number = []
  for (let t = 0; t < mesh.count; t++) {
    let on = true
    for (let k = 0; k < 3 && on; k++) {
      const o = 9 * t + 3 * k
      on = Math.abs((P[o] - point[0]) * n[0] + (P[o + 1] - point[1]) * n[1] + (P[o + 2] - point[2]) * n[2]) <= tol
    }
    if (!on) continue
    for (let k = 0; k < 3; k++) at.set(of[3 * t + k], [P[9 * t + 3 * k], P[9 * t + 3 * k + 1], P[9 * t + 3 * k + 2]])
    tris.push([of[3 * t], of[3 * t + 1], of[3 * t + 2]])
    number.push(t)
  }
  /** Twice a triangle's area, over the plane's normal: under 0 where it faces the other way. */
  const area = (a, b, c) => {
    const [p, q, r] = [at.get(a), at.get(b), at.get(c)]
    const [ux, uy, uz, vx, vy, vz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2], r[0] - p[0], r[1] - p[1], r[2] - p[2]]
    return (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2]
  }
  const apart = (a, b) => Math.hypot(...[0, 1, 2].map((k) => at.get(a)[k] - at.get(b)[k]))
  const way = Math.sign(tris.reduce((s, x) => s + area(...x), 0)) || 1
  /** How thick a triangle is: its height over its longest side; 0 or under where it is folded over. */
  const thick = (a, b, c) => (way * area(a, b, c)) / (Math.max(apart(a, b), apart(b, c), apart(c, a)) || 1)
  // Each edge as a triangle walks it: that triangle. One walked twice the same way is not a flat face's: left alone.
  const key = (a, b) => `${a},${b}`
  const walks = new Map()
  const twice = new Set()
  tris.forEach(([a, b, c], i) => {
    for (const e of [key(a, b), key(b, c), key(c, a)]) {
      if (walks.has(e)) twice.add(e)
      walks.set(e, i)
    }
  })
  const changed = new Set()
  const todo = [...walks.keys()]
  // Each change makes the thinner of a pair thicker, so it ends; the limit is for numbers so near that they do not say.
  for (let left = 200 * tris.length; todo.length && left > 0; left--) {
    const e = todo.pop()
    const i = walks.get(e)
    if (i === undefined) continue
    const [a, b] = e.split(',').map(Number)
    const j = walks.get(key(b, a))
    if (j === undefined || i === j || twice.has(e) || twice.has(key(b, a))) continue
    const c = tris[i].find((v) => v !== a && v !== b)
    const d = tris[j].find((v) => v !== a && v !== b)
    if (c === undefined || d === undefined || c === d || walks.has(key(c, d)) || walks.has(key(d, c))) continue
    const now = Math.min(thick(a, b, c), thick(b, a, d))
    const then = Math.min(thick(a, d, c), thick(d, b, c))
    if (!(then > now + tol / 100)) continue
    tris[i] = [a, d, c]
    tris[j] = [d, b, c]
    walks.delete(e)
    walks.delete(key(b, a))
    for (const [x, y, k] of [[a, d, i], [d, c, i], [c, a, i], [d, b, j], [b, c, j], [c, d, j]]) walks.set(key(x, y), k)
    todo.push(key(a, d), key(c, a), key(d, b), key(b, c))
    changed.add(i).add(j)
  }
  const out = []
  for (const i of changed) {
    tris[i].forEach((v, k) => P.set(at.get(v), 9 * number[i] + 3 * k))
    out.push(number[i])
  }
  return out
}

/** evenFlat on a binary STL: { changed }, how many triangles are other ones now; to is written only where some are. */
export function evenFlatStl(from, to, plane) {
  const buf = fs.readFileSync(from)
  const P = stlPositions(buf)
  const changed = evenFlat(P, plane)
  for (const t of changed) for (let k = 0; k < 9; k++) buf.writeFloatLE(P[9 * t + k], 96 + 50 * t + 4 * k)
  if (changed.length) fs.writeFileSync(to, buf)
  return { changed: changed.length }
}
