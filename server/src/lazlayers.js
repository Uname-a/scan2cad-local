// SPDX-License-Identifier: AGPL-3.0-only
// LAZ's layered chunks, for the point formats of LAS 1.4 (specification 1.4
// R1, clauses 11.7, 12 and 14): each kind of field lies in a stream of its
// own, its length written before them, so that a reader passes over what it
// does not need. This app needs the places, the intensity and the colours;
// the class, the flags, the angle, the user's byte, the source, the GPS time
// and the extra bytes are read only when asked for (all), as the tests do,
// and else stand as the chunk's first record has them.
//
// Everything is learnt four times over, once for each scanner channel. The
// colours and the extra bytes follow the points' channel with a turn of their
// own (clause 12.2: "an implementation problem"), which every writer keeps.

import { Bytes, Decoder, Integers, LazDamage, Symbols } from './lazcoder.js'
import { Colour, GpsTime, Middle, fold, pick } from './lazpoints.js'

/** The kinds of item a layered record is made of (table 12). */
export const POINT14 = 10
export const RGB14 = 11
export const BYTE14 = 14

/** The layers of a point, in the order they lie in (table 32), and those read whether asked for or not. */
const LAYERS = ['places', 'heights', 'classes', 'flags', 'intensities', 'angles', 'users', 'sources', 'times']
const NEEDED = new Set(['places', 'heights', 'intensities', 'colours'])

/** The kind of return (0 to 5) by [returns of the pulse][this one's number] (figure 26). */
const RETURN_KIND = [
  '0123453445555555',
  '1013333333333333',
  '2124444444433333',
  '3345444444444444',
  '4344544444444444',
  '5344454444444444',
  '3344445444444444',
  '4344444544444444',
  '4344444454444444',
  '5344444445444444',
  '5344444444544444',
  '5334444444455444',
  '5334444444455544',
  '5334444444445554',
  '5334444444444555',
  '5334444444444455',
].map((row) => Uint8Array.from(row))

/** What one scanner channel has learnt, begun from the last point of the channel before it. */
class Channel {
  constructor(d, from) {
    // The fields of its last point.
    this.x = from.x
    this.y = from.y
    this.z = from.z
    this.intensity = from.intensity
    this.r = from.r
    this.n = from.n
    this.flags = from.flags
    this.kind = from.kind
    this.user = from.user
    this.angle = from.angle
    this.source = from.source
    this.low = from.low
    this.high = from.high
    /** Whether that point's GPS time was another than the one before it. */
    this.timed = 0
    this.changed = []
    this.channels = new Symbols(3)
    this.numbers = []
    this.returns = []
    this.sameTime = new Symbols(13)
    this.dx = new Integers(d.places, 32, 2)
    this.dy = new Integers(d.places, 32, 22)
    this.zs = new Integers(d.heights, 32, 20)
    this.xMiddles = Array.from({ length: 12 }, () => new Middle())
    this.yMiddles = Array.from({ length: 12 }, () => new Middle())
    this.lastZ = new Int32Array(8).fill(from.z)
    this.lastIntensity = new Uint16Array(8).fill(from.intensity)
    this.intensities = new Integers(d.intensities, 16, 4)
    this.classModels = []
    this.flagModels = []
    this.userModels = []
    this.angles = new Integers(d.angles, 16, 2)
    this.sources = new Integers(d.sources, 16)
    this.times = new GpsTime(d.times, { same: false })
    this.times.low[0] = from.low
    this.times.high[0] = from.high
  }
  /** 3 for the only return of a pulse, 2 its first, 1 its last, 0 one between. */
  get place() {
    return this.r === 1 ? (this.n < 2 ? 3 : 2) : this.r >= this.n ? 1 : 0
  }
}

