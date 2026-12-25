// SPDX-License-Identifier: AGPL-3.0-only
// LAZ: a LAS file whose point records are compressed by LASzip. Its header is
// a LAS file's (las.js reads it); a variable-length record of its own says how
// the points are packed. Written from the LAZ specification 1.4 R1 (rapidlasso
// / OGC 24-070), with no dependency.
//
// The points lie in chunks (50,000 each, as a rule), each decoded on its own:
// its first record as it is, the rest arithmetic-coded (lazcoder.js),
// every field from the point before it (lazpoints.js). A table after the
// chunks gives their sizes. It is not needed to read a file whose chunks are
// all alike, for each ends where the next begins; it is held against them.
//
// The format has no checksum. What is read is trusted when the table's sizes,
// the header's count and each stream's own end (Decoder.closed) all agree;
// else the file is refused, or, cut off, gives the whole chunks it has. What
// that leaves: a chunk's first record, which nothing covers (las.js says how
// many points lie outside the header's box), and one changed bit in some
// thousands elsewhere, or in some tens of a layer of colours that are nearly
// random, where a change spoils a few points and the rest come out as before.
//
// LAS 1.4's point formats have their chunks in layers (lazlayers.js).

import { Bytes, Decoder, Integers, LazDamage } from './lazcoder.js'
import { BYTE, GPSTIME11, POINT10, RGB12, pointwiseChunk } from './lazpoints.js'
import { BYTE14, Layered, POINT14, RGB14 } from './lazlayers.js'

const WAY = 'Open it in CloudCompare or another point-cloud program and save it as LAS, PLY or E57, which this app reads.'
const refuse = (what) => new Error(`${what} ${WAY}`)
const damaged = (what) => new Error(`This LAZ file is damaged: ${what}. Copy it again from where it came, or, if another program opens it, save it there as LAS, PLY or E57.`)

/** What the records of each point format this reads are made of (table 14), extra bytes aside. */
const ITEMS = { 0: [POINT10], 1: [POINT10, GPSTIME11], 2: [POINT10, RGB12], 3: [POINT10, GPSTIME11, RGB12], 6: [POINT14], 7: [POINT14, RGB14] }
const SIZES = { [POINT10]: 20, [GPSTIME11]: 8, [RGB12]: 6, [POINT14]: 30, [RGB14]: 6 }

/** More variable-length records than any file has: the walk through them stops there. */
const MOST_RECORDS = 4096

/** n bytes of the file from `at`, or null where it is shorter. */
function bytesAt(src, at, n) {
  if (!(at >= 0) || at + n > src.size) return null
  const b = Buffer.alloc(n)
  for (let got = 0; got < n; ) {
    const k = src.read(b, got, n - got, at + got)
    if (!k) return null
    got += k
  }
  return b
}

/** The LASzip record's own bytes (user "laszip encoded", record 22204), or null: a LAS file has none. */
export function lazRecord(src, h) {
  let at = h.headerSize
  for (let i = 0; i < Math.min(h.vlrs, MOST_RECORDS); i++) {
    const head = bytesAt(src, at, 54)
    if (!head) return null
    const length = head.readUInt16LE(20)
    if (head.readUInt16LE(18) === 22204 && head.toString('latin1', 2, 16) === 'laszip encoded') return bytesAt(src, at + 54, length)
    at += 54 + length
  }
  return null
}

/** How a LAZ file's points are packed: { layered, chunkSize, items: [{ type, size, version }] }; what this does not read is refused by name. */
export function lazPacking(src, h) {
  const b = lazRecord(src, h)
  if (!b || b.length < 34 || b.length < 34 + 6 * b.readUInt16LE(32)) throw damaged('the record that says how its points are packed is missing or cut short')
  const compressor = b.readUInt16LE(0)
  const items = []
  for (let i = 0; i < b.readUInt16LE(32); i++) items.push({ type: b.readUInt16LE(34 + 6 * i), size: b.readUInt16LE(36 + 6 * i), version: b.readUInt16LE(38 + 6 * i) })
  if ([4, 5, 9, 10].includes(h.format)) throw refuse(`This LAZ file has point format ${h.format}, points with waveforms, which this app does not read from LAZ.`)
  if (h.format === 8) throw refuse('This LAZ file has point format 8, points with near infrared, which this app does not read from LAZ.')
  // LAS 1.4's formats are packed in layers (compressor 3), the older ones each chunk in one stream (2).
  const layered = h.format >= 6
  if (compressor !== (layered ? 3 : 2) || b.readUInt16LE(2) !== 0) throw refuse(`This LAZ file is packed in a way this app does not read (point format ${h.format}, LASzip compressor ${compressor}, coder ${b.readUInt16LE(2)}).`)
  const want = ITEMS[h.format]
  if (!want) throw refuse(`LAZ point format ${h.format} is not one this app reads.`)
  const extra = items.length === want.length + 1 && items[want.length].type === (layered ? BYTE14 : BYTE)
  const fits = (items.length === want.length || extra) && want.every((type, i) => items[i].type === type && items[i].size === SIZES[type])
  if (!fits || items.reduce((n, i) => n + i.size, 0) !== h.recordLength) throw damaged('the parts its points are packed in do not make up their point format')
  const old = items.find((i) => i.version !== (layered ? 3 : 2))
  if (old) throw refuse(`This LAZ file was packed by an old or unknown LASzip (item ${old.type} version ${old.version}), which this app does not read.`)
  return { layered, chunkSize: b.readUInt32LE(12), items }
}

