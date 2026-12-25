// SPDX-License-Identifier: AGPL-3.0-only
// The ends of a thin wall's line carried on to the part (PARITY.md X19): rays
// along each end at both sides of the wall and its middle say how far the part
// is, and the line goes on so far in its own sketch, as a piece of its own that
// is held to it. Done with the wall itself as one step, and taken back with it.
// For a wall that stands, the pieces drawn before are drawn anew: the part is
// asked as it stood before the wall, which would be in the way.

import { tn } from '../i18n.js'
import { plainly } from './plaintext.js'
import { call, featureFull, readBefore, session } from './session.js'
import { curveEndsOf, endsOf, reachOf, sidesOf, tailsAt, tailsOf } from './thinmaths.js'

/** The rays run so far over the sketch, mm: in its very plane they would graze the face it lies on. */
const OVER_MM = 0.05
/** An end goes so far into the part, for the two to be one, mm. */
const INTO_MM = 0.2

/** Pieces that carry the ends on, for reverse_sketch_edit's add: { entities, constraints }. ends: [{ piece, end, at, dir, by }], next: the sketch's next number. */
export function piecesOn(ends, next) {
  const entities = []
  const constraints = []
  for (const { piece, end, at, dir, by } of ends) {
    const id = next + entities.length
    entities.push({ kind: 'line', id, a: at, b: at.map((x, k) => x + by * dir[k]) })
    constraints.push({ kind: 'coincident', p: { entity: id, at: 'a' }, q: { entity: piece.id, at: end } }, { kind: piece.kind === 'line' ? 'parallel' : 'tangent', a: id, b: piece.id })
  }
  return { entities, constraints }
}

/**
 * commands.js prepare: what the wall's form holds → { said: what is worth saying } or { error }. wall: the id of one that stands
 * already: its ends are drawn anew, where they were carried on before or, asked, where they were not. One that meets nothing any
 * more keeps what it has.
 */
export async function carryOn(held, { wall = null, asked = false } = {}) {
  const f = (wall !== null || held.carry) && session.state.bodies.length ? await featureFull(held.sketchId) : null
  // A groove is cut where it is drawn: its ends are not to go into the walls beside it.
  if (!f?.frame || !held.thin || held.op === 'cut') return {}
  const drawnOn = wall === null ? [] : tailsOf(f.sketch)
  if (wall !== null && !asked && !drawnOn.length) return {}
  const entities = f.sketch.entities.filter((e) => !drawnOn.some((x) => x.id === e.id))
  const { origin, basisU, basisV, normal } = f.frame
  const { extent } = held
  const [from, to] = extent?.kind === 'distance' ? [extent.from ?? 0, extent.to ?? 0] : [0, extent?.reverse ? -1 : 1]
  const way = to + from < 0 ? -1 : 1
  // At its foot and half way up.
  const heights = [from + Math.sign(to - from) * OVER_MM, ...(extent?.kind === 'distance' && Math.abs(to - from) > 1 ? [(from + to) / 2] : [])]
  const sides = sidesOf(held.thin.thickness, held.thin.side ?? 'both')
  const curved = curveEndsOf(entities).map((e) => ({ ...e, curved: true, had: [] }))
  const ends = [...endsOf(entities).map((e) => ({ ...e, had: tailsAt(drawnOn, e) })), ...curved].filter((e) => wall === null || asked || e.had.length)
  const rays = ends.flatMap(({ at, dir, left }) => heights.flatMap((h) => [...sides, (sides[0] + sides[1]) / 2].map((w) => {
    const [u, v] = [at[0] - w * left[1], at[1] + w * left[0]]
    return { from: origin.map((x, k) => x + u * basisU[k] + v * basisV[k] + (h || way * OVER_MM) * normal[k]), dir: basisU.map((x, k) => dir[0] * x + dir[1] * basisV[k]) }
  })))
  const hits = []
  if (wall !== null && rays.length) {
    const r = await readBefore({ feature: wall, rays })
    if (r.error) return { error: plainly(r.error) }
    hits.push(...r.hits)
  }
  for (let i = 0; wall === null && i < rays.length; i += 200) {
    const r = await call('reverse_body_probe', { rays: rays.slice(i, i + 200) }, { quiet: true })
    if (!r.ok) return { error: plainly(r.error) }
    hits.push(...r.json.rays.map((x) => x.hits ?? []))
  }
  // With a draft the ends lean back from the part as the wall goes up: as much farther in, at its foot.
  const lean = Math.tan((Math.max(0, held.draftDeg ?? 0) * Math.PI) / 180)
  const back = !lean ? 0 : extent?.kind === 'distance' ? Math.abs(to - from) * lean : Infinity
  const each = rays.length / Math.max(1, ends.length)
  const reach = ends.map((e, i) => ({ ...e, by: reachOf(hits.slice(i * each, (i + 1) * each), held.op === 'new' ? 0 : INTO_MM + back) }))
  const loose = reach.filter((e) => e.by === null).length
  const short = reach.filter((e) => e.curved && e.by > 0).length
  const said = [
    loose && tn(loose, '{n} end meets nothing and stays where it is drawn.', '{n} ends meet nothing and stay where they are drawn.'),
    short && tn(short, '{n} end of a curve stops short of the part: a curve is not carried on. Draw a straight line on from it in the sketch.', '{n} ends of a curve stop short of the part: a curve is not carried on. Draw a straight line on from each in the sketch.'),
  ].filter(Boolean).join(' ')
  const on = reach.filter((e) => e.by > 0 && !e.curved)
  const { nextId } = f.sketch
  const pieces = piecesOn(on, nextId)
  const out = reach.flatMap((e) => (e.by === null ? [] : e.had))
  // The same again is no step.
  if (sameEnds(f.sketch.entities.filter((e) => out.includes(e.id)), pieces.entities)) return { said }
  const r = await call('reverse_sketch_edit', { sketch: f.id, ...(out.length ? { remove: { pieces: out } } : {}), ...(on.length ? { add: { ...pieces, infer: false } } : {}), detail: 'none' }, { quiet: true })
  return r.ok ? { said, drawn: true } : { error: plainly(r.error) }
}

/** Whether the pieces drawn before end where the new ones would. */
const sameEnds = (was, now) => was.length === now.length && now.every((p) => was.some((q) => [p.b, p.a].every((x, i) => Math.hypot(x[0] - q[i ? 'a' : 'b'][0], x[1] - q[i ? 'a' : 'b'][1]) < 0.01)))
