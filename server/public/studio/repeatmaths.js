// SPDX-License-Identifier: AGPL-3.0-only
// Features repeated (PARITY.md X20): where the copies lie, how well the scan
// shows each, and the engine's pattern of them. That repeats what each feature
// took from its body and put on it, so that the rounds and holes of a pocket go
// along, and leaves out the copies named. Nothing here calls the engine.

import { t, tn } from '../i18n.js'
import { signedDistance, triangleTree } from '../mesh/signed.js'

const RAD = Math.PI / 180
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a) || 1
  return a.map((x) => x / l)
}

// ---- where the copies lie

/** The turn between two neighbours, degrees: a full turn is shared by all, less by those between the first and the last. */
export const pitchOf = ({ count, span }) => (count < 2 ? 0 : Math.abs(Math.abs(span) - 360) < 1e-6 ? span / count : span / (count - 1))

/**
 * The copies of how: { mode: 'round' | 'row' | 'grid', axis: { origin, dir }, count, span (degrees) or step (mm), axis2, count2, step2 },
 * or { mode: 'curve', frames: the planes across the curve where they stand (curveline.js), turn }.
 * [{ k: its number, 0 the features themselves, i, j, deg?, by?, to? }]: turned about the axis, moved, or carried from the first frame to its own.
 */
export function copiesOf(how) {
  const out = []
  if (how.mode === 'curve') return how.frames.map((f, k) => ({ k, i: k, j: 0, ...(how.turn ? { to: [how.frames[0], f] } : { by: f.origin.map((x, a) => x - how.frames[0].origin[a]) }) }))
  if (how.mode === 'round') {
    const pitch = pitchOf(how)
    for (let i = 0; i < how.count; i++) out.push({ k: i, i, j: 0, deg: i * pitch })
    return out
  }
  const [d, e] = [unit(how.axis.dir), how.mode === 'grid' ? unit(how.axis2.dir) : [0, 0, 0]]
  const rows = how.mode === 'grid' ? how.count2 : 1
  for (let j = 0; j < rows; j++) for (let i = 0; i < how.count; i++) out.push({ k: j * how.count + i, i, j, by: d.map((x, a) => x * i * how.step + e[a] * j * (how.step2 ?? 0)) })
  return out
}

/** What a copy does to a place, and to a way: { at(p), way(n) }. */
export function motionOf(copy, axis) {
  if (copy.by) return { at: (p) => p.map((x, i) => x + copy.by[i]), way: (n) => n }
  if (copy.to) {
    const [a, b] = copy.to
    const way = (v) => ['basisU', 'basisV', 'normal'].reduce((s, k) => s.map((x, i) => x + dot(a[k], v) * b[k][i]), [0, 0, 0])
    return { way, at: (p) => way(p.map((x, i) => x - a.origin[i])).map((x, i) => x + b.origin[i]) }
  }
  const u = unit(axis.dir)
  const [c, s] = [Math.cos(copy.deg * RAD), Math.sin(copy.deg * RAD)]
  const way = (v) => {
    const w = cross(u, v)
    const along = dot(u, v) * (1 - c)
    return v.map((x, i) => x * c + w[i] * s + u[i] * along)
  }
  return { way, at: (p) => way(p.map((x, i) => x - axis.origin[i])).map((x, i) => x + axis.origin[i]) }
}

// ---- how the scan shows them

/** Places spread over some of the part's faces, and the way it looks there: { P, N }, three numbers each. read: the part's { positions, index }; tris: the faces' runs [from, n]; most: about so many. */
export function samplesOf({ positions, index }, tris, most = 400) {
  const at = (i, k) => positions[3 * (index ? index[i] : i) + k]
  const list = []
  let all = 0
  for (const [from, n] of tris)
    for (let q = from; q < from + n; q++) {
      const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((k) => at(3 * q + j, k)))
      const cr = cross(b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k]))
      const area = Math.hypot(...cr) / 2
      if (area > 1e-9) list.push({ a, b, c, n: unit(cr), area }), (all += area)
    }
  const [P, N] = [[], []]
  for (const { a, b, c, n, area } of list) {
    const m = Math.max(1, Math.round((most * area) / all))
    for (let i = 0; i < m; i++) {
      // Spread evenly over the triangle, the same each time.
      const [u, v] = [Math.sqrt((i + 0.5) / m), (0.5 + i * 0.618034) % 1]
      P.push(...a.map((x, k) => (1 - u) * x + u * (1 - v) * b[k] + u * v * c[k]))
      N.push(...n)
    }
  }
  return { P, N }
}

