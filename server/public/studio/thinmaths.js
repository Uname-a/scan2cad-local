// SPDX-License-Identifier: AGPL-3.0-only
// A wall along an open line of a sketch (PARITY.md X19: a rib, a thin
// extrude): the lines and arcs of a sketch strung into chains, each chain's
// outline at a thickness, and how far its ends go on to the part. Plain
// functions in the sketch's own millimetres: thinform.js asks, and the tests.

const near = (p, q, off = 0.01) => Math.hypot(p[0] - q[0], p[1] - q[1]) < off
const plus = (p, d, s) => [p[0] + s * d[0], p[1] + s * d[1]]
const left = (d) => [-d[1], d[0]]
const on = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
/** What cannot be walled, by a word thinform.js has the sentence for. */
export class NoWall extends Error {}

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
 * its own way. curves: how many curves through points there are, which take no wall.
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

/** The chain gone on straight past its ends by so many mm: [at its beginning, at its end]. */
export function longer({ pieces, closed }, [first, last]) {
  if (closed) return { pieces, closed }
  const out = [...pieces]
  if (last > 0) {
    const { at, dir } = endOf(out.at(-1), 1)
    if (out.at(-1).kind === 'line') out[out.length - 1] = { ...out.at(-1), b: plus(at, dir, last) }
    else out.push({ kind: 'line', a: at, b: plus(at, dir, last) })
  }
  if (first > 0) {
    const { at, dir } = endOf(out[0], 0)
    if (out[0].kind === 'line') out[0] = { ...out[0], a: plus(at, dir, -first) }
    else out.unshift({ kind: 'line', a: plus(at, dir, -first), b: at })
  }
  return { pieces: out, closed }
}

/** Where the carriers of two pieces cross: line and line, line and circle, circle and circle. */
function crossings(p, q) {
  if (p.kind !== 'line' && q.kind === 'line') return crossings(q, p)
  if (p.kind === 'line' && q.kind === 'line') {
    const [d, e] = [endOf(p, 0).dir, endOf(q, 0).dir]
    const x = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(x) < 1e-9) return []
    return [plus(p.a, d, ((q.a[0] - p.a[0]) * e[1] - (q.a[1] - p.a[1]) * e[0]) / x)]
  }
  if (p.kind === 'line') {
    const { dir: d } = endOf(p, 0)
    const t = (q.c[0] - p.a[0]) * d[0] + (q.c[1] - p.a[1]) * d[1]
    const foot = plus(p.a, d, t)
    const h = q.r ** 2 - (foot[0] - q.c[0]) ** 2 - (foot[1] - q.c[1]) ** 2
    return h < 0 ? [] : [plus(foot, d, Math.sqrt(h)), plus(foot, d, -Math.sqrt(h))]
  }
  const l = Math.hypot(q.c[0] - p.c[0], q.c[1] - p.c[1])
  if (l < 1e-9) return []
  const d = [(q.c[0] - p.c[0]) / l, (q.c[1] - p.c[1]) / l]
  const t = (l * l + p.r ** 2 - q.r ** 2) / (2 * l)
  const h = p.r ** 2 - t * t
  return h < 0 ? [] : [1, -1].map((s) => plus(plus(p.c, d, t), left(d), s * Math.sqrt(h)))
}
/** A piece with one end moved to a place on its carrier. */
function trimmed(p, end, at) {
  if (p.kind === 'line') return { ...p, [end ? 'b' : 'a']: at }
  const s = Math.sign(p.sweep)
  const now = Math.atan2(at[1] - p.c[1], at[0] - p.c[0])
  const was = p.start + (end ? p.sweep : 0)
  // The turn to it, the short way round from where the end was.
  const by = Math.atan2(Math.sin(now - was), Math.cos(now - was))
  const sweep = p.sweep + (end ? by : -by)
  if (Math.sign(sweep) !== s) throw new NoWall('short')
  return { ...p, start: end ? p.start : p.start + by, sweep }
}

