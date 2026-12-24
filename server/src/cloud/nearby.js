// SPDX-License-Identifier: AGPL-3.0-only
// Whether any point, or how many, lie within a distance that is many times the
// points' spacing (AUDIT-2026-11-30 C1). Through a grid (grid.js) that cost
// every point between, or every cell: strays within 50 mm took 24 ms a point.
// Here the points stand in a tree of boxes, halved until a few are left: a box
// that lies wholly within the distance is counted at once, one wholly past it
// passed over, and only those across the edge are opened. The answers are the
// grid's, to the point.

/** So many points in the last boxes, at most. */
const LEAF = 12

export class Nearby {
  /** points: x y z each, moved about in place as the boxes are made: a copy, not the cloud's own. */
  constructor(points, count = points.length / 3) {
    this.P = points
    this.n = count
    let levels = 0
    while (count / 2 ** levels > LEAF) levels++
    this.box = new Float32Array(6 * 2 ** (levels + 1))
    // Boxes to be made: a node, its points from … to. Node k's halves are 2k + 1 and 2k + 2.
    const left = count ? [[0, 0, count]] : []
    while (left.length) {
      const [k, from, to] = left.pop()
      const axis = this.#bound(k, from, to)
      if (to - from <= LEAF) continue
      const mid = (from + to) >> 1
      this.#halve(from, to - 1, mid, axis)
      left.push([2 * k + 1, from, mid], [2 * k + 2, mid, to])
    }
    this.stack = new Float64Array(3 * (2 * levels + 4))
  }

  /** Node k's box made of its points; the axis it is longest along. */
  #bound(k, from, to) {
    const { P, box } = this
    const b = 6 * k
    for (let a = 0; a < 3; a++) {
      let lo = Infinity
      let hi = -Infinity
      for (let i = 3 * from + a; i < 3 * to; i += 3) {
        const v = P[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      box[b + a] = lo
      box[b + 3 + a] = hi
    }
    const w = [0, 1, 2].map((a) => box[b + 3 + a] - box[b + a])
    return w[0] >= w[1] && w[0] >= w[2] ? 0 : w[1] >= w[2] ? 1 : 2
  }

  /** The points lo … hi put so that none before mid is past it along the axis, and none after it short of it. */
  #halve(lo, hi, mid, axis) {
    const P = this.P
    const swap = (i, j) => {
      for (let a = 0; a < 3; a++) {
        const v = P[3 * i + a]
        P[3 * i + a] = P[3 * j + a]
        P[3 * j + a] = v
      }
    }
    while (lo < hi) {
      // The middle of three, so points in order, or all alike, are halved as soon as any.
      const [x, y, z] = [P[3 * lo + axis], P[3 * ((lo + hi) >> 1) + axis], P[3 * hi + axis]]
      const pivot = Math.max(Math.min(x, y), Math.min(Math.max(x, y), z))
      let i = lo
      let j = hi
      while (i <= j) {
        while (P[3 * i + axis] < pivot) i++
        while (P[3 * j + axis] > pivot) j--
        if (i <= j) swap(i++, j--)
      }
      if (mid <= j) hi = j
      else if (mid >= i) lo = i
      else return
    }
  }

  /** How many points lie within r of (x, y, z), counted no further than most: the number, or most where there are as many or more. */
  count(x, y, z, r, most = Infinity) {
    const { P, box, stack } = this
    const r2 = r * r
    if (!this.n) return 0
    let found = 0
    let top = 0
    stack[top++] = 0
    stack[top++] = 0
    stack[top++] = this.n
    while (top) {
      const to = stack[--top]
      const from = stack[--top]
      const k = stack[--top]
      const b = 6 * k
      const ax = box[b] - x
      const ay = box[b + 1] - y
      const az = box[b + 2] - z
      const bx = box[b + 3] - x
      const by = box[b + 4] - y
      const bz = box[b + 5] - z
      const nx = ax > 0 ? ax : bx < 0 ? bx : 0
      const ny = ay > 0 ? ay : by < 0 ? by : 0
      const nz = az > 0 ? az : bz < 0 ? bz : 0
      if (nx * nx + ny * ny + nz * nz > r2) continue
      if (Math.max(ax * ax, bx * bx) + Math.max(ay * ay, by * by) + Math.max(az * az, bz * bz) <= r2) {
        found += to - from
        if (found >= most) return most
        continue
      }
      if (to - from <= LEAF) {
        for (let i = 3 * from; i < 3 * to; i += 3) if ((P[i] - x) ** 2 + (P[i + 1] - y) ** 2 + (P[i + 2] - z) ** 2 <= r2 && ++found >= most) return most
        continue
      }
      // The half that begins nearer the place is opened first: enough is found sooner.
      const mid = (from + to) >> 1
      let first = this.#off(2 * k + 1, x, y, z) > this.#off(2 * k + 2, x, y, z)
      for (let half = 0; half < 2; half++, first = !first) {
        stack[top++] = first ? 2 * k + 1 : 2 * k + 2
        stack[top++] = first ? from : mid
        stack[top++] = first ? mid : to
      }
    }
    return found
  }

  /** How far (squared) the middle of node k's box is. */
  #off(k, x, y, z) {
    const { box } = this
    const b = 6 * k
    return ((box[b] + box[b + 3]) / 2 - x) ** 2 + ((box[b + 1] + box[b + 4]) / 2 - y) ** 2 + ((box[b + 2] + box[b + 5]) / 2 - z) ** 2
  }

  /** Whether any point lies within r of (x, y, z). */
  any(x, y, z, r) {
    return this.count(x, y, z, r, 1) > 0
  }
}
