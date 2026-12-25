// SPDX-License-Identifier: AGPL-3.0-only
// What is cut into a moulded part's side (leaningsolid.js): a notch in one wall, a corner taken off, one end stepped down.
// There the part's outline differs from the one below or above it in one place alone and lies on it everywhere else. Stood up
// as slabs of their own, those walls would stand some thousandths of a millimetre apart, a hair of a ledge all along them that no
// round or chamfer builds on. So the whole outline goes on over it, and what is missing is cut out, from outside in. Where one
// outline does stand on another, as the hollow over the ribs of a tray on those between them, their common walls are made one.

/** How far a point lies off a closed polygon, negative inside it, and which way its nearest side runs. */
export function off(p, poly) {
  let d = Infinity
  let edge = [1, 0]
  let inside = false
  for (let k = 0; k < poly.length; k++) {
    const [a, b] = [poly[k], poly[(k + 1) % poly.length]]
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
    const near = Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t)
    if (near < d && (ex || ey)) [d, edge] = [near, [ex / Math.hypot(ex, ey), ey / Math.hypot(ex, ey)]]
    if (b[1] > p[1] !== a[1] > p[1] && p[0] < ((a[0] - b[0]) * (p[1] - b[1])) / (a[1] - b[1]) + b[0]) inside = !inside
  }
  return { d: inside ? -d : d, edge }
}
export const outside = (p, poly) => off(p, poly).d

/** A place this far in from the whole outline, mm, is cut away and no scatter. */
const CUT_MM = 0.4
/** The rest of the outline lies on the whole one along this share of it at least, or it is a boss of its own and no part cut away. */
const FLUSH = 0.4
/** The tool that cuts it runs this far out past the part's side, mm. */
const PAST_SIDE = 1

/**
 * What is cut out of an outline's side, where `by` off the whole one all round as its walls' lean puts it, it is that but
 * for some of it further in, none of it further out, the rest on it to within so many mm: its points along each place cut
 * away, [[[u, v] …]]; null where it is another outline.
 */
export function cutAway(part, whole, by, within) {
  const at = part.map((p) => outside(p, whole) - by)
  const share = (test) => at.filter(test).length / (at.length || 1)
  if (share((d) => d > 2 * within) > 0.01 || share((d) => d < -CUT_MM - within) <= 0.01 || share((d) => Math.abs(d) <= 2 * within) < FLUSH) return null
  // From a point that is on the side, so that no place is taken for two.
  const from = at.findIndex((d) => d >= -CUT_MM - within)
  const places = [[]]
  for (let k = 0; k < part.length; k++) {
    const q = (from + k) % part.length
    if (at[q] < -CUT_MM - within) places.at(-1).push(part[q])
    else if (places.at(-1).length) places.push([])
  }
  return places.filter((run) => run.length > 1)
}

/** Whether two such places, one above the other, are one: each lies along the other. */
export const samePlace = (a, b) => [[a, b], [b, a]].every(([p, q]) => p.filter((x) => Math.abs(outside(x, q)) <= CUT_MM).length >= 0.9 * p.length)

/** The one of cutPolygons' that cuts that place; null for none, or where another is as near. */
export function cutOf(polygons, place) {
  const of = (polygons ?? []).filter((poly) => place.filter((p) => outside(p, poly) < CUT_MM).length > 0.5 * place.length)
  return of.length === 1 ? of[0] : null
}

/** The corners of a sketch that is one loop of straight lines, in turn, across axis i of the part's frame; null for any other. listed: the sketch as listed, { sketch, frame }. */
export function cornersOf(listed, i) {
  const { frame } = listed ?? {}
  const pieces = (listed?.sketch?.entities ?? []).filter((e) => !e.construction && !e.projected)
  if (!frame?.basisU || pieces.length < 3 || pieces.some((e) => e.kind !== 'line')) return null
  const [m, n] = [0, 1, 2].filter((k) => k !== i)
  const place = ([u, v]) => [m, n].map((k) => frame.origin[k] + u * frame.basisU[k] + v * frame.basisV[k])
  const left = pieces.map((e) => [place(e.a), place(e.b)])
  const [first] = left.splice(0, 1)
  const out = [first[1]]
  while (left.length) {
    const end = out.at(-1)
    const far = (p) => Math.hypot(p[0] - end[0], p[1] - end[1])
    const k = left.findIndex(([a, b]) => Math.min(far(a), far(b)) < 0.01)
    if (k < 0) return null
    const [[a, b]] = left.splice(k, 1)
    out.push(far(a) < far(b) ? b : a)
  }
  return Math.hypot(out.at(-1)[0] - first[0][0], out.at(-1)[1] - first[0][1]) < 0.01 ? out : null
}

/** A side of one outline is a side of the one it stands on carried on, where it is within so many mm and degrees of it. */
const SAME_WALL = 0.1
const SAME_WAY = Math.cos((0.5 * Math.PI) / 180)

const minus = (a, b) => [a[0] - b[0], a[1] - b[1]]
const go = (p, d, by) => [p[0] + d[0] * by, p[1] + d[1] * by]
const unit = (v) => {
  const len = Math.hypot(...v) || 1
  return [v[0] / len, v[1] / len]
}

