// SPDX-License-Identifier: AGPL-3.0-only
// E57 point clouds (ASTM E2807), read with no dependency. The file is pages
// (1024 bytes: 1020 of data and a CRC-32C); a header names where its XML is,
// and the XML describes each scan (data3D): its pose, and its points as a
// compressed vector at a file offset, its fields (cartesianX … or
// sphericalRange …) in a prototype. The vector's binary section holds data
// packets, each a buffer per field; the fields are bit-packed, least
// significant bit first, as floats or as integers between a minimum and a
// maximum (a scaled integer times its scale, plus its offset). Each scan's
// points come out through its pose, in metres, as the standard writes them;
// a point the scanner marked invalid is left out. Far from the origin (a
// survey's coordinates), the cloud is moved near it, and said so.

import { FAR } from './las.js'

/** Whether a file's first bytes are an E57 file's. */
export const isE57Head = (head) => head.length >= 8 && head.toString('latin1', 0, 8) === 'ASTM-E57'

// ---------------------------------------------------------------- pages

/** The one page size the standard has: another is no E57 file, and one of 5 bytes made every read a byte (AUDIT-2026-11-30 F6). */
const PAGE = 1024

/** So many bytes are read from the file at a time, whole pages: packets of a few bytes ask it nothing more. */
const BLOCK = 256 * PAGE

/** Logical bytes (the pages' data, their checksums left out) from a physical offset: { toLogical(physical), read(logical, n), size }. */
function pagedReader(src, pageSize) {
  const data = pageSize - 4
  const block = Buffer.allocUnsafe(Math.min(BLOCK, Math.max(pageSize, src.size)))
  let blockAt = -1
  let blockHas = 0
  /** The file's bytes from a place, to the block's end at most: a view, good until the next. */
  const from = (pos) => {
    const start = Math.floor(pos / BLOCK) * BLOCK
    if (start !== blockAt) {
      blockAt = start
      blockHas = 0
      while (blockHas < block.length) {
        const k = src.read(block, blockHas, block.length - blockHas, start + blockHas)
        if (!k) break
        blockHas += k
      }
    }
    return block.subarray(Math.min(pos - start, blockHas), blockHas)
  }
  const toLogical = (phys) => Math.floor(phys / pageSize) * data + (phys % pageSize)
  const read = (logical, n) => {
    // Never more than the file holds: a length from the file is not trusted with memory (AUDIT-2026-11-30 S11).
    if (!(n >= 0) || n > src.size) throw new Error('The E57 file ends before its data does.')
    const out = Buffer.allocUnsafe(n)
    let got = 0
    while (got < n) {
      const page = Math.floor((logical + got) / data)
      const inPage = (logical + got) % data
      const take = Math.min(n - got, data - inPage)
      const k = from(page * pageSize + inPage).copy(out, got, 0, take)
      if (!k) throw new Error('The E57 file ends before its data does.')
      got += k
    }
    return out
  }
  return { toLogical, read, size: src.size, left: src.size }
}

// ---------------------------------------------------------------- XML

/**
 * A small XML reader for E57's description: elements, attributes, text and CDATA. { name, attrs, children, text }.
 * CDATA, comments and processing instructions are found by their ends with indexOf, once each: one left unclosed
 * ends the reading there, where a lazy pattern scanned to the end of the text again from every one of them, so a
 * description full of unclosed <![CDATA[ took time as its length squared (AUDIT-2026-11-30 S11). A stray < is
 * skipped and what follows it read as text, as before.
 */
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const tag = /<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const spans = [
    ['<![CDATA[', ']]>', true],
    ['<!--', '-->', false],
    ['<?', '?>', false],
  ]
  let i = 0
  next: while (i < xml.length) {
    const top = stack[stack.length - 1]
    if (xml[i] !== '<') {
      const end = xml.indexOf('<', i)
      const to = end < 0 ? xml.length : end
      top.text += unescape(xml.slice(i, to))
      i = to
      continue
    }
    for (const [open, close, keep] of spans) {
      if (!xml.startsWith(open, i)) continue
      const end = xml.indexOf(close, i + open.length)
      if (end < 0) break next
      if (keep) top.text += xml.slice(i + open.length, end)
      i = end + close.length
      continue next
    }
    tag.lastIndex = i
    const m = tag.exec(xml)
    if (!m) {
      i++
      continue
    }
    i = tag.lastIndex
    if (m[1]) {
      if (stack.length > 1) stack.pop()
    } else {
      const attrs = {}
      for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3])
      const el = { name: m[2].replace(/^.*:/, ''), attrs, children: [], text: '' }
      top.children.push(el)
      if (!m[4]) stack.push(el)
    }
  }
  return root
}

