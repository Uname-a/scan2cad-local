// SPDX-License-Identifier: AGPL-3.0-only
// An involute gear's outline for the CAD scripts (cadscript.js, ROADMAP A5):
// the engine's own (its core/geometry/gear.ts), piece for piece, so a gear in
// FreeCAD is the one in the STEP. One tooth is drawn, its middle at angle 0
// and the root on to the next one; the scripts turn it to every other place.
// Square to the axis, in mm: lines, arcs and cubic splines through the
// involute, within a few ten-thousandths of a millimetre of it.

const RAD = Math.PI / 180
const inv = (a) => Math.tan(a) - a
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)]

/** Spline pieces a flank is drawn with. */
const FLANK_PIECES = 6
/** Sections of a helical gear lie at most so far apart as it turns, and are at most so many (the engine's own). */
const SECTION_DEG = 3
const SECTIONS_MAX = 24

/** What a gear's numbers come to: { base, tip, root (radii), halfAt(r): half a tooth's angle there, twist: radians a mm }. */
export function gearShape(g) {
  const beta = g.helixDeg * RAD
  const at = Math.atan(Math.tan(g.pressureDeg * RAD) / Math.cos(beta))
  const mt = g.module / Math.cos(beta)
  const pitch = (g.teeth * mt) / 2
  const base = pitch * Math.cos(at)
  const half = ((mt * Math.PI) / 2 + 2 * g.shift * g.module * Math.tan(at)) / (2 * pitch)
  return { base, tip: g.tipDiameter / 2, root: g.rootDiameter / 2, halfAt: (r) => half + inv(at) - inv(r <= base ? 0 : Math.acos(base / r)), twist: Math.tan(beta) / pitch }
}

/** The root's corner rounded by R rho on the flank before a gap: { onFlank, onRoot, mid, from (radius on the flank), angle (on the root), foot (met below the involute) }, or null where it does not fit. */
function corner(s, teeth, rho) {
  const R = s.root + rho
  const gap = Math.PI / teeth
  const between = (c, a, b) => {
    const u = [a[0] + b[0] - 2 * c[0], a[1] + b[1] - 2 * c[1]]
    const l = Math.hypot(...u)
    return [c[0] + (rho * u[0]) / l, c[1] + (rho * u[1]) / l]
  }
  const half = s.halfAt(s.base)
  if (s.base > s.root) {
    const angle = half + Math.asin(rho / R)
    const from = Math.sqrt(R * R - rho * rho)
    if (from > s.base || angle >= gap) return null
    const [onFlank, onRoot] = [polar(from, half), polar(s.root, angle)]
    return { onFlank, onRoot, mid: between(polar(R, angle), onFlank, onRoot), from, angle, foot: true }
  }
  // On the involute itself: where the round's middle, off the flank by rho, stands rho above the root.
  const point = (t) => {
    const a = Math.atan(t)
    const r = s.base * Math.sqrt(1 + t * t)
    const th = half - (t - a)
    const p = polar(r, th)
    return { p, r, c: [p[0] + rho * Math.cos(th + Math.PI / 2 - a), p[1] + rho * Math.sin(th + Math.PI / 2 - a)] }
  }
  const off = (t) => Math.hypot(...point(t).c) - R
  let lo = Math.sqrt(Math.max(0, (s.root / s.base) ** 2 - 1))
  let hi = Math.sqrt((s.tip / s.base) ** 2 - 1)
  if (!(off(lo) < 0 && off(hi) > 0)) return null
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2
    if (off(m) < 0) lo = m
    else hi = m
  }
  const { p, c, r } = point((lo + hi) / 2)
  const angle = Math.atan2(c[1], c[0])
  if (angle >= gap) return null
  const onRoot = polar(s.root, angle)
  return { onFlank: p, onRoot, mid: between(c, p, onRoot), from: r, angle, foot: false }
}

