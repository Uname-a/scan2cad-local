// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor's geometry (sketcher.js): a sketch's pieces on its sheet
// ([u, v] in mm) — where their ends are, how they are drawn, how far a point
// lies from one, how the scan's cut lies on them, the line or circle the cut
// itself would make, and which relations what is picked can take. Nothing here
// solves: Banana Scan does, on every step.

const TAU = 2 * Math.PI
const add = (p, q) => [p[0] + q[0], p[1] + q[1]]
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
const len = (p) => Math.hypot(p[0], p[1])
const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
const wrap = (a) => ((a % TAU) + TAU) % TAU
export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
const onCircle = (c, r, t) => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]

/** A curve through points, as the engine draws one: a natural cubic by chord length (closed: round again past its ends), sampled. */
export function curvePoints(pts, closed = false, per = 12) {
  let p = pts
  let from = 0
  let to = p.length - 1
  if (closed && p.length > 2) {
    const k = Math.min(4, p.length)
    p = [...p.slice(-k), ...p, ...p.slice(0, k + 1)]
    from = k
    to = k + pts.length
  }
  const n = p.length
  if (n < 3) return p.map((q) => [...q])
  const s = [0]
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.max(dist(p[i - 1], p[i]), 1e-9))
  const second = [0, 1].map((k) => {
    const m = new Array(n).fill(0)
    const u = new Array(n).fill(0)
    for (let i = 1; i < n - 1; i++) {
      const sig = (s[i] - s[i - 1]) / (s[i + 1] - s[i - 1])
      const q = sig * m[i - 1] + 2
      m[i] = (sig - 1) / q
      const d = (p[i + 1][k] - p[i][k]) / (s[i + 1] - s[i]) - (p[i][k] - p[i - 1][k]) / (s[i] - s[i - 1])
      u[i] = ((6 * d) / (s[i + 1] - s[i - 1]) - sig * u[i - 1]) / q
    }
    for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i]
    return m
  })
  const out = []
  for (let i = from; i < to; i++) {
    const h = s[i + 1] - s[i]
    for (let j = 0; j < per; j++) {
      const b = j / per
      const a = 1 - b
      out.push([0, 1].map((k) => a * p[i][k] + b * p[i + 1][k] + (((a ** 3 - a) * second[k][i] + (b ** 3 - b) * second[k][i + 1]) * h * h) / 6))
    }
  }
  out.push([...p[to]])
  return out
}

/** A piece's points to take hold of: [{ at, p }], named as relations name them. */
export function anchorsOf(e) {
  if (e.kind === 'line') return [{ at: 'a', p: e.a }, { at: 'b', p: e.b }]
  if (e.kind === 'arc') return [{ at: 'a', p: onCircle(e.c, e.r, e.start) }, { at: 'b', p: onCircle(e.c, e.r, e.start + e.sweep) }, { at: 'center', p: e.c }]
  if (e.kind === 'circle') return [{ at: 'center', p: e.c }]
  if (e.kind === 'point') return [{ at: 'center', p: e.p }]
  if (e.closed) return e.pts.map((p, i) => ({ at: `p${i}`, p }))
  return e.pts.map((p, i) => ({ at: i === 0 ? 'a' : i === e.pts.length - 1 ? 'b' : `p${i}`, p }))
}

export const anchorAt = (e, at) => anchorsOf(e).find((x) => x.at === at)?.p ?? (e.kind === 'line' ? middle(e.a, e.b) : null)
const middle = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]

/** A piece as an SVG path, v upwards. */
export function pathOf(e) {
  const at = ([u, v]) => `${u} ${-v}`
  if (e.kind === 'line') return `M${at(e.a)}L${at(e.b)}`
  if (e.kind === 'point') return ''
  if (e.kind === 'spline') return `M${curvePoints(e.pts, e.closed).map(at).join('L')}`
  const whole = e.kind === 'circle' || e.sweep >= TAU - 1e-9
  if (whole) return `M${at(onCircle(e.c, e.r, 0))}A${e.r} ${e.r} 0 1 0 ${at(onCircle(e.c, e.r, Math.PI))}A${e.r} ${e.r} 0 1 0 ${at(onCircle(e.c, e.r, 0))}`
  // Counter-clockwise with v up: anticlockwise on the screen too.
  return `M${at(onCircle(e.c, e.r, e.start))}A${e.r} ${e.r} 0 ${e.sweep > Math.PI ? 1 : 0} 0 ${at(onCircle(e.c, e.r, e.start + e.sweep))}`
}

function toSegment(a, b, p) {
  const d = sub(b, a)
  const l2 = dot(d, d)
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0
  return dist(p, [a[0] + t * d[0], a[1] + t * d[1]])
}

/** How far a point lies from a piece, mm. */
export function distanceTo(e, p) {
  if (e.kind === 'line') return toSegment(e.a, e.b, p)
  if (e.kind === 'point') return dist(e.p, p)
  if (e.kind === 'circle') return Math.abs(dist(e.c, p) - e.r)
  if (e.kind === 'arc') {
    const t = wrap(Math.atan2(p[1] - e.c[1], p[0] - e.c[0]) - e.start)
    if (t <= e.sweep) return Math.abs(dist(e.c, p) - e.r)
    return Math.min(dist(p, onCircle(e.c, e.r, e.start)), dist(p, onCircle(e.c, e.r, e.start + e.sweep)))
  }
  const c = curvePoints(e.pts, e.closed)
  let best = Infinity
  for (let i = 1; i < c.length; i++) best = Math.min(best, toSegment(c[i - 1], c[i], p))
  return best
}

