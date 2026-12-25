// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor's further tools as steps (PARITY.md X13; sketchmore.js is
// their buttons and clicks): what is picked mirrored, set off, run on to the
// next piece, split, a corner bevelled, slots, polygons and ellipses, copies
// in a row and round a point, and what a stroke along the scan's cut comes to.
// Each gives what reverse_sketch_edit takes, or { why }: a sentence for the
// person. Nothing here solves or asks anything; tested in Node.

import { mark } from './i18n.js'
import { anchorAt, anchorsOf, boundsOf, curvePoints, dist, fitCircle, fitLine, heldFromFar, joined, nextId, relationPieces } from './sketchmath.js'

const TAU = 2 * Math.PI
const add = (p, q, k = 1) => [p[0] + k * q[0], p[1] + k * q[1]]
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
const cross = (p, q) => p[0] * q[1] - p[1] * q[0]
const unit = (p) => {
  const l = Math.hypot(...p) || 1
  return [p[0] / l, p[1] / l]
}
const wrap = (a) => ((a % TAU) + TAU) % TAU
const angleOf = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0])
const onCircle = (c, r, t) => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]
/** Two points this near are one place, mm. */
const ONE = 0.01
const HAIR = 1e-6

const of = (sheet, id) => sheet.pieces.find((e) => e.id === id)
const isRound = (e) => e.kind === 'arc' || e.kind === 'circle'
const lineEnds = (e) => (e.kind === 'circle' || e.kind === 'point' || e.closed ? [] : ['a', 'b'])
const drawnAs = (e) => (e.construction ? { construction: true } : {})

// ---- Mirror -------------------------------------------------------------------

/** What a mirror line does to a point. about: a line's { a, b }, or 'x' (the sheet's u axis) or 'y' (its v axis). */
export function mirrorOf(about) {
  if (about === 'x') return (p) => [p[0], -p[1]]
  if (about === 'y') return (p) => [-p[0], p[1]]
  const d = unit(sub(about.b, about.a))
  return (p) => {
    const v = sub(p, about.a)
    return add(add(about.a, d, 2 * dot(v, d)), v, -1)
  }
}

/** A piece's picture in a mirror. An arc runs counter-clockwise still, so its ends change places. */
export function mirrored(e, m) {
  if (e.kind === 'line') return { kind: 'line', a: m(e.a), b: m(e.b) }
  if (e.kind === 'point') return { kind: 'point', p: m(e.p) }
  if (e.kind === 'spline') return { kind: 'spline', pts: e.pts.map(m), ...(e.closed ? { closed: true } : {}) }
  const c = m(e.c)
  if (e.kind === 'circle') return { kind: 'circle', c, r: e.r }
  return { kind: 'arc', c, r: e.r, start: angleOf(c, m(onCircle(e.c, e.r, e.start + e.sweep))), sweep: e.sweep }
}
const mirrorAnchor = (e, at) => (e.kind === 'arc' && at !== 'center' ? (at === 'a' ? 'b' : 'a') : at)

/** Pieces mirrored about a line of the sketch (its id) or an axis of the sheet ('x', 'y'): the copies held symmetric to them. */
export function mirrorStep(ids, about, sheet, ops = [], waiting = false) {
  const line = typeof about === 'number' ? of(sheet, about) : null
  if (typeof about === 'number' && line?.kind !== 'line') return { why: mark('Click a line to mirror about.') }
  const m = mirrorOf(line ?? about)
  const picked = ids.filter((id) => id !== about).map((id) => of(sheet, id)).filter(Boolean)
  // Its own picture already: a circle on the line, a line along it.
  const own = (e) => (isRound(e) ? dist(m(e.c), e.c) < ONE && e.kind === 'circle' : anchorsOf(e).every((a) => dist(m(a.p), a.p) < ONE))
  const pieces = picked.filter((e) => !own(e))
  if (!pieces.length) return { why: mark('Pick the pieces to mirror first, then the line.') }
  const base = nextId(sheet.pieces, sheet.relations, ops, waiting)
  const copy = new Map(pieces.map((e, i) => [e.id, base + i]))
  const constraints = []
  // Ends joined among the originals are joined among the copies, and held once.
  const held = new Set()
  for (const e of pieces)
    for (const a of anchorsOf(e)) {
      const q = { entity: copy.get(e.id), at: mirrorAnchor(e, a.at) }
      if (e.kind === 'arc' && a.at === 'center') continue
      const same = joined(sheet.relations, e.id, a.at).filter((x) => copy.has(x.entity))
      const first = same.find((x) => held.has(`${x.entity}/${x.at}`))
      held.add(`${e.id}/${a.at}`)
      if (first) constraints.push({ kind: 'coincident', p: { entity: copy.get(first.entity), at: mirrorAnchor(of(sheet, first.entity), first.at) }, q })
      else if (dist(m(a.p), a.p) < ONE) {
        constraints.push({ kind: 'coincident', p: { entity: e.id, at: a.at }, q })
        if (line) {
          const there = joined(sheet.relations, e.id, a.at).some((x) => x.entity === about) || sheet.relations.some((c) => c.kind === 'pointOn' && c.p?.entity === e.id && c.p.at === a.at && c.on?.line === about)
          if (!there) constraints.push({ kind: 'pointOn', p: { entity: e.id, at: a.at }, on: { line: about } })
        }
      } else constraints.push({ kind: 'symmetric', p: { entity: e.id, at: a.at }, q, about: line ? { line: about } : about })
    }
  for (const e of pieces) if (isRound(e)) constraints.push({ kind: 'equal', a: e.id, b: copy.get(e.id) })
  return { add: { entities: pieces.map((e) => ({ ...mirrored(e, m), ...drawnAs(e), id: copy.get(e.id) })), constraints, infer: false } }
}

