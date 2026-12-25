// SPDX-License-Identifier: AGPL-3.0-only
// A curve in 3D as its box has it (PARITY.md X15; curveform.js is the box):
// the seven ways one is read off the scan, what a click does to each, what is
// still to be clicked, the engine's own words for it, the line it is drawn by
// and what is said of it. Nothing here calls the engine or the page.

import { mark, t, tn } from '../i18n.js'
import { lenText } from '../lengths.js'

const sub = (a, b) => a.map((x, i) => x - b[i])
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const unit = (v) => {
  const l = Math.hypot(...v)
  return l > 1e-9 ? v.map((x) => x / l) : null
}
const round = (p) => p.map((x) => Math.round(x * 1e4) / 1e4)

/** Where a curve comes from, in the order the box offers them. */
export const SOURCES = {
  points: mark('Points clicked'),
  crease: mark('A sharp edge of the scan'),
  rim: mark('The rim of a face'),
  meet: mark('Where two faces meet'),
  project: mark('A sketch projected on it'),
  tube: mark('The middle of a tube'),
  offset: mark('Beside another curve'),
}

/** How far under the wall clicked a tube is looked for from, mm. */
const UNDER = 0.3

/**
 * The box's state: { by, points, on ('scan', 'middle', 'free' or a body), follow, closed, at, near, open, sides (two of null,
 * { at }, { plane } or { body, face? }), start, dir, both, sketchId, way, curve, distance, smooth, more: what the engine
 * was told beside }. was: the state before another source was chosen, whose places go along where they serve.
 */
export function begun(by, was = null, given = {}) {
  const lines = ['points', 'crease']
  return {
    by,
    points: lines.includes(by) && lines.includes(was?.by) ? was.points : [],
    on: 'scan',
    follow: true,
    closed: false,
    at: null,
    near: null,
    open: false,
    sides: [null, null],
    start: null,
    dir: null,
    both: true,
    sketchId: given.sketchId ?? null,
    way: 'both',
    curve: given.curve ?? null,
    distance: 5,
    smooth: was?.smooth ?? false,
    more: {},
  }
}

/** The state of a curve there is. full: it whole. */
export function stateOf(full) {
  const { by, ...s } = full.source
  const state = { ...begun(by), smooth: full.smooth === true }
  // What it was not told is as the engine takes it.
  if (by === 'points') state.follow = s.on === 'middle'
  if (by === 'tube') state.both = false
  for (const [k, v] of Object.entries(s)) {
    if (k === 'sides') state.sides = v.map((x) => ('at' in x && x.angleDeg === undefined ? { at: x.at } : x))
    else if (k in state) state[k] = v
    else state.more[k] = v
  }
  return state
}

/** The source as the engine takes it, or null while something is still to be said (wants). */
export function sourceOf(s) {
  if (wants(s)) return null
  const more = s.more ?? {}
  const on = s.on === 'scan' ? {} : { on: s.on }
  const near = s.near ? { near: round(s.near) } : {}
  switch (s.by) {
    case 'points':
      return { by: 'points', points: s.points.map(round), on: s.on, ...(s.on === 'free' ? {} : { follow: s.follow }), ...(s.closed ? { closed: true } : {}), ...more }
    case 'crease':
      return { by: 'crease', points: s.points.map(round), ...more }
    case 'rim':
      return { by: 'rim', at: round(s.at), ...on, ...(s.open ? { open: true } : near), ...more }
    case 'meet':
      return { by: 'meet', sides: s.sides.map((x) => (x.at ? { ...x, at: round(x.at) } : x)), ...near, ...more }
    case 'project':
      return { by: 'project', sketchId: s.sketchId, ...on, way: s.way, ...more }
    case 'tube':
      return { by: 'tube', start: round(s.start), dir: round(s.dir), both: s.both, ...more }
    default:
      return { by: 'offset', curve: s.curve, distance: s.distance, ...on, ...more }
  }
}

