// SPDX-License-Identifier: AGPL-3.0-only
// The scan set by datums (ROADMAP B7), 3-2-1: three features of the CAD part,
// fitted to the scan, are put where the drawing has them, and everything else
// is then read from there. A is the flat face the part is set on: it says how
// the part leans and how high it lies. B is the line: a side face, which says
// how it is turned and how far over, or a round hole or pin, which says where
// it is along A. C is the point that is left: another face, or a hole.
//
// By numbers alone, no engine: the best fit has laid the scan already, and the
// datums move it a little from there as one rigid piece. Six conditions, two
// or three a datum, fix its six ways to move. The engine's own align_datum
// makes such a move from a plane, a line and a point, but says nothing of how
// well they are known, and it is that which has to be carried on: a datum has
// a ± as any feature has (featurefit.js), and what is read from it takes that
// on. Each value is still one weighted sum of points' errors, the datums'
// points among them, so what a value and its datum share is counted once, and a
// short datum makes a far value as unsure as it is.

import { WAVES, across, along, axisAt, cellsWithin, extentOf, fitElement, independentOf, invert, moveRow, planeAt, planeHit, spread, t95, unit, weigh } from './featurefit.js'

export const LETTERS = ['A', 'B', 'C']

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const rad = Math.PI / 180

/** A flat face stands across another at 45° or more: a side with its draft still does. */
const ACROSS = Math.sin(45 * rad)
/** A round datum's axis is square to A to within this. */
const SQUARE = Math.cos(1 * rad)
/** Two round datums this near each other say nothing of how the part is turned, mm. */
const APART = 1

/**
 * What each datum fixes: conditions { i (which datum), kind: 'height' | 'slope' | 'axis', d (the direction) }, six in all,
 * of three elements of the CAD part (measured.js elementOf); or { why, which }: 'flat' (A is not flat), 'kind' (B or C is neither flat nor a cylinder), 'across' (it does
 * not stand across A), 'square' (a round one not square to A), 'same' (B and C fix the same way).
 */
export function datumRules(elements) {
  const [A, B, C] = elements
  if (A.kind !== 'plane') return { why: 'flat', which: 0 }
  for (const [i, e] of [[1, B], [2, C]]) {
    if (e.kind !== 'plane' && e.kind !== 'cylinder') return { why: 'kind', which: i }
    if (e.kind === 'plane' && Math.hypot(...cross(A.n, e.n)) < ACROSS) return { why: 'across', which: i }
    if (e.kind === 'cylinder' && Math.abs(dot(A.n, e.axis)) < SQUARE) return { why: 'square', which: i }
  }
  const [u, v] = across(A.n)
  const rules = [{ i: 0, kind: 'height' }, { i: 0, kind: 'slope', d: u }, { i: 0, kind: 'slope', d: v }]
  const inA = (d) => sub(d, scale(A.n, dot(d, A.n)))
  if (B.kind === 'plane') {
    const e = unit(cross(A.n, B.n))
    rules.push({ i: 1, kind: 'height' }, { i: 1, kind: 'slope', d: e })
    if (C.kind === 'plane' && Math.abs(dot(C.n, e)) < ACROSS) return { why: 'same', which: 2 }
    rules.push(C.kind === 'plane' ? { i: 2, kind: 'height' } : { i: 2, kind: 'axis', d: e })
    return { rules }
  }
  rules.push({ i: 1, kind: 'axis', d: u }, { i: 1, kind: 'axis', d: v })
  if (C.kind === 'plane') rules.push({ i: 2, kind: 'slope', d: unit(cross(A.n, C.n)) })
  else {
    const line = inA(sub(C.at, B.at))
    if (Math.hypot(...line) < APART) return { why: 'same', which: 2 }
    rules.push({ i: 2, kind: 'axis', d: unit(cross(A.n, line)) })
  }
  return { rules }
}

/** One condition on its fit: r, how far it is from met; g, how that moves with the fit's unknowns; move, with the scan as a whole (moveRow). */
function conditionOf(rule, fit) {
  const { element: E, nominal: N, basis } = fit
  if (rule.kind === 'height') return { fit, r: planeHit(E, N.at, N.n), g: planeAt(fit, N.at), move: moveRow(N.n, N.at) }
  if (rule.kind === 'slope') return { fit, r: -dot(rule.d, E.n) / dot(N.n, E.n), g: [0, dot(rule.d, basis[0]), dot(rule.d, basis[1])], move: [0, 0, 0, ...cross(rule.d, N.n)] }
  const z = along(E, N.at)
  return { fit, r: dot(sub(add(E.at, scale(E.axis, z)), N.at), rule.d), g: axisAt(fit, rule.d, z), move: moveRow(rule.d, N.at) }
}

