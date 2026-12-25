// SPDX-License-Identifier: AGPL-3.0-only
// The arithmetic decoder under LAZ (LASzip) files, by the LAZ specification
// 1.4 R1 (rapidlasso / OGC 24-070), clauses 8 to 10: a stream of bytes read as
// one long fraction, the symbols' intervals narrowed as they come. Models
// learn how often each symbol is seen; an integer is stored as the difference
// from a guess, its size first (k, the bits it needs), then its value.
//
// A stream has no mark at its end and no checksum, but its writer must close
// it in one way (clause 9.5.2), so closed() holds a stream read to its last
// symbol to that. One that passes is, to the byte, what a writer makes of the
// symbols read: bytes changed in it send every symbol after them astray, and
// nearly always the end with them. No check on the stream could find the rest.

/** A file whose bytes cannot be what its writer wrote. short: they ran out, so it may be cut off. */
export class LazDamage extends Error {
  constructor(message, { short = false } = {}) {
    super(message)
    this.short = short
  }
}

/** The bytes of a source from one place to another, a window at a time. src is { size, read } (pointcloud.js sourceOf). */
export class Bytes {
  constructor(src, window = 1 << 20) {
    this.src = src
    this.buf = Buffer.allocUnsafe(window)
    this.from = 0 // where the window lies in the file, and how many bytes it holds
    this.held = 0
    this.span(0, 0)
  }
  /** From `start` up to `end`, not a byte past it. What the window holds of them is not read again: a chunk may be a few bytes. */
  span(start, end) {
    this.end = Math.min(end, this.src.size)
    if (start < this.from || start > this.from + this.held) {
      this.from = start
      this.held = 0
    }
    this.at = start - this.from
    this.stop = Math.min(this.held, this.end - this.from)
  }
  /** Where the next byte lies in the file. */
  get place() {
    return this.from + this.at
  }
  #fill() {
    const place = this.place
    const got = place < this.end ? this.src.read(this.buf, 0, Math.min(this.buf.length, this.src.size - place), place) : 0
    if (!got) throw new LazDamage('its bytes end too soon', { short: true })
    this.from = place
    this.held = got
    this.span(place, this.end)
  }
  next() {
    if (this.at >= this.stop) this.#fill()
    return this.buf[this.at++]
  }
  u32() {
    return (this.next() | (this.next() << 8) | (this.next() << 16) | (this.next() << 24)) >>> 0
  }
  /** n bytes copied to into[at…]. */
  copy(into, at, n) {
    for (let i = 0; i < n; i++) into[at + i] = this.next()
  }
}

// Clause 10.2: a symbol's share is held in 15 bits, a bit's in 13; the counts are halved past that many.
const SYMBOL_BITS = 15
const SYMBOL_MOST = 1 << SYMBOL_BITS
const BIT_BITS = 13
const BIT_MOST = 1 << BIT_BITS

/** How often each of n symbols has been seen, and where each one's share of the interval starts. */
export class Symbols {
  constructor(n) {
    this.n = n
    this.counts = new Uint16Array(n).fill(1)
    // One more than the symbols: a start no value reaches, so a search needs no end of its own.
    this.starts = new Uint32Array(n + 1)
    this.starts[n] = 0xffffffff
    // For many symbols: the one each slice of the interval begins in, so that a search looks at a few only.
    let bits = 0
    if (n > 16) for (bits = 3; n > 1 << (bits + 2); ) bits++
    this.shift = SYMBOL_BITS - bits
    this.slots = bits ? new Uint16Array((1 << bits) + 1) : null
    this.total = 0
    this.cycle = n
    this.learn()
    this.cycle = (n + 6) >> 1
    this.left = this.cycle
  }
  /** The shares made anew from the counts; the next time after five quarters as many symbols, up to a limit. */
  learn() {
    const { n, counts, starts, slots, shift } = this
    this.total += this.cycle
    if (this.total > SYMBOL_MOST) {
      this.total = 0
      for (let i = 0; i < n; i++) this.total += counts[i] = (counts[i] + 1) >> 1
    }
    const scale = Math.floor(0x80000000 / this.total)
    let sum = 0
    for (let i = 0; i < n; i++) {
      starts[i] = (scale * sum) >>> (31 - SYMBOL_BITS)
      sum += counts[i]
    }
    if (slots) {
      let i = 0
      for (let t = 0; t < slots.length - 1; t++) {
        while (starts[i + 1] <= t << shift) i++
        slots[t] = i
      }
      slots[slots.length - 1] = n - 1
    }
    this.cycle = Math.min((5 * this.cycle) >> 2, (n + 6) << 3)
    this.left = this.cycle
  }
  seen(symbol) {
    this.counts[symbol]++
    if (--this.left === 0) this.learn()
  }
}

