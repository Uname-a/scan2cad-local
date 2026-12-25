// SPDX-License-Identifier: AGPL-3.0-only
// What a feature is made on and what is made on it, and features copied with
// their sketches to another place or plane (PARITY.md X32). The engine has no
// copy of a feature: each is read whole (reverse_feature_list, detail "full"),
// carried by one rigid motion, from its sketch's place to the new one, and
// added again. The faces and edges it was picked by are carried with it, so a
// round finds the copy's own edges. Nothing here draws or calls the engine but
// copyFeatures, through the call it is given.

import { t, tn } from '../i18n.js'
import { mirrored } from '../sketchtools.js'
import { placed, pointed, rigidOf } from './rigid.js'

const TAU = 2 * Math.PI
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const plus = (a, b, k = 1) => a.map((x, i) => x + k * b[i])
const unit = (a) => {
  const l = Math.hypot(...a) || 1
  return a.map((x) => x / l)
}
const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)

// ---- what stands on what

const isFace = (o) => typeof o.kind === 'string' && typeof o.area === 'number' && isVec(o.centroid) && isVec(o.dir)
const isEdge = (o) => typeof o.kind === 'string' && Array.isArray(o.faces) && isVec(o.mid) && isVec(o.dir) && typeof o.length === 'number'

/** The features a feature's own definition says it is made on: its sketches, the makers of the bodies, faces and edges it takes. full: it whole; rows: the state's features. */
export function parentsOf(full, rows) {
  const ids = new Set(rows.map((f) => f.id))
  const own = new Set((rows.find((f) => f.id === full.id)?.uses ?? []).map(Math.floor))
  const walk = (o) => {
    if (!o || typeof o !== 'object') return
    if (Array.isArray(o)) return void o.forEach(walk)
    if ((isFace(o) || isEdge(o)) && ids.has(Math.floor(o.origin))) own.add(Math.floor(o.origin))
    for (const [k, v] of Object.entries(o)) if (k !== 'result') walk(v)
  }
  walk(full)
  own.delete(full.id)
  return [...own].filter((id) => ids.has(id))
}

/** Each feature's parents and children, by id: Map(id → { on: [ids], under: [ids] }). fulls: Map(id → it whole); one not in it goes by the row's own `uses`. */
export function familyOf(rows, fulls = new Map()) {
  const out = new Map(rows.map((f) => [f.id, { on: parentsOf(fulls.get(f.id) ?? { id: f.id }, rows), under: [] }]))
  for (const [id, { on }] of out) for (const p of on) out.get(p).under.push(id)
  return out
}

/** All that is made on these features, on what is made on them, and so on, with them: ids in the order of the list. */
export function withChildren(ids, rows, family) {
  const all = new Set(ids)
  const todo = [...ids]
  while (todo.length) for (const c of family.get(todo.pop())?.under ?? []) if (!all.has(c)) all.add(c), todo.push(c)
  return rows.filter((f) => all.has(f.id)).map((f) => f.id)
}

// ---- the motion

const turn = (m, v) => m.r.map((row) => dot(row, v))
const move = (m, p) => plus(turn(m, p), m.t)

/**
 * The motion that lays a sketch's frame on another: `from` (in its own u, v) onto `to` (a place in the part), its normal
 * along the new one, or against it with `over`; turned by `deg`. Its u keeps the way it runs as nearly as the plane lets it.
 */
export function motionTo(f0, f1, { from = [0, 0], to = f1.origin, deg = 0, over = false } = {}) {
  const n = over ? f1.normal.map((x) => -x) : f1.normal
  const across = (d) => plus(d, n, -dot(d, n))
  const kept = across(f0.basisU)
  const u0 = unit(Math.hypot(...kept) > 0.1 ? kept : across(f1.basisU))
  const a = (deg * TAU) / 360
  const u = plus(u0.map((x) => x * Math.cos(a)), cross(n, u0), Math.sin(a))
  const v = cross(n, u)
  // The rows of [u v n] · [u0 v0 n0]ᵀ.
  const r = [0, 1, 2].map((i) => [0, 1, 2].map((k) => u[i] * f0.basisU[k] + v[i] * f0.basisV[k] + n[i] * f0.normal[k]))
  const at = plus(plus(f0.origin, f0.basisU, from[0]), f0.basisV, from[1])
  return { r, t: plus(to, turn({ r }, at), -1) }
}

