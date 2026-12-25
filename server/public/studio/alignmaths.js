// SPDX-License-Identifier: AGPL-3.0-only
// The Align box without the page (PARITY.md X7): its three rows as
// align_datum takes them, what the engine's answer says of the origin, the pose
// that puts a mirror plane on the axes, and a straight edge as two points.

import { runOf } from './edgewalk.js'
import { back, placed, pointed } from './rigid.js'
import { cross, dot, unit } from './surfit.js'

/** The kinds of fitted element each row takes. */
export const TAKES = { face: ['plane'], line: ['line', 'cylinder', 'cone', 'plane'], zero: ['point', 'sphere', 'circle', 'plane', 'cylinder', 'cone', 'line'] }
/** How many points stand for one in each row. */
export const POINTS = { face: 3, line: 2, zero: 1 }
export const WAYS = ['z-', 'z+', 'y-', 'y+', 'x-', 'x+']

/** A row that holds enough: an element, all its points, or a flat region's plane. */
export const filled = (row, which) => row?.element !== undefined || row?.plane !== undefined || row?.points?.length === POINTS[which]
const slot = (row, which) => (row.element !== undefined ? { element: row.element } : row.plane ? { plane: row.plane } : which === 'zero' ? { point: row.points[0] } : { points: row.points })

/**
 * What align_datum is asked for the rows as they stand, or null: nothing filled, or a line with no face to lie by. rows:
 * { face, line, zero }, each null or { element } | { points } | { plane }, the first two with way ('z-', …).
 */
export function datumArgs({ face, line, zero }) {
  const [f, l, z] = [filled(face, 'face'), filled(line, 'line'), filled(zero, 'zero')]
  if (!f && !z) return null
  return {
    ...(f ? { primary: slot(face, 'face'), primaryAxis: face.way } : {}),
    ...(f && l ? { secondary: slot(line, 'line'), secondaryAxis: line.way } : {}),
    ...(z ? { origin: slot(zero, 'zero') } : {}),
  }
}

/** The ways left for the line: not along the axis the face looks along. */
export const waysLeft = (way) => WAYS.filter((w) => w[0] !== way?.[0])

/**
 * What align_datum is asked so that the scan's mirror plane { normal, at } is one of the coordinate planes: the axes as
 * Quick has them (move: from the scan as it lies to there, null where it moves nothing), the one nearest the plane's
 * normal turned onto it and the next squared to that, up kept as near up as it goes, the zero point put on the plane.
 * { axis: 0 to 2, args }.
 */
export function mirrorArgs({ normal, at }, move) {
  const home = move && back(move)
  const axes = [0, 1, 2].map((k) => pointed(home, [0, 1, 2].map((i) => (i === k ? 1 : 0))))
  const from = placed(home, [0, 0, 0])
  const axis = [1, 2].reduce((b, i) => (Math.abs(dot(axes[i], normal)) > Math.abs(dot(axes[b], normal)) + 1e-9 ? i : b), 0)
  const n = dot(axes[axis], normal) < 0 ? normal.map((v) => -v) : [...normal]
  const off = dot(from, n) - dot(at, n)
  const origin = from.map((v, i) => v - off * n[i])
  const next = axis === 2 ? 0 : 2
  const lean = dot(axes[next], n)
  const along = unit(axes[next].map((v, i) => v - lean * n[i]))
  return { axis, args: { primary: { plane: { origin, normal: n } }, primaryAxis: `${'xyz'[axis]}+`, secondary: { points: [origin, origin.map((v, i) => v + 100 * along[i])] }, secondaryAxis: `${'xyz'[next]}+`, origin: { point: origin } } }
}