/** What is still to be done before there is a curve, in a sentence, or null. */
export function wants(s) {
  switch (s.by) {
    case 'points': {
      const n = (s.closed ? 3 : 2) - s.points.length
      if (n <= 0) return null
      return s.points.length ? tn(n, 'Click one more place.', 'Click {n} more places.') : s.on === 'middle' ? t('Click along the tube, a place at a time.') : t('Click along where the curve is to go, a place at a time.')
    }
    case 'crease':
      return s.points.length ? null : t('Click a sharp edge of the scan.')
    case 'rim':
      return s.at ? null : s.open ? t('Click near the open edge of the scan.') : t('Click the face whose rim it is.')
    case 'meet': {
      const n = s.sides.filter((x) => !x).length
      if (n) return n === 2 ? t('Click one face and then the other, clear of the round between them.') : t('Click the other face.')
      return s.sides.every((x) => x.plane) ? t('Two planes meet in a line without end: click a face for one of them.') : null
    }
    case 'project':
      return s.sketchId ? null : t('Choose the sketch.')
    case 'tube':
      return !s.start ? t('Click the tube, then once more further along it.') : s.dir ? null : t('Click once more, further along the tube.')
    default:
      return !s.curve ? t('Choose the curve.') : s.distance ? null : t('Say how far beside it.')
  }
}

/** What clicks do once there is one, or null where they do nothing. */
export function mayGoOn(s) {
  if (s.by === 'points' || s.by === 'crease') return t('Click for another place, drag one, or take one out with Ctrl and a click. A click on the curve puts one between.')
  if (s.by === 'rim' && !s.open) return t('It has several rims? Click beside the one that is meant.')
  if (s.by === 'meet' && s.sides.some((x) => x.at)) return t('Drag either place, or click to put the last one elsewhere.')
  if (s.by === 'tube') return t('Click the tube again to begin elsewhere.')
  return null
}

/** The state with a click taken: at, the scan's or the body's place there, normal its way out; between: the click was on the curve, after so many of its places. */
export function clicked(s, at, { normal = null, between = null } = {}) {
  switch (s.by) {
    case 'points':
    case 'crease': {
      const i = between ?? s.points.length
      return { ...s, points: [...s.points.slice(0, i), at, ...s.points.slice(i)] }
    }
    case 'rim':
      return s.at && !s.open ? { ...s, near: at } : { ...s, at }
    case 'meet': {
      // Both there: the last one clicked goes where this click is, the first is dragged.
      const free = s.sides.findIndex((x) => !x)
      const i = free >= 0 ? free : s.sides[1]?.at ? 1 : s.sides[0]?.at ? 0 : -1
      return i < 0 ? s : { ...s, near: null, sides: s.sides.map((x, k) => (k === i ? { at } : x)) }
    }
    case 'tube': {
      if (!s.start || s.dir) return { ...s, start: normal ? at.map((x, i) => x - UNDER * normal[i]) : at, dir: null }
      const go = sub(at, s.start)
      // Along the wall: the second place is on it, the start under it.
      const out = normal ? dot(go, normal) : 0
      return { ...s, dir: unit(normal ? go.map((x, i) => x - out * normal[i]) : go) }
    }
    default:
      return s
  }
}

/** The places of the state that are shown and dragged: [{ key, at }]. */
export function spotsOf(s) {
  if (s.by === 'points' || s.by === 'crease') return s.points.map((at, key) => ({ key, at }))
  if (s.by === 'rim') return [...(s.at ? [{ key: 'at', at: s.at }] : []), ...(s.near && !s.open ? [{ key: 'near', at: s.near }] : [])]
  if (s.by === 'meet') return s.sides.flatMap((x, key) => (x?.at ? [{ key, at: x.at }] : []))
  return s.by === 'tube' && s.start ? [{ key: 'start', at: s.start }] : []
}
/** The state with one of those put elsewhere, or with null taken out. */
export function put(s, key, at) {
  if (s.by === 'points' || s.by === 'crease') return { ...s, points: s.points.flatMap((p, i) => (i !== key ? [p] : at ? [at] : [])) }
  if (s.by === 'meet') return { ...s, near: null, sides: s.sides.map((x, i) => (i === key ? (at ? { ...x, at } : null) : x)) }
  if (s.by === 'tube') return at ? { ...s, start: at } : { ...s, start: null, dir: null }
  return { ...s, [key]: at }
}
/** The place put last, for Backspace: its key, or undefined. */
export const lastSpot = (s) => (s.by === 'tube' && s.start ? 'start' : spotsOf(s).at(-1)?.key)