/** A sketch's own places after the motion, in the u, v of the plane it is on then: { of(p), way: 1 or -1 where its normal lies against the plane's, turn: radians, lift: how far off that plane it lands, mm }. */
export function onSheet(m, f0, f1) {
  const flat = (p) => {
    const d = plus(move(m, plus(plus(f0.origin, f0.basisU, p[0]), f0.basisV, p[1])), f1.origin, -1)
    return [dot(d, f1.basisU), dot(d, f1.basisV)]
  }
  const u = turn(m, f0.basisU)
  const lift = dot(plus(move(m, f0.origin), f1.origin, -1), f1.normal)
  return { of: flat, way: dot(turn(m, f0.normal), f1.normal) < 0 ? -1 : 1, turn: Math.atan2(dot(u, f1.basisV), dot(u, f1.basisU)), lift }
}

// ---- a sketch carried

const QUARTER = /^q[0-3]$/
const pointsIn = (c) => ['p', 'q'].map((k) => c[k]).filter((x) => x && typeof x === 'object')
/** The pieces a relation is of. */
const piecesIn = (c) => [c.entity, c.a, c.b, c.line, c.on?.line, c.on?.curve, c.about?.line, ...pointsIn(c).flatMap((x) => [x.entity, x.line])].filter(Number.isInteger)

/** A sketch's pieces and relations as they lie on its new plane: { pieces, constraints, left: how many relations could not go along }. sheet: onSheet. */
export function carriedSketch(sketch, sheet) {
  const flips = sheet.way < 0
  const e2 = (e) => {
    const { id, kind, construction } = e
    const more = { id, ...(construction ? { construction } : {}) }
    if (flips) return { ...mirrored(e, sheet.of), ...more }
    if (kind === 'line') return { kind, a: sheet.of(e.a), b: sheet.of(e.b), ...more }
    if (kind === 'point') return { kind, p: sheet.of(e.p), ...more }
    if (kind === 'spline') return { kind, pts: e.pts.map(sheet.of), ...(e.closed ? { closed: true } : {}), ...more }
    if (kind === 'circle') return { kind, c: sheet.of(e.c), r: e.r, ...more }
    return { kind, c: sheet.of(e.c), r: e.r, start: e.start + sheet.turn, sweep: e.sweep, ...more }
  }
  // What was drawn off the part there is not here.
  const entities = sketch.entities.filter((e) => !e.projected && !e.source)
  const here = new Set(entities.map((e) => e.id))
  const arcs = new Set(entities.filter((e) => e.kind === 'arc').map((e) => e.id))
  const quarters = Math.round(sheet.turn / (TAU / 4))
  const square = Math.abs(sheet.turn - (quarters * TAU) / 4) < 1e-6
  const still = !flips && square && quarters === 0
  const odd = quarters % 2 !== 0
  // On a sheet turned askew the first level or upright line is the one the others are held to.
  let first = null
  const level = (c) => {
    if (square) return { ...c, kind: odd ? (c.kind === 'horizontal' ? 'vertical' : 'horizontal') : c.kind }
    if (!first) return void (first = c)
    return { id: c.id, kind: first.kind === c.kind ? 'parallel' : 'perpendicular', a: first.entity, b: c.entity }
  }
  const anchor = (x) => (flips && Number.isInteger(x?.entity) && arcs.has(x.entity) && ['a', 'b'].includes(x.at) ? { ...x, at: x.at === 'a' ? 'b' : 'a' } : x)
  const constraints = []
  let left = 0
  for (const { inferred: _i, place: _p, ...c } of sketch.constraints ?? []) {
    const outside = [c.q, c.on, c.about].some((x) => x?.datum) || (!still && ['x', 'y'].includes(c.about)) || piecesIn(c).some((id) => !here.has(id)) || (!still && pointsIn(c).some((x) => QUARTER.test(x.at)))
    const axis = c.axis && !square
    const got = outside || axis ? null : c.kind === 'horizontal' || c.kind === 'vertical' ? level(c) : { ...c, ...(c.p ? { p: anchor(c.p) } : {}), ...(c.q ? { q: anchor(c.q) } : {}), ...(c.axis && odd ? { axis: c.axis === 'x' ? 'y' : 'x' } : {}) }
    if (got) constraints.push(got)
    else left++
  }
  return { pieces: entities.map(e2), constraints, left }
}

