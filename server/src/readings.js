// SPDX-License-Identifier: AGPL-3.0-only
// Measured between any two things picked in Studio, and kept (PARITY.md X31):
// a face, an edge or a corner of the part, a reference element, a point of the
// scan. What is measured is told by what each stands for: a round face, a line
// and an edge by their line, a flat face by its plane, a ball, a rim's circle
// and a corner by their point. Between two of these: the distance and the
// angle; of each round one its diameter.
//
// Each value is read twice where both are there: on the part, exactly; and on
// the scan, where each face is fitted to the scan's points on it (as a check's
// sizes are, measured.js) and an edge or a corner is where those fits meet.
// The scan's has its own ± (trust.js), by the same arithmetic as a dimension's.
//
// A reading pinned is kept beside the part by what was picked, not by its
// numbers: a face by the feature that made it, its kind and the way it looks,
// and which of those alike it is. So it is found again on the part as it is
// after a change, and read again. As the regions are (studioregions.js), what
// is pinned in a session is a draft until the part is updated.

import fs from 'node:fs'
import path from 'node:path'
import { outline } from '../public/facemesh.js'
import { between, placed, pointed } from '../public/studio/rigid.js'
import { writeFileAtomic } from './atomic.js'
import { unit } from './featurefit.js'
import { elementOf, facesUnder, findFace, fitOf, readFaces, readScan, signatureOf, wholeRound } from './measured.js'
import { KINDS, PARALLEL_DEG, motionOf, noEvidence, rootsOf, shapeAt, trustOfValue } from './trust.js'

export const READINGS_FILE = 'studio-readings.json'
export const READINGS_DRAFT = 'studio-readings.draft.json'
/** Pinned at most. */
export const MOST_PINNED = 200
/** The most points of the scan a reading is read from: as many as the live colours take. */
const POINTS = 250000

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a) => Math.hypot(...a)
const round = (v, d = 4) => Number(v.toFixed(d)) + 0
const at3 = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]]
const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const DEG = 180 / Math.PI

// ------------------------------------------------------------ what was picked

const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
/** What the window says was picked, checked: { what: 'face', face, at } | { what: 'edge', near, faces } | { what: 'point', at, on } | { what: 'element', id }. */
export function checkPick(p) {
  if (p?.what === 'face' && Number.isInteger(p.face) && isPoint(p.at)) return { what: 'face', face: p.face, at: p.at }
  if (p?.what === 'edge' && isPoint(p.near)) return { what: 'edge', near: p.near, faces: p.faces?.length === 2 && p.faces.every(Number.isInteger) ? p.faces : null }
  if (p?.what === 'point' && isPoint(p.at) && ['scan', 'part'].includes(p.on)) return { what: 'point', at: p.at, on: p.on }
  if (p?.what === 'element' && Number.isInteger(p.id)) return { what: 'element', id: p.id }
  throw bad('Say what is measured: a face, an edge, a point or an element, as picked.')
}

const wayOf = (e) => (e.kind === 'plane' ? e.n : e.axis ?? null)
const lean = (a, b) => Math.atan2(length(cross(a, b)), Math.abs(dot(a, b))) * DEG
/** Two faces' surfaces alike: of one kind and side, looking the same way, whatever their place and size. */
const alike = (a, b) => a.kind === b.kind && (a.side ?? null) === (b.side ?? null) && (a.kind === 'sphere' || (lean(wayOf(a), wayOf(b)) < 0.5 && (a.kind !== 'plane' || dot(a.n, b.n) > 0)))
/** The part's own surfaces of a feature like one: [{ which, element }], a round one's halves together, in the order of their faces. */
function alikeIn(part, sig) {
  const out = []
  const seen = new Set()
  part.faces.forEach((f, i) => {
    if (seen.has(i) || f.kind !== sig.kind || (sig.by !== undefined && f.by !== sig.by)) return
    if (f.kind === 'plane' && dot(f.way, sig.element.n) < 0.99) return
    const which = wholeRound(part, [i])
    for (const j of which) seen.add(j)
    const element = elementOf(part, which)
    if (!element.why && alike(element, sig.element)) out.push({ which, element })
  })
  return out
}

