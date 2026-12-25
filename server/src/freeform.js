// SPDX-License-Identifier: AGPL-3.0-only
// Profiles where they fit, surfaces where they stop (ROADMAP A6): a part whose
// base is profiles and that carries what none makes — a bent arm, a moulded
// lump on a machined plate — is its base, built as ever, and a freeform body
// over each piece of the scan that stands on one of the base's flat faces,
// fitted by Banana Scan (reverse.freeform.body) and joined to it.
//
// A piece that is turned — a bolt's shank on its head — is no surface: it is
// cylinders, stepped as it is, for the threads to be read on after. Nor is one
// that is a bent round bar — a hook, a handle — bent in any planes: it is a
// circle swept along its centreline (bars.js tracedBars).
//
// The pieces are found on the scan: its points past a flat face, in lumps that
// stand on it, which the best of the profiles misses. The base is the profile
// and the levels of the scan on the near side of that face, and everything
// past it the pieces'. It is one more candidate among the route's, kept only
// where it fits the scan clearly better than every profile (pipeline.js).

import { distToRoute } from './bars.js'
import { limitedCall, SURFACE_LIMIT_S } from './rounds.js'

/** Tried where the profiles fit less of the scan than this, %, and kept where it fits this many points more. */
export const FREEFORM_BELOW = 90
export const FREEFORM_GAIN = 3
/** Where the scan has a bent bar the stage is tried whatever the profiles fit, and kept where it fits this much more. */
export const BAR_GAIN = 1
/** Pieces at most, and the scan's share each is worth it from. */
const MOST = 4
const MIN_SHARE = 0.015
/** A piece the profiles fit this much of is theirs. */
const FITTED = 0.7
/** What else lies past the face is worth keeping in the base from this share of the scan. */
const KEPT_SHARE = 0.004
/** A face a piece stands on is square to the part's axes within this, and this much of the part seen along it. */
const COS_SQUARE = Math.cos((3 * Math.PI) / 180)
const FACE_SHARE = 0.05
/** Past a face by this, mm: clear of its scatter. More of the scan past it than this is not standing on it. */
const CLEAR = 0.5
const MOST_PAST = 0.75
/** A piece on a sloping face: its foot within this of the face's region, mm, and the profiles fit at most this much of it. */
const SLOPE_PAD = 2
const SLOPE_FITTED = 0.3

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * The frame a piece stands in: n up from the face, base a point on it, u and v two ways across. Square to an axis the
 * next two axes; on a sloping face (slope: { normal, point }) two ways square to its normal.
 */
export function standFrame(axis, sign, at, slope = null) {
  const e = (k) => [0, 1, 2].map((j) => (j === k ? 1 : 0))
  if (!slope) {
    const base = [0, 0, 0]
    base[axis] = at
    return { n: e(axis).map((x) => x * sign + 0), base, u: e((axis + 1) % 3), v: e((axis + 2) % 3) }
  }
  const L = Math.hypot(...slope.normal)
  const n = slope.normal.map((x) => x / L)
  const k = [0, 1, 2].reduce((a, j) => (Math.abs(n[j]) < Math.abs(n[a]) ? j : a), 0)
  const w = e(k)
  const c = [n[1] * w[2] - n[2] * w[1], n[2] * w[0] - n[0] * w[2], n[0] * w[1] - n[1] * w[0]]
  const l = Math.hypot(...c)
  const u = c.map((x) => x / l)
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
  return { n, base: slope.point, u, v }
}

/**
 * The pieces of a scan that stand on a flat face and the part misses: the face that explains the most, as
 * { axis (0–2), sign, at (its height along the axis), point, normal, pieces: [{ points, missed, share, fits, top, box,
 * turned? (turnedPiece's, of a round one), bar? (barPiece's, of a bent round bar) }], slanted: true where the face slopes (normal its own, at its point along axis, the pieces freeform), keeps: whether the profiles make something else past the face, a boss beside
 * the piece }, or null. cloud: { positions, normals, count }; values: each point's signed distance to the best part so far
 * (NaN past reach); faces: the scan's flat ones (regions.js); bars: the bent round bars traced on it (bars.js tracedBars).
 */
