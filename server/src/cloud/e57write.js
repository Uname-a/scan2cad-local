// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleaned cloud written as E57 (ASTM E2807; CLEANUP.md K22), with no
// dependency: what e57.js reads, written the other way. The file is pages of
// 1024 bytes, 1020 of data and a CRC-32C of them (big-endian, as libE57
// writes it). After a 48-byte header the points follow as one compressed
// vector: a section header, then data packets of at most 64 kB, each a
// buffer per field, the fields bit-packed least significant bit first. x, y
// and z are scaled integers of a micrometre, in metres as the standard has
// them; colour as bytes; intensity as a single float. Then the XML that
// describes it, which the header points to. The pages are written as they
// fill, so a cloud of tens of millions of points is never held twice.

import fs from 'node:fs'
import crypto from 'node:crypto'

const PAGE = 1024
const DATA = 1020

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** CRC-32C (Castagnoli) of a buffer. */
export function crc32c(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Logical bytes into checksummed pages on a file, the first page held back for the header written last. */
class PagedWriter {
  constructor(fd) {
    this.fd = fd
    this.page = Buffer.alloc(DATA)
    this.fill = 0
    this.pages = 0
    this.first = null
    this.logical = 0
  }

  /** The physical offset of a logical one. */
  static phys(l) {
    return Math.floor(l / DATA) * PAGE + (l % DATA)
  }

  write(buf) {
    let o = 0
    while (o < buf.length) {
      const take = Math.min(buf.length - o, DATA - this.fill)
      buf.copy(this.page, this.fill, o, o + take)
      this.fill += take
      o += take
      this.logical += take
      if (this.fill === DATA) this.#flush()
    }
  }

  /** Zeros up to a 4-byte boundary: sections and packets start on one. */
  align() {
    const pad = (4 - (this.logical % 4)) % 4
    if (pad) this.write(Buffer.alloc(pad))
  }

  #flush() {
    if (this.pages === 0) this.first = Buffer.from(this.page)
    else {
      const out = Buffer.alloc(PAGE)
      this.page.copy(out)
      out.writeUInt32BE(crc32c(this.page), DATA)
      fs.writeSync(this.fd, out, 0, PAGE, this.pages * PAGE)
    }
    this.pages++
    this.page.fill(0)
    this.fill = 0
  }

  /** The last page written out, then the first with the header in it; the file's length. */
  finish(header) {
    if (this.fill > 0 || this.pages === 0) this.#flush()
    const first = this.first
    header.copy(first, 0)
    const out = Buffer.alloc(PAGE)
    first.copy(out)
    out.writeUInt32BE(crc32c(first), DATA)
    fs.writeSync(this.fd, out, 0, PAGE, 0)
    return this.pages * PAGE
  }
}

/**
 * Bits packed least significant first, values of up to 32 bits: put(value) each, then drain() the whole bytes made
 * for a packet. A field's bits run on from one packet into the next, as the standard has them: the bits left over
 * wait for the next packet, and only the last, drain(true), is padded to a byte.
 */
class BitPacker {
  constructor(bits, capacity) {
    this.bits = bits
    this.out = Buffer.alloc(Math.ceil((bits * capacity) / 8) + 8)
    this.at = 0
    this.acc = 0
    this.n = 0
  }

  put(v) {
    // acc stays under 2^40: at most 7 bits left over plus 32 new.
    this.acc += v * 2 ** this.n
    this.n += this.bits
    while (this.n >= 8) {
      this.out[this.at++] = this.acc % 256
      this.acc = Math.floor(this.acc / 256)
      this.n -= 8
    }
  }

  drain(last = false) {
    if (last && this.n > 0) {
      this.out[this.at++] = this.acc % 256
      this.acc = 0
      this.n = 0
    }
    const bytes = Buffer.from(this.out.subarray(0, this.at))
    this.at = 0
    return bytes
  }
}

/** A micrometre, in metres: the coordinates' scale. */
const SCALE = 1e-6