/** The box round pieces and the scan's cut: { min, max }, or null where there is nothing. */
export function boundsOf(pieces, chains = []) {
  const min = [Infinity, Infinity]
  const max = [-Infinity, -Infinity]
  const take = (p) => {
    for (const k of [0, 1]) {
      min[k] = Math.min(min[k], p[k])
      max[k] = Math.max(max[k], p[k])
    }
  }
  for (const e of pieces) {
    if (e.kind === 'circle' || e.kind === 'arc') {
      const n = e.kind === 'circle' ? [0, Math.PI / 2, Math.PI, 1.5 * Math.PI] : Array.from({ length: 13 }, (_, i) => e.start + (e.sweep * i) / 12)
      for (const t of n) take(onCircle(e.c, e.r, t))
    } else for (const a of anchorsOf(e)) take(a.p)
  }
  for (const c of chains) c.points.forEach(take)
  return min[0] <= max[0] ? { min, max } : null
}

/** The cut's chains with a point at least every `step` mm: lists of points. */
export function densified(chains, step) {
  return chains.map(({ points, closed }) => {
    const out = []
    const all = closed && points.length > 2 && dist(points[0], points.at(-1)) > 1e-9 ? [...points, points[0]] : points
    all.forEach((p, i) => {
      if (i) {
        const q = all[i - 1]
        const n = Math.min(200, Math.ceil(dist(p, q) / step))
        for (let k = 1; k < n; k++) out.push([q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n])
      }
      out.push(p)
    })
    return out
  })
}

/** Past this the cut is of something else than the sketch: another wall, another level. */
export const FAR_MM = 1

/** How far a piece is brought back onto the cut from. */
export const FIT_MM = 3

/**
 * The cut against the sketch: each of its points by the nearest piece that is
 * part of the profile — { piece, d }, or null past `far`. pts: densified().
 */
export function readCut(pts, pieces, far = FAR_MM) {
  const real = pieces.filter((e) => !e.construction && e.kind !== 'point')
  return pts.map((chain) =>
    chain.map((p) => {
      let best = null
      for (const e of real) {
        const d = distanceTo(e, p)
        if (d <= far && (!best || d < best.d)) best = { piece: e.id, d }
      }
      return best
    }),
  )
}

/** The cut as runs to draw: { within, off, far }, each a list of point lists. mine: the points the sketch began on — off it now, they are off, not far. */
export function cutRuns(pts, read, T, mine = null) {
  const out = { within: [], off: [], far: [] }
  pts.forEach((chain, c) => {
    let run = null
    let was = null
    chain.forEach((p, i) => {
      const r = read[c][i]
      const kind = r ? (r.d <= T ? 'within' : 'off') : mine?.[c][i] ? 'off' : 'far'
      if (kind !== was) {
        // A run begins where the one before it ends.
        run = run ? [run.at(-1), p] : [p]
        out[kind].push(run)
        was = kind
      } else run.push(p)
    })
  })
  return out
}

/** How much of the cut the sketch began on (mine) lies within T of it now: { n, within } points. */
export function cutShare(read, mine, T) {
  let n = 0
  let within = 0
  read.forEach((chain, c) =>
    chain.forEach((r, i) => {
      if (!r && !mine[c][i]) return
      n++
      if (r && r.d <= T) within++
    }),
  )
  return { n, within }
}

/** How the cut lies on each piece: Map(id → { n, rms, max }). */
export function pieceReadings(read) {
  const m = new Map()
  for (const chain of read)
    for (const r of chain) {
      if (!r) continue
      const s = m.get(r.piece) ?? { n: 0, sum: 0, max: 0 }
      s.n++
      s.sum += r.d * r.d
      s.max = Math.max(s.max, r.d)
      m.set(r.piece, s)
    }
  return new Map([...m].map(([id, s]) => [id, { n: s.n, rms: Math.sqrt(s.sum / s.n), max: s.max }]))
}

/** The line of least squares through points: { at, dir } (both ways alike). */
export function fitLine(pts) {
  const n = pts.length
  const m = pts.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0])
  let xx = 0
  let xy = 0
  let yy = 0
  for (const p of pts) {
    const d = sub(p, m)
    xx += d[0] * d[0]
    xy += d[0] * d[1]
    yy += d[1] * d[1]
  }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy)
  return { at: m, dir: [Math.cos(t), Math.sin(t)] }
}

