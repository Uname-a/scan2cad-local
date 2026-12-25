// SPDX-License-Identifier: AGPL-3.0-only
// A symmetric part built as half and its mirror (ROADMAP A2): the finished
// part cut at a plane through the middle of the scan's faces along X, Y or Z,
// one side kept, and that side mirrored back and joined — so the two sides
// are one design, a change to one made on both, and the part exactly
// symmetric where the scan was a little off. Each plane and side is tried and
// scored against the scan; the best is kept only where the part fits the scan
// as well as it did whole, about an axis whose two ends the scan shows. A
// turned part, symmetric about every plane through its axis, is left as its
// revolve has it; so is any plane through the axis of a round face of the
// part (a shaft's steps, a centred bore): cutting it there splits the round
// faces for nothing — on the bench shaft the review's fit fell 0.8 points.

import { solidAcross } from './scanholes.js'
import { cutSpline } from './splinecut.js'

const AXES = ['x', 'y', 'z']
const UNIT = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

/**
 * The plane square to an axis through the middle of the scan's end faces: ends[i] { lo, hi, from }. None
 * where an end was not seen as a face (from: 'bounds'): the scan does not show that side, so how well the
 * mirror fits it says nothing of the side the mirror would make up.
 */
export function middlePlane(ends, i) {
  const e = ends?.[i]
  if (!(Number.isFinite(e?.lo) && Number.isFinite(e?.hi) && e.hi > e.lo)) return null
  if (Array.isArray(e.from) && e.from.some((f) => f !== 'face')) return null
  const point = [0, 0, 0]
  point[i] = Number(((e.lo + e.hi) / 2).toFixed(4)) + 0
  return { kind: 'oriented', point, normal: UNIT[AXES[i]] }
}

/**
 * Whether a plane runs through the axis of one of the body's round faces that look out
 * (reverse.body.describe faceList: { kind, axis, center | centroid, radius, side }):
 * the axis in the plane, within 0.1 mm or 2 % of the radius. A shaft's steps or a boss
 * cut in two gain nothing; a bore centred on the plane is drawn as half its circle
 * (halveSketch), so it does not stop the mirror. A round face that does not say its side
 * is taken as looking out.
 */
export function throughRoundAxis(faces, plane) {
  const n = plane.normal
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  return (faces ?? []).some((f) => {
    if (f.kind !== 'cylinder' || !Array.isArray(f.axis) || f.side === 'bore') return false
    const c = f.center ?? f.centroid
    const l = Math.hypot(...f.axis)
    if (!Array.isArray(c) || !(l > 0)) return false
    if (Math.abs(dot(f.axis, n)) / l > 0.02) return false
    return Math.abs(dot(c.map((v, k) => v - plane.point[k]), n)) <= Math.max(0.1, 0.02 * (f.radius ?? 0))
  })
}

/** More of the part than this standing where a hole's mirror image would be, mm: the hole is on one side only. */
const ONE_SIDED = 0.5

/**
 * Whether one of the scan's holes, open on the body, has no image across a plane: a blind hole from above, or one that ends
 * in a cross bore. Half and its mirror would lose it or make a second, and the fit hardly says so: 0.4 % of a block's faces.
 */
async function holeOnOneSide({ tryCall, body, holes, plane }) {
  const image = (p) => {
    const off = 2 * p.reduce((s, v, k) => s + (v - plane.point[k]) * plane.normal[k], 0)
    return p.map((v, k) => v - off * plane.normal[k])
  }
  const solid = await solidAcross({ tryCall, body, holes: [...holes, ...holes.map((h) => ({ start: image(h.start), end: image(h.end), radius: h.radius }))] })
  return Boolean(solid) && holes.some((_, k) => solid[k] < ONE_SIDED && solid[k + holes.length] - solid[k] > ONE_SIDED)
}

/** The side kept in words: "+X", "−Y". */
export const sideWords = (axis, keep) => `${keep > 0 ? '+' : '−'}${axis.toUpperCase()}`