/**
 * A cloud written as an E57 file: positions in mm (written in metres), colour and intensity where it has them. name:
 * the scan's name in the file. Returns { points, bytes }.
 */
export function writeE57(file, cloud, { name = 'scan' } = {}) {
  const n = cloud.count
  const P = cloud.positions
  // Each axis as an integer of micrometres between its extremes.
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = P[3 * i + a] / 1000
    if (v < lo[a]) lo[a] = v
    if (v > hi[a]) hi[a] = v
  }
  if (!n) for (let a = 0; a < 3; a++) lo[a] = hi[a] = 0
  const min = lo.map((v) => Math.floor(v / SCALE))
  const max = hi.map((v, a) => Math.max(min[a] + 1, Math.ceil(v / SCALE)))
  const coordBits = max.map((m, a) => (m - min[a]).toString(2).length)
  if (coordBits.some((b) => b > 32)) throw new Error('The cloud is over 4 km across: E57 as written here holds 4 km on an axis.')
  const C = cloud.colors
  const I = cloud.intensity
  const fields = [
    // A prototype's field holds a value as any node does; one left out reads as 0, which libE57Format (pye57,
    // CloudCompare) refuses outside the field's own bounds, as a cloud not round the origin has them: its minimum.
    { xml: (a) => `<cartesian${'XYZ'[a]} type="ScaledInteger" minimum="${min[a]}" maximum="${max[a]}" scale="${SCALE}" offset="0">${min[a]}</cartesian${'XYZ'[a]}>` },
  ]
  // Points a packet: as many as keep it under 64 kB.
  const pointBytes = (coordBits[0] + coordBits[1] + coordBits[2] + (C ? 24 : 0) + (I ? 32 : 0)) / 8
  const perPacket = Math.max(1, Math.floor((65536 - 64) / (pointBytes + 1)))
  const streams = 3 + (C ? 3 : 0) + (I ? 1 : 0)
  const fd = fs.openSync(file, 'w')
  try {
    const w = new PagedWriter(fd)
    w.write(Buffer.alloc(48))
    w.align()
    // The compressed vector's section: its header (32 bytes) filled in once its length is known.
    const sectionAt = w.logical
    w.write(Buffer.alloc(32))
    let firstPacket = null
    const packs = coordBits.map((bits) => new BitPacker(bits, perPacket))
    for (let a = 0; a < n || (a === 0 && !n); a += perPacket) {
      const b = Math.min(n, a + perPacket)
      const m = b - a
      for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) packs[k].put(Math.round(P[3 * i + k] / 1000 / SCALE) - min[k])
      const bufs = packs.map((p) => p.drain(b === n))
      if (C) for (let c = 0; c < 3; c++) {
        const buf = Buffer.alloc(m)
        for (let i = 0; i < m; i++) buf[i] = C[3 * (a + i) + c]
        bufs.push(buf)
      }
      if (I) {
        const buf = Buffer.alloc(4 * m)
        for (let i = 0; i < m; i++) buf.writeFloatLE(Number.isFinite(I[a + i]) ? I[a + i] : 0, 4 * i)
        bufs.push(buf)
      }
      const headLen = 6 + 2 * streams
      let len = headLen + bufs.reduce((s, x) => s + x.length, 0)
      len += (4 - (len % 4)) % 4
      const packet = Buffer.alloc(len)
      packet.writeUInt8(1, 0)
      packet.writeUInt16LE(len - 1, 2)
      packet.writeUInt16LE(streams, 4)
      bufs.forEach((x, s) => packet.writeUInt16LE(x.length, 6 + 2 * s))
      let o = headLen
      for (const x of bufs) {
        x.copy(packet, o)
        o += x.length
      }
      w.align()
      firstPacket ??= w.logical
      w.write(packet)
      if (!n) break
    }
    const sectionEnd = w.logical
    // The XML, after the points.
    const guid = () => `{${crypto.randomUUID()}}`
    const esc = (s) => String(s).replace(/]]>/g, ']]]]><![CDATA[>')
    const proto = [0, 1, 2].map((a) => fields[0].xml(a)).join('') + (C ? ['Red', 'Green', 'Blue'].map((c) => `<color${c} type="Integer" minimum="0" maximum="255"/>`).join('') : '') + (I ? '<intensity type="Float" precision="single"/>' : '')
    const bounds = `<cartesianBounds type="Structure">${['x', 'y', 'z'].map((a, k) => `<${a}Minimum type="Float">${lo[k]}</${a}Minimum><${a}Maximum type="Float">${hi[k]}</${a}Maximum>`).join('')}</cartesianBounds>`
    const limits = C ? '<colorLimits type="Structure"><colorRedMinimum type="Integer">0</colorRedMinimum><colorRedMaximum type="Integer">255</colorRedMaximum><colorGreenMinimum type="Integer">0</colorGreenMinimum><colorGreenMaximum type="Integer">255</colorGreenMaximum><colorBlueMinimum type="Integer">0</colorBlueMinimum><colorBlueMaximum type="Integer">255</colorBlueMaximum></colorLimits>' : ''
    const xml = Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>\n<e57Root type="Structure" xmlns="http://www.astm.org/COMMIT/E57/2010-e57-v1.0"><formatName type="String"><![CDATA[ASTM E57 3D Imaging Data File]]></formatName><guid type="String"><![CDATA[${guid()}]]></guid><versionMajor type="Integer">1</versionMajor><versionMinor type="Integer">0</versionMinor><e57LibraryVersion type="String"><![CDATA[Scan2CAD Local]]></e57LibraryVersion><coordinateMetadata type="String"><![CDATA[]]></coordinateMetadata><creationDateTime type="Structure"><dateTimeValue type="Float">${(Date.now() / 1000 - 315964800).toFixed(3)}</dateTimeValue><isAtomicClockReferenced type="Integer">0</isAtomicClockReferenced></creationDateTime><data3D type="Vector" allowHeterogeneousChildren="1"><vectorChild type="Structure"><guid type="String"><![CDATA[${guid()}]]></guid><name type="String"><![CDATA[${esc(name)}]]></name>${bounds}${limits}<points type="CompressedVector" fileOffset="${PagedWriter.phys(sectionAt)}" recordCount="${n}"><prototype type="Structure">${proto}</prototype><codecs type="Vector" allowHeterogeneousChildren="1"></codecs></points></vectorChild></data3D><images2D type="Vector" allowHeterogeneousChildren="1"></images2D></e57Root>\n`,
      'utf8',
    )
    w.align()
    const xmlAt = w.logical
    w.write(xml)
    // The section header, now its length is known: written into the page that holds it.
    const sh = Buffer.alloc(32)
    sh.writeUInt8(1, 0)
    sh.writeBigUInt64LE(BigInt(sectionEnd - sectionAt), 8)
    sh.writeBigUInt64LE(BigInt(PagedWriter.phys(firstPacket)), 16)
    sh.writeBigUInt64LE(0n, 24)
    const header = Buffer.alloc(48)
    header.write('ASTM-E57', 0, 'latin1')
    header.writeUInt32LE(1, 8)
    header.writeUInt32LE(0, 12)
    header.writeBigUInt64LE(BigInt(Math.ceil(w.logical / DATA) * PAGE), 16)
    header.writeBigUInt64LE(BigInt(PagedWriter.phys(xmlAt)), 24)
    header.writeBigUInt64LE(BigInt(xml.length), 32)
    header.writeBigUInt64LE(BigInt(PAGE), 40)
    // The section header lies in the first page (it starts at byte 48): written there with the file's header.
    if (sectionAt + 32 > DATA) throw new Error('The E57 section header must lie in the first page.')
    const front = Buffer.alloc(sectionAt + 32)
    header.copy(front, 0)
    sh.copy(front, sectionAt)
    const bytes = w.finish(front)
    return { points: n, bytes }
  } finally {
    fs.closeSync(fd)
  }
}
