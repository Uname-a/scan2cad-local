// SPDX-License-Identifier: AGPL-3.0-only
// A small LASzip compressor for the LAZ reader's tests (laz.js): a LAS file's records packed as the LAZ specification
// 1.4 R1 has them. Its arithmetic is its own; how often symbols are seen (Symbols, Bit) and the streaming middle are the
// reader's, so that the two agreeing proves only the rest: that they are the format's own is what the sample files show
// (laz.test.js).

import { Symbols, Bit } from '../src/lazcoder.js'
import { Middle } from '../src/lazpoints.js'

/** The writing half of lazcoder.js's Decoder (clauses 9 and 10). */
export class Encoder {
  constructor() {
    this.out = []
    this.base = 0
    this.length = 0xffffffff
  }
  #add(v) {
    this.base += v
    if (this.base < 2 ** 32) return
    this.base -= 2 ** 32
    let i = this.out.length - 1
    while (this.out[i] === 255) this.out[i--] = 0
    this.out[i]++
  }
  #narrow() {
    while (this.length < 2 ** 24) {
      this.out.push(Math.floor(this.base / 2 ** 24))
      this.base = (this.base % 2 ** 24) * 256
      this.length *= 256
    }
  }
  symbol(m, s) {
    const unit = this.length >>> 15
    const from = m.starts[s] * unit
    this.#add(from)
    this.length = (s === m.n - 1 ? this.length : m.starts[s + 1] * unit) - from
    this.#narrow()
    m.seen(s)
  }
  bit(m, b) {
    const part = m.share * (this.length >>> 13)
    if (b) {
      this.#add(part)
      this.length -= part
    } else this.length = part
    this.#narrow()
    m.seen(!!b)
  }
  raw(n, v) {
    if (n > 19) {
      this.raw(16, v % 65536)
      return this.raw(n - 16, Math.floor(v / 65536))
    }
    this.length >>>= n
    this.#add(v * this.length)
    this.#narrow()
  }
  close() {
    const long = this.length > 2 ** 25
    this.#add(long ? 2 ** 24 : 2 ** 23)
    this.length = long ? 2 ** 23 : 2 ** 15
    this.#narrow()
    this.out.push(0, 0)
    if (long) this.out.push(0)
    return Buffer.from(this.out)
  }
}

/** The writing half of its Integers. */
class Integers {
  constructor(encoder, bits, contexts = 1) {
    this.e = encoder
    this.bits = bits
    this.sizes = Array.from({ length: contexts }, () => null)
    this.values = []
    this.k = 0
  }
  write(guess, value, context = 0) {
    const c = this.bits === 32 ? (value - guess) | 0 : ((value - guess) << 16) >> 16
    const k = c === 0 || c === 1 ? 0 : 32 - Math.clz32(c < 0 ? -c : c - 1)
    this.k = k
    this.e.symbol((this.sizes[context] ??= new Symbols(this.bits + 1)), k)
    if (k === 0) return this.e.bit((this.values[0] ??= new Bit()), c)
    if (k === 32) return
    const v = c < 0 ? c + 2 ** k - 1 : c - 1
    const low = Math.max(0, k - 8)
    this.e.symbol((this.values[k] ??= new Symbols(1 << Math.min(k, 8))), Math.floor(v / 2 ** low))
    if (low) this.e.raw(low, v % 2 ** low)
  }
}

const several = (n, make) => Array.from({ length: n }, make)
const pick = (list, i, n) => (list[i] ??= new Symbols(n))

const KIND = [
  [15, 14, 13, 12, 11, 10, 9, 8], [14, 0, 1, 3, 6, 10, 10, 9], [13, 1, 2, 4, 7, 11, 11, 10], [12, 3, 4, 5, 8, 12, 12, 11],
  [11, 6, 7, 8, 9, 13, 13, 12], [10, 10, 11, 12, 13, 14, 14, 13], [9, 10, 11, 12, 13, 14, 15, 14], [8, 9, 10, 11, 12, 13, 14, 15],
]