// ---- the line it is drawn by

/** How far along the curve the place nearest to p is, mm. planes: its stations ({ s, origin, normal }), length: all of it. */
export function stationNear(planes, length, closed, p) {
  const list = closed ? [...planes, { ...planes[0], s: length }] : planes
  let best = { off: Infinity, s: 0 }
  for (let i = 1; i < list.length; i++) {
    const run = lineThrough([list[i - 1], list[i]], false, 8)
    const got = nearestOn(p, run, (x) => x)
    if (!got || got.off >= best.off) continue
    const far = run.slice(1).map((q, k) => Math.hypot(...sub(q, run[k])))
    const all = far.reduce((a, b) => a + b, 0)
    const till = far.slice(0, got.i).reduce((a, b) => a + b, 0) + Math.hypot(...sub(got.at, run[got.i]))
    best = { off: got.off, s: list[i - 1].s + ((list[i].s - list[i - 1].s) * till) / (all || 1) }
  }
  return best.s
}
/**
 * How far along the curve each of a pattern's copies stands, the first at near: { at, step, left }, the way more of it is
 * left, round a closed one; with most, how many fit at the most, where not all of them do.
 */
export function standsAt({ near, length, closed }, count, step) {
  const back = !closed && near > length / 2
  const left = closed ? length : back ? near : length - near
  const each = step > 0 ? step : left / (closed ? count : count - 1)
  // Round a closed one the last does not come back onto the first.
  if (each * (count - 1) > left - (closed ? 1e-6 * length : -1e-4)) return { left, step: each, at: [], most: Math.floor((left + (closed ? -1e-6 * length : 1e-4)) / each) + 1 }
  const at = Array.from({ length: count }, (_, i) => near + (back ? -1 : 1) * i * each)
  return { left, step: each, at: at.map((s) => (closed ? s % length : Math.max(0, Math.min(length, s)))) }
}

/** So sharp a turn between two stations is a corner, not a bend. */
const CORNER = Math.cos((30 * Math.PI) / 180)
/**
 * The line through the stations the engine gives of a curve (reverse_plane_along_path: each { origin, normal }, normal
 * the way it goes there), as places along it. Between two it bends as they say; where they turn too sharply for that
 * there is a corner, drawn where the two ways meet. closed: from the last back to the first.
 */
export function lineThrough(planes, closed = false, steps = 4) {
  const list = closed ? [...planes, planes[0]] : planes
  const out = [list[0].origin]
  for (let i = 1; i < list.length; i++) {
    const [p, q, a, b] = [list[i - 1].origin, list[i].origin, list[i - 1].normal, list[i].normal]
    const go = sub(q, p)
    const far = Math.hypot(...go)
    if (far < 1e-9) continue
    if (dot(a, b) < CORNER) {
      const c = cornerOf(p, a, q, b, far)
      if (c) out.push(c)
    } else if (dot(a, b) < 0.999999) {
      for (let k = 1; k < steps; k++) {
        const u = k / steps
        const [h0, h1, g0, g1] = [2 * u ** 3 - 3 * u * u + 1, 3 * u * u - 2 * u ** 3, u ** 3 - 2 * u * u + u, u ** 3 - u * u]
        out.push(p.map((x, j) => h0 * x + h1 * q[j] + far * (g0 * a[j] + g1 * b[j])))
      }
    }
    out.push(q)
  }
  return out
}
/** Where the way on from p meets the way back from q, half way between where they pass each other; null where they do not meet between the two. */
function cornerOf(p, a, q, b, far) {
  const w = sub(q, p)
  const k = dot(a, b)
  const down = 1 - k * k
  if (down < 1e-6) return null
  const s = (dot(w, a) - k * dot(w, b)) / down
  const r = (k * dot(w, a) - dot(w, b)) / down
  if (s < 0 || r > 0 || s > 2 * far || -r > 2 * far) return null
  const [c, d] = [p.map((x, i) => x + s * a[i]), q.map((x, i) => x + r * b[i])]
  return Math.hypot(...sub(c, d)) > 0.1 * far ? null : c.map((x, i) => (x + d[i]) / 2)
}
/** A run of places as the ends of its segments, six numbers each. */
export function endsOf(run) {
  const out = new Float32Array(6 * Math.max(0, run.length - 1))
  for (let i = 1; i < run.length; i++) out.set([...run[i - 1], ...run[i]], 6 * (i - 1))
  return out
}

