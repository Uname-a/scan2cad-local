// SPDX-License-Identifier: AGPL-3.0-only
// What of a sketch is held, and the sizes that hold the rest (PARITY.md X14).
//
// Banana Scan says which pieces can still move, but counts one fitted to the
// scan as held: the points hold it. A CAD program knows no points: there it is
// as loose as one drawn freely. So the page reads it off the sketch itself: its
// relations and dimensions as equations in the pieces' own numbers, taken as
// the engine's solver takes them, and which of those numbers none of them pins
// down. The same sums say which dimension would hold what is still free, and
// that is how "Size it all" picks them. Nothing here solves or draws.

import { anchorAt, dist, joined, measured, relationPieces } from './sketchmath.js'
import { nearestStandard } from './mesh/standardsizes.js'

const unit = (d) => {
  const l = Math.hypot(d[0], d[1])
  return l > 1e-12 ? [d[0] / l, d[1] / l] : [1, 0]
}
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
const cross = (p, q) => p[0] * q[1] - p[1] * q[0]
const round = (v, n = 1000) => Math.round(v * n) / n

// ---- the pieces as numbers

const paramsOf = (e) => ({ line: () => [...e.a, ...e.b], arc: () => [...e.c, e.r, e.start, e.sweep], circle: () => [...e.c, e.r], spline: () => e.pts.flat(), point: () => [...e.p] })[e.kind]?.() ?? []
/** The piece with those numbers in its place. */
function withParams(e, x) {
  if (e.kind === 'line') return { ...e, a: [x[0], x[1]], b: [x[2], x[3]] }
  if (e.kind === 'arc') return { ...e, c: [x[0], x[1]], r: x[2], start: x[3], sweep: x[4] }
  if (e.kind === 'circle') return { ...e, c: [x[0], x[1]], r: x[2] }
  if (e.kind === 'point') return { ...e, p: [x[0], x[1]] }
  return { ...e, pts: e.pts.map((_, i) => [x[2 * i], x[2 * i + 1]]) }
}

/** The lines the part's coordinate planes cut a sheet in: [{ plane, n, d }], n · p + d a place's distance from it. frame: { origin, basisU, basisV }. */
export function tracesOf(frame) {
  if (!frame?.origin || !frame.basisU || !frame.basisV) return []
  const out = []
  for (const [k, plane] of ['yz', 'zx', 'xy'].entries()) {
    const n = [frame.basisU[k], frame.basisV[k]]
    const l = Math.hypot(...n)
    if (l > 1e-6) out.push({ plane, n: [n[0] / l, n[1] / l], d: frame.origin[k] / l })
  }
  return out
}

/** Where a place on a piece lies: a line's middle as its centre, a rim's quarters, a curve's points. */
const placeOf = (e, at) => {
  const quarter = /^q([0-3])$/.exec(at)
  if (quarter && e.c) return [e.c[0] + e.r * Math.cos((quarter[1] * Math.PI) / 2), e.c[1] + e.r * Math.sin((quarter[1] * Math.PI) / 2)]
  const nth = /^p(\d+)$/.exec(at)
  if (nth && e.pts) return e.pts[nth[1]] ?? e.pts[0]
  return anchorAt(e, at)
}

/**
 * A relation or a dimension as its equations: how far off each is, mm (an angle's as the sketch's size turned by it).
 * read(id): the piece; L: the sketch's size; traces: tracesOf. [] for what holds nothing told here.
 */
