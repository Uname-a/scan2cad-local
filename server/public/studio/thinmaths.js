// SPDX-License-Identifier: AGPL-3.0-only
// A wall along the line of a sketch (PARITY.md X19: a rib, a thin extrude),
// which the engine makes: the lines and arcs of a sketch strung into chains,
// the band a wall takes up beside each for the view, and how far a chain's ends
// go on to the part, and whether they still are in it. Plain functions in the
// sketch's own millimetres, for the window and the service (server looseends.js).

import { curvePoints } from '../sketchmath.js'

const near = (p, q, off = 0.01) => Math.hypot(p[0] - q[0], p[1] - q[1]) < off
const plus = (p, d, s) => [p[0] + s * d[0], p[1] + s * d[1]]
const left = (d) => [-d[1], d[0]]
const on = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
/** A piece's end and its direction there, going from a to b: end 0 or 1. */
export function endOf(p, end) {
  if (p.kind === 'line') {
    const l = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])
    return { at: end ? p.b : p.a, dir: [(p.b[0] - p.a[0]) / l, (p.b[1] - p.a[1]) / l] }
  }
  const a = p.start + (end ? p.sweep : 0)
  const s = Math.sign(p.sweep)
  return { at: on(p.c, p.r, a), dir: [-s * Math.sin(a), s * Math.cos(a)] }
}
const back = (p) => (p.kind === 'line' ? { ...p, a: p.b, b: p.a } : { ...p, start: p.start + p.sweep, sweep: -p.sweep })

/**
 * The chains of a sketch's lines, arcs and circles, construction left out: [{ pieces, closed }]. Where three meet, each goes
 * its own way. curves: how many curves through points there are, which stand by themselves.
 */
export function chainsOf(entities) {
  const drawn = entities.filter((e) => !e.construction)
  const chains = drawn.filter((e) => e.kind === 'circle').map((e) => ({ pieces: [{ kind: 'arc', c: e.c, r: e.r, start: 0, sweep: 2 * Math.PI }], closed: true }))
  const rest = drawn.filter((e) => (e.kind === 'line' && !near(e.a, e.b)) || e.kind === 'arc')
  const ends = rest.flatMap((p) => [endOf(p, 0).at, endOf(p, 1).at])
  const lone = (at) => ends.filter((q) => near(q, at)).length === 2
  const left = new Set(rest)
  /** The piece that goes on from a place, turned to begin there. */
  const next = (at) => {
    if (!lone(at)) return null
    for (const p of left) for (const end of [0, 1]) if (near(endOf(p, end).at, at)) return left.delete(p), end ? back(p) : p
    return null
  }
  while (left.size) {
    const [first] = left
    left.delete(first)
    const pieces = [first]
    for (let p; (p = next(endOf(pieces.at(-1), 1).at)); ) pieces.push(p)
    for (let p; (p = next(endOf(pieces[0], 0).at)); ) pieces.unshift(back(p))
    chains.push({ pieces, closed: pieces.length > 1 && near(endOf(pieces[0], 0).at, endOf(pieces.at(-1), 1).at) })
  }
  return { chains, curves: drawn.filter((e) => e.kind === 'spline').length }
}

/** Whether a place lies on a piece, ends and middle: [u, v], mm. */
function onPiece(at, e) {
  const along = (p, q, off) => {
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
    const s = Math.min(1, Math.max(0, ((at[0] - p[0]) * dx + (at[1] - p[1]) * dy) / (dx * dx + dy * dy || 1)))
    return near(at, [p[0] + s * dx, p[1] + s * dy], off)
  }
  if (e.kind === 'line') return along(e.a, e.b)
  if (e.kind === 'spline') return e.pts?.length > 1 && curvePoints(e.pts, e.closed).some((p, i, all) => i > 0 && along(all[i - 1], p, 0.05))
  if (e.kind !== 'arc' && e.kind !== 'circle') return false
  if (Math.abs(Math.hypot(at[0] - e.c[0], at[1] - e.c[1]) - e.r) > 0.01) return false
  if (e.kind === 'circle' || near(endOf(e, 0).at, at) || near(endOf(e, 1).at, at)) return true
  const turn = (Math.atan2(at[1] - e.c[1], at[0] - e.c[0]) - e.start) * Math.sign(e.sweep)
  return ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) <= Math.abs(e.sweep)
}
/** Whether a line's end is the sketch's too, not on another of its pieces: the foot of a T, or where a curve goes on, ends nothing. */
const ended = (at, piece, entities) => !entities.some((e) => e !== piece && !e.construction && onPiece(at, e))

