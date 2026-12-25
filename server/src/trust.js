// SPDX-License-Identifier: AGPL-3.0-only
// How far an element fitted in the engine can be trusted, and a dimension made
// of such elements (CAPTURE.md Y94): a ± at 95 in 100, by the same rule as the
// sizes of a check have theirs (featurefit.js spread). The engine says what
// each fit rests on (element_evidence): the points it used, what it leaves over
// at each, and how far each of the fit's numbers moves the surface there. A
// figure is then a weighted sum of those points' errors. Its own formula is
// tried against the engine's value first: one that does not come out the same
// gets no ±.
//
// Said only where the points carry it. No ± for what is typed in or rests on
// it, for a form or a position (the extremes of the points, no sum of them), for
// a diameter that was held, a direction laid square to something, nor for a
// fit that left its worst points out by less than three times their scatter:
// what it kept is quieter than the scan.

import { MOST, across, independentOf, invert, limitVerdict, scatterOf, spread, weigh } from './featurefit.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a) => Math.hypot(...a)
const unit = (a) => scale(a, 1 / (length(a) || 1))
const DEG = 180 / Math.PI

/** The points asked for of a fit: as many as a fit of the app's own is made from. */
export const POINTS = MOST
/** Fewer independent points than this over the fit's own numbers say nothing of their scatter. */
const LEAST_FREE = 3
/** How near the engine's value the app's own must come, mm or degrees: it answers to six figures. */
const SAME = (v) => 0.002 + 2e-5 * Math.abs(v)

// ------------------------------------------------------------ what a fit rests on

/** Why an element of the engine's has no evidence to ask for, or null: 'numbers', 'cut', 'turned'. */
export function noEvidence(el) {
  if (el?.source?.type !== 'fitted' || !el.fit) return 'numbers'
  if (el.orient) return 'turned'
  const cut = Number(el.source.sigmaCutoff)
  return cut > 0 && cut < 3 ? 'cut' : null
}

/** element_evidence's answer as featurefit.js weighs a fit: { keys, at, u, v, w, fit, coverage, used, sigma }, or null where it carries no ±. */
export function restsOn(ev) {
  const p = ev?.points
  const k = ev?.parameters?.length
  if (!k || !ev.covariance || !(p?.given > k + LEAST_FREE)) return null
  const n = p.given
  // Outward is out of the material, as a scanner's own error pushes a surface: a bore's fit has it the other way.
  const s = ev.side === 'inside' ? -1 : 1
  const row = (list, i, w) => list.slice(i * w, (i + 1) * w).map((x) => s * x)
  const rows = Array.from({ length: n }, (_, i) => row(p.rows, i, k))
  const m = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => rows.reduce((t, r) => t + r[a] * r[b], 0)))
  const inv = invert(m)
  if (!inv) return null
  const scatter = scatterOf(p.residuals, p.at, k)
  const fit = { rows, inv, ns: Array.from({ length: n }, (_, i) => row(p.normals, i, 3)), places: p.at, n, unknowns: k, scatter }
  // Points that err all together are few, however many there are.
  if (independentOf(weigh(fit, [1]).points, scatter) - k < LEAST_FREE) return null
  return { keys: ev.parameters.map((x) => x.key), at: ev.at, ...ev.directions, fit, coverage: ev.coverage, used: ev.used, sigma: ev.sigma }
}

/** What one of a fit's numbers does to it: a shift, a turn (radians, about the fit's middle), or a size of its own. */
export function motionOf(rest, key, kind) {
  const { u, v, w } = rest
  const none = [0, 0, 0]
  if (key === 'offset') return { shift: w, turn: none }
  // A plane that rises along u turns its normal away from it.
  if (key === 'slopeU') return { shift: none, turn: scale(cross(w, u), -1) }
  if (key === 'slopeV') return { shift: none, turn: scale(cross(w, v), -1) }
  if (key === 'moveU' || key === 'moveV' || key === 'moveW') return { shift: { U: u, V: v, W: w }[key[4]], turn: none }
  if (key === 'tiltU') return { shift: none, turn: cross(w, u) }
  if (key === 'tiltV') return { shift: none, turn: cross(w, v) }
  if (key === 'turn') return { shift: none, turn: w }
  if (kind === 'slot') return { shift: none, turn: none, size: key === 'endRadius' ? { width: 2, length: 2 } : { length: 2 } }
  return { shift: none, turn: none, size: key === 'radius' ? { radius: 1 } : {} }
}

// ------------------------------------------------------------ what stands where

/** What a fit of the engine's comes to in a dimension: its place, its direction and its sizes. */
const shapeOf = (fit) => ({ kind: fit.kind, at: fit.center, dir: fit.normal ?? fit.axis ?? fit.dir ?? null, radius: fit.radius ?? 0, width: fit.width, length: fit.length })

