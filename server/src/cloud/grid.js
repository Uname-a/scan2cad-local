// SPDX-License-Identifier: AGPL-3.0-only
// Neighbours in a cloud of millions of points (CLEANUP.md phase 1): a uniform
// grid whose occupied cells are kept in a hash table of typed arrays, the
// points sorted cell by cell, so a search reads a few cells and nothing is
// allocated per point. A k-nearest array for 20 million points (pointcloud.js
// nearest) would take over a gigabyte; this takes the points' order and the
// table, about 12 bytes a point.
//
// And what the cleanup's operations share: the cloud's spacing, its normals
// where it has none, a plane fitted to a point's neighbours.

import { eachKnn } from './card.js'

const EMPTY = -1

export class Grid {
  /** positions: x y z a point; cell: the cells' width (mm), wider where the points lie a billion of them apart: the cells are counted in 32 bits. */
  constructor(positions, count, cell) {
    this.P = positions
    this.n = count
    let lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) {
      const v = positions[3 * i + a]
      if (v < lo[a]) lo[a] = v
      if (v > hi[a]) hi[a] = v
    }
    if (!count) lo = [0, 0, 0]
    this.lo = lo
    if (count) cell = Math.max(cell, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 ** 30)
    this.cell = cell
    // The furthest cell along each axis: no search looks past it.
    this.last = hi.map((v, a) => (count ? Math.floor((v - lo[a]) / cell) : -1))
    const ci = new Int32Array(count * 3)
    for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) ci[3 * i + a] = Math.floor((positions[3 * i + a] - lo[a]) / cell)
    // The table: twice the points' count of slots at most, a power of two.
    let size = 1024
    while (size < count * 2 && size < 1 << 28) size *= 2
    this.mask = size - 1
    this.kx = new Int32Array(size)
    this.ky = new Int32Array(size)
    this.kz = new Int32Array(size)
    this.start = new Int32Array(size).fill(EMPTY)
    this.len = new Int32Array(size)
    const slotOf = new Int32Array(count)
    this.held = 0
    for (let i = 0; i < count; i++) {
      const s = this.#slot(ci[3 * i], ci[3 * i + 1], ci[3 * i + 2], true)
      slotOf[i] = s
      if (!this.len[s]++) this.held++
    }
    // Each cell's points one after another: its start, then filled.
    let at = 0
    for (let s = 0; s < size; s++) {
      if (this.start[s] === EMPTY) continue
      this.start[s] = at
      at += this.len[s]
    }
    const fill = new Int32Array(size)
    this.order = new Uint32Array(count)
    for (let i = 0; i < count; i++) {
      const s = slotOf[i]
      this.order[this.start[s] + fill[s]++] = i
    }
    this.ci = ci
  }

  #hash(x, y, z) {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask
  }

  /** The table slot of cell (x, y, z): made where add, else −1 where the cell holds nothing. */
  #slot(x, y, z, add = false) {
    let s = this.#hash(x, y, z)
    for (;;) {
      if (this.start[s] === EMPTY) {
        if (!add) return -1
        this.start[s] = 0
        this.kx[s] = x
        this.ky[s] = y
        this.kz[s] = z
        return s
      }
      if (this.kx[s] === x && this.ky[s] === y && this.kz[s] === z) return s
      s = (s + 1) & this.mask
    }
  }

  /** Cell (x, y, z)'s slot of the table: its points are order[start[slot] … + len[slot]); −1 where it holds none. */
  slotAt(x, y, z) {
    return this.#slot(x, y, z)
  }

  /** The slots that hold points, by cell z, then y, then x: the order `near` comes to them in. */
  #inTurn() {
    if (this.turn) return this.turn
    const { kx, ky, kz } = this
    const list = new Uint32Array(this.held)
    for (let s = 0, o = 0; s < this.start.length; s++) if (this.start[s] !== EMPTY) list[o++] = s
    this.turn = list.sort((a, b) => kz[a] - kz[b] || ky[a] - ky[b] || kx[a] - kx[b])
    return this.turn
  }

  /**
   * fn(j, d²) for every point within r of (x, y, z); fn returning false stops. Where r is so many cells that more of
   * them lie within it than hold points, those that hold some are gone through instead, in the same order: a search
   * never costs more than the cloud has cells (AUDIT-2026-11-30 C1).
   */
  near(x, y, z, r, fn) {
    const c = this.cell
    const lo = this.lo
    const r2 = r * r
    const last = this.last
    const x0 = Math.max(0, Math.floor((x - r - lo[0]) / c))
    const x1 = Math.min(last[0], Math.floor((x + r - lo[0]) / c))
    const y0 = Math.max(0, Math.floor((y - r - lo[1]) / c))
    const y1 = Math.min(last[1], Math.floor((y + r - lo[1]) / c))
    const z0 = Math.max(0, Math.floor((z - r - lo[2]) / c))
    const z1 = Math.min(last[2], Math.floor((z + r - lo[2]) / c))
    const P = this.P
    const within = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1)
    if (within > 4096 && within > 4 * this.held) {
      for (const s of this.#inTurn()) {
        if (this.kx[s] < x0 || this.kx[s] > x1 || this.ky[s] < y0 || this.ky[s] > y1 || this.kz[s] < z0 || this.kz[s] > z1) continue
        const en = this.start[s] + this.len[s]
        for (let t = this.start[s]; t < en; t++) {
          const j = this.order[t]
          const d2 = (P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2
          if (d2 <= r2 && fn(j, d2) === false) return
        }
      }
      return
    }
    for (let cz = z0; cz <= z1; cz++) {
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const s = this.#slot(cx, cy, cz)
          if (s < 0) continue
          const st = this.start[s]
          const en = st + this.len[s]
          for (let t = st; t < en; t++) {
            const j = this.order[t]
            const d2 = (P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2
            if (d2 <= r2 && fn(j, d2) === false) return
          }
        }
      }
    }
  }

  /**
   * The cells in a box of their own, where that is small enough: each one's slot, −1 where it holds nothing (`at`),
   * and how many rings out from it the first that holds something is (`off`, 255 for that and more); else null.
   */
  #boxed() {
    if (this.box !== undefined) return this.box
    this.box = null
    const top = [0, 0, 0]
    for (let i = 0; i < this.n; i++) for (let a = 0; a < 3; a++) if (this.ci[3 * i + a] > top[a]) top[a] = this.ci[3 * i + a]
    const [w, h, d] = top.map((v) => v + 1)
    if (this.n && w * h * d <= Math.max(1 << 20, 16 * this.n)) {
      const at = new Int32Array(w * h * d).fill(-1)
      for (let s = 0; s < this.start.length; s++) if (this.start[s] !== EMPTY) at[(this.kz[s] * h + this.ky[s]) * w + this.kx[s]] = s
      const off = new Uint8Array(at.length)
      for (let i = 0; i < at.length; i++) off[i] = at[i] < 0 ? 255 : 0
      // Rings count as a king's steps: one pass forward and one back give them exactly.
      const pass = (dir) => {
        for (let i = 0; i < at.length; i++) {
          const c = dir > 0 ? i : at.length - 1 - i
          if (!off[c]) continue
          const x = c % w
          const y = Math.floor(c / w) % h
          const z = Math.floor(c / (w * h))
          let best = off[c]
          for (let dz = -1; dz <= 0; dz++) {
            for (let dy = -1; dy <= (dz ? 1 : 0); dy++) {
              for (let dx = -1; dx <= (dz || dy ? 1 : -1); dx++) {
                const X = x + dir * dx
                const Y = y + dir * dy
                const Z = z + dir * dz
                if (X < 0 || Y < 0 || Z < 0 || X >= w || Y >= h || Z >= d) continue
                const v = off[(Z * h + Y) * w + X] + 1
                if (v < best) best = v
              }
            }
          }
          off[c] = best
        }
      }
      pass(1)
      pass(-1)
      this.box = { w, h, d, at, off }
    }
    return this.box
  }

  /**
   * The nearest point to (x, y, z) nearer than r, of those whose normal (N, one a point) faces (a, b, c)'s way where N
   * is given: its index, or −1; its distance² (r² where none) in out[0]. Rings of cells are searched outward, and no
   * further than one nearer still could lie; of points equally far it is the one `near` comes to first (by cell z,
   * then y, then x, then in the cell's own order).
   */
  closest(x, y, z, r, out, N = null, a = 0, b = 0, c = 0) {
    const { P, cell, lo, order, start, len } = this
    const box = this.#boxed()
    const px = x - lo[0]
    const py = y - lo[1]
    const pz = z - lo[2]
    const cx = Math.floor(px / cell)
    const cy = Math.floor(py / cell)
    const cz = Math.floor(pz / cell)
    const x0 = Math.floor((x - r - lo[0]) / cell)
    const x1 = Math.floor((x + r - lo[0]) / cell)
    const y0 = Math.floor((y - r - lo[1]) / cell)
    const y1 = Math.floor((y + r - lo[1]) / cell)
    const z0 = Math.floor((z - r - lo[2]) / cell)
    const z1 = Math.floor((z + r - lo[2]) / cell)
    const most = Math.max(cx - x0, x1 - cx, cy - y0, y1 - cy, cz - z0, z1 - cz)
    // How near the walls of its own cell are: a ring further is a cell further than that.
    const wall = Math.min(px - cx * cell, (cx + 1) * cell - px, py - cy * cell, (cy + 1) * cell - py, pz - cz * cell, (cz + 1) * cell - pz) - 1e-9 * cell
    let best = -1
    let bd = r * r
    let bx = 0
    let by = 0
    let bz = 0
    // Rings that hold nothing are passed over: as far as the box is, where the place is outside it.
    let first = 0
    if (box) {
      const outside = Math.max(-cx, cx - box.w + 1, -cy, cy - box.h + 1, -cz, cz - box.d + 1)
      first = outside > 0 ? outside : box.off[(cz * box.h + cy) * box.w + cx]
    }
    const slack = 1e-9 * cell
    for (let ring = first; ring <= most; ring++) {
      if (best >= 0) {
        const past = wall + (ring - 1) * cell
        if (past > 0 && bd < past * past) break
      }
      const zb = Math.min(z1, cz + ring)
      for (let kz = Math.max(z0, cz - ring); kz <= zb; kz++) {
        if (box && (kz < 0 || kz >= box.d)) continue
        // How far off this layer of cells is, and below, this row of them: no point of one farther than the best is it.
        const gz = Math.max(kz > cz ? kz * cell - pz : kz < cz ? pz - (kz + 1) * cell : 0, slack) - slack
        if (gz * gz > bd) continue
        const yb = Math.min(y1, cy + ring)
        for (let ky = Math.max(y0, cy - ring); ky <= yb; ky++) {
          if (box && (ky < 0 || ky >= box.h)) continue
          const gy = Math.max(ky > cy ? ky * cell - py : ky < cy ? py - (ky + 1) * cell : 0, slack) - slack
          if (gz * gz + gy * gy > bd) continue
          // Only the ring's shell: inside it, a row's two ends alone.
          const step = kz === cz - ring || kz === cz + ring || ky === cy - ring || ky === cy + ring ? 1 : 2 * ring
          for (let kx = cx - ring; kx <= cx + ring; kx += step) {
            if (kx < x0 || kx > x1) continue
            let s
            if (box) {
              if (kx < 0 || kx >= box.w) continue
              s = box.at[(kz * box.h + ky) * box.w + kx]
            } else s = this.#slot(kx, ky, kz)
            if (s < 0) continue
            const en = start[s] + len[s]
            for (let t = start[s]; t < en; t++) {
              const j = 3 * order[t]
              const dx = P[j] - x
              const dy = P[j + 1] - y
              const dz = P[j + 2] - z
              const d2 = dx * dx + dy * dy + dz * dz
              if (d2 > bd) continue
              if (d2 === bd) {
                // As far as the best so far: the one in the cell come to first, or as far as r itself: not within it.
                if (best < 0) continue
                if (kz !== bz ? kz > bz : ky !== by ? ky > by : kx >= bx) continue
              }
              if (N && !(N[j] * a + N[j + 1] * b + N[j + 2] * c > 0)) continue
              bd = d2
              best = order[t]
              bx = kx
              by = ky
              bz = kz
            }
          }
        }
      }
    }
    out[0] = bd
    return best
  }

  /**
   * The k nearest of point i (itself left out) into idx and d2 (sorted, nearest first): how many were found. Rings of
   * cells are searched outward until k are found nearer than the next ring can hold, or `reach` (cells) is passed.
   */
  knn(i, k, idx, d2, reach = 3) {
    const P = this.P
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    const cx = this.ci[3 * i]
    const cy = this.ci[3 * i + 1]
    const cz = this.ci[3 * i + 2]
    let found = 0
    d2.fill(Infinity, 0, k)
    for (let r = 0; r <= reach; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            // Only the ring's shell: the cells inside were read already.
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue
            const s = this.#slot(cx + dx, cy + dy, cz + dz)
            if (s < 0) continue
            const st = this.start[s]
            const en = st + this.len[s]
            for (let t = st; t < en; t++) {
              const j = this.order[t]
              if (j === i) continue
              const d = (P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2
              if (d >= d2[k - 1]) continue
              let p = Math.min(found, k - 1)
              while (p > 0 && d2[p - 1] > d) {
                d2[p] = d2[p - 1]
                idx[p] = idx[p - 1]
                p--
              }
              d2[p] = d
              idx[p] = j
              if (found < k) found++
            }
          }
        }
      }
      // Done once the k-th is nearer than anything a further ring could hold.
      if (found === k && d2[k - 1] <= (r * this.cell) ** 2) break
    }
    return found
  }
}