const child = (el, name) => el?.children.find((c) => c.name === name) ?? null
const numOf = (el, dflt = 0) => {
  const v = Number(String(el?.text ?? '').trim())
  return el && Number.isFinite(v) ? v : dflt
}

/** A scan's pose as a 3 × 3 rotation (rows) and a translation, from its quaternion: identity when it has none. */
export function poseOf(pose) {
  const r = child(pose, 'rotation')
  const t = child(pose, 'translation')
  let [w, x, y, z] = r ? ['w', 'x', 'y', 'z'].map((k) => numOf(child(r, k), k === 'w' ? 1 : 0)) : [1, 0, 0, 0]
  const n = Math.hypot(w, x, y, z) || 1
  ;[w, x, y, z] = [w / n, x / n, y / n, z / n]
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]
  const T = t ? ['x', 'y', 'z'].map((k) => numOf(child(t, k))) : [0, 0, 0]
  return { R, T }
}

// ---------------------------------------------------------------- fields

/** A prototype's terminal fields, depth-first: the order of the packets' buffers. */
function fieldsOf(proto, path = '') {
  const out = []
  for (const c of proto.children) {
    const name = path ? `${path}.${c.name}` : c.name
    const type = c.attrs.type
    if (type === 'Structure' || type === 'Vector') out.push(...fieldsOf(c, name))
    else out.push({ name, el: c, type })
  }
  return out
}

/** How a field is packed: { kind: 'f32' | 'f64' | 'int', bits, min, scale, offset }. */
export function codecOf(f) {
  const a = f.el.attrs
  if (f.type === 'Float') return { kind: a.precision === 'single' ? 'f32' : 'f64' }
  if (f.type === 'Integer' || f.type === 'ScaledInteger') {
    const min = BigInt(a.minimum ?? '-9223372036854775808')
    const max = BigInt(a.maximum ?? '9223372036854775807')
    const range = max - min
    const bits = range <= 0n ? 0 : range.toString(2).length
    return { kind: 'int', bits, min: Number(min), scale: f.type === 'ScaledInteger' ? Number(a.scale ?? 1) : 1, offset: f.type === 'ScaledInteger' ? Number(a.offset ?? 0) : 0 }
  }
  return { kind: 'skip' }
}

/** How far one field's bytes may run ahead of the others' (a packet is at most 64 kB). */
const WAITING_MAX = 1 << 24

