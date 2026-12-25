// SPDX-License-Identifier: AGPL-3.0-only
// What a LAZ file's points are made of, by the LAZ specification 1.4 R1,
// clause 13: the parts of point formats 0 to 3, each with its own guess from
// the points before, all in one stream (laz.js finds the chunks, lazcoder.js
// reads the stream; the layered kind of LAS 1.4 is in lazlayers.js).
//
// Each takes the chunk's first record as it is (first) and then makes the next from the one before (next), written
// into out at `at`: { bytes, view }, the same bytes twice.

import { Decoder, Integers, LazDamage, Symbols } from './lazcoder.js'

/** The kinds of item a record is made of (table 12). */
export const BYTE = 0
export const POINT10 = 6
export const GPSTIME11 = 7
export const RGB12 = 8

export const fold = (v) => v & 0xff
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v)
/** The models of a list, each made when first asked for. */
export const pick = (list, i, n) => (list[i] ??= new Symbols(n))

/** The middle of the last five differences, more or less: which end drops out turns with where the newest fell (figure 24). */
export class Middle {
  constructor() {
    this.v = new Int32Array(5)
    this.dropTop = true
  }
  get value() {
    return this.v[2]
  }
  add(d) {
    const v = this.v
    const middle = v[2]
    let i
    if (this.dropTop) for (i = 4; i > 0 && v[i - 1] > d; i--) v[i] = v[i - 1]
    else for (i = 0; i < 4 && v[i + 1] < d; i++) v[i] = v[i + 1]
    v[i] = d
    if (d === middle) this.dropTop = !this.dropTop
    else this.dropTop = d < middle
  }
}

/** The kind of return (0 to 15) by [returns of the pulse][this one's number] (figure 23); its level is how far the two lie apart. */
const RETURN_KIND = [
  [15, 14, 13, 12, 11, 10, 9, 8],
  [14, 0, 1, 3, 6, 10, 10, 9],
  [13, 1, 2, 4, 7, 11, 11, 10],
  [12, 3, 4, 5, 8, 12, 12, 11],
  [11, 6, 7, 8, 9, 13, 13, 12],
  [10, 10, 11, 12, 13, 14, 14, 13],
  [9, 10, 11, 12, 13, 14, 15, 14],
  [8, 9, 10, 11, 12, 13, 14, 15],
]

/** X, Y, Z, intensity, returns, class, angle, user data, source: point format 0's 20 bytes (clause 13.1). */
class Point10 {
  constructor(decoder) {
    this.d = decoder
    this.changed = new Symbols(64)
    this.flagModels = []
    this.classModels = []
    this.angleModels = []
    this.userModels = []
    this.intensities = new Integers(decoder, 16, 4)
    this.sources = new Integers(decoder, 16)
    this.dx = new Integers(decoder, 32, 2)
    this.dy = new Integers(decoder, 32, 22)
    this.zs = new Integers(decoder, 32, 20)
    this.xMiddles = Array.from({ length: 16 }, () => new Middle())
    this.yMiddles = Array.from({ length: 16 }, () => new Middle())
    this.lastIntensity = new Uint16Array(16)
    this.lastZ = new Int32Array(8)
  }
  first({ view }, at) {
    this.x = view.getInt32(at, true)
    this.y = view.getInt32(at + 4, true)
    this.flags = view.getUint8(at + 14)
    this.kind = view.getUint8(at + 15)
    this.angle = view.getUint8(at + 16)
    this.user = view.getUint8(at + 17)
    this.source = view.getUint16(at + 18, true)
  }
  next({ view }, at) {
    const d = this.d
    const changed = d.symbol(this.changed)
    if (changed & 32) this.flags = d.symbol(pick(this.flagModels, this.flags, 256))
    const r = this.flags & 7
    const n = (this.flags >> 3) & 7
    const m = RETURN_KIND[n][r]
    const level = Math.abs(n - r)
    if (changed & 16) this.lastIntensity[m] = this.intensities.read(this.lastIntensity[m], Math.min(m, 3))
    if (changed & 8) this.kind = d.symbol(pick(this.classModels, this.kind, 256))
    if (changed & 4) this.angle = fold(this.angle + d.symbol(pick(this.angleModels, (this.flags >> 6) & 1, 256)))
    if (changed & 2) this.user = d.symbol(pick(this.userModels, this.user, 256))
    if (changed & 1) this.source = this.sources.read(this.source)
    const one = n === 1 ? 1 : 0
    const mx = this.xMiddles[m]
    const x = this.dx.read(mx.value, one)
    mx.add(x)
    this.x = (this.x + x) | 0
    const my = this.yMiddles[m]
    const y = this.dy.read(my.value, Math.min(this.dx.k & ~1, 20) + one)
    my.add(y)
    this.y = (this.y + y) | 0
    const z = this.zs.read(this.lastZ[level], Math.min(((this.dx.k + this.dy.k) >> 1) & ~1, 18) + one)
    this.lastZ[level] = z
    view.setInt32(at, this.x, true)
    view.setInt32(at + 4, this.y, true)
    view.setInt32(at + 8, z, true)
    view.setUint16(at + 12, this.lastIntensity[m], true)
    view.setUint8(at + 14, this.flags)
    view.setUint8(at + 15, this.kind)
    view.setUint8(at + 16, this.angle)
    view.setUint8(at + 17, this.user)
    view.setUint16(at + 18, this.source, true)
  }
}