/** How far a place on the page is from a run of places: { off, i: the segment, at: the place there }. onPage: a place's own on the page, pixels. */
export function nearestOn(spot, run, onPage) {
  let best = null
  let a = run.length ? onPage(run[0]) : null
  for (let i = 1; i < run.length; i++) {
    const b = onPage(run[i])
    const d = sub(b, a)
    const u = Math.max(0, Math.min(1, dot(sub(spot, a), d) / (dot(d, d) || 1)))
    const off = Math.hypot(...a.map((x, k) => x + u * d[k] - spot[k]))
    if (off < (best?.off ?? Infinity)) best = { off, i: i - 1, at: run[i - 1].map((x, k) => x + u * (run[i][k] - x)) }
    a = b
  }
  return best
}
/** After how many of its places a segment of the drawn curve comes: where a place clicked on it goes. closed: what follows the last comes before the first. */
export function betweenAt(points, run, i) {
  const segment = (p) => {
    let best = [Infinity, 0]
    run.forEach((q, k) => {
      const d = Math.hypot(...sub(p, q))
      if (d < best[0]) best = [d, k]
    })
    return best[1]
  }
  return points.filter((p) => segment(p) <= i).length
}

// ---- what is said

/** A curve in words: how long, of what tube, how far off the scan it runs and where its places are not on it at all. c: the engine's reading of it. */
export function readingOf(c, on) {
  if (!c) return ''
  const mm = (v) => lenText(v, v < 1 ? 3 : 2)
  return [
    c.closed ? t('{length} long, closed', { length: mm(c.length) }) : t('{length} long', { length: mm(c.length) }),
    c.tubeSize ? t('in a tube Ø {size}', { size: mm(c.tubeSize) }) : '',
    // What it was laid on is what it was held against: a body's own face, not the scan there.
    c.offScan && typeof on === 'number' ? t('off the body by {rms} on average, {max} at most', { rms: mm(c.offScan.rms), max: mm(c.offScan.max) }) : c.offScan ? t('off the scan by {rms} on average, {max} at most', { rms: mm(c.offScan.rms), max: mm(c.offScan.max) }) : c.fit?.max ? t('off what it was read from by {max} at most', { max: mm(c.fit.max) }) : '',
  ].filter(Boolean).join(', ')
}

/** What a press on the view came to when it was let go: 'drag' with a place in hand, 'turn' where the pointer went on with none, which is no click where it ended; else 'click'. */
export const pressWas = ({ moved, far }) => (moved ? 'drag' : far ? 'turn' : 'click')

/** Why a curve does not build, from the engine's answer to a change of it or to a reading of it: its words, '' where it has none; null where it builds. */
export function whyNot(json) {
  const { status, message } = json?.result?.status ? json.result : (json ?? {})
  return status === 'failed' ? (message ?? '') : null
}

/** What this way of reading a curve does not do as well as it says, where that matters: a sentence, or ''. */
export function limitOf(s) {
  if (s.by === 'tube') return t('On a rough scan it ends a little short of the tube’s own ends: where what is swept along it has to reach something, move its end face on with “Move a face”.')
  if (s.by === 'rim' && s.near && typeof s.on === 'number') return t('If this rim goes with a change made above it, the curve takes the nearest one left and does not say so: look at it then.')
  if (s.by === 'offset' && s.on === 'scan') return t('Where it runs past the edge of the scan it can lie {far} off, though less is told: look there.', { far: lenText(0.2, 1) })
  return ''
}