/** A field's values from its bytes as they arrive, packet by packet: push(buffer), then take() while ready(). */
class Unpacker {
  constructor(codec) {
    this.c = codec
    this.bytes = Buffer.alloc(0)
    this.at = 0
    this.end = 0
    this.acc = 0
    this.accBits = 0
    this.big = 0n
  }
  push(buf) {
    // A writer gives each field its share in every packet; one field's bytes piling up while another's never come
    // are let pile only so far (AUDIT-2026-11-30 S11).
    const waiting = this.end - this.at
    const need = waiting + buf.length
    if (need > WAITING_MAX) throw new Error('An E57 scan’s fields are out of step: one field’s data runs far ahead of the others.')
    // What waits is moved only as the room doubles or half of it is used: packets of a few bytes had it copied whole
    // at each (F6).
    if (this.end + buf.length > this.bytes.length) {
      const into = 2 * need > this.bytes.length ? Buffer.allocUnsafe(Math.max(1024, 2 * need)) : this.bytes
      this.bytes.copy(into, 0, this.at, this.end)
      this.bytes = into
      this.at = 0
      this.end = waiting
    }
    buf.copy(this.bytes, this.end)
    this.end += buf.length
  }
  /** A value ready to take: a whole float's bytes, or enough bits for an integer. */
  ready() {
    const c = this.c
    if (c.kind === 'f32') return this.end - this.at >= 4
    if (c.kind === 'f64') return this.end - this.at >= 8
    if (c.bits === 0) return true
    return this.accBits + 8 * (this.end - this.at) >= c.bits
  }
  take() {
    const c = this.c
    if (c.kind === 'f32') return this.bytes.readFloatLE((this.at += 4) - 4)
    if (c.kind === 'f64') return this.bytes.readDoubleLE((this.at += 8) - 8)
    if (c.bits === 0) return c.min * c.scale + c.offset
    let raw
    if (c.bits <= 45) {
      // Up to 45 bits a JavaScript number carries the buffer exactly.
      while (this.accBits < c.bits) {
        this.acc += this.bytes[this.at++] * 2 ** this.accBits
        this.accBits += 8
      }
      const span = 2 ** c.bits
      raw = this.acc % span
      this.acc = Math.floor(this.acc / span)
      this.accBits -= c.bits
    } else {
      while (this.accBits < c.bits) {
        this.big |= BigInt(this.bytes[this.at++]) << BigInt(this.accBits)
        this.accBits += 8
      }
      const mask = (1n << BigInt(c.bits)) - 1n
      raw = Number(this.big & mask)
      this.big >>= BigInt(c.bits)
      this.accBits -= c.bits
    }
    return (raw + c.min) * c.scale + c.offset
  }
}

// ---------------------------------------------------------------- reading

/** The file header: { major, minor, length, xmlOffset, xmlLength, pageSize }. */
export function e57Header(head) {
  if (!isE57Head(head) || head.length < 48) throw new Error('Not an E57 file: it does not start with ASTM-E57')
  return {
    major: head.readUInt32LE(8),
    minor: head.readUInt32LE(12),
    length: Number(head.readBigUInt64LE(16)),
    xmlOffset: Number(head.readBigUInt64LE(24)),
    xmlLength: Number(head.readBigUInt64LE(32)),
    pageSize: Number(head.readBigUInt64LE(40)),
  }
}