/**
 * The part as half and its mirror, where it fits the scan as well: ends, the
 * scan's face extents along X, Y, Z (profile.js faceExtents); score(): the
 * part's % within ±T as it stands; withinT: as it fits whole. Each plane and
 * side tried between checkpoints. holes: the scan's (scanholes.js); no plane one
 * of them has no image across is taken. Returns { axis, keep, withinT, tried } kept,
 * or null with the part as it was.
 */
export async function mirrorPart({ tryCall, body, ends, T, withinT, score, holes = [], log = () => {} }) {
  const tried = []
  const build = async (plane, keep) => {
    const cut = await tryCall('reverse_feature_add', { feature: { kind: 'cutPlane', name: 'Half', body, plane, keep }, detail: 'none' }, { quiet: true })
    if (!cut || (cut.json?.status ?? 'ok') !== 'ok') return false
    const m = await tryCall('reverse_feature_add', { feature: { kind: 'mirror', name: 'Mirror', body, plane, join: true }, detail: 'none' }, { quiet: true })
    return Boolean(m) && (m.json?.status ?? 'ok') === 'ok'
  }
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  for (const [i, axis] of AXES.entries()) {
    const plane = middlePlane(ends, i)
    if (!plane || throughRoundAxis(faces, plane)) continue
    if (holes.length && (await holeOnOneSide({ tryCall, body, holes, plane }))) {
      log(`Not mirrored about the ${axis.toUpperCase()} middle plane: a hole is on one side of it only`)
      continue
    }
    for (const keep of [1, -1]) {
      const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
      if (!mark) return null
      const ok = await build(plane, keep)
      const at = ok ? await score() : -1
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      tried.push({ axis, keep, withinT: at })
    }
  }
  const best = tried.reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  if (!best || best.withinT < withinT - 0.1) {
    if (best) log(`Not mirrored: as half and its mirror the part fits the scan less well (${best.withinT}% at best, about ${best.axis.toUpperCase()}, against ${withinT}%)`)
    return null
  }
  const plane = middlePlane(ends, AXES.indexOf(best.axis))
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  const ok = await build(plane, best.keep)
  const now = ok ? await score() : -1
  if (now < withinT - 0.1) {
    if (mark) await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return null
  }
  log(`Mirrored about the ${best.axis.toUpperCase()} middle plane: the ${sideWords(best.axis, best.keep)} half kept and mirrored (${now}% within ±${T} mm, ${withinT}% whole)`)
  return { axis: best.axis, keep: best.keep, at: plane.point[AXES.indexOf(best.axis)], withinT: now, tried }
}

/**
 * The planes a broken part may be the mirror of itself across: through the axis of each of its round faces that runs
 * along X, Y or Z, square to each other axis (a link's centre bore, a bracket's middle boss), and the scan's own
 * symmetry plane where it lies square to an axis (sym: { point, normal }). [{ i, point, normal }], one per place.
 */
export function brokenPlanes(faces, sym = null) {
  const out = []
  const add = (i, at) => {
    if (!Number.isFinite(at) || out.some((p) => p.i === i && Math.abs(p.point[i] - at) < 0.2)) return
    const point = [0, 0, 0]
    point[i] = Number(at.toFixed(4)) + 0
    out.push({ i, kind: 'oriented', point, normal: UNIT[AXES[i]] })
  }
  for (const f of faces ?? []) {
    const c = f.center ?? f.centroid
    const l = Math.hypot(...(f.axis ?? []))
    if (f.kind !== 'cylinder' || !Array.isArray(c) || !(l > 0)) continue
    const k = f.axis.findIndex((v) => Math.abs(v) / l > 0.999)
    if (k >= 0) for (const i of [0, 1, 2]) if (i !== k) add(i, c[i])
  }
  if (sym && Array.isArray(sym.normal) && Array.isArray(sym.point)) {
    const l = Math.hypot(...sym.normal)
    const i = sym.normal.findIndex((v) => Math.abs(v) / l > Math.cos((1 * Math.PI) / 180))
    if (i >= 0) add(i, sym.point[i])
  }
  return out
}

/** How far past the scan the mirror must make the part, mm, to have made up a missing piece. */
export const BROKEN_GAIN = 2
/** The broken side read in slices across the plane, at most this many, at least a millimetre thick. */
const SLICES = 12
/** A slice of it the mirror matches fits the scan at most this much worse than the part as scanned, % within ±T. */
const SIDE_LOSS = 1
/** The mirror matches the broken side from the plane out over this share of it at least: the rest is the break. */
const SIDE_SHARE = 0.5