/** A face as it is kept: what it looks like, the feature that made it, and which it is of those alike. Of a face that is neither flat nor round: its print alone. */
function faceRef(part, i) {
  const f = part.faces[i]
  if (!f) throw bad('That face is not on the part as it stands.')
  const which = wholeRound(part, [i])
  const element = elementOf(part, which)
  const sig = { kind: f.kind, prints: which.map((k) => signatureOf(part.faces[k])), ...(f.by ? { by: f.by } : {}) }
  if (element.why) return sig
  const { kind, n, axis, at, radius, side } = element
  const own = { ...sig, element: { kind, at, ...(n ? { n } : {}), ...(axis ? { axis } : {}), ...(radius ? { radius } : {}), ...(side ? { side } : {}) } }
  const all = alikeIn(part, own)
  return { ...own, rank: all.findIndex((x) => x.which.includes(i)), among: all.length }
}

/** That face on the part as it stands: { which, element (null: neither flat nor round) }, or null where it is gone. */
function faceNow(part, ref) {
  const own = ref.prints.map((s) => findFace(part.faces, s))
  if (!own.includes(-1)) {
    const which = wholeRound(part, own)
    const element = elementOf(part, which)
    return { which, element: element.why ? null : element }
  }
  if (!ref.element) return null
  const all = alikeIn(part, ref)
  if (!all.length) return null
  // Trimmed or grown where it was: the same surface yet.
  const off = ({ element: e }) => (ref.kind === 'plane' ? Math.abs(dot(sub(e.at, ref.element.at), ref.element.n)) : length(ref.kind === 'sphere' ? sub(e.at, ref.element.at) : cross(sub(e.at, ref.element.at), ref.element.axis))) + Math.abs((e.radius ?? 0) - (ref.element.radius ?? 0))
  const same = all.filter((x) => off(x) < 1e-3)
  const from = (x) => length(sub(x.element.at, ref.element.at))
  if (same.length) return same.sort((a, b) => from(a) - from(b))[0]
  if (all.length === ref.among) return all[ref.rank]
  return all.sort((a, b) => from(a) + Math.abs((a.element.radius ?? 0) - (ref.element.radius ?? 0)) - from(b) - Math.abs((b.element.radius ?? 0) - (ref.element.radius ?? 0)))[0]
}

/** The faces of the part with a corner at a place. */
function facesAt(part, p) {
  const out = new Set()
  for (let i = 0; i < part.indices.length; i++) if (length(sub(at3(part.positions, part.indices[i]), p)) < 2e-3) out.add(part.faceOf[Math.floor(i / 3)])
  return [...out]
}

/** What was picked (checkPick) as it is kept; pose: the scan's, a point on it moves with it. */
export function refOf(part, pick, { pose = null } = {}) {
  if (pick.what === 'element') return { what: 'element', id: pick.id }
  if (pick.what === 'point' && pick.on === 'scan') return { what: 'scan', at: pick.at, pose }
  if (!part) throw bad('The part has no faces to measure on as it stands.')
  if (pick.what === 'face') return { what: 'face', face: faceRef(part, pick.face), at: pick.at }
  if (pick.what === 'edge') return { what: 'edge', near: pick.near, ...(pick.faces ? { faces: pick.faces.map((f) => faceRef(part, f)) } : {}) }
  // A corner, where three flat faces meet; any other place of the part is that place.
  const flat = facesAt(part, pick.at).map((f) => faceRef(part, f)).filter((r) => r.element?.kind === 'plane')
  for (let i = 0; i < flat.length; i++)
    for (let j = i + 1; j < flat.length; j++)
      for (let k = j + 1; k < flat.length; k++) if (Math.abs(dot(cross(flat[i].element.n, flat[j].element.n), flat[k].element.n)) > 0.1) return { what: 'corner', at: pick.at, faces: [flat[i], flat[j], flat[k]] }
  return { what: 'place', at: pick.at }
}

