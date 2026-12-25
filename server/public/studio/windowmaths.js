// SPDX-License-Identifier: AGPL-3.0-only
// The sums of a window drawn over Studio's view (PARITY.md X40, windowpick.js),
// apart from three.js so that they can be tested in Node.

/** A window from where it was begun to where it ended, px: { x0, y0, x1, y1, touch: what it only touches is taken too }. */
export const windowOf = ([ax, ay], [bx, by]) => ({ x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by), touch: bx < ax })

export const holds = (w, [x, y]) => x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1

/** Whether triangles, nine numbers each, lie in the window, or come into it where that is enough. at(x, y, z): a place's px. */
export function takesSoup(w, soup, at) {
  const [corner, side] = [[w.x0, w.y0], ([a, b], [c, d], [x, y]) => (c - a) * (y - b) - (d - b) * (x - a)]
  for (let i = 0; i < soup.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => at(soup[i + k], soup[i + k + 1], soup[i + k + 2]))
    if (!w.touch) {
      if (![a, b, c].every((p) => holds(w, p))) return false
    } else if (clipped(w, a, b) || clipped(w, b, c) || clipped(w, c, a)) return true
    else {
      // None of its sides comes in: the window lies in the triangle whole, or outside it.
      const s = [side(a, b, corner), side(b, c, corner), side(c, a, corner)]
      if (s.every((v) => v > 0) || s.every((v) => v < 0)) return true
    }
  }
  return !w.touch && soup.length > 0
}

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
