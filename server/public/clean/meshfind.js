// SPDX-License-Identifier: AGPL-3.0-only
// What the cleanup page's worker does for each selection (STUDIO.md W42), as plain functions: the one before it gone on
// from where it can be, what the plane hides left out, the triangles counted and their box measured.

import { eachOutside } from './meshtree.js'
import { pickAgain, pickTriangles } from './meshpick.js'

/**
 * A selection sent over again, its parts the very objects of the one before where they say the same: a message copies
 * everything, and pickAgain knows the parts it has counted by their being the same ones.
 */
export function sameParts(sel, was) {
  const had = new Map()
  const learn = (s) => {
    had.set(JSON.stringify(s), s)
    for (const p of s.of ? [s.of] : (s.parts ?? [])) had.set(JSON.stringify(p), p)
  }
  if (was) learn(was)
  const put = (s) => {
    const same = had.get(JSON.stringify(s))
    if (same) return same
    if (s.of) return { ...s, of: put(s.of) }
    return s.parts ? { ...s, parts: s.parts.map(put) } : s
  }
  return put(sel)
}

/**
 * The triangles a selection takes: { sel, mask, shown: the mask less what the plane hides, count, size: { min, max,
 * size } or null }, the last two of what is shown. was: what this gave last, or null.
 */
export function selectOn(mesh, sel, hidden, was) {
  const now = sameParts(sel, was?.sel)
  const mask = pickAgain(mesh, now, was)
  let shown = mask
  if (hidden) {
    shown = pickTriangles(mesh, { kind: 'all', shown: hidden })
    for (let t = 0; t < shown.length; t++) shown[t] &= mask[t]
  }
  return { sel: now, mask, shown, ...boxOf(mesh, shown) }
}

/** How many triangles a mask has, and the box round them. */
export function boxOf(mesh, mask) {
  const P = mesh.positions
  let count = 0
  for (let t = 0; t < mask.length; t++) count += mask[t]
  if (!count) return { count, size: null }
  // Least and most of each axis, widened by a triangle.
  const box = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])
  const widen = (t) => {
    if (!mask[t]) return
    for (let o = 9 * t; o < 9 * t + 9; o += 3) {
      for (let a = 0; a < 3; a++) {
        const v = P[o + a]
        if (v < box[a]) box[a] = v
        if (v > box[a + 3]) box[a + 3] = v
      }
    }
  }
  // Through the tree only what still reaches out of the box is looked at.
  if (mesh.tree) eachOutside(mesh.tree, box, widen)
  else for (let t = 0; t < mask.length; t++) widen(t)
  const min = [...box.subarray(0, 3)]
  const max = [...box.subarray(3)]
  return { count, size: { min, max, size: max.map((v, a) => v - min[a]) } }
}

/** The corners of a mask's triangles, or of an even share of them where there are more than `most`: a plane needs no more. */
export function someOf(mesh, mask, count, most = 200_000) {
  const step = Math.max(1, Math.ceil(count / most))
  const out = new Float32Array(9 * Math.ceil(count / step))
  let k = 0
  let o = 0
  for (let t = 0; t < mask.length; t++) {
    if (!mask[t] || k++ % step) continue
    out.set(mesh.positions.subarray(9 * t, 9 * t + 9), o)
    o += 9
  }
  return out
}
