// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

/** Logical bytes (the pages' data, their checksums left out) from a physical offset: { at(physical) → logical, read(logical, n) }. */
function pagedReader(src, pageSize) {
  const data = pageSize - 4
  const toLogical = (phys) => Math.floor(phys / pageSize) * data + (phys % pageSize)
  const read = (logical, n) => {
    const out = Buffer.allocUnsafe(n)
    let got = 0
    while (got < n) {
      const page = Math.floor((logical + got) / data)
      const inPage = (logical + got) % data
      const take = Math.min(n - got, data - inPage)
      const k = src.read(out, got, take, page * pageSize + inPage)
      if (!k) throw new Error('The E57 file ends before its data does.')
      got += k
    }
    return out
  }
  return { toLogical, read }
}

// ---------------------------------------------------------------- XML

/** A small XML reader for E57's description: elements, attributes, text and CDATA. { name, attrs, children, text }. */
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  let m
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2]) {
      if (stack.length > 1) stack.pop()
    } else if (m[3]) {
      const attrs = {}
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3])
      const el = { name: m[3].replace(/^.*:/, ''), attrs, children: [], text: '' }
      top.children.push(el)
      if (!m[5]) stack.push(el)
    } else if (m[6] !== undefined) top.text += unescape(m[6])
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

/** A field's values from its bytes as they arrive, packet by packet: push(buffer), then take() while ready(). */
class Unpacker {
  constructor(codec) {
    this.c = codec
    this.bytes = Buffer.alloc(0)
    this.at = 0
    this.acc = 0
    this.accBits = 0
    this.big = 0n
  }
  push(buf) {
    this.bytes = this.at < this.bytes.length ? Buffer.concat([this.bytes.subarray(this.at), buf]) : buf
    this.at = 0
  }
  /** A value ready to take: a whole float's bytes, or enough bits for an integer. */
  ready() {
    const c = this.c
    if (c.kind === 'f32') return this.bytes.length - this.at >= 4
    if (c.kind === 'f64') return this.bytes.length - this.at >= 8
    if (c.bits === 0) return true
    return this.accBits + 8 * (this.bytes.length - this.at) >= c.bits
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
  const count = Number(pts.attrs.recordCount ?? 0)
  const proto = child(pts, 'prototype')
  if (!count || !proto) return 0
  const fields = fieldsOf(proto)
  const want = (n) => fields.findIndex((f) => f.name === n)
  const cart = ['cartesianX', 'cartesianY', 'cartesianZ'].map(want)
  const sph = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map(want)
  const spherical = cart.some((i) => i < 0)
  const used = spherical ? sph : cart
  if (used.some((i) => i < 0)) throw new Error('An E57 scan has neither x, y, z nor range, azimuth, elevation for its points.')
  const invalidAt = want(spherical ? 'sphericalInvalidState' : 'cartesianInvalidState')
  const take = [...used, ...(invalidAt >= 0 ? [invalidAt] : [])]
  const units = new Map(take.map((i) => [i, new Unpacker(codecOf(fields[i]))]))
  for (const [i, u] of units) if (u.c.kind === 'skip') throw new Error(`An E57 field ${fields[i].name} is of a type this does not read (${fields[i].type}).`)
  const { R, T } = poseOf(child(scan, 'pose'))
  // The binary section: its header, then its data packets.
  const sectionAt = paged.toLogical(Number(pts.attrs.fileOffset))
  const sh = paged.read(sectionAt, 32)
  if (sh.readUInt8(0) !== 1) throw new Error('An E57 scan’s points are not where the file says.')
  const sectionEnd = sectionAt + Number(sh.readBigUInt64LE(8))
  let at = paged.toLogical(Number(sh.readBigUInt64LE(16)))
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
        push(R[0] * x + R[1] * y + R[2] * z + T[0], R[3] * x + R[4] * y + R[5] * z + T[1], R[6] * x + R[7] * y + R[8] * z + T[2])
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
  if (!(h.pageSize > 4)) throw new Error('This E57 file names no page size.')
  const paged = pagedReader(src, h.pageSize)
  const xml = paged.read(paged.toLogical(h.xmlOffset), h.xmlLength).toString('utf8')
  const root = child(parseXml(xml), 'e57Root')
  const scans = child(root, 'data3D')?.children ?? []
  if (!scans.length) throw new Error('This E57 file holds no 3D scans (images only?).')
  let total = 0
  for (const s of scans) total += Number(child(s, 'points')?.attrs.recordCount ?? 0)
  let pos = new Float32Array(Math.max(3, total * 3))
  let n = 0
  let shift = null
  const push = (x, y, z) => {
    // Far from the origin: the first point decides, by whole metres, before 32-bit floats round them.
    if (shift === null) shift = [x, y, z].some((v) => Math.abs(v) > FAR) ? [x, y, z].map((v) => Math.round(v)) : [0, 0, 0]
    if (n + 3 > pos.length) {
      const bigger = new Float32Array(Math.ceil(pos.length * 1.5) + 3)
      bigger.set(pos)
      pos = bigger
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
    count: n / 3,
    format: `e57, ${read} scan${read === 1 ? '' : 's'}${far ? `, moved by (${shift.map((v) => -v).join(', ')}) m to near the origin` : ''}`,
    shift: far ? shift : null,
  }
}