export function offOf(c, read, L, traces) {
  const at = (a) => {
    const e = read(a?.entity)
    return (e && placeOf(e, a.at)) ?? [0, 0]
  }
  const dir = (e) => unit(sub(e.b, e.a))
  const beside = (p, l) => cross(dir(l), sub(p, l.a))
  const trace = (plane) => traces.find((t) => t.plane === plane)
  const from = (p, t) => t.n[0] * p[0] + t.n[1] * p[1] + t.d
  const [a, b] = [read(c.a), read(c.b)]
  const e = read(c.entity)
  const lines = a?.kind === 'line' && b?.kind === 'line'
  switch (c.kind) {
    case 'coincident':
      return sub(at(c.p), at(c.q))
    case 'horizontal':
      return e?.kind === 'line' ? [e.b[1] - e.a[1]] : []
    case 'vertical':
      return e?.kind === 'line' ? [e.b[0] - e.a[0]] : []
    case 'parallel':
      return lines ? [cross(dir(a), dir(b)) * L] : []
    case 'perpendicular':
      return lines ? [dot(dir(a), dir(b)) * L] : []
    case 'angle': {
      if (!lines) return []
      const turn = ((Math.atan2(cross(dir(a), dir(b)), dot(dir(a), dir(b))) % Math.PI) + Math.PI) % Math.PI
      let off = turn - (c.value * Math.PI) / 180
      if (off > Math.PI / 2) off -= Math.PI
      if (off < -Math.PI / 2) off += Math.PI
      return [off * L]
    }
    case 'tangent': {
      const line = [a, b].find((x) => x?.kind === 'line')
      const [r, q] = [a, b].filter((x) => x?.r !== undefined)
      if (line && r) return [Math.abs(beside(r.c, line)) - r.r]
      if (!r || !q) return []
      const d = Math.hypot(...sub(r.c, q.c))
      const [out, inside] = [d - (r.r + q.r), d - Math.abs(r.r - q.r)]
      return [Math.abs(out) <= Math.abs(inside) ? out : inside]
    }
    case 'equal': {
      const size = (x) => (x?.kind === 'line' ? Math.hypot(...sub(x.b, x.a)) : (x?.r ?? 0))
      return a && b ? [size(a) - size(b)] : []
    }
    case 'concentric':
      return a && b ? sub(a.c ?? a.p ?? a.a ?? a.pts[0], b.c ?? b.p ?? b.a ?? b.pts[0]) : []
    case 'symmetric': {
      const [p, q] = [at(c.p), at(c.q)]
      if (c.about === 'x') return [p[1] + q[1], p[0] - q[0]]
      if (c.about === 'y') return [p[0] + q[0], p[1] - q[1]]
      const l = read(c.about?.line)
      const t = trace(c.about?.datum)
      const [on, d] = l?.kind === 'line' ? [l.a, dir(l)] : t ? [[-t.n[0] * t.d, -t.n[1] * t.d], [-t.n[1], t.n[0]]] : []
      if (!on) return []
      return [cross(d, sub([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], on)), dot(sub(q, p), d)]
    }
    case 'length':
      return e?.kind === 'line' ? [Math.hypot(...sub(e.b, e.a)) - c.value] : []
    case 'radius':
      return e?.r !== undefined ? [e.r - c.value] : []
    case 'diameter':
      return e?.r !== undefined ? [e.r - c.value / 2] : []
    case 'distance': {
      const p = at(c.p)
      if (c.q?.line !== undefined) return read(c.q.line)?.kind === 'line' ? [Math.abs(beside(p, read(c.q.line))) - c.value] : []
      if (c.q?.datum) return trace(c.q.datum) ? [Math.abs(from(p, trace(c.q.datum))) - c.value] : []
      const d = sub(p, at(c.q))
      return [(c.axis === 'x' ? Math.abs(d[0]) : c.axis === 'y' ? Math.abs(d[1]) : Math.hypot(...d)) - c.value]
    }
    case 'pointOn': {
      const p = at(c.p)
      if (c.on?.datum) return trace(c.on.datum) ? [from(p, trace(c.on.datum))] : []
      const on = read(c.on?.line ?? c.on?.curve)
      if (on?.kind === 'line') return [beside(p, on)]
      return on?.r !== undefined ? [Math.hypot(...sub(p, on.c)) - on.r] : []
    }
    case 'collinear': {
      const l = read(c.line)
      const on = read(c.on?.line)
      const t = trace(c.on?.datum)
      if (l?.kind !== 'line') return []
      return on?.kind === 'line' ? [beside(l.a, on), beside(l.b, on)] : t ? [from(l.a, t), from(l.b, t)] : []
    }
  }
  return []
}

// ---- which numbers are pinned

/** Under this a row says nothing new: what is left of one of unit length. */
const NOTHING = 1e-6
/** More pieces than this are not read: the engine's own word stands. */
const MOST = 400