/**
 * GPS times (clause 13.2): the 8 bytes of a double taken as a whole number, by its difference from the last. Four
 * times are kept, each with the step it goes by, for flight lines that come mixed. same: whether "as the last" is one
 * of the cases; the layered kind says that elsewhere, and its other cases lie one lower (clause 14.1).
 */
export class GpsTime {
  constructor(decoder, { same = true } = {}) {
    this.d = decoder
    this.lower = same ? 0 : 1
    this.steps = new Symbols(516 - this.lower)
    this.fresh = new Symbols(6 - this.lower)
    this.diffs = new Integers(decoder, 32, 9)
    this.low = new Uint32Array(4)
    this.high = new Int32Array(4)
    this.step = new Int32Array(4)
    this.odd = [0, 0, 0, 0]
    this.now = 0
    this.newest = 0
  }
  first({ view }, at) {
    this.low[0] = view.getUint32(at, true)
    this.high[0] = view.getInt32(at + 4, true)
  }
  /** The time gone on by a signed 32-bit difference. */
  #go(diff) {
    const sum = this.low[this.now] + diff
    this.low[this.now] = sum
    if (sum < 0) this.high[this.now]--
    else if (sum > 0xffffffff) this.high[this.now]++
  }
  /** A time by itself: its upper half from this one's, its lower as it is; it takes the place of the oldest. */
  #whole() {
    const high = this.diffs.read(this.high[this.now], 8)
    this.now = this.newest = (this.newest + 1) & 3
    this.low[this.now] = this.d.raw(32)
    this.high[this.now] = high
    this.step[this.now] = 0
    this.odd[this.now] = 0
  }
  /** A difference far from the step: four of them, and it is the step. */
  #oddly(diff) {
    if (++this.odd[this.now] > 3) {
      this.step[this.now] = diff
      this.odd[this.now] = 0
    }
    this.#go(diff)
  }
  read() {
    // To another of the four times first, at most once: a writer goes straight to the one it wants.
    for (let turn = 0; turn < 2; turn++) {
      const step = this.step[this.now]
      let to
      if (step === 0) {
        const how = this.d.symbol(this.fresh) + this.lower
        if (how === 0) return
        if (how === 1) {
          const diff = this.diffs.read(0, 0)
          this.step[this.now] = diff
          this.odd[this.now] = 0
          return this.#go(diff)
        }
        if (how === 2) return this.#whole()
        to = how - 2
      } else {
        let how = this.d.symbol(this.steps)
        if (how > 510) how += this.lower
        if (how === 511) return
        if (how === 0) return this.#oddly(this.diffs.read(0, 7))
        if (how === 1) {
          this.odd[this.now] = 0
          return this.#go(this.diffs.read(step, 1))
        }
        if (how < 500) return this.#go(this.diffs.read(Math.imul(how, step), how < 10 ? 2 : 3))
        if (how === 500) return this.#oddly(this.diffs.read(Math.imul(500, step), 4))
        if (how < 510) return this.#go(this.diffs.read(Math.imul(500 - how, step), 5))
        if (how === 510) return this.#oddly(this.diffs.read(Math.imul(-10, step), 6))
        if (how === 512) return this.#whole()
        to = how - 512
      }
      this.now = (this.now + to) & 3
    }
    throw new LazDamage('a time in it leads nowhere')
  }
  next({ view }, at) {
    this.read()
    view.setUint32(at, this.low[this.now], true)
    view.setInt32(at + 4, this.high[this.now], true)
  }
}