// ------------------------------------------------------------ what each stands for

/** What a surface stands for: { type: 'plane' | 'line' | 'point', at, dir, radius, angle }. */
const standsFor = (e) =>
  e.kind === 'plane' ? { type: 'plane', at: e.at, dir: e.n } : e.kind === 'sphere' ? { type: 'point', at: e.at, radius: e.radius } : { type: 'line', at: e.at, dir: e.axis, ...(e.kind === 'cone' ? { angle: 2 * Math.atan(e.slope) * DEG } : { radius: e.radius }) }

const POINTS_OF = new Set(['sphere', 'point', 'circle', 'slot', 'torus', 'ellipse'])
/** The same of an engine's element, by trust.js shapeAt. */
const ofElement = (s) => (s.kind === 'plane' ? { type: 'plane', at: s.at, dir: unit(s.dir) } : POINTS_OF.has(s.kind) || !s.dir ? { type: 'point', at: s.at, ...(['sphere', 'circle'].includes(s.kind) ? { radius: s.radius } : {}) } : { type: 'line', at: s.at, dir: unit(s.dir), ...(s.kind === 'cylinder' ? { radius: s.radius } : {}) })

/** The line or the circle two surfaces meet in, the place of it nearest near; null where it is neither. */
export function meeting(a, b, near) {
  const [p, q] = a.kind === 'plane' ? [a, b] : [b, a]
  if (p.kind !== 'plane') return null
  if (q.kind === 'plane') {
    const way = cross(p.n, q.n)
    if (length(way) < 0.02) return null
    const dir = unit(way)
    // From near to both planes, square to the line.
    const [hp, hq] = [dot(sub(p.at, near), p.n), dot(sub(q.at, near), q.n)]
    const c = dot(p.n, q.n)
    const det = 1 - c * c
    return { type: 'line', at: add(add(near, p.n, (hp - c * hq) / det), q.n, (hq - c * hp) / det), dir }
  }
  if (q.kind === 'sphere') {
    const h = dot(sub(p.at, q.at), p.n)
    return Math.abs(h) < q.radius ? { type: 'point', at: add(q.at, p.n, h), radius: Math.sqrt(q.radius ** 2 - h * h) } : null
  }
  const c = Math.abs(dot(p.n, q.axis))
  if (c > 0.999) {
    const z = dot(sub(p.at, q.at), p.n) / dot(q.axis, p.n)
    return { type: 'point', at: add(q.at, q.axis, z), radius: q.radius + (q.slope ?? 0) * z }
  }
  if (q.kind !== 'cylinder' || c > 0.02) return null
  // A flat face along a round one: the side of the round it leaves by.
  const h = Math.max(-q.radius, Math.min(q.radius, dot(sub(p.at, q.at), p.n)))
  const out = unit(cross(p.n, q.axis))
  const foot = add(q.at, p.n, h)
  const side = Math.sign(dot(sub(near, foot), out)) || 1
  const on = add(foot, out, side * Math.sqrt(Math.max(q.radius ** 2 - h * h, 0)))
  return { type: 'line', at: add(on, q.axis, dot(sub(near, on), q.axis)), dir: q.axis }
}
/** Where three flat faces meet. */
export function cornerAt([a, b, c]) {
  const det = dot(cross(a.n, b.n), c.n)
  if (Math.abs(det) < 1e-3) return null
  const [x, y, z] = [a, b, c].map((p) => dot(p.at, p.n))
  return { type: 'point', at: scale(add(add(scale(cross(b.n, c.n), x), cross(c.n, a.n), y), cross(a.n, b.n), z), 1 / det) }
}