/**
 * The scan on the side of a plane the mirror makes (side: −1 below it, 1 above) in slices from the plane out to where the
 * scan stops: [{ min, max, from, to }] (from, to: along axis i), or [] where that side is under 3 mm.
 */
export function brokenSlices(scan, i, at, side) {
  const end = side < 0 ? scan.min[i] : scan.max[i]
  const reach = side * (end - at)
  if (!(reach >= 3)) return []
  const n = Math.min(SLICES, Math.floor(reach))
  return Array.from({ length: n }, (_, k) => {
    const [a, b] = [at + (side * reach * k) / n, at + (side * reach * (k + 1)) / n]
    const min = [...scan.min]
    const max = [...scan.max]
    ;[min[i], max[i]] = [Math.min(a, b), Math.max(a, b)]
    return { min, max, from: a, to: b }
  })
}

/**
 * How far out from the plane the mirror matches the scan, mm: the slices (brokenSlices) from the plane out while each fits
 * as well as the part as scanned did (before, after: % within ±T each; an empty slice, below 0, matches).
 */
export function matchedReach(slices, before, after) {
  let k = 0
  while (k < slices.length && (before[k] < 0 || after[k] >= before[k] - SIDE_LOSS)) k++
  return k ? Math.abs(slices[k - 1].to - slices[0].from) : 0
}

/**
 * A broken part made whole by its mirror (a job marked broken, made whole): the part cut at a plane it is the mirror of
 * itself across (brokenPlanes), the side the scan shows more of kept and mirrored back. Kept where the part then reaches
 * past the scan on the other side (the piece that broke off) and the mirror fits the scan of that side, short of the break,
 * as well as the part as scanned did. scan: the scan's bounds { min, max }; score(within?): the part's % within ±T, of the
 * scan in a box when given one. Each plane tried between checkpoints, the best kept. Returns { axis, keep, at, withinT,
 * gain } or null with the part as it was.
 */
export async function wholeByMirror({ tryCall, body, scan, T, withinT, score, log = () => {} }) {
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  const fit = (await tryCall('element_construct', { kind: 'plane', method: 'plane-symmetry', name: 'Symmetry plane' }, { quiet: true }))?.json?.element
  if (fit?.id) await tryCall('element_set_visible', { element: fit.id, visible: false }, { quiet: true })
  const planes = brokenPlanes(faces, fit?.fit ? { point: fit.fit.center, normal: fit.fit.normal } : null)
  const boundsOf = async () => (await tryCall('reverse_body_describe', { body, edges: false, limit: 1 }, { quiet: true }))?.json?.bodies?.[0]?.bounds
  const build = async (plane, keep) => {
    const cut = await tryCall('reverse_feature_add', { feature: { kind: 'cutPlane', name: 'Half', body, plane: { kind: plane.kind, point: plane.point, normal: plane.normal }, keep }, detail: 'none' }, { quiet: true })
    if (!cut || (cut.json?.status ?? 'ok') !== 'ok') return false
    const m = await tryCall('reverse_feature_add', { feature: { kind: 'mirror', name: 'Mirror (whole again)', body, plane: { kind: plane.kind, point: plane.point, normal: plane.normal }, join: true }, detail: 'none' }, { quiet: true })
    return Boolean(m) && (m.json?.status ?? 'ok') === 'ok'
  }
  const tried = []
  for (const plane of planes) {
    const { i } = plane
    const at = plane.point[i]
    // The side the scan reaches further from the plane is the one that did not break; the other is made by the mirror.
    const keep = scan.max[i] - at >= at - scan.min[i] ? 1 : -1
    const slices = brokenSlices(scan, i, at, -keep)
    const reach = slices.length ? Math.abs(slices.at(-1).to - at) : 0
    const before = []
    for (const s of slices) before.push(await score({ min: s.min, max: s.max }))
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) return null
    const ok = await build(plane, keep)
    const b = ok ? await boundsOf() : null
    const gain = b ? (keep > 0 ? scan.min[i] - b.min[i] : b.max[i] - scan.max[i]) : 0
    const after = []
    if (gain >= BROKEN_GAIN) for (const s of slices) after.push(await score({ min: s.min, max: s.max }))
    const matched = after.length ? matchedReach(slices, before, after) : 0
    const now = slices.length && matched >= Math.max(1, SIDE_SHARE * reach) ? await score() : -1
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    tried.push({ plane, keep, gain, matched, reach, withinT: now })
  }
  const best = tried.filter((t) => t.withinT >= 0).reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  const r1 = (v) => Math.round(v * 10) / 10
  const words = (t) => `${AXES[t.plane.i].toUpperCase()} = ${t.plane.point[t.plane.i]}: ${r1(t.gain)} mm past the scan, the scan of that side matched ${r1(t.matched)} of ${r1(t.reach)} mm out`
  if (!best) {
    log(`Not made whole: no plane the part is the mirror of itself across makes up a missing piece and matches the scan of that side (${tried.map(words).join('; ')})`)
    return null
  }
  // The build meant to stay between checkpoints too: a cut that stood without its mirror was left on the part, half of
  // it gone, when the mirror failed (AUDIT-2026-11-30 V14).
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  const ok = await build(best.plane, best.keep)
  const now = ok ? await score() : -1
  if (now < 0) {
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    log(`Not made whole: the mirror across ${words(best)} would not build again; the part left as it was`)
    return null
  }
  const axis = AXES[best.plane.i]
  log(`Made whole: the ${sideWords(axis, best.keep)} side kept and mirrored across ${words(best)} (the rest is the break); the part ${now}% within ±${T} mm, ${withinT}% as scanned with its break`)
  return { axis, keep: best.keep, at: best.plane.point[best.plane.i], withinT: now, gain: Math.round(best.gain * 100) / 100, matched: r1(best.matched) }
}