/** The two ends of each open chain, those that lie on another piece left out: { at, dir (out of the line), left (the line's own way there), piece (the sketch's), end: 'a' | 'b' }. */
export function endsOf(entities) {
  const drawn = entities.filter((e) => !e.construction && (e.kind === 'line' || e.kind === 'arc'))
  return chainsOf(entities).chains.filter((c) => !c.closed).flatMap((c) => [0, 1].map((last) => {
    const { at, dir } = endOf(last ? c.pieces.at(-1) : c.pieces[0], last)
    const piece = drawn.find((e) => near(endOf(e, 0).at, at) || near(endOf(e, 1).at, at))
    return { at, dir: last ? dir : dir.map((x) => -x), left: dir, piece, end: near(endOf(piece, 0).at, at) ? 'a' : 'b' }
  })).filter((e) => ended(e.at, e.piece, entities))
}
/** The ends of its open curves through points, as endsOf has them, without the piece's end: a straight line on from one is not held to it. */
export const curveEndsOf = (entities) => entities.filter((e) => e.kind === 'spline' && !e.construction && !e.closed && e.pts?.length > 1).flatMap((piece) => {
  const run = curvePoints(piece.pts, false)
  return [[run[1], run[0]], [run.at(-2), run.at(-1)]].map(([p, at], last) => {
    const l = Math.hypot(at[0] - p[0], at[1] - p[1])
    const dir = [(at[0] - p[0]) / l, (at[1] - p[1]) / l]
    return { at, dir, left: last ? dir : dir.map((x) => -x), piece }
  })
}).filter((e) => ended(e.at, e.piece, entities))

/**
 * The pieces that carry a sketch's lines on to the part (thinends.js), by their numbers: a line at an open end that goes straight
 * on from the piece before it and is held to it there. Drawn so by hand it is no other: the wall is the same with it and without.
 * Each is { id, on, at }: the piece it goes on from, and that one's end ('a' | 'b').
 */
export function tailsOf({ entities, constraints = [] }) {
  const out = []
  let left = entities
  for (let more = true; more; ) {
    more = false
    for (const { piece, end } of endsOf(left)) {
      if (piece.kind !== 'line') continue
      const inner = endOf(piece, end === 'a' ? 1 : 0)
      const before = left.find((e) => e !== piece && !e.construction && (e.kind === 'line' || e.kind === 'arc') && [0, 1].some((k) => near(endOf(e, k).at, inner.at)))
      if (!before) continue
      const at = near(endOf(before, 0).at, inner.at) ? 0 : 1
      const [out1, out2] = [endOf(before, at).dir.map((x) => (at ? x : -x)), inner.dir.map((x) => (end === 'a' ? -x : x))]
      // The newer piece is the one held (thinends.js piecesOn): of two in one line, only that says which was drawn first.
      const held = (c) => (c.kind === 'parallel' || c.kind === 'tangent') && c.a === piece.id && c.b === before.id
      if (out1[0] * out2[0] + out1[1] * out2[1] < 0.99999 || !constraints.some(held)) continue
      out.push({ id: piece.id, on: before.id, at: at ? 'b' : 'a' })
      left = left.filter((e) => e !== piece)
      more = true
      break
    }
  }
  return out
}

/** Those of them that carry on one end of what is left without any: { piece, end } as endsOf has it. */
export function tailsAt(tails, { piece, end }) {
  const out = []
  for (let at = tails.find((x) => x.on === piece.id && x.at === end); at; at = tails.find((x) => x.on === at.id)) {
    if (out.includes(at.id)) break
    out.push(at.id)
  }
  return out
}