/** The sketch as equations, taken one after another: take(c) → whether it says something new; loose() → the pieces with a number none pins down. */
function equations({ pieces, frame }) {
  const traces = tracesOf(frame)
  const slot = new Map()
  const owner = []
  const scale = []
  for (const e of pieces) {
    const x = paramsOf(e)
    slot.set(e.id, { e, at: owner.length, x })
    // An arc's angles as the way its ends go.
    x.forEach((_, i) => (owner.push(e.id), scale.push(e.kind === 'arc' && i > 2 ? Math.max(e.r, 1e-3) : 1)))
  }
  const still = (e) => Boolean(e.fixed || e.projected)
  const L = Math.max(1, ...pieces.map((e) => (e.kind === 'line' ? Math.hypot(...sub(e.b, e.a)) : (2 * e.r || 0))))
  /** Rows kept, each with the column it settles, taken off every later one. */
  const kept = []

  const rowsOf = (c) => {
    const ids = [...new Set(relationPieces(c))].filter((id) => slot.has(id))
    const now = new Map(ids.map((id) => [id, slot.get(id).e]))
    const off = () => offOf(c, (id) => now.get(id), L, traces)
    const rows = off().map(() => new Map())
    for (const id of ids) {
      const { e, at, x } = slot.get(id)
      if (still(e)) continue
      for (let i = 0; i < x.length; i++) {
        const h = 1e-5 / scale[at + i]
        const put = (by) => (now.set(id, withParams(e, x.map((v, k) => (k === i ? v + by : v)))), off())
        const [up, down] = [put(h), put(-h)]
        now.set(id, e)
        rows.forEach((row, r) => {
          const v = (up[r] - down[r]) / 2e-5
          if (Math.abs(v) > 1e-9) row.set(at + i, v)
        })
      }
    }
    return rows
  }
  const less = (row, by, f) => {
    for (const [j, v] of by) {
      const w = (row.get(j) ?? 0) - f * v
      if (Math.abs(w) < 1e-12) row.delete(j)
      else row.set(j, w)
    }
  }
  function add(row) {
    const l = Math.hypot(...row.values())
    if (l < 1e-9) return false
    for (const [j, v] of row) row.set(j, v / l)
    for (const k of kept) if (row.has(k.col)) less(row, k.row, row.get(k.col))
    let col = -1
    let most = NOTHING
    for (const [j, v] of row) if (Math.abs(v) > most) (most = Math.abs(v)), (col = j)
    if (col < 0) return false
    const own = row.get(col)
    for (const [j, v] of row) row.set(j, v / own)
    kept.push({ row, col })
    return true
  }
  return {
    /** How far off it is as the sketch lies, mm. */
    off: (c) => Math.max(0, ...offOf(c, (id) => slot.get(id)?.e, L, traces).map(Math.abs)),
    /** How many of its equations say something new. */
    take: (c) => rowsOf(c).filter((r) => add(r)).length,
    equationsOf: (c) => rowsOf(c).length,
    loose() {
      // Each row less the later ones: what is left beside its own column can still move, and it with that.
      const col = new Set(kept.map((k) => k.col))
      const full = []
      for (const k of [...kept].reverse()) {
        const row = new Map(k.row)
        for (const f of full) if (row.has(f.col)) less(row, f.row, row.get(f.col))
        full.push({ col: k.col, row })
      }
      const moves = new Set()
      for (const { col: c, row } of full) if ([...row].some(([j, v]) => j !== c && Math.abs(v) > NOTHING)) moves.add(owner[c])
      let free = 0
      owner.forEach((id, j) => {
        if (still(slot.get(id).e) || col.has(j)) return
        moves.add(id)
        free++
      })
      return { ids: pieces.map((e) => e.id).filter((id) => moves.has(id)), free }
    },
    traces,
    L,
  }
}

const DIMENSIONS = new Set(['length', 'radius', 'diameter', 'distance', 'angle'])
export const isDimension = (c) => DIMENSIONS.has(c.kind)
/** A relation this far off as the sketch lies is not met, mm. */
const UNMET = 0.005

/**
 * How a sketch's pieces are held: { of: Map(id → 'held' | 'scan' (by the points it was fitted to, and nothing else) | 'free' | 'over'),
 * free, scan, over: how many of each; again: the dimensions that say what others say already, by id; unmet: those relations that do not hold;
 * ways: in how many ways it can still move }. Null where it is not read (too large). sheet: { pieces, relations, frame, loose }.
 */
