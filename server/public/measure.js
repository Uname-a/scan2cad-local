// SPDX-License-Identifier: AGPL-3.0-only
// Measuring in the 3D view: the distance between two points, the angle at
// the middle one of three, and the circle through three points on a rim (its
// radius and diameter). Points are in the part's axes, mm. Plain maths, no
// three.js, so the server's tests check it.

import { num } from './format.js'
import { t } from './i18n.js'
import { MM_PER_INCH, inches, len as shown, lenText } from './lengths.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a) => Math.hypot(a[0], a[1], a[2])

/** How many points each kind takes. */
export const POINTS = { distance: 2, angle: 3, circle: 3 }

/** The distance from a to b, and its parts along X, Y and Z. */
export function distance(a, b) {
  const d = sub(b, a)
  return { mm: len(d), dx: Math.abs(d[0]), dy: Math.abs(d[1]), dz: Math.abs(d[2]) }
}

/** The angle at b between b→a and b→c, degrees; null when a point sits on b. */
export function angle(a, b, c) {
  const u = sub(a, b)
  const v = sub(c, b)
  const n = len(u) * len(v)
  if (!(n > 1e-12)) return null
  return (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / n))) * 180) / Math.PI
}

/**
 * The circle through three points: centre, radius, the normal of its plane.
 * Null when they lie on a line (or two coincide).
 */
export function circle(a, b, c) {
  const ab = sub(b, a)
  const ac = sub(c, a)
  const n = cross(ab, ac)
  const n2 = dot(n, n)
  if (!(n2 > 1e-12 * Math.max(1, dot(ab, ab) * dot(ac, ac)))) return null
  // The circumcentre: a + ((|ac|² (n × ab)) + (|ab|² (ac × n))) / (2 |n|²).
  const centre = add(a, mul(add(mul(cross(n, ab), dot(ac, ac)), mul(cross(ac, n), dot(ab, ab))), 1 / (2 * n2)))
  const r = len(sub(a, centre))
  return { centre, r, d: 2 * r, normal: mul(n, 1 / Math.sqrt(n2)) }
}

/** A measurement from its points, with what to say of it; null when it cannot be made. */
export function measure(kind, pts) {
  if (pts.length !== POINTS[kind]) return null
  if (kind === 'distance') {
    const m = distance(pts[0], pts[1])
    // In the page's language: "10,00 mm" in German (AUDIT-2026-11-30 U13). A point's coordinates keep the point, as
    // a list of them with decimal commas would not read.
    return { kind, pts, value: m.mm, text: lenText(m.mm, 2), detail: `ΔX ${shown(m.dx, 2)} · ΔY ${shown(m.dy, 2)} · ΔZ ${lenText(m.dz, 2)}`, at: mul(add(pts[0], pts[1]), 0.5) }
  }
  if (kind === 'angle') {
    const deg = angle(pts[0], pts[1], pts[2])
    return deg === null ? null : { kind, pts, value: deg, text: `${num(deg, 1)}°`, detail: t('at the second point; {deg}° the other way round', { deg: num(180 - deg, 1) }), at: pts[1] }
  }
  const c = circle(pts[0], pts[1], pts[2])
  return c ? { kind, pts, value: c.d, text: `Ø${lenText(c.d, 2)}`, detail: t('R{r} · centre ({at})', { r: shown(c.r, 2), at: c.centre.map((v) => (inches() ? (v / MM_PER_INCH).toFixed(4) : v.toFixed(2))).join(', ') }), at: c.centre, circle: c } : null
}
