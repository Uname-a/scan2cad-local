// SPDX-License-Identifier: AGPL-3.0-only
// Faces that lie side by side round an extruded outline — the narrow strips a
// curve was built of — combined into one smooth face (faceedits.js). Each is a
// piece of the sketch the part was extruded from: the run of pieces is taken
// out of the sketch and one drawn in its place between the same two ends, a
// line, an arc or a curve, the simplest that follows them; and the part is
// built again on it, so what was cut or rounded after it stays.
//
// Faces no sketch explains, or a run with a corner in it, are left to the
// caller; a part that does not build on the new outline is put back.

import { isGone } from './afresh.js'
import { brokenBy } from './model.js'
import { playOps } from './sketchedit.js'
import { whole } from './spilled.js'

/** Two ends are one place, mm; a face is on a piece, mm; a face stands square to the sheet, as a cosine. */
const SAME = 1e-3
const ON = 0.02
const SQUARE = 0.02
/** How far a line, and an arc, may lie off the pieces they replace, mm; past it a curve is drawn through their ends. */
const LINE_OFF = 0.02
const ARC_OFF = 0.05
/** What a curve may round off: the sharpest turn between two pieces, radians, and the bulge over a straight one, mm. */
const SHARPEST = (35 * Math.PI) / 180
const BULGE = 0.3
/** An arc meets a neighbour it was tangent to within this, radians. */
const TANGENT = Math.PI / 180

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
const sub = (a, b) => a.map((v, i) => v - b[i])
const far = (a, b) => Math.hypot(...sub(a, b))
const angle = (a, b) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)))
const onArc = (e, t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]

/** A piece's two ends, or null for one that has none (a circle, a point). */
export function endsOf(e) {
  if (e.kind === 'line') return [e.a, e.b]
  if (e.kind === 'arc') return [onArc(e, e.start), onArc(e, e.start + e.sweep)]
  return e.kind === 'spline' && !e.closed && e.pts?.length > 1 ? [e.pts[0], e.pts.at(-1)] : null
}

/** Places along a piece from its first end to its last, `n` steps of it. */
function placesOn(e, n) {
  if (e.kind === 'spline') return e.pts
  return Array.from({ length: n + 1 }, (_, i) => (e.kind === 'line' ? e.a.map((v, k) => v + (i / n) * (e.b[k] - v)) : onArc(e, e.start + (i / n) * e.sweep)))
}

function offSegment(p, a, b) {
  const d = sub(b, a)
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1)))
  return far(p, [a[0] + t * d[0], a[1] + t * d[1]])
}

/** The piece of a sketch a face of the extrusion stands on: its id, or null. face: reverse.body.describe's, with the way it faces. */
export function pieceUnder({ entities }, frame, face) {
  const { normal, basisU, basisV, origin } = frame
  const flat = (p) => [dot(sub(p, origin), basisU), dot(sub(p, origin), basisV)]
  if (!face.way || Math.abs(dot(face.way, normal)) > SQUARE) return null
  const at = flat(face.centroid)
  let best = null
  for (const e of entities) {
    if (e.construction) continue
    let off = Infinity
    if (e.kind === 'line' && face.kind === 'plane') {
      const d = sub(e.b, e.a)
      if (Math.abs(dot(d, [dot(face.normal ?? face.way, basisU), dot(face.normal ?? face.way, basisV)])) <= SQUARE * Math.hypot(...d)) off = offSegment(at, e.a, e.b)
    } else if (e.kind === 'arc' && face.kind === 'cylinder' && face.center && Math.abs(face.radius - e.r) < ON) {
      // The face's middle is inside its arc: seen from the centre it is within the sweep.
      const c = flat(face.center)
      const turn = (Math.atan2(at[1] - e.c[1], at[0] - e.c[0]) - e.start) % (2 * Math.PI)
      if ((turn + 2 * Math.PI) % (2 * Math.PI) <= e.sweep + 1e-6) off = far(c, e.c)
    } else if (e.kind === 'spline' && face.kind === 'other' && e.pts?.length > 1) {
      // Its middle lies off the curve by the curve's own bow.
      const near = Math.min(...e.pts.slice(1).map((p, i) => offSegment(at, e.pts[i], p)))
      if (near < 0.25 * far(e.pts[0], e.pts.at(-1))) off = Math.min(near, ON)
    }
    if (off <= ON && (!best || off < best.off)) best = { id: e.id, off }
  }
  return best?.id ?? null
}