// ---- a feature carried

/** Said of a feature by the engine, and not taken by it. */
const SAID = new Set(['id', 'result', 'regionPick', 'regionsByPlace', 'edgesWhere', 'facesWhere', 'visible', 'suppressed', 'frame', 'uses', 'status'])
const canonical = (v) => {
  const k = v.findIndex((x) => Math.abs(x) > 1e-6)
  return k >= 0 && v[k] < 0 ? v.map((x) => 0 - x) : v
}
const AXIS_ONLY = new Set(['cylinder', 'cone', 'torus'])
const BODIES = new Set(['body', 'target', 'tool', 'bodies', 'sheet', 'tools'])
const refuse = (why) => Object.assign(new Error(why), { code: 'copy' })

/**
 * A feature as it is added again at its new place. full: it whole; at: { m: the motion, ids: Map(old id → new) of the
 * features copied before it, body: { from, to }: the body it stands on and the one it goes on, face: { on: the plane it
 * leaves, { point, dir }, to: the face it goes to }, way: its sketch's (onSheet), regions: the region points where its
 * sketch is a copied one }.
 */
export function carriedFeature(full, { m, ids, body, face, way = 1, regions = null }) {
  const name = full.name
  const bodyId = (b) => {
    if (typeof b !== 'number') return b
    const maker = ids.get(Math.floor(b))
    return maker !== undefined ? maker + (b - Math.floor(b)) : b === body.from ? body.to : b
  }
  const origin = (o) => ids.get(Math.floor(o)) ?? o
  const onPlane = (f) => f.kind === 'plane' && face?.on && Math.abs(dot(f.dir, face.on.dir)) > 0.9999 && Math.abs(dot(plus(f.centroid, face.on.point, -1), face.on.dir)) < 0.02
  const faceTo = (f) => {
    if (onPlane(f) && !ids.has(Math.floor(f.origin))) return face.to
    const dir = turn(m, f.dir)
    return { ...f, centroid: move(m, f.centroid), dir: AXIS_ONLY.has(f.kind) ? canonical(dir) : dir, ...(f.center ? { center: move(m, f.center) } : {}), origin: origin(f.origin) }
  }
  const edgeTo = (e) => ({ ...e, mid: move(m, e.mid), dir: e.kind === 'line' || e.kind === 'circle' ? canonical(turn(m, e.dir)) : turn(m, e.dir), faces: e.faces.map((f) => ({ ...f, dir: AXIS_ONLY.has(f.kind) ? canonical(turn(m, f.dir)) : turn(m, f.dir) })), origin: origin(e.origin) })
  const planeTo = (p) => {
    if (p.kind === 'bodyFace') return { kind: 'bodyFace', body: bodyId(p.body), face: faceTo(p.face), ...(p.offset ? { offset: p.offset } : {}) }
    const at = p.frame ? { point: p.frame.origin, normal: p.frame.normal } : p.kind === 'world' ? { point: placed(rigidOf(p.pose), [0, 0, 0].map((_, i) => (i === 'xyz'.indexOf(p.axis) ? (p.offset ?? 0) : 0))), normal: pointed(rigidOf(p.pose), [0, 0, 0].map((_, i) => (i === 'xyz'.indexOf(p.axis) ? 1 : 0))) } : null
    if (!at) throw refuse(t('“{name}” reaches to a plane fitted to the scan, which does not go along.', { name }))
    return { kind: 'oriented', point: move(m, at.point), normal: turn(m, at.normal) }
  }
  const walk = (o, key = '') => {
    if (Array.isArray(o)) return BODIES.has(key) && o.every((x) => typeof x === 'number') ? o.map(bodyId) : o.map((x) => walk(x))
    if (!o || typeof o !== 'object') return BODIES.has(key) ? bodyId(o) : o
    if (isFace(o)) return faceTo(o)
    if (isEdge(o)) return edgeTo(o)
    if (typeof o.kind === 'string' && (['bodyFace', 'fitted', 'section', 'plane', 'radial'].includes(o.kind) || (o.kind === 'world' && 'offset' in o))) return planeTo(o)
    if ((key === 'axis' || key === 'axis2') && ['element', 'world'].includes(o.kind)) throw refuse(t('“{name}” goes by an axis of the part, which does not go along: draw its axis in its sketch, or leave it out.', { name }))
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v, k)]))
  }
  const out = Object.fromEntries(Object.entries(full).filter(([k, v]) => !SAID.has(k) && v !== null && v !== undefined).map(([k, v]) => [k, walk(v, k)]))
  // Through everything is said by none.
  if (full.kind === 'hole' && full.depth === null) out.depth = null
  if (full.kind === 'hole' && full.axis?.at) out.axis = { ...out.axis, at: move(m, full.axis.at) }
  if (isVec(full.direction)) out.direction = turn(m, full.direction)
  if (Number.isInteger(full.sketchId)) {
    out.sketchId = ids.get(full.sketchId)
    if (out.sketchId === undefined && full.sketchId) throw refuse(t('“{name}” is made from a sketch that does not go along.', { name }))
    if (!full.sketchId) for (const k of ['sketchId', 'regions']) delete out[k]
    else if (regions) out.regions = regions
  }
  if (out.draftDeg === 0) delete out.draftDeg
  if (way < 0 && out.extent) out.extent = otherWay(out.extent)
  return out
}
/** An extent said against the sketch's normal. */
function otherWay(x) {
  const out = { ...x }
  for (const k of ['from', 'to']) if (typeof x[k] === 'number' && x[k]) out[k] = -x[k]
  if (['toBody', 'fromBody', 'toNext', 'toLast'].includes(x.kind)) out.reverse = !x.reverse
  return out
}