/** The median distance from a point to its nearest neighbour, on at most `sample` points spread through the cloud. */
export function spacingOf(positions, count, sample = 20000) {
  if (count < 2) return 0
  // A first guess from the box, to size the grid: the spacing a surface of its skin would have.
  let lo = [Infinity, Infinity, Infinity]
  let hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 200000))) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], positions[3 * i + a])
    hi[a] = Math.max(hi[a], positions[3 * i + a])
  }
  const s = hi.map((v, a) => Math.max(v - lo[a], 1e-6))
  const guess = Math.sqrt((2 * (s[0] * s[1] + s[1] * s[2] + s[2] * s[0])) / count)
  const g = new Grid(positions, count, Math.max(guess, 1e-4))
  const idx = new Int32Array(1)
  const d2 = new Float64Array(1)
  const d = []
  for (let i = 0; i < count; i += Math.max(1, Math.floor(count / sample))) if (g.knn(i, 1, idx, d2, 6) === 1) d.push(Math.sqrt(d2[0]))
  d.sort((a, b) => a - b)
  return d.length ? d[Math.floor(d.length / 2)] : 0
}

/** The eigen-decomposition of a symmetric 3 × 3 [xx, xy, xz, yy, yz, zz] (Jacobi): { values (ascending), vectors (columns, matching) }. */
export function eigen3(c) {
  const a = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]]
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 10; sweep++) {
    let off = 0
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) off += Math.abs(a[p][q])
    if (off < 1e-18) break
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-20) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const cs = 1 / Math.sqrt(t * t + 1)
      const sn = t * cs
      for (let r = 0; r < 3; r++) {
        const arp = a[r][p]
        const arq = a[r][q]
        a[r][p] = cs * arp - sn * arq
        a[r][q] = sn * arp + cs * arq
      }
      for (let r = 0; r < 3; r++) {
        const apr = a[p][r]
        const aqr = a[q][r]
        a[p][r] = cs * apr - sn * aqr
        a[q][r] = sn * apr + cs * aqr
      }
      for (let r = 0; r < 3; r++) {
        const vrp = v[r][p]
        const vrq = v[r][q]
        v[r][p] = cs * vrp - sn * vrq
        v[r][q] = sn * vrp + cs * vrq
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j])
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => [v[0][i], v[1][i], v[2][i]]) }
}