export function heldOf(sheet) {
  if (!sheet || sheet.pieces.length > MOST) return null
  const eq = equations(sheet)
  // Relations first: of a relation and a dimension that say the same the dimension is the one too many.
  const list = [...sheet.relations].sort((a, b) => isDimension(a) - isDimension(b))
  const again = []
  const unmet = []
  for (const c of list) {
    const more = eq.take(c)
    if (eq.off(c) > UNMET) unmet.push(c.id)
    else if (!more && isDimension(c) && eq.equationsOf(c)) again.push(c.id)
  }
  const { ids, free } = eq.loose()
  // A curve's ends held by what it runs into are the engine's to tell.
  const curves = new Set(sheet.pieces.filter((e) => e.kind === 'spline' && sheet.loose && !sheet.loose.includes(e.id) && !e.fitted).map((e) => e.id))
  const loose = new Set(ids.filter((id) => !curves.has(id)))
  const over = new Set(sheet.relations.filter((c) => again.includes(c.id) || unmet.includes(c.id)).flatMap(relationPieces))
  const of = new Map(sheet.pieces.map((e) => [e.id, over.has(e.id) ? 'over' : !loose.has(e.id) ? 'held' : e.fitted ? 'scan' : 'free']))
  const count = (w) => [...of.values()].filter((x) => x === w).length
  return { of, free: count('free'), scan: count('scan'), over: count('over'), again, unmet, ways: free }
}

// ---- a number for a dimension

/** The least a round number may lie off, mm: a sheet drawn to a hundredth is still drawn by hand. */
const LEAST = 0.02

/** How far a dimension may be put off what it measures, mm (an angle: degrees): the scatter of the scan's cut on what it is on, within tolerance; what the cut does not lie by, the tolerance. */
export function slackOf(c, pieces, readings, T) {
  const ids = [...new Set(relationPieces(c))]
  const each = ids.map((id) => {
    const r = readings?.get(id)
    return r?.n > 3 ? r.rms : pieces.find((e) => e.id === id)?.fitted ? 0 : T
  })
  const mm = Math.min(T, Math.max(LEAST, Math.hypot(...each)))
  if (c.kind !== 'angle') return mm
  const short = Math.min(...ids.map((id) => pieces.find((e) => e.id === id)).filter((e) => e?.kind === 'line').map((e) => Math.hypot(...sub(e.b, e.a))))
  return Math.min(1, Math.max(0.02, (Math.atan2(mm, short || 1) * 180) / Math.PI))
}

const STEPS = { mm: [1, 0.5, 0.1, 0.05], inch: [0.125, 0.0625, 0.05, 0.01].map((v) => v * 25.4), deg: [15, 5, 1, 0.5, 0.1] }
const nearest = (v, step) => round(Math.round(v / step) * step, 1e6)

/**
 * The numbers a dimension may be given: [{ how: 'measured' | 'round' | 'standard', v, label? }], the measured one first, no two alike.
 * seen: what it measures; slack: slackOf; inch: lengths read in inches. A round one only within the slack; a standard one within three of it.
 */
export function offersOf(c, seen, slack, { inch = false } = {}) {
  if (!(seen >= 0)) return []
  const out = [{ how: 'measured', v: round(seen) }]
  const put = (x) => x.v > 0 && !out.some((o) => o.how !== 'measured' && Math.abs(o.v - x.v) < 1e-6) && out.push(x)
  const step = STEPS[c.kind === 'angle' ? 'deg' : inch ? 'inch' : 'mm'].find((s) => nearest(seen, s) > 0 && Math.abs(nearest(seen, s) - seen) <= slack)
  if (step) put({ how: 'round', v: nearest(seen, step) })
  if (c.kind === 'diameter' || c.kind === 'radius') {
    const by = c.kind === 'radius' ? 2 : 1
    const s = nearestStandard(seen * by, 'bore', { round: false })
    if (s && Math.abs(s.d - seen * by) <= 3 * slack * by) put({ how: 'standard', v: s.d / by, label: s.label })
  }
  return out
}
/** The one "Size it all" takes: the round one, else what is measured. */
const taken = (offers) => offers.find((o) => o.how === 'round') ?? offers[0]

// ---- the sizes that are missing