/** The circle of least squares (in distance) through points, or null where they lie along a line. */
export function fitCircle(pts) {
  const n = pts.length
  if (n < 5) return null
  const m = pts.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0])
  // The algebraic one to start from, then its distances brought down.
  const solve3 = (A, b) => {
    const M = A.map((r, i) => [...r, b[i]])
    for (let i = 0; i < 3; i++) {
      let p = i
      for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k
      if (Math.abs(M[p][i]) < 1e-12) return null
      ;[M[i], M[p]] = [M[p], M[i]]
      for (let k = 0; k < 3; k++) {
        if (k === i) continue
        const f = M[k][i] / M[i][i]
        for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]
      }
    }
    return M.map((r, i) => r[3] / r[i])
  }
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const b = [0, 0, 0]
  for (const q of pts) {
    const [x, y] = sub(q, m)
    const row = [x, y, 1]
    const z = x * x + y * y
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j]
      b[i] += row[i] * z
    }
  }
  const s = solve3(A, b)
  if (!s) return null
  let c = [m[0] + s[0] / 2, m[1] + s[1] / 2]
  let r = Math.sqrt(Math.max(0, s[2] + (s[0] * s[0] + s[1] * s[1]) / 4))
  for (let it = 0; it < 12; it++) {
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    const g = [0, 0, 0]
    for (const q of pts) {
      const d = sub(q, c)
      const l = len(d) || 1e-9
      const row = [-d[0] / l, -d[1] / l, -1]
      const e = l - r
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) J[i][j] += row[i] * row[j]
        g[i] -= row[i] * e
      }
    }
    const step = solve3(J, g)
    if (!step) return null
    c = add(c, [step[0], step[1]])
    r += step[2]
    if (Math.hypot(...step) < 1e-9) break
  }
  return r > 0 && r < 1e5 ? { c, r } : null
}

/**
 * A piece brought onto the scan's cut, as a step's `set` gives it, or null
 * where too little of the cut lies by it: a line's ends kept along it, an
 * arc's where they are round it. The worst tenth of the points is left out —
 * the corners, where the cut goes over to the next piece.
 */
export function fitToCut(e, pts, read) {
  let mine = pts.flatMap((chain, c) => chain.filter((_, i) => read[c][i]?.piece === e.id))
  if (mine.length < 8) return null
  if (e.kind === 'line') {
    const along = (p) => dot(sub(p, e.a), sub(e.b, e.a)) / (dist(e.a, e.b) ** 2 || 1)
    const inner = mine.filter((p) => along(p) > 0.08 && along(p) < 0.92)
    if (inner.length >= 8) mine = inner
    let f = fitLine(mine)
    const off = (p) => Math.abs(dot(sub(p, f.at), [-f.dir[1], f.dir[0]]))
    const kept = [...mine].sort((p, q) => off(p) - off(q)).slice(0, Math.max(8, Math.ceil(mine.length * 0.9)))
    f = fitLine(kept)
    const on = (p) => add(f.at, f.dir.map((d) => d * dot(sub(p, f.at), f.dir)))
    return { a: on(e.a), b: on(e.b) }
  }
  if (e.kind !== 'arc' && e.kind !== 'circle') return null
  let f = fitCircle(mine)
  if (!f) return null
  const off = (p) => Math.abs(dist(p, f.c) - f.r)
  f = fitCircle([...mine].sort((p, q) => off(p) - off(q)).slice(0, Math.max(8, Math.ceil(mine.length * 0.9))))
  if (!f) return null
  if (e.kind === 'circle') return { c: f.c, r: f.r }
  const angle = (p) => Math.atan2(p[1] - f.c[1], p[0] - f.c[0])
  const start = angle(onCircle(e.c, e.r, e.start))
  const sweep = wrap(angle(onCircle(e.c, e.r, e.start + e.sweep)) - start) || TAU
  // Turned inside out: another arc, not this one brought onto the scan.
  if (Math.abs(sweep - e.sweep) > Math.PI / 2) return null
  return { c: f.c, r: f.r, start, sweep }
}

/** The arc from a to b through m, counter-clockwise: { c, r, start, sweep }, or null where they lie along a line. */
export function arcThrough(a, b, m) {
  const [ax, ay] = a
  const [bx, by] = b
  const [mx, my] = m
  const d = 2 * (ax * (my - by) + mx * (by - ay) + bx * (ay - my))
  if (Math.abs(d) < 1e-9) return null
  const z = (x, y) => x * x + y * y
  const c = [(z(ax, ay) * (my - by) + z(mx, my) * (by - ay) + z(bx, by) * (ay - my)) / d, (z(ax, ay) * (bx - mx) + z(mx, my) * (ax - bx) + z(bx, by) * (mx - ax)) / d]
  const r = dist(c, a)
  const t = (p) => Math.atan2(p[1] - c[1], p[0] - c[0])
  // Counter-clockwise from a through m to b, or the other way round.
  const forward = wrap(t(m) - t(a)) < wrap(t(b) - t(a))
  const [p, q] = forward ? [a, b] : [b, a]
  return { c, r, start: t(p), sweep: wrap(t(q) - t(p)) }
}

/** The nearest anchor within `reach` mm of a point: { piece, at, p }, or null. skip(piece, at): none of those. */
export function nearestAnchor(pieces, p, reach, skip = () => false) {
  let best = null
  for (const e of pieces)
    for (const a of anchorsOf(e)) {
      const d = dist(a.p, p)
      if (d <= reach && (!best || d < best.d) && !skip(e.id, a.at)) best = { piece: e.id, at: a.at, p: a.p, d }
    }
  return best
}

/** How far past the ids seen a new piece's is, where steps under way may be given ids not seen yet. */
const ID_ROOM = 1000
const isEnd = (kind, at) => kind !== 'point' && (at === 'a' || at === 'b')
/** An id for a piece drawn, past every one the sheet and the steps have; a shape's pieces take it and those after it. */
export function nextId(pieces, relations, ops, waiting) {
  const given = ops.flatMap((op) => [...(op.add?.entities ?? []).map((x) => x.id ?? 0), ...(op.add?.shapes ?? []).map((x) => (x.id ?? 0) + Math.max(SIDES, (x.sides ?? 0) + 2) - 1)])
  return Math.max(0, ...pieces.map((x) => x.id), ...relations.map((x) => x.id), ...given) + (waiting ? ID_ROOM : 1)
}
const SIDES = 4