/**
 * Each point's local fit over its k nearest: { normals (unit, sign as it falls), variation (λ₀ / (λ₀+λ₁+λ₂): 0 on a
 * plane, up to ⅓ in a cloud of noise), scatter (√λ₀, mm), meanDist (mean distance to the k) }. grid: a Grid over the
 * cloud, its cell about twice the spacing. The neighbours on the graphics card where there is one (card.js).
 */
export function localFits(cloud, grid, k = 12) {
  const n = cloud.count
  const P = cloud.positions
  const normals = new Float32Array(n * 3)
  const variation = new Float32Array(n)
  const scatter = new Float32Array(n)
  const meanDist = new Float32Array(n)
  const cov = [0, 0, 0, 0, 0, 0]
  eachKnn(grid, k, 3, (i, m, idx, d2) => {
    let sx = P[3 * i]
    let sy = P[3 * i + 1]
    let sz = P[3 * i + 2]
    let dist = 0
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      sx += P[3 * j]
      sy += P[3 * j + 1]
      sz += P[3 * j + 2]
      dist += Math.sqrt(d2[a])
    }
    meanDist[i] = m ? dist / m : Infinity
    if (m < 3) {
      normals[3 * i + 2] = 1
      variation[i] = 1 / 3
      scatter[i] = Infinity
      return
    }
    const c = m + 1
    const mx = sx / c
    const my = sy / c
    const mz = sz / c
    cov.fill(0)
    for (let a = -1; a < m; a++) {
      const j = a < 0 ? i : idx[a]
      const dx = P[3 * j] - mx
      const dy = P[3 * j + 1] - my
      const dz = P[3 * j + 2] - mz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    for (let a = 0; a < 6; a++) cov[a] /= c
    const e = eigen3(cov)
    const total = e.values[0] + e.values[1] + e.values[2]
    variation[i] = total > 0 ? Math.max(0, e.values[0]) / total : 0
    scatter[i] = Math.sqrt(Math.max(0, e.values[0]))
    normals.set(e.vectors[0], 3 * i)
  })
  return { normals, variation, scatter, meanDist }
}

/** The grid a cloud's neighbour searches use: cells about twice its spacing. */
export function gridFor(cloud, spacing = spacingOf(cloud.positions, cloud.count)) {
  return new Grid(cloud.positions, cloud.count, Math.max(spacing * 2, 1e-4))
}