/** One scan's points through its pose into out (a growing array of x y z), the invalid left out. Returns how many. */
function readScan(paged, scan, push) {
  const pts = child(scan, 'points')
  if (!pts || pts.attrs.type !== 'CompressedVector') return 0
  let count = Math.floor(Number(pts.attrs.recordCount ?? 0))
  const proto = child(pts, 'prototype')
  if (!(count > 0) || !proto) return 0
  const fields = fieldsOf(proto)
  const want = (n) => fields.findIndex((f) => f.name === n)
  const cart = ['cartesianX', 'cartesianY', 'cartesianZ'].map(want)
  const sph = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map(want)
  const spherical = cart.some((i) => i < 0)
  const used = spherical ? sph : cart
  if (used.some((i) => i < 0)) throw new Error('An E57 scan has neither x, y, z nor range, azimuth, elevation for its points.')
  const invalidAt = want(spherical ? 'sphericalInvalidState' : 'cartesianInvalidState')
  // Colour and intensity, where the scan has them: each channel made 0–255 by the scan's colour limits, else its field's range.
  const colourAt = ['colorRed', 'colorGreen', 'colorBlue'].map(want)
  const readable = (i) => i >= 0 && codecOf(fields[i]).kind !== 'skip'
  const hasColour = colourAt.every(readable)
  const intensityAt = readable(want('intensity')) ? want('intensity') : -1
  const limits = child(scan, 'colorLimits')
  const rangeOf = (i, name) => {
    const lo = numOf(child(limits, `${name}Minimum`), Number(fields[i].el.attrs.minimum ?? 0))
    const hi = numOf(child(limits, `${name}Maximum`), Number(fields[i].el.attrs.maximum ?? (fields[i].type === 'Float' ? 1 : 255)))
    return [lo, hi > lo ? hi : lo + 1]
  }
  const ranges = hasColour ? colourAt.map((i, k) => rangeOf(i, ['colorRed', 'colorGreen', 'colorBlue'][k])) : null
  const extra = [...(hasColour ? colourAt : []), ...(intensityAt >= 0 ? [intensityAt] : [])]
  const take = [...new Set([...used, ...(invalidAt >= 0 ? [invalidAt] : []), ...extra])]
  const units = new Map(take.map((i) => [i, new Unpacker(codecOf(fields[i]))]))
  for (const [i, u] of units) if (u.c.kind === 'skip') throw new Error(`An E57 field ${fields[i].name} is of a type this does not read (${fields[i].type}).`)
  const { R, T } = poseOf(child(scan, 'pose'))
  // The binary section: its header, then its data packets.
  const sectionAt = paged.toLogical(Number(pts.attrs.fileOffset))
  const sh = paged.read(sectionAt, 32)
  if (sh.readUInt8(0) !== 1) throw new Error('An E57 scan’s points are not where the file says.')
  const sectionLength = Number(sh.readBigUInt64LE(8))
  // Each scan has a section of its own: many naming one had it read again for each (F6).
  paged.left -= sectionLength
  if (paged.left < 0) throw new Error('An E57 scan’s points are not where the file says.')
  const sectionEnd = sectionAt + sectionLength
  let at = paged.toLogical(Number(sh.readBigUInt64LE(16)))
  // The count held to what the section can hold (AUDIT-2026-11-30 S11): each point takes its fields' bits, and a
  // prototype whose x, y, z take none (a minimum equal to its maximum) is one point however many it names; a 4 kB
  // file made millions of points from nothing.
  const bitsOf = (u) => (u.c.kind === 'f32' ? 32 : u.c.kind === 'f64' ? 64 : u.c.bits)
  const coordBits = used.reduce((s, i) => s + bitsOf(units.get(i)), 0)
  const pointBits = take.filter((i) => !used.includes(i)).reduce((s, i) => s + bitsOf(units.get(i)), coordBits)
  count = Math.min(count, coordBits > 0 ? Math.floor((sectionLength * 8) / pointBits) : 1)
  let done = 0
  let kept = 0
  const ready = () => {
    for (const u of units.values()) if (!u.ready()) return false
    return true
  }
  while (done < count && at < sectionEnd) {
    const ph = paged.read(at, 4)
    const type = ph.readUInt8(0)
    const length = ph.readUInt16LE(2) + 1
    // The standard's packets are whole 4-byte words: a length of 1 had the file read a byte at a time (F6).
    if (length % 4 !== 0) throw new Error(`An E57 scan holds a packet of ${length} bytes: packets are whole 4-byte words. The file is damaged.`)
    if (type === 1) {
      const packet = paged.read(at, length)
      const streams = packet.readUInt16LE(4)
      let o = 6 + 2 * streams
      for (let s = 0; s < streams; s++) {
        const n = packet.readUInt16LE(6 + 2 * s)
        units.get(s)?.push(packet.subarray(o, o + n))
        o += n
      }
      while (done < count && ready()) {
        const v = used.map((i) => units.get(i).take())
        const bad = invalidAt >= 0 ? units.get(invalidAt).take() : 0
        const more = extra.map((i) => units.get(i).take())
        done++
        if (bad !== 0) continue
        let [x, y, z] = v
        if (spherical) {
          const [r, az, el] = v
          x = r * Math.cos(el) * Math.cos(az)
          y = r * Math.cos(el) * Math.sin(az)
          z = r * Math.sin(el)
        }
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
        const rgb = hasColour ? more.slice(0, 3).map((c, k) => Math.max(0, Math.min(255, Math.round(((c - ranges[k][0]) / (ranges[k][1] - ranges[k][0])) * 255)))) : null
        push(R[0] * x + R[1] * y + R[2] * z + T[0], R[3] * x + R[4] * y + R[5] * z + T[1], R[6] * x + R[7] * y + R[8] * z + T[2], rgb, intensityAt >= 0 ? more[more.length - 1] : null)
        kept++
      }
    } else if (type !== 0 && type !== 2) throw new Error(`An E57 scan holds a packet of a kind this does not know (${type}).`)
    at += length
  }
  return kept
}