/** The inverse of a square matrix, its rows and columns first put on one scale (lengths beside angles), or null. */
function inverse(m) {
  const row = m.map((r) => 1 / (Math.hypot(...r) || 1))
  const col = m[0].map((_, j) => 1 / (Math.hypot(...m.map((r, i) => r[j] * row[i])) || 1))
  const a = m.map((r, i) => r.map((v, j) => v * row[i] * col[j]))
  // (aᵀa)⁻¹aᵀ, as invert() is for symmetric ones; scaled back.
  const inv = invert(a.map((_, i) => a.map((_, j) => a.reduce((s, r) => s + r[i] * r[j], 0))))
  if (!inv) return null
  return inv.map((r, i) => m.map((_, k) => col[i] * row[k] * r.reduce((s, v, j) => s + v * a[k][j], 0)))
}

/** The rigid move of none, and one taken after another: { R (3 rows), t }. */
export const STILL = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }
export const turned = (m, v) => m.R.map((r) => dot(r, v))
export const moved = (m, p) => add(turned(m, p), m.t)
function after(b, a) {
  return { R: b.R.map((r) => [0, 1, 2].map((j) => r[0] * a.R[0][j] + r[1] * a.R[1][j] + r[2] * a.R[2][j])), t: moved(b, a.t) }
}
/** A small move [shifts, turns about the origin] as a rigid one. */
function rigid(q) {
  const w = q.slice(3)
  const a = Math.hypot(...w)
  const k = a > 0 ? scale(w, 1 / a) : [0, 0, 1]
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? c : 0) + (1 - c) * k[i] * k[j] + s * [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]][i][j]))
  return { R, t: q.slice(0, 3) }
}
/** How far a move is from none, over a part with these corners: { mm (the most any of them goes), deg }. */
export const moveSize = (m, corners) => ({ mm: Math.max(...corners.map((p) => Math.hypot(...sub(moved(m, p), p)))), deg: Math.acos(Math.max(-1, Math.min(1, (m.R[0][0] + m.R[1][1] + m.R[2][2] - 1) / 2))) / rad })

/**
 * The scan set by three datums: elements, of the CAD part; clouds, the scan's points on each (x, y, z each). Returns
 * { laid (laidBy), move } or { missing: [which] } where the scan does not hold one.
 */
export function setBy(elements, clouds) {
  const { rules, why } = datumRules(elements)
  if (why) throw new Error(`These three faces do not set a part: ${why}.`)
  let move = STILL
  let P = clouds
  for (let round = 0; ; round++) {
    const fits = elements.map((e, i) => fitElement(e, P[i]))
    const missing = fits.flatMap((f, i) => (f ? [] : [i]))
    if (missing.length) return { missing }
    const laid = laidBy(rules, fits)
    if (!laid) return { missing: [1, 2] }
    const step = rigid(laid.left())
    if (round >= 8 || moveSize(step, elements.map((e) => e.at)).mm < 1e-6) return { laid, move }
    move = after(step, move)
    P = P.map((c) => {
      const out = new Float64Array(c.length)
      for (let o = 0; o < c.length; o += 3) out.set(moved(step, [c[o], c[o + 1], c[o + 2]]), o)
      return out
    })
  }
}

/** The datums a scan lies by, and what their own ± does to a value read from there. rules: datumRules; fits: of the three, as it lies. Null where they do not fix it. */
export function laidBy(rules, fits) {
  const conditions = rules.map((r) => conditionOf(r, fits[r.i]))
  const inv = inverse(conditions.map((c) => c.move))
  if (!inv) return null
  /** What a value that moves so with the scan takes on from the datums: [[fit, g]]. */
  const takenOn = (move) => {
    const by = new Map()
    conditions.forEach((c, k) => {
      const a = -move.reduce((s, m, j) => s + m * inv[j][k], 0)
      const g = by.get(c.fit) ?? new Array(c.g.length).fill(0)
      by.set(c.fit, g.map((v, i) => v + a * c.g[i]))
    })
    return [...by]
  }
  return {
    fits,
    /** The small move that would meet every condition. */
    left: () => inv.map((r) => -r.reduce((s, v, k) => s + v * conditions[k].r, 0)),
    /**
     * The ± of a value read with the scan set so: on, its own fits ([[fit, g]]); own, points of its own beside them
     * ([{ points, scatter, unknowns }]); move, how it moves with the scan as a whole, or null where it does not. lengths:
     * false for an angle, which the scale does not touch.
     */
    spread({ on = [], own = [], move = null, check = null, lengths = true }) {
      // A size of a datum's own face: the same points, their two shares taken together.
      const by = new Map(on)
      for (const [f, g] of move ? takenOn(move) : []) by.set(f, by.has(f) ? by.get(f).map((v, i) => v + g[i]) : g)
      const parts = [...own, ...[...by].filter(([, g]) => g.some((v) => Math.abs(v) > 1e-9)).map(([f, g]) => weigh(f, g))]
      // What a scan a little too large does to the sum, the datums staying where they are.
      const lengthMm = lengths ? parts.reduce((s, f) => s + f.points.reduce((q, x) => q + x.w * dot(x.n, x.p), 0), 0) : 0
      return spread(parts, { lengthMm, check })
    },
    /** How far off the scan's place itself may be, asked of many places: (p, n) => mm, 95 in 100, along n there. */
    off: (check) => offOf(conditions, inv, check),
  }
}