export function standingPieces(cloud, values, faces, { T, most = MOST, bars = [], allowSlanted = true }) {
  const P = cloud.positions
  const N = cloud.count
  if (!N) return null
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < N; i++)
    for (let k = 0; k < 3; k++) {
      const v = P[3 * i + k]
      if (v < min[k]) min[k] = v
      if (v > max[k]) max[k] = v
    }
  const size = max.map((v, k) => v - min[k])
  const h = Math.max(1, Math.max(...size) / 80)
  const off = (i) => !(Math.abs(values[i]) <= T)
  let best = null
  for (const f of faces ?? []) {
    const axis = [0, 1, 2].reduce((a, k) => (Math.abs(f.normal[k]) > Math.abs(f.normal[a]) ? k : a), 0)
    // A face square to an axis, or one that slopes (a wedge's): a piece on a sloping one is freeform only, its base the
    // profile cut off at the face.
    const slanted = Math.abs(f.normal[axis]) < COS_SQUARE
    const L = Math.hypot(...f.normal)
    if (slanted && (!(L > 0) || !allowSlanted || !f.box)) continue
    const [u, v] = [0, 1, 2].filter((k) => k !== axis)
    if (f.area < FACE_SHARE * size[u] * size[v]) continue
    const sign = Math.sign(f.normal[axis])
    const at = f.point[axis]
    const n = slanted ? f.normal.map((x) => x / L) : [0, 1, 2].map((k) => (k === axis ? sign : 0))
    const upOf = (i) => (P[3 * i] - f.point[0]) * n[0] + (P[3 * i + 1] - f.point[1]) * n[1] + (P[3 * i + 2] - f.point[2]) * n[2]
    const past = []
    for (let i = 0; i < N; i++) if (upOf(i) > CLEAR) past.push(i)
    if (past.length < MIN_SHARE * N || past.length > MOST_PAST * N) continue
    const standing = lumps(P, past, h).map((lump) => {
      const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
      let missed = 0
      let low = Infinity
      let high = -Infinity
      let top = lump[0]
      for (const i of lump) {
        if (off(i)) missed++
        const up = upOf(i)
        if (up < low) low = up
        if (up > high) (high = up), (top = i)
        for (let k = 0; k < 3; k++) {
          box.min[k] = Math.min(box.min[k], P[3 * i + k])
          box.max[k] = Math.max(box.max[k], P[3 * i + k])
        }
      }
      return { of: lump, high, points: lump.length, missed, share: lump.length / N, fits: 1 - missed / lump.length, low, top: [P[3 * top], P[3 * top + 1], P[3 * top + 2]], box }
    })
    // On a sloping face, a piece's foot lies on the face's own region (its plane runs on through the rest of the part),
    // and the profiles miss most of it.
    const onFace = (s) => !slanted || s.of.every((i) => upOf(i) > CLEAR + 2 * h || [0, 1, 2].every((k) => P[3 * i + k] >= f.box.min[k] - SLOPE_PAD && P[3 * i + k] <= f.box.max[k] + SLOPE_PAD))
    const on = standing.filter((s) => s.low <= CLEAR + 2 * h && onFace(s))
    const pieces = on.filter((s) => s.fits < (slanted ? SLOPE_FITTED : FITTED) && s.missed >= MIN_SHARE * N).sort((p, q) => q.missed - p.missed)
    if (!pieces.length || pieces.length > most) continue
    const score = pieces.reduce((s, p) => s + p.missed, 0)
    const keeps = standing.some((s) => !pieces.includes(s) && s.share >= KEPT_SHARE)
    // A sloping face's pieces stand alone on it: the base is cut off at the whole face.
    if (slanted && keeps) continue
    if (!best || score > best.score) best = { score, axis, sign, at, point: f.point, normal: n.map((x) => Number(x.toFixed(6)) + 0), pieces, keeps, ...(slanted ? { slanted: true } : {}) }
  }
  if (!best) return null
  const { score: _score, ...found } = best
  return {
    ...found,
    pieces: found.pieces.map(({ low: _low, high, of, ...p }) => {
      // On a sloping face, a turned piece or a bent bar stands square to it.
      const slope = found.slanted ? { normal: found.normal, point: found.point } : null
      const bar = bars.map((b) => barPiece(cloud, of, found.axis, found.sign, found.at, b, T, slope)).find(Boolean)
      if (bar) return { ...p, bar }
      const turned = turnedPiece(cloud, of, found.axis, found.sign, found.at, high, slope)
      return turned ? { ...p, turned } : p
    }),
  }
}

