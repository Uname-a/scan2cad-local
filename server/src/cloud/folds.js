// SPDX-License-Identifier: AGPL-3.0-only
// What a hollow leaves of a cavity with no inside (CLEANUP.md K90). The engine draws a cavity's wall on a grid and
// makes it lighter; where the cavity is thinner than a cell its two sides come to lie on each other, as two triangles
// on the same three corners that face opposite ways. They hold nothing between them, and a slicer sees walls that
// touch: on the cap hollowed to 1.2 mm there were 456 such pairs, and 857 edges with more than two triangles, 348
// without the pairs. Taken out together, the mesh is as closed as it was and its volume is the same.

import fs from 'node:fs'
import { pickMesh } from '../../public/clean/meshpick.js'
import { stlPositions } from './triangles.js'

/** The triangles, by number and in order, that lie on another of the same corners facing the other way, pair by pair. */
export function foldedPairs(positions) {
  const { count, corners } = pickMesh(positions)
  const { of } = corners
  // Those with the same lowest corner that wait for their other side.
  const waiting = new Map()
  const out = []
  for (let t = 0; t < count; t++) {
    const v = [of[3 * t], of[3 * t + 1], of[3 * t + 2]]
    const least = v.indexOf(Math.min(...v))
    const [a, b, c] = [v[least], v[(least + 1) % 3], v[(least + 2) % 3]]
    if (a === b || b === c || a === c) continue
    const others = waiting.get(a)
    const i = others?.findIndex((o) => o.b === c && o.c === b) ?? -1
    if (i >= 0) out.push(t, others.splice(i, 1)[0].t)
    else if (others) others.push({ t, b, c })
    else waiting.set(a, [{ t, b, c }])
  }
  return out.sort((x, y) => x - y)
}

/** A binary STL without them: { changed }, how many triangles went; to is written only where some did. */
export function dropFoldsStl(from, to) {
  const buf = fs.readFileSync(from)
  const gone = foldedPairs(stlPositions(buf))
  if (!gone.length) return { changed: 0 }
  const n = buf.readUInt32LE(80)
  const out = Buffer.alloc(84 + 50 * (n - gone.length))
  buf.copy(out, 0, 0, 80)
  out.writeUInt32LE(n - gone.length, 80)
  let at = 84
  let next = 0
  for (let t = 0; t < n; t++) {
    if (gone[next] === t) {
      next++
      continue
    }
    buf.copy(out, at, 84 + 50 * t, 134 + 50 * t)
    at += 50
  }
  fs.writeFileSync(to, out)
  return { changed: gone.length }
}