/** Which way is out of a polygon, over its side from a to b. */
function outwardOf(poly) {
  const turn = Math.sign(poly.reduce((s, p, k) => s + p[0] * poly[(k + 1) % poly.length][1] - poly[(k + 1) % poly.length][0] * p[1], 0)) || 1
  return (a, b) => unit([(b[1] - a[1]) * turn, (a[0] - b[0]) * turn])
}

/**
 * An outline's corners with each side that is another's carried on laid exactly on it: others [{ corners, by }], by how far
 * out their walls' lean puts them at this one's height. Returns { corners, on: which of the others }; null where none is, or where a corner would move further than a wall may.
 */
export function onOtherWalls(corners, others) {
  const sides = (poly) => {
    const out = outwardOf(poly)
    return poly.map((a, k) => ({ a, b: poly[(k + 1) % poly.length], out: out(a, poly[(k + 1) % poly.length]) }))
  }
  const walls = others.flatMap(({ corners: c, by }, of) => sides(c).map((s) => ({ at: go(s.a, s.out, by), out: s.out, of })))
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
  const on = new Set()
  const mine = sides(corners).map((s) => {
    const away = (w) => Math.max(...[s.a, s.b].map((p) => Math.abs(dot(minus(p, w.at), w.out))))
    const near = walls.filter((w) => dot(w.out, s.out) > SAME_WAY && away(w) < SAME_WALL).sort((p, q) => away(p) - away(q))[0]
    if (near) on.add(near.of)
    return near ?? { at: s.a, out: s.out }
  })
  if (!on.size) return null
  const moved = corners.map((p, k) => {
    const [f, g] = [mine.at(k - 1), mine[k]]
    const det = f.out[0] * g.out[1] - f.out[1] * g.out[0]
    if (Math.abs(det) < 0.02) return null
    const [c, d] = [dot(f.at, f.out), dot(g.at, g.out)]
    const q = [(c * g.out[1] - d * f.out[1]) / det, (f.out[0] * d - g.out[0] * c) / det]
    return Math.hypot(...minus(q, p)) < 3 * SAME_WALL ? q : null
  })
  return moved.every(Boolean) ? { corners: moved, on: [...on] } : null
}

/**
 * What is cut away, each place a polygon that runs out past the part's side: corners, the outline's own there (cornersOf);
 * whole, the whole outline's; by: as cutAway's; points: { part, whole }, both as the scan has them, to hold it against.
 * Null where straight cuts do not make it.
 */
export function cutPolygons({ corners, whole, by, points }) {
  if (!corners || !whole) return null
  const n = corners.length
  const mid = (k) => corners[k].map((v, q) => (v + corners[(k + 1) % n][q]) / 2)
  const inAt = corners.map((_, k) => outside(mid(k), points.whole) - by < -CUT_MM)
  const starts = inAt.flatMap((v, k) => (v && !inAt.at(k - 1) ? [k] : []))
  if (!starts.length) return null
  // A corner lies further off for the lean than a wall does.
  const off = CUT_MM + 1.5 * Math.abs(by)
  const gone = whole.map((p) => outside(p, corners) > off)
  // Far enough past the side for the whole outline where it is widest.
  const past = PAST_SIDE + Math.abs(by)
  const outward = outwardOf(whole)
  const w = whole.length
  const pushed = whole.map((p, k) => {
    const [a, b] = [outward(whole.at(k - 1), p), outward(p, whole[(k + 1) % w])]
    return go(p, [a[0] + b[0], a[1] + b[1]], past / Math.max(0.2, 1 + a[0] * b[0] + a[1] * b[1]))
  })
  const far = (p, q) => Math.hypot(...minus(p, q))
  const ends = starts.map((s) => {
    const run = [corners[s]]
    for (let k = s; inAt[k % n] && run.length <= n; k++) run.push(corners[(k + 1) % n])
    const [from, to] = [go(run[0], unit(minus(run[0], run[1])), past), go(run.at(-1), unit(minus(run.at(-1), run.at(-2))), past)]
    return { from, to, run, round: null }
  })
  // The whole outline's corners that are gone go with the cut whose ends are nearest them.
  for (const [first, v] of gone.entries()) {
    if (!v || gone.at(first - 1)) continue
    const round = []
    for (let k = first; gone[k % w] && round.length < w; k++) round.push(pushed[k % w])
    const ways = ends.filter((e) => !e.round).flatMap((e) => [round, [...round].reverse()].map((r) => ({ e, r, d: far(e.to, r[0]) + far(e.from, r.at(-1)) })))
    if (!ways.length) return null
    const { e, r } = ways.reduce((a, b) => (b.d < a.d ? b : a))
    e.round = r
  }
  const out = ends.map(({ from, to, run, round }) => [from, ...run.slice(1, -1), to, ...(round ?? [])])
  // It takes what is gone, but for the rounds beside it, and nothing that is there.
  const inOne = (p, by) => out.some((poly) => outside(p, poly) < by)
  const missing = points.whole.filter((p) => outside(p, points.part) > off)
  if (missing.filter((p) => !inOne(p, 0.1)).length > 0.05 * missing.length || points.part.filter((p) => inOne(p, -CUT_MM)).length > 0.01 * points.part.length) return null
  return out
}
