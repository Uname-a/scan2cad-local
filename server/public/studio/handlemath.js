// SPDX-License-Identifier: AGPL-3.0-only
// Where the handle of a tool's main number stands in the part, and what
// dragging it makes of the number (STUDIO.md W62), without the page: an arrow
// along an extrude's direction or a coil's axis, a dot on the circle a revolve turns, a dot
// where a round begins beside its edge. handle.js draws them and hears the
// mouse; places are in the part's axes, millimetres.

import { curvePoints } from '../sketchmath.js'
import { placed, pointed, rigidOf } from './rigid.js'
import { movedBy, runsOf, sidesOf } from './thinmaths.js'

const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k]
const sub = (p, q) => add(p, q, -1)
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
const unit = (p) => {
  const l = Math.hypot(...p)
  return l > 1e-9 ? p.map((x) => x / l) : null
}
const isPlace = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
export const getIn = (v, path) => path.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), v)

/** A sketch's piece as points in its plane: a round one in so many steps a turn. */
export function piecePoints(e, turn = 48) {
  const round = (c, r, from, sweep, n) => Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos(from + (sweep * i) / n), c[1] + r * Math.sin(from + (sweep * i) / n)])
  if (e.kind === 'line') return [e.a, e.b]
  if (e.kind === 'arc') return round(e.c, e.r, e.start, e.sweep, Math.max(2, Math.ceil((turn * Math.abs(e.sweep)) / (2 * Math.PI))))
  if (e.kind === 'circle') return round(e.c, e.r, 0, 2 * Math.PI, turn)
  return e.pts?.length > 1 ? curvePoints(e.pts, e.closed) : []
}

// ---- the number a drag gives

/** The step a drag goes by, mm, where a pixel is so many: 0.1, 0.2, 0.5, 1, …, of three pixels or a little more. */
export function stepAt(perPixel) {
  const least = Math.max(0.01, 3 * perPixel)
  const ten = 10 ** Math.floor(Math.log10(least) + 1e-9)
  return +(ten * [1, 2, 5, 10].find((k) => ten * k >= least * (1 - 1e-9))).toPrecision(1)
}
/** A number on its step, without the tail floating point leaves. */
export const onStep = (v, step) => +(Math.round(v / step) * step).toFixed(6) + 0

/** How far along a line (a point on it, a unit direction) it comes nearest to a ray { from, dir }; null where the ray runs along it. */
export function alongLine(ray, at, dir) {
  const d = unit(ray.dir)
  const b = dot(d, dir)
  const off = 1 - b * b
  if (off < 1e-4) return null
  const w = sub(at, ray.from)
  return (b * dot(d, w) - dot(dir, w)) / off
}

/** The place at an angle on a turn { centre, axis, start }: start a point, turned right-handed about the axis. */
export function turned(p, { centre, axis }, deg) {
  const a = (deg * Math.PI) / 180
  const w = sub(p, centre)
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const k = dot(axis, w) * (1 - c)
  const x = cross(axis, w)
  return centre.map((o, i) => o + w[i] * c + x[i] * s + axis[i] * k)
}

/**
 * The angle whose place on the turn lies nearest the pointer on the page, sought within a third of a turn of where it was, so that it
 * runs on round and stops at a whole turn instead of jumping to nothing. onPage(p): a point of the part's on the page.
 */
export function angleAt(turn, was, pointer, onPage) {
  const off = (deg, by) => {
    const [x, y] = onPage(turned(turn.start, turn, deg))
    // Seen edge on, two angles lie on one place: the nearer to where it was. Found, its last degrees are the pointer's alone.
    return Math.hypot(x - pointer[0], y - pointer[1]) + (by === 3 ? Math.abs(deg - was) / 100 : 0)
  }
  let best = was
  for (const by of [3, 0.1]) {
    const mid = best
    const reach = by === 3 ? 120 : 3
    for (let d = Math.max(0, mid - reach); d <= Math.min(360, mid + reach) + 1e-9; d += by) if (off(d, by) < off(best, by)) best = d
  }
  return best
}

// ---- where the handle stands