function point10(e) {
  const changed = new Symbols(64)
  const models = several(4, () => [])
  const intensities = new Integers(e, 16, 4)
  const sources = new Integers(e, 16)
  const dx = new Integers(e, 32, 2)
  const dy = new Integers(e, 32, 22)
  const zs = new Integers(e, 32, 20)
  const mx = several(16, () => new Middle())
  const my = several(16, () => new Middle())
  const lastIntensity = several(16, () => 0)
  const lastZ = several(8, () => 0)
  return (was, is) => {
    const n = (is[14] >> 3) & 7
    const r = is[14] & 7
    const m = KIND[n][r]
    const intensity = is.readUInt16LE(12)
    const differs = [14, 15, 16, 17].map((i) => is[i] !== was[i])
    const source = is.readUInt16LE(18)
    e.symbol(changed, (differs[0] ? 32 : 0) | (intensity !== lastIntensity[m] ? 16 : 0) | (differs[1] ? 8 : 0) | (differs[2] ? 4 : 0) | (differs[3] ? 2 : 0) | (source !== was.readUInt16LE(18) ? 1 : 0))
    if (differs[0]) e.symbol(pick(models[0], was[14], 256), is[14])
    if (intensity !== lastIntensity[m]) intensities.write(lastIntensity[m], intensity, Math.min(m, 3))
    lastIntensity[m] = intensity
    if (differs[1]) e.symbol(pick(models[1], was[15], 256), is[15])
    if (differs[2]) e.symbol(pick(models[2], (is[14] >> 6) & 1, 256), (is[16] - was[16]) & 255)
    if (differs[3]) e.symbol(pick(models[3], was[17], 256), is[17])
    if (source !== was.readUInt16LE(18)) sources.write(was.readUInt16LE(18), source)
    const one = n === 1 ? 1 : 0
    const x = (is.readInt32LE(0) - was.readInt32LE(0)) | 0
    dx.write(mx[m].value, x, one)
    mx[m].add(x)
    const y = (is.readInt32LE(4) - was.readInt32LE(4)) | 0
    dy.write(my[m].value, y, one + Math.min(dx.k & ~1, 20))
    my[m].add(y)
    const level = Math.abs(n - r)
    const z = is.readInt32LE(8)
    zs.write(lastZ[level], z, one + Math.min(((dx.k + dy.k) >> 1) & ~1, 18))
    lastZ[level] = z
  }
}

/** GPS times; same: whether "as the last" is one of the cases (the older kind's; the layered kind says it elsewhere). */
function gpsTime(e, { same = true } = {}) {
  const one = same ? 0 : 1
  const steps = new Symbols(516 - one)
  const fresh = new Symbols(6 - one)
  const diffs = new Integers(e, 32, 9)
  const times = [0n, 0n, 0n, 0n]
  const step = [0, 0, 0, 0]
  const odd = [0, 0, 0, 0]
  let now = 0
  let newest = 0
  let begun = false
  const fits = (d) => d >= -(2n ** 31n) && d < 2n ** 31n
  return (was, is) => {
    if (!begun) times[0] = was.readBigInt64LE(0)
    begun = true
    const t = is.readBigInt64LE(0)
    const stepped = () => step[now] !== 0
    if (t === times[now]) {
      if (same) e.symbol(stepped() ? steps : fresh, stepped() ? 511 : 0)
      return
    }
    if (!fits(t - times[now])) {
      const to = [1, 2, 3].find((i) => fits(t - times[(now + i) & 3]))
      if (to) {
        e.symbol(stepped() ? steps : fresh, (stepped() ? 512 : 2) - one + to)
        now = (now + to) & 3
        // "As the last" of the time gone to: the layered kind has no word for it but a difference of nothing.
        if (t === times[now] && same) return e.symbol(stepped() ? steps : fresh, stepped() ? 511 : 0)
      } else {
        e.symbol(stepped() ? steps : fresh, (stepped() ? 512 : 2) - one)
        diffs.write(Number(times[now] >> 32n), Number(t >> 32n), 8)
        e.raw(32, Number(t & 0xffffffffn))
        now = newest = (newest + 1) & 3
        times[now] = t
        step[now] = 0
        odd[now] = 0
        return
      }
    }
    const d = Number(t - times[now])
    times[now] = t
    if (!stepped()) {
      e.symbol(fresh, 1 - one)
      diffs.write(0, d, 0)
      step[now] = d
      odd[now] = 0
      return
    }
    const times0 = Math.round(d / step[now])
    const s = Math.max(-10, Math.min(500, times0))
    e.symbol(steps, s >= 0 ? s : 500 - s)
    diffs.write(Math.imul(s, step[now]), d, s === 0 ? 7 : s === 1 ? 1 : s > 0 ? (s < 10 ? 2 : s < 500 ? 3 : 4) : s > -10 ? 5 : 6)
    if (s === 1) odd[now] = 0
    if ((s === 0 || s === 500 || s === -10) && ++odd[now] > 3) {
      step[now] = d
      odd[now] = 0
    }
  }
}