/** Two points, 100 mm apart, along a line through a place: the way round that turns it least to run along way ('x+', …). */
function runAlong(at, dir, way) {
  const k = 'xyz'.indexOf(way[0])
  const d = dir[k] * (way[1] === '-' ? -1 : 1) < 0 ? dir.map((v) => -v) : dir
  return [at, at.map((v, i) => v + 100 * d[i])]
}
/** An edge of the part (its pieces, six numbers each) as two points along it, or null where it is no straight line. */
export function straightEdge(ends, way) {
  const { places, closed } = runOf({ faces: null, ends })
  if (closed || places.length < 2) return null
  const [a, b] = [places[0], places.at(-1)]
  const long = Math.hypot(...b.map((v, i) => v - a[i]))
  if (!(long > 1e-3)) return null
  const d = unit(b.map((v, i) => v - a[i]))
  const off = Math.max(...places.map((p) => Math.hypot(...cross(p.map((v, i) => v - a[i]), d))))
  return off > Math.max(0.005, 0.002 * long) ? null : runAlong(a, d, way)
}
/** The edge of the scan nearest a place on a flat region, where it meets another flat one (near: those beside it, { at, normal }): two points along it, or null. */
export function meetingEdge(flat, near, at, way) {
  let best = null
  for (const b of near) {
    const c = cross(flat.normal, b.normal)
    const s = Math.hypot(...c)
    if (s < Math.sin((10 * Math.PI) / 180)) continue
    const d = c.map((v) => v / s)
    // The way in the first face that leads to the other's plane.
    const to = cross(d, flat.normal)
    const on = at.map((v, i) => v - flat.normal[i] * (dot(at, flat.normal) - dot(flat.at, flat.normal)))
    const k = (dot(b.at, b.normal) - dot(on, b.normal)) / dot(to, b.normal)
    if (!best || Math.abs(k) < best.far) best = { far: Math.abs(k), at: on.map((v, i) => v + k * to[i]), d }
  }
  return best && runAlong(best.at, best.d, way)
}

/** What the answer says beyond the turn: [{ kind: 'held', set: 'Y', at: [x, y, z] } | { kind: 'middle', axes: 'X, Y' } | { kind: 'larger', offset, times }]. */
export function notesOf(json) {
  const names = (list) => (list ?? []).map((a) => a.toUpperCase()).join(', ')
  const out = []
  if (json?.origin?.note && json.origin.at) out.push({ kind: 'held', set: names(json.origin.set), at: json.origin.at })
  if (json?.centred?.length) out.push({ kind: 'middle', axes: names(json.centred) })
  if (json?.parallelFace) out.push({ kind: 'larger', offset: json.parallelFace.offset, times: json.parallelFace.times })
  return out
}

/** Units a file may be in that was read in mm, or the other way: how many mm each is. */
const SLIPS = { in: 25.4, cm: 10, m: 1000 }
/** Two sizes of a part so near a unit's ratio apart (a share of it) are taken for a unit read wrong. */
const SLIP_NEAR = 0.12
/**
 * Whether two sizes [x, y, z] of what should be one part are a unit apart: { unit, small: 'a' | 'b' }, the one read too
 * small, whose file may be in that unit; or null.
 */
export function unitSlip(a, b) {
  const ratio = Math.hypot(...a) / Math.hypot(...b)
  for (const [unit, mm] of Object.entries(SLIPS)) {
    if (Math.abs(ratio / mm - 1) < SLIP_NEAR) return { unit, small: 'b' }
    if (Math.abs(ratio * mm - 1) < SLIP_NEAR) return { unit, small: 'a' }
  }
  return null
}

/** Pairs left further apart than this, mm, and so many times as far as any other, are not one place clicked twice. */
const ODD_APART = 2
const ODD_TIMES = 5
/** Which of the pairs, by how far each is left apart once laid closely, was clicked wrong: its number from 0, or null. */
export function oddPair(apart) {
  const most = Math.max(...apart)
  const others = apart.filter((_, i) => i !== apart.indexOf(most))
  return apart.length > 2 && most > ODD_APART && most > ODD_TIMES * Math.max(...others) ? apart.indexOf(most) : null
}
