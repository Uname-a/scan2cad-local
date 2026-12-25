// SPDX-License-Identifier: AGPL-3.0-only
// A cylinder, a cone or a ball by its numbers (roundform.js): what they begin
// as, what is wrong with them in plain words, their outline, and as the engine
// takes them. No page needed: node tests it.

import { mark } from '../i18n.js'
import { across } from './surfit.js'

export const WAYS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const r4 = (v) => Math.round(v * 1e4) / 1e4 + 0
const r9 = (v) => Math.round(v * 1e9) / 1e9 + 0
const R = Math.PI / 180
/** Two hundredths of a degree or less from an axis of the part: along it. */
const ALONG = Math.cos(0.02 * R)

/** A direction as it is, or an axis of the part where it all but lies along one. */
const tidied = (v) => Object.values(WAYS).find((w) => v[0] * w[0] + v[1] * w[1] + v[2] * w[2] > ALONG) ?? v.map(r9)

/** The numbers to begin with: of a fit ({ kind, center, axis, radius, halfAngle, length }), else a cylinder up the middle of the scan. */
export function givenOf(fit, bounds) {
  const sides = bounds ? bounds.max.map((v, i) => v - bounds.min[i]) : [40, 40, 40]
  const places = Math.min(...sides) < 2 ? 1e4 : 100
  const middle = bounds ? bounds.max.map((v, i) => Math.round((places * (v + bounds.min[i])) / 2) / places + 0) : [0, 0, 0]
  // A part of a millimetre or two is not rounded to one.
  const even = (v) => (v >= 2 ? Math.round(v) : r4(Number(v.toPrecision(1))) || 1)
  const usual = { kind: 'cylinder', d: even(Math.min(...sides) / 2), halfAngle: 15, length: even(sides[2]), at: middle, dir: WAYS.z }
  if (!fit?.center || !(fit.radius > 0) || !['cylinder', 'cone', 'sphere', 'circle'].includes(fit.kind)) return usual
  return {
    kind: fit.kind === 'circle' ? 'cylinder' : fit.kind,
    d: r4(2 * fit.radius),
    halfAngle: r4(fit.halfAngle ?? usual.halfAngle),
    length: r4(fit.length > 0 ? fit.length : 2 * fit.radius),
    at: fit.center.map(r4),
    dir: tidied(fit.axis ?? fit.normal ?? WAYS.z),
  }
}

/** Why these numbers make nothing, as words to translate, or null. */
export function whyNotOf({ kind, d, halfAngle, length, at, dir }) {
  if (!(d > 0)) return mark('Give a diameter.')
  if (!at.every(Number.isFinite)) return mark('Say where its middle lies.')
  if (kind === 'sphere') return null
  if (!(length > 0)) return mark('Give a length.')
  if (!dir.every(Number.isFinite) || !dir.some(Boolean)) return mark('Say which way it goes.')
  if (kind !== 'cone') return null
  if (!(halfAngle > 0 && halfAngle < 90)) return mark('Half its angle is more than 0° and less than 90°.')
  if ((Math.tan(halfAngle * R) * length) / 2 > (d / 2) * (1 + 1e-6)) return mark('It would come to its point before its end: make it shorter, wider or steeper.')
  return null
}

/** As the engine's construction takes them, by name. */
export function paramsOf({ kind, d, halfAngle, length, at: [cx, cy, cz], dir: [nx, ny, nz] }) {
  if (kind === 'sphere') return { d, cx, cy, cz }
  return { d, ...(kind === 'cone' ? { halfAngle } : {}), length, nx, ny, nz, cx, cy, cz }
}

/** Its outline to draw: rims and sides, or a ball's three circles, each as places. */
export function outlineOf({ kind, d, halfAngle, length, at, dir }) {
  const long = Math.hypot(...dir)
  const n = kind === 'sphere' ? WAYS.z : dir.map((v) => v / long)
  const [u, v] = across(n)
  const place = (a, r, h) => at.map((c, i) => c + r * (Math.cos(a) * u[i] + Math.sin(a) * v[i]) + h * n[i])
  const ring = (r, h) => Array.from({ length: 65 }, (_, i) => place((i * Math.PI) / 32, r, h))
  if (kind === 'sphere') {
    const up = (a) => Array.from({ length: 65 }, (_, i) => place(a, (d / 2) * Math.cos((i * Math.PI) / 32), (d / 2) * Math.sin((i * Math.PI) / 32)))
    return [ring(d / 2, 0), up(0), up(Math.PI / 2)]
  }
  const rise = kind === 'cone' ? (Math.tan(halfAngle * R) * length) / 2 : 0
  const [low, high] = [Math.max(0, d / 2 - rise), d / 2 + rise]
  return [ring(low, -length / 2), ring(high, length / 2), ...[0, 1, 2, 3].map((k) => [place((k * Math.PI) / 2, low, -length / 2), place((k * Math.PI) / 2, high, length / 2)])]
}