/** The sketch's regions a feature takes: all of them where it names none and there are several. */
export function regionsOf(sketch, want) {
  const all = sketch.regions ?? []
  if (want === undefined || want === 'all') return all
  if (want === 'largest') return all.length ? [all.reduce((a, b) => (b.area > a.area ? b : a))] : []
  const holding = ([u, v]) => all.filter((r) => u >= r.min[0] && u <= r.max[0] && v >= r.min[1] && v <= r.max[1]).sort((a, b) => a.area - b.area)[0]
  return (Array.isArray(want) ? want : []).map((w) => (typeof w === 'string' ? all.find((r) => r.key === w) : holding(Array.isArray(w) ? w : w.at))).filter(Boolean)
}

/** The pieces round the regions, as lines in the part; every piece that is no construction line where the regions do not say. */
function rimOf(sketch, regions) {
  const { origin, basisU, basisV } = sketch.frame
  const ids = new Set(regions.flatMap((r) => String(r.key).split('@')[0].split('.').map((x) => parseInt(x, 10))))
  const pieces = (sketch.sketch?.entities ?? []).filter((e) => !e.construction && e.kind !== 'point')
  const own = pieces.filter((e) => ids.has(e.id))
  return (own.length ? own : pieces).map((e) => piecePoints(e, 32).map(([u, v]) => add(add(origin, basisU, u), basisV, v)))
}
const inPlane = ({ origin, basisU, basisV }, [u, v]) => add(add(origin, basisU, u), basisV, v)
const middleOf = (lines) => {
  const all = lines.flat()
  return [0, 1, 2].map((k) => (Math.min(...all.map((p) => p[k])) + Math.max(...all.map((p) => p[k]))) / 2)
}

/**
 * The number at a path; undefined for an empty field, null where it is a formula this window cannot work out: one typed here. given: the
 * feature as it was opened, whose formulas the engine has worked out.
 */
function numberAt(value, path, given) {
  const formula = value.exprs?.[path]
  if (formula !== undefined) return given?.exprs?.[path] === formula ? (getIn(given, path) ?? null) : null
  const v = getIn(value, path)
  return v === undefined || v === '' ? undefined : typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * A face pulled or gone up to, by its field's path in the form: { at, normal, rim } as the view had it where it was picked (shell-stage.js
 * faceFrame), else as the feature says it, by its middle and the way it looks; or null.
 */
function faceAt(face, frame) {
  if (frame) return { rim: [], ...frame, normal: unit(frame.normal) }
  return isPlace(face?.centroid) && isPlace(face.dir) ? { at: face.centroid, normal: unit(face.dir), rim: [] } : null
}

/** What an extrude is made of: { at (a place in it), normal, rim }, from its sketch's regions or a body's face; or null. */
function profileOf({ value, sketch, faces }) {
  if (value.face) return faceAt(value.face.face, faces?.face)
  if (!sketch?.frame) return null
  if (value.thin) return bandOf(value.thin, sketch)
  const regions = regionsOf(sketch, value.regions)
  const rim = rimOf(sketch, regions)
  if (!rim.length) return null
  const main = regions.reduce((a, b) => (a && a.area >= b.area ? a : b), null)
  return { at: main?.inside ? inPlane(sketch.frame, main.inside) : middleOf(rim), normal: sketch.frame.normal, rim }
}

/** The wall along a sketch's lines, in place of its regions: the band's two sides, and its ends where the line is open. */
function bandOf({ thickness, side = 'both' }, { sketch, frame }) {
  const runs = runsOf(sketch?.entities ?? [])
  if (!runs.length || !(thickness > 0)) return null
  const place = (run) => run.map((p) => inPlane(frame, p))
  const rim = runs.flatMap((r) => {
    const [one, two] = sidesOf(thickness, side).map((by) => place(movedBy(r, by)))
    return r.closed ? [one, two] : [[...one, ...two.reverse(), one[0]]]
  })
  const [first] = runs
  const middle = place(first.run)
  return { at: middle.length > 2 ? middle[middle.length >> 1] : middleOf([middle]), normal: frame.normal, rim }
}

/** Where a plane an extrude goes up to lies with no offset, { at, normal }; null for one that takes none, or that is not known here. */
function planeOf(plane, { elements, faces }) {
  if (plane?.kind === 'world') return { at: placed(rigidOf(plane.pose), [0, 0, 0]), normal: pointed(rigidOf(plane.pose), ALONG[plane.axis]) }
  if (plane?.kind === 'bodyFace') return faceAt(plane.face, faces?.['extent.plane'])
  const fit = plane?.kind === 'plane' ? elements?.find((x) => x.id === plane.id || (plane.name && x.name === plane.name))?.fit : null
  return isPlace(fit?.normal) && isPlace(fit.center) ? { at: fit.center, normal: unit(fit.normal) } : null
}