/** The place nearest to one on the edge two faces share, or null. */
function nearestShared(part, a, b, near) {
  const key = (p) => p.map((v) => Math.round(v * 1e3)).join()
  const sides = (which) => {
    const ends = outline(part, which)
    return Array.from({ length: ends.length / 6 }, (_, s) => [at3(ends, 2 * s), at3(ends, 2 * s + 1)])
  }
  const has = new Set(sides(a).map((s) => s.map(key).sort().join(' ')))
  let best = null
  for (const [p, q] of sides(b)) {
    if (!has.has([key(p), key(q)].sort().join(' '))) continue
    const d = sub(q, p)
    const t = Math.max(0, Math.min(1, dot(sub(near, p), d) / (dot(d, d) || 1)))
    const at = add(p, d, t)
    const off = length(sub(at, near))
    if (!best || off < best.off) best = { at, off }
  }
  return best?.at ?? null
}

/** A fit of an element with one of its numbers moved (featurefit.js rowsAt has what each does). */
function stepped({ element: e, basis }, k, h) {
  const [u, v] = basis ?? []
  if (e.kind === 'plane') return k ? { ...e, n: unit(add(e.n, k === 1 ? u : v, -h)) } : { ...e, at: add(e.at, e.n, h) }
  if (k === 0) return { ...e, radius: e.radius + h }
  if (e.kind === 'sphere') return { ...e, at: e.at.map((x, i) => x + (i === k - 1 ? h : 0)) }
  if (k < 3) return { ...e, at: add(e.at, k === 1 ? u : v, h) }
  return k < 5 ? { ...e, axis: unit(add(e.axis, k === 3 ? u : v, h)) } : { ...e, slope: e.slope + h }
}

/**
 * What a kept thing is now, on the part (own) and on the scan (scan), each { make(step) → what it stands for, sources (trust.js
 * trustOfValue) } or null; or { gone: true }. on: { part, fits (which → a fit, or null), byId, rests, pose, move }.
 */
function standing(ref, on) {
  if (ref.what === 'scan') {
    const at = on.moved(ref)
    const it = { make: () => ({ type: 'point', at }), sources: [] }
    return { own: it, scan: it, bare: 'point' }
  }
  if (ref.what === 'element') {
    const el = on.byId.get(ref.id)
    if (!el?.fit) return { gone: true }
    const roots = rootsOf(el, on.byId)
    const none = !roots ? 'numbers' : (roots.map(noEvidence).find(Boolean) ?? (roots.every((r) => on.rests.get(r.id)) ? null : 'few'))
    const sources = none ? [] : roots.map((e) => {
      const rest = on.rests.get(e.id)
      return { id: `e${e.id}`, fit: rest.fit, count: rest.keys.length, step: (k, h) => ({ of: `e${e.id}`, id: e.id, rest, motion: motionOf(rest, rest.keys[k], e.kind), h }) }
    })
    const fixed = () => ofElement({ kind: el.fit.kind ?? el.kind, at: el.fit.center, dir: el.fit.normal ?? el.fit.axis ?? el.fit.dir ?? null, radius: el.fit.radius ?? 0 })
    const it = { make: (step) => (roots ? ofElement({ ...shapeAt(el, on.byId, step?.rest ? step : null), kind: el.kind }) : fixed()), sources }
    return { own: it, scan: it, bare: none }
  }
  if (ref.what === 'place') return { own: { make: () => ({ type: 'point', at: ref.at }), sources: [] }, scan: null }
  const refs = ref.what === 'face' ? [ref.face] : (ref.faces ?? [])
  const faces = refs.map((r) => on.part && faceNow(on.part, r))
  if (ref.what === 'edge' && !refs.length) return { own: { make: () => ({ type: 'point', at: ref.near }), sources: [] }, scan: null }
  if (faces.some((f) => !f)) return { gone: true }
  const elements = faces.map((f) => f.element)
  const put = ref.what === 'face' ? ([e]) => standsFor(e) : ref.what === 'edge' ? ([a, b]) => meeting(a, b, ref.near) : cornerAt
  const first = elements.every(Boolean) ? put(elements) : null
  if (!first) {
    // Of a shape with no line or middle of its own: the place on it that was picked.
    const at = ref.what === 'edge' ? nearestShared(on.part, faces[0].which, faces[1].which, ref.near) : ref.at
    return at ? { own: { make: () => ({ type: 'point', at }), sources: [] }, scan: null, faces } : { gone: true }
  }
  const fits = faces.map((f) => on.fits(f))
  let scan = null
  if (fits.every(Boolean)) {
    const ids = faces.map((f) => `f${f.which.join()}`)
    const sources = fits.map((fit, i) => ({ id: ids[i], fit, count: fit.unknowns, step: (k, h) => ({ of: ids[i], k, h }) }))
    const make = (step) => put(fits.map((fit, i) => (step?.of === ids[i] ? stepped(fit, step.k, step.h) : fit.element)))
    if (make(null)) scan = { make, sources }
  }
  return { own: { make: () => first, sources: [] }, scan, faces }
}