const clamp = (v) => Math.max(0, Math.min(255, v))

function rgb(e) {
  const changed = new Symbols(128)
  const models = []
  return (was, is) => {
    // Grey: green and blue as red.
    const grey = is[2] === is[0] && is[4] === is[0] && is[3] === is[1] && is[5] === is[1]
    let bits = grey ? 0 : 64
    for (let i = 0; i < (grey ? 2 : 6); i++) if (is[i] !== was[i]) bits |= 1 << i
    e.symbol(changed, bits)
    const put = (i, guess) => bits & (1 << i) && e.symbol(pick(models, i, 256), (is[i] - guess) & 255)
    put(0, was[0])
    put(1, was[1])
    if (grey) return
    for (const i of [0, 1]) {
      const red = is[i] - was[i]
      put(2 + i, clamp(was[2 + i] + red))
      put(4 + i, clamp(was[4 + i] + Math.trunc((red + is[2 + i] - was[2 + i]) / 2)))
    }
  }
}

function extra(e) {
  const models = []
  return (was, is) => {
    for (let i = 0; i < is.length; i++) e.symbol(pick(models, i, 256), (is[i] - was[i]) & 255)
  }
}

const u32 = (...v) => {
  const b = Buffer.alloc(4 * v.length)
  v.forEach((x, i) => b.writeUInt32LE(x, 4 * i))
  return b
}

/** One chunk of the older kind: its first record, then the rest in one stream. */
function pointwise(records, items) {
  const e = new Encoder()
  const write = items.map(({ type }) => ({ 0: extra, 6: point10, 7: gpsTime, 8: rgb })[type]?.(e) ?? (() => {}))
  for (let i = 1; i < records.length; i++) {
    let at = 0
    items.forEach(({ size }, k) => {
      write[k](records[i - 1].subarray(at, at + size), records[i].subarray(at, at + size))
      at += size
    })
  }
  return Buffer.concat([records[0], e.close()])
}

const KIND14 = `
0 1 2 3 4 5 3 4 4 5 5 5 5 5 5 5
1 0 1 3 3 3 3 3 3 3 3 3 3 3 3 3
2 1 2 4 4 4 4 4 4 4 4 3 3 3 3 3
3 3 4 5 4 4 4 4 4 4 4 4 4 4 4 4
4 3 4 4 5 4 4 4 4 4 4 4 4 4 4 4
5 3 4 4 4 5 4 4 4 4 4 4 4 4 4 4
3 3 4 4 4 4 5 4 4 4 4 4 4 4 4 4
4 3 4 4 4 4 4 5 4 4 4 4 4 4 4 4
4 3 4 4 4 4 4 4 5 4 4 4 4 4 4 4
5 3 4 4 4 4 4 4 4 5 4 4 4 4 4 4
5 3 4 4 4 4 4 4 4 4 5 4 4 4 4 4
5 3 3 4 4 4 4 4 4 4 4 5 5 4 4 4
5 3 3 4 4 4 4 4 4 4 4 5 5 5 4 4
5 3 3 4 4 4 4 4 4 4 4 4 5 5 5 4
5 3 3 4 4 4 4 4 4 4 4 4 4 5 5 5
5 3 3 4 4 4 4 4 4 4 4 4 4 4 5 5`.trim().split('\n').map((l) => l.split(' ').map(Number))

const flagsOf = (r) => (r[15] & 15) | ((r[15] >> 2) & 48)

