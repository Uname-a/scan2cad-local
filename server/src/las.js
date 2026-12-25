// SPDX-License-Identifier: AGPL-3.0-only
// LAS point clouds (ASPRS LAS 1.0 to 1.4, every point format, 0 to 10), read
// with no dependency: a public header of fixed layout, variable-length
// records, then the points as fixed-size records, each starting with its X, Y
// and Z as 32-bit integers that the header's scale and offset make into
// coordinates. Long-range and airborne scanners write it; a survey's
// coordinates sit hundreds of kilometres from the origin, too far for the
// 32-bit floats the cloud is held in, so such a cloud is moved near the
// origin first, and said so. LAZ (LAS compressed) has the same header; its
// points are unpacked into the same records a block at a time (laz.js).
//
// The units: metres, unless the file's coordinate system (its GeoTIFF keys or
// WKT, in the variable-length records) says feet, international or US survey;
// feet are turned to metres here, so the cloud is opened in metres.

import { colourBytes } from './pointcloud.js'
import { lazRecord, readLazRecords } from './laz.js'

/** Where a point record's red, green and blue start, by point format (LAS 1.4 R15, tables 7 to 18). */
const RGB_AT = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }

const FOOT = 0.3048
const US_FOOT = 1200 / 3937
/** The shortest point record there is, format 0's (table 7): one shorter holds no point whole, and what follows X, Y, Z was read off the next (AUDIT-2026-11-30 F8). */
const SHORTEST = 20
/** Coordinates past this (m) from the origin are moved near it: a 32-bit float keeps under 1 mm out to some 8 km. */
export const FAR = 5000

/** Whether a file's first bytes are a LAS file's. */
export const isLasHead = (head) => head.length >= 4 && head.toString('latin1', 0, 4) === 'LASF'

/** The public header: { version, headerSize, dataOffset, vlrs, format, compressed, recordLength, count, scale, offset, min, max }. */
export function lasHeader(head) {
  if (!isLasHead(head) || head.length < 227) throw new Error('Not a LAS file: it does not start with LASF')
  const u8 = (o) => head.readUInt8(o)
  const u16 = (o) => head.readUInt16LE(o)
  const u32 = (o) => head.readUInt32LE(o)
  const f64 = (o) => head.readDoubleLE(o)
  const major = u8(24)
  const minor = u8(25)
  const id = u8(104)
  let count = u32(107)
  // LAS 1.4 keeps the count as 64 bits too, and the 32-bit one is 0 past four billion or for the new formats.
  if (minor >= 4 && head.length >= 255) {
    const big = Number(head.readBigUInt64LE(247))
    if (big > 0) count = big
  }
  return {
    version: `${major}.${minor}`,
    headerSize: u16(94),
    dataOffset: u32(96),
    vlrs: u32(100),
    format: id & 0x3f,
    // LASzip sets the top bits of the format id.
    compressed: (id & 0xc0) !== 0,
    recordLength: u16(105),
    count,
    scale: [f64(131), f64(139), f64(147)],
    offset: [f64(155), f64(163), f64(171)],
    max: [f64(179), f64(195), f64(211)],
    min: [f64(187), f64(203), f64(219)],
  }
}

/**
 * The linear unit the variable-length records name: 'm', 'ft' or 'usft', or null when they name none. GeoTIFF's
 * ProjLinearUnitsGeoKey (3076: 9001 metre, 9002 foot, 9003 US survey foot), else the WKT's last UNIT.
 */
export function lasUnits(head, h) {
  let at = h.headerSize
  for (let i = 0; i < h.vlrs && at + 54 <= head.length; i++) {
    const user = head.toString('latin1', at + 2, at + 18).replace(/\0.*$/s, '')
    const record = head.readUInt16LE(at + 18)
    const len = head.readUInt16LE(at + 20)
    const body = at + 54
    if (body + len > head.length) break
    if (user === 'LASF_Projection' && record === 34735 && len >= 8) {
      const keys = head.readUInt16LE(body + 6)
      for (let k = 0; k < keys && body + 8 + 8 * k + 8 <= body + len; k++) {
        const e = body + 8 + 8 * k
        if (head.readUInt16LE(e) === 3076 && head.readUInt16LE(e + 2) === 0) {
          const v = head.readUInt16LE(e + 6)
          if (v === 9001) return 'm'
          if (v === 9002) return 'ft'
          if (v === 9003) return 'usft'
        }
      }
    }
    if (user === 'LASF_Projection' && record === 2112) {
      const wkt = head.toString('latin1', body, body + len)
      const units = [...wkt.matchAll(/UNIT\s*\[\s*"([^"]+)"/gi)].map((m) => m[1].toLowerCase())
      const last = units.filter((u) => !/degree|radian|grad/.test(u)).pop()
      if (last) return /us\s*survey|foot_us|us\s*foot/.test(last) ? 'usft' : /foot|feet/.test(last) ? 'ft' : /met(er|re)/.test(last) ? 'm' : null
    }
    at = body + len
  }
  return null
}

/** How many of the points lie outside the header's box by more than its rounding; 0 where it gives none. */
function outside(pos, n, h, k, shift) {
  const wide = [0, 1, 2].map((i) => h.max[i] - h.min[i])
  if (!wide.every((w) => w >= 0) || !wide.some((w) => w > 0)) return 0
  const lo = h.min.map((v, i) => v * k - shift[i])
  const hi = h.max.map((v, i) => v * k - shift[i])
  const slack = lo.map((v, i) => 2 * Math.abs(h.scale[i]) * k + 1e-6 * Math.max(Math.abs(v), Math.abs(hi[i])))
  let out = 0
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = pos[3 * i + a]
      if (v < lo[a] - slack[a] || v > hi[a] + slack[a]) {
        out++
        break
      }
    }
  }
  return out
}

