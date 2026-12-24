// SPDX-License-Identifier: AGPL-3.0-only
// The sums of a window drawn over Studio's view (PARITY.md X40, windowpick.js),
// apart from three.js so that they can be tested in Node.

/** A window from where it was begun to where it ended, px: { x0, y0, x1, y1, touch: what it only touches is taken too }. */
export const windowOf = ([ax, ay], [bx, by]) => ({ x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by), touch: bx < ax })

export const holds = (w, [x, y]) => x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1

/** The stretch of a line a–b in the window, as shares of its length [from, to]; null where it does not come in. */
export function clipped(w, [ax, ay], [bx, by]) {
  let [from, to] = [0, 1]
  for (const [a, d, lo, hi] of [[ax, bx - ax, w.x0, w.x1], [ay, by - ay, w.y0, w.y1]]) {
    if (d === 0) {
      if (a < lo || a > hi) return null
      continue
    }
    const [p, q] = [(lo - a) / d, (hi - a) / d]
    from = Math.max(from, Math.min(p, q))
    to = Math.min(to, Math.max(p, q))
    if (from > to) return null
  }
  return [from, to]
}