/** Point format 6's part, each kind of field to the encoder of its layer; every scanner channel learns by itself. */
function point14(e, first) {
  const channel = (from) => ({
    was: from, timed: 0, changed: [], numbers: [], returns: [], classes: [], flags: [], users: [],
    channels: new Symbols(3), sameTime: new Symbols(13),
    dx: new Integers(e.places, 32, 2), dy: new Integers(e.places, 32, 22), zs: new Integers(e.heights, 32, 20),
    mx: several(12, () => new Middle()), my: several(12, () => new Middle()),
    lastZ: several(8, () => from.readInt32LE(8)), lastIntensity: several(8, () => from.readUInt16LE(12)),
    intensities: new Integers(e.intensities, 16, 4), angles: new Integers(e.angles, 16, 2), sources: new Integers(e.sources, 16),
    time: gpsTime(e.times, { same: false }), begun: from.subarray(22, 30),
  })
  const place = (r, n) => (r === 1 ? (n < 2 ? 3 : 2) : r >= n ? 1 : 0)
  let now = (first[15] >> 4) & 3
  const channels = []
  channels[now] = channel(first)
  return (is) => {
    let c = channels[now]
    const to = (is[15] >> 4) & 3
    const went = channels[to] ?? c // the point its fields are held against
    const was = went.was
    const r = is[14] & 15
    const n = is[14] >> 4
    const timed = is.compare(was, 22, 30, 22, 30) ? 1 : 0
    const turn = (r - (was[14] & 15)) & 15
    const bits = (to !== now ? 64 : 0) | (is.compare(was, 20, 22, 20, 22) ? 32 : 0) | (timed << 4) | (is.compare(was, 18, 20, 18, 20) ? 8 : 0) | (n !== was[14] >> 4 ? 4 : 0) | (turn === 0 ? 0 : turn === 1 ? 1 : turn === 15 ? 2 : 3)
    e.places.symbol(pick(c.changed, place(c.was[14] & 15, c.was[14] >> 4) * 2 + c.timed, 128), bits)
    if (to !== now) {
      e.places.symbol(c.channels, (to - now - 1) & 3)
      c = channels[to] ??= channel(c.was)
      now = to
    }
    if (bits & 4) e.places.symbol(pick(c.numbers, was[14] >> 4, 16), n)
    if ((bits & 3) === 3) {
      if (timed) e.places.symbol(pick(c.returns, was[14] & 15, 16), r)
      else e.places.symbol(c.sameTime, turn - 2)
    }
    const one = n === 1 ? 1 : 0
    const m = KIND14[n][r] * 2 + timed
    const x = (is.readInt32LE(0) - was.readInt32LE(0)) | 0
    c.dx.write(c.mx[m].value, x, one)
    c.mx[m].add(x)
    const y = (is.readInt32LE(4) - was.readInt32LE(4)) | 0
    c.dy.write(c.my[m].value, y, one + Math.min(c.dx.k & ~1, 20))
    c.my[m].add(y)
    const level = Math.min(7, Math.abs(n - r))
    c.zs.write(c.lastZ[level], is.readInt32LE(8), one + Math.min(((c.dx.k + c.dy.k) >> 1) & ~1, 18))
    c.lastZ[level] = is.readInt32LE(8)
    const at = place(r, n)
    e.classes.symbol(pick(c.classes, (was[16] & 31) * 2 + (at === 3 ? 1 : 0), 256), is[16])
    e.flags.symbol(pick(c.flags, flagsOf(was), 64), flagsOf(is))
    c.intensities.write(c.lastIntensity[at * 2 + timed], is.readUInt16LE(12), at)
    c.lastIntensity[at * 2 + timed] = is.readUInt16LE(12)
    if (bits & 8) c.angles.write(was.readUInt16LE(18), is.readUInt16LE(18), timed)
    e.users.symbol(pick(c.users, was[17] >> 2, 256), is[17])
    if (bits & 32) c.sources.write(was.readUInt16LE(20), is.readUInt16LE(20))
    if (timed) c.time(c.begun, is.subarray(22, 30))
    c.timed = timed
    c.was = is
  }
}

/** The colours or an extra byte by the points' channel: come back to one, the last value of the one left goes on (clause 12.2). */
function byChannel(make, first, channel) {
  const sets = []
  let now = channel
  sets[now] = { was: first, write: make() }
  return (is, to) => {
    let from = sets[now]
    if (to !== now) {
      if (!sets[to]) from = sets[to] = { was: from.was, write: make() }
      now = to
    }
    sets[now].write(from.was, is)
    from.was = is
  }
}

/** One chunk of the layered kind: its first record, its count, its layers' sizes, its layers; one that never differs from the first record is left out. */
function layered(records, items, { says = records.length } = {}) {
  const names = ['places', 'heights', 'classes', 'flags', 'intensities', 'angles', 'users', 'sources', 'times']
  const e = Object.fromEntries(names.map((n) => [n, new Encoder()]))
  const first = records[0]
  const channel = (r) => (r[15] >> 4) & 3
  const point = point14(e, first)
  const layers = names.map((n) => e[n])
  const differs = (from, to) => records.some((r) => r.compare(first, from, to, from, to))
  const used = [true, true, differs(16, 17), records.some((r) => flagsOf(r) !== flagsOf(first)), differs(12, 14), differs(18, 20), differs(17, 18), differs(20, 22), differs(22, 30)]
  const others = []
  let at = 0
  for (const { type, size } of items) {
    for (let i = 0; i < (type === 14 ? size : type === 11 ? 1 : 0); i++) {
      const c = new Encoder()
      const from = at + i
      const to = type === 11 ? at + size : from + 1
      layers.push(c)
      used.push(differs(from, to))
      others.push({ from, to, write: byChannel(() => (type === 11 ? rgb(c) : extra(c)), first.subarray(from, to), channel(first)) })
    }
    at += size
  }
  for (const r of records.slice(1)) {
    point(r)
    for (const o of others) o.write(r.subarray(o.from, o.to), channel(r))
  }
  const bytes = layers.map((l, i) => (used[i] ? l.close() : Buffer.alloc(0)))
  return Buffer.concat([first, u32(says, ...bytes.map((b) => b.length)), ...bytes])
}