/** The pieces as one run, end to end, each turned the way the run goes: [{ e, from, to, back }]; null where they are no open run. */
export function runOf(pieces) {
  const left = pieces.map((e) => ({ e, ends: endsOf(e) }))
  if (left.some((p) => !p.ends)) return null
  const first = left.shift()
  const run = [{ e: first.e, from: first.ends[0], to: first.ends[1], back: false }]
  while (left.length) {
    const next = left.findIndex(({ ends }) => ends.some((p) => far(p, run.at(-1).to) < SAME || far(p, run[0].from) < SAME))
    if (next < 0) return null
    const [{ e, ends }] = left.splice(next, 1)
    const after = ends.findIndex((p) => far(p, run.at(-1).to) < SAME)
    if (after >= 0) run.push({ e, from: ends[after], to: ends[1 - after], back: after === 1 })
    else {
      const before = ends.findIndex((p) => far(p, run[0].from) < SAME)
      run.unshift({ e, from: ends[1 - before], to: ends[before], back: before === 0 })
    }
  }
  return far(run[0].from, run.at(-1).to) < SAME ? null : run
}

/** Which way a piece of a run goes at its start (or its end). */
function headed({ e, from, to, back }, atEnd) {
  if (e.kind === 'line') return sub(to, from)
  if (e.kind === 'arc') {
    const t = e.start + (atEnd !== back ? e.sweep : 0)
    return [-Math.sin(t), Math.cos(t)].map((v) => (back ? -v : v))
  }
  const pts = back ? [...e.pts].reverse() : e.pts
  return atEnd ? sub(pts.at(-1), pts.at(-2)) : sub(pts[1], pts[0])
}

/** The arc between the run's ends that lies nearest the places on it: { c, r, start, sweep }, or null where they bow neither way. */
function arcOver(a, b, places) {
  const d = sub(b, a)
  const l = Math.hypot(...d)
  const across = [-d[1] / l, d[0] / l]
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const make = (s) => {
    // s: how far the arc's middle stands off the chord, to its left.
    const r = (l * l) / 4 / Math.abs(s) / 2 + Math.abs(s) / 2
    const c = mid.map((v, k) => v + across[k] * (s - Math.sign(s) * r))
    // Counter-clockwise, as a sketch keeps it: from a to b where the bow is on the right.
    const [p, q] = s < 0 ? [a, b] : [b, a]
    const start = Math.atan2(p[1] - c[1], p[0] - c[0])
    const sweep = (Math.atan2(q[1] - c[1], q[0] - c[0]) - start + 4 * Math.PI) % (2 * Math.PI)
    return { arc: { kind: 'arc', c, r, start, sweep }, off: Math.max(...places.map((x) => Math.abs(far(x, c) - r))) }
  }
  const bow = places.map((p) => dot(sub(p, a), across)).reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0)
  if (Math.abs(bow) < 1e-6 * l) return null
  // The best within a third either side of the bow read, by halving the search.
  let [lo, hi] = [bow * 0.67, bow * 1.33]
  for (let i = 0; i < 60; i++) {
    const [m1, m2] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3]
    if (make(m1).off < make(m2).off) hi = m2
    else lo = m1
  }
  return make((lo + hi) / 2)
}

/**
 * The one piece that follows a run: { piece, word }, or null where the run has a corner a curve would round off.
 * held: the way the outline goes at either end, where its neighbour there was tangent to the run, else null.
 */
export function smoothOver(run, held = [null, null]) {
  for (let i = 1; i < run.length; i++) if (angle(headed(run[i - 1], true), headed(run[i], false)) > SHARPEST) return null
  const [a, b] = [run[0].from, run.at(-1).to]
  const places = run.flatMap(({ e }) => placesOn(e, 8))
  const meets = (start, end) => [start, end].every((d, i) => !held[i] || angle(d, held[i]) <= TANGENT)
  if (Math.max(...places.map((p) => offSegment(p, a, b))) <= LINE_OFF && meets(sub(b, a), sub(b, a))) return { piece: { kind: 'line', a, b }, word: 'flat' }
  const arc = arcOver(a, b, places)
  if (arc && arc.off <= ARC_OFF) {
    const back = far(endsOf(arc.arc)[0], a) > far(endsOf(arc.arc)[1], a)
    const as = { e: arc.arc, back }
    if (meets(headed(as, false), headed(as, true))) return { piece: arc.arc, word: 'round' }
  }
  for (const [i, x] of run.entries()) {
    const turns = [i && angle(headed(run[i - 1], true), headed(x, false)), run[i + 1] && angle(headed(x, true), headed(run[i + 1], false))]
    if (x.e.kind === 'line' && (far(x.from, x.to) * Math.max(...turns.map((t) => t || 0))) / 8 > BULGE) return null
  }
  // Through the joints, and on a round piece between them; two places close together would make it wave.
  const through = run.flatMap(({ e, back }) => {
    const p = placesOn(e, e.kind === 'arc' ? Math.max(2, Math.ceil(e.sweep / 0.35)) : 1)
    return back ? [...p].reverse() : p
  })
  const apart = Math.max(0.1, 0.02 * through.slice(1).reduce((s, p, i) => s + far(p, through[i]), 0))
  const pts = [a]
  for (const p of through) if (far(p, pts.at(-1)) >= apart && far(p, b) >= apart) pts.push(p)
  return { piece: { kind: 'spline', pts: [...pts, b] }, word: 'smooth' }
}

