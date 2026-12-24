// SPDX-License-Identifier: AGPL-3.0-only
// The axes choice on screen: which way is up and which way the long side
// runs, as a rotation the 3D view previews (as server/src/axes.js applies it).

export const DIRS = ['+z', '-z', '+x', '-x', '+y', '-y']
import { mark } from './i18n.js'

export const LABEL = { '+x': mark('+X (red)'), '-x': '−X', '+y': mark('+Y (green)'), '-y': '−Y', '+z': mark('+Z (blue)'), '-z': '−Z' }

export function vec(dir) {
  if (Array.isArray(dir)) return dir
  const v = [0, 0, 0]
  v['xyz'.indexOf(dir[1])] = dir[0] === '-' ? -1 : 1
  return v
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Rows of the rotation: new X, new Y, new Z in the frame on screen. */
export function rows({ up, x }) {
  const z = vec(up)
  const xv = vec(x)
  return [xv, cross(z, xv), z]
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => a.map((v) => v / Math.hypot(...a))
/** Square to z, of length 1. */
const across = (v, z) => unit(v.map((c, i) => c - dot(v, z) * z[i]))

/**
 * The axes laid by faces picked on the scan (STUDIO.md W44), by the way each looks: flat, the one that is to lie flat —
 * on top where it looks up already, else the one the part stands on; front (or null), the one that is to look to the
 * front, −Y. { up, x }, each a direction in the frame on screen, or null where the two look too much the same way.
 * Without a front the part is turned no further than laying the face flat takes.
 */
export function layAxes(flat, front = null) {
  const n = unit(flat)
  const z = n[2] > 0.5 ? n : n.map((v) => -v)
  if (!front) return { up: z, x: Math.abs(z[0]) < 0.9 ? across([1, 0, 0], z) : cross(across([0, 1, 0], z), z) }
  // Within 30° of facing as the flat one does, or away from it: no front of its own.
  if (Math.abs(dot(unit(front), z)) > 0.866) return null
  const y = across(front, z).map((v) => -v)
  return { up: z, x: cross(y, z) }
}

/** A choice of up and the long side made on axes laid so, as one: up and x as directions of the frame on screen. */
export function onLaid(laid, choice) {
  const [L, C] = [rows(laid), rows(choice)]
  const back = (d) => [0, 1, 2].map((k) => L[0][k] * d[0] + L[1][k] * d[1] + L[2][k] * d[2])
  return { up: back(C[2]), x: back(C[0]) }
}

/** How far axes turn the part, degrees. */
export function turnDeg(o) {
  const R = rows(o)
  return (Math.acos(Math.min(1, Math.max(-1, (R[0][0] + R[1][1] + R[2][2] - 1) / 2))) * 180) / Math.PI
}

/** A click this far off a face's plane is still on it, mm at least: it may land on the part drawn over the scan. */
const ON_FACE = 0.3
/** The scan's flat face (server regions.js faces) a point clicked lies on: the nearest, the larger of two as near; or null. */
export function flatFaceAt(point, faces) {
  let best = null
  for (const f of faces ?? []) {
    if (f.kind !== 'plane' || !f.box || point.some((v, k) => v < f.box.min[k] - 0.5 || v > f.box.max[k] + 0.5)) continue
    const off = Math.abs(dot(point.map((v, k) => v - f.point[k]), f.normal))
    if (off > Math.max(ON_FACE, 3 * f.tol)) continue
    if (!best || off < best.off - 0.02 || (off < best.off + 0.02 && f.area > best.f.area)) best = { f, off }
  }
  return best?.f ?? null
}

export const isIdentity = (o) => o.up === '+z' && o.x === '+x'
/** The long-side directions that go with an up: the four at right angles to it. */
export const sides = (up) => DIRS.filter((d) => d[1] !== up[1]).sort((a, b) => (a === '+x' ? -1 : b === '+x' ? 1 : 0))