// ---------------------------------------------------------------------------
// The half from the start: each kept sketch the mirror plane runs square
// through cut to the kept side and closed along the plane, so its sizes are
// one half's and the mirror makes the other — not a whole outline whose far
// side the cut throws away, sizes and all.

/** A point this near the mirror line lies on it, mm. */
const ON_LINE = 1e-3
/** A region's point moved at least this far onto the kept side, mm. */
const INTO_HALF = 0.5
/** A round piece cut by the mirror line with its centre this near it is centred on it, mm. */
const CENTRED = 0.02
/** The centreline drawn this far past the half's closing lines, mm: its ends on no other piece's. */
const CENTRELINE_PAST = 5

const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1]

/** The ids of the entities a constraint names: { entity }, { p: { entity } }, lists of them. */
function namedEntities(c) {
  const out = new Set()
  const walk = (v, key) => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, key))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k)
    else if (Number.isInteger(v) && /^(entity|entities|line|curve|a|b|of|to|with)$/.test(key ?? '')) out.add(v)
  }
  for (const [k, v] of Object.entries(c)) if (k !== 'id' && k !== 'value') walk(v, k)
  return out
}

/**
 * A relation as it holds on a sketch cut in half, or null where it does not. dropped: the ids of the pieces gone; cut:
 * id → { line, gone }, whether the piece cut is a line and which of its ends ('a', 'b') went; at, where its points are
 * others' now: its old point's name → { entity, at }; curve: it is a spline. A cut piece lies where it lay, so its
 * direction, its radius, its centre and what meets the end it keeps all hold; its length, its middle, a point held
 * between its ends or on a spline, and what met the end cut off do not.
 */
function onHalf(c, { cut, dropped }) {
  const ids = [...namedEntities(c)]
  if (ids.some((id) => dropped.has(id))) return null
  const on = ids.filter((id) => cut.has(id))
  if (!on.length) return c
  if (c.kind === 'length' || c.bounded) return null
  if (c.kind === 'equal' && on.some((id) => cut.get(id).line)) return null
  const out = { ...c }
  for (const [k, p] of Object.entries(c)) {
    const piece = p && typeof p === 'object' && p.at !== undefined ? cut.get(p.entity) : null
    if (piece?.at) {
      out[k] = piece.at.get(p.at)
      if (!out[k]) return null
    } else if (piece && !(p.at === 'center' ? !piece.line : (p.at === 'a' || p.at === 'b') && !piece.gone.has(p.at))) return null
  }
  return Number.isInteger(c.on?.curve) && cut.get(c.on.curve)?.curve ? null : out
}

