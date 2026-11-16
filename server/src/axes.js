// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's axes, as the person sets them: which way is up and which way
// its long side runs, each one of the six signed axes. Banana Scan's
// align_auto sets a pose first; an orientation turns that pose square by
// square (24 of them) with align_datum — a levelling plane at the part's
// bottom whose outward normal becomes −Z, and the long side laid along +X.
//
// An orientation is always held relative to align_auto's pose. A choice
// made on screen is relative to what the screen shows, which may already be
// turned: compose() turns it into the one to apply.

export const DIRS = ['+x', '-x', '+y', '-y', '+z', '-z']
export const IDENTITY = { up: '+z', x: '+x' }

/** A signed axis as a vector. */
export function vec(dir) {
  const i = 'xyz'.indexOf(dir[1])
  const v = [0, 0, 0]
  v[i] = dir[0] === '-' ? -1 : 1
  return v
}

/** A unit axis vector as its signed axis. */
export function dirOf(v) {
  const i = v.findIndex((c) => Math.abs(c) > 0.5)
  return `${v[i] < 0 ? '-' : '+'}${'xyz'[i]}`
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Whether up and x are two of the six axes, at right angles. */
export function valid(o) {
  return Boolean(o && DIRS.includes(o.up) && DIRS.includes(o.x) && o.up[1] !== o.x[1])
}

export const isIdentity = (o) => !o || (o.up === '+z' && o.x === '+x')

/**
 * The rotation an orientation applies, as rows: new X, new Y, new Z in the
 * old frame — the new coordinates of a point p are [X·p, Y·p, Z·p].
 */
export function rows(o) {
  const z = vec(o.up)
  const x = vec(o.x)
  return [x, cross(z, x), z]
}

/**
 * A choice made on screen (relative to the pose shown, which `prev` turned
 * from align_auto's) as an orientation relative to align_auto's pose.
 */
export function compose(prev, choice) {
  if (!valid(choice)) throw new Error('Up and the long side are two of +x, −x, +y, −y, +z, −z, at right angles.')
  if (isIdentity(prev)) return { up: choice.up, x: choice.x }
  const R = rows(prev)
  // A direction d on screen is R^T d in align_auto's frame.
  const back = (d) => [0, 1, 2].map((k) => R[0][k] * d[0] + R[1][k] * d[1] + R[2][k] * d[2])
  return { up: dirOf(back(vec(choice.up))), x: dirOf(back(vec(choice.x))) }
}

/**
 * align_datum's arguments for an orientation, given the scan's bounds in
 * align_auto's pose: levelled on the plane at the part's bottom (its outward
 * normal, −up, becomes −Z), the long side along +X.
 */
export function datumArgs(o, bounds) {
  const c = bounds.min.map((v, i) => (v + bounds.max[i]) / 2)
  const half = bounds.max.map((v, i) => (v - bounds.min[i]) / 2)
  const up = vec(o.up)
  const x = vec(o.x)
  const reach = Math.abs(up[0]) * half[0] + Math.abs(up[1]) * half[1] + Math.abs(up[2]) * half[2]
  const bottom = c.map((v, i) => v - up[i] * reach)
  return {
    primary: { plane: { origin: bottom, normal: up.map((v) => -v) } },
    primaryAxis: 'z-',
    secondary: { points: [c, c.map((v, i) => v + 10 * x[i])] },
    secondaryAxis: 'x+',
  }
}

/** Words for an orientation, for the log and the report. */
export function describe(o) {
  const w = (d) => `${d[0] === '-' ? '−' : '+'}${d[1].toUpperCase()}`
  return isIdentity(o) ? 'as auto-aligned' : `turned: what was ${w(o.up)} is now up (+Z), and what was ${w(o.x)} is the long side (+X)`
}