// ------------------------------------------------------------ the values

const TYPE = { point: 'point', line: 'axis', plane: 'plane' }
const ORDER = ['point', 'line', 'plane']
/** The distance of two, as trust.js KINDS gives one; null where they cross. anchor: 'centre', or 'near' and 'far' for the near and far sides of what is round. */
function distance(a, b, anchor) {
  const [p, q] = ORDER.indexOf(a.type) <= ORDER.indexOf(b.type) ? [a, b] : [b, a]
  if (p.type !== 'point' && (p.type !== 'line' || q.type !== 'line')) {
    const off = p.type === 'line' ? 90 - lean(p.dir, q.dir) : lean(p.dir, q.dir)
    if (off > PARALLEL_DEG) return null
  }
  const m = KINDS[`dist-${TYPE[p.type]}-${TYPE[q.type]}`]([p, q], {})
  // A plane's is told with its side: kept as a way, for the distance alone is asked.
  const X = m.X ?? scale(q.dir, m.base)
  const over = (a.radius ?? 0) + (b.radius ?? 0)
  return { base: anchor === 'near' ? -over : anchor === 'far' ? over : 0, X, by: 1 }
}
/** Their angle, 0 to 90, or of two flat faces the turn from one's way to the other's; null where one has no way. */
function angle(a, b) {
  if (a.type === 'point' || b.type === 'point') return null
  const [p, q] = ORDER.indexOf(a.type) <= ORDER.indexOf(b.type) ? [a, b] : [b, a]
  return { base: 0, by: 1, X: null, ...KINDS[`angle-${TYPE[p.type]}-${TYPE[q.type]}`]([p, q], {}) }
}
const valueOf = (m) => m.base + (m.X ? m.by * length(m.X) : 0)

/** What there is to read of one or two things: [{ what: 'distance' | 'angle' | 'diameter' | 'cone', of?: 'a' | 'b', read(a, b) }]. */
function asked(a, b, anchor) {
  const each = (s, of) => [...(s.radius ? [{ what: 'diameter', of, read: (x, y) => ({ base: 2 * (of === 'a' ? x : y).radius, X: null, by: 1 }) }] : []), ...(s.angle ? [{ what: 'cone', of, read: (x, y) => ({ base: (of === 'a' ? x : y).angle, X: null, by: 1 }) }] : [])]
  return [
    ...(b && distance(a, b, anchor) ? [{ what: 'distance', read: (x, y) => distance(x, y, anchor) }] : []),
    ...(b && angle(a, b) ? [{ what: 'angle', read: angle }] : []),
    ...each(a, 'a'),
    ...(b ? each(b, 'b') : []),
  ]
}

