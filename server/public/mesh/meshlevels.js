// SPDX-License-Identifier: AGPL-3.0-only
// A large mesh in levels (GPU.md GP27): the same surface in fewer and fewer triangles, for a card too slow to turn the
// whole of it. A level takes the vertices of each cell of a grid as one, that nearest their middle, so its triangles
// lie on corners the mesh has: a level is a list of corners, no vertices of its own, and what the mesh's material looks
// up by a corner's number (its colours, what is selected) it finds for a level too. One level is drawn at a time, over
// the whole mesh, so two never meet and no crack can open between them. Each is cut into the same parts, in the order of
// the mesh's tree, for those out of sight to be left out. Made in the mesh's worker (meshwork.js); drawn by leveldraw.js.

import { buildTree } from './meshtree.js'

/** Triangles of the whole mesh a part. */
const PART = 16384
/** No level is made of one with fewer triangles than this: any card draws it. */
const LEAST = 100_000
/** Each level's cells are this much wider than the one's before: about half its triangles. */
const WIDER = Math.SQRT2

/** The length half the triangles' sides are under, of some of them. */
function sideOf(P, n) {
  const step = Math.max(1, Math.floor(n / 20000))
  const len = []
  for (let t = 0; t < n; t += step) for (let k = 0; k < 3; k++) {
    const a = 9 * t + 3 * k
    const b = 9 * t + 3 * ((k + 1) % 3)
    len.push(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]))
  }
  return len.sort((x, y) => x - y)[len.length >> 1] || 0
}

/** Each vertex the triangles use put to the one that stands for its cell: a list by vertex. */
function gathered(P, first, tris, lo, span, cell) {
  const nx = Math.floor(span[0] / cell) + 1
  const ny = Math.floor(span[1] / cell) + 1
  const n = first.length
  const cellOf = new Int32Array(n).fill(-1)
  const used = []
  for (let i = 0; i < tris.length; i++) if (cellOf[tris[i]] === -1) {
    cellOf[tris[i]] = -2
    used.push(tris[i])
  }
  let size = 1024
  while (size < 2 * used.length) size *= 2
  const table = new Int32Array(size).fill(-1)
  const keys = new Float64Array(used.length)
  const sums = new Float64Array(4 * used.length)
  let cells = 0
  for (const v of used) {
    const o = 3 * first[v]
    const [ix, iy, iz] = [Math.floor((P[o] - lo[0]) / cell), Math.floor((P[o + 1] - lo[1]) / cell), Math.floor((P[o + 2] - lo[2]) / cell)]
    const key = ix + nx * (iy + ny * iz)
    let h = Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)
    h = (h ^ (h >>> 15)) & (size - 1)
    while (table[h] >= 0 && keys[table[h]] !== key) h = (h + 1) & (size - 1)
    let c = table[h]
    if (c < 0) {
      c = cells++
      table[h] = c
      keys[c] = key
    }
    cellOf[v] = c
    for (let a = 0; a < 3; a++) sums[4 * c + a] += P[o + a]
    sums[4 * c + 3]++
  }
  const near = new Float64Array(cells).fill(Infinity)
  const stands = new Uint32Array(cells)
  for (const v of used) {
    const o = 3 * first[v]
    const c = cellOf[v]
    const m = sums[4 * c + 3]
    const d = (P[o] - sums[4 * c] / m) ** 2 + (P[o + 1] - sums[4 * c + 1] / m) ** 2 + (P[o + 2] - sums[4 * c + 2] / m) ** 2
    if (d < near[c]) {
      near[c] = d
      stands[c] = v
    }
  }
  const to = new Uint32Array(n)
  for (const v of used) to[v] = stands[cellOf[v]]
  return to
}

/**
 * A mesh's levels (pickMesh's mesh, meshpick.js): { boxes (six numbers a part, least then most), levels: [{ cell (mm, 0
 * for the whole mesh), index (corners, three a triangle), starts (each part's first triangle, and the end) }] }, the
 * whole mesh first, each after it with about half the triangles of the one before. The boxes hold the parts of each
 * level.
 */