/**
 * The relations as they hold on the half. A spline is held tangent to a piece where an end of it meets that piece's: so
 * is each part of a cut one, where that end was kept.
 */
function relationsOnHalf(constraints, { cut, dropped }) {
  const held = constraints.flatMap((c) => onHalf(c, { cut, dropped }) ?? [])
  const isCurve = (id) => Boolean(cut.get(id)?.curve)
  return held.flatMap((c) => {
    if (c.kind !== 'tangent' || !(isCurve(c.a) || isCurve(c.b))) return [c]
    // Which piece of each stands at the joint: read off the joints still held between the two.
    const parts = (id) => (cut.get(id)?.at ? [...new Set([...cut.get(id).at.values()].map((p) => p.entity))] : [id])
    for (const a of parts(c.a)) for (const b of parts(c.b)) if (held.some((j) => j.kind === 'coincident' && ((j.p.entity === a && j.q.entity === b) || (j.p.entity === b && j.q.entity === a)))) return [{ ...c, a, b }]
    return []
  })
}

/** Points along an arc { c, r, start, sweep } (radians), its ends among them. */
const arcPoints = (e, k = 16) =>
  Array.from({ length: k + 1 }, (_, i) => {
    const a = e.start + (e.sweep * i) / k
    return [e.c[0] + e.r * Math.cos(a), e.c[1] + e.r * Math.sin(a)]
  })

const TAU = 2 * Math.PI

/**
 * The part of a circle or an arc { c, r[, start, sweep] } (radians, counter-clockwise) on the kept side, side(p) ≥ 0:
 * 'all', 'none', or the arcs of it kept, in order: [{ start, sweep }] — two where an arc crosses the line twice with its
 * middle past it.
 */
function keptArc(e, side) {
  // side() is affine: its value at the centre and its gradient give where the circle meets the line.
  const s0 = side(e.c)
  const g = [side([e.c[0] + 1, e.c[1]]) - s0, side([e.c[0], e.c[1] + 1]) - s0]
  const gl = Math.hypot(g[0], g[1])
  const whole = e.kind === 'circle' ? { start: 0, sweep: TAU } : { start: e.start, sweep: Math.min(e.sweep, TAU) }
  if (!(gl > 0)) return 'all'
  // A point at angle θ: side = s0 + r·gl·cos(θ − mid), kept within mid ± half.
  const cosHalf = -s0 / (e.r * gl)
  if (cosHalf <= -1 + ON_LINE / e.r) return 'all'
  if (cosHalf >= 1 - ON_LINE / e.r) return 'none'
  const mid = Math.atan2(g[1], g[0])
  const half = Math.acos(cosHalf)
  if (e.kind === 'circle') return [{ start: mid - half, sweep: 2 * half }]
  // The kept span's start brought within one turn after the arc's, and the arc's span met with it and the turn before.
  const k0 = whole.start + ((((mid - half - whole.start) % TAU) + TAU) % TAU)
  const end = whole.start + whole.sweep
  const pieces = [k0 - TAU, k0]
    .map((k) => [Math.max(k, whole.start), Math.min(k + 2 * half, end)])
    .filter(([a, b]) => b - a > ON_LINE / e.r)
  if (!pieces.length) return 'none'
  if (pieces[0][0] - whole.start <= ON_LINE / e.r && end - pieces[0][1] <= ON_LINE / e.r) return 'all'
  return pieces.map(([a, b]) => ({ start: a, sweep: b - a }))
}

/** The pieces a sketch's relations hold on one centre with piece id, itself among them. */
function roundCentre(constraints, id) {
  const out = new Set([id])
  for (let n = 0; n !== out.size; ) {
    n = out.size
    for (const c of constraints) {
      const pair = c.kind === 'concentric' ? [c.a, c.b] : c.kind === 'coincident' && c.p?.at === 'center' && c.q?.at === 'center' ? [c.p.entity, c.q.entity] : []
      if (pair.some((x) => out.has(x))) for (const x of pair) out.add(x)
    }
  }
  return out
}