/** The table of the chunks: [[points, bytes] …], the points only where they vary. */
export function tableOf(chunks, vary) {
  const e = new Encoder()
  const numbers = new Integers(e, 32, 2)
  let was = [0, 0]
  for (const c of chunks) {
    if (vary) numbers.write(was[0], c[0], 0)
    numbers.write(was[1], c[1], 1)
    was = c
  }
  return Buffer.concat([u32(0, chunks.length), e.close()])
}

/**
 * A LAS file (cloudfiles.js lasFile) as LAZ: chunkSize points a chunk, or chunks of the sizes given (counts); table:
 * 'front' (its place before the chunks), 'end' (in the last 8 bytes) or 'none'. change(items) may alter the record that
 * says how it is packed; says: the number of points every layered chunk says it holds, right or not.
 */
export function lazOf(las, { chunkSize = 50000, counts = null, table = 'front', compressor = las.readUInt8(104) >= 6 ? 3 : 2, change = (v) => v, says = 0 } = {}) {
  const format = las.readUInt8(104)
  const length = las.readUInt16LE(105)
  const offset = las.readUInt32LE(96)
  const headerSize = las.readUInt16LE(94)
  const items = change(itemsOf(format, length))
  const records = []
  for (let at = offset; at + length <= las.length; at += length) records.push(las.subarray(at, at + length))
  const vlr = Buffer.alloc(54 + 34 + 6 * items.length)
  vlr.write('laszip encoded', 2, 'latin1')
  vlr.writeUInt16LE(22204, 18)
  vlr.writeUInt16LE(34 + 6 * items.length, 20)
  vlr.writeUInt16LE(compressor, 54)
  vlr.writeUInt8(3, 58)
  vlr.writeUInt32LE(counts ? 0xffffffff : chunkSize, 66)
  vlr.writeBigInt64LE(-1n, 70)
  vlr.writeBigInt64LE(-1n, 78)
  vlr.writeUInt16LE(items.length, 86)
  items.forEach((it, i) => [it.type, it.size, it.version].forEach((v, k) => vlr.writeUInt16LE(v, 88 + 6 * i + 2 * k)))
  const head = Buffer.concat([las.subarray(0, offset), vlr])
  head.writeUInt32LE(offset + vlr.length, 96)
  head.writeUInt32LE(las.readUInt32LE(100) + 1, 100)
  head.writeUInt8(format | 0x80, 104)
  if (headerSize > head.length) throw new Error('a LAS file shorter than its header')
  const chunks = []
  const sizes = []
  for (let at = 0, c = 0; at < records.length; c++) {
    const n = counts ? counts[c] : chunkSize
    const some = records.slice(at, at + n)
    chunks.push(items[0].type === 10 ? layered(some, items, says ? { says } : {}) : pointwise(some, items))
    sizes.push([some.length, chunks.at(-1).length])
    at += n
  }
  const place = Buffer.alloc(8)
  const at = head.length + 8 + chunks.reduce((n, c) => n + c.length, 0)
  place.writeBigInt64LE(table === 'front' ? BigInt(at) : table === 'end' ? -1n : 0n)
  const last = Buffer.alloc(8)
  last.writeBigInt64LE(BigInt(at))
  return Buffer.concat([head, place, ...chunks, ...(table === 'none' ? [] : [tableOf(sizes, !!counts)]), ...(table === 'end' ? [last] : [])])
}

/** What a point format's records are made of, extra bytes last. */
export function itemsOf(format, length) {
  const version = format >= 6 ? 3 : 2
  const items = { 0: [6], 1: [6, 7], 2: [6, 8], 3: [6, 7, 8], 6: [10], 7: [10, 11] }[format].map((type) => ({ type, size: { 6: 20, 7: 8, 8: 6, 10: 30, 11: 6 }[type], version }))
  const more = length - items.reduce((n, i) => n + i.size, 0)
  if (more) items.push({ type: format >= 6 ? 14 : 0, size: more, version })
  return items
}
