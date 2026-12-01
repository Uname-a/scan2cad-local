// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Writers of small LAS and E57 files for the readers' tests (las.js, e57.js), each by its standard: the E57 one's files
// are checked against libE57Format too (FreeCAD's Points import), so the reader is held to the standard, not to this.

/**
 * A LAS file: { version '1.2' | '1.4', format, points [[x, y, z]], scale, offset, units 'ft' | 'usft' | 'm' | null, wktUnit,
 * colors [[r, g, b]] (16 bits a channel; formats 2, 3, 5, 7, 8, 10), intensity [i] }.
 */
export function lasFile({ version = '1.2', format = 0, points, scale = [0.001, 0.001, 0.001], offset = [0, 0, 0], units = null, wktUnit = null, colors = null, intensity = null }) {
  const lengths = { 0: 20, 1: 28, 2: 26, 3: 34, 6: 30, 7: 36 }
  const recordLength = lengths[format]
  const minor = Number(version.split('.')[1])
  const headerSize = minor >= 4 ? 375 : 227
  const vlrs = []
  if (units) {
    const code = { m: 9001, ft: 9002, usft: 9003 }[units]
    const keys = Buffer.alloc(16)
    ;[1, 1, 0, 1].forEach((v, i) => keys.writeUInt16LE(v, 2 * i))
    ;[3076, 0, 1, code].forEach((v, i) => keys.writeUInt16LE(v, 8 + 2 * i))
    vlrs.push({ record: 34735, body: keys })
  }
  if (wktUnit) vlrs.push({ record: 2112, body: Buffer.from(`PROJCS["x",GEOGCS["y",UNIT["degree",0.0174532925199433]],UNIT["${wktUnit}",0.3048]]\0`, 'latin1') })
  const vlrBytes = vlrs.reduce((n, v) => n + 54 + v.body.length, 0)
  const dataOffset = headerSize + vlrBytes
  const h = Buffer.alloc(headerSize)
  h.write('LASF', 0, 'latin1')
  h.writeUInt8(1, 24)
  h.writeUInt8(minor, 25)
  h.writeUInt16LE(headerSize, 94)
  h.writeUInt32LE(dataOffset, 96)
  h.writeUInt32LE(vlrs.length, 100)
  h.writeUInt8(format, 104)
  h.writeUInt16LE(recordLength, 105)
  h.writeUInt32LE(format >= 6 ? 0 : points.length, 107)
  scale.forEach((v, i) => h.writeDoubleLE(v, 131 + 8 * i))
  offset.forEach((v, i) => h.writeDoubleLE(v, 155 + 8 * i))
  for (let i = 0; i < 3; i++) {
    let lo = Infinity
    let hi = -Infinity
    for (const p of points) {
      lo = Math.min(lo, p[i])
      hi = Math.max(hi, p[i])
    }
    h.writeDoubleLE(hi, 179 + 16 * i)
    h.writeDoubleLE(lo, 187 + 16 * i)
  }
  if (minor >= 4) h.writeBigUInt64LE(BigInt(points.length), 247)
  const parts = [h]
  for (const v of vlrs) {
    const vh = Buffer.alloc(54)
    vh.write('LASF_Projection', 2, 'latin1')
    vh.writeUInt16LE(v.record, 18)
    vh.writeUInt16LE(v.body.length, 20)
    parts.push(vh, v.body)
  }
  const rgbAt = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }[format]
  points.forEach((p, k) => {
    const r = Buffer.alloc(recordLength)
    p.forEach((v, i) => r.writeInt32LE(Math.round((v - offset[i]) / scale[i]), 4 * i))
    if (intensity) r.writeUInt16LE(intensity[k], 12)
    if (colors && rgbAt) colors[k].forEach((v, i) => r.writeUInt16LE(v, rgbAt + 2 * i))
    parts.push(r)
  })
  return Buffer.concat(parts)
}

// ---------------------------------------------------------------- E57

const CRC32C = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return (buf) => {
    let c = 0xffffffff
    for (const b of buf) c = t[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
})()