/** So far inside a wall's end the rays begin that look whether the part goes on there, mm, and no nearer to its sides than this. */
const INSIDE = 0.3
const EDGE = 0.02
/** Rays out through the ends of a wall that stands, its foot and half way up, from just inside: { rays: [{ from, dir }], ends: how many ends }. frame: its sketch's; only: through the ends of these pieces alone. */
export function endRays({ thin, extent, draftDeg = 0 }, { frame, entities }, only = null) {
  const { origin, basisU, basisV, normal } = frame
  const [from, to] = extent?.kind === 'distance' ? [extent.from ?? 0, extent.to ?? 0] : [0, extent?.reverse ? -1 : 1]
  const heights = [0.05, ...(extent?.kind === 'distance' && Math.abs(to - from) > 1 ? [Math.abs(to - from) / 2] : [])]
  const lean = Math.tan((draftDeg * Math.PI) / 180)
  const [one, two] = sidesOf(thin.thickness, thin.side ?? 'both')
  const ends = endsOf(entities).filter((e) => !only || only.includes(e.piece.id))
  const rays = ends.flatMap(({ at, dir, left }) => heights.flatMap((h) => [one - EDGE - h * lean, two + EDGE + h * lean, (one + two) / 2].map((w) => {
    const [u, v] = [at[0] - w * left[1] - (INSIDE + h * lean) * dir[0], at[1] + w * left[0] - (INSIDE + h * lean) * dir[1]]
    const up = from + Math.sign(to - from) * h
    return { from: origin.map((x, k) => x + u * basisU[k] + v * basisV[k] + up * normal[k]), dir: basisU.map((x, k) => dir[0] * x + dir[1] * basisV[k]) }
  })))
  return { rays, ends: ends.length }
}
/** How many of those ends the part does not go on from, by what the rays met: out of it where the wall ends. */
export function freeEnds(hits, ends) {
  const each = hits.length / Math.max(1, ends)
  return Array.from({ length: ends }, (_, i) => hits.slice(i * each, (i + 1) * each)).filter((list) => list.some((h) => h[0] && h[0].way !== 'enter' && h[0].t <= INSIDE + 0.05)).length
}

/** The sides of a thickness, [to the left, to the right] of the line. */
export const sidesOf = (thick, side) => (side === 'both' ? [thick / 2, -thick / 2] : side === 'left' ? [thick, 0] : [0, -thick])

/** The lines of a sketch as places in order, the pieces of a chain in one run, a curve through points in its own: [{ run: [[u, v], …], closed }]. */
export function runsOf(entities) {
  const along = (p) => {
    if (p.kind === 'line') return [p.a]
    const n = Math.max(2, Math.ceil(Math.abs(p.sweep) / 0.13))
    return Array.from({ length: n }, (_, i) => on(p.c, p.r, p.start + (i / n) * p.sweep))
  }
  const { chains } = chainsOf(entities)
  const curves = entities.filter((e) => e.kind === 'spline' && !e.construction && e.pts?.length > 1)
  return [...chains.map(({ pieces, closed }) => ({ run: [...pieces.flatMap(along), endOf(pieces.at(-1), 1).at], closed })), ...curves.map((e) => ({ run: curvePoints(e.pts, e.closed), closed: Boolean(e.closed) }))]
}

/** A run moved to its left by so many mm (less than 0: to its right), its corners sharp, but for one that all but turns back on itself. */
export function movedBy({ run, closed }, by) {
  const list = run.filter((p, i) => !i || !near(p, run[i - 1], 1e-6))
  const ways = list.slice(1).map((q, i) => endOf({ kind: 'line', a: list[i], b: q }, 0).dir)
  return list.map((p, i) => {
    const before = ways[i - 1] ?? (closed ? ways.at(-1) : ways[0])
    const after = ways[i] ?? (closed ? ways[0] : ways.at(-1))
    const n = left([(before[0] + after[0]) / 2, (before[1] + after[1]) / 2])
    const long = n[0] * n[0] + n[1] * n[1]
    return long > 0.05 ? plus(p, n, by / long) : plus(p, left(before), by)
  })
}

/**
 * How far an end goes on until all its breadth is in the part, mm, off what rays along it met, each its hits [{ t, way }] in order;
 * 0 where it is in the part already, null where some of it meets nothing. into: how much farther, for the two to be one, but no more than half through the wall it met.
 */
export function reachOf(rays, into) {
  const firsts = rays.map((hits) => hits.find((h) => h.t > 1e-6))
  if (firsts.every((h) => h && h.way !== 'enter')) return 0
  if (firsts.some((h) => !h)) return null
  const t = Math.max(...firsts.map((h) => (h.way === 'enter' ? h.t : 0)))
  // Not out at the other side.
  const out = Math.min(...rays.map((hits) => hits.find((h) => h.way !== 'enter' && h.t > t)?.t ?? Infinity))
  return t + Math.min(into, (out - t) / 2)
}