/**
 * A LAS or LAZ file's points, in metres: { positions, normals: null, count, format, shift, doubt }. src is { size, read }
 * (pointcloud.js sourceOf); head its first bytes. shift: what was taken off every point to bring a far cloud near the
 * origin, or null. doubt: what a LAZ file read all the same has against it, a sentence for the page, or null.
 */
export function readLas(src, head, { chunk = 1 << 24 } = {}) {
  const h = lasHeader(head)
  if (h.format > 10 || h.recordLength < SHORTEST) throw new Error(`LAS point format ${h.format} with ${h.recordLength}-byte records is not one this reads.`)
  const fits = Math.floor((src.size - h.dataOffset) / h.recordLength)
  // One bit of the header says the points are packed. Lost, they would be read as records, and be nonsense: LASzip's own
  // record tells, in a file too short for its points.
  if (!h.compressed && h.count > fits && lazRecord(src, h)) h.compressed = true
  const n = h.compressed ? h.count : Math.min(h.count, fits)
  if (!(n > 0)) throw new Error('This LAS file holds no points.')
  const unit = lasUnits(head, h)
  const k = unit === 'ft' ? FOOT : unit === 'usft' ? US_FOOT : 1
  // Near the origin, by whole metres: the middle of the header's box when it is far out.
  const mid = [0, 1, 2].map((i) => ((h.min[i] + h.max[i]) / 2) * k)
  const far = mid.some((v) => Math.abs(v) > FAR)
  const shift = far ? mid.map((v) => Math.round(v)) : [0, 0, 0]
  // Room for every point; of a LAZ file, whose bytes do not say how many they hold, for as many as three bytes a point
  // make (few clouds pack closer), and more as they come: never for a count the file only claims.
  let room = h.compressed ? Math.min(n, Math.max(4096, Math.ceil(src.size / 3))) : n
  let pos = new Float32Array(room * 3)
  // Every format has its intensity (16 bits) after X, Y, Z; 2, 3, 5, 7, 8 and 10 a colour too, 16 bits a channel.
  let ins = new Float32Array(room)
  const rgbAt = RGB_AT[h.format] ?? -1
  let rgb = rgbAt >= 0 && h.recordLength >= rgbAt + 6 ? new Uint16Array(room * 3) : null
  let done = 0
  const wider = (a, per) => {
    const b = new a.constructor(room * per)
    b.set(a.subarray(0, done * per))
    return b
  }
  /** The first `whole` records of buf, as the next points. */
  const take = (buf, whole) => {
    if (done + whole > room) {
      room = Math.min(n, Math.max(done + whole, Math.ceil(room * 1.5)))
      pos = wider(pos, 3)
      ins = wider(ins, 1)
      if (rgb) rgb = wider(rgb, 3)
    }
    for (let j = 0; j < whole; j++) {
      const o = j * h.recordLength
      const q = (done + j) * 3
      pos[q] = (buf.readInt32LE(o) * h.scale[0] + h.offset[0]) * k - shift[0]
      pos[q + 1] = (buf.readInt32LE(o + 4) * h.scale[1] + h.offset[1]) * k - shift[1]
      pos[q + 2] = (buf.readInt32LE(o + 8) * h.scale[2] + h.offset[2]) * k - shift[2]
      ins[done + j] = buf.readUInt16LE(o + 12)
      if (rgb) for (let a = 0; a < 3; a++) rgb[q + a] = buf.readUInt16LE(o + rgbAt + 2 * a)
    }
    done += whole
  }
  if (h.compressed) readLazRecords(src, h, take, (whole) => (done = whole))
  else {
    const per = Math.max(1, Math.floor(chunk / h.recordLength))
    const buf = Buffer.allocUnsafe(per * h.recordLength)
    while (done < n) {
      const want = Math.min(per, n - done)
      const bytes = want * h.recordLength
      let got = 0
      while (got < bytes) {
        const r = src.read(buf, got, bytes - got, h.dataOffset + done * h.recordLength + got)
        if (!r) break
        got += r
      }
      const whole = Math.floor(got / h.recordLength)
      take(buf, whole)
      if (whole < want) break
    }
  }
  // Said, for a LAZ file can break off, or have a chunk's first point changed, which moves the whole chunk and nothing
  // in the format shows.
  const cut = h.compressed && done < n ? `cut off: ${done.toLocaleString('en')} of its ${n.toLocaleString('en')} points are whole` : ''
  const out = h.compressed ? outside(pos, done, h, k, shift) : 0
  const outWords = out ? `${out.toLocaleString('en')} points outside the box its header gives: the file may be damaged` : ''
  const doubt = [cut, outWords].filter(Boolean)
  const unitWords = unit === 'ft' ? ', feet turned to metres' : unit === 'usft' ? ', US survey feet turned to metres' : ''
  return {
    positions: done === n ? pos : pos.slice(0, done * 3),
    normals: null,
    colors: rgb ? colourBytes(rgb, done, { bits: 16 }) : null,
    intensity: done === n ? ins : ins.slice(0, done),
    count: done,
    format: `${h.compressed ? 'laz' : 'las'} ${h.version}, point format ${h.format}${unitWords}${far ? `, moved by (${shift.map((v) => -v).join(', ')}) m to near the origin` : ''}${doubt.map((w) => `, ${w}`).join('')}`,
    shift: far ? shift : null,
    doubt: doubt.length ? `This LAZ file has a fault: ${doubt.join('; ')}.` : null,
  }
}