/** A piece is turned where this much of it faces its axis within TURN_DEG; a step is a run of one radius within STEP_MM, this long at least. */
const TURNED_SHARE = 0.75
const TURN_DEG = 12
const STEP_MM = 0.25
const STEP_LONG = 1
/** A thread's crests are met over this height, mm. */
const CREST = 2.5

/**
 * A piece round about a line along the axis it stands on: { center: [the two other axes], steps: [{ from, to, r }] },
 * heights past the face, or null. Its radius at a height is the crests' about there, so a thread is its major diameter.
 * On a sloping face (slope: { normal, point }) about a line square to it: center in standFrame's u and v, foot the
 * line's point on the face, axis its way up.
 */
export function turnedPiece(cloud, idx, axis, sign, at, high, slope = null) {
  const N = cloud.normals
  if (!N) return null
  const P = cloud.positions
  const F = standFrame(axis, sign, at, slope)
  const across = (A, i, w) => A[3 * i] * w[0] + A[3 * i + 1] * w[1] + A[3 * i + 2] * w[2]
  const up = (i) => (P[3 * i] - F.base[0]) * F.n[0] + (P[3 * i + 1] - F.base[1]) * F.n[1] + (P[3 * i + 2] - F.base[2]) * F.n[2]
  // Where the normals' lines meet, seen along the axis: n_u (v − c_v) = n_v (u − c_u) for each, weighed by how far it leans out.
  let [a, b, c, d, e] = [0, 0, 0, 0, 0]
  let sides = 0
  for (const i of idx) {
    const nu = across(N, i, F.u)
    const nv = across(N, i, F.v)
    if (Math.hypot(nu, nv) < 0.3) continue
    sides++
    const k = nu * across(P, i, F.v) - nv * across(P, i, F.u)
    a += nv * nv
    b -= nu * nv
    c += nu * nu
    d -= nv * k
    e += nu * k
  }
  const det = a * c - b * b
  if (sides < 50 || Math.abs(det) < 1e-6 * (a + c) ** 2) return null
  const center = [(d * c - b * e) / det, (a * e - b * d) / det]
  let round = 0
  const rs = []
  for (const i of idx) {
    const ru = across(P, i, F.u) - center[0]
    const rv = across(P, i, F.v) - center[1]
    const r = Math.hypot(ru, rv)
    const nu = across(N, i, F.u)
    const nv = across(N, i, F.v)
    const n = Math.hypot(nu, nv)
    if (n < 0.3) continue
    if (r > 1e-6 && Math.abs(nu * rv - nv * ru) <= Math.sin((TURN_DEG * Math.PI) / 180) * r * n) round++
    rs.push([up(i), r])
  }
  if (round < TURNED_SHARE * sides) return null
  // The crests' radius along it, then runs of one radius.
  const steps = []
  for (let h = 0.25; h < high; h += 0.5) {
    const near = rs.filter(([z]) => Math.abs(z - h) <= CREST / 2).map(([, r]) => r).sort((p, q) => p - q)
    if (near.length < 10) continue
    const r = near[Math.floor(0.97 * (near.length - 1))]
    const last = steps.at(-1)
    if (last && Math.abs(r - last.sum / last.n) <= STEP_MM) Object.assign(last, { to: h + 0.25, sum: last.sum + r, n: last.n + 1 })
    else steps.push({ from: last ? last.to : 0, to: h + 0.25, sum: r, n: 1 })
  }
  const kept = steps.filter((s) => s.to - s.from >= STEP_LONG).map((s) => ({ from: s.from, to: s.to, r: Math.round((100 * s.sum) / s.n) / 100 }))
  if (!kept.length) return null
  kept[0].from = 0
  for (let i = 1; i < kept.length; i++) kept[i].from = kept[i - 1].to
  kept.at(-1).to = Math.round(100 * high) / 100
  const out = { center: center.map((x) => Math.round(1000 * x) / 1000), share: Math.round((100 * round) / sides) / 100, steps: kept }
  if (!slope) return out
  const level = dot(F.base, F.n)
  return { ...out, foot: [0, 1, 2].map((k) => Math.round(1e4 * (center[0] * F.u[k] + center[1] * F.v[k] + level * F.n[k])) / 1e4), axis: F.n.map((x) => Number(x.toFixed(8)) + 0) }
}