/** Point format 6's 30 bytes (clause 14.1). d: each layer's decoder, null for one that is empty or not wanted. */
class Point14 {
  constructor(d, wanted) {
    this.d = d
    this.wanted = wanted
    this.channels = [null, null, null, null]
  }
  first({ view }, at) {
    const returns = view.getUint8(at + 14)
    const flags = view.getUint8(at + 15)
    /** The scanner channel of the last point, 0 to 3: the colours and extra bytes follow it. */
    this.now = (flags >> 4) & 3
    this.channels[this.now] = new Channel(this.d, {
      x: view.getInt32(at, true),
      y: view.getInt32(at + 4, true),
      z: view.getInt32(at + 8, true),
      intensity: view.getUint16(at + 12, true),
      r: returns & 15,
      n: returns >> 4,
      // The class's four flags, then the direction and the edge, as the layer has them.
      flags: (flags & 15) | ((flags >> 2) & 48),
      kind: view.getUint8(at + 16),
      user: view.getUint8(at + 17),
      angle: view.getUint16(at + 18, true),
      source: view.getUint16(at + 20, true),
      low: view.getUint32(at + 22, true),
      high: view.getInt32(at + 26, true),
    })
  }
  /** A field said to have changed whose layer is empty: the two do not go together. */
  #empty(layer) {
    if (this.wanted.has(layer)) throw new LazDamage('a field in it changes with nothing to say to what')
  }
  next({ view }, at) {
    const d = this.d
    const places = d.places
    let c = this.channels[this.now]
    const changed = places.symbol(pick(c.changed, c.place * 2 + c.timed, 128))
    if (changed & 64) {
      this.now = (this.now + places.symbol(c.channels) + 1) & 3
      c = this.channels[this.now] ??= new Channel(d, c)
    }
    const timed = (changed >> 4) & 1
    c.timed = timed
    if (changed & 4) c.n = places.symbol(pick(c.numbers, c.n, 16))
    const turn = changed & 3
    if (turn === 1) c.r = (c.r + 1) & 15
    else if (turn === 2) c.r = (c.r + 15) & 15
    else if (turn === 3) c.r = timed ? places.symbol(pick(c.returns, c.r, 16)) : (c.r + places.symbol(c.sameTime) + 2) & 15
    const { n, r } = c
    const one = n === 1 ? 1 : 0
    const m = RETURN_KIND[n][r] * 2 + timed
    const mx = c.xMiddles[m]
    const x = c.dx.read(mx.value, one)
    mx.add(x)
    c.x = (c.x + x) | 0
    const my = c.yMiddles[m]
    const y = c.dy.read(my.value, Math.min(c.dx.k & ~1, 20) + one)
    my.add(y)
    c.y = (c.y + y) | 0
    if (d.heights) {
      const level = Math.min(Math.abs(n - r), 7)
      c.z = c.lastZ[level] = c.zs.read(c.lastZ[level], Math.min(((c.dx.k + c.dy.k) >> 1) & ~1, 18) + one)
    }
    const place = c.place
    if (d.classes) c.kind = d.classes.symbol(pick(c.classModels, (c.kind & 31) * 2 + (place === 3 ? 1 : 0), 256))
    if (d.flags) c.flags = d.flags.symbol(pick(c.flagModels, c.flags, 64))
    if (d.intensities) c.intensity = c.lastIntensity[place * 2 + timed] = c.intensities.read(c.lastIntensity[place * 2 + timed], place)
    if (changed & 8) {
      if (d.angles) c.angle = c.angles.read(c.angle, timed)
      else this.#empty('angles')
    }
    if (d.users) c.user = d.users.symbol(pick(c.userModels, c.user >> 2, 256))
    if (changed & 32) {
      if (d.sources) c.source = c.sources.read(c.source)
      else this.#empty('sources')
    }
    if (timed) {
      if (d.times) {
        c.times.read()
        c.low = c.times.low[c.times.now]
        c.high = c.times.high[c.times.now]
      } else this.#empty('times')
    }
    view.setInt32(at, c.x, true)
    view.setInt32(at + 4, c.y, true)
    view.setInt32(at + 8, c.z, true)
    view.setUint16(at + 12, c.intensity, true)
    view.setUint8(at + 14, (n << 4) | r)
    view.setUint8(at + 15, (c.flags & 15) | (this.now << 4) | ((c.flags & 48) << 2))
    view.setUint8(at + 16, c.kind)
    view.setUint8(at + 17, c.user)
    view.setUint16(at + 18, c.angle, true)
    view.setUint16(at + 20, c.source, true)
    view.setUint32(at + 22, c.low, true)
    view.setInt32(at + 26, c.high, true)
  }
}

/**
 * What a part beside the point keeps for each channel, and the turn it takes when that changes (clause 12.2): a channel
 * come to for the first time begins from the last value; one come back to goes by the last value of the channel left,
 * and leaves its own there, but by what it learnt itself.
 */
class ByChannel {
  constructor(make, size) {
    this.make = make
    this.size = size
    this.sets = [null, null, null, null]
    this.now = 0
  }
  first(channel, bytes, at) {
    this.now = channel
    this.sets[channel] = { was: Uint8Array.from(bytes.subarray(at, at + this.size)), models: this.make() }
  }
  /** { was, models }: the value to go by, to be written over with the new one, and the models to read with. */
  to(channel) {
    const left = this.sets[this.now]
    if (channel === this.now) return left
    this.now = channel
    if (this.sets[channel]) return { was: left.was, models: this.sets[channel].models }
    return (this.sets[channel] = { was: Uint8Array.from(left.was), models: this.make() })
  }
}

