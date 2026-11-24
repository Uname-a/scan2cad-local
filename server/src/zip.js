// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A zip of a job's files, for "Save all as a zip": each file deflated (or
// stored, when deflating does not make it smaller), names in UTF-8. No
// dependency; files and the whole archive under 4 GB (no zip64). zipFiles makes
// one in memory, for a few small files; streamZip writes one out as it reads the
// files, deflated off the service's own thread, for a part's own (PLAN BUG-5).

import fs from 'node:fs'
import zlib from 'node:zlib'
import { once } from 'node:events'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** CRC-32 as zip takes it: zlib's own where Node has it, else a table. */
const crc32 =
  typeof zlib.crc32 === 'function'
    ? (buf, value = 0) => zlib.crc32(buf, value) >>> 0
    : (() => {
        const table = new Uint32Array(256).map((_, n) => {
          let c = n
          for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
          return c >>> 0
        })
        return (buf, value = 0) => {
          let c = (value ^ 0xffffffff) >>> 0
          for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
          return (c ^ 0xffffffff) >>> 0
        }
      })()

/** A date as zip's DOS time and date (two seconds apart, from 1980). */
function dosTime(d) {
  const y = Math.max(1980, d.getFullYear())
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }
}

/** entries: [{ name, data: Buffer, mtime?: Date }] → the zip, as one Buffer. */
export function zipFiles(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const { name, data, mtime = new Date() } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const deflated = zlib.deflateRawSync(data, { level: 6 })
    const stored = deflated.length >= data.length
    const body = stored ? data : deflated
    const crc = crc32(data)
    const { time, date } = dosTime(mtime)
    if (offset + body.length > 0xffffffff || data.length > 0xffffffff) throw new Error('Too large for a zip (4 GB at most).')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // names in UTF-8
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4) // made by
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(stored ? 0 : 8, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBuf, body)
    centrals.push(central, nameBuf)
    offset += local.length + nameBuf.length + body.length
  }
  const dir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

const MOST_BYTES = 0xffffffff
const tooLarge = () => new Error('Too large for a zip (4 GB at most).')

/**
 * The size a zip of these files could reach at most, known before any byte is sent: throws where that is past what a
 * zip without zip64 holds. entries: [{ name, file, size }].
 */
export function checkZipSize(entries) {
  let total = 0
  for (const { name, size } of entries) {
    if (size > MOST_BYTES) throw tooLarge()
    // Deflate adds five bytes a block at worst, and each name is written twice with its headers.
    total += size + Math.ceil(size / 16384) * 5 + 200 + 2 * Buffer.byteLength(name, 'utf8')
  }
  if (total > MOST_BYTES || entries.length > 0xffff) throw tooLarge()
}

/**
 * A zip written to a stream as its files are read: entries: [{ name, file, mtime? }], files on disk. Each file's sizes
 * and checksum follow its bytes (a data descriptor), so nothing is held in memory but the block being deflated. Ends
 * nothing: the caller ends `out`. Rejects where a file cannot be read or `out` closes; what was written is then no zip.
 */
export async function streamZip(entries, out) {
  const centrals = []
  let offset = 0
  let closed = null
  const gone = () => (closed = new Error('The download was closed.'))
  out.once('close', gone)
  // One write at a time, waiting where the reader is slower than the disk.
  const write = async (buf) => {
    if (closed || out.destroyed) throw closed ?? gone()
    if (!out.write(buf)) await Promise.race([once(out, 'drain'), once(out, 'close')])
    if (closed) throw closed
    offset += buf.length
  }
  try {
    for (const { name, file, mtime = new Date() } of entries) {
      const nameBuf = Buffer.from(name, 'utf8')
      const { time, date } = dosTime(mtime)
      const at = offset
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0)
      local.writeUInt16LE(20, 4) // version needed
      local.writeUInt16LE(0x0808, 6) // names in UTF-8, the sizes after the bytes
      local.writeUInt16LE(8, 8)
      local.writeUInt16LE(time, 10)
      local.writeUInt16LE(date, 12)
      local.writeUInt16LE(nameBuf.length, 26)
      await write(Buffer.concat([local, nameBuf]))
      let crc = 0
      let size = 0
      let packed = 0
      const count = new Transform({
        transform(chunk, _enc, done) {
          crc = crc32(chunk, crc)
          size += chunk.length
          done(size > MOST_BYTES ? tooLarge() : null, chunk)
        },
      })
      await pipeline(fs.createReadStream(file, { highWaterMark: 256 * 1024 }), count, zlib.createDeflateRaw({ level: 6 }), async (deflated) => {
        for await (const chunk of deflated) {
          packed += chunk.length
          await write(chunk)
        }
      })
      const after = Buffer.alloc(16)
      after.writeUInt32LE(0x08074b50, 0)
      after.writeUInt32LE(crc, 4)
      after.writeUInt32LE(packed, 8)
      after.writeUInt32LE(size, 12)
      await write(after)
      if (offset > MOST_BYTES) throw tooLarge()
      const central = Buffer.alloc(46)
      central.writeUInt32LE(0x02014b50, 0)
      central.writeUInt16LE(20, 4) // made by
      central.writeUInt16LE(20, 6)
      central.writeUInt16LE(0x0808, 8)
      central.writeUInt16LE(8, 10)
      central.writeUInt16LE(time, 12)
      central.writeUInt16LE(date, 14)
      central.writeUInt32LE(crc, 16)
      central.writeUInt32LE(packed, 20)
      central.writeUInt32LE(size, 24)
      central.writeUInt16LE(nameBuf.length, 28)
      central.writeUInt32LE(at, 42)
      centrals.push(central, nameBuf)
    }
    const dir = Buffer.concat(centrals)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(dir.length, 12)
    end.writeUInt32LE(offset, 16)
    await write(Buffer.concat([dir, end]))
  } finally {
    out.off('close', gone)
  }
}