/** Whose direction is settled by whose, read off the relations: { same(x, y), link(x, y) }, a piece's id or 'sheet'. Not off the sums: a line a hair off level leaves its relations looking as though they said more than they do, until it is solved. */
function directions(relations) {
  const head = new Map()
  const root = (x) => (head.has(x) ? root(head.get(x)) : x)
  const same = (x, y) => root(x) === root(y)
  const link = (x, y) => same(x, y) || head.set(root(x), root(y))
  for (const c of relations) for (const [x, y] of turnsOf(c)) link(x, y)
  return { same, link }
}
/** The directions a relation ties to each other. */
function turnsOf(c) {
  if (c.kind === 'horizontal' || c.kind === 'vertical') return [[c.entity, 'sheet']]
  if (['parallel', 'perpendicular', 'angle'].includes(c.kind)) return [[c.a, c.b]]
  return c.kind === 'collinear' ? [[c.line, c.on?.line ?? 'sheet']] : []
}

/** Of relations the pieces nearly have, those that say something beside the sketch's own and each other, nearest first. near: the engine's candidates (reverse_sketch_candidates); within: so many sigmas at most. */
export function nearOnes(sheet, near, within = 3) {
  if (!near?.length || sheet.pieces.length > MOST) return []
  const eq = equations(sheet)
  for (const c of sheet.relations) eq.take(c)
  const ways = directions(sheet.relations)
  const out = []
  for (const x of [...near].filter((n) => n.constraints?.length && (n.sigmas ?? 0) <= within).sort((a, b) => (a.sigmas ?? 0) - (b.sigmas ?? 0))) {
    const turns = x.constraints.flatMap(turnsOf)
    if (turns.length && turns.every(([a, b]) => ways.same(a, b))) continue
    if (!x.constraints.map((c) => eq.take(c)).some(Boolean)) continue
    for (const [a, b] of turns) ways.link(a, b)
    out.push(x)
  }
  return out
}

/** What each piece could be held by, in the order a drawing would have them: directions, sizes across, radii, places, and what is left. */
function* possible(pieces, relations, traces, slackMm) {
  const lines = pieces.filter((e) => e.kind === 'line')
  const rounds = pieces.filter((e) => e.kind === 'circle' || e.kind === 'arc')
  const long = (e) => Math.hypot(...sub(e.b, e.a))
  const byLength = [...lines].sort((a, b) => long(b) - long(a))
  const { same, link } = directions(relations)
  // Level and upright, where the scan cannot tell it from that.
  for (const e of byLength) {
    const kind = Math.abs(e.b[1] - e.a[1]) <= slackMm(e) ? 'horizontal' : Math.abs(e.b[0] - e.a[0]) <= slackMm(e) ? 'vertical' : null
    if (!kind || same(e.id, 'sheet')) continue
    link(e.id, 'sheet')
    yield { kind, entity: e.id }
  }
  const [first] = byLength
  if (first)
    for (const e of byLength.slice(1)) {
      if (same(e.id, first.id)) continue
      link(e.id, first.id)
      const [d, q] = [unit(sub(first.b, first.a)), unit(sub(e.b, e.a))]
      if (Math.abs(cross(d, q)) * long(e) <= slackMm(e)) yield { kind: 'parallel', a: first.id, b: e.id }
      else if (Math.abs(dot(d, q)) * long(e) <= slackMm(e)) yield { kind: 'perpendicular', a: first.id, b: e.id }
      else yield { kind: 'angle', a: first.id, b: e.id }
    }
  // Lines that run alike: the outer two apart, then the rest from the first.
  const alike = []
  for (const e of byLength) {
    const g = alike.find(([x]) => Math.abs(cross(unit(sub(x.b, x.a)), unit(sub(e.b, e.a)))) < 1e-3)
    if (g) g.push(e)
    else alike.push([e])
  }
  for (const g of alike) {
    const n = unit(sub(g[0].b, g[0].a))
    const by = g.map((e) => ({ e, at: cross(n, e.a) })).sort((x, y) => x.at - y.at)
    const apart = (x, y) => Math.abs(x.at - y.at) > 1e-3
    if (by.length > 1 && apart(by[0], by.at(-1))) yield { kind: 'distance', p: { entity: by.at(-1).e.id, at: 'a' }, q: { line: by[0].e.id } }
    for (const x of by.slice(1, -1)) if (apart(x, by[0])) yield { kind: 'distance', p: { entity: x.e.id, at: 'a' }, q: { line: by[0].e.id } }
  }
  for (const e of rounds) yield { kind: e.kind === 'circle' ? 'diameter' : 'radius', entity: e.id }
  // Where they lie: from the part's own planes, two that cross.
  const planes = traces.filter((x, i) => traces.findIndex((y) => Math.abs(cross(x.n, y.n)) < 1e-3) === i).slice(0, 2)
  const from = function* (entity, at) {
    for (const p of planes) yield { kind: 'distance', p: { entity, at }, q: { datum: p.plane } }
  }
  for (const e of rounds) if (e.kind === 'circle') yield* from(e.id, 'center')
  for (const e of byLength) for (const p of planes) if (Math.abs(dot(p.n, unit(sub(e.b, e.a)))) < 1e-3) yield { kind: 'distance', p: { entity: e.id, at: 'a' }, q: { datum: p.plane } }
  for (const e of byLength) yield { kind: 'length', entity: e.id }
  for (const e of pieces) for (const at of e.kind === 'line' ? ['a', 'b'] : e.kind === 'arc' ? ['center', 'a', 'b'] : e.kind === 'point' ? ['center'] : []) yield* from(e.id, at)
}