/** Red, green and blue (clause 13.3): byte by byte, green by how red went, blue by how both did. */
export class Colour {
  constructor(decoder) {
    this.d = decoder
    this.changed = new Symbols(128)
    this.models = []
  }
  /** The six bytes of a colour into is, from those of the one before. The low bytes lie at 0, 2, 4, the high at 1, 3, 5; the bits stand in the same order. */
  read(was, is) {
    const { d, models } = this
    const changed = d.symbol(this.changed)
    for (let i = 0; i < 2; i++) is[i] = changed & (1 << i) ? fold(was[i] + d.symbol(pick(models, i, 256))) : was[i]
    if (changed & 64) {
      for (let i = 0; i < 2; i++) {
        const red = is[i] - was[i]
        const g = i + 2
        is[g] = changed & (1 << g) ? fold(d.symbol(pick(models, g, 256)) + clamp(was[g] + red)) : was[g]
        const b = i + 4
        is[b] = changed & (1 << b) ? fold(d.symbol(pick(models, b, 256)) + clamp(was[b] + Math.trunc((red + is[g] - was[g]) / 2))) : was[b]
      }
    } else for (let i = 2; i < 6; i++) is[i] = is[i - 2]
  }
}

class Rgb12 {
  constructor(decoder) {
    this.colour = new Colour(decoder)
    this.was = new Uint8Array(6)
    this.is = new Uint8Array(6)
  }
  first({ bytes }, at) {
    for (let i = 0; i < 6; i++) this.was[i] = bytes[at + i]
  }
  next({ bytes }, at) {
    const { was, is } = this
    this.colour.read(was, is)
    for (let i = 0; i < 6; i++) bytes[at + i] = is[i]
    this.was = is
    this.is = was
  }
}

/** Extra bytes (clause 13.4), each by its difference from the same byte of the point before. */
class Extra {
  constructor(decoder, size) {
    this.d = decoder
    this.models = []
    this.was = new Uint8Array(size)
  }
  first({ bytes }, at) {
    for (let i = 0; i < this.was.length; i++) this.was[i] = bytes[at + i]
  }
  next({ bytes }, at) {
    for (let i = 0; i < this.was.length; i++) bytes[at + i] = this.was[i] = fold(this.was[i] + this.d.symbol(pick(this.models, i, 256)))
  }
}

const KINDS = { [BYTE]: Extra, [POINT10]: Point10, [GPSTIME11]: GpsTime, [RGB12]: Rgb12 }

/** A chunk's `count` points in one stream, from where the bytes stand, given to put() a block at a time. */
export function pointwiseChunk(bytes, items, count, out, put) {
  const decoder = new Decoder(bytes)
  const parts = items.map(({ type, size }) => new KINDS[type](decoder, size))
  const starts = items.map((_, i) => items.slice(0, i).reduce((n, it) => n + it.size, 0))
  const length = items.reduce((n, it) => n + it.size, 0)
  const room = Math.floor(out.bytes.length / length)
  bytes.copy(out.bytes, 0, length)
  parts.forEach((p, i) => p.first(out, starts[i]))
  decoder.open()
  let held = 1
  for (let done = 1; done < count; done++) {
    if (held === room) {
      put(out.bytes, held)
      held = 0
    }
    const at = held++ * length
    for (let i = 0; i < parts.length; i++) parts[i].next(out, at + starts[i])
  }
  put(out.bytes, held)
  if (!decoder.closed()) throw new LazDamage('its points do not end where they should')
}