/**
 * Points a file is believed to hold whatever its size, and more of them for each byte. A point costs a part of a bit
 * where it is just as foreseen, so its bytes do not bound the count, and a file of 1 MB made for it would ask for the
 * room of a billion. A scan's points take 1 to 10 bytes each.
 */
const BELIEVED = 1e7
const BELIEVED_A_BYTE = 4

/** A chunk size of either: every chunk has its own count, in the table (clause 7.1). */
const varies = (chunkSize) => chunkSize === 0xffffffff || chunkSize === 0

/**
 * Where the chunks lie: { start, end, chunks: { n, bytes, counts } | null }, bytes and counts a number a chunk. The
 * table's place stands before the chunks, or, where its writer could not go back, in the file's last 8 bytes. chunks:
 * null where the table is missing, cut off, or does not fit between the two; counts: null where they are all alike.
 */
export function chunkTable(src, h, chunkSize) {
  const start = h.dataOffset + 8
  const place = (at) => {
    const b = bytesAt(src, at, 8)
    return b ? Number(b.readBigInt64LE(0)) : NaN
  }
  let at = place(h.dataOffset)
  if (at === -1) at = place(src.size - 8)
  const none = { start, end: src.size, chunks: null }
  if (!(at > start && at + 8 <= src.size)) return none
  none.end = at
  try {
    const bytes = new Bytes(src, 1 << 16)
    bytes.span(at, src.size)
    const version = bytes.u32()
    const n = bytes.u32()
    // A chunk is its first record and four bytes at least: more of them than there is room for are not there.
    if (version !== 0 || n * (h.recordLength + 4) > at - start) return none
    const decoder = new Decoder(bytes).open()
    const numbers = new Integers(decoder, 32, 2)
    const sizes = new Uint32Array(n)
    const counts = varies(chunkSize) ? new Uint32Array(n) : null
    let count = 0
    let size = 0
    let sum = 0
    for (let i = 0; i < n; i++) {
      if (counts) counts[i] = count = numbers.read(count, 0)
      sizes[i] = size = numbers.read(size, 1)
      sum += sizes[i]
    }
    if (!decoder.closed() || sum !== at - start) return none
    return { start, end: at, chunks: { n, bytes: sizes, counts } }
  } catch (err) {
    if (err instanceof LazDamage) return none
    throw err
  }
}

/**
 * A LAZ file's point records, as a LAS file would hold them, in order: put(bytes, n) is given n of them at a time, the
 * bytes good until it returns. undo(count) says that only the first `count` stand, a chunk having broken off. Returns
 * how many were read: all the header says, or, of a file cut off, those of its whole chunks. all: of a layered file,
 * every field, and not only those this app needs (lazlayers.js).
 */
export function readLazRecords(src, h, put, undo, { block = 1 << 20, all = false } = {}) {
  const { layered, chunkSize, items } = lazPacking(src, h)
  const { start, end, chunks } = chunkTable(src, h, chunkSize)
  const n = h.count
  const said = n.toLocaleString('en')
  if (chunks) {
    // Empty ones at the end hold nothing.
    while (chunks.n && !chunks.bytes[chunks.n - 1]) chunks.n--
    const holds = chunks.counts ? chunks.counts.subarray(0, chunks.n).reduce((s, v) => s + v, 0) === n : chunks.n === Math.ceil(n / chunkSize)
    if (!holds) throw damaged(`its header says it holds ${said} points, its chunks another number`)
  } else if (varies(chunkSize)) throw damaged('the table of its chunks is missing or cannot be read, and its chunks are not alike')
  if (n > BELIEVED + BELIEVED_A_BYTE * (end - start)) throw damaged(`its header says it holds ${said} points, which its ${(end - start).toLocaleString('en')} bytes do not`)
  const bytes = new Bytes(src)
  const room = Buffer.allocUnsafe(Math.max(block, h.recordLength))
  const out = { bytes: room, view: new DataView(room.buffer, room.byteOffset, room.byteLength) }
  const layers = layered ? new Layered(src, items, out, put, { all }) : null
  let at = start
  let done = 0
  for (let c = 0; done < n; c++) {
    const count = Math.min(chunks?.counts ? chunks.counts[c] : chunkSize, n - done)
    const stop = chunks ? at + chunks.bytes[c] : end
    let ended
    try {
      if (!count) throw new LazDamage('a chunk in it is empty')
      if (layers) ended = layers.chunk(at, stop, count, chunkSize)
      else {
        bytes.span(at, stop)
        pointwiseChunk(bytes, items, count, out, put)
        ended = bytes.place
      }
      if (chunks && ended !== stop) throw new LazDamage('a chunk in it is longer than its points')
    } catch (err) {
      if (!(err instanceof LazDamage)) throw err
      undo(done)
      // No table, and the bytes ran out: a copy or a scan that broke off. Its whole chunks are good.
      if (!chunks && err.short) {
        if (done) return done
        throw damaged(`it breaks off before its first ${count.toLocaleString('en')} points are whole`)
      }
      throw damaged(`its points from number ${(done + 1).toLocaleString('en')} on do not come out as they were written (${err.message})`)
    }
    done += count
    at = ended
  }
  return done
}