/** Up to a plane: its offset is what is dragged, along the way the extrude goes. */
function upToPlane(given, { at, dir, rim }) {
  const { value } = given
  const plane = planeOf(value.extent.plane, given)
  const from = numberAt(value, 'extent.from', given.given)
  const now = numberAt(value, 'extent.plane.offset', given.given)
  const steep = plane?.normal ? dot(dir, plane.normal) : 0
  // Along the plane it is never reached.
  if (Math.abs(steep) < 0.02 || from === null || now === null) return null
  const start = from ?? 0
  const offset = now ?? 0
  /** How far a place has to go to lie in the plane with that offset. */
  const till = (p, off) => (off - dot(sub(p, plane.at), plane.normal)) / steep
  // Counted from where the plane itself is met, so that a mm along is so much of the offset.
  const foot = add(at, dir, till(at, 0))
  const base = start - till(at, 0)
  return { shape: 'arrow', what: 'offset', path: 'extent.plane.offset', value: now, at: foot, dir, along: offset / steep, base, scale: steep, whole: Math.abs(till(at, offset) - start) > 1e-9, rim, moves: [(p) => add(p, dir, start), (p) => add(p, dir, till(p, offset))] }
}

function extrudeHandle(given) {
  const { value } = given
  const { extent } = value
  if (!['distance', 'symmetric', 'toPlane', 'fromBody'].includes(extent?.kind)) return null
  const profile = profileOf(given)
  const dir = profile && unit(isPlace(value.direction) ? value.direction : profile.normal)
  if (!dir) return null
  const { at, rim } = profile
  if (extent.kind === 'toPlane') return upToPlane(given, { at, dir, rim })
  const sides = extent.kind === 'symmetric'
  const typed = extent.kind === 'distance'
  const from = typed ? numberAt(value, 'extent.from', given.given) : 0
  const path = sides ? 'extent.total' : 'extent.to'
  const now = numberAt(value, path, given.given)
  if (from === null || now === null) return null
  const start = from ?? 0
  const to = now ?? start
  const half = sides ? 0.5 : 1
  // From a body's skin, where it starts is the engine's to find: its end alone is shown.
  const places = sides ? [-to / 2, to / 2] : typed ? [start, to] : [to]
  return { shape: 'arrow', what: 'distance', path, value: now, at, dir, along: to * half, base: sides ? 0 : start, scale: 1 / half, ...(sides ? { over: 0 } : {}), whole: typed || sides ? to !== start : now !== undefined, rim, moves: places.map((k) => (p) => add(p, dir, k)) }
}

const ALONG = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
function axisOf(axis, sketch, elements) {
  if (axis?.kind === 'world') return { at: placed(rigidOf(axis.pose), [0, 0, 0]), dir: pointed(rigidOf(axis.pose), ALONG[axis.axis]) }
  if (axis?.kind === 'sketchLine') {
    const l = sketch.sketch?.entities?.find((e) => e.id === axis.entity && e.kind === 'line')
    if (!l) return null
    const [a, b] = [l.a, l.b].map((p) => inPlane(sketch.frame, p))
    return { at: a, dir: unit(sub(b, a)) }
  }
  const e = axis?.kind === 'element' ? elements.find((x) => x.id === axis.id || (axis.name && x.name === axis.name)) : null
  const dir = e?.fit?.dir ?? e?.fit?.axis ?? e?.fit?.normal
  return isPlace(dir) && isPlace(e.fit.center) ? { at: e.fit.center, dir: unit(dir) } : null
}

/** Turns of a coil the ghost shows at most, and its steps in all: past them it is drawn coarser, and its end no more. */
const GHOST_TURNS = 100
const GHOST_STEPS = 480

