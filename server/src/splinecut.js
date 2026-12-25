// SPDX-License-Identifier: AGPL-3.0-only
// A sketch's spline cut at a line (mirror.js halveSketch, ROADMAP A2). The
// engine keeps a spline by its fit points and draws the smooth curve through
// them: cubic between two points, its bend running on evenly at each, straight
// at a free end (its core/flat/spline.ts, whose curve this is). Cut short, the
// points left would draw another curve near the cut, the new end being free
// and so straight there: fit points of the old curve are put in until the new
// one lies on it.

/** The cut curve lies this close to the whole one, mm. */
const LIES = 0.01
/** Fit points put in at most for that, a piece. */
const MORE = 16
/** Steps a segment is looked along at. */
const STEPS = 32

/** The spline's segments: { at(t), end } — t runs 0 to end, a whole number at each fit point; closed, on round again. e: { pts, closed, startDir, endDir }. */
export function splineCurve({ pts, closed = false, startDir, endDir }) {
  const n = pts.length
  const s = closed ? n : n - 1
  const h = Array.from({ length: s }, (_, k) => Math.hypot(pts[(k + 1) % n][0] - pts[k][0], pts[(k + 1) % n][1] - pts[k][1]))
  // The derivative at each point: the same second derivative on both its sides; none at a free end; the way given at a held one.
  const rows = pts.map(() => new Array(n).fill(0))
  const by = pts.map(() => [0, 0])
  for (let i = 0; i < n; i++) {
    const held = !closed && i === 0 ? startDir : !closed && i === n - 1 ? endDir : undefined
    if (held !== undefined) {
      rows[i][i] = 1
      by[i] = [Math.cos(held), Math.sin(held)]
      continue
    }
    if (closed || i > 0) {
      const [p, b] = [(i - 1 + n) % n, h[(i - 1 + s) % s]]
      rows[i][p] += 1 / b
      rows[i][i] += 2 / b
      for (const c of [0, 1]) by[i][c] += (3 * (pts[i][c] - pts[p][c])) / (b * b)
    }
    if (closed || i < n - 1) {
      const [q, b] = [(i + 1) % n, h[i % s]]
      rows[i][q] += 1 / b
      rows[i][i] += 2 / b
      for (const c of [0, 1]) by[i][c] += (3 * (pts[q][c] - pts[i][c])) / (b * b)
    }
  }
  // Each row's middle outweighs the rest: no row need change places.
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const f = rows[j][i] / rows[i][i]
      if (!f) continue
      for (let k = i; k < n; k++) rows[j][k] -= f * rows[i][k]
      for (const c of [0, 1]) by[j][c] -= f * by[i][c]
    }
  for (let i = n - 1; i >= 0; i--) for (const c of [0, 1]) by[i][c] = (by[i][c] - rows[i].reduce((a, v, k) => (k > i ? a + v * by[k][c] : a), 0)) / rows[i][i]
  const at = (t) => {
    const w = closed ? ((t % s) + s) % s : Math.min(Math.max(t, 0), s)
    const k = Math.min(Math.floor(w), s - 1)
    const u = w - k
    const [p, q, m0, m1] = [pts[k], pts[(k + 1) % n], by[k], by[(k + 1) % n]]
    const [a, b, c, d] = [2 * u ** 3 - 3 * u * u + 1, (u ** 3 - 2 * u * u + u) * h[k], -2 * u ** 3 + 3 * u * u, (u ** 3 - u * u) * h[k]]
    return [a * p[0] + b * m0[0] + c * q[0] + d * m1[0], a * p[1] + b * m0[1] + c * q[1] + d * m1[1]]
  }
  return { at, end: s }
}

/** How far a cut curve strays from the whole one, mm, and the place on it (its own t) where it strays most. ts: the whole curve's t at each of its points. */
function strays(whole, cut, ts) {
  let most = { off: 0, segment: 0 }
  for (let k = 0; k + 1 < ts.length; k++) {
    // The two do not run along at one pace: the nearest of the whole curve's places round it.
    const near = Array.from({ length: 2 * STEPS + 1 }, (_, i) => whole.at(ts[k] + ((ts[k + 1] - ts[k]) * i) / (2 * STEPS)))
    for (let i = 1; i < 8; i++) {
      const p = cut.at(k + i / 8)
      let off = Infinity
      for (let j = 0; j + 1 < near.length; j++) {
        const [a, b] = [near[j], near[j + 1]]
        const d = [b[0] - a[0], b[1] - a[1]]
        const l2 = d[0] ** 2 + d[1] ** 2
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)) : 0
        off = Math.min(off, Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]))
      }
      if (off > most.off) most = { off, segment: k }
    }
  }
  return most
}