/** Where a reading's label and its line stand: a place on each, the feet of the shortest way where there is one. */
function feet(a, b, na, nb) {
  if (!b) return [a.type === 'point' ? a.at : na]
  const onto = (s, p) => (s.type === 'point' ? s.at : s.type === 'line' ? add(s.at, s.dir, dot(sub(p, s.at), s.dir)) : add(p, s.dir, -dot(sub(p, s.at), s.dir)))
  // Two lines that pass each other: where they come nearest.
  if (a.type === 'line' && b.type === 'line' && lean(a.dir, b.dir) > PARALLEL_DEG) {
    const n = cross(a.dir, b.dir)
    const d = sub(b.at, a.at)
    const t = dot(cross(d, b.dir), n) / dot(n, n)
    const s = dot(cross(d, a.dir), n) / dot(n, n)
    return [add(a.at, a.dir, t), add(b.at, b.dir, s)]
  }
  const p = a.type === 'point' ? a.at : b.type === 'point' ? onto(a, b.at) : onto(a, na)
  return [p, b.type === 'point' ? b.at : a.type === 'plane' && b.type === 'plane' && lean(a.dir, b.dir) > PARALLEL_DEG ? nb : onto(b, p)]
}
/** The place of a surface nearest to one, so that a label goes with a face that has moved. */
function onSurface(e, p) {
  if (e.kind === 'plane') return add(p, e.n, dot(sub(e.at, p), e.n))
  const foot = e.kind === 'sphere' ? e.at : add(e.at, e.axis, dot(sub(p, e.at), e.axis))
  const out = sub(p, foot)
  return length(out) > 1e-6 ? add(foot, unit(out), e.radius) : p
}
const placeOf = (ref, on, it) => (ref.what === 'scan' ? on.moved(ref) : ref.what === 'face' && it.faces[0].element ? onSurface(it.faces[0].element, ref.at) : (ref.near ?? ref.at ?? it.own.make(null).at))

/** What a thing is, for its name: { what, kind, by?, id? }. */
const isA = (ref) => ({ what: ref.what, ...(ref.what === 'element' ? { id: ref.id } : {}), ...(ref.what === 'face' ? { kind: ref.face.kind, ...(ref.face.element?.side ? { side: ref.face.element.side } : {}), ...(ref.face.by ? { by: ref.face.by } : {}) } : {}) })

/**
 * One reading as the part and the scan stand: { a, b (what they are), feet, values: [{ what, of?, unit, part, scan, u, why }] },
 * part and scan null where there is none; u: the scan's ±, or why it has none (trust.js); or { gone: ['a' | 'b'] }.
 * r: { a, b (or null), anchor }, as kept.
 */
export function read(r, on) {
  const [a, b] = [r.a, r.b].map((ref) => ref && standing(ref, on))
  const names = { a: isA(r.a), b: r.b ? isA(r.b) : null }
  const gone = [['a', a], ['b', b]].filter(([, s]) => s?.gone).map(([k]) => k)
  if (gone.length) return { ...names, gone, values: [] }
  const [pa, pb] = [a.own.make(null), b?.own.make(null) ?? null]
  // On the part: something of the part is in it. On the scan: every thing of it was read there; a size of one of the two, that one.
  const onPart = [r.a, r.b].some((ref) => ref && !['scan', 'element'].includes(ref.what))
  const onScan = a.scan && (!b || b.scan)
  const [sa, sb] = [a.scan?.make(null) ?? null, b?.scan?.make(null) ?? null]
  const sources = [...new Map([...(a.scan?.sources ?? []), ...(b?.scan?.sources ?? [])].map((s) => [s.id, s])).values()]
  const bare = a.bare ?? b?.bare ?? null
  const there = (q) => (q.of ? Boolean(q.of === 'a' ? sa : sb) : onScan)
  const values = (onPart || !onScan ? asked(pa, pb, r.anchor) : asked(sa, sb, r.anchor)).flatMap((q) => {
    const deg = ['angle', 'cone'].includes(q.what)
    const part = onPart ? q.read(pa, pb) : null
    const is = there(q) ? q.read(sa, sb) : null
    if (!part && !is) return []
    const told = is && (bare ? { why: bare } : trustOfValue((step) => q.read(sa && a.scan.make(step), sb && b.scan.make(step)), sources, { angle: deg, check: on.check }))
    return [{ what: q.what, ...(q.of ? { of: q.of } : {}), unit: deg ? '°' : 'mm', part: part && round(valueOf(part)), scan: is && round(valueOf(is)), ...(told?.u !== undefined ? { u: round(told.u) } : told ? { why: told.why } : {}) }]
  })
  const [fa, fb] = [placeOf(r.a, on, a), b ? placeOf(r.b, on, b) : null]
  return { ...names, ...(r.anchor && r.anchor !== 'centre' ? { anchor: r.anchor } : {}), feet: feet(pa, pb, fa, fb).map((p) => p.map((v) => round(v, 3))), values, ...(onScan ? {} : { unseen: true }) }
}