/** Lines so short that the sizes beside them, each put round, would leave them none, and the pieces they join: a ledge of a few microns between two walls. */
function besideShort(pieces, relations, slackMm) {
  const out = new Set()
  for (const e of pieces) {
    if (e.kind !== 'line' || dist(e.a, e.b) > 2 * slackMm(e)) continue
    for (const at of ['a', 'b']) for (const x of joined(relations, e.id, at)) out.add(x.entity)
  }
  return out
}

/**
 * What holds all that is still free, one step: { add: [relations and dimensions, numbered from `next` up], chosen: [{ id, kind, v, was, how, label? }], curves: the
 * curves, whose points are left free, by id }. chosen: how each came to be: 'round' and 'standard' are assumed, 'measured' is the scan's own, 'relation' and 'zero' put
 * level, square or on a plane of the part what lies so within the scan's scatter. readings: how the scan's cut lies on each piece (sketchmath.js pieceReadings).
 */
export function sizesFor(sheet, { readings = null, T = 0.1, inch = false, next = 1 } = {}) {
  const pieces = sheet.pieces
  const eq = equations(sheet)
  for (const c of sheet.relations) eq.take(c)
  const slackMm = (e) => slackOf({ kind: 'length', entity: e.id }, pieces, readings, T)
  const asIs = besideShort(pieces, sheet.relations, slackMm)
  const add = []
  const chosen = []
  const put = (c, how) => {
    const id = next + add.length
    add.push({ ...c, id })
    chosen.push({ id, kind: c.kind, ...how })
  }
  for (const c of possible(pieces, sheet.relations, eq.traces, slackMm)) {
    if (!isDimension(c)) {
      const was = eq.off(c)
      if (eq.take(c)) put(c, { how: 'relation', was: round(was) })
      continue
    }
    const plane = c.q?.datum && eq.traces.find((t) => t.plane === c.q.datum)
    const p = plane && placeOf(pieces.find((e) => e.id === c.p.entity), c.p.at)
    const seen = plane ? Math.abs(plane.n[0] * p[0] + plane.n[1] * p[1] + plane.d) : measured(c, pieces)
    if (seen === null || !Number.isFinite(seen)) continue
    const slack = slackOf(c, pieces, readings, T)
    if (plane && seen <= slack) {
      const on = { kind: 'pointOn', p: c.p, on: { datum: plane.plane } }
      if (eq.take(on)) put(on, { how: 'zero', was: round(seen) })
      continue
    }
    if (!(seen > 1e-3) || !eq.take({ ...c, value: seen })) continue
    const offers = offersOf(c, seen, slack, { inch })
    const o = relationPieces(c).some((id) => asIs.has(id)) ? offers[0] : taken(offers)
    put({ ...c, value: o.v }, { how: o.how, v: o.v, was: round(seen), ...(o.label ? { label: o.label } : {}) })
  }
  return { add, chosen, curves: pieces.filter((e) => e.kind === 'spline' && !e.fixed && !e.projected).map((e) => e.id) }
}
