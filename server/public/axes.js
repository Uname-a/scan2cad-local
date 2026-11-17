// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The axes choice on screen: which way is up and which way the long side
// runs, as a rotation the 3D view previews (as server/src/axes.js applies it).

export const DIRS = ['+z', '-z', '+x', '-x', '+y', '-y']
import { mark } from './i18n.js'

export const LABEL = { '+x': mark('+X (red)'), '-x': '−X', '+y': mark('+Y (green)'), '-y': '−Y', '+z': mark('+Z (blue)'), '-z': '−Z' }

export function vec(dir) {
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

export const isIdentity = (o) => o.up === '+z' && o.x === '+x'
/** The long-side directions that go with an up: the four at right angles to it. */
export const sides = (up) => DIRS.filter((d) => d[1] !== up[1]).sort((a, b) => (a === '+x' ? -1 : b === '+x' ? 1 : 0))