// ------------------------------------------------------------ in the worker

/**
 * What stands to be read (in the worker, scanwork.js): dir, the folder of the part's faces.bin; jobDir, the scan's readings;
 * live: the shape's own readings (live-scan.bin) are in dir; move: from where the scan's points were read to where it lies;
 * pose: the scan's; elements and rests: the engine's, with what each fit rests on; check: the scanner's last.
 */
function standFor({ dir, jobDir, live = false, move = null, pose = null, elements = [], rests = [], check = null }) {
  const file = path.join(dir, 'faces.bin')
  const part = fs.existsSync(file) ? readFaces(file) : null
  let ctx = null
  const context = () => {
    if (ctx) return ctx
    const own = readScan(jobDir)
    const step = Math.max(1, Math.ceil(own.count / POINTS))
    const count = Math.ceil(own.count / step)
    const scan = { count, positions: new Float32Array(3 * count), normals: own.normals && new Float32Array(3 * count), values: new Float32Array(count) }
    const readings = live ? floats(path.join(dir, 'live-scan.bin')) : null
    for (let i = 0, j = 0; i < own.count; i += step, j++) {
      scan.positions.set(placed(move, at3(own.positions, i)), 3 * j)
      if (own.normals) scan.normals.set(pointed(move, at3(own.normals, i)), 3 * j)
      scan.values[j] = readings?.length === 4 * count ? readings[4 * j + 3] : own.values[i]
    }
    // Moved since the readings were taken, and not measured again: by nearness alone.
    if (move && !readings) scan.values.fill(0)
    const stamp = [path.join(jobDir, 'deviation-scan.ply'), file].flatMap((f) => [fs.statSync(f).size, Math.round(fs.statSync(f).mtimeMs)]).concat(move ? [...move.r, ...move.t].reduce((s, v) => (s * 31 + Math.round(v * 1e6)) % 1e9, 7) : 0)
    return (ctx = { part, scan, laid: null, fits: new Map(), of: facesUnder(dir, scan, part, stamp) })
  }
  const byId = new Map(elements.map((e) => [e.id, e]))
  return {
    part,
    byId,
    rests: new Map(rests),
    check,
    moved: (ref) => placed(between(ref.pose, pose), ref.at),
    fits: ({ which, element }) => {
      if (!fs.existsSync(path.join(jobDir, 'deviation-scan.ply'))) return null
      return fitOf(context(), { which, element }).fit
    },
  }
}
const floats = (file) => {
  if (!fs.existsSync(file)) return null
  const b = fs.readFileSync(file)
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 4 * Math.floor(b.length / 4)))
}
/** A kept thing as the part has it now: found again from there after the next change. One that is gone stays as it was. */
function freshRef(part, ref) {
  if (!ref || !part) return ref
  const again = (r) => {
    const now = faceNow(part, r)
    return now ? faceRef(part, now.which[0]) : r
  }
  if (ref.what === 'face') return { ...ref, face: again(ref.face) }
  return ref.faces ? { ...ref, faces: ref.faces.map(again) } : ref
}