/** This much of a bar's piece lies on it. */
const BAR_SHARE = 0.85
/**
 * A piece that is a bent bar: its route from the face — each end that meets it carried 1 mm into what it stands on — and to
 * the middle of its cap where it is free; { r, points, turns, bendRadius, feet: how many ends meet the face }. Null where
 * most of the piece is not the bar, or neither end meets the face. slope: { normal, point } of a sloping face.
 */
export function barPiece(cloud, idx, axis, sign, at, bar, T, slope = null) {
  const P = cloud.positions
  const on = []
  for (const i of idx) {
    const d = distToRoute([P[3 * i], P[3 * i + 1], P[3 * i + 2]], bar.points)
    // On its skin, or on a free end's cap within it; at a bend the corner lies outside the bar.
    if (d <= bar.r + Math.max(0.3 * bar.r, 2 * T)) on.push(i)
  }
  if (on.length < BAR_SHARE * idx.length) return null
  const F = standFrame(axis, sign, at, slope)
  const up = (p) => dot([0, 1, 2].map((k) => p[k] - F.base[k]), F.n)
  let feet = 0
  const points = bar.points.map((p) => [...p])
  for (const [end, next] of [[0, 1], [points.length - 1, points.length - 2]]) {
    const way = points[end].map((v, k) => v - points[next][k])
    const L = Math.hypot(...way)
    if (!(L > 0)) return null
    const d = way.map((v) => v / L)
    const down = -dot(F.n, d)
    if (down > 0.3 && up(points[end]) <= 4 * bar.r) {
      const go = (up(points[end]) + 1) / down
      points[end] = points[end].map((v, k) => Math.round(1e4 * (v + go * d[k])) / 1e4)
      feet++
      continue
    }
    // Free: the points within its radius past the trace's end are its cap.
    const cap = []
    for (const i of on) {
      const v = [0, 1, 2].map((k) => P[3 * i + k] - points[next][k])
      const along = dot(v, d)
      if (along > L - bar.r && Math.hypot(...v.map((x, k) => x - along * d[k])) < 0.8 * bar.r) cap.push(along)
    }
    if (cap.length < 5) continue
    cap.sort((p, q) => p - q)
    const to = cap[Math.floor(cap.length / 2)]
    if (to > L - bar.r) points[end] = points[next].map((v, k) => Math.round(1e4 * (v + to * d[k])) / 1e4)
  }
  return feet ? { ...bar, points, feet } : null
}