/**
 * A rectangle drawn from corner to corner, as a step adds it: { shapes, constraints? }, its corners joined as drawnOn joins
 * an end. The engine draws it round from its lowest corner, bottom, right, top and left, each side from the corner before it.
 */
export function rectangleOn(clicked, { pieces, relations = [] }, ops = [], waiting = false) {
  const [from, to] = clicked.map((x) => x.p)
  const id = nextId(pieces, relations, ops, waiting)
  const constraints = []
  clicked.forEach(({ p, on }, i) => {
    const kind = on && pieces.find((x) => x.id === on.entity)?.kind
    if (!kind || isEnd(kind, on.at)) return
    const [right, top] = [0, 1].map((k) => p[k] > (i ? from : to)[k])
    constraints.push({ kind: 'coincident', p: { entity: id + (top ? (right ? 2 : 3) : right ? 1 : 0), at: 'a' }, q: on })
  })
  const shape = { kind: 'rectangle', from, to }
  return constraints.length ? { shapes: [{ ...shape, id }], constraints } : { shapes: [shape] }
}

/**
 * A piece drawn, as a step adds it: { entities, constraints? }. The engine joins ends to ends by where they lie, and
 * nothing else; an end put on a point or on a centre, and a centre put on anything, are joined here by name.
 * clicked: its places, { p, on? } (on: the anchor each was put on, { entity, at }). sheet: { pieces, relations }; ops:
 * the steps so far; waiting: the sheet does not show them all yet.
 */
export function drawnOn(e, clicked, { pieces, relations = [] }, ops = [], waiting = false) {
  const id = nextId(pieces, relations, ops, waiting)
  const constraints = []
  for (const { p, on } of clicked) {
    const kind = on && pieces.find((x) => x.id === on.entity)?.kind
    const own = kind && anchorsOf(e).find((a) => dist(a.p, p) < 1e-6)?.at
    if (own && !(isEnd(e.kind, own) && isEnd(kind, on.at))) constraints.push({ kind: 'coincident', p: { entity: id, at: own }, q: on })
  }
  return constraints.length ? { entities: [{ ...e, id }], constraints } : { entities: [e] }
}

/** The nearest piece within `reach` mm: its id, or null. */
export function nearestPiece(pieces, p, reach) {
  let best = null
  for (const e of pieces) {
    const d = distanceTo(e, p)
    if (d <= reach && (!best || d < best.d)) best = { id: e.id, d }
  }
  return best?.id ?? null
}

/** The anchors one anchor is held on by coincidences, itself among them: [{ entity, at }]. */
export function joined(relations, entity, at) {
  const key = (a) => `${a.entity}/${a.at}`
  const seen = new Map([[`${entity}/${at}`, { entity, at }]])
  for (let grew = true; grew; ) {
    grew = false
    for (const c of relations) {
      if (c.kind !== 'coincident') continue
      const p = seen.has(key(c.p))
      const q = seen.has(key(c.q))
      if (p === q) continue
      const next = p ? c.q : c.p
      seen.set(key(next), { entity: next.entity, at: next.at })
      grew = true
    }
  }
  return [...seen.values()]
}

/** A piece with one of its points somewhere else, roughly as the solve will have it: what is drawn while it is dragged. */
export function movedPiece(e, at, p) {
  if (e.kind === 'line') return at === 'a' ? { ...e, a: p } : at === 'b' ? { ...e, b: p } : e
  if (e.kind === 'circle') return { ...e, c: p }
  if (e.kind === 'point') return { ...e, p }
  if (e.kind === 'arc') {
    if (at === 'center') return { ...e, c: p }
    const a = at === 'a' ? p : onCircle(e.c, e.r, e.start)
    const b = at === 'b' ? p : onCircle(e.c, e.r, e.start + e.sweep)
    const chord = dist(a, b)
    if (chord < 1e-6) return e
    const half = e.sweep / 2
    const r = chord / (2 * Math.sin(half) || 1)
    const h = r * Math.cos(half)
    const d = sub(b, a)
    const c = [(a[0] + b[0]) / 2 - (d[1] / chord) * h, (a[1] + b[1]) / 2 + (d[0] / chord) * h]
    return { ...e, c, r, start: Math.atan2(a[1] - c[1], a[0] - c[0]) }
  }
  const i = e.closed ? Number(at.slice(1)) : at === 'a' ? 0 : at === 'b' ? e.pts.length - 1 : Number(at.slice(1))
  return { ...e, pts: e.pts.map((q, k) => (k === i ? p : q)) }
}

/** A piece carried whole by d. */
export function carried(e, d) {
  if (e.kind === 'line') return { ...e, a: add(e.a, d), b: add(e.b, d) }
  if (e.kind === 'point') return { ...e, p: add(e.p, d) }
  if (e.kind === 'spline') return { ...e, pts: e.pts.map((q) => add(q, d)) }
  return { ...e, c: add(e.c, d) }
}

/** What a piece's `set` is to be where it now lies. */
/**
 * Pieces as construction, or as outline again: each taken out and drawn again as the other, which is how the engine has it
 * changed; what held them goes with them, their ends meet again where they met.
 */