/** The same for a single bit: how often it was 0. */
export class Bit {
  constructor() {
    this.zeros = 1
    this.total = 2
    this.share = 1 << (BIT_BITS - 1)
    this.cycle = 4
    this.left = 4
  }
  seen(bit) {
    if (!bit) this.zeros++
    if (--this.left > 0) return
    this.total += this.cycle
    if (this.total > BIT_MOST) {
      this.total = (this.total + 1) >> 1
      this.zeros = (this.zeros + 1) >> 1
      if (this.zeros === this.total) this.total++
    }
    this.share = (this.zeros * Math.floor(0x80000000 / this.total)) >>> (31 - BIT_BITS)
    this.cycle = Math.min((5 * this.cycle) >> 2, 64)
    this.left = this.cycle
  }
}

const SMALLEST = 1 << 24

/** Symbols, bits and plain numbers off a stream of bytes. */
export class Decoder {
  constructor(bytes) {
    this.bytes = bytes
    // What is left of the fraction, and how long the interval is: two unsigned 32-bit numbers, kept as such.
    this.s = new Uint32Array(2)
    this.last = 0
  }
  /** Begin a stream where the bytes stand. */
  open() {
    const b = this.bytes
    this.last = ((b.next() << 24) | (b.next() << 16) | (b.next() << 8) | b.next()) >>> 0
    this.s[0] = this.last
    this.s[1] = 0xffffffff
    return this
  }
  #widen() {
    const s = this.s
    do {
      const b = this.bytes.next()
      this.last = (this.last << 8) | b
      s[0] = (s[0] << 8) | b
      s[1] <<= 8
    } while (s[1] < SMALLEST)
  }
  symbol(m) {
    const s = this.s
    const value = s[0]
    const length = s[1]
    const unit = length >>> SYMBOL_BITS
    const v = (value / unit) | 0
    const starts = m.starts
    let lo = 0
    if (m.slots) {
      const t = v >>> m.shift
      // Past the last slot only in the few parts of the interval its rounding leaves over: the last symbol's.
      if (t >= m.slots.length - 1) lo = m.n - 1
      else {
        lo = m.slots[t]
        let hi = m.slots[t + 1] + 1
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1
          if (starts[mid] > v) hi = mid
          else lo = mid
        }
      }
    } else while (starts[lo + 1] <= v) lo++
    const from = starts[lo] * unit
    s[0] = value - from
    s[1] = (lo === m.n - 1 ? length : starts[lo + 1] * unit) - from
    if (s[1] < SMALLEST) this.#widen()
    m.seen(lo)
    return lo
  }
  bit(m) {
    const s = this.s
    const part = m.share * (s[1] >>> BIT_BITS)
    const one = s[0] >= part
    if (one) {
      s[0] -= part
      s[1] -= part
    } else s[1] = part
    if (s[1] < SMALLEST) this.#widen()
    m.seen(one)
    return one ? 1 : 0
  }
  /** n bits as they are (1 to 32); past 19 of them the lower 16 first. */
  raw(n) {
    if (n > 19) {
      const low = this.raw(16)
      return (this.raw(n - 16) * 65536 + low) >>> 0
    }
    const s = this.s
    const unit = s[1] >>> n
    const v = (s[0] / unit) >>> 0
    // The interval's rounding leaves a little over, which no writer uses.
    if (v >>> n) throw new LazDamage('a number in it is out of its range')
    s[0] -= v * unit
    s[1] = unit
    if (unit < SMALLEST) this.#widen()
    return v
  }
  /** Whether the stream, its last symbol read, ends as clause 9.5.2 has a writer end one. */
  closed() {
    const [value, length] = this.s
    if (length > 2 * SMALLEST) return (this.last & 0xffffff) === 0 && value > 0 && value <= SMALLEST
    const half = SMALLEST / 2
    return (this.last & 0xffff) === 0 && value > half - 0x10000 && value <= half
  }
}

/** Integers of 16 or 32 bits, each by its difference from a guess (clause 10.5). `contexts` sets of models share the values' own. */
export class Integers {
  constructor(decoder, bits, contexts = 1) {
    this.d = decoder
    this.bits = bits
    // Made when first used, as they begin all alike: a chunk seldom needs more than a few.
    this.sizes = new Array(contexts).fill(null)
    this.values = new Array(bits + 1).fill(null)
    /** The bits the last difference needed. */
    this.k = 0
  }
  #difference(context) {
    const d = this.d
    const k = d.symbol((this.sizes[context] ??= new Symbols(this.bits + 1)))
    this.k = k
    if (k === 0) return d.bit((this.values[0] ??= new Bit()))
    if (k === 32) return -0x80000000
    let c = d.symbol((this.values[k] ??= new Symbols(1 << Math.min(k, 8))))
    if (k > 8) {
      const low = k - 8
      c = c * (1 << low) + d.raw(low)
    }
    const half = 1 << (k - 1)
    return c >= half ? c + 1 : c - (2 * half - 1)
  }
  /** The next number, signed for 32 bits, 0 to 65535 for 16. */
  read(guess, context = 0) {
    const v = guess + this.#difference(context)
    return this.bits === 32 ? v | 0 : v & 0xffff
  }
}
