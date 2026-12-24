// SPDX-License-Identifier: AGPL-3.0-only
// The part's own edges on a sketch's sheet (PARITY.md X13), to be taken into
// the sketch: those that lie along the sheet seen square onto it, which the
// engine projects and has follow the part; and the part cut at the sheet,
// whose lines and arcs are drawn there, held where they are, and follow nothing.

import { arcThrough, dist } from './sketchmath.js'

const sub = (p, q) => p.map((x, i) => x - q[i])
const dot = (p, q) => p.reduce((s, x, i) => s + x * q[i], 0)
/** How far an edge's points may lie from one height over the sheet to lie along it, mm. */
const LEVEL = 1e-3
const MOST = 400

/** A piece of the section (reverse_body_section) as a sketch takes one. */
const plainPiece = (e) => (e.kind === 'line' ? { kind: 'line', a: e.a, b: e.b } : e.kind === 'circle' ? { kind: 'circle', c: e.center, r: e.radius } : e.kind === 'arc' ? { kind: 'arc', c: e.center, r: e.radius, start: e.start, sweep: e.sweep } : null)
const mid = (e) => (e.kind === 'line' ? [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2] : e.kind === 'circle' ? [e.c[0], e.c[1] + e.r] : [e.c[0] + e.r * Math.cos(e.start + e.sweep / 2), e.c[1] + e.r * Math.sin(e.start + e.sweep / 2)])

/** An edge of a body (reverse_body_describe) as a piece on the sheet, or null where it does not lie along it. */
export function edgePiece(e, frame) {
  const n = [0, 1, 2].map((i) => frame.basisU[(i + 1) % 3] * frame.basisV[(i + 2) % 3] - frame.basisU[(i + 2) % 3] * frame.basisV[(i + 1) % 3])
  const uvh = (p) => ((d) => [dot(d, frame.basisU), dot(d, frame.basisV), dot(d, n)])(sub(p, frame.origin))
  const ends = (e.ends ?? []).map(uvh)
  const m = e.mid && uvh(e.mid)
  if (!m || [...ends].some((p) => Math.abs(p[2] - m[2]) > LEVEL)) return null
  if (e.kind === 'line') return ends.length === 2 && dist(...ends) > LEVEL ? { kind: 'line', a: ends[0].slice(0, 2), b: ends[1].slice(0, 2) } : null
  if (e.kind !== 'circle' && e.kind !== 'arc') return null
  if (e.dir && Math.abs(Math.abs(dot(e.dir, n)) - 1) > 1e-6) return null
  // Round again to where it began: a whole circle, its middle across from its seam.
  if (ends.length < 2 || dist(...ends) < LEVEL) {
    const c = e.center ? uvh(e.center) : ends[0] ? [(ends[0][0] + m[0]) / 2, (ends[0][1] + m[1]) / 2] : null
    return c && { kind: 'circle', c: c.slice(0, 2), r: e.radius ?? dist(c, m) }
  }
  const a = arcThrough(ends[0], ends[1], m)
  return a && { kind: 'arc', ...a }
}

/** The part on a sheet: [{ pieces: [what is drawn of it], add: what a step adds to have it }]. call: (tool, args) → { json }, throwing a refusal. */
export async function edgesOnSheet(call, plane, frame) {
  const out = []
  const seen = []
  // One over another (the two rims of a hole) is one line on the sheet: the first is offered.
  const fresh = (e) => {
    const [p, size] = [mid(e), e.kind === 'line' ? dist(e.a, e.b) : e.r]
    if (seen.some((s) => s.kind === e.kind && dist(s.p, p) < LEVEL && Math.abs(s.size - size) < LEVEL)) return false
    return seen.push({ kind: e.kind, p, size })
  }
  const { bodies = [] } = (await call('reverse_body_describe', { edges: true, limit: MOST })).json ?? {}
  for (const b of bodies)
    for (const e of b.edgeList ?? []) {
      const piece = edgePiece(e, frame)
      if (piece && fresh(piece)) out.push({ pieces: [piece], add: { project: [{ body: b.id, edge: e.index }] } })
    }
  if (!bodies.length) return out
  const { frame: _, ...at } = plane
  const cut = (await call('reverse_body_section', { plane: at }).catch((err) => {
    if (err.code === 'stuck') throw err
    // The sheet misses the part: there are its edges alone.
    return null
  }))?.json
  for (const s of cut?.levels ?? [])
    for (const e of s.chains?.flatMap((c) => c.pieces ?? []) ?? []) {
      const piece = plainPiece(e)
      if (piece && fresh(piece)) out.push({ pieces: [piece], add: { entities: [{ ...piece, fixed: true }] } })
    }
  return out
}