/** Colours (clause 14.2), in one layer. */
class Rgb14 {
  constructor(decoder) {
    this.by = new ByChannel(() => new Colour(decoder), 6)
    this.is = new Uint8Array(6)
  }
  first({ bytes }, at, channel) {
    this.by.first(channel, bytes, at)
  }
  next({ bytes }, at, channel) {
    const { was, models } = this.by.to(channel)
    const is = this.is
    models.read(was, is)
    for (let i = 0; i < 6; i++) bytes[at + i] = was[i] = is[i]
  }
}

/** One extra byte (clause 14.4): each has a layer of its own. */
class Byte14 {
  constructor(decoder) {
    this.d = decoder
    this.by = new ByChannel(() => new Symbols(256), 1)
  }
  first({ bytes }, at, channel) {
    this.by.first(channel, bytes, at)
  }
  next({ bytes }, at, channel) {
    const { was, models } = this.by.to(channel)
    bytes[at] = was[0] = fold(was[0] + this.d.symbol(models))
  }
}

/** Reads a file's layered chunks: chunk(start, end, count) gives its points to put() a block at a time, and returns where it ends. */
export class Layered {
  constructor(src, items, out, put, { all = false } = {}) {
    this.src = src
    this.out = out
    this.put = put
    this.all = all
    this.length = items.reduce((n, it) => n + it.size, 0)
    this.head = new Bytes(src, 1 << 16)
    /** Every layer: { name, at: where in a record its part lies, bytes: a window of its own, once it is read }. */
    this.layers = LAYERS.map((name) => ({ name, at: 0 }))
    let at = 0
    for (const { type, size } of items) {
      if (type === RGB14) this.layers.push({ name: 'colours', at })
      if (type === BYTE14) for (let i = 0; i < size; i++) this.layers.push({ name: 'extra', at: at + i })
      at += size
    }
  }
  chunk(start, end, count, usual) {
    const { src, out, head, layers, length } = this
    head.span(start, end)
    head.copy(out.bytes, 0, length)
    const points = head.u32()
    // The last chunk of a file may say what the others hold, or what it does.
    if (points !== count && points !== usual) throw new LazDamage('a chunk in it holds another number of points than it should')
    const sizes = layers.map(() => head.u32())
    const wanted = new Set(layers.map((l) => l.name).filter((name) => this.all || NEEDED.has(name)))
    const d = {}
    const others = []
    const open = []
    let at = head.place
    for (let i = 0; i < layers.length; i++) {
      const { name } = layers[i]
      const from = at
      at += sizes[i]
      let decoder = null
      // A chunk of one point has nothing after it, whatever its layers hold.
      if (sizes[i] && count > 1 && wanted.has(name)) {
        const bytes = (layers[i].bytes ??= new Bytes(src, this.all ? 1 << 16 : 1 << 18))
        bytes.span(from, at)
        open.push({ decoder: (decoder = new Decoder(bytes)), bytes, to: at })
      }
      if (i < LAYERS.length) d[name] = decoder
      else if (decoder) others.push({ part: new (name === 'colours' ? Rgb14 : Byte14)(decoder), at: layers[i].at })
    }
    if (at > end) throw new LazDamage('its bytes end too soon', { short: true })
    if (count > 1 && !d.places) throw new LazDamage('a chunk in it has no places')
    for (const o of open) o.decoder.open()
    const point = new Point14(d, wanted)
    point.first(out, 0)
    for (const o of others) o.part.first(out, o.at, point.now)
    // A part not read, or that never changes, is the first record's all through.
    const same = Buffer.from(out.bytes.subarray(0, length))
    const room = Math.floor(out.bytes.length / length)
    let held = 1
    for (let done = 1; done < count; done++) {
      if (held === room) {
        this.put(out.bytes, held)
        held = 0
      }
      const to = held++ * length
      if (length > 30) same.copy(out.bytes, to + 30, 30)
      point.next(out, to)
      for (const o of others) o.part.next(out, to + o.at, point.now)
    }
    this.put(out.bytes, held)
    for (const { decoder, bytes, to } of open) if (!decoder.closed() || bytes.place !== to) throw new LazDamage('its points do not end where they should')
    return at
  }
}
