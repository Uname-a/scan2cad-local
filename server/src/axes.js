// SPDX-License-Identifier: AGPL-3.0-only
// The part's axes, as the person sets them: which way is up and which way
// its long side runs, each one of the six signed axes. Banana Scan's
// align_auto sets a pose first; an orientation turns that pose square by
// square (24 of them) with align_datum — a levelling plane at the part's
// bottom whose outward normal becomes −Z, and the long side laid along +X.
//
// An orientation is always held relative to align_auto's pose. A choice
// made on screen is relative to what the screen shows, which may already be
// turned: compose() turns it into the one to apply.
//
// Up and the long side may each also be a direction of its own ([x, y, z]):
// the axes laid by a face picked on the scan, or a scan lying askew stood
// square (askew.js), which no quarter turn does (STUDIO.md W44).

export const DIRS = ['+x', '-x', '+y', '-y', '+z', '-z']
export const IDENTITY = { up: '+z', x: '+x' }

/** A signed axis as a vector. */
export function vec(dir) {
  if (Array.isArray(dir)) return [...dir]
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

/** A direction along one of the axes by the axis's name, any other as it is. */
const named = (v) => (v.filter((c) => Math.abs(c) < 1e-5).length === 2 ? dirOf(v) : v.map((c) => Number(c.toFixed(7)) + 0))

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** One of the six axes, or a direction of length 1. */
const isDir = (d) => DIRS.includes(d) || (Array.isArray(d) && d.length === 3 && d.every(Number.isFinite) && Math.abs(Math.hypot(...d) - 1) < 1e-3)

/** Whether up and x are two directions, each one of the six axes or its own, at right angles. */
export function valid(o) {
  return Boolean(o && isDir(o.up) && isDir(o.x) && Math.abs(dot(vec(o.up), vec(o.x))) < 1e-3)
}
/** Whether an orientation is no mere quarter turn: up or the long side a direction of its own. */
export const isOblique = (o) => Array.isArray(o?.up) || Array.isArray(o?.x)

export const isIdentity = (o) => !o || (o.up === '+z' && o.x === '+x')

/** A second direction this near the way up, or the way down, says no way of its own: cos 30°. */
const TOO_NEAR = 0.866
/**
 * Axes as an agent asks for them (scan2cad_axes): up, and x (to be +X) or front (to look to the front, −Y), each an axis's
 * name or a direction [x, y, z] of any length; the second is laid square to up. Returns { up, x } as valid() has them.
 */
export function axesAsked({ up, x, front }) {
  const way = (d, name) => {
    if (DIRS.includes(d)) return vec(d)
    const v = Array.isArray(d) && d.length === 3 ? d.map(Number) : null
    if (!v?.every(Number.isFinite) || !(Math.hypot(...v) > 1e-9)) throw new Error(`${name} is one of +x, -x, +y, -y, +z, -z, or a direction [x, y, z].`)
    return v.map((c) => c / Math.hypot(...v))
  }
  if ((x === undefined) === (front === undefined)) throw new Error('Give up, and one of x (to be +X) and front (to look to the front, -Y).')
  const z = way(up, 'up')
  const second = x === undefined ? way(front, 'front') : way(x, 'x')
  if (Math.abs(dot(second, z)) > TOO_NEAR) throw new Error(`${x === undefined ? 'front' : 'x'} lies within 30° of up or down: give a direction across it.`)
  const flat = second.map((c, i) => c - dot(second, z) * z[i])
  const s = flat.map((c) => c / Math.hypot(...flat))
  // The front faces −Y: X is Y × Z.
  return { up: named(z), x: named(x === undefined ? cross(s.map((c) => -c), z) : s) }
}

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
  if (!valid(choice)) throw new Error('Up and the long side are two of +x, −x, +y, −y, +z, −z, or directions [x, y, z] of length 1, at right angles.')
  if (isIdentity(prev) && !isOblique(choice)) return { up: choice.up, x: choice.x }
  const R = rows(prev ?? IDENTITY)
  // A direction d on screen is R^T d in align_auto's frame.
  const back = (d) => [0, 1, 2].map((k) => R[0][k] * d[0] + R[1][k] * d[1] + R[2][k] * d[2])
  // Exactly at right angles and of length 1, however it was rounded on its way here.
  const unit = (v) => v.map((c) => c / Math.hypot(...v))
  const z = unit(back(vec(choice.up)))
  const x0 = back(vec(choice.x))
  const x = unit(x0.map((c, i) => c - dot(x0, z) * z[i]))
  return { up: named(z), x: named(x) }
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
  if (isOblique(o)) {
    // As the quarter turn it is nearest, and how far it is from that.
    const nearest = (v, not = '') => DIRS.filter((d) => d[1] !== not).reduce((b, d) => (dot(vec(d), v) > dot(vec(b), v) + 1e-9 ? d : b))
    const up = nearest(vec(o.up))
    const quarter = { up, x: nearest(vec(o.x), up[1]) }
    const [A, B] = [rows(o), rows(quarter)]
    const trace = A.reduce((s, r, i) => s + dot(r, B[i]), 0)
    const deg = Number(((Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180) / Math.PI).toFixed(2))
    return isIdentity(quarter) ? `turned by ${deg}°` : `${describe(quarter)}, and by ${deg}° more`
  }
  const w = (d) => `${d[0] === '-' ? '−' : '+'}${d[1].toUpperCase()}`
  return isIdentity(o) ? 'as auto-aligned' : `turned: what was ${w(o.up)} is now up (+Z), and what was ${w(o.x)} is the long side (+X)`
}