export function constructionStep(pieces) {
  const free = pieces.filter((e) => e && !e.projected && e.kind !== 'point')
  if (!free.length) return null
  const to = !free.every((e) => e.construction)
  const drawn = (e) => {
    const of = { line: ['a', 'b'], arc: ['c', 'r', 'start', 'sweep'], circle: ['c', 'r'], spline: ['pts', 'closed', 'startDir', 'endDir'] }[e.kind]
    return { kind: e.kind, ...Object.fromEntries(of.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])), ...(to ? { construction: true } : {}) }
  }
  const changed = free.filter((e) => Boolean(e.construction) !== to)
  return { remove: { pieces: changed.map((e) => e.id) }, add: { entities: changed.map(drawn) } }
}

export function setOf(e) {
  if (e.kind === 'line') return { a: e.a, b: e.b }
  if (e.kind === 'point') return { p: e.p }
  if (e.kind === 'spline') return { pts: e.pts }
  return { c: e.c, r: e.r }
}

/** The pieces a relation or a dimension is on. */
export function relationPieces(c) {
  const out = []
  for (const k of ['entity', 'a', 'b', 'line']) if (typeof c[k] === 'number') out.push(c[k])
  for (const k of ['p', 'q']) if (typeof c[k]?.entity === 'number') out.push(c[k].entity)
  for (const k of ['q', 'on', 'about']) for (const j of ['line', 'curve']) if (typeof c[k]?.[j] === 'number') out.push(c[k][j])
  return out
}

const parallel = (l, m) => {
  const a = sub(l.b, l.a)
  const b = sub(m.b, m.a)
  return Math.abs(a[0] * b[1] - a[1] * b[0]) / ((len(a) || 1) * (len(b) || 1)) < 0.02
}

/**
 * The relations and dimensions what is picked can take: [{ kind, constraints,
 * dimension? }], as a step's add takes them. picked: [{ piece, at? }] — at
 * names a point of the piece; without it, the whole piece. A dimension is at
 * what it measures now, and is then given its number. What the pieces have
 * already is left out, and level for an upright line: it would have no length.
 */
export function relationsFor(picked, pieces, relations = []) {
  const key = (c) => `${c.kind}${c.axis ?? ''}/${relationPieces(c).sort().join()}/${[c.p?.at, c.q?.at].sort().join()}`
  const have = new Set(relations.map(key))
  const straight = (id) => relations.some((c) => (c.kind === 'horizontal' || c.kind === 'vertical') && c.entity === id)
  return possible(picked, pieces)
    .map((x) => ({ ...x, constraints: x.constraints.filter((c) => !have.has(key(c)) && !((c.kind === 'horizontal' || c.kind === 'vertical') && straight(c.entity))) }))
    .filter((x) => x.constraints.length)
}

function possible(picked, pieces) {
  const of = (id) => pieces.find((e) => e.id === id)
  const whole = picked.filter((x) => !x.at && of(x.piece)?.kind !== 'point').map((x) => of(x.piece)).filter(Boolean)
  const points = picked.filter((x) => x.at || of(x.piece)?.kind === 'point').map((x) => ({ entity: x.piece, at: x.at ?? 'center' }))
  const lines = whole.filter((e) => e.kind === 'line')
  const rounds = whole.filter((e) => e.kind === 'arc' || e.kind === 'circle')
  const curves = whole.filter((e) => e.kind === 'spline')
  const out = []
  const one = (kind, c, dimension = false) => out.push({ kind, constraints: [{ kind, ...c }], ...(dimension ? { dimension: true } : {}) })
  if (!points.length && lines.length && lines.length === whole.length) {
    for (const kind of ['horizontal', 'vertical']) out.push({ kind, constraints: lines.map((e) => ({ kind, entity: e.id })) })
  }
  if (!points.length && whole.length === 2) {
    const [a, b] = whole.map((e) => e.id)
    if (lines.length === 2) {
      one('parallel', { a, b })
      one('perpendicular', { a, b })
      one('collinear', { line: a, on: { line: b } })
    }
    if (rounds.length === 2) one('concentric', { a, b })
    if (lines.length === 2 || rounds.length === 2) one('equal', { a, b })
    if ((rounds.length || curves.length) && lines.length < 2 && !(curves.length && rounds.some((e) => e.kind === 'circle'))) one('tangent', { a, b })
    if (lines.length === 2) {
      if (parallel(...lines)) one('distance', { p: { entity: a, at: 'a' }, q: { line: b } }, true)
      else one('angle', { a, b }, true)
    }
    if (rounds.length === 2) one('distance', { p: { entity: a, at: 'center' }, q: { entity: b, at: 'center' } }, true)
  }
  if (!points.length && whole.length === 1) {
    const e = whole[0]
    if (e.kind === 'line') one('length', { entity: e.id }, true)
    if (e.kind === 'circle') one('diameter', { entity: e.id }, true)
    if (e.kind === 'arc') one('radius', { entity: e.id }, true)
  }
  if (points.length === 2 && !whole.length) {
    const [p, q] = points
    if (p.entity !== q.entity) one('coincident', { p, q })
    one('distance', { p, q }, true)
    out.push({ kind: 'distanceX', dimension: true, constraints: [{ kind: 'distance', p, q, axis: 'x' }] })
    out.push({ kind: 'distanceY', dimension: true, constraints: [{ kind: 'distance', p, q, axis: 'y' }] })
  }
  if (points.length === 1 && whole.length === 1) {
    const [p] = points
    const e = whole[0]
    if (p.entity !== e.id) {
      one('pointOn', { p, on: e.kind === 'line' ? { line: e.id } : { curve: e.id } })
      if (e.kind === 'line') one('distance', { p, q: { line: e.id } }, true)
    }
  }
  if (points.length === 2 && lines.length === 1 && whole.length === 1) one('symmetric', { p: points[0], q: points[1], about: { line: lines[0].id } })
  return out
}