/** Made of one other and carried along by it whole. */
const CARRIED = new Set(['line-axis', 'point-center', 'plane-offset'])
/** Made of planes, halfway between them. */
const MEAN = new Set(['plane-mean', 'plane-midplane'])

/** The fitted elements one is made of, or null where some of it is none, or it is made in a way not followed here. */
export function rootsOf(el, byId) {
  const src = el?.source
  if (src?.type === 'fitted') return [el]
  if (src?.type !== 'constructed' || el.orient || !(CARRIED.has(src.method) || MEAN.has(src.method))) return null
  const all = src.refs.map((id) => rootsOf(byId.get(id), byId))
  return all.length && all.every(Boolean) ? [...new Set(all.flat())] : null
}

/** An element's shape as it stands, or with one number of one fitted element moved by a step ({ id, rest, motion, h }). */
export function shapeAt(el, byId, step) {
  const { source: src, fit } = el
  if (src.type === 'fitted') return step?.id === el.id ? moved(shapeOf(fit), step) : shapeOf(fit)
  const [of, was] = [step, null].map((s) => src.refs.map((id) => shapeAt(byId.get(id), byId, s)))
  if (MEAN.has(src.method)) {
    const sum = of.reduce((s, x) => add(s, x.dir, Math.sign(dot(x.dir, was[0].dir)) || 1), [0, 0, 0])
    return { ...shapeOf(fit), at: scale(of.reduce((s, x) => add(s, x.at), [0, 0, 0]), 1 / of.length), dir: unit(sum) }
  }
  // Carried along: shifted and turned as what it is made of is.
  const own = shapeOf(fit)
  const [a, b] = [was[0], of[0]]
  const turn = a.dir ? cross(a.dir, b.dir) : [0, 0, 0]
  const arm = sub(own.at, a.at)
  return { ...own, at: add(b.at, add(arm, cross(turn, arm))), dir: own.dir && unit(add(own.dir, cross(turn, own.dir))) }
}
function moved(s, { rest, motion, h }) {
  const out = { ...s, at: add(s.at, add(motion.shift, cross(motion.turn, sub(s.at, rest.at))), h), dir: s.dir && unit(add(s.dir, cross(motion.turn, s.dir), h)) }
  for (const [k, by] of Object.entries(motion.size ?? {})) out[k] = s[k] + by * h
  return out
}

// ------------------------------------------------------------ the dimensions

const off = (p, a) => {
  const d = sub(p, a.at)
  return sub(d, scale(a.dir, dot(d, a.dir)))
}
/** The turn from one direction to another, degrees about the way square to both. */
const turnTo = (a, b) => scale(unit(cross(a, b)), Math.atan2(length(cross(a, b)), dot(a, b)) * DEG)
/** The same, a line running either way. */
const leanTo = (a, b) => turnTo(a, dot(a, b) < 0 ? scale(b, -1) : b)
/** Lines nearer parallel than this are measured from the middle of the first, as the engine does; clearly skew ones where they pass. */
export const PARALLEL_DEG = 3

/**
 * Each kind of dimension: what it comes to as { base, X, by }: the value is base + by · |X|. X is kept as a vector, for a
 * distance near nothing, or an angle near square, is off either way of two and never under it.
 */
export const KINDS = {
  'dist-point-point': ([a, b], d) => ({ X: sub(b.at, a.at), base: d.anchor === 'gap' ? -a.radius - b.radius : d.anchor === 'outer' ? a.radius + b.radius : 0 }),
  'dist-point-axis': ([p, a]) => ({ X: off(p.at, a) }),
  'dist-point-plane': ([p, q]) => ({ base: dot(sub(p.at, q.at), q.dir) }),
  'dist-axis-axis': ([a, b]) => {
    if (length(leanTo(a.dir, b.dir)) <= PARALLEL_DEG) return { X: off(a.at, b) }
    const n = unit(cross(a.dir, b.dir))
    return { X: scale(n, dot(sub(b.at, a.at), n)) }
  },
  'dist-axis-plane': ([a, q]) => ({ base: dot(sub(a.at, q.at), q.dir) }),
  'dist-plane-plane': ([a, b]) => ({ base: dot(sub(a.at, b.at), b.dir), either: true }),
  'angle-axis-axis': ([a, b]) => ({ X: leanTo(a.dir, b.dir) }),
  'angle-axis-plane': ([a, q]) => ({ base: 90, X: leanTo(a.dir, q.dir), by: -1 }),
  'angle-plane-plane': ([a, b]) => (dot(a.dir, b.dir) < 0 ? { base: 180, X: turnTo(a.dir, scale(b.dir, -1)), by: -1 } : { X: turnTo(a.dir, b.dir) }),
  'size-diameter': ([a]) => ({ base: 2 * a.radius }),
  'size-slot-length': ([a]) => ({ base: a.length }),
  'size-slot-width': ([a]) => ({ base: a.width }),
}
/** The kinds a dimension of which can have a ±. */
export const TOLD = new Set(Object.keys(KINDS))