// ---- what is copied, and where from

const middleOf = (sketch) => {
  const pts = sketch.entities.filter((e) => !e.projected && !e.source && !e.construction).flatMap((e) => (e.pts ? e.pts : e.c ? [[e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]] : e.p ? [e.p] : [e.a, e.b]))
  if (!pts.length) return [0, 0]
  const at = (k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2
  return [at(0), at(1)]
}
const SQUARE = (n) => {
  const u = unit(cross(Math.abs(n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], n))
  return { basisU: u, basisV: cross(n, u) }
}

/**
 * Where a set of features is taken from: { frame, from: the place in it (u, v) that goes to the one clicked, body, sketch }
 * by its first sketch, else its first hole; or { why }. fulls: the features whole, in order.
 */
export function takenFrom(fulls) {
  const ids = new Set(fulls.map((f) => f.id))
  const led = fulls.find((f) => f.kind === 'curve' || [f.path, ...(f.guides ?? [])].some((id) => Number.isInteger(id) && !ids.has(id)))
  if (led) return { why: t('“{name}” goes by a curve read off the scan where it lies: that cannot be copied to another place.', { name: led.name }) }
  const s = fulls.find((f) => f.kind === 'sketch')
  const user = fulls.find((f) => typeof f.body === 'number' || typeof f.target === 'number')
  if (s) return { frame: s.frame, from: middleOf(s.sketch), body: s.plane?.body ?? user?.body ?? user?.target ?? null, sketch: s }
  const h = fulls.find((f) => f.kind === 'hole' && f.axis?.face && isVec(f.axis.at ?? f.axis.face.center ?? f.axis.face.centroid))
  if (h) {
    const n = unit(h.axis.face.dir)
    return { frame: { origin: h.axis.at ?? h.axis.face.centroid, normal: n, ...SQUARE(n) }, from: [0, 0], body: h.body, sketch: null }
  }
  return { why: t('A copy goes by a sketch, or by a hole on a flat face: take the one these are made from along.') }
}

/** Whether features go the other way round on a face, by what they do: a cut goes into it, a boss out of it. A sketch pulled both ways, or none, stays as it is. */
export function goesOver(fulls) {
  const f = fulls.find((x) => x.kind === 'extrude' && ['distance'].includes(x.extent?.kind) && ['cut', 'join'].includes(x.op))
  if (!f) return false
  const by = f.extent.from + f.extent.to
  return Math.abs(by) > 1e-9 && (f.op === 'cut' ? by > 0 : by < 0)
}

/** A name nothing has yet: "Pocket 2" for a second Pocket. */
export function nameFor(name, taken) {
  const [, stem, n] = /^(.*?)(?: (\d+))?$/.exec(name)
  for (let k = Number(n ?? 1) + 1; ; k++) if (!taken.has(`${stem} ${k}`)) return taken.add(`${stem} ${k}`), `${stem} ${k}`
}

/**
 * Features copied to a face: each added in turn, picks and sketches carried. fulls: them whole, in the list's order; to:
 * { body, face: the face picked, by number or fingerprint, frame: the plane there, at: the place clicked, deg, over }.
 * call(tool, args) → { ok, json, error }. Resolves to { ids: the copies', left: relations that stayed behind }; throws
 * where one is refused or does not build.
 */
export async function copyFeatures(fulls, to, { call, names = new Set() }) {
  const from = takenFrom(fulls)
  if (from.why) throw refuse(from.why)
  const m = motionTo(from.frame, to.frame, { from: from.from, to: to.at, deg: to.deg ?? 0, over: Boolean(to.over) })
  const body = { from: from.body, to: to.body }
  const face = { on: { point: from.frame.origin, dir: from.frame.normal }, to: to.face }
  const ids = new Map()
  const ways = new Map()
  const inside = new Map()
  const taken = new Set(names)
  let left = 0
  const add = async (feature, was) => {
    const r = await call('reverse_feature_add', { feature })
    const id = r.json?.feature?.id
    const why = r.ok ? r.json?.result?.status === 'failed' && r.json.result.message : r.error
    if (why || id === undefined) throw refuse(t('“{name}” could not be made there: {why}', { name: was.name, why: String(why ?? '').replace(/\.$/, '') }))
    ids.set(was.id, id)
  }
  for (const f of fulls) {
    if (f.kind !== 'sketch') {
      const way = ways.get(f.sketchId) ?? 1
      const keyed = new Map(inside.get(f.sketchId) ?? [])
      const regions = keyed.size && Array.isArray(f.regions) ? f.regions.map((k) => (keyed.has(k) ? { at: keyed.get(k) } : null)).filter(Boolean) : null
      const { name: _n, ...rest } = carriedFeature(f, { m, ids, body, face, way, regions: regions?.length ? regions : null })
      await add({ ...rest, name: nameFor(f.name, taken) }, f)
      continue
    }
    const base = Math.abs(dot(f.frame.normal, from.frame.normal)) > 0.9999 && Math.abs(dot(plus(f.frame.origin, from.frame.origin, -1), from.frame.normal)) < 1e-3
    const carried = base ? null : carriedFeature({ id: f.id, name: f.name, kind: 'sketch', plane: f.plane }, { m, ids, body, face }).plane
    const plane = base ? { kind: 'bodyFace', body: to.body, face: to.face } : carried
    const at = base ? to.frame : (await call('reverse_plane_describe', { plane })).json
    if (!at?.basisU) throw refuse(t('“{name}” could not be made there: {why}', { name: f.name, why: t('its plane is not found') }))
    const sheet = onSheet(m, f.frame, at)
    const s = carriedSketch(f.sketch, sheet)
    left += s.left
    ways.set(f.id, sheet.way)
    inside.set(f.id, (f.regions ?? []).map((r) => [r.key, sheet.of(r.inside)]))
    await add({ kind: 'sketch', name: nameFor(f.name, taken), plane, sketch: { entities: s.pieces, constraints: s.constraints, project: false, infer: false }, ...(f.exprs && !f.exprs.offset ? { exprs: f.exprs } : {}) }, f)
  }
  return { ids: [...ids.values()], left }
}

/** What to say when they are made. */
export const copiedSaid = ({ ids, left }) => [tn(ids.length, 'One feature copied.', '{n} features copied.'), left ? tn(left, 'One relation to the part’s planes or edges stayed behind.', '{n} relations to the part’s planes or edges stayed behind.') : ''].filter(Boolean).join(' ')
