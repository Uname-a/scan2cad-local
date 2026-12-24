// SPDX-License-Identifier: AGPL-3.0-only
// The box Prepare the scan keeps, dragged by a dot on each of its sides
// (viewer.js): where the dots sit, which one the pointer is over, how far along
// a side's axis the pointer has gone, and the box with that side moved. Plain
// arrays, no three.js: read by the view, and tested without one.

/** The least a box is dragged to, across, mm: well over the 0.1 mm the service asks (prepare.js), whatever the fields round to. */
export const MIN_ACROSS = 0.5
/** A side is moved in steps of this, mm: what the panel's fields show. */
export const STEP = 0.1

const AXES = [0, 1, 2]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The six dots of a box { min, max }: one at the middle of each side, { axis, side: 'min' | 'max', at }. */
export function handlesOf(box) {
  const mid = AXES.map((i) => (box.min[i] + box.max[i]) / 2)
  return AXES.flatMap((axis) => ['min', 'max'].map((side) => ({ axis, side, at: mid.with(axis, box[side][axis]) })))
}

/**
 * Which of the dots, as they lie on the screen ([x, y] each, null for one behind the eye), the pointer at [x, y] is
 * on: the nearest within so many pixels, by its place in the list; −1 for none.
 */
export function nearestOnScreen(dots, at, within) {
  let best = -1
  let least = within
  dots.forEach((p, i) => {
    if (!p) return
    const d = Math.hypot(p[0] - at[0], p[1] - at[1])
    if (d <= least) {
      least = d
      best = i
    }
  })
  return best
}

/**
 * How far along a line { point, dir } the place nearest a ray of sight { origin, dir } lies, both directions of
 * length 1: the pointer's place on a side's axis. null where the axis is seen all but end-on (no drag across the
 * screen says how far along it), and where that place is behind the eye (the pointer past the axis's vanishing point).
 */
export function alongLine(ray, line) {
  const b = dot(line.dir, ray.dir)
  const den = 1 - b * b
  // Within some 8° of end-on.
  if (den < 0.02) return null
  const w = [line.point[0] - ray.origin[0], line.point[1] - ray.origin[1], line.point[2] - ray.origin[2]]
  const d = dot(line.dir, w)
  const e = dot(ray.dir, w)
  if ((e - b * d) / den <= 0) return null
  return (b * e - d) / den
}

/**
 * The box with one side moved to a value: to the step (STEP unless given), no nearer its opposite side than MIN_ACROSS, and held
 * within [low, high] where given (a side is not thrown out of sight by a pointer near the horizon). The box itself
 * where nothing moved.
 */
export function moveSide(box, axis, side, value, { within = null, step = STEP } = {}) {
  if (!Number.isFinite(value)) return box
  const low = Math.max(within?.[0] ?? -Infinity, side === 'max' ? box.min[axis] + MIN_ACROSS : -Infinity)
  const high = Math.min(within?.[1] ?? Infinity, side === 'min' ? box.max[axis] - MIN_ACROSS : Infinity)
  const v = Number(Math.min(high, Math.max(low, Math.round(value / step) * step)).toFixed(4))
  if (v === box[side][axis]) return box
  return { min: side === 'min' ? box.min.with(axis, v) : [...box.min], max: side === 'max' ? box.max.with(axis, v) : [...box.max] }
}
