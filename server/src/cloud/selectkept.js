// SPDX-License-Identifier: AGPL-3.0-only
// What was worked out for the selections made on one cloud, kept for the next one (selectsession.js): a selection holds
// the one it was made from (grown, shrunk, turned round, added to), so with that one's points kept only the last thing
// done is worked out. Beside them what every Item, Piece and Grow needs of the cloud itself. The points a selection
// takes are the same with and without it (server/test/selectkept.test.js); without it every part is worked out afresh.

import crypto from 'node:crypto'
import { scorePieces } from './clusters.js'
import { STRAND, usualCount } from './filters.js'
import { Reach } from './growmask.js'

/** What is kept for one cloud, at most: the oldest used is let go first. */
export const KEEP_BYTES = 768 * 1024 * 1024
/** Bytes a point of what a selection goes on from: the cloud, its normals (an Item's), its pieces, it sorted to grow by, two selections. */
const A_POINT = { cloud: 13, normals: 12, pieces: 4, reach: 39, masks: 2 }
/** Whether a cloud is too large for all of that to be kept: some is worked out afresh at every selection, which then takes seconds. */
export const tooLarge = (count, normals = false) => count * (A_POINT.cloud + (normals ? A_POINT.normals : 0) + A_POINT.pieces + A_POINT.reach + A_POINT.masks) > KEEP_BYTES
/** At most this many selections' points: a byte a point each. */
const KEEP_MASKS = 12

const keyOf = (text) => crypto.createHash('sha1').update(text).digest('base64')
/** What a row of Grows alike, or of Shrinks, has in common. */
const rowOf = ({ kind, by, of }) => keyOf(JSON.stringify([kind, by, of]))

export class Kept {
  #cloud
  #most
  #held = new Map() // key → { value, bytes, mask }, the one used last at the end
  bytes = 0

  /** most: bytes at most, the cloud's own among them. */
  constructor(cloud, most = KEEP_BYTES) {
    this.#cloud = cloud
    this.#most = most
    for (const a of Object.values(cloud)) if (ArrayBuffer.isView(a)) this.bytes += a.byteLength
  }

  #get(key) {
    const h = this.#held.get(key)
    if (!h) return null
    this.#held.delete(key)
    this.#held.set(key, h)
    return h.value
  }

  #drop(key) {
    this.bytes -= this.#held.get(key).bytes
    this.#held.delete(key)
  }

  #put(key, value, bytes, mask = false, row = null) {
    if (this.#held.has(key)) this.#drop(key)
    this.#held.set(key, { value, bytes, mask, row })
    this.bytes += bytes
    if (mask) {
      const masks = [...this.#held].filter(([, h]) => h.mask)
      for (const [k] of masks.slice(0, Math.max(0, masks.length - KEEP_MASKS))) this.#drop(k)
    }
    for (const k of [...this.#held.keys()]) {
      if (this.bytes <= this.#most) break
      this.#drop(k)
    }
    return value
  }

  /** The points kept for a selection (checked), or null. */
  mask(sel) {
    return this.#get(keyOf(JSON.stringify(sel)))
  }

  keepMask(sel, mask) {
    const row = ['grow', 'shrink'].includes(sel.kind) && !sel.invert && !sel.shown ? { of: rowOf(sel), times: sel.times ?? 1 } : null
    this.#put(keyOf(JSON.stringify(sel)), mask.slice(), mask.length, true, row)
  }

  /** Of a selection grown or shrunk several times, the most of them kept already, and their points: { from, mask }. */
  grown(sel) {
    const of = rowOf(sel)
    let best = null
    for (const [key, { row }] of this.#held) if (row?.of === of && row.times <= (sel.times ?? 1) && !(row.times <= best?.from)) best = { key, from: row.times }
    return best ? { from: best.from, mask: this.#get(best.key) } : { from: 0, mask: null }
  }

  /** Of selections joined, how many from the first on are kept joined already, and their points: { from, mask }. */
  joined({ op, parts }) {
    for (let from = parts.length; from > 1; from--) {
      const mask = this.mask({ op, parts: parts.slice(0, from) })
      if (mask) return { from, mask }
    }
    return { from: 0, mask: null }
  }

  keepJoined({ op, parts }, mask) {
    if (parts.length > 1) this.keepMask({ op, parts }, mask)
  }

  /** The cloud's pieces, the base taken out first (clusters.js scorePieces). */
  pieces() {
    return this.#get('pieces') ?? this.#put('pieces', scorePieces(this.#cloud), 4 * this.#cloud.count)
  }

  /** What the first Item or Piece, and with by (mm) the first Grow, would wait for, worked out ahead of it. */
  prepare(by = null) {
    this.usual(STRAND.reach * this.pieces().spacing)
    if (by) this.reach(by)
  }

  /** The usual count of points within r over the whole cloud (filters.js usualCount). */
  usual(r) {
    return this.#get(`usual ${r}`) ?? this.#put(`usual ${r}`, usualCount(this.#cloud, r), 0)
  }

  /** What make() makes ({ bytes }), kept by a name of its own (alike.js). */
  made(name, make) {
    const had = this.#get(name)
    if (had) return had
    const value = make()
    return this.#put(name, value, value.bytes)
  }

  /** The cells of piece k (item.js), as make() makes them: of the piece clicked last. */
  cells(k, make) {
    const had = this.#get('cells')
    if (had?.k === k) return had.cells
    const cells = make()
    const { of, centres, normals, twoSided, adj } = cells
    this.#put('cells', { k, cells }, [of, centres, normals, twoSided, adj.start, adj.list].reduce((n, a) => n + a.byteLength, 0))
    return cells
  }

  /** The cloud sorted for growing by r (growmask.js): of one distance at a time. */
  reach(r) {
    const had = this.#get('reach')
    if (had?.r === r) return had
    const made = new Reach(this.#cloud.positions, this.#cloud.count, r)
    return this.#put('reach', made, made.bytes)
  }
}