/** The other piece's end at a place, as a relation names it: { entity, at }, or null. */
function endAt(entities, p) {
  for (const e of entities) {
    const i = e.construction ? -1 : (endsOf(e) ?? []).findIndex((q) => far(p, q) < SAME)
    if (i >= 0) return { entity: e.id, at: i ? 'b' : 'a', e }
  }
  return null
}

/** The run of a sketch the faces stand on and the piece that goes in its place: { gone, piece, word, joins, tangent }, or null. */
export function planCurve(f, faces) {
  const { entities, constraints = [] } = f.sketch
  const ids = new Set(faces.map((x) => pieceUnder(f.sketch, f.frame, x)))
  if (ids.has(null) || ids.size < 2) return null
  const run = runOf(entities.filter((e) => ids.has(e.id)))
  if (!run) return null
  const rest = entities.filter((e) => !ids.has(e.id))
  const joins = [endAt(rest, run[0].from), endAt(rest, run.at(-1).to)]
  const tangentTo = (own, other) => Boolean(other) && constraints.some((c) => c.kind === 'tangent' && ((c.a === own && c.b === other.entity) || (c.b === own && c.a === other.entity)))
  const tangent = [tangentTo(run[0].e.id, joins[0]), tangentTo(run.at(-1).e.id, joins[1])]
  // The way the run goes at a tangent end: the neighbour's there.
  const way = (i) => {
    if (!tangent[i]) return null
    const [from, to] = endsOf(joins[i].e)
    const enters = i === 0 ? joins[i].at === 'b' : joins[i].at === 'a'
    return headed({ e: joins[i].e, ...(enters ? { from, to, back: false } : { from: to, to: from, back: true }) }, i === 0)
  }
  const smooth = smoothOver(run, [way(0), way(1)])
  return smooth && { gone: [...ids], ...smooth, joins, tangent }
}

/**
 * The faces combined by their sketch: { word } once the part is built on it, null where that is not how they were made
 * or the part does not build on it (it is then as it was). faces: the body's rows, each with the way it faces (from
 * the page). describe: a body's rows as it stands.
 */
export async function combineByCurve(call, { faces, body, before, describe }) {
  const list = whole(await call('reverse_feature_list', { detail: 'full' })).json?.features ?? []
  const status = (f) => f.status ?? f.result?.status
  const sketches = new Set(list.filter((f) => f.kind === 'extrude' && !f.suppressed && status(f) === 'ok' && !f.draftDeg && !f.direction).map((f) => f.sketchId))
  for (const f of list) {
    if (f.kind !== 'sketch' || !sketches.has(f.id) || !f.frame || !f.sketch) continue
    const plan = planCurve(f, faces)
    if (!plan) continue
    const was = whole(await call('reverse_feature_list', { detail: 'brief' })).json?.features ?? []
    const mark = (await call('history_checkpoint', {})).json?.checkpoint
    if (!mark) return null
    try {
      // The new piece takes the sketch's next number; its ends joined to what they met, and no other relation guessed.
      const id = f.sketch.nextId
      const ends = endsOf(plan.piece)
      const relations = plan.joins.flatMap((j, i) => {
        if (!j) return []
        const own = far(ends[0], endsOf(j.e)[j.at === 'b' ? 1 : 0]) < SAME ? 'a' : 'b'
        return [{ kind: 'coincident', p: { entity: id, at: own }, q: { entity: j.entity, at: j.at } }, ...(plan.tangent[i] && plan.piece.kind === 'spline' ? [{ kind: 'tangent', a: id, b: j.entity }] : [])]
      })
      await playOps(call, f.id, [{ remove: { pieces: plan.gone } }, { add: { entities: [{ ...plan.piece, id }], infer: false } }, ...(relations.length ? [{ add: { constraints: relations, infer: false } }] : [])])
      const now = (await describe(body)).faceList ?? []
      if (now.length && now.length < before && !(await brokenBy(call, { features: was })).length) return { word: plan.word }
    } catch (err) {
      if (isGone(err)) throw err
    }
    await call('history_restore', { checkpoint: mark })
  }
  return null
}