/**
 * Readings taken (in the worker): of picks, each { a, b, anchor } as the window says them (checkPick), or of ones kept.
 * Returns [{ kept: { a, b, anchor }, reading }] in their order. fresh: what is kept told as the part has it now (freshRef).
 */
export function takeReadings({ picks = [], kept = [], fresh = false, ...where }) {
  const on = standFor(where)
  const refs = [...picks.map((p) => ({ a: refOf(on.part, p.a, where), b: p.b ? refOf(on.part, p.b, where) : null, anchor: p.anchor ?? 'centre' })), ...kept]
  return refs.map((r) => {
    const reading = asWas(read(r, on), r.was)
    const seen = reading.values.filter((v) => v.scan !== null && !v.before)
    const was = seen.length ? { ...r.was, ...Object.fromEntries(seen.map((v) => [whatOf(v), { scan: v.scan, ...(v.u !== undefined ? { u: v.u } : v.why ? { why: v.why } : {}) }])) } : r.was
    return { kept: { ...r, ...(fresh ? { a: freshRef(on.part, r.a), b: freshRef(on.part, r.b) } : {}), ...(was ? { was } : {}) }, reading }
  })
}
const whatOf = (v) => (v.of ? `${v.what} ${v.of}` : v.what)
/** A value the scan has no longer under the part — a face was moved off it — as it was last read there: the scan has not changed. */
function asWas(reading, was) {
  if (!was) return reading
  return { ...reading, values: reading.values.map((v) => (v.scan === null && was[whatOf(v)] ? { ...v, ...was[whatOf(v)], before: true } : v)) }
}

// ------------------------------------------------------------ kept beside the part

const readJson = (file) => {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(doc?.list) ? doc : null
  } catch {
    return null
  }
}
const NONE = { version: 1, next: 1, list: [] }
/** The readings pinned, as they stand: the draft's, else the part's own: { next, list: [{ id, name, a, b, anchor }] }. */
export const pinnedIn = (dir) => readJson(path.join(dir, READINGS_DRAFT)) ?? keptIn(dir)
/** The part's own, as last kept. */
export const keptIn = (dir) => readJson(path.join(dir, READINGS_FILE)) ?? structuredClone(NONE)
export const hasPinDraft = (dir) => fs.existsSync(path.join(dir, READINGS_DRAFT))
const write = (dir, doc) => {
  // As the part has them: nothing of it to keep.
  if (JSON.stringify(doc.list) === JSON.stringify(keptIn(dir).list)) dropPinDraft(dir)
  else writeFileAtomic(path.join(dir, READINGS_DRAFT), JSON.stringify(doc))
}

const nameFrom = (name, was) => {
  const said = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
  return said || was
}
/** One pinned; its id. r: { a, b, anchor } as takeReadings gives kept. */
export function pin(dir, r, name = null) {
  const doc = pinnedIn(dir)
  if (doc.list.length >= MOST_PINNED) throw bad(`No more than ${MOST_PINNED} readings are kept.`)
  const id = doc.next
  write(dir, { ...doc, next: id + 1, list: [...doc.list, { id, name: nameFrom(name, `M${id}`), ...r }] })
  return id
}
/** One given another name, or, with name null, let go. False where there is none. */
export function repin(dir, id, name) {
  const doc = pinnedIn(dir)
  if (!doc.list.some((r) => r.id === id)) return false
  write(dir, { ...doc, list: name === null ? doc.list.filter((r) => r.id !== id) : doc.list.map((r) => (r.id === id ? { ...r, name: nameFrom(name, r.name) } : r)) })
  return true
}
/** The draft made the part's own; whether there was one. */
export function keepPins(dir) {
  if (!hasPinDraft(dir)) return false
  fs.renameSync(path.join(dir, READINGS_DRAFT), path.join(dir, READINGS_FILE))
  return true
}
export function dropPinDraft(dir) {
  fs.rmSync(path.join(dir, READINGS_DRAFT), { force: true })
}