/** A bent bar swept from the face it stands on, joined to a body: the features made, or null with them taken off. */
async function barOnto({ tryCall, body, bar, name }) {
  // From an end that meets the face.
  const points = bar.points
  const d = points[1].map((v, k) => v - points[0][k])
  const L = Math.hypot(...d)
  const n = d.map((v) => v / L)
  const made = []
  const plane = `${name} start`
  const section = `Sketch ${name}`
  await tryCall('element_construct', { kind: 'plane', method: 'plane-coords', params: { nx: n[0], ny: n[1], nz: n[2], px: points[0][0], py: points[0][1], pz: points[0][2] }, name: plane }, { quiet: true })
  const sk = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: section, plane: { kind: 'plane', name: plane }, sketch: { shapes: [{ kind: 'circle', center: points[0], world: true, radius: bar.r }] } }, detail: 'none' }, { quiet: true })
  if (sk) made.push(section)
  const f = sk ? await tryCall('reverse_feature_add', { feature: { kind: 'sweep', name, profile: section, route: { points, bendRadius: bar.bendRadius }, op: 'join', target: body }, detail: 'none' }, { quiet: true }) : null
  if (f) made.push(name)
  const one = f && (f.json?.status ?? 'ok') === 'ok' ? ((await tryCall('reverse_body_check', { body }, { quiet: true }))?.json?.bodies ?? []).every((b) => b.closed !== false && (b.solids ?? 1) <= 1) : false
  if (one) return made
  for (const x of [...made].reverse()) await tryCall('reverse_feature_remove', { feature: x, detail: 'none' }, { quiet: true })
  return null
}

/** How far into what it stands on a cylinder begins, mm. */
const SINK = 0.5

/** A turned piece as cylinders on the face, joined to a body: the features made, or null with them taken off. */
async function cylindersOnto({ tryCall, body, stand, turned, name }) {
  const made = []
  const [u, v] = [(stand.axis + 1) % 3, (stand.axis + 2) % 3]
  for (const [i, s] of turned.steps.entries()) {
    const at = stand.at + stand.sign * s.from
    // From inside what it stands on, where that is as wide: the base's own length, rounded to a parameter, would part them.
    const sink = i === 0 || s.r <= turned.steps[i - 1].r ? SINK : 0
    // And on into a wider one above it, which cannot begin inside it: end on end, a rounding would part them.
    const next = turned.steps[i + 1]
    const long = s.to - s.from + (next && next.r > s.r ? Math.min(SINK, (next.to - next.from) / 2) : 0)
    let center = [0, 0, 0]
    center[stand.axis] = at
    center[u] = turned.center[0]
    center[v] = turned.center[1]
    let plane = { kind: 'world', axis: 'xyz'[stand.axis], offset: at }
    let extent = { kind: 'distance', from: -stand.sign * sink || 0, to: stand.sign * long }
    // Square to a sloping face: its circle on a plane square to the piece's axis, up it from its foot.
    if (turned.foot && turned.axis) {
      center = turned.foot.map((x, k) => Math.round(1e4 * (x + s.from * turned.axis[k])) / 1e4)
      plane = { kind: 'oriented', point: center, normal: turned.axis }
      extent = { kind: 'distance', from: -sink, to: Math.round(1e4 * long) / 1e4 }
    }
    const sketch = `Sketch ${name} ${i + 1}`
    const feature = `${name} ${i + 1}`
    const sk = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: sketch, plane, sketch: { shapes: [{ kind: 'circle', center, world: true, radius: s.r }] } }, detail: 'none' }, { quiet: true })
    const f = sk ? await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name: feature, sketchId: sketch, regions: 'all', extent, op: 'join', target: body }, detail: 'none' }, { quiet: true }) : null
    if (sk) made.push(sketch)
    if (f) made.push(feature)
    if (!f || (f.json?.status ?? 'ok') !== 'ok') {
      for (const x of [...made].reverse()) await tryCall('reverse_feature_remove', { feature: x, detail: 'none' }, { quiet: true })
      return null
    }
  }
  return made
}