/**
 * An E57 file's points, every scan through its pose, in metres: { positions, normals: null, count, format, shift }.
 * src is { size, read } (pointcloud.js sourceOf); head its first bytes.
 */
export function readE57(src, head) {
  const h = e57Header(head)
  if (h.major !== 1) throw new Error(`E57 version ${h.major}.${h.minor} is not one this reads.`)
  if (h.pageSize !== PAGE) throw new Error(`This E57 file names pages of ${h.pageSize} bytes: the standard has them of ${PAGE}. The file is damaged.`)
  const paged = pagedReader(src, h.pageSize)
  const xml = paged.read(paged.toLogical(h.xmlOffset), h.xmlLength).toString('utf8')
  const root = child(parseXml(xml), 'e57Root')
  const scans = child(root, 'data3D')?.children ?? []
  if (!scans.length) throw new Error('This E57 file holds no 3D scans (images only?).')
  let total = 0
  for (const s of scans) total += Math.max(0, Math.floor(Number(child(s, 'points')?.attrs.recordCount ?? 0)) || 0)
  // Room made at first for what the file can hold, not for what it says: a point takes a byte at least where it is
  // not all one point (readScan), and the array grows past that if need be (AUDIT-2026-11-30 S11).
  let pos = new Float32Array(Math.max(3, Math.min(total, src.size) * 3))
  // Colour and intensity while every point so far has had them (each scan may differ): dropped at the first without.
  let rgb = new Uint8Array(pos.length)
  let ins = new Float32Array(pos.length / 3)
  let n = 0
  let shift = null
  const push = (x, y, z, colour = null, intensity = null) => {
    // Far from the origin: the first point decides, by whole metres, before 32-bit floats round them.
    if (shift === null) shift = [x, y, z].some((v) => Math.abs(v) > FAR) ? [x, y, z].map((v) => Math.round(v)) : [0, 0, 0]
    if (n + 3 > pos.length) {
      const bigger = new Float32Array(Math.ceil(pos.length * 1.5) + 3)
      bigger.set(pos)
      pos = bigger
      if (rgb) {
        const b = new Uint8Array(bigger.length)
        b.set(rgb)
        rgb = b
      }
      if (ins) {
        const b = new Float32Array(bigger.length / 3)
        b.set(ins)
        ins = b
      }
    }
    if (rgb) {
      if (colour) rgb.set(colour, n)
      else rgb = null
    }
    if (ins) {
      if (intensity !== null && Number.isFinite(intensity)) ins[n / 3] = intensity
      else ins = null
    }
    pos[n++] = x - shift[0]
    pos[n++] = y - shift[1]
    pos[n++] = z - shift[2]
  }
  let read = 0
  for (const s of scans) if (readScan(paged, s, push)) read++
  const far = shift && shift.some((v) => v !== 0)
  return {
    positions: n === pos.length ? pos : pos.slice(0, n),
    normals: null,
    colors: rgb && n ? rgb.slice(0, n) : null,
    intensity: ins && n ? ins.slice(0, n / 3) : null,
    count: n / 3,
    format: `e57, ${read} scan${read === 1 ? '' : 's'}${far ? `, moved by (${shift.map((v) => -v).join(', ')}) m to near the origin` : ''}`,
    shift: far ? shift : null,
  }
}