// ---- Offset -------------------------------------------------------------------

/** The picked pieces as runs, end to end: [{ closed, links: [{ e, back }] }], back: walked from its b to its a. */
export function runsOf(pieces, relations = []) {
  const left = new Set(pieces)
  const runs = []
  const meets = (e, at) => {
    const p = anchorAt(e, at)
    const by = joined(relations, e.id, at)
    for (const x of left)
      for (const end of lineEnds(x)) if (by.some((j) => j.entity === x.id && j.at === end) || dist(anchorAt(x, end), p) < ONE) return { e: x, back: end === 'b' }
    return null
  }
  while (left.size) {
    const e = left.values().next().value
    left.delete(e)
    const links = [{ e, back: false }]
    if (!lineEnds(e).length) {
      runs.push({ closed: true, links })
      continue
    }
    for (let next; (next = meets(links.at(-1).e, links.at(-1).back ? 'a' : 'b')); ) (left.delete(next.e), links.push(next))
    for (let next; (next = meets(links[0].e, links[0].back ? 'b' : 'a')); ) (left.delete(next.e), links.unshift({ e: next.e, back: !next.back }))
    const [p, q] = [anchorAt(links[0].e, links[0].back ? 'b' : 'a'), anchorAt(links.at(-1).e, links.at(-1).back ? 'a' : 'b')]
    runs.push({ closed: links.length > 1 && dist(p, q) < ONE, links })
  }
  return runs
}

/** Where the lines or circles two pieces run on along cross: points. */
function crossings(e, f) {
  if (e.kind === 'line' && f.kind === 'line') {
    const [d, g] = [sub(e.b, e.a), sub(f.b, f.a)]
    const k = cross(d, g)
    return Math.abs(k) < 1e-9 * Math.hypot(...d) * Math.hypot(...g) + 1e-15 ? [] : [add(e.a, d, cross(sub(f.a, e.a), g) / k)]
  }
  if (e.kind === 'line') {
    const d = unit(sub(e.b, e.a))
    const t = dot(sub(f.c, e.a), d)
    const foot = add(e.a, d, t)
    const h = f.r ** 2 - dist(foot, f.c) ** 2
    // A tangent met a hair short of touching is met.
    if (h < -1e-6 * f.r) return []
    const w = Math.sqrt(Math.max(0, h))
    return [add(foot, d, -w), add(foot, d, w)]
  }
  if (f.kind === 'line') return crossings(f, e)
  const l = dist(e.c, f.c)
  if (l < HAIR) return []
  const x = (l * l + e.r ** 2 - f.r ** 2) / (2 * l)
  const h = e.r ** 2 - x * x
  if (h < -1e-6 * e.r) return []
  const d = unit(sub(f.c, e.c))
  const foot = add(e.c, d, x)
  const w = Math.sqrt(Math.max(0, h))
  return [add(foot, [-d[1], d[0]], w), add(foot, [d[1], -d[0]], w)]
}

/** A piece moved by so much to the left of its own way (a to b, an arc counter-clockwise), or null where nothing of it is left. */
function besides(e, by) {
  if (e.kind === 'line') {
    const d = unit(sub(e.b, e.a))
    const n = [-d[1] * by, d[0] * by]
    return { kind: 'line', a: add(e.a, n), b: add(e.b, n) }
  }
  if (e.kind === 'spline') {
    // Square to the curve at each of its points, the way read off the curve itself.
    const per = 12
    const c = curvePoints(e.pts, e.closed, per)
    const pts = e.pts.map((p, i) => {
      const k = i * per
      const d = unit(sub(c[Math.min(k + 1, c.length - 1)], e.closed && !k ? c[c.length - 2] : c[Math.max(k - 1, 0)]))
      return add(p, [-d[1], d[0]], by)
    })
    return { kind: 'spline', pts, ...(e.closed ? { closed: true } : {}) }
  }
  const r = e.r - by
  if (r < ONE) return null
  return e.kind === 'circle' ? { kind: 'circle', c: e.c, r } : { kind: 'arc', c: e.c, r, start: e.start, sweep: e.sweep }
}

/** A piece's end put at a point of its own line or circle. */
function ended(e, at, p) {
  if (e.kind === 'line') return { ...e, [at]: p }
  if (e.kind !== 'arc') return e
  const t = angleOf(e.c, p)
  if (at === 'b') return { ...e, sweep: wrap(t - e.start) || TAU }
  return { ...e, start: t, sweep: wrap(e.start + e.sweep - t) || TAU }
}

/** On which side of a piece a point lies: 1 to the left of its way, -1 to the right. */
function sideOf(e, p) {
  if (e.kind === 'line') return cross(sub(e.b, e.a), sub(p, e.a)) >= 0 ? 1 : -1
  if (e.kind !== 'spline') return dist(p, e.c) < e.r ? 1 : -1
  const c = curvePoints(e.pts, e.closed)
  let best = { d: Infinity }
  for (let i = 1; i < c.length; i++) {
    const m = [(c[i][0] + c[i - 1][0]) / 2, (c[i][1] + c[i - 1][1]) / 2]
    const d = dist(m, p)
    if (d < best.d) best = { d, side: cross(sub(c[i], c[i - 1]), sub(p, m)) >= 0 ? 1 : -1 }
  }
  return best.side
}

