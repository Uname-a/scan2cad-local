// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A zip of a job's files, for "Save all as a zip": each file deflated (or
// stored, when deflating does not make it smaller), names in UTF-8. No
// dependency; files and the whole archive under 4 GB (no zip64).

import zlib from 'node:zlib'

/** CRC-32 as zip takes it: zlib's own where Node has it, else a table. */
const crc32 =
  typeof zlib.crc32 === 'function'
    ? (buf) => zlib.crc32(buf) >>> 0
    : (() => {
        const table = new Uint32Array(256).map((_, n) => {
          let c = n
          for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
          return c >>> 0
        })
        return (buf) => {
          let c = 0xffffffff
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