/** The flank after a tooth's middle, from radius r0 up to r1, as a cubic spline's poles (three knots to a piece): even in the length along the involute, shorter near its base. */
function flank(s, r0, r1) {
  const half = s.halfAt(s.base)
  const at = (q) => {
    const t = Math.sqrt(Math.max(0, q))
    const w = Math.sqrt(1 + t * t)
    const r = s.base * w
    const th = half - (t - Math.atan(t))
    const dr = s.base / (2 * w)
    const dth = -t / (2 * w * w)
    const [c, n] = [Math.cos(th), Math.sin(th)]
    return { p: [r * c, r * n], d: [dr * c - r * dth * n, dr * n + r * dth * c] }
  }
  const s0 = Math.max(0, (r0 / s.base) ** 2 - 1)
  const s1 = (r1 / s.base) ** 2 - 1
  const knot = (i) => s0 + (s1 - s0) * (i / FLANK_PIECES) ** 2
  const poles = [at(s0).p]
  for (let i = 0; i < FLANK_PIECES; i++) {
    const h = knot(i + 1) - knot(i)
    const [a, b] = [at(knot(i)), at(knot(i + 1))]
    poles.push([a.p[0] + (a.d[0] * h) / 3, a.p[1] + (a.d[1] * h) / 3], [b.p[0] - (b.d[0] * h) / 3, b.p[1] - (b.d[1] * h) / 3], b.p)
  }
  return poles
}

/**
 * One tooth counter-clockwise, its middle at angle 0, with the root on to the next tooth:
 * [{ kind: 'line', a, b } | { kind: 'arc', a, m, b } | { kind: 'spline', poles }], or null for numbers that make none.
 * A spline is cubic: its poles three to a piece, the knots 0, 1, 2 … each three times (four at the ends).
 */
export function gearTooth(g) {
  const s = gearShape(g)
  if (!(g.teeth >= 3 && s.tip > s.base && s.tip > s.root && s.root > 0 && s.halfAt(s.tip) > 0)) return null
  const foot = Math.max(s.base, s.root)
  const half = s.halfAt(foot)
  const pitch = (2 * Math.PI) / g.teeth
  if (half >= pitch / 2) return null
  const c = g.rootFillet > 0 ? corner(s, g.teeth, g.rootFillet) : null
  if (g.rootFillet > 0 && !c) return null
  const across = ([x, y]) => [x, -y]
  const from = c && !c.foot ? c.from : foot
  // The flank after the middle, from the tip down to the root; the one before it is its mirror image.
  const down = [{ kind: 'spline', poles: flank(s, from, s.tip).reverse() }]
  const low = c?.foot ? c.onFlank : polar(s.root, half)
  if (c ? c.foot : foot > s.root) down.push({ kind: 'line', a: polar(foot, half), b: low })
  if (c) down.push({ kind: 'arc', a: c.onFlank, m: c.mid, b: c.onRoot })
  const up = [...down].reverse().map((p) => (p.kind === 'spline' ? { kind: p.kind, poles: [...p.poles].reverse().map(across) } : { kind: p.kind, a: across(p.b), ...(p.m ? { m: across(p.m) } : {}), b: across(p.a) }))
  const [tip, end] = [s.halfAt(s.tip), c ? c.angle : half]
  return [...up, { kind: 'arc', a: polar(s.tip, -tip), m: [s.tip, 0], b: polar(s.tip, tip) }, ...down, { kind: 'arc', a: polar(s.root, end), m: polar(s.root, pitch / 2), b: polar(s.root, pitch - end) }]
}

/** The heights a gear's outline is drawn at, from its lower face to its upper, and how far each is turned (radians): two for a spur gear, whose outline does not turn. */
export function gearSections(g, from, to) {
  const { twist } = gearShape(g)
  const turned = (Math.abs(twist) * (to - from)) / RAD
  const n = turned < 1e-9 ? 2 : Math.min(SECTIONS_MAX, Math.max(2, Math.ceil(turned / SECTION_DEG) + 1))
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)).map((h) => ({ h, turn: twist * h }))
}