/** Whether a point is a piece's: past the face it stands on, in its box. */
export const inPiece = (stand) => (p) => dot([0, 1, 2].map((k) => p[k] - stand.point[k]), stand.normal) > 0.05 && stand.pieces.some((x) => [0, 1, 2].every((k) => p[k] >= x.box.min[k] - 0.5 && p[k] <= x.box.max[k] + 0.5))

/** A scan's points without the pieces', for the levels of the base beside them. */
export function withoutPieces(cloud, stand) {
  const is = inPiece(stand)
  const keep = []
  for (let i = 0; i < cloud.count; i++) if (!is(cloud.positions.subarray(3 * i, 3 * i + 3))) keep.push(i)
  const take = (a) => {
    if (!a) return a
    const out = new Float32Array(3 * keep.length)
    keep.forEach((i, j) => out.set(a.subarray(3 * i, 3 * i + 3), 3 * j))
    return out
  }
  return { ...cloud, count: keep.length, positions: take(cloud.positions), normals: take(cloud.normals) }
}

/** Points in lumps: those whose cells of h mm touch. */
function lumps(P, idx, h) {
  const cells = new Map()
  for (const i of idx) {
    const key = `${Math.floor(P[3 * i] / h)},${Math.floor(P[3 * i + 1] / h)},${Math.floor(P[3 * i + 2] / h)}`
    const c = cells.get(key)
    if (c) c.push(i)
    else cells.set(key, [i])
  }
  const seen = new Set()
  const out = []
  for (const start of cells.keys()) {
    if (seen.has(start)) continue
    seen.add(start)
    const stack = [start]
    const lump = []
    while (stack.length) {
      const k = stack.pop()
      for (const i of cells.get(k)) lump.push(i)
      const [a, b, c] = k.split(',').map(Number)
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++)
          for (let z = -1; z <= 1; z++) {
            const n = `${a + x},${b + y},${c + z}`
            if (cells.has(n) && !seen.has(n)) {
              seen.add(n)
              stack.push(n)
            }
          }
    }
    out.push(lump)
  }
  return out
}

/** How far past the face a piece is cut off the scan, mm: clear of its scatter, then of a wider foot. */
const CUTS = [0.3, 0.6, 1]
/** A piece made, in words. */
export const pieceWords = (m) => (m.bar ? `a bent bar, Ø${m.bar.diameter}, ${m.bar.turns.length} bends at R${m.bar.bendRadius}` : m.turned ? `turned, ${m.turned.map((s) => `Ø${s.diameter} × ${s.length}`).join(' and ')}` : `freeform, ${m.faces ?? '?'} faces, ${m.withinT} % of its piece`)

/** A freeform body follows its piece this well within T, %, or is not it. */
const FOLLOWS = 60

/**
 * A freeform body over each piece, joined to a body: [{ name, features, faces, withinT (of its piece), box }] — a turned one
 * as cylinders, { name, features, turned, box }; a bent bar swept, { name, features, bar, box } — the pieces it could not be made of left off. stand: standingPieces'.
 */