/** A coil's length, how far it climbs along the axis: dragged, its turns follow, the pitch as it is. */
function coilHandle({ value, line, start, foot, pitch, now, rim }) {
  // Held by a formula for its turns or its height, the angle is not what counts.
  if (value.exprs?.turns !== undefined || value.exprs?.height !== undefined) return null
  // The engine's own start, where no angle is typed: three turns.
  const deg = now ?? 1080
  const climb = Math.abs(pitch)
  const dir = pitch > 0 ? line.dir : line.dir.map((x) => -x)
  const turn = { centre: foot, axis: dir, start }
  const hand = value.leftHanded ? -1 : 1
  const shown = Math.min(deg, 360 * GHOST_TURNS)
  const n = Math.max(1, Math.ceil(Math.min((shown / 360) * 24, Math.max(GHOST_STEPS, (shown / 360) * 8))))
  const at = (k) => (p) => add(turned(p, turn, (hand * shown * k) / n), dir, (climb * shown * k) / n / 360)
  const long = (deg / 360) * climb
  return { shape: 'arrow', what: 'length', path: 'angleDeg', value: now, shown: long, turns: deg / 360, at: start, dir, along: long, base: 0, scale: 1, over: 0, most: 360000, slow: true, asks: (mm) => +((mm * 360) / climb).toFixed(2), whole: deg > 0, rim, moves: Array.from({ length: n + 1 }, (_, i) => at(i)) }
}

function revolveHandle({ value, given, sketch, elements }) {
  if (!sketch?.frame) return null
  const line = axisOf(value.axis, sketch, elements ?? [])
  const pitch = numberAt(value, 'pitch', given)
  const now = numberAt(value, 'angleDeg', given)
  if (!line?.dir || pitch === null || now === null || (!pitch && now > 360)) return null
  const rim = rimOf(sketch, regionsOf(sketch, value.regions))
  // On the outermost place of the outline, so that the circle lies outside the part.
  const foot = (p) => add(line.at, line.dir, dot(sub(p, line.at), line.dir))
  const far = (p) => Math.hypot(...sub(p, foot(p)))
  const start = rim.flat().reduce((a, b) => (a && far(a) >= far(b) ? a : b), null)
  if (!start || far(start) < 1e-6) return null
  if (pitch) return coilHandle({ value, line, start, foot: foot(start), pitch, now, rim })
  const deg = now ?? 360
  const turn = { centre: foot(start), axis: line.dir, start }
  const n = Math.max(1, Math.ceil(deg / 10))
  return { shape: 'turn', what: 'angle', path: 'angleDeg', value: now, deg, turn, over: 0, most: 360, whole: deg > 0, rim, moves: Array.from({ length: n + 1 }, (_, i) => (p) => turned(p, turn, (deg * i) / n)) }
}

/** edge: the place picked on it, { at, sides: [a, b] }, the ways square to the edge into its two faces (shell-stage.js edgeFrame). */
function roundHandle({ value, given, edge }) {
  const now = numberAt(value, 'radius', given)
  if (!edge || !(value.edges?.length || value.between?.every((x) => x?.length)) || now === null) return null
  const [a, b] = edge.sides
  const half = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / 2
  // Faces that all but run on into each other, or lie on each other, have no round to read a radius off.
  if (half < 0.05 || half > 1.5) return null
  const r = now ?? 0
  const back = r / Math.tan(half)
  // The round itself where it was picked: from one face to the other about its middle.
  const centre = add(edge.at, unit(add(a, b)), r / Math.sin(half))
  const [p, q] = [a, b].map((d) => sub(add(edge.at, d, back), centre))
  const open = Math.PI - 2 * half
  const arc = Array.from({ length: 17 }, (_, i) => add(p.map((x) => (x * Math.sin(open * (1 - i / 16))) / Math.sin(open)), q, Math.sin((open * i) / 16) / Math.sin(open))).map((x) => add(centre, x))
  return { shape: 'dot', what: 'radius', path: 'radius', value: now, at: edge.at, dir: a, along: back, base: 0, scale: Math.tan(half), over: 0, whole: r > 0, rim: r > 0 ? [arc] : [], moves: [(x) => x] }
}

/**
 * The edge a round of that radius was put on, { at, sides } as roundHandle takes it, from places on the round and the way the
 * part looks there, [{ p, n }]; null where it is no straight round of that radius. at lies half way along it.
 */