/** What a dimension measures on the sheet now: mm, or degrees for an angle; null where it cannot be told. */
export function measured(c, pieces) {
  const of = (id) => pieces.find((e) => e.id === id)
  const at = (a) => (of(a?.entity) ? anchorAt(of(a.entity), a.at) : null)
  if (c.kind === 'length') return of(c.entity)?.kind === 'line' ? dist(of(c.entity).a, of(c.entity).b) : null
  if (c.kind === 'radius') return of(c.entity)?.r ?? null
  if (c.kind === 'diameter') return of(c.entity)?.r ? 2 * of(c.entity).r : null
  if (c.kind === 'angle') {
    const [l, m] = [of(c.a), of(c.b)]
    if (l?.kind !== 'line' || m?.kind !== 'line') return null
    const d = (e) => Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0])
    return (((d(m) - d(l)) % Math.PI) + Math.PI) % Math.PI * (180 / Math.PI)
  }
  if (c.kind !== 'distance') return null
  const p = at(c.p)
  if (!p) return null
  if (typeof c.q?.line === 'number') {
    const l = of(c.q.line)
    if (l?.kind !== 'line') return null
    const d = sub(l.b, l.a)
    return Math.abs(d[0] * (p[1] - l.a[1]) - d[1] * (p[0] - l.a[0])) / (len(d) || 1)
  }
  const q = at(c.q)
  if (!q) return null
  return c.axis === 'x' ? Math.abs(p[0] - q[0]) : c.axis === 'y' ? Math.abs(p[1] - q[1]) : dist(p, q)
}

/** Where a dimension's number is written on the sheet, beside what it measures. */
export function labelAt(c, pieces) {
  const of = (id) => pieces.find((e) => e.id === id)
  if (c.kind === 'length') return of(c.entity)?.kind === 'line' ? middle(of(c.entity).a, of(c.entity).b) : null
  if (c.kind === 'radius' || c.kind === 'diameter') {
    const e = of(c.entity)
    return e?.c ? (e.kind === 'arc' ? onCircle(e.c, e.r, e.start + e.sweep / 2) : onCircle(e.c, e.r, Math.PI / 4)) : null
  }
  if (c.kind === 'angle') {
    const [l, m] = [of(c.a), of(c.b)]
    return l?.a && m?.a ? middle(middle(l.a, l.b), middle(m.a, m.b)) : null
  }
  if (c.kind !== 'distance') return null
  const p = of(c.p?.entity) ? anchorAt(of(c.p.entity), c.p.at) : null
  const l = typeof c.q?.line === 'number' ? of(c.q.line) : null
  const q = l ? middle(l.a, l.b) : of(c.q?.entity) ? anchorAt(of(c.q.entity), c.q.at) : null
  return p && q ? middle(p, q) : p
}

/**
 * A corner made round, as a step. A side's length would hold what the round
 * leaves of it, and the outline grow by the rest: it is held from its far end
 * to the other side instead, as a drawing dimensions a rounded corner.
 */
export function roundStep(a, b, { pieces, relations, radius = null }) {
  const of = (id) => pieces.find((e) => e.id === id)
  const op = { add: { rounds: [{ a, b, ...(radius ? { radius } : {}) }], infer: false } }
  const [l, m] = [of(a), of(b)]
  if (l?.kind !== 'line' || m?.kind !== 'line') return op
  // Where they meet: the ends nearest each other.
  const corner = [l.a, l.b].flatMap((p) => [m.a, m.b].map((q) => ({ d: dist(p, q), p }))).sort((x, y) => x.d - y.d)[0].p
  const { gone, held } = heldFromFar(l, m, corner, { pieces, relations })
  if (gone.length) {
    op.remove = { constraints: gone }
    op.add.constraints = held
  }
  return op
}

/** The lengths of two lines whose corner is cut back, held from their far ends to the other line instead: { gone: the relations to take out, held: those in their place }. */
export function heldFromFar(l, m, corner, { pieces, relations }) {
  const near = (e, p) => (dist(e.a, p) < dist(e.b, p) ? 'a' : 'b')
  const d = (e) => sub(e.b, e.a)
  const square = Math.abs(dot(d(l), d(m))) / ((len(d(l)) || 1) * (len(d(m)) || 1)) < 1e-4
  const gone = []
  const held = []
  for (const [e, other] of [[l, m], [m, l]]) {
    for (const c of relations) {
      if (c.kind !== 'length' || c.entity !== e.id) continue
      gone.push(c.id)
      const far = near(e, corner) === 'a' ? 'b' : 'a'
      const dim = { kind: 'distance', p: { entity: e.id, at: far }, q: { line: other.id } }
      held.push({ ...dim, value: measured(dim, pieces), ...(c.expr && square ? { expr: c.expr } : {}) })
    }
  }
  return { gone, held }
}