/**
 * The spline e cut to side(p) ≥ 0, side the signed distance from a line, mm: 'all', 'none', or its kept pieces in order:
 * [{ pts, startDir?, endDir?, of: Map (the old fit point's number → the new one's) }]. A stretch that only touches the
 * line, within eps, is on neither side of it. Null where the points draw no curve.
 */
export function cutSpline(e, side, eps = 1e-3) {
  const n = e.pts?.length ?? 0
  const closed = Boolean(e.closed) && n >= 3
  if (n < 2 || e.pts.some((p, i) => (closed || i + 1 < n) && !(Math.hypot(p[0] - e.pts[(i + 1) % n][0], p[1] - e.pts[(i + 1) % n][1]) > 1e-9))) return null
  const whole = splineCurve({ ...e, closed })
  const s = (t) => side(whole.at(t))
  // Where it crosses, and the furthest it stands off the line on each stretch between two crossings.
  const cross = []
  for (let i = 0; i < whole.end * STEPS; i++) {
    let [a, b] = [i / STEPS, (i + 1) / STEPS]
    const sa = s(a)
    if (sa >= 0 === s(b) >= 0) continue
    for (let k = 0; k < 50; k++) {
      const m = (a + b) / 2
      if (s(m) >= 0 === sa >= 0) a = m
      else b = m
    }
    cross.push((a + b) / 2)
  }
  const marks = closed ? cross : [0, ...cross, whole.end]
  const depth = (a, b) => {
    let far = 0
    for (let i = 1; i < 4 * STEPS; i++) {
      const v = s(a + ((b - a) * i) / (4 * STEPS))
      if (Math.abs(v) > Math.abs(far)) far = v
    }
    return far
  }
  const spans = []
  if (closed && !cross.length) spans.push([0, whole.end, depth(0, whole.end)])
  else for (let i = 0; i + (closed ? 0 : 1) < marks.length; i++) {
    const [a, b] = [marks[i], i + 1 < marks.length ? marks[i + 1] : marks[0] + whole.end]
    if (b - a > 1e-9) spans.push([a, b, depth(a, b)])
  }
  const told = spans.filter(([, , d]) => Math.abs(d) > eps)
  if (!told.length || told.every(([, , d]) => d > 0)) return told.length ? 'all' : 'none'
  if (told.every(([, , d]) => d < 0)) return 'none'
  // A stretch that touches goes with the kept one beside it.
  const kept = []
  for (const [a, b, d] of spans) {
    const last = kept.at(-1)
    if (d > eps) {
      if (last?.open) (last.b = b), (last.told = true)
      else kept.push({ a, b, open: true, told: true })
    } else if (d >= -eps) {
      if (last?.open) last.b = b
    } else if (last) last.open = false
  }
  // Round a closed one, the last stretch may run on into the first.
  if (closed && kept.length > 1 && kept.at(-1).open && Math.abs(kept.at(-1).b - whole.end - kept[0].a) < 1e-9) {
    const last = kept.pop()
    kept[0] = { a: last.a, b: kept[0].b + whole.end }
  }
  return kept.map(({ a, b }) => {
    const ts = [a]
    for (let k = Math.ceil(a + 1e-9); k < b - 1e-9; k++) ts.push(k)
    ts.push(b)
    // A fit point hard by the cut makes a segment too short to steer by: the cut stands in for it.
    const least = 0.02
    if (ts.length > 2 && ts[1] - ts[0] < least) ts.splice(1, 1)
    if (ts.length > 2 && ts.at(-1) - ts.at(-2) < least) ts.splice(-2, 1)
    const ends = { ...(!closed && a === 0 && e.startDir !== undefined ? { startDir: e.startDir } : {}), ...(!closed && b === whole.end && e.endDir !== undefined ? { endDir: e.endDir } : {}) }
    const make = () => ({ pts: ts.map((t) => whole.at(t)), ...ends })
    for (let i = 0; i < MORE; i++) {
      const { off, segment } = strays(whole, splineCurve(make()), ts)
      if (off <= LIES) break
      ts.splice(segment + 1, 0, (ts[segment] + ts[segment + 1]) / 2)
    }
    const of = new Map()
    ts.forEach((t, i) => Math.abs(t - Math.round(t)) < 1e-9 && of.set(closed ? Math.round(t) % n : Math.round(t), i))
    return { ...make(), of }
  })
}