const NO_OFFSET = mark('That far off, a piece would have nothing left: give a smaller distance, or the other side.')

/**
 * The picked pieces drawn again a distance off, towards the side `side` (a point) lies on from `near` (the piece it is
 * nearest to): corners meet again, straight ones held parallel at that distance, round ones about the same centre.
 */
export function offsetStep(ids, by, { near, side }, sheet, ops = [], waiting = false) {
  const pieces = ids.map((id) => of(sheet, id)).filter((e) => e && e.kind !== 'point')
  if (!pieces.length) return { why: mark('Pick the pieces to set off first.') }
  if (!(by > 0)) return { why: mark('Give the distance to set them off by first.') }
  const runs = runsOf(pieces, sheet.relations)
  const lead = of(sheet, near)
  const base = nextId(sheet.pieces, sheet.relations, ops, waiting)
  const entities = []
  const constraints = []
  const own = runs.find((r) => r.links.some((x) => x.e === lead)) ?? runs[0]
  const first = own.links.find((x) => x.e === lead) ?? own.links[0]
  const way = sideOf(first.e, side) * (first.back ? -1 : 1)
  // Inwards for one closed run is inwards for the others, each into its own inside, as the engine's inset has it.
  const inward = own.closed ? way * turnOf(own) : null
  for (const run of runs) {
    const w = run === own || inward === null || !run.closed ? way : inward * turnOf(run)
    const made = run.links.map(({ e, back }) => besides(e, by * w * (back ? -1 : 1)))
    if (made.some((e) => !e)) return { why: NO_OFFSET }
    const n = made.length
    const joints = []
    for (let i = 0; i < (run.closed && n > 1 ? n : n - 1); i++) {
      const j = (i + 1) % n
      const [a, b] = [run.links[i], run.links[j]]
      const [from, to] = [a.back ? 'a' : 'b', b.back ? 'b' : 'a']
      const [p, q] = [anchorAt(made[i], from), anchorAt(made[j], to)]
      joints.push([i, from, j, to])
      // Where the outline runs on smoothly the two ends meet already.
      if (dist(p, q) < 1e-4 || made[i].kind === 'spline' || made[j].kind === 'spline') continue
      const old = anchorAt(a.e, from)
      const at = crossings(made[i], made[j]).sort((x, y) => dist(x, old) - dist(y, old))[0]
      if (!at) return { why: mark('Two of the pieces would not meet again that far off.') }
      made[i] = ended(made[i], from, at)
      made[j] = ended(made[j], to, at)
    }
    // Turned about: the piece is shorter than what its corners take off it.
    if (made.some((e, i) => (e.kind === 'line' ? dot(sub(e.b, e.a), sub(run.links[i].e.b, run.links[i].e.a)) <= HAIR : e.kind === 'arc' && Math.abs(e.sweep - run.links[i].e.sweep) > Math.PI))) return { why: NO_OFFSET }
    const id = (i) => base + entities.length + i
    for (const [i, from, j, to] of joints) constraints.push({ kind: 'coincident', p: { entity: id(i), at: from }, q: { entity: id(j), at: to } })
    made.forEach((e, i) => {
      const was = run.links[i].e
      if (e.kind === 'line') constraints.push({ kind: 'parallel', a: was.id, b: id(i) }, { kind: 'distance', p: { entity: id(i), at: 'a' }, q: { line: was.id }, value: by })
      else if (isRound(e)) {
        constraints.push({ kind: 'concentric', a: was.id, b: id(i) })
        // A round between two lines has its size from them.
        const smooth = joints.find(([a, , b]) => (a === i || b === i) && [a, b].every((k) => k === i || made[k].kind === 'line') && sheet.relations.some((c) => c.kind === 'tangent' && [c.a, c.b].includes(was.id) && [c.a, c.b].includes(run.links[a === i ? b : a].e.id)))
        if (smooth) constraints.push({ kind: 'tangent', a: id(smooth[0]), b: id(smooth[2]) })
        else constraints.push({ kind: 'radius', entity: id(i), value: e.r })
      }
    })
    made.forEach((e, i) => entities.push({ ...e, ...drawnAs(run.links[i].e), id: base + entities.length }))
  }
  return { add: { entities, constraints, infer: false } }
}

/** Which way round a closed run goes: 1 counter-clockwise. */
function turnOf(run) {
  const p = run.links.flatMap(({ e, back }) => {
    const pts = pointsOn(e, 16)
    return back ? pts.reverse() : pts
  })
  let s = 0
  p.forEach((a, i) => (s += cross(a, p[(i + 1) % p.length])))
  return s >= 0 ? 1 : -1
}

/** Points along a piece, from its a to its b. */
export function pointsOn(e, n = 32) {
  if (e.kind === 'line') return [e.a, e.b]
  if (e.kind === 'point') return [e.p]
  if (e.kind === 'spline') return curvePoints(e.pts, e.closed)
  const [start, sweep] = e.kind === 'circle' ? [0, TAU] : [e.start, e.sweep]
  return Array.from({ length: n + 1 }, (_, i) => onCircle(e.c, e.r, start + (sweep * i) / n))
}

// ---- Extend and split ----------------------------------------------------------