/** The middle of a face by its triangles, each by its area. read, tris: samplesOf's; run: one face's [from, n]. */
function middleOf({ positions, index }, [from, n]) {
  const at = (i, k) => positions[3 * (index ? index[i] : i) + k]
  const sum = [0, 0, 0]
  let all = 0
  for (let q = from; q < from + n; q++) {
    const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((k) => at(3 * q + j, k)))
    const area = Math.hypot(...cross(b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])))
    all += area
    for (let k = 0; k < 3; k++) sum[k] += (area * (a[k] + b[k] + c[k])) / 3
  }
  return sum.map((x) => x / (all || 1))
}

/**
 * Which of some faces are the features' own: a pattern's copy of a face has the maker of the one it copies. told: the
 * engine's list of the body's faces (reverse_body_describe), where a copy says so; each face is the one of these nearest to it.
 */
export function ownFaces(read, tris, told) {
  if (!told.some((f) => f.copy)) return tris
  return tris.filter((run) => {
    const m = middleOf(read, run)
    const far = (f) => Math.hypot(...f.centroid.map((x, k) => x - m[k]))
    return !told.reduce((a, b) => (far(b) < far(a) ? b : a)).copy
  })
}

/** A place further from the scan than this is where the scan shows none, mm. */
export const SEEK_MM = 3

/**
 * How far places lie from the scan's surface that looks their way, mm; NaN past SEEK_MM. soup: the scan's triangles, 9
 * numbers each. Only the triangles about them are looked at, so that a scan of millions takes no tree of all of it.
 */
export function offScan(soup, P, N, reach = SEEK_MM) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) (box[i % 3] = Math.min(box[i % 3], P[i] - reach)), (box[3 + (i % 3)] = Math.max(box[3 + (i % 3)], P[i] + reach))
  const near = []
  for (let o = 0; o < soup.length; o += 9) {
    let out = false
    for (let k = 0; k < 3 && !out; k++) {
      const [a, b, c] = [soup[o + k], soup[o + 3 + k], soup[o + 6 + k]]
      out = (a < box[k] && b < box[k] && c < box[k]) || (a > box[3 + k] && b > box[3 + k] && c > box[3 + k])
    }
    if (!out) near.push(o)
  }
  const cut = new Float32Array(9 * near.length)
  near.forEach((o, i) => cut.set(soup.subarray(o, o + 9), 9 * i))
  const tree = triangleTree(cut)
  const d = new Float32Array(P.length / 3)
  for (let i = 0; i < d.length; i++) d[i] = signedDistance(tree, P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, N[3 * i], N[3 * i + 1], N[3 * i + 2])
  return d
}

/** A copy's fit: { within: the share of its places that the scan has within the tolerance, mid: the middle one's distance, mm }. */
export function fitOf(d, T) {
  const all = [...d].map((x) => (Number.isNaN(x) ? SEEK_MM : Math.abs(x))).sort((a, b) => a - b)
  return { within: all.filter((x) => x <= T).length / (all.length || 1), mid: all[all.length >> 1] ?? NaN }
}
/** Whether the scan does not show a copy: fewer than half of what it shows of the features themselves, or of all where those were not seen either. */
export const missing = (fit, own) => fit.within < 0.5 * Math.max(own?.within ?? 1, 0.3)

/** The reading of `scan_pattern` that is about the features: the height nearest theirs among those that repeat, the surest first where two are as near. axis: { origin, dir }; at: a place of the features. */
export function readingFor(heights, axis, at) {
  const h = axis.origin ? dot(at.map((x, i) => x - axis.origin[i]), unit(axis.dir)) : 0
  const some = (heights ?? []).filter((x) => x.count > 1)
  return some.sort((a, b) => Math.abs(a.at - h) - Math.abs(b.at - h) || b.score - a.score)[0] ?? null
}

// ---- the pattern

const makers = (rows, id) => rows.find((f) => f.id === id)

/** Why features cannot be repeated on the body they change, or null. fulls: them whole; rows: the state's. */
export function notRepeated(fulls, rows) {
  const own = new Set(fulls.map((f) => f.id))
  if (fulls.some((f) => f.op === 'new')) return t('One of these makes a body of its own: repeat that with Pattern.')
  // The engine has no copies of a rib; it has of a wall pulled from a line.
  if (fulls.some((f) => f.kind === 'rib')) return t('A rib cannot be repeated. Make it with Thin wall, from a line on the floor it stands on: that can be repeated.')
  const named = [...fulls.map((f) => f.body ?? f.target ?? (f.op && f.op !== 'new' ? makers(rows, f.id)?.bodies?.[0] : undefined)), ...fulls.map((f) => f.plane?.body)].filter((b) => typeof b === 'number')
  return fulls.some((f) => f.kind !== 'sketch') && named.some((b) => !own.has(Math.floor(b))) ? null : t('Nothing here changes a body: pick a cut, a hole, a boss, with what is made on it.')
}