/** A dimension given another number, as a step: the one out, the same in its place under its own id. */
export function dimensionStep(c, value) {
  const { expr: _expr, ...rest } = c
  void _expr
  return { remove: { constraints: [c.id] }, add: { constraints: [{ ...rest, value }], infer: false } }
}

// ---- A sketch in the engine -------------------------------------------------
// What the engine is asked and what is made of its answers, the same for the
// live session's server (src/sketchedit.js, live.js) and Studio's window
// (studio/sketch-edit.js). call: (tool, args) → { json }, throwing a refusal.

/** Under this a line has no length, a circle no radius, mm. */
const NO_SIZE = 1e-3
/** The scan's cut: chains at most, and corners in each. */
const MAX_CHAINS = 60
const CHAIN_POINTS = 1500

/** The pieces with no size left: a line or an arc whose ends meet, a circle closed to a point. */
export function vanished(sketch) {
  return (sketch?.entities ?? []).filter((e) => (e.kind === 'line' ? Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) : e.kind === 'arc' ? e.r * Math.min(e.sweep, 1) : e.kind === 'circle' ? e.r : 1) < NO_SIZE).map((e) => e.id)
}

/** A step on a sketch; call: (tool, args) → { json }. Returns the engine's answer. */
export const playOp = async (call, sketch, op) => (await call('reverse_sketch_edit', { sketch, ...op, detail: 'brief' })).json ?? {}

/**
 * The answer to the last thing a window asked of a sketch. One that says a later one was asked for, where this window
 * asked for none (two requests out of order, another window on the same sketch), is asked for again: null where still
 * asked for (wanted()) and passed over each time, else the answer as it came. waits: ms before each time again, apart
 * by chance, so that two windows do not go on passing each other over.
 */
export async function lastAnswer(ask, wanted, waits = [0, 200, 600, 1500]) {
  for (let i = 0; ; i++) {
    const r = await ask()
    if (!r.superseded || !wanted()) return r
    if (i === waits.length) return null
    await new Promise((done) => setTimeout(done, waits[i] * (0.5 + Math.random())))
    if (!wanted()) return r
  }
}

/**
 * Whether a sketch set whole still lies as it was drawn, every piece within near mm. The engine solves it afresh, and one
 * whose relations hardly hold it (lines in line with a hair's breadth of another) comes out elsewhere with all of them kept.
 */
export function liesAsDrawn(was, now, near = 0.005) {
  const there = new Map((now?.entities ?? []).map((e) => [e.id, e]))
  const same = (a, b) => (typeof a === 'number' ? Math.abs(a - b) <= near : Array.isArray(a) ? a.length === b?.length && a.every((x, i) => same(x, b[i])) : true)
  const ends = (e) => ['start', 'sweep'].map((k) => (e[k] ?? 0) * (e.r ?? 0))
  return was.entities.every((e) => {
    const f = there.get(e.id)
    return Boolean(f) && ['a', 'b', 'c', 'p', 'r', 'points'].every((k) => e[k] === undefined || same(e[k], f[k])) && same(ends(e), ends(f))
  })
}

const r4 = (v) => Math.round(v * 1e4) / 1e4
/** A point, or a list of them, to a tenth of a micron: the page's, small; the engine keeps its own. */
const r4all = (v) => (typeof v === 'number' ? r4(v) : Array.isArray(v) ? v.map(r4all) : v)

/** A sketch as the page shows it, from reverse_feature_list { feature, detail: "full" } and the last step's answer (or none). near: nearOf. */
export function sheetOf(f, answer = null, near = []) {
  const fitted = f.fitted ?? {}
  return {
    id: f.id,
    name: f.name,
    pieces: (f.sketch?.entities ?? []).map((e) => ({ ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'points' && k !== 'scatter' && k !== 'source')), ...Object.fromEntries(['a', 'b', 'c', 'p', 'pts'].filter((k) => e[k]).map((k) => [k, r4all(e[k])])), ...(fitted[e.id] ? { fitted: fitted[e.id] } : {}) })),
    relations: (f.sketch?.constraints ?? []).map((c) => ({ ...c })),
    // Where the sheet lies in the part: its origin, and the directions of its u and v.
    ...(f.frame ? { frame: { origin: f.frame.origin, basisU: f.frame.basisU, basisV: f.frame.basisV } } : {}),
    regions: f.regions?.length ?? 0,
    // Where the outline does not meet, from the last step; unknown before one.
    open: Array.isArray(answer?.open) ? answer.open.length : null,
    loose: answer?.solve?.underConstrained ?? null,
    moved: answer?.moved?.count ?? null,
    short: answer?.set?.short?.length ?? 0,
    near,
  }
}

/** The relations a sketch's pieces nearly have, as the engine reads them: [{ kind, pieces, off, unit, sigmas, constraints }]. More pieces than the page reads: none. */
export async function nearOf(call, f) {
  const n = f.sketch?.entities?.length ?? 0
  if (!n || n > 400) return []
  const got = await call('reverse_sketch_candidates', { sketch: f.id, limit: 60 }).catch((err) => {
    if (['stuck', 'cancelled', 'page_lost', 'ended'].includes(err.code)) throw err
  })
  return (got?.json?.candidates ?? []).map(({ kind, pieces, off, unit, sigmas, constraints }) => ({ kind, pieces, off, unit, sigmas, constraints }))
}