/** Where a piece running on along its own line or circle comes to another piece as it stands: points of that one. */
function metOn(e, f) {
  if (f.kind === 'point') return []
  if (f.kind === 'spline') {
    const c = curvePoints(f.pts, f.closed, 24)
    return c.slice(1).flatMap((q, i) => metOn(e, { kind: 'line', a: c[i], b: q }))
  }
  return crossings(e, f).filter((p) => {
    if (f.kind === 'line') {
      const d = sub(f.b, f.a)
      const t = dot(sub(p, f.a), d) / (dot(d, d) || 1)
      return t > -1e-6 && t < 1 + 1e-6
    }
    return f.kind === 'circle' || wrap(angleOf(f.c, p) - f.start) <= f.sweep + 1e-6 || wrap(f.start - angleOf(f.c, p)) < 1e-6
  })
}

/** A line or an arc run on, at the end nearest the place clicked, to the next piece it comes to, and held on it. */
export function extendStep(id, p, sheet) {
  const e = of(sheet, id)
  if (!['line', 'arc'].includes(e?.kind)) return { why: mark('Only a line or an arc is run on.') }
  if (e.projected || e.fixed) return { why: mark('This piece is held where it is.') }
  const at = dist(anchorAt(e, 'a'), p) < dist(anchorAt(e, 'b'), p) ? 'a' : 'b'
  const end = anchorAt(e, at)
  if (joined(sheet.relations, id, at).length > 1) return { why: mark('That end is joined to another piece already.') }
  // How far past its end, along its own way.
  const past = (q) => {
    if (e.kind === 'line') return dot(sub(q, end), unit(sub(end, at === 'a' ? e.b : e.a)))
    const t = angleOf(e.c, q)
    const by = at === 'b' ? wrap(t - (e.start + e.sweep)) : wrap(e.start - t)
    return by < TAU - e.sweep - 1e-9 ? by * e.r : -1
  }
  let best = null
  for (const f of sheet.pieces) {
    if (f.id === id || (f.construction && !e.construction)) continue
    for (const q of metOn(e, f)) {
      const d = past(q)
      if (d > 1e-4 && (!best || d < best.d)) best = { d, q, f }
    }
  }
  if (!best) return { why: mark('There is no piece for it to run on to.') }
  const set = e.kind === 'line' ? { [at]: best.q } : (({ start, sweep }) => ({ c: e.c, r: e.r, start, sweep }))(ended(e, at, best.q))
  const corner = lineEnds(best.f).find((x) => dist(anchorAt(best.f, x), best.q) < ONE)
  const hold = corner ? { kind: 'coincident', p: { entity: id, at }, q: { entity: best.f.id, at: corner } } : { kind: 'pointOn', p: { entity: id, at }, on: best.f.kind === 'line' ? { line: best.f.id } : { curve: best.f.id } }
  // Its length is another now.
  const gone = sheet.relations.filter((c) => c.kind === 'length' && c.entity === id).map((c) => c.id)
  return { ...(gone.length ? { remove: { constraints: gone } } : {}), set: { [id]: set }, add: { constraints: [hold], infer: false } }
}

/** A line or an arc made two at a place on it, a circle two halves; what held its far end holds the second's. */
export function splitStep(id, p, sheet, ops = [], waiting = false) {
  const e = of(sheet, id)
  if (!['line', 'arc', 'circle'].includes(e?.kind)) return { why: mark('Only a line, an arc or a circle is split.') }
  if (e.projected || e.fixed) return { why: mark('This piece is held where it is.') }
  const next = nextId(sheet.pieces, sheet.relations, ops, waiting)
  if (e.kind === 'circle') {
    const start = angleOf(e.c, p)
    const half = (k) => ({ kind: 'arc', c: e.c, r: e.r, start: start + k * Math.PI, sweep: Math.PI, ...drawnAs(e), id: next + k })
    // A circle is taken out for its halves: what held it holds the first of them, where an arc takes it.
    const kept = sheet.relations.filter((c) => relationPieces(c).includes(id) && ['concentric', 'equal', 'tangent', 'radius', 'diameter'].includes(c.kind))
    const own = kept.map(({ id: _, ...c }) => ({ ...c, ...(c.kind === 'diameter' ? { kind: 'radius', value: c.value / 2, ...(c.expr ? { expr: `(${c.expr})/2` } : {}) } : {}), ...Object.fromEntries(['a', 'b', 'entity'].filter((k) => c[k] === id).map((k) => [k, next])) }))
    const placed = sheet.relations.filter((c) => (c.p?.entity === id && c.p.at === 'center') || (c.q?.entity === id && c.q.at === 'center')).map(({ id: _, ...c }) => ({ ...c, ...Object.fromEntries(['p', 'q'].filter((k) => c[k]?.entity === id).map((k) => [k, { entity: next, at: 'center' }])) }))
    return {
      remove: { pieces: [id] },
      add: { entities: [half(0), half(1)], constraints: [...own, ...placed, { kind: 'concentric', a: next, b: next + 1 }, { kind: 'coincident', p: { entity: next, at: 'b' }, q: { entity: next + 1, at: 'a' } }, { kind: 'coincident', p: { entity: next + 1, at: 'b' }, q: { entity: next, at: 'a' } }], infer: false },
    }
  }
  const ends = [anchorAt(e, 'a'), anchorAt(e, 'b')]
  const d = sub(ends[1], ends[0])
  const on = e.kind === 'line' ? add(e.a, d, dot(sub(p, e.a), d) / (dot(d, d) || 1)) : onCircle(e.c, e.r, angleOf(e.c, p))
  if (ends.some((x) => dist(x, on) < ONE)) return { why: mark('Click further from its end.') }
  const second = e.kind === 'line' ? { kind: 'line', a: on, b: e.b } : ended({ kind: 'arc', c: e.c, r: e.r, start: e.start, sweep: e.sweep }, 'a', on)
  const first = e.kind === 'line' ? { b: on } : (({ start, sweep }) => ({ c: e.c, r: e.r, start, sweep }))(ended(e, 'b', on))
  const gone = []
  const constraints = [{ kind: e.kind === 'line' ? 'parallel' : 'concentric', a: id, b: next }, { kind: 'coincident', p: { entity: id, at: 'b' }, q: { entity: next, at: 'a' } }]
  for (const { id: cid, ...c } of sheet.relations) {
    const far = ['p', 'q'].filter((k) => c[k]?.entity === id && c[k].at === 'b')
    if (far.length) {
      gone.push(cid)
      constraints.push({ ...c, ...Object.fromEntries(far.map((k) => [k, { entity: next, at: 'b' }])) })
    } else if (c.kind === 'length' && c.entity === id) {
      gone.push(cid)
      const { entity: _, ...rest } = c
      constraints.push({ ...rest, kind: 'distance', p: { entity: id, at: 'a' }, q: { entity: next, at: 'b' } })
    } else if (c.kind === 'equal' && e.kind === 'line' && [c.a, c.b].includes(id)) gone.push(cid)
    else if (c.kind === 'tangent' && [c.a, c.b].includes(id) && joined(sheet.relations, id, 'b').some((x) => x.entity === (c.a === id ? c.b : c.a))) {
      // What the far end ran on into, the second runs on into.
      gone.push(cid)
      constraints.push({ ...c, [c.a === id ? 'a' : 'b']: next })
    }
  }
  return { ...(gone.length ? { remove: { constraints: gone } } : {}), set: { [id]: first }, add: { entities: [{ ...second, ...drawnAs(e), id: next }], constraints, infer: false } }
}