export async function freeformOnto({ tryCall, body, stand, T, log = () => {} }) {
  const made = []
  const refused = []
  for (const [i, piece] of stand.pieces.entries()) {
    if (piece.bar) {
      const name = `Bar ${i + 1}`
      // Swept from an end that meets the face.
      const first = piece.bar.points[0]
      const far = piece.bar.points.at(-1)
      // Up from the face, square to it: a sloping one's too.
      const up = (p) => dot([0, 1, 2].map((k) => p[k] - stand.point[k]), stand.normal)
      const bar = up(first) <= 0 ? piece.bar : { ...piece.bar, points: [...piece.bar.points].reverse(), turns: [...piece.bar.turns].reverse() }
      const features = Math.min(up(first), up(far)) <= 0 ? await barOnto({ tryCall, body, bar, name }) : null
      if (features) {
        made.push({ name, features, bar: { diameter: Math.round(2000 * bar.r) / 1000, turns: bar.turns, bendRadius: bar.bendRadius, points: bar.points }, box: piece.box })
        continue
      }
      // Else as any piece.
      log(`A bent bar (Ø${Math.round(200 * bar.r) / 100} mm) could not be swept onto the base`)
    }
    if (piece.turned) {
      const name = `Turned ${i + 1}`
      const features = await cylindersOnto({ tryCall, body, stand, turned: piece.turned, name })
      if (features) made.push({ name, features, turned: piece.turned.steps.map((s) => ({ diameter: Math.round(200 * s.r) / 100, length: Math.round(100 * (s.to - s.from)) / 100 })), box: piece.box })
      else refused.push('its cylinders would not join the base')
      continue
    }
    const name = `Freeform ${i + 1}`
    let got = null
    let why = 'the engine refused it'
    let holed = false
    for (const cut of CUTS) {
      const point = stand.point.map((v, k) => v + cut * stand.normal[k])
      const { answer, stopped } = await limitedCall(tryCall, 'reverse_freeform_body', { at: piece.top, planes: [{ point, normal: stand.normal }], sink: cut + 1, tolerance: T, name, limit: SURFACE_LIMIT_S }, name, { quiet: true, refused: (e) => (holed ||= /\bholes? through it\b/.test(String(e?.message ?? ''))) })
      // Past its time on one cut, it would be on the next: taken off (limitedCall), and the piece left.
      if (stopped) {
        why = `it did not build within ${SURFACE_LIMIT_S} s`
        break
      }
      const r = answer?.json
      // A hole through it is through it at the next cut too. Cut level through the hole it is made in slabs, but the
      // kernel took minutes over joining the two, or did not finish: left to the profiles.
      if (!r && holed) {
        why = 'it has a hole through it'
        break
      }
      if (!r) continue
      const within = r.deviation?.within?.find((w) => Math.abs(w.mm - T) < 1e-6)?.pct ?? r.deviation?.within?.[0]?.pct ?? 0
      if (r.closed && r.valid !== false && within >= FOLLOWS) {
        got = { id: r.id, faces: r.faces ?? null, withinT: within }
        break
      }
      why = r.closed ? `it follows ${within} % of it` : 'it did not close'
      await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
    }
    if (!got) {
      refused.push(why)
      continue
    }
    const joined = `${name} joined`
    const f = await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name: joined, op: 'join', body, tool: got.id }, detail: 'none' }, { quiet: true })
    const ok = f && (f.json?.status ?? 'ok') === 'ok'
    const one = ok ? ((await tryCall('reverse_body_check', { body }, { quiet: true }))?.json?.bodies ?? []).every((b) => b.closed !== false && (b.solids ?? 1) <= 1) : false
    if (!ok || !one) {
      if (f) await tryCall('reverse_feature_remove', { feature: joined, detail: 'none' }, { quiet: true })
      await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
      refused.push('it would not join the base')
      continue
    }
    made.push({ name, features: [name, joined], faces: got.faces, withinT: got.withinT, box: piece.box })
  }
  if (refused.length) log(`${refused.length} piece${refused.length === 1 ? '' : 's'} standing on the base could not be made: ${[...new Set(refused)].join('; ')}`)
  return made
}

/** Whether a point lies on a piece: past the face it stands on, or on it at the piece's foot. */
export const pastFace =
  ({ stand, made }) =>
  (p) =>
    dot([0, 1, 2].map((k) => p[k] - stand.point[k]), stand.normal) > -0.1 && made.some((m) => !m.turned && !m.bar && [0, 1, 2].every((k) => p[k] >= m.box.min[k] - 1 && p[k] <= m.box.max[k] + 1))