/**
 * A sketch (its entities and constraints) cut to one side of a line in its plane: side(p) = (n·p − c)·keep ≥ 0 is
 * kept. A line across it is cut where it crosses, one wholly past it dropped, a circle or an arc wholly past it
 * dropped, a circle across it the arc of it on the kept side, an arc across it cut so — into two of one centre and one
 * radius where its middle lies past it — and a spline too (splinecut.js); the open ends left on the line
 * closed in pairs along it. The relations that still hold are kept (relationsOnHalf). The closing lines are joined to the
 * ends they close and held along a fixed centreline on the mirror line, a round piece cut through its middle with its
 * centre on it: a size changed then moves the half's far side, never its middle off the mirror plane, where the half and
 * its mirror would come apart. Returns { sketch, cut, dropped, closed } — or null where a piece of a kind not
 * known crosses it, or nothing changes.
 */
export function halveSketch(sketch, { n, c, keep }) {
  const side = (p) => (dot2(n, p) - c) * keep
  const ents = []
  const cut = new Map()
  const dropped = new Set()
  let next = Math.max(sketch.nextId ?? 0, ...[...(sketch.entities ?? []), ...(sketch.constraints ?? [])].map((x) => (x.id ?? 0) + 1))
  const same = []
  for (const e of sketch.entities ?? []) {
    if (e.construction) {
      ents.push(e)
      continue
    }
    if (e.kind === 'line') {
      const [sa, sb] = [side(e.a), side(e.b)]
      if (sa >= -ON_LINE && sb >= -ON_LINE) ents.push(e)
      else if (sa <= ON_LINE && sb <= ON_LINE) dropped.add(e.id)
      else {
        const t = sa / (sa - sb)
        const x = [e.a[0] + t * (e.b[0] - e.a[0]), e.a[1] + t * (e.b[1] - e.a[1])]
        ents.push(sa > 0 ? { ...e, b: x } : { ...e, a: x })
        cut.set(e.id, { line: true, gone: new Set([sa > 0 ? 'b' : 'a']) })
      }
      continue
    }
    if (e.kind === 'circle' || (e.kind === 'arc' && Array.isArray(e.c) && e.r > 0 && Number.isFinite(e.start) && e.sweep > 0)) {
      // A circle across the line is the arc of it on the kept side; an arc across it is cut to that arc.
      const k = keptArc(e, side)
      if (k === 'all') ents.push(e)
      else if (k === 'none') dropped.add(e.id)
      else {
        const [first, second] = k
        const last = second ?? first
        ents.push({ ...e, kind: 'arc', ...first })
        const eps = ON_LINE / e.r
        const gone = e.kind === 'circle' ? ['a', 'b'] : [...(first.start - e.start > eps ? ['a'] : []), ...(e.start + e.sweep - last.start - last.sweep > eps ? ['b'] : [])]
        cut.set(e.id, { line: false, gone: new Set(gone) })
        if (second) {
          const id = next++
          ents.push({ ...e, id, kind: 'arc', ...second })
          const at = [['center', { entity: e.id, at: 'center' }], ['a', { entity: e.id, at: 'a' }], ['b', { entity: id, at: 'b' }]]
          Object.assign(cut.get(e.id), { at: new Map(at.filter(([end]) => !gone.includes(end))) })
          cut.set(id, { line: false, gone: new Set(['a', ...(gone.includes('b') ? ['b'] : [])]) })
          same.push({ kind: 'concentric', a: e.id, b: id }, { kind: 'equal', a: e.id, b: id })
        }
      }
      continue
    }
    if (e.kind === 'spline' && Array.isArray(e.pts)) {
      const k = cutSpline(e, side, ON_LINE)
      if (k === 'all') ents.push(e)
      else if (k === 'none') dropped.add(e.id)
      else if (!k) return null
      else {
        const { closed: _closed, startDir: _start, endDir: _end, points, ...rest } = e
        const last = e.pts.length - 1
        const at = new Map()
        k.forEach(({ of, ...piece }, i) => {
          const id = i ? next++ : e.id
          // The scan's points it settles on: its own side's.
          ents.push({ ...rest, id, ...piece, ...(points ? { points: points.filter((p) => side(p) >= 0) } : {}) })
          for (const [was, now] of of) at.set(e.closed || (was > 0 && was < last) ? `p${was}` : was ? 'b' : 'a', { entity: id, at: now === 0 ? 'a' : now === piece.pts.length - 1 ? 'b' : `p${now}` })
        })
        cut.set(e.id, { line: false, curve: true, gone: new Set(), at })
      }
      continue
    }
    const pts = [e.a, e.b, e.c, ...(Array.isArray(e.points) ? e.points : [])].filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    if (!pts.length) return null
    const s = pts.map(side)
    if (s.every((x) => x >= -ON_LINE)) ents.push(e)
    else if (s.every((x) => x <= ON_LINE)) dropped.add(e.id)
    else return null
  }
  if (!cut.size && !dropped.size) return null
  // The ends left open on the line: a kept piece's end there that meets no other kept piece's.
  const endsOf = (e) => (e.kind === 'line' ? [e.a, e.b] : e.kind === 'arc' && Array.isArray(e.c) ? arcPoints(e, 1) : e.kind === 'spline' && !e.closed && Array.isArray(e.pts) ? [e.pts[0], e.pts.at(-1)] : [])
  const all = ents.filter((e) => !e.construction).flatMap((e) => endsOf(e).map((p, i) => ({ p, id: e.id, at: 'ab'[i] })))
  const ends = []
  for (const { p, id, at } of all) {
    if (Math.abs(side(p)) > ON_LINE) continue
    if (all.some((q) => q.id !== id && Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) <= ON_LINE)) continue
    ends.push({ p, id, at })
  }
  if (ends.length % 2) return null
  const along = [-n[1], n[0]]
  ends.sort((p, q) => dot2(p.p, along) - dot2(q.p, along))
  const closing = []
  const joins = []
  for (let i = 0; i < ends.length; i += 2) {
    const [p, q] = [ends[i], ends[i + 1]]
    if (Math.hypot(q.p[0] - p.p[0], q.p[1] - p.p[1]) <= ON_LINE) continue
    const id = next++
    closing.push({ id, kind: 'line', a: p.p, b: q.p })
    joins.push([p, { entity: id, at: 'a' }], [q, { entity: id, at: 'b' }])
  }
  const constraints = relationsOnHalf(sketch.constraints ?? [], { cut, dropped })
  for (const c of same) constraints.push({ id: next++, ...c })
  const guide = []
  if (closing.length) {
    const past = (p, by) => [p[0] + by * along[0], p[1] + by * along[1]]
    const line = next++
    guide.push({ id: line, kind: 'line', a: past(ends[0].p, -CENTRELINE_PAST), b: past(ends.at(-1).p, CENTRELINE_PAST), construction: true, fixed: true })
    for (const l of closing) constraints.push({ id: next++, kind: 'collinear', line: l.id, on: { line } })
    for (const [e, q] of joins) constraints.push({ id: next++, kind: 'coincident', p: { entity: e.id, at: e.at }, q })
    // One of the pieces round one centre is enough: a second held there too would say it twice.
    const held = new Set()
    for (const e of ents) {
      if (cut.get(e.id)?.line !== false || cut.get(e.id).curve || Math.abs(side(e.c)) > CENTRED || held.has(e.id)) continue
      constraints.push({ id: next++, kind: 'pointOn', p: { entity: e.id, at: 'center' }, on: { line } })
      for (const id of roundCentre(constraints, e.id)) held.add(id)
    }
  }
  return { sketch: { ...sketch, entities: [...ents, ...closing, ...guide], constraints, nextId: next }, cut: (sketch.entities ?? []).filter((e) => cut.has(e.id)).length, dropped: dropped.size, closed: closing.length }
}