export function makeLevels(mesh, { least = LEAST, part = PART } = {}) {
  const P = mesh.positions
  const n = mesh.count
  const { of, first } = mesh.corners
  mesh.tree ??= buildTree(mesh)
  const { order } = mesh.tree
  const parts = Math.max(1, Math.ceil(n / part))
  const boxes = new Float32Array(6 * parts)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  const whole = new Uint32Array(3 * n)
  let tris = new Uint32Array(3 * n)
  let starts = new Uint32Array(parts + 1)
  for (let p = 0; p < parts; p++) {
    const o = 6 * p
    boxes.fill(Infinity, o, o + 3)
    boxes.fill(-Infinity, o + 3, o + 6)
    for (let i = p * part; i < Math.min(n, (p + 1) * part); i++) for (let k = 0; k < 3; k++) {
      const c = 3 * order[i] + k
      whole[3 * i + k] = c
      tris[3 * i + k] = of[c]
      for (let a = 0; a < 3; a++) {
        const v = P[3 * c + a]
        if (v < boxes[o + a]) boxes[o + a] = v
        if (v > boxes[o + 3 + a]) boxes[o + 3 + a] = v
      }
    }
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], boxes[o + a])
      hi[a] = Math.max(hi[a], boxes[o + 3 + a])
    }
    starts[p + 1] = Math.min(n, (p + 1) * part)
  }
  const levels = [{ cell: 0, index: whole, starts }]
  const span = hi.map((v, a) => v - lo[a])
  let cell = sideOf(P, n) * WIDER
  let last = n
  for (let round = 0; round < 24 && last > least && cell > 0 && cell < Math.max(...span); round++, cell *= WIDER) {
    const to = gathered(P, first, tris, lo, span, cell)
    const kept = new Uint32Array(tris.length)
    const at = new Uint32Array(parts + 1)
    let m = 0
    for (let p = 0; p < parts; p++) {
      for (let i = starts[p]; i < starts[p + 1]; i++) {
        const a = to[tris[3 * i]]
        const b = to[tris[3 * i + 1]]
        const c = to[tris[3 * i + 2]]
        if (a === b || b === c || a === c) continue
        kept[3 * m] = a
        kept[3 * m + 1] = b
        kept[3 * m + 2] = c
        m++
      }
      at[p + 1] = m
    }
    // Hardly fewer (large triangles, wider than the cells): the next, wider, made of the same.
    if (m > 0.7 * last || !m) continue
    tris = kept.slice(0, 3 * m)
    starts = at
    last = m
    const index = new Uint32Array(3 * m)
    for (let p = 0; p < parts; p++) for (let i = 3 * starts[p]; i < 3 * starts[p + 1]; i++) {
      const c = (index[i] = first[tris[i]])
      // Another corner than the part had: its box holds that too.
      for (let a = 0, o = 6 * p; a < 3; a++, o++) {
        const v = P[3 * c + a]
        if (v < boxes[o]) boxes[o] = v
        if (v > boxes[o + 3]) boxes[o + 3] = v
      }
    }
    levels.push({ cell, index, starts })
  }
  return { boxes, levels }
}

/**
 * The parts in sight: { seen (a byte a part), near (mm, from the eye to the nearest of them; Infinity with none) }.
 * planes: the view's six, each [x, y, z, w] with what is in sight on its positive side; eye: [x, y, z]; all in the
 * mesh's own axes.
 */
export function partsSeen(boxes, planes, eye, seen = new Uint8Array(boxes.length / 6)) {
  let near = Infinity
  for (let p = 0, o = 0; o < boxes.length; p++, o += 6) {
    let is = 1
    for (const [x, y, z, w] of planes) if (x * boxes[x > 0 ? o + 3 : o] + y * boxes[y > 0 ? o + 4 : o + 1] + z * boxes[z > 0 ? o + 5 : o + 2] + w < 0) {
      is = 0
      break
    }
    seen[p] = is
    if (!is) continue
    let d2 = 0
    for (let a = 0; a < 3; a++) d2 += Math.max(boxes[o + a] - eye[a], 0, eye[a] - boxes[o + 3 + a]) ** 2
    near = Math.min(near, Math.sqrt(d2))
  }
  return { seen, near }
}