/** laidBy's off: the datums' errors as three 6 × 6 forms, so that each place costs a few sums. */
function offOf(conditions, inv, check) {
  const fits = [...new Set(conditions.map((c) => c.fit))]
  const forms = { scatter: zeros(), scale: new Array(6).fill(0), waves: [] }
  let dof = Infinity
  const all = fits.map((fit) => {
    const each = conditions.map((c, k) => (c.fit === fit ? [weigh(fit, c.g).points, k] : null)).filter(Boolean)
    // How each of the fit's points moves the scan: six numbers a point.
    const points = each[0][0].map(({ p, n }, i) => ({ p, n, w: [0, 1, 2, 3, 4, 5].map((j) => -each.reduce((s, [q, k]) => s + inv[j][k] * q[i].w, 0)) }))
    const s = fit.scatter
    const white = Math.max(0, s.sd ** 2 - s.near ** 2)
    for (const { w, p, n } of points) {
      addTo(forms.scatter, w, w, white)
      const l = dot(n, p)
      for (let j = 0; j < 6; j++) forms.scale[j] += w[j] * l
    }
    if (s.near > 0) pairs(cellsOf6(points), 2 * s.length ** 2, (a, b, v) => addTo(forms.scatter, a.w, b.w, v * s.near ** 2))
    dof = Math.min(dof, independentOf(points.map((x) => ({ ...x, w: 1 })), s) - fit.unknowns)
    return points
  }).flat()
  const rms = Number(check?.rmsMm) > 0 ? Number(check.rmsMm) : 0
  if (rms) {
    const extent = extentOf(all)
    const cells = cellsOf6(all)
    for (const share of WAVES) {
      const [push, carry] = [zeros(), zeros()]
      pairs(cells, 2 * (share * extent) ** 2, (a, b, v) => {
        addTo(push, a.w, b.w, v)
        addTo(carry, a.w, b.w, v * dot(a.n, b.n))
      })
      forms.waves.push(push, carry)
    }
  }
  const t = t95(dof)
  const pct = Number(check?.uPct) > 0 ? Number(check.uPct) / 100 : 0
  return (p, n) => {
    const m = moveRow(n, p)
    const of = (q) => Math.max(0, m.reduce((s, a, i) => s + a * m.reduce((x, b, j) => x + b * q[i][j], 0), 0))
    const smooth = forms.waves.reduce((w, q) => Math.max(w, of(q)), 0)
    return Math.hypot(t * Math.sqrt(of(forms.scatter)), 2 * rms * Math.sqrt(smooth), pct * (dot(n, p) + m.reduce((s, a, i) => s + a * forms.scale[i], 0)))
  }
}

const zeros = () => Array.from({ length: 6 }, () => new Array(6).fill(0))
function addTo(form, a, b, k) {
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) form[i][j] += (k / 2) * (a[i] * b[j] + b[i] * a[j])
}
function pairs(cells, l2, fn) {
  for (let i = 0; i < cells.length; i++)
    for (let j = i; j < cells.length; j++) {
      const [a, b] = [cells[i], cells[j]]
      fn(a, b, (i === j ? 1 : 2) * Math.exp(-((a.p[0] - b.p[0]) ** 2 + (a.p[1] - b.p[1]) ** 2 + (a.p[2] - b.p[2]) ** 2) / l2))
    }
}
/** Points in cells, each with six weights: the cells are the same whichever weight is summed in them. */
function cellsOf6(points) {
  const extent = extentOf(points)
  const each = [0, 1, 2, 3, 4, 5].map((j) => cellsWithin(points.map(({ p, n, w }) => ({ p, n, w: w[j] })), extent, 160))
  return each[0].map((c, i) => ({ ...c, w: each.map((q) => q[i].w) }))
}