// ---- A corner bevelled ----------------------------------------------------------

/** The corner two lines make cut off, `size` back along each, as a step; the line across held by its two setbacks. */
export function chamferStep(a, b, size, sheet, ops = [], waiting = false) {
  const [l, m] = [of(sheet, a), of(sheet, b)]
  if (l?.kind !== 'line' || m?.kind !== 'line') return { why: mark('Pick the two lines of the corner first.') }
  if (!(size > 0)) return { why: mark('Give the size of the chamfer first.') }
  const corner = crossings(l, m)[0]
  if (!corner) return { why: mark('Those two lines are parallel.') }
  const near = (e) => (dist(e.a, corner) < dist(e.b, corner) ? 'a' : 'b')
  const [i, j] = [near(l), near(m)]
  const other = { a: 'b', b: 'a' }
  if ([[l, i], [m, j]].some(([e, k]) => dist(e[other[k]], corner) <= size + ONE)) return { why: mark('A side is too short for a chamfer of that size.') }
  const back = (e, k) => add(corner, unit(sub(e[other[k]], corner)), size)
  const [p, q] = [back(l, i), back(m, j)]
  const next = nextId(sheet.pieces, sheet.relations, ops, waiting)
  const away = size * Math.abs(cross(unit(sub(l.b, l.a)), unit(sub(m.b, m.a))))
  const joint = sheet.relations.filter((c) => c.kind === 'coincident' && [[c.p, c.q], [c.q, c.p]].some(([x, y]) => x.entity === a && x.at === i && y.entity === b && y.at === j)).map((c) => c.id)
  const { gone, held } = heldFromFar(l, m, corner, sheet)
  const remove = [...joint, ...gone]
  return {
    ...(remove.length ? { remove: { constraints: remove } } : {}),
    set: { [a]: { [i]: p }, [b]: { [j]: q } },
    add: {
      entities: [{ kind: 'line', a: p, b: q, id: next }],
      constraints: [
        { kind: 'coincident', p: { entity: a, at: i }, q: { entity: next, at: 'a' } },
        { kind: 'coincident', p: { entity: b, at: j }, q: { entity: next, at: 'b' } },
        { kind: 'distance', p: { entity: a, at: i }, q: { line: b }, value: away },
        { kind: 'distance', p: { entity: b, at: j }, q: { line: a }, value: away },
        ...held,
      ],
      infer: false,
    },
  }
}

// ---- Shapes and copies ----------------------------------------------------------

/** How far a point lies from the line through two others. */
const offLine = (p, a, b) => Math.abs(cross(unit(sub(b, a)), sub(p, a)))
const deg = (a) => (a * 180) / Math.PI

/** What a slot, a polygon or an ellipse drawn by its clicks is, or null where it has no size yet. d: the clicks, the pointer's place the last. */
export function shapeOf(tool, d, { sides = 6 } = {}) {
  if (tool === 'slot' && d.length === 3) {
    const width = 2 * offLine(d[2], d[0], d[1])
    return dist(d[0], d[1]) > HAIR && width > HAIR ? { kind: 'slot', from: d[0], to: d[1], width } : null
  }
  if (tool === 'polygon' && d.length === 2) return dist(...d) > HAIR ? { kind: 'polygon', center: d[0], sides: Math.min(64, Math.max(3, Math.round(sides) || 6)), radius: dist(...d), angleDeg: deg(angleOf(...d)) } : null
  if (tool === 'ellipse' && d.length === 3) {
    const [a, b] = [dist(d[0], d[1]), offLine(d[2], d[0], d[1])]
    return a > HAIR && b > HAIR ? { kind: 'ellipse', center: d[0], a, b, angleDeg: deg(angleOf(d[0], d[1])) } : null
  }
  return null
}