export function edgeOfRound(places, radius) {
  if (!(radius > 0) || places.length < 4) return null
  // Its two ends across: the places that look most apart.
  let [p, q] = [places[0], places[0]]
  for (let k = 0; k < 2; k++) {
    q = places.reduce((x, y) => (dot(y.n, p.n) < dot(x.n, p.n) ? y : x))
    p = places.reduce((x, y) => (dot(y.n, q.n) < dot(x.n, q.n) ? y : x))
  }
  const way = unit(cross(p.n, q.n))
  if (!way || dot(p.n, q.n) < -0.99 || places.some((x) => Math.abs(dot(x.n, way)) > 0.01)) return null
  const along = places.map((x) => dot(x.p, way))
  const middle = (Math.min(...along) + Math.max(...along)) / 2
  const [a, b] = [p, q].map((x) => add(x.p, way, middle - dot(x.p, way)))
  // Round an outer edge the part looks away from the round's middle, in a corner toward it.
  for (const out of [1, -1]) {
    const [c, d] = [add(a, p.n, -out * radius), add(b, q.n, -out * radius)]
    if (Math.hypot(...sub(c, d)) > 0.02 * radius + 1e-3) continue
    const at = add(c, add(p.n, q.n), (out * radius) / (1 + dot(p.n, q.n)))
    const sides = [a, b].map((x) => unit(sub(x, at)))
    return sides.every(Boolean) ? { at, sides } : null
  }
  return null
}

/**
 * The plane the scan is cut at (sketch-cut.js), dragged along its normal, or turned about the axis it goes through. cut:
 * { at: a place on the plane where its number is 0, dir, most } or { turn, most }.
 */
function cutHandle({ value, cut }) {
  if (!cut) return null
  const shown = { rim: [], moves: [], whole: false }
  if (cut.turn) return { shape: 'turn', what: 'angle', path: 'angleDeg', value: value.angleDeg, deg: value.angleDeg, turn: cut.turn, most: 360, ...shown }
  // Its head alone: from nought to where it stands is no length of anything.
  return { shape: 'arrow', what: 'distance', path: 'at', value: value.at, at: cut.at, dir: cut.dir, along: value.at, base: value.at, scale: 1, most: cut.most, ...shown }
}

const KINDS = { extrude: extrudeHandle, revolve: revolveHandle, fillet: roundHandle, cut: cutHandle }
/** Whether a kind has a handle at all, and whether it stands on its sketch. */
export const hasHandle = (kind) => Object.hasOwn(KINDS, kind)
/**
 * The handle of a feature as its form holds it, or null where it has none now: { shape: 'arrow' | 'turn' | 'dot', what, path (the
 * field's), value (undefined: none typed), over (more than this) and most, whole (there is something to build), rim and moves (the
 * ghost) } and for an arrow or a dot { at, dir, along (where it stands on that line), base, scale (the number for a mm along) },
 * for a turn { deg, turn }. Where what is dragged is not the field's own number (a coil's length, of its angle): shown, that
 * number, and asks, the field's for one of it. slow: too long in the building to be
 * asked for as it is dragged.
 * given: { value (what the form holds), given (the feature as it was opened), sketch, elements, edge, faces } — faces, by the
 * field's path ('face', 'extent.plane'), a face as the view had it where it was picked.
 */
export const handleOf = (kind, given) => KINDS[kind]?.(given) ?? null

/** The number for a place along the handle's line, or for an angle: on its step and within what the field takes. */
export function numberFor(h, reach, step) {
  const v = onStep(h.shape === 'turn' ? reach : reach * h.scale, step)
  const held = h.over !== undefined ? Math.max(step, v) : v
  return Math.min(h.most ?? Infinity, h.asks ? h.asks(held) : held)
}

/** The ghost: the outline carried through its moves, { triangles, lines } as flat lists of places. */
export function ghostOf({ rim, moves }) {
  const triangles = []
  const lines = []
  for (const run of rim) {
    const at = moves.map((m) => run.map(m))
    for (const side of new Set([at[0], at.at(-1)])) for (let i = 1; i < side.length; i++) lines.push(...side[i - 1], ...side[i])
    for (let k = 1; k < at.length; k++) for (let i = 1; i < run.length; i++) triangles.push(...at[k - 1][i - 1], ...at[k - 1][i], ...at[k][i], ...at[k - 1][i - 1], ...at[k][i], ...at[k][i - 1])
  }
  return { triangles, lines }
}