/** A region's point on the kept side: mirrored across the line if past it, then at least INTO_HALF in from it. */
export function intoHalf(p, { n, c, keep }) {
  let q = [...p]
  const s = (dot2(n, q) - c) * keep
  if (s < 0) q = [q[0] - 2 * s * keep * n[0], q[1] - 2 * s * keep * n[1]]
  const s2 = (dot2(n, q) - c) * keep
  if (s2 < INTO_HALF) q = [q[0] + (INTO_HALF - s2) * keep * n[0], q[1] + (INTO_HALF - s2) * keep * n[1]]
  return q.map((v) => Number(v.toFixed(4)) + 0)
}

/**
 * The kept sketches as halves (halveSketch), the part mirrored across plane { point, normal } keeping side keep:
 * each sketch whose plane the mirror plane stands square to, and the extrudes taking it given their regions by
 * points on the kept side. Each kept where the part still fits the scan as well (score() within 0.1 of withinT) and
 * stays one closed body; else taken back and left whole. Returns { sketches: [names], left: [names], withinT } or null.
 */
export async function halveSketches({ tryCall, body, sketches, plane, keep, withinT, score, log = () => {} }) {
  const features = (await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []
  const extrudes = []
  for (const g of features.filter((x) => x.kind === 'extrude')) {
    const full = (await tryCall('reverse_feature_list', { feature: g.id, detail: 'full' }, { quiet: true }))?.json
    if (full) extrudes.push(full)
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const done = []
  const left = []
  let now = withinT
  for (const name of sketches) {
    const f = (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json
    if (!f?.sketch || !f.plane) continue
    const frame = (await tryCall('reverse_plane_describe', { plane: f.plane }, { quiet: true }))?.json
    if (!Array.isArray(frame?.basisU) || !Array.isArray(frame?.basisV) || !Array.isArray(frame?.origin)) continue
    const n = [dot(plane.normal, frame.basisU), dot(plane.normal, frame.basisV)]
    // The mirror plane square to the sketch's: its normal lies in the sketch's plane.
    if (Math.hypot(...n) < 0.999) continue
    const line = { n, c: dot(plane.point.map((v, k) => v - frame.origin[k]), plane.normal), keep }
    const half = halveSketch(f.sketch, line)
    if (!half) continue
    // The extrudes taking it: their regions by points (a key's region by the point inside it the sketch gives), moved onto the kept side.
    const users = []
    let byKeys = false
    for (const full of extrudes) {
      if (full.sketchId !== f.id || full.regions === 'all' || full.regionPick?.given === 'all') continue
      // Picked by points, or by the regions' keys: each key's region by the point the sketch gives inside it.
      const given = [full.regionPick?.given].flat().map((x) => x?.at).filter((p) => Array.isArray(p))
      const keys = Array.isArray(full.regions) ? full.regions : []
      const inside = keys.map((k) => f.regions?.find((r) => r.key === k)?.inside).filter((p) => Array.isArray(p))
      const points = given.length ? given : keys.length && inside.length === keys.length ? inside : null
      if (!points) byKeys = true
      else users.push({ id: full.id, regions: points.map((p) => ({ at: intoHalf(p, line) })) })
    }
    if (byKeys) continue
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) break
    let ok = Boolean(await tryCall('reverse_feature_update', { feature: f.id, set: { sketch: { ...half.sketch, infer: false } } }, { quiet: true }))
    for (const u of users) ok = ok && Boolean(await tryCall('reverse_feature_update', { feature: u.id, set: { regions: u.regions } }, { quiet: true }))
    const at = ok ? await score() : -1
    const one = ok && ((await tryCall('reverse_body_check', { body }, { quiet: true }))?.json?.bodies ?? []).every((b) => b.closed !== false && (b.solids ?? 1) <= 1)
    if (one && at >= withinT - 0.1) {
      done.push({ name, ...half })
      now = at
    } else {
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      left.push(name)
    }
  }
  if (!done.length) {
    if (left.length) log(`The sketches left whole: as halves the part fits the scan less well`)
    return null
  }
  log(`Drawn as half: ${done.map((d) => `${d.name} (${d.cut} cut at the mirror plane, ${d.dropped} past it left out)`).join('; ')}${left.length ? `; ${left.join(', ')} left whole, fitting less well as half` : ''}; ${now}% within tolerance`)
  return { sketches: done.map((d) => d.name), left, withinT: now }
}
