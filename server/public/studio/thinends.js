// SPDX-License-Identifier: AGPL-3.0-only
// The ends of a thin wall's line carried on to the part (PARITY.md X19): rays
// along each end at both sides of the wall and its middle say how far the part
// is, and the line goes on so far in its own sketch, as a piece of its own that
// is held to it. Done with the wall itself as one step, and taken back with it.

import { tn } from '../i18n.js'
import { plainly } from './plaintext.js'
import { call, featureFull, session } from './session.js'
import { chainsOf, endOf, reachOf, sidesOf } from './thinmaths.js'

/** The rays run so far over the sketch, mm: in its very plane they would graze the face it lies on. */
const OVER_MM = 0.05
/** An end goes so far into the part, for the two to be one, mm. */
const INTO_MM = 0.2
const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01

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

/** commands.js prepare: what the wall's form holds → { said: what is worth saying } or { error }. */
export async function carryOn(held) {
  const f = held.carry && session.state.bodies.length ? await featureFull(held.sketchId) : null
  if (!f?.frame) return {}
  const { origin, basisU, basisV, normal } = f.frame
  const drawn = f.sketch.entities.filter((e) => !e.construction && (e.kind === 'line' || e.kind === 'arc'))
  const { extent } = held
  const [from, to] = extent?.kind === 'distance' ? [extent.from ?? 0, extent.to ?? 0] : [0, extent?.reverse ? -1 : 1]
  const way = to + from < 0 ? -1 : 1
  // At its foot and half way up.
  const heights = [from + Math.sign(to - from) * OVER_MM, ...(extent?.kind === 'distance' && Math.abs(to - from) > 1 ? [(from + to) / 2] : [])]
  const sides = sidesOf(held.thin.thickness, held.thin.side ?? 'both')
  const ends = chainsOf(f.sketch.entities).chains.filter((c) => !c.closed).flatMap((c) => [0, 1].map((last) => {
    const { at, dir } = endOf(last ? c.pieces.at(-1) : c.pieces[0], last)
    const piece = drawn.find((e) => near(endOf(e, 0).at, at) || near(endOf(e, 1).at, at))
    return { at, dir: last ? dir : dir.map((x) => -x), left: dir, piece, end: near(endOf(piece, 0).at, at) ? 'a' : 'b' }
  }))
  const rays = ends.flatMap(({ at, dir, left }) => heights.flatMap((h) => [...sides, (sides[0] + sides[1]) / 2].map((w) => {
    const [u, v] = [at[0] - w * left[1], at[1] + w * left[0]]
    return { from: origin.map((x, k) => x + u * basisU[k] + v * basisV[k] + (h || way * OVER_MM) * normal[k]), dir: basisU.map((x, k) => dir[0] * x + dir[1] * basisV[k]) }
  })))
  const hits = []
  for (let i = 0; i < rays.length; i += 200) {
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
  const said = loose ? tn(loose, '{n} end meets nothing and stays where it is drawn.', '{n} ends meet nothing and stay where they are drawn.') : ''
  const on = reach.filter((e) => e.by > 0)
  if (!on.length) return { said }
  const r = await call('reverse_sketch_edit', { sketch: f.id, add: { ...piecesOn(on, f.sketch.nextId), infer: false }, detail: 'none' }, { quiet: true })
  return r.ok ? { said } : { error: plainly(r.error) }
}