/** A shape as lines and arcs, to be shown before it is made: pieces without ids. */
export function shapePieces(s) {
  const turn = ((s.angleDeg ?? 0) * Math.PI) / 180
  if (s.kind === 'circle') return [{ kind: 'circle', c: s.center, r: s.radius }]
  if (s.kind === 'ellipse') return [{ kind: 'spline', closed: true, pts: Array.from({ length: 16 }, (_, k) => turned(s.center, [s.a * Math.cos((k * TAU) / 16), s.b * Math.sin((k * TAU) / 16)], turn)) }]
  const loop = (c) => c.map((a, i) => ({ kind: 'line', a, b: c[(i + 1) % c.length] }))
  if (s.kind === 'polygon') return loop(Array.from({ length: s.sides }, (_, k) => onCircle(s.center, s.radius, turn + (k * TAU) / s.sides)))
  if (s.kind === 'rectangle') return loop([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => turned(s.center, [(x * s.size[0]) / 2, (y * s.size[1]) / 2], turn)))
  const t = angleOf(s.from, s.to)
  const r = s.width / 2
  const n = onCircle([0, 0], r, t + Math.PI / 2)
  return [{ kind: 'line', a: add(s.from, n), b: add(s.to, n) }, { kind: 'arc', c: s.to, r, start: t - Math.PI / 2, sweep: Math.PI }, { kind: 'line', a: add(s.to, n, -1), b: add(s.from, n, -1) }, { kind: 'arc', c: s.from, r, start: t + Math.PI / 2, sweep: Math.PI }]
}
const turned = (c, p, t) => [c[0] + p[0] * Math.cos(t) - p[1] * Math.sin(t), c[1] + p[0] * Math.sin(t) + p[1] * Math.cos(t)]

/** Copies of what is picked: in a row from one place to another, or round a point, the originals counted. */
export function patternStep(tool, ids, d, count) {
  if (!ids.length) return { why: mark('Pick the pieces to repeat first.') }
  const n = Math.round(count)
  if (!(n >= 2 && n <= 200)) return { why: mark('Give how many there are to be, two or more.') }
  if (tool === 'round') return { add: { patterns: [{ kind: 'circular', pieces: ids, center: d[0], count: n }] } }
  const by = sub(d[1], d[0])
  return Math.hypot(...by) > HAIR ? { add: { patterns: [{ kind: 'rectangular', pieces: ids, step: by, count: n }] } } : { why: mark('The two places are one.') }
}

/** The copies as they will lie, to be shown before they are made. */
export function patternPieces(tool, pieces, d, count) {
  const n = Math.min(200, Math.max(1, Math.round(count) || 1))
  return Array.from({ length: n - 1 }, (_, i) => i + 1).flatMap((k) => {
    const move = tool === 'round' ? (p) => turned(d[0], sub(p, d[0]), (k * TAU) / n) : (p) => add(p, sub(d[1], d[0]), k)
    const by = tool === 'round' ? (k * TAU) / n : 0
    return pieces.map((e) => ({ ...e, ...Object.fromEntries(['a', 'b', 'c', 'p'].filter((x) => e[x]).map((x) => [x, move(e[x])])), ...(e.pts ? { pts: e.pts.map(move) } : {}), ...(e.kind === 'arc' ? { start: e.start + by } : {}) }))
  })
}

// ---- A stroke along the cut -------------------------------------------------------

/** Under so many points of the cut a stroke lies by nothing. */
const FEW = 12

/**
 * What of the scan's cut a stroke was drawn along: { closed, points, chain } — points in the chain's order, closed where
 * the stroke comes round to where it began. pts: densified(); reach: how far from it the stroke may lie, mm.
 */
export function alongStroke(stroke, pts, reach) {
  if (stroke.length < 2) return null
  let length = 0
  stroke.forEach((p, i) => i && (length += dist(p, stroke[i - 1])))
  const closed = stroke.length > 7 && dist(stroke[0], stroke.at(-1)) < Math.max(2 * reach, 0.12 * length)
  const near = (p) => {
    let best = Infinity
    for (let i = 1; i < stroke.length; i++) best = Math.min(best, toRun(stroke[i - 1], stroke[i], p))
    if (closed) best = Math.min(best, toRun(stroke.at(-1), stroke[0], p))
    return best <= reach
  }
  let best = null
  pts.forEach((chain, c) => {
    const hit = chain.map(near)
    const n = hit.filter(Boolean).length
    if (n < FEW || (best && n <= best.n)) return
    // One run of it: from after the longest stretch left out, going round where the chain does.
    const loop = dist(chain[0], chain.at(-1)) < 1e-6
    let points = chain.filter((_, i) => hit[i])
    if (!closed) {
      const runs = []
      hit.forEach((h, i) => h && (i && hit[i - 1] ? runs.at(-1).push(i) : runs.push([i])))
      if (loop && runs.length > 1 && hit[0] && hit.at(-1)) runs[0] = [...runs.pop(), ...runs[0]]
      points = runs.sort((a, b) => b.length - a.length)[0].map((i) => chain[i])
    }
    best = { n, chain: c, points }
  })
  return best ? { closed, points: best.points, chain: best.chain } : { closed, points: stroke, chain: null }
}