const H = 1e-4
const round = (v, d = 5) => Number(v.toFixed(d))
const valueOf = (is) => is.base + (is.X ? is.by * length(is.X) : 0)

/**
 * The ± of a figure read off fits: { u, scatter, scanner, scale } in its own unit, or { why }: 'held', 'few'. read(null): the
 * figure as KINDS gives one, { base, X, by }; read(step) the same with one number of one fit moved, step what the source's
 * step(k, h) gives. sources: [{ fit (as featurefit.js weighs one), count (of its numbers), step }]; angle: it is in degrees.
 */
export function trustOfValue(read, sources, { angle = false, check = null } = {}) {
  const is = read(null)
  // How the value moves with each number of each fit.
  const moves = sources.map((s) =>
    Array.from({ length: s.count }, (_, k) => {
      const [up, down] = [H, -H].map((h) => read(s.step(k, h)))
      return { base: (up.base - down.base) / (2 * H), X: is.X && scale(sub(up.X, down.X), 1 / (2 * H)) }
    }),
  )
  const of95 = (way) => {
    const g = moves.map((list) => list.map((m) => m.base + (way && m.X ? is.by * dot(m.X, way) : 0)))
    const parts = sources.flatMap((s, i) => (g[i].some((x) => Math.abs(x) > 1e-9) ? [weigh(s.fit, g[i])] : []))
    if (!parts.length) return null
    return spread(parts, { lengthMm: angle ? 0 : valueOf(is), check: angle ? check && { ...check, uPct: 0 } : check })
  }
  const size = is.X ? length(is.X) : 0
  const way = is.X && (size > 1e-9 ? unit(is.X) : [0, 0, 1])
  let r = of95(way)
  // Nearly nothing apart, or nearly square: off by either of two ways, and both are in the value.
  if (is.X && size < 3 * (r?.u ?? Infinity)) {
    const each = [way, ...across(way)].map(of95).filter(Boolean)
    r = each.length ? Object.fromEntries(['u', 'scatter', 'scanner', 'scale'].map((k) => [k, Math.hypot(...each.map((x) => x[k]))])) : null
  }
  if (!r) return { why: 'held' }
  return Number.isFinite(r.u) ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v)])) : { why: 'few' }
}

/**
 * A dimension of the engine's (session_state's row) with its own ±: { u, scatter, scanner, scale } in its own unit, or
 * { why }: 'kind' (a form, a run-out), 'numbers', 'cut', 'turned', 'held', 'few', 'apart' (its value is not come to here).
 * elements: the engine's, all; rests: id → restsOn(), or null; check: the scanner's last (inspect.js scannerCheck), or null.
 */
export function trustOfDimension(d, elements, rests, check = null) {
  const kind = KINDS[d?.type]
  if (!kind) return { why: 'kind' }
  if (typeof d.value !== 'number') return { why: 'apart' }
  const byId = new Map(elements.map((e) => [e.id, e]))
  const of = d.refs.map((id) => byId.get(id))
  const roots = of.map((e) => (e?.fit ? rootsOf(e, byId) : null))
  if (!roots.length || roots.some((x) => !x)) return { why: 'numbers' }
  const all = [...new Set(roots.flat())]
  const why = all.map(noEvidence).find(Boolean)
  if (why) return { why }
  if (all.some((e) => !rests.get(e.id))) return { why: 'few' }
  const read = (step) => {
    const { base = 0, X = null, by = 1, either = false } = kind(of.map((e) => shapeAt(e, byId, step)), d)
    return { base, X, by, either }
  }
  const is = read(null)
  const signed = valueOf(is)
  if (Math.abs((is.either ? Math.abs(signed) : signed) - d.value) > SAME(d.value)) return { why: 'apart' }
  const sources = all.map((e) => {
    const rest = rests.get(e.id)
    return { fit: rest.fit, count: rest.keys.length, step: (k, h) => ({ id: e.id, rest, motion: motionOf(rest, rest.keys[k], e.kind), h }) }
  })
  return trustOfValue(read, sources, { angle: d.unit === '°', check })
}

/** The figures an element's own row tells, by its kind: each the numbers of its fit it is made of. */
const FIGURES = {
  sphere: { diameter: { radius: 2 } },
  cylinder: { diameter: { radius: 2 } },
  torus: { tube: { tubeRadius: 2 }, ring: { ringRadius: 2 } },
  slot: { width: { endRadius: 2 }, length: { endRadius: 2, halfSpine: 2 } },
}
const PLACE = ['offset', 'moveU', 'moveV', 'moveW']
const LEAN = ['slopeU', 'slopeV', 'tiltU', 'tiltV']