/** A level's triangles in the parts seen, as few runs of its list as can be: { runs: [[first triangle, how many]], count }. */
export function runsOf({ starts }, seen) {
  const runs = []
  let count = 0
  for (let p = 0; p < seen.length; p++) {
    const m = starts[p + 1] - starts[p]
    if (!seen[p] || !m) continue
    count += m
    const last = runs.at(-1)
    if (last && last[0] + last[1] === starts[p]) last[1] += m
    else runs.push([starts[p], m])
  }
  return { runs, count }
}

/**
 * The level to draw while the view moves: the coarsest whose cells are no wider than a pixel (mm, where the mesh comes
 * nearest) — a finer one looks the same — or a coarser one still, where the card cannot draw so many triangles a picture
 * (most). was: the level drawn before, kept while it is within a fifth of either, not to go to and fro between two.
 */
export function levelFor(levels, seen, { pixel, most, was = -1 }) {
  const room = (k) => (k === was ? 1.2 : 1)
  let k = levels.length - 1
  while (k > 0 && levels[k].cell > pixel * room(k)) k--
  while (k < levels.length - 1 && runsOf(levels[k], seen).count > most * room(k)) k++
  return k
}

/** A picture taking longer than this (ms) is too slow: under 30 a second, and a little for the clock's own scatter. */
const SLOW = 34
/** What is then aimed at. */
const AIM = 1000 / 45
/** Pictures timed before one is judged by. */
const TIMED = 8
/** Judged in time this often at the most drawn, what was too many is tried again; the next time after twice as many. */
const TRY = 12

/**
 * How many triangles the card draws in time for 30 pictures a second, told by how long the pictures take: `most`,
 * without end until some were too slow.
 */
export class Pace {
  most = Infinity
  #tooMany = Infinity
  #held = 0
  #drawn = -1
  #times = []
  #slow = null
  #first = null
  #twice = false
  #well = 0
  #try = TRY

  /** About how long (ms) a picture of so many triangles takes, by the first that was too slow; 0 where none was. */
  takes(drawn) {
    return this.#first ? (this.#first.took * drawn) / this.#first.drawn : 0
  }

  /** The time from one picture to the next (ms), and how many triangles it had. Answers true where `most` changed. */
  picture(ms, drawn) {
    if (Math.abs(drawn - this.#drawn) > 0.1 * drawn) {
      this.#drawn = drawn
      this.#times = []
      // The first may have waited for what was drawn before it.
      return false
    }
    this.#times.push(ms)
    if (this.#times.length < TIMED) return false
    const took = this.#times.sort((a, b) => a - b)[TIMED >> 1]
    this.#times = []
    const was = this.most
    if (took > SLOW) {
      // The first time, twice in a row: the page may have been busy with something else.
      if (!this.#slow && !this.#twice) {
        this.#twice = true
        return false
      }
      // Far fewer triangles and hardly quicker: it is something else that takes the time, and fewer still would not help.
      if (this.#slow && drawn < 0.6 * this.#slow.drawn && took > 0.8 * this.#slow.took) return false
      this.#slow = { drawn, took }
      this.#first ??= this.#slow
      this.#well = 0
      this.#tooMany = Math.min(this.#tooMany, drawn)
      this.most = Math.min(this.most, Math.max(this.#held < drawn ? this.#held : 0, (drawn * AIM) / took))
    } else {
      this.#twice = false
      this.#held = Math.max(this.#held, drawn)
      // Drawn in time with room: a quarter more, up to near what was too many.
      if (took >= AIM || drawn <= 0.5 * this.most) return false
      this.most = Math.min(Math.max(this.most, drawn) * 1.25, 0.8 * this.#tooMany)
      // Held at that for a while: it may be only then that the card had something else to do.
      if (this.most === was && this.most < Infinity && ++this.#well >= this.#try) {
        this.#well = 0
        this.#try *= 2
        this.#tooMany = Infinity
        this.#slow = null
      }
    }
    return this.most !== was
  }
}
