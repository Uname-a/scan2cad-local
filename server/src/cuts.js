// SPDX-License-Identifier: AGPL-3.0-only
// Sizes on a cut through the part (CAPTURE.md Y51): the CAD part's faces cut
// square to X, Y or Z are lines and arcs on a sheet, and the scan beside the
// cut is read against those: distances and thicknesses, angles, the radius of
// a corner or an arc, the diameter of a hole. A line here is a flat face with
// no tilt out of the sheet, an arc a round one whose axis stands square to it
// (featurefit.js: an element with cut), so that a size on a cut is weighed,
// given its ± and set by datums as any other. A cut keeps its place on the CAD
// part, not its share of the scan's height: a plan cuts every part there.

import { PLANES } from './sections.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const unit = (v) => scale(v, 1 / (Math.hypot(...v) || 1))

/** How far a wall may lean from square to the cut, and a round one's axis, degrees: past it, where the scan lies along the cut's own way would tell on the size. */
const WALL_LEAN = Math.cos((10 * Math.PI) / 180)
const AXIS_LEAN = Math.cos((0.5 * Math.PI) / 180)
/** How far to each side of the cut the scan is read, mm: the least of these that has points enough. */
export const DEPTHS = [0.25, 0.5, 1, 2]
export const ENOUGH = 80

/** A cut as kept, { plane: 'XY' | 'XZ' | 'YZ', offset (mm on the CAD part) }, or null where it is not one. */
export function cutIn(x) {
  const offset = Number(x?.offset)
  return Object.hasOwn(PLANES, x?.plane) && x.offset !== null && x.offset !== '' && Number.isFinite(offset) && Math.abs(offset) < 1e5 ? { plane: x.plane, offset: Number(offset.toFixed(4)) } : null
}
export const wayOf = (cut) => [0, 1, 2].map((i) => (i === PLANES[cut.plane].axis ? 1 : 0))
/** "XZ at y = 12.5": where a cut is, as the tables and the CSVs name it. */
export const cutName = (cut, num = String) => `${cut.plane} at ${'xyz'[PLANES[cut.plane].axis]} = ${num(cut.offset)}`

/** What the cut makes of a corner-to-corner list of triangles: the pieces of its line, [[a, b]]. */
export function piecesOf(triangles, cut) {
  const { axis } = PLANES[cut.plane]
  const out = []
  for (const t of triangles) {
    // A corner on the cut itself is taken to lie just above it: each triangle gives one piece or none.
    const up = t.map((p) => p[axis] >= cut.offset)
    if (up[0] === up[1] && up[1] === up[2]) continue
    const ends = []
    for (let i = 0; i < 3; i++) {
      const [a, b] = [t[i], t[(i + 1) % 3]]
      if (up[i] === up[(i + 1) % 3]) continue
      const f = (cut.offset - a[axis]) / (b[axis] - a[axis])
      ends.push(add(a, scale(sub(b, a), f)))
    }
    if (Math.hypot(...sub(ends[1], ends[0])) > 1e-6) out.push(ends)
  }
  return out
}
export const lengthOf = (pieces) => pieces.reduce((s, [a, b]) => s + Math.hypot(...sub(b, a)), 0)

/**
 * An element of the CAD part (measured.js elementOf) as the cut makes it: a line { kind: 'plane', cut } or an arc
 * { kind: 'cylinder', cut, sweep (radians, by the length of pieces) }, or { why }: 'cut-apart' (it is not cut there),
 * 'cut-lean' (it does not stand square to the cut), 'cut-kind'.
 */
export function cutElement(el, cut, pieces) {
  if (!pieces.length) return { why: 'cut-apart' }
  const N = wayOf(cut)
  const total = lengthOf(pieces)
  const mid = scale(pieces.reduce((s, [a, b]) => add(s, scale(add(a, b), Math.hypot(...sub(b, a)) / 2)), [0, 0, 0]), 1 / total)
  if (el.kind === 'plane') {
    const flat = sub(el.n, scale(N, dot(el.n, N)))
    const c = Math.hypot(...flat)
    if (c < WALL_LEAN) return { why: 'cut-lean' }
    const n = scale(flat, 1 / c)
    return { kind: 'plane', cut: N, n, at: mid, lean: dot(el.n, N) / c }
  }
  if (el.kind !== 'cylinder' && el.kind !== 'cone') return { why: 'cut-kind' }
  const up = dot(el.axis, N)
  const slope = (el.slope ?? 0) * Math.sign(up)
  if (Math.abs(up) < AXIS_LEAN || 1 / Math.hypot(1, slope) < WALL_LEAN) return { why: 'cut-lean' }
  const z = (cut.offset - dot(el.at, N)) / up
  const radius = el.radius + (el.slope ?? 0) * z
  return { kind: 'cylinder', cut: N, axis: N, at: add(el.at, scale(el.axis, z)), radius, side: el.side, lean: -slope, sweep: total / radius }
}

/** A place beside the cut brought onto it along the face as drawn: what is left is how far it is off the line or arc. */
export function ontoCut(el, cut, p) {
  const z = dot(p, el.cut) - cut.offset
  const flat = add(p, scale(el.cut, -z))
  if (!el.lean) return flat
  if (el.kind === 'plane') return add(flat, scale(el.n, z * el.lean))
  const r = sub(flat, el.at)
  return add(flat, scale(unit(r), z * el.lean))
}

/** Pieces of a cut: { keep(p), whether a place is farther than margin from their open ends; seen(points), the share of them with one beside it, 0 to 100 }. */
export function alongCut(pieces, margin) {
  const total = lengthOf(pieces)
  const step = Math.max(0.05, Math.min(0.5, total / 40))
  // Its open ends: where the face meets the next one, broken or rounded as made.
  const count = new Map()
  const key = (p) => p.map((v) => Math.round(v * 1e3)).join()
  for (const e of pieces.flat()) count.set(key(e), [...(count.get(key(e)) ?? []), e])
  const ends = [...count.values()].filter((l) => l.length === 1).map(([e]) => e)
  return {
    keep: (p) => ends.every((e) => Math.hypot(...sub(p, e)) > margin),
    seen(points) {
      if (!points.length || !total) return 0
      const reach = Math.max(1, 2 * step)
      const cells = new Set(points.map((p) => p.map((v) => Math.floor(v / reach)).join()))
      let [all, hit] = [0, 0]
      for (const [a, b] of pieces) {
        const n = Math.max(1, Math.ceil(Math.hypot(...sub(b, a)) / step))
        const w = Math.hypot(...sub(b, a)) / n
        for (let i = 0; i < n; i++) {
          const c = add(a, scale(sub(b, a), (i + 0.5) / n)).map((v) => Math.floor(v / reach))
          all += w
          let on = false
          for (let x = -1; x <= 1 && !on; x++) for (let y = -1; y <= 1 && !on; y++) for (let z = -1; z <= 1 && !on; z++) on = cells.has([c[0] + x, c[1] + y, c[2] + z].join())
          if (on) hit += w
        }
      }
      return Number(((100 * hit) / all).toFixed(1))
    },
  }
}