function toRun(a, b, p) {
  const d = sub(b, a)
  const t = Math.min(1, Math.max(0, dot(sub(p, a), d) / (dot(d, d) || 1)))
  return dist(add(a, d, t), p)
}

const rmsOf = (list) => Math.sqrt(list.reduce((s, x) => s + x * x, 0) / (list.length || 1))
/** A curve's fit points at most, and at the least. */
const CURVE = [5, 24]

/** What a stretch of the cut is, line, arc or curve, the simplest that lies on it: { kind, rms, sweep? }. T: what it may be off by, mm. */
export function stretchOf(points, T) {
  const l = fitLine(points)
  const along = points.map((p) => dot(sub(p, l.at), l.dir))
  const line = rmsOf(points.map((p) => cross(l.dir, sub(p, l.at))))
  const length = Math.max(...along) - Math.min(...along)
  // Its own scatter, from point to point: a line is one where it is hardly further off than that.
  const c = fitCircle(points)
  const round = c ? rmsOf(points.map((p) => dist(p, c.c) - c.r)) : Infinity
  if (line <= T / 2 && (line <= T / 8 || round > line / 2 || length < 20 * T)) return { kind: 'line', rms: line }
  if (round <= T) return { kind: 'arc', rms: round }
  return { kind: 'spline', rms: Math.min(line, round) }
}

/**
 * A line, an arc or a curve through a stretch of the scan's cut, as a step: the engine's own fit within the stretch's
 * box, so that the scan's points stay behind the piece. level: how far from the sheet the cut lies.
 */
export function stretchStep(points, T, level = 0) {
  if (points.length < FEW) return { why: mark('Too little of the scan’s cut lies along that stroke.') }
  const what = stretchOf(points, T)
  const box = boundsOf([], [{ points }])
  const spread = 2 * T
  const mid = points[Math.floor(points.length / 2)]
  let length = 0
  points.forEach((p, i) => i && (length += dist(p, points[i - 1])))
  const as = what.kind === 'arc' ? { arcs: 1 } : what.kind === 'spline' ? { spline: Math.min(CURVE[1], Math.max(CURVE[0], Math.round(length / (40 * T)))) } : { detail: 0 }
  // A stretch, not its ends' neighbours: a straight one's box has next to no width of its own.
  const within = { min: box.min.map((v) => v - spread), max: box.max.map((v) => v + spread) }
  return { add: { fit: { chains: { at: mid }, within, share: 0, joinCorners: false, ...as, ...(level ? { level } : {}) } }, what }
}

/** How far a point lies from a shape's outline: in it negative. */
const OUTLINE = {
  // A box with round corners: half sizes and the corners' radius.
  box: ([w, h, r], p) => {
    const q = [Math.abs(p[0]) - w + r, Math.abs(p[1]) - h + r]
    return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0)) + Math.min(Math.max(q[0], q[1]), 0) - r
  },
  polygon: (n, [r], p) => {
    // Turned into the wedge about the nearest side's middle.
    const t = Math.atan2(p[1], p[0]) - Math.PI / n
    const wedge = t - Math.round((t * n) / TAU) * (TAU / n)
    const l = Math.hypot(...p)
    const flat = r * Math.cos(Math.PI / n)
    const half = r * Math.sin(Math.PI / n)
    const [x, y] = [l * Math.cos(wedge) - flat, l * Math.sin(wedge)]
    return Math.abs(y) <= half ? x : Math.hypot(x, Math.abs(y) - half)
  },
}

/** Sizes brought to where the points lie nearest: Gauss and Newton, damped. miss(x) → the points' distances. */
function settled(x, miss) {
  let at = miss(x)
  let best = rmsOf(at)
  let damp = 1e-3
  for (let it = 0; it < 40 && damp < 1e6; it++) {
    const J = x.map((v, k) => {
      const h = 1e-5 * Math.max(1, Math.abs(v))
      const moved = miss(x.map((w, i) => (i === k ? w + h : w)))
      return moved.map((m, i) => (m - at[i]) / h)
    })
    const n = x.length
    const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) * (i === j ? 1 + damp : 1) + (i === j ? 1e-12 : 0)))
    const g = J.map((a) => -a.reduce((s, v, k) => s + v * at[k], 0))
    const step = solved(A, g, n)
    const to = step && x.map((v, i) => v + step[i])
    const now = to && miss(to)
    const rms = now ? rmsOf(now) : Infinity
    if (rms < best) {
      const small = best - rms < 1e-9
      ;[x, at, best] = [to, now, rms]
      damp /= 5
      if (small) break
    } else damp *= 6
  }
  return { x, rms: best }
}

function solved(A, b, n) {
  const M = A.map((r, i) => [...r, b[i]])
  for (let i = 0; i < n; i++) {
    let p = i
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k
    if (Math.abs(M[p][i]) < 1e-14) return null
    ;[M[i], M[p]] = [M[p], M[i]]
    for (let k = 0; k < n; k++) {
      if (k === i) continue
      const f = M[k][i] / M[i][i]
      for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]
    }
  }
  return M.map((r, i) => r[n] / r[i])
}

