// SPDX-License-Identifier: AGPL-3.0-only
// A region of Studio's scan split along a line drawn over the view (PARITY.md
// X5): the line cuts through the region as a blade held straight at the eye
// would, what lies behind the front of it too, so a line along a round face
// parts it into two halves. Only where the line goes: another arm of the region
// beside its end stays whole. A line that stops a little short of the region's
// edge is carried on straight, where it parts nothing as it was drawn.
//
// Two triangles that touch are parted where the way from the middle of one to
// the middle of the other crosses the line; what still hangs together is a
// piece, and a piece over the line from another is on the other side.

import { project } from '../mesh/shapes.js'

/** Whether the ways from a to b and from c to d cross, each its two numbers in A and L at those places. */
function crosses(A, a, b, L, c, d) {
  const side = (x0, y0, x1, y1, x, y) => (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)
  const [ax, ay, bx, by, cx, cy, dx, dy] = [A[a], A[a + 1], A[b], A[b + 1], L[c], L[c + 1], L[d], L[d + 1]]
  if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx) || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) return false
  // Half open, so that a middle on the line itself is on one side of it.
  return side(cx, cy, dx, dy, ax, ay) >= 0 !== side(cx, cy, dx, dy, bx, by) >= 0 && side(ax, ay, bx, by, cx, cy) >= 0 !== side(ax, ay, bx, by, dx, dy) >= 0
}

/** A line's places in pixels, its two ends carried on by `on` pixels, x, y each. */
function lineOf(points, [W, H], on = 0) {
  const at = points.map(([x, y]) => [((x + 1) / 2) * W, ((1 - y) / 2) * H])
  const past = (p, q) => {
    const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1
    return [p[0] + ((p[0] - q[0]) * on) / l, p[1] + ((p[1] - q[1]) * on) / l]
  }
  const n = at.length
  return Float64Array.from([past(at[0], at[1]), ...at.slice(1, -1), past(at[n - 1], at[n - 2])].flat())
}

/**
 * The triangles of a region on the lesser side of a line: line { points: [[x, y], …] on the view, −1 to 1, two or more;
 * matrix, viewport: the camera, as meshpick.js takes them }. sheet: meshgraph.js. null where the line parts nothing.
 */
export function sideOfLine(sheet, label, id, { points, matrix, viewport }) {
  const { at, over, area, count } = sheet
  const m = Float64Array.from(matrix)
  const q = new Float64Array(3)
  const seen = new Uint8Array(count)
  const A = new Float64Array(2 * count)
  const mine = []
  for (let t = 0; t < count; t++) {
    if (label[t] !== id) continue
    mine.push(t)
    if (!project(m, at[3 * t], at[3 * t + 1], at[3 * t + 2], q)) continue
    seen[t] = 1
    A[2 * t] = ((q[0] + 1) / 2) * viewport[0]
    A[2 * t + 1] = ((1 - q[1]) / 2) * viewport[1]
  }
  const parted = (L) => {
    const cut = (a, b) => {
      if (!seen[a] || !seen[b]) return false
      let n = 0
      for (let i = 0; i + 3 < L.length; i += 2) if (crosses(A, 2 * a, 2 * b, L, i, i + 2)) n++
      return n % 2 === 1
    }
    const piece = new Int32Array(count)
    const sizes = [0]
    for (const from of mine) {
      if (piece[from]) continue
      const p = sizes.length
      const list = [from]
      let size = 0
      piece[from] = p
      for (const t of list) {
        size += area[t]
        for (let e = 0; e < 3; e++) {
          const s = over[3 * t + e]
          if (s >= 0 && !piece[s] && label[s] === id && !cut(t, s)) (piece[s] = p), list.push(s)
        }
      }
      sizes.push(size)
    }
    // Which pieces lie over the line from which, each such meeting counted: a crumb's few do not turn a side round.
    const next = new Map()
    for (const t of mine) {
      for (let e = 0; e < 3; e++) {
        const s = over[3 * t + e]
        if (s < 0 || label[s] !== id || piece[s] === piece[t]) continue
        next.set(piece[t], (next.get(piece[t]) ?? new Map()).set(piece[s], (next.get(piece[t])?.get(piece[s]) ?? 0) + 1))
      }
    }
    if (!next.size) return null
    // From the largest piece on, over the longest meeting each time: the other side, and back.
    const side = new Map()
    for (const start of [...next.keys()].sort((a, b) => sizes[b] - sizes[a])) {
      if (side.has(start)) continue
      side.set(start, 0)
      const open = [...next.get(start)].map(([to, n]) => ({ to, n, side: 1 }))
      while (open.length) {
        let best = 0
        for (let i = 1; i < open.length; i++) if (open[i].n > open[best].n) best = i
        const [o] = open.splice(best, 1)
        if (side.has(o.to)) continue
        side.set(o.to, o.side)
        for (const [to, n] of next.get(o.to)) if (!side.has(to)) open.push({ to, n, side: 1 - o.side })
      }
    }
    let far = mine.filter((t) => side.get(piece[t]) === 1)
    const sum = (list) => list.reduce((s, t) => s + area[t], 0)
    const near = mine.filter((t) => side.get(piece[t]) === 0)
    if (sum(far) > sum(near)) far = near
    return far
  }
  // As good as nothing: a crumb the line went round, not a part of the face.
  let all = 0
  for (const t of mine) all += area[t]
  const enough = (list) => list && list.reduce((s, t) => s + area[t], 0) > Math.max(0.002 * all, 4 * sheet.step ** 2)
  const drawn = parted(lineOf(points, viewport))
  if (enough(drawn)) return drawn
  const on = parted(lineOf(points, viewport, 4 * Math.hypot(...viewport)))
  return enough(on) ? on : null
}