/** A chain moved to its left by so many mm (less than 0: to its right), its corners sharp. */
export function beside({ pieces, closed }, by) {
  if (Math.abs(by) < 1e-9) return pieces
  const out = pieces.map((p) => {
    if (p.kind === 'line') {
      const n = left(endOf(p, 0).dir)
      return { kind: 'line', a: plus(p.a, n, by), b: plus(p.b, n, by) }
    }
    const r = p.r - Math.sign(p.sweep) * by
    if (r < 1e-3) throw new NoWall('round')
    return { kind: 'arc', c: p.c, r, start: p.start, sweep: p.sweep }
  })
  if (closed && pieces.length === 1) return out
  for (let i = closed ? 0 : 1; i < pieces.length; i++) {
    const j = (i + pieces.length - 1) % pieces.length
    const [end, begin] = [endOf(pieces[j], 1), endOf(pieces[i], 0)]
    const same = end.dir[0] * begin.dir[0] + end.dir[1] * begin.dir[1]
    // They run into each other, tangent: the moved ends meet as they are.
    if (same > 1 - 1e-6) continue
    const want = begin.at
    const at = crossings(out[j], out[i]).sort((a, b) => Math.hypot(a[0] - want[0], a[1] - want[1]) - Math.hypot(b[0] - want[0], b[1] - want[1]))[0]
    if (!at || same < -0.999) throw new NoWall('corner')
    out[j] = trimmed(out[j], 1, at)
    out[i] = trimmed(out[i], 0, at)
  }
  out.forEach((p, i) => {
    if (p.kind !== 'line') return
    const [was, is] = [endOf(pieces[i], 0).dir, [p.b[0] - p.a[0], p.b[1] - p.a[1]]]
    if (was[0] * is[0] + was[1] * is[1] < 1e-3) throw new NoWall('short')
  })
  return out
}

/** The sides of a thickness, [to the left, to the right] of the line. */
export const sidesOf = (thick, side) => (side === 'both' ? [thick / 2, -thick / 2] : side === 'left' ? [thick, 0] : [0, -thick])

/** A chain's wall: { loops: closed outlines, each its pieces in order, inside: a place in the wall }. */
export function wallOf(chain, thick, side) {
  const [l, r] = sidesOf(thick, side)
  const [one, two] = [beside(chain, l), beside(chain, r)]
  const p = chain.pieces[0]
  const mid = p.kind === 'line' ? { at: [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], dir: endOf(p, 0).dir } : endOf({ ...p, start: p.start + p.sweep / 2 }, 0)
  const inside = plus(mid.at, left(mid.dir), (l + r) / 2)
  if (chain.closed) return { loops: [one, two], inside }
  const over = [...two].reverse().map(back)
  const line = (a, b) => ({ kind: 'line', a, b })
  return { loops: [[...one, line(endOf(one.at(-1), 1).at, endOf(over[0], 0).at), ...over, line(endOf(over.at(-1), 1).at, endOf(one[0], 0).at)]], inside }
}

/** The walls as pieces for a sketch of the engine's: circles and arcs that run counter-clockwise, numbered. */
export function entitiesOf(walls) {
  let id = 0
  return walls.flatMap((w) => w.loops.flat()).map((p) => {
    id += 1
    if (p.kind === 'line') return { kind: 'line', id, a: p.a, b: p.b }
    if (Math.abs(p.sweep) > 2 * Math.PI - 1e-6) return { kind: 'circle', id, c: p.c, r: p.r }
    const q = p.sweep > 0 ? p : back(p)
    return { kind: 'arc', id, c: q.c, r: q.r, start: q.start, sweep: q.sweep }
  })
}
/** A chain's length, mm. */
export const lengthOf = ({ pieces }) => pieces.reduce((s, p) => s + (p.kind === 'line' ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) : p.r * Math.abs(p.sweep)), 0)

/** Places along a loop, for drawing it: [[u, v], …], the first again at the end. */
export function drawnLoop(loop) {
  const out = loop.flatMap((p) => {
    if (p.kind === 'line') return [p.a]
    const n = Math.max(2, Math.ceil(Math.abs(p.sweep) / 0.13))
    return Array.from({ length: n }, (_, i) => on(p.c, p.r, p.start + (i / n) * p.sweep))
  })
  return [...out, out[0]]
}

/**
 * How far an end goes on until all its breadth is in the part, mm, off what rays along it met, each its hits [{ t, way }] in order;
 * 0 where it is in the part already, null where some of it meets nothing. into: how much farther, for the two to be one.
 */
export function reachOf(rays, into = 0.2) {
  const firsts = rays.map((hits) => hits.find((h) => h.t > 1e-6))
  if (firsts.every((h) => h && h.way !== 'enter')) return 0
  if (firsts.some((h) => !h)) return null
  const t = Math.max(...firsts.map((h) => (h.way === 'enter' ? h.t : 0)))
  // Not out at the other side.
  const out = Math.min(...rays.map((hits) => hits.find((h) => h.way !== 'enter' && h.t > t)?.t ?? Infinity))
  return t + Math.min(into, (out - t) / 2)
}
