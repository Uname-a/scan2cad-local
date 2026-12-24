// SPDX-License-Identifier: AGPL-3.0-only
// A selection of points grown or shrunk by a distance (select.js 'grow' and 'shrink'): a point is taken over where any
// of the other kind lies within it. Asked point by point through a grid, every point of the cloud was searched; here
// the points lie sorted cell by cell with each cell's neighbours listed, so a cell with nothing but its own kind round
// it is settled at once and only the points along the selection's border are searched. It is kept from one Grow to the
// next (selectkept.js): about 40 bytes a point.

import { Grid } from './grid.js'
import { Nearby } from './nearby.js'

/**
 * Searched point by point while that is so many tests a point of the cloud, at most: past it (a distance many times the
 * spacing, so a cell holds thousands) the points taken from are put in a tree and asked of that. Shrunk by 50 mm, a
 * million points were tested each against hundreds of thousands (AUDIT-2026-11-30 C1).
 */
const TESTS = 64

export class Reach {
  /** positions: x y z a point; r: the distance (mm), and the cells' width, so what is within it lies in the cells beside. */
  constructor(positions, count, r) {
    const g = new Grid(positions, count, r)
    this.r = r
    this.n = count
    this.order = g.order
    // The occupied slots in turn: their points follow one another in the order.
    const slots = g.start.length
    const cellAt = new Int32Array(slots).fill(-1)
    let cells = 0
    for (let s = 0; s < slots; s++) if (g.start[s] >= 0) cellAt[s] = cells++
    this.cells = cells
    this.start = new Uint32Array(cells + 1)
    this.start[cells] = count
    this.besideAt = new Uint32Array(cells + 1)
    // How many neighbours there are in all is not known before: made longer as they come.
    let beside = new Uint32Array(Math.max(64, cells * 10))
    let m = 0
    for (let s = 0; s < slots; s++) {
      const c = cellAt[s]
      if (c < 0) continue
      this.start[c] = g.start[s]
      if (m + 26 > beside.length) {
        const more = new Uint32Array(beside.length * 2)
        more.set(beside)
        beside = more
      }
      const x = g.kx[s]
      const y = g.ky[s]
      const z = g.kz[s]
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy && !dz) continue
        const o = g.slotAt(x + dx, y + dy, z + dz)
        if (o >= 0) beside[m++] = cellAt[o]
      }
      this.besideAt[c + 1] = m
    }
    this.beside = beside.slice(0, m)
    // The points themselves in that order, so a search reads them one after another.
    this.sorted = new Float32Array(3 * count)
    for (let t = 0; t < count; t++) {
      const i = this.order[t]
      this.sorted[3 * t] = positions[3 * i]
      this.sorted[3 * t + 1] = positions[3 * i + 1]
      this.sorted[3 * t + 2] = positions[3 * i + 2]
    }
  }

  /** What it holds in memory. */
  get bytes() {
    return this.order.byteLength + this.start.byteLength + this.besideAt.byteLength + this.beside.byteLength + this.sorted.byteLength
  }

  /**
   * The mask `of` with every point within r of one that is `want` made `want` too, into `out`: want 1 grows what is
   * selected, 0 grows what is not, so the selection shrinks. out may be `of` itself. Whether any point changed.
   */
  spread(of, want, out) {
    const { cells, start, beside, besideAt, order, sorted } = this
    const r2 = this.r * this.r
    const other = 1 - want
    // How many of each cell's points are `want`, and which, in the sorted order.
    const has = new Uint32Array(cells)
    const is = new Uint8Array(this.n)
    for (let c = 0; c < cells; c++) {
      let k = 0
      for (let t = start[c]; t < start[c + 1]; t++) if (of[order[t]] === want) {
        is[t] = 1
        k++
      }
      has[c] = k
    }
    let changed = false
    const search = new Uint32Array(27)
    const tree = this.#tree(has, is)
    for (let c = 0; c < cells; c++) {
      const s = start[c]
      const e = start[c + 1]
      if (has[c] === e - s) {
        for (let t = s; t < e; t++) out[order[t]] = want
        continue
      }
      let m = 0
      if (has[c]) search[m++] = c
      for (let b = besideAt[c]; b < besideAt[c + 1]; b++) if (has[beside[b]]) search[m++] = beside[b]
      for (let t = s; t < e; t++) {
        let hit = is[t] === 1
        const x = sorted[3 * t]
        const y = sorted[3 * t + 1]
        const z = sorted[3 * t + 2]
        if (tree && !hit) hit = tree.any(x, y, z, this.r)
        else for (let k = 0; k < m && !hit; k++) {
          for (let u = start[search[k]], f = start[search[k] + 1]; u < f; u++) {
            if (is[u] && (sorted[3 * u] - x) ** 2 + (sorted[3 * u + 1] - y) ** 2 + (sorted[3 * u + 2] - z) ** 2 <= r2) {
              hit = true
              break
            }
          }
        }
        out[order[t]] = hit ? want : other
        if (hit && !is[t]) changed = true
      }
    }
    return changed
  }

  /** The points `want` (is, how many a cell: has) that lie beside others, in a tree, where testing each against each would take too long; else null. */
  #tree(has, is) {
    const { cells, start, beside, besideAt, sorted } = this
    let tests = 0
    const asked = new Uint8Array(cells)
    for (let c = 0; c < cells; c++) {
      const others = start[c + 1] - start[c] - has[c]
      if (!others) continue
      let near = has[c]
      if (has[c]) asked[c] = 1
      for (let b = besideAt[c]; b < besideAt[c + 1]; b++) if (has[beside[b]]) {
        near += has[beside[b]]
        asked[beside[b]] = 1
      }
      tests += others * near
    }
    if (tests <= Math.max(1e7, TESTS * this.n)) return null
    let n = 0
    for (let c = 0; c < cells; c++) if (asked[c]) n += has[c]
    const points = new Float32Array(3 * n)
    let o = 0
    for (let c = 0; c < cells; c++) {
      if (!asked[c]) continue
      for (let t = start[c]; t < start[c + 1]; t++) if (is[t]) {
        points[o++] = sorted[3 * t]
        points[o++] = sorted[3 * t + 1]
        points[o++] = sorted[3 * t + 2]
      }
    }
    return new Nearby(points)
  }
}