/**
 * What a fitted element's own numbers are good for: { used, sigma, coverage, sizes: { diameter: { value, u } … }, place (the
 * ± of where its middle stands, mm), lean (of its direction, degrees; null for a ball) }, or { why } as above.
 */
export function trustOfElement(el, rest, check = null) {
  const why = noEvidence(el)
  if (why) return { why }
  if (!rest) return { why: 'few' }
  const at = (by, lengthMm = 0) => {
    const g = rest.keys.map((k) => by[k] ?? 0)
    return g.some(Boolean) ? spread([weigh(rest.fit, g)], { check, lengthMm }).u : null
  }
  const worst = (keys) => Math.max(0, ...keys.filter((k) => rest.keys.includes(k)).map((k) => at({ [k]: 1 })))
  const f = el.fit
  const value = { diameter: 2 * f.radius, tube: 2 * f.minorRadius, ring: 2 * f.majorRadius, width: f.width, length: f.length }
  const sizes = {}
  for (const [name, by] of Object.entries(FIGURES[el.kind] ?? {})) {
    const u = at(by, value[name])
    if (u) sizes[name] = { value: value[name], u: round(u) }
  }
  const lean = worst(LEAN)
  return { used: rest.used, sigma: rest.sigma, coverage: rest.coverage, sizes, place: round(worst(PLACE)), lean: lean ? round(lean * DEG) : null }
}

/** A dimension's limit with its ±: 'in', 'out', or 'untold' where the ± reaches over it; null without one or the other. */
export function limitTold(d, trust) {
  const l = d?.limit
  if (!l || typeof d.value !== 'number' || !trust?.u) return null
  return l.kind === 'max' ? limitVerdict(d.value, null, l.max, trust.u) : limitVerdict(d.value, l.nominal - l.minus, l.nominal + l.plus, trust.u)
}

// ------------------------------------------------------------ asked of the engine

/** Evidence kept for a session's elements, by what they were fitted to: 6000 points each. */
const KEPT = 60
const signOf = (el) => JSON.stringify([el.fit, el.source])

/** What a fitted element's fit rests on (restsOn), the engine asked where kept has it not as it is now; null where it carries no ±. */
export async function restOf(el, { tryCall, kept }) {
  const sign = signOf(el)
  if (kept.get(el.id)?.sign !== sign) {
    const ev = noEvidence(el) ? null : (await tryCall('element_evidence', { element: el.id, points: POINTS }))?.json
    kept.delete(el.id)
    kept.set(el.id, { sign, rest: restsOn(ev) })
    if (kept.size > KEPT) kept.delete(kept.keys().next().value)
  }
  return kept.get(el.id).rest
}

/** The same for all that some elements (ids) are made of: [[id, rest]], those with none left out. */
export async function restsFor(ids, { state, tryCall, kept }) {
  const byId = new Map(state.elements.map((e) => [e.id, e]))
  const roots = new Set(ids.flatMap((id) => (byId.get(id)?.fit && rootsOf(byId.get(id), byId)) || []))
  const out = []
  for (const el of roots) out.push([el.id, await restOf(el, { tryCall, kept })])
  return out.filter(([, rest]) => rest)
}

/**
 * What an element or a dimension is good for, the engine asked what it needs: { element } (its id) answers as
 * trustOfElement(), { dimension } (its row, or its id) as trustOfDimension() with verdict (limitTold) where it has a limit.
 * Both with scanner: whether the scanner's own error is in it. state: the session's; tryCall: an engine tool, null where
 * refused; kept: a Map for this session's evidence; check: scannerCheck().
 */
export async function readTrust({ element = null, dimension = null }, { state, tryCall, kept, check = null }) {
  const byId = new Map(state.elements.map((e) => [e.id, e]))
  const rest = (el) => restOf(el, { tryCall, kept })
  const scanner = Boolean(check?.rmsMm || check?.uPct)
  if (element !== null) {
    const el = byId.get(element)
    return el ? { ...trustOfElement(el, await rest(el), check), scanner } : { why: 'numbers', scanner }
  }
  const d = typeof dimension === 'object' ? dimension : state.dimensions?.find((x) => x.id === dimension)
  if (!TOLD.has(d?.type)) return { why: 'kind', scanner }
  const rests = new Map()
  const all = d.refs.map((id) => byId.get(id)).map((e) => (e?.fit ? rootsOf(e, byId) : null))
  if (all.every(Boolean)) for (const el of new Set(all.flat())) rests.set(el.id, await rest(el))
  const trust = trustOfDimension(d, state.elements, rests, check)
  const verdict = limitTold(d, trust)
  return { ...trust, ...(verdict ? { verdict } : {}), scanner }
}