/** Places along a sketch's profile, some on each piece. */
function along(pieces) {
  const on = (e, t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
  return pieces.flatMap((e) => {
    if (e.construction) return []
    if (e.kind === 'line') return [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => [e.a[0] + t * (e.b[0] - e.a[0]), e.a[1] + t * (e.b[1] - e.a[1])])
    if (e.kind === 'circle') return Array.from({ length: 8 }, (_, i) => on(e, (i * Math.PI) / 4))
    if (e.kind === 'arc') return [0.1, 0.5, 0.9].map((t) => on(e, e.start + t * e.sweep))
    return e.kind === 'spline' ? e.pts : []
  })
}

/**
 * On which side of a plane fitted to the scan the material lies: 1 along the plane's normal, -1 against it. seen: the
 * scan's outward normal at the plane's middle, or null; where it says nothing (a hole there, an edge), the side with
 * more of the scan. least, most: how far the scan reaches against and along the normal, mm.
 */
export function materialSide(normal, seen, least, most) {
  const out = seen ? normal.reduce((s, x, i) => s + x * seen[i], 0) : 0
  if (Math.abs(out) >= 0.5) return out > 0 ? -1 : 1
  return most > -least ? 1 : -1
}

/** How much of a sketch a cut follows, 0 to 1: the places along it with the cut within 0.5 mm. A cut grazing a rough face is long, and follows nothing. */
export function followed(pieces, chains) {
  const places = along(pieces)
  if (!places.length) return 0
  const near = (p) =>
    chains.some((c) =>
      c.points.some((b, i) => {
        if (!i) return false
        const a = c.points[i - 1]
        const d = [b[0] - a[0], b[1] - a[1]]
        const l2 = d[0] * d[0] + d[1] * d[1]
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)) : 0
        return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]) <= 0.5
      }),
    )
  return places.filter(near).length / places.length
}

/** Where the scan's cut on a sketch's plane does not follow it — it lies on a face of the part — the cut is taken this far off it, mm: where it follows it most. */
const CUT_AT = [0.3, -0.3, 1, -1]
/** With nothing drawn yet for a cut to follow, a face of the part is cut this far under it, mm. */
const UNDER_FACE = 0.4

/**
 * The scan's cut a sketch opens over, { offset, chains }: on its plane, or a little off it where it follows the sketch
 * better by a fifth. cut(offset): the cut there; elements(): the reference elements, asked for a sketch on one of them.
 */
export async function openingCut(cut, plane, pieces, elements) {
  const onFace = plane.kind === 'bodyFace'
  if (pieces.every((e) => e.construction)) {
    const under = onFace ? await cut(-UNDER_FACE) : null
    return under?.chains.length ? under : cut(0)
  }
  // On a plane that lies in the scan's own surface the cut is its roughness too, which follows any sketch: a little off it, where that does as well.
  const inSurface = !plane.offset && (onFace || (plane.kind === 'plane' && (await elements()).some((x) => (x.id === plane.id || (plane.name && x.name === plane.name)) && x.source?.type === 'fitted')))
  for (const at of inSurface ? CUT_AT.slice(0, 2) : []) {
    const c = await cut(at)
    if (followed(pieces, c.chains) > 0.8) return c
  }
  const first = await cut(0)
  let best = { ...first, follows: followed(pieces, first.chains) }
  for (const at of best.follows > 0.8 ? [] : CUT_AT) {
    const c = await cut(at)
    const follows = followed(pieces, c.chains)
    if (follows > best.follows + (best.offset === 0 ? 0.2 : 0)) best = { ...c, follows }
  }
  return { offset: best.offset, chains: best.chains }
}

/**
 * A plane moved along its normal by so much, and where that is as the engine's slicing counts it: from the plane without
 * its own offset — on a coordinate plane the coordinate itself. A plane on a face of the part is read with the frame it
 * came to, which the engine does not take back.
 */
function movedPlane({ frame: _, ...plane }, by) {
  if (plane.kind === 'oriented') {
    const l = Math.hypot(...plane.normal)
    return { at: by ? { ...plane, point: plane.point.map((x, i) => x + (by * plane.normal[i]) / l) } : plane, offset: by }
  }
  const offset = r4((plane.offset ?? 0) + by)
  return { at: offset ? { ...plane, offset } : plane.offset ? { ...plane, offset: 0 } : plane, offset }
}

/** The scan cut on a sketch's plane (offset: mm along its normal from it), on its sheet: [{ closed, points }], the longest first. */
export async function scanCut(call, plane, offset = 0) {
  const { at, offset: height } = movedPlane(plane, offset)
  const level = (await call('reverse_section_stack', { plane: movedPlane(plane, 0).at, offsets: [height] })).json?.levels?.[0]
  const chains = (level?.chains ?? [])
    .map((c) => ({ index: c.index, closed: c.closed, points: c.points ?? 0 }))
    .sort((a, b) => b.points - a.points)
    .slice(0, MAX_CHAINS)
  const out = []
  for (const c of chains) {
    try {
      const points = (await call('reverse_section_outline', { plane: at, chain: c.index, maxPoints: CHAIN_POINTS, tolerance: 0.005 })).json?.shape?.points
      if (points?.length > 1) out.push({ closed: c.closed, points })
    } catch (err) {
      if (err.code === 'cancelled') throw err
      // A chain too short to have an outline.
    }
  }
  return out
}