/** Bit-packing as E57 does it, least significant bit first: values of bits each into bytes. */
function packBits(values, bits) {
  const out = []
  let acc = 0n
  let n = 0
  for (const v of values) {
    acc |= BigInt(v) << BigInt(n)
    n += bits
    while (n >= 8) {
      out.push(Number(acc & 0xffn))
      acc >>= 8n
      n -= 8
    }
  }
  if (n > 0) out.push(Number(acc & 0xffn))
  return Buffer.from(out)
}

/**
 * An E57 file: scans [{ points [[x, y, z]], invalid?: [i …], pose?: { w, x, y, z, tx, ty, tz }, as: 'scaled' | 'single' | 'double'
 * | 'spherical', colors?: [[r, g, b]] (0–255), intensity?: [i] }], at most perPacket points a packet (so a vector spans several, and pages). crcBigEndian: the
 * checksum's byte order.
 */
export function e57File({ scans, perPacket = 50, crcBigEndian = true }) {
  const PAGE = 1024
  const DATA = 1020
  const logical = [Buffer.alloc(48)]
  let at = 48
  const put = (buf) => {
    // Binary sections and packets start on 4-byte boundaries.
    const pad = (4 - (at % 4)) % 4
    if (pad) logical.push(Buffer.alloc(pad))
    at += pad
    const start = at
    logical.push(buf)
    at += buf.length
    return start
  }
  const phys = (l) => Math.floor(l / DATA) * PAGE + (l % DATA)
  const xmlScans = []
  for (const s of scans) {
    const n = s.points.length
    const fields = []
    const as = s.as ?? 'scaled'
    if (as === 'spherical') {
      const sph = s.points.map(([x, y, z]) => {
        const r = Math.hypot(x, y, z)
        return [r, Math.atan2(y, x), Math.asin(z / r)]
      })
      ;['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].forEach((name, i) => fields.push({ xml: `<${name} type="Float"/>`, data: Buffer.concat(sph.map((p) => { const b = Buffer.alloc(8); b.writeDoubleLE(p[i]); return b })), per: 8 }))
    } else {
      ;['cartesianX', 'cartesianY', 'cartesianZ'].forEach((name, i) => {
        if (as === 'scaled') {
          const scale = 0.0001
          const min = -100000000
          const max = 100000000
          const raw = s.points.map((p) => Math.round(p[i] / scale) - min)
          const bits = (max - min).toString(2).length
          fields.push({ xml: `<${name} type="ScaledInteger" minimum="${min}" maximum="${max}" scale="${scale}" offset="0"/>`, bits, raw })
        } else {
          const single = as === 'single'
          fields.push({ xml: `<${name} type="Float"${single ? ' precision="single"' : ''}/>`, data: Buffer.concat(s.points.map((p) => { const b = Buffer.alloc(single ? 4 : 8); single ? b.writeFloatLE(p[i]) : b.writeDoubleLE(p[i]); return b })), per: single ? 4 : 8 })
        }
      })
    }
    const bad = new Set(s.invalid ?? [])
    fields.push({ xml: `<${as === 'spherical' ? 'sphericalInvalidState' : 'cartesianInvalidState'} type="Integer" minimum="0" maximum="2"/>`, bits: 2, raw: s.points.map((_, i) => (bad.has(i) ? 2 : 0)) })
    if (s.colors) ['colorRed', 'colorGreen', 'colorBlue'].forEach((name, c) => fields.push({ xml: `<${name} type="Integer" minimum="0" maximum="255"/>`, bits: 8, raw: s.colors.map((rgb) => rgb[c]) }))
    if (s.intensity) fields.push({ xml: '<intensity type="Float" precision="single"/>', data: Buffer.concat(s.intensity.map((v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b })), per: 4 })
    // The packets: each a slice of every field.
    const packets = []
    for (let a = 0; a < n; a += perPacket) {
      const b = Math.min(n, a + perPacket)
      const bufs = fields.map((f) => (f.raw ? packBits(f.raw.slice(a, b), f.bits) : f.data.subarray(a * f.per, b * f.per)))
      const headLen = 6 + 2 * bufs.length
      let len = headLen + bufs.reduce((k, x) => k + x.length, 0)
      len += (4 - (len % 4)) % 4
      const p = Buffer.alloc(len)
      p.writeUInt8(1, 0)
      p.writeUInt16LE(len - 1, 2)
      p.writeUInt16LE(bufs.length, 4)
      bufs.forEach((x, i) => p.writeUInt16LE(x.length, 6 + 2 * i))
      let o = headLen
      for (const x of bufs) {
        x.copy(p, o)
        o += x.length
      }
      packets.push(p)
    }
    const sh = Buffer.alloc(32)
    const sectionAt = put(sh)
    let firstPacket = null
    for (const p of packets) {
      const where = put(p)
      firstPacket ??= where
    }
    sh.writeUInt8(1, 0)
    sh.writeBigUInt64LE(BigInt(at - sectionAt), 8)
    sh.writeBigUInt64LE(BigInt(phys(firstPacket)), 16)
    sh.writeBigUInt64LE(0n, 24)
    const pose = s.pose
      ? `<pose type="Structure"><rotation type="Structure"><w type="Float">${s.pose.w}</w><x type="Float">${s.pose.x}</x><y type="Float">${s.pose.y}</y><z type="Float">${s.pose.z}</z></rotation><translation type="Structure"><x type="Float">${s.pose.tx}</x><y type="Float">${s.pose.ty}</y><z type="Float">${s.pose.tz}</z></translation></pose>`
      : ''
    xmlScans.push(`<vectorChild type="Structure"><guid type="String"><![CDATA[{scan-${xmlScans.length}}]]></guid>${pose}<points type="CompressedVector" fileOffset="${phys(sectionAt)}" recordCount="${n}"><prototype type="Structure">${fields.map((f) => f.xml).join('')}</prototype><codecs type="Vector" allowHeterogeneousChildren="1"></codecs></points></vectorChild>`)
  }
  const xml = Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>\n<e57Root type="Structure" xmlns="http://www.astm.org/COMMIT/E57/2010-e57-v1.0"><formatName type="String"><![CDATA[ASTM E57 3D Imaging Data File]]></formatName><guid type="String"><![CDATA[{test-file}]]></guid><versionMajor type="Integer" minimum="0" maximum="255">1</versionMajor><versionMinor type="Integer" minimum="0" maximum="255">0</versionMinor><coordinateMetadata type="String"><![CDATA[]]></coordinateMetadata><data3D type="Vector" allowHeterogeneousChildren="1">${xmlScans.join('')}</data3D><images2D type="Vector" allowHeterogeneousChildren="1"></images2D></e57Root>\n`,
    'utf8',
  )
  const xmlAt = put(xml)
  const body = Buffer.concat(logical)
  const pages = Math.ceil(body.length / DATA)
  const out = Buffer.alloc(pages * PAGE)
  for (let p = 0; p < pages; p++) {
    const chunk = Buffer.alloc(DATA)
    body.copy(chunk, 0, p * DATA, Math.min(body.length, (p + 1) * DATA))
    if (p === 0) {
      chunk.write('ASTM-E57', 0, 'latin1')
      chunk.writeUInt32LE(1, 8)
      chunk.writeUInt32LE(0, 12)
      chunk.writeBigUInt64LE(BigInt(pages * PAGE), 16)
      chunk.writeBigUInt64LE(BigInt(phys(xmlAt)), 24)
      chunk.writeBigUInt64LE(BigInt(xml.length), 32)
      chunk.writeBigUInt64LE(BigInt(PAGE), 40)
    }
    chunk.copy(out, p * PAGE)
    const crc = CRC32C(chunk)
    if (crcBigEndian) out.writeUInt32BE(crc, p * PAGE + DATA)
    else out.writeUInt32LE(crc, p * PAGE + DATA)
  }
  return out
}