/** The feature a pattern goes straight after, so that what stands on what it repeats goes on standing on it: the last it repeats, or the line it runs along where that was made later. null where that is the last of all. all: every feature, in order. */
export function placeAfter(all, { features, path }) {
  const at = Math.max(...[...features, path].map((id) => all.findIndex((f) => f.id === id)))
  return at < 0 || at === all.length - 1 ? null : all[at].id
}

/** The engine's pattern of features: ids, in the list's order (their sketches change nothing and are left out); how: copiesOf's, its axes with `ref`, the engine's own word for each, its curve as `path` with step 0 for evenly to its end; wanted: the numbers of the copies to make. */
export function patternFor({ ids, rows, how, wanted }) {
  const grid = how.mode === 'grid' && how.count2 > 1
  const skip = copiesOf(how).flatMap((c) => (c.k && !wanted.has(c.k) ? [c.k] : []))
  const features = ids.filter((id) => makers(rows, id)?.kind !== 'sketch')
  if (how.mode === 'curve') return { features, mode: 'curve', path: how.path, turn: how.turn, count: how.count, step: how.step, skip: skip.length ? skip : null }
  return {
    features,
    mode: how.mode === 'round' ? 'circular' : 'linear',
    axis: how.axis.ref,
    count: how.count,
    step: how.mode === 'round' ? how.span : how.step,
    axis2: grid ? how.axis2.ref : null,
    ...(grid ? { count2: how.count2, step2: how.step2 } : {}),
    skip: skip.length ? skip : null,
  }
}
const refOf = (a, posed = 'was') => (a?.kind === 'world' ? (a.pose || a.system ? posed : a.axis) : a?.kind === 'element' && Number.isInteger(a.id) ? String(a.id) : null)

/** A pattern of features as the box shows it: { mode, axis, axis2, count, span, step, count2, step2, out: the copies left out }, along a curve { mode, path, turn, count, step, out }; null for one it has no words for. full: it whole. */
export function howOf(full) {
  if (full.kind === 'pattern' && full.features?.length && full.mode === 'curve') return Number.isInteger(full.path) ? { mode: 'curve', path: full.path, turn: full.turn === true, count: full.count, step: full.step ?? 0, out: full.skip ?? [] } : null
  const [axis, axis2] = [refOf(full.axis), full.axis2 ? refOf(full.axis2, 'was2') : 'y']
  if (full.kind !== 'pattern' || !full.features?.length || !axis || !axis2) return null
  const round = full.mode === 'circular'
  return { mode: round ? 'round' : full.axis2 && full.count2 > 1 ? 'grid' : 'row', axis, axis2, count: full.count, ...(round ? { span: full.step } : { step: full.step }), ...(full.axis2 ? { count2: full.count2, step2: full.step2 } : {}), out: full.skip ?? [] }
}

/** What of a pattern is another now (patternFor): the fields to change, so that a number driven by a formula keeps it where it was not touched. */
export function changedIn(full, now) {
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const axis = (a) => (a ? [refOf(a), a.pose ?? null] : null)
  // An angle, a spacing or one along a curve: with another mode the step is said anew.
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => (k === 'step' && now.mode !== full.mode) || !(k.startsWith('axis') ? same(axis(full[k]), axis(v)) : same(full[k], v))))
}

/** What the engine says of a pattern made: the copies that lie beside the body and take nothing from it, by the numbers the box shows. */
export const beside = (json) => {
  const idle = json?.result?.copied?.idle ?? []
  return idle.length ? tn(idle.length, 'Number {names} lies beside the body and takes nothing from it: leave it out.', 'Numbers {names} lie beside the body and take nothing from it: leave them out.', { names: idle.map((k) => k + 1).join(', ') }) : ''
}

/** What the engine refuses of a pattern, by the numbers the box shows: it counts the copies from 0. */
export function refusedSaid(why) {
  const m = /^Cop(?:y|ies) ([\d, ]+) of (.+) would stand apart from the body\./.exec(why ?? '')
  if (!m) return why
  const names = m[1].split(', ').map((k) => Number(k) + 1)
  return tn(names.length, 'Number {names} of “{name}” would stand apart from the body: leave it out, or change the count or the spacing.', 'Numbers {names} of “{name}” would stand apart from the body: leave them out, or change the count or the spacing.', { names: names.join(', '), name: m[2] })
}

/** What "Repeats round an axis" leads to (commands.js goOn): the pattern of the features picked, with the count it read, a button each. */
export function patternOn(json, held) {
  const { axis } = json ?? {}
  if (!axis || !(json.heights ?? []).some((h) => h.count > 1)) return []
  // The engine's pattern turns about an axis of the part or an element, not one typed.
  const ref = typeof held?.axis === 'number' ? held.axis : /^[XYZ]$/.test(axis.name ?? '') ? axis.name.toLowerCase() : null
  return ref === null ? [] : [{ id: 'repeat-features', label: t('Make the pattern'), preset: { reading: { ref, axis, heights: json.heights } } }]
}