/** Sides a polygon is tried with. */
const SIDES = [6, 5, 8, 3]
/** Points are thinned to so many before they are fitted. */
const ENOUGH = 240

/**
 * The shape a closed stroke is: a circle, a rectangle (its corners rounded where they are), a slot or a regular polygon,
 * as a sketch's shapes take it, with rms, or null where it is none of them. T: what it may be off by, mm; square: how near an axis it is laid along it, degrees.
 */
export function shapeAlong(points, T, square = 1) {
  const every = Math.max(1, Math.floor(points.length / ENOUGH))
  const pts = points.filter((_, i) => i % every === 0)
  if (pts.length < FEW) return null
  const box = boundsOf([], [{ points: pts }])
  const mid = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]
  const size = Math.max(...[0, 1].map((k) => box.max[k] - box.min[k]))
  if (!(size > 0)) return null
  const local = (x, p) => turned([0, 0], sub(p, [x[0], x[1]]), -x[2])
  const best = (starts, miss) => starts.map((x) => settled(x, miss)).sort((a, b) => a.rms - b.rms)[0]
  const found = []
  const c = fitCircle(pts)
  if (c && c.r < size) found.push({ rms: rmsOf(pts.map((p) => dist(p, c.c) - c.r)), sizes: 3, shape: { kind: 'circle', center: c.c, radius: c.r } })
  // The smallest box about them says which way it lies.
  const turns = Array.from({ length: 36 }, (_, i) => (i * Math.PI) / 72).map((t) => {
    const q = pts.map((p) => turned([0, 0], sub(p, mid), -t))
    const lo = [0, 1].map((k) => Math.min(...q.map((p) => p[k])))
    const hi = [0, 1].map((k) => Math.max(...q.map((p) => p[k])))
    return { t, w: (hi[0] - lo[0]) / 2, h: (hi[1] - lo[1]) / 2, c: add(mid, turned([0, 0], [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], t)) }
  })
  const b = turns.sort((x, y) => x.w * x.h - y.w * y.h)[0]
  const inside = (w, h, r) => Math.min(Math.max(Math.abs(r), 0), Math.min(Math.abs(w), Math.abs(h)))
  const rect = best([0, 0.4].map((k) => [...b.c, b.t, b.w, b.h, k * Math.min(b.w, b.h)]), (x) => pts.map((p) => OUTLINE.box([Math.abs(x[3]), Math.abs(x[4]), inside(x[3], x[4], x[5])], local(x, p))))
  const sharp = best([[...b.c, b.t, b.w, b.h]], (x) => pts.map((p) => OUTLINE.box([Math.abs(x[3]), Math.abs(x[4]), 0], local(x, p))))
  const long = best([[...b.c, b.w >= b.h ? b.t : b.t + Math.PI / 2, Math.max(b.w, b.h), Math.min(b.w, b.h)]], (x) => pts.map((p) => OUTLINE.box([Math.max(Math.abs(x[3]), Math.abs(x[4])), Math.abs(x[4]), Math.abs(x[4])], local(x, p))))
  const laid = (t, each) => {
    const d = deg(t)
    const to = Math.round(d / each) * each
    return Math.abs(d - to) <= square ? to : d
  }
  const box4 = (x, r) => {
    // Along u the side nearer to it, so that a level one is level: turned by 45° at most.
    let [t, w, h] = [laid(x[2], 90), Math.abs(x[3]), Math.abs(x[4])]
    const quarter = Math.round(t / 90)
    t -= 90 * quarter
    if (quarter % 2) [w, h] = [h, w]
    return { kind: 'rectangle', center: [x[0], x[1]], size: [2 * w, 2 * h], ...(t ? { angleDeg: t } : {}), ...(r > 0 ? { radius: r } : {}) }
  }
  found.push({ rms: sharp.rms, sizes: 5, shape: box4(sharp.x, 0) })
  const r = inside(rect.x[3], rect.x[4], rect.x[5])
  found.push({ rms: rect.rms, sizes: 6, shape: box4(rect.x, r) })
  const reach = Math.abs(long.x[3]) - Math.abs(long.x[4])
  if (reach > 0.02 * size) {
    const t = (laid(long.x[2], 90) * Math.PI) / 180
    const end = (k) => onCircle([long.x[0], long.x[1]], k * reach, t)
    found.push({ rms: long.rms, sizes: 5, shape: { kind: 'slot', from: end(-1), to: end(1), width: 2 * Math.abs(long.x[4]) } })
  }
  for (const n of SIDES) {
    const start = [0, 0.5].map((k) => [...(c?.c ?? mid), (k * TAU) / n, c?.r ?? size / 2])
    const f = best(start, (x) => pts.map((p) => OUTLINE.polygon(n, [Math.abs(x[3])], local(x, p))))
    found.push({ rms: f.rms, sizes: 4, shape: { kind: 'polygon', center: [f.x[0], f.x[1]], sides: n, radius: Math.abs(f.x[3]), angleDeg: laid(f.x[2], 180 / n) } })
  }
  // Of those that lie on it nearly as well, the one with the fewest sizes: a corner radius read out of the noise is none.
  const least = Math.min(...found.map((x) => x.rms))
  const [first] = found.filter((x) => x.rms <= Math.max(1.25 * least, least + T / 10)).sort((x, y) => x.sizes - y.sizes || x.rms - y.rms)
  return first.rms <= T ? { ...first.shape, rms: first.rms } : null
}
