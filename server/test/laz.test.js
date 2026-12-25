// SPDX-License-Identifier: AGPL-3.0-only
// LAZ point clouds (laz.js, lazpoints.js, lazlayers.js, lazcoder.js): records packed by the tests' own compressor (lazfile.js) come out byte for
// byte; a real LASzip's file does too, where the sample lies in testdata; what cannot be read is refused by name; and
// a damaged or cut-off file never gives wrong points in silence, takes room for what it only claims, or hangs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPointCloud } from '../src/pointcloud.js'
import { lasHeader, readLas } from '../src/las.js'
import { readLazRecords } from '../src/laz.js'
import { lookView, readLook } from '../src/look.js'
import { Bytes, Decoder, LazDamage } from '../src/lazcoder.js'
import { lasFile } from './cloudfiles.js'
import { Encoder, lazOf, tableOf } from './lazfile.js'

const sourceOf = (b) => ({ size: b.length, read: (into, at, len, pos) => (pos >= b.length ? 0 : b.copy(into, at, pos, Math.min(b.length, pos + len))) })

/** The records a LAZ file holds, as a LAS file would have them. */
function unpack(laz, options) {
  const h = lasHeader(laz)
  const parts = []
  readLazRecords(sourceOf(laz), h, (bytes, count) => {
    parts.push(Buffer.from(bytes.subarray(0, count * h.recordLength)))
  }, (whole) => {
    parts.splice(0, parts.length, Buffer.concat(parts).subarray(0, whole * h.recordLength))
  }, options)
  return Buffer.concat(parts)
}

/** Numbers that look random and are the same each time. */
function dice(seed) {
  let s = seed
  return (n) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return Math.floor((s / 2 ** 32) * n)
  }
}

const LENGTH = { 0: 20, 1: 28, 2: 26, 3: 34, 6: 30, 7: 36 }

/**
 * A LAS file of n records with values of every kind a scanner writes and many it does not: steady runs and jumps from one
 * end of the range to the other, every pairing of return numbers, GPS times that stand, step, step back, skip and come
 * from several flight lines at once, colours grey, near one another and anywhere; for LAS 1.4's formats, scanner channels
 * that take turns. still: which fields never change.
 */
function wildLas(format, n, { extra = 0, seed = 1, still = [] } = {}) {
  const roll = dice(seed)
  const length = LENGTH[format] + extra
  const layered = format >= 6
  const las = lasFile({ version: layered ? '1.4' : '1.2', format, points: Array.from({ length: n }, () => [0, 0, 0]) })
  const records = Buffer.alloc(n * length)
  const times = [100000.5, 512345.25, 9e8, -3]
  let line = 0
  let step = 1e-5
  for (let i = 0; i < n; i++) {
    const r = records.subarray(i * length, (i + 1) * length)
    const was = i ? records.subarray((i - 1) * length, i * length) : null
    if (was && roll(10) < 9) was.copy(r)
    const near = (o, w) => r.writeInt32LE((r.readInt32LE(o) + roll(w) - (w >> 2)) | 0, o)
    const far = roll(60) === 0
    for (const o of [0, 4, 8]) {
      if (far) r.writeInt32LE([-0x80000000, 0x7fffffff, 0, 1, -1, roll(2 ** 32) | 0][roll(6)], o)
      else if (roll(5)) near(o, [2, 40, 3000, 2e6][roll(4)])
    }
    if (roll(3) === 0) r.writeUInt16LE(roll(20) ? (r.readUInt16LE(12) + roll(50)) & 65535 : roll(65536), 12)
    for (const o of layered ? [14, 15, 16, 17, 18] : [14, 15, 16, 17]) if (roll(8) === 0) r[o] = roll(256)
    if (roll(20) === 0) r.writeUInt16LE(roll(3) ? roll(65536) : [0, 65535][roll(2)], layered ? 20 : 18)
    if (layered || format & 1) {
      if (roll(200) === 0) step = [1e-5, 2.5e-6, 0.003][roll(3)]
      if (roll(12) === 0) line = roll(4)
      const how = roll(40)
      times[line] += how < 8 ? 0 : how < 28 ? step : how < 31 ? step * roll(30) : how < 33 ? step * roll(900) : how < 35 ? -step * roll(25) : how === 35 ? roll(1e6) : how === 36 ? step / 1000 : step * (1 + roll(100) / 1e4)
      r.writeDoubleLE(times[line], layered ? 22 : 20)
    }
    const at = { 2: 20, 3: 28, 7: 30 }[format]
    if (at) {
      const how = roll(8)
      if (how < 2) for (const o of [0, 2, 4]) r.writeUInt16LE([0, 257 * roll(256), roll(65536)][how ? 1 : roll(3)], at + o)
      if (how === 2) for (const o of [0, 1, 2, 3, 4, 5]) r[at + o] = roll(256)
      if (how === 3) for (const o of [0, 2, 4]) r[at + o] = (r[at + o] + roll(9)) & 255
      if (how === 4) r.copy(r, at + 2, at, at + 2) && r.copy(r, at + 4, at, at + 2)
      if (how === 5) for (const o of [1, 3, 5]) r[at + o] = [0, 255][roll(2)]
    }
    for (let o = LENGTH[format]; o < length; o++) if (roll(4) === 0) r[o] = roll(256)
    if (i) for (const [from, to] of still) records.copy(r, from, from, to)
  }
  const head = Buffer.from(las.subarray(0, las.readUInt32LE(96)))
  head.writeUInt16LE(length, 105)
  return Buffer.concat([head, records])
}
const recordsOf = (las) => las.subarray(las.readUInt32LE(96))

const grid = (n = 1000) => Array.from({ length: n }, (_, i) => [(i % 10) * 1.5 + 0.123, (Math.floor(i / 10) % 10) * 2.25 - 3.5, Math.floor(i / 100) * 0.75 + 10])

/** A cloud read from bytes written to a file of that name. */
function read(name, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laz-'))
  try {
    fs.writeFileSync(path.join(dir, name), bytes)
    return readPointCloud(path.join(dir, name))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('point formats 0 to 3, with extra bytes and without: every record byte for byte, over several chunks', () => {
  for (const format of [0, 1, 2, 3]) {
    for (const extra of [0, 1, 5]) {
      const las = wildLas(format, 4000, { extra, seed: 7 + format * 10 + extra })
      const laz = lazOf(las, { chunkSize: 1500 })
      assert.ok(unpack(laz).equals(recordsOf(las)), `format ${format}, ${extra} extra bytes`)
      // The records handed over a few at a time are the same.
      assert.ok(unpack(laz, { block: 1000 }).equals(recordsOf(las)))
    }
  }
})

test("LAS 1.4's formats 6 and 7, in layers: every record byte for byte, and what the app needs without the rest", () => {
  for (const format of [6, 7]) {
    for (const extra of [0, 3]) {
      const las = wildLas(format, 4000, { extra, seed: 70 + format + extra })
      const length = LENGTH[format] + extra
      const laz = lazOf(las, { chunkSize: 1500 })
      const whole = recordsOf(las)
      const name = `format ${format}, ${extra} extra bytes`
      assert.ok(unpack(laz, { all: true }).equals(whole), name)
      assert.ok(unpack(laz, { all: true, block: 1000 }).equals(whole), name)
      // Without the class, the flags, the angle, the user's byte, the source, the time and the extra bytes.
      const part = unpack(laz)
      for (let i = 0; i < 4000; i++) for (const [from, to] of [[0, 15], ...(format === 7 ? [[30, 36]] : [])]) assert.equal(part.compare(whole, i * length + from, i * length + to, i * length + from, i * length + to), 0, `${name}, point ${i}`)
    }
  }
})

test('layers left out where nothing changes in them, chunks unlike, of one point, and the table at the end', () => {
  const same = (las, options) => assert.ok(unpack(lazOf(las, options), { all: true }).equals(recordsOf(las)), JSON.stringify(options))
  const las = wildLas(7, 1000, { extra: 2, seed: 41 })
  for (const table of ['front', 'end', 'none']) for (const chunkSize of [50000, 1000, 999, 100, 1]) same(las, { table, chunkSize })
  same(las, { counts: [1, 499, 2, 498] })
  // The last chunk saying what the others hold, as some writers have it.
  same(las, { chunkSize: 300, says: 300 })
  assert.throws(() => unpack(lazOf(las, { chunkSize: 300, says: 299 })), /damaged.*another number of points/)
  for (const still of [[12, 14], [15, 16], [16, 17], [17, 18], [18, 20], [20, 22], [22, 30], [30, 36], [36, 37], [12, 38]]) same(wildLas(7, 700, { extra: 2, seed: 42, still: [still] }), { chunkSize: 300 })
})

test('the coder alone: numbers as they are, of any width, and a stream held to its end', () => {
  const e = new Encoder()
  const roll = dice(3)
  const put = Array.from({ length: 3000 }, () => 1 + roll(32)).map((bits) => [bits, Math.floor((roll(2 ** 31) / 2 ** 31) * 2 ** bits)])
  for (const [bits, v] of put) e.raw(bits, v)
  const b = e.close()
  const bytes = new Bytes(sourceOf(b), 64)
  bytes.span(0, b.length)
  const d = new Decoder(bytes).open()
  for (const [bits, v] of put) assert.equal(d.raw(bits), v)
  assert.ok(d.closed())
  assert.equal(bytes.place, b.length)
  assert.throws(() => { for (;;) d.raw(8) }, (err) => err instanceof LazDamage && err.short)
})

test('the table of the chunks before them, at the end of the file, or missing; one chunk, one point a chunk, chunks unlike', () => {
  const las = wildLas(3, 1000, { extra: 2, seed: 4 })
  const same = (options) => assert.ok(unpack(lazOf(las, options)).equals(recordsOf(las)), JSON.stringify(options))
  for (const table of ['front', 'end', 'none']) for (const chunkSize of [50000, 1000, 999, 100, 1]) same({ table, chunkSize })
  same({ counts: [1, 499, 2, 498] })
  same({ counts: [1, 499, 2, 498], table: 'end' })
  assert.throws(() => unpack(lazOf(las, { counts: [500, 500], table: 'none' })), /damaged: the table of its chunks is missing/)
})

test('a LAZ is the cloud its LAS is: units, moved near the origin, intensity, colours', () => {
  const points = grid().map(([x, y, z]) => [x + 512345.678, y + 4123456.789, z + 250])
  const las = lasFile({ format: 2, points, offset: [512000, 4123000, 0], units: 'usft', colors: points.map((_, i) => [i * 60, 65535 - i, 300]), intensity: points.map((_, i) => i * 3) })
  const a = read('a.las', las)
  const b = read('a.laz', lazOf(las, { chunkSize: 300 }))
  assert.equal(b.count, 1000)
  for (const k of ['positions', 'colors', 'intensity', 'shift']) assert.deepEqual(b[k], a[k], k)
  assert.equal(b.format, a.format.replace(/^las/, 'laz'))
  assert.match(b.format, /^laz 1\.2, point format 2, US survey feet turned to metres, moved by \(.*\) m to near the origin$/)
})

// SCANLOCAL_TESTDATA: where testdata lies when it is not beside this checkout (a worktree has none).
const DATA = path.join(process.env.SCANLOCAL_TESTDATA ?? fileURLToPath(new URL('../../testdata/', import.meta.url)), 'laz-sample')
const sample = (name) => (fs.existsSync(path.join(DATA, name)) ? fs.readFileSync(path.join(DATA, name)) : null)

test("a real LASzip's file against the same points as LAS", { skip: sample('simple.laz') && sample('simple.las') ? false : 'testdata/laz-sample is not here' }, () => {
  const las = sample('simple.las')
  assert.ok(unpack(sample('simple.laz')).equals(recordsOf(las)))
  const a = readPointCloud(path.join(DATA, 'simple.las'))
  const b = readPointCloud(path.join(DATA, 'simple.laz'))
  assert.equal(b.count, 1065)
  for (const k of ['positions', 'colors', 'intensity', 'shift']) assert.deepEqual(b[k], a[k], k)
})

test("a real layered file (COPC, LAS 1.4) against the same points as LAS, in their other order", { skip: sample('simple.copc.laz') && sample('simple.las') ? false : 'testdata/laz-sample is not here' }, () => {
  const las = sample('simple.las')
  const copc = sample('simple.copc.laz')
  /** Every field both formats hold, by the place and time of the point. */
  const fields = (file, records, at) => {
    const h = lasHeader(file)
    const out = []
    for (let o = 0; o < records.length; o += h.recordLength) {
      const r = records.subarray(o, o + h.recordLength)
      const xyz = [0, 1, 2].map((i) => (r.readInt32LE(4 * i) * h.scale[i] + h.offset[i]).toFixed(3))
      out.push([...xyz, r.readDoubleLE(at.time), r.readUInt16LE(12), ...at.rest(r), r.readUInt16LE(at.source), ...[0, 2, 4].map((i) => r.readUInt16LE(at.colour + i))].join(' '))
    }
    return out.sort()
  }
  // Returns, direction, edge, class, its flags, user data; the angle in whole degrees, which LAS 1.4 has in steps of 0.006.
  const old = fields(las, recordsOf(las), { time: 20, source: 18, colour: 28, rest: (r) => [r[14] & 7, (r[14] >> 3) & 7, (r[14] >> 6) & 1, r[14] >> 7, r[15] & 31, r[15] >> 5, r[17], r.readInt8(16)] })
  const is = fields(copc, unpack(copc, { all: true }), { time: 22, source: 20, colour: 30, rest: (r) => [r[14] & 15, r[14] >> 4, (r[15] >> 6) & 1, r[15] >> 7, r[16], r[15] & 63, r[17], Math.round(r.readInt16LE(18) * 0.006)] })
  assert.deepEqual(is, old)
  const cloud = readPointCloud(path.join(DATA, 'simple.copc.laz'))
  assert.equal(cloud.count, 1065)
  assert.match(cloud.format, /^laz 1\.4, point format 7, US survey feet turned to metres, moved by \(-194250, -259452, -151\) m to near the origin$/)
})

test('what cannot be read is refused by name, with a way round', () => {
  const las = lasFile({ format: 0, points: grid() })
  const way = /save it (as LAS, PLY or E57, which this app reads|there as LAS, PLY or E57)/
  const refused = (laz, why) => {
    assert.throws(() => read('a.laz', laz), way)
    assert.throws(() => read('a.laz', laz), why)
  }
  const like = (format, options) => {
    const b = lazOf(las, options)
    b.writeUInt8(format | 0x80, 104)
    return b
  }
  for (const format of [4, 5, 9, 10]) refused(like(format), new RegExp(`point format ${format}, points with waveforms`))
  refused(like(8), /point format 8, points with near infrared/)
  // The older formats in layers, LAS 1.4's in one stream, neither of which there is.
  refused(like(0, { compressor: 3 }), /point format 0, LASzip compressor 3/)
  refused(like(6), /point format 6, LASzip compressor 2/)
  refused(lazOf(lasFile({ version: '1.4', format: 6, points: grid() }), { change: (items) => items.map((i) => ({ ...i, version: 4 })) }), /old or unknown LASzip \(item 10 version 4\)/)
  refused(like(0, { compressor: 1 }), /LASzip compressor 1/)
  refused(like(0, { change: (items) => items.map((i) => ({ ...i, version: 1 })) }), /old or unknown LASzip \(item 6 version 1\)/)
  refused(like(0, { change: (items) => [...items, { type: 9, size: 29, version: 1 }] }), /do not make up their point format/)
  refused(like(2), /do not make up their point format/)
  // No LASzip record at all.
  const bare = Buffer.from(las)
  bare.writeUInt8(0x80, 104)
  refused(bare, /record that says how its points are packed is missing/)
})

/** Read through a source that says how much was asked of it. */
function measured(buf) {
  const src = { ...sourceOf(buf), asked: 0 }
  const plain = src.read
  src.read = (into, at, len, pos) => (src.asked++, plain(into, at, len, pos))
  return src
}
const cloudOf = (laz) => readLas(sourceOf(laz), laz.subarray(0, 65536))

test('a file cut off gives its whole chunks and says so; before the first is whole it is refused', () => {
  const las = wildLas(1, 3000, { seed: 21 })
  const laz = lazOf(las, { chunkSize: 1000 })
  const start = laz.readUInt32LE(96) + 8
  const end = Number(laz.readBigInt64LE(start - 8))
  const part = laz.subarray(0, start + Math.floor((end - start) * 0.8))
  assert.ok(unpack(part).equals(recordsOf(las).subarray(0, 2000 * 28)))
  const cloud = cloudOf(part)
  assert.equal(cloud.count, 2000)
  assert.equal(cloud.positions.length, 6000)
  assert.match(cloud.format, /cut off: 2,000 of its 3,000 points are whole/)
  assert.throws(() => cloudOf(laz.subarray(0, start + 5000)), /damaged: it breaks off before its first 1,000 points are whole/)
  // Cut inside the table: every chunk is there.
  assert.ok(unpack(laz.subarray(0, end + 6)).equals(recordsOf(las)))
})

// All but one changed bit in some thousands, or some tens of a layer of colours: a stream that still ends as it should
// is one a writer could have written. A bit changed in a layer that is not read changes nothing.
test('bytes changed anywhere are found: refused, or the points are the ones written', () => {
  const unseen = { places: 0, colours: 0 }
  for (const [format, table] of [[3, 'front'], [3, 'none'], [7, 'front'], [7, 'none']]) {
    const las = wildLas(format, 1200, { extra: 1, seed: 33 })
    const size = 400 * (LENGTH[format] + 1)
    const chunk = (b, c) => b.subarray(c * size, (c + 1) * size)
    const laz = lazOf(las, { chunkSize: 400, table })
    const good = unpack(laz)
    const start = laz.readUInt32LE(96) + 8
    const roll = dice(5)
    let refused = 0
    let short = 0
    let first = 0
    for (let i = 0; i < 200; i++) {
      const bad = Buffer.from(laz)
      const at = start + roll(laz.length - start)
      bad[at] ^= 1 << roll(8)
      let got
      try {
        got = unpack(bad)
      } catch (err) {
        assert.match(err.message, /LAZ file is damaged/)
        refused++
        continue
      }
      // Read all the same: whole chunks as written (a table changed, or bytes the last chunk ran out of) ...
      if (good.subarray(0, got.length).equals(got)) {
        short++
        continue
      }
      // ... or a chunk whose first record, which nothing in the format covers, was the one changed.
      const same = [0, 1, 2].filter((c) => chunk(got, c).equals(chunk(good, c)))
      assert.equal(same.length, 2, `byte ${at} changed, and more than one chunk with it`)
      const c = [0, 1, 2].find((v) => !same.includes(v))
      const length = size / 400
      if (chunk(got, c).subarray(0, length).equals(chunk(good, c).subarray(0, length))) {
        // The place and intensity, the records' first 14 bytes, or only what stands after them.
        const moved = Array.from({ length: 1200 }, (_, k) => k * length).some((o) => got.compare(good, o, o + 14, o, o + 14))
        unseen[moved ? 'places' : 'colours']++
      } else first++
    }
    assert.ok(refused + short > 170, `${refused} refused, ${short} read in whole chunks`)
    assert.ok(first < 20, `${first} in a first record`)
  }
  assert.ok(unseen.places <= 4 && unseen.colours <= 40, `unseen of 800: ${JSON.stringify(unseen)}`)
})

test("a chunk's first point changed moves the chunk: the points outside the header's box are said", () => {
  const las = lasFile({ format: 0, points: grid() })
  const laz = lazOf(las, { chunkSize: 500 })
  assert.doesNotMatch(cloudOf(laz).format, /outside/)
  laz[laz.readUInt32LE(96) + 8 + 2] ^= 0x40
  assert.match(cloudOf(laz).format, /500 points outside the box its header gives: the file may be damaged/)
})

test('wild counts, sizes and places are held to the file: no room for them, no long search', () => {
  const las = lasFile({ format: 0, points: grid() })
  const laz = lazOf(las, { chunkSize: 400 })
  const start = laz.readUInt32LE(96) + 8
  const vlr = las.length - 1000 * 20 // where the LASzip record begins
  const put = (change, from = laz) => {
    const b = Buffer.from(from)
    change(b)
    return b
  }
  const count = (n) => put((b) => b.writeUInt32LE(n, 107))
  assert.throws(() => cloudOf(count(1200 + 1)), /its header says it holds 1,201 points, its chunks another number/)
  assert.throws(() => cloudOf(count(4_000_000_000)), /damaged: its header says it holds 4,000,000,000 points/)
  // A count wrong within the last chunk: its stream does not end there. (Of points as foreseen as this grid's, one more
  // or less takes no byte, and nothing in the format tells.)
  const wild = lazOf(wildLas(0, 1000, { seed: 9 }), { chunkSize: 400 })
  for (const n of [999, 1001, 801]) assert.throws(() => cloudOf(put((b) => b.writeUInt32LE(n, 107), wild)), /damaged/, String(n))
  // A chunk size that is not the one written, up to all there is and none (each its own).
  for (const n of [399, 401, 0xfffffffe, 0xffffffff, 0]) assert.throws(() => cloudOf(put((b) => b.writeUInt32LE(n, vlr + 66), wild)), /damaged/, String(n))
  // The table's place anywhere at all: the chunks are read without it, or the last runs out before its end.
  for (const v of [0n, 5n, -1n, -(2n ** 63n), 2n ** 63n - 1n, BigInt(laz.length), BigInt(start)]) assert.equal(cloudOf(put((b) => b.writeBigInt64LE(v, start - 8))).count, 1000, String(v))
  assert.equal(cloudOf(put((b) => b.writeBigInt64LE(BigInt(laz.length - 30), start - 8))).count >= 800, true)
  // The table's own count.
  const at = Number(laz.readBigInt64LE(start - 8))
  for (const n of [0, 2, 4, 1e6, 0xffffffff]) {
    const b = put((x) => x.writeUInt32LE(n, at + 4))
    let got = null
    try {
      got = cloudOf(b).count
    } catch (err) {
      assert.match(err.message, /damaged/)
    }
    assert.ok(got === null || got === 1000, `${n}: ${got}`)
  }
  // Sizes that add up and are not the chunks': the chunks do not end there.
  const third = Math.floor((at - start) / 3)
  const table = tableOf([[400, third], [400, third], [200, at - start - 2 * third]], false)
  assert.throws(() => cloudOf(Buffer.concat([laz.subarray(0, at), table])), /do not come out as they were written/)
  // A walk through records that go nowhere stops.
  const src = measured(put((b) => { b.writeUInt32LE(0xffffffff, 100); b.write('x', vlr + 2, 'latin1') }))
  assert.throws(() => readLas(src, laz.subarray(0, 4096)), /damaged/)
  assert.ok(src.asked < 5000, `asked ${src.asked} times`)
})

test('a header that lost the bit for packed points does not have them read as plain records', () => {
  const las = lasFile({ format: 1, points: grid() })
  const laz = lazOf(las, { chunkSize: 400 })
  const good = cloudOf(laz)
  laz.writeUInt8(1, 104)
  const is = cloudOf(laz)
  assert.equal(is.count, 1000)
  assert.match(is.format, /^laz /)
  assert.deepEqual(is.positions, good.positions)
  // A LAS that some program unpacked and left LASzip's record in is a LAS still.
  const plain = Buffer.concat([laz.subarray(0, laz.readUInt32LE(96)), recordsOf(las)])
  const kept = cloudOf(plain)
  assert.match(kept.format, /^las /)
  assert.deepEqual(kept.positions, good.positions)
})

test('a small file made to hold no end of points is refused before room is made for them', () => {
  // Points all alike take a hundredth of a bit each: the same chunk over and over, sizes and counts all true.
  const one = lazOf(lasFile({ format: 0, points: Array.from({ length: 50000 }, () => [1, 2, 3]) }))
  const start = one.readUInt32LE(96) + 8
  const chunk = one.subarray(start, Number(one.readBigInt64LE(start - 8)))
  const many = (n) => {
    const head = Buffer.from(one.subarray(0, start))
    head.writeUInt32LE(n * 50000, 107)
    head.writeBigInt64LE(BigInt(start + n * chunk.length), start - 8)
    return Buffer.concat([head, ...Array.from({ length: n }, () => chunk), tableOf(Array.from({ length: n }, () => [50000, chunk.length]), false)])
  }
  assert.equal(cloudOf(many(4)).count, 200000)
  const big = many(220)
  assert.ok(big.length < 100000)
  assert.throws(() => cloudOf(big), /damaged: its header says it holds 11,000,000 points, which its [\d,]+ bytes do not/)
})

test('before it runs: why a LAZ cannot be read, and what one read all the same has against it, whole', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laz-look-'))
  try {
    fs.mkdirSync(path.join(dir, 'input'))
    const look = (bytes) => {
      fs.writeFileSync(path.join(dir, 'input', 'a.laz'), bytes)
      return lookView(readLook({ dir, inputDir: path.join(dir, 'input'), job: {} }))
    }
    const laz = lazOf(lasFile({ format: 0, points: grid() }), { chunkSize: 400 })
    const start = laz.readUInt32LE(96) + 8
    const good = look(laz)
    assert.deepEqual([good.points, good.error, good.doubt], [1000, null, null])
    const cut = look(laz.subarray(0, Number(laz.readBigInt64LE(start - 8)) - 3))
    assert.deepEqual([cut.points, cut.error], [800, null])
    assert.equal(cut.doubt, 'This LAZ file has a fault: cut off: 800 of its 1,000 points are whole.')
    const bad = Buffer.from(laz)
    bad[start + 25] ^= 0x55
    // The page shows the reason itself, so it must come to it with its way round.
    assert.match(look(bad).error, /^This LAZ file is damaged: .* as LAS, PLY or E57\.$/)
    const nir = Buffer.from(laz)
    nir.writeUInt8(0x88, 104)
    assert.match(look(nir).error, /near infrared.* this app reads\.$/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('any byte of the header and its records changed, and the file cut anywhere: an error in words or a LAZ, never plain records', () => {
  for (const [format, extra] of [[1, 0], [7, 1]]) {
    const laz = lazOf(wildLas(format, 150, { extra, seed: 61 }), { chunkSize: 50 })
    const start = laz.readUInt32LE(96) + 8
    const roll = dice(format)
    const read = (b, what) => {
      try {
        const c = cloudOf(b)
        assert.match(c.format, /^laz /, what)
        return c
      } catch (err) {
        assert.match(err.message, /LAZ|LAS/, `${what}: ${err.stack}`)
        return null
      }
    }
    const good = cloudOf(laz)
    // A cut one gives its whole chunks as they were, and says so; one missing only the table's end is whole.
    for (let i = 0; i < 150; i++) {
      const c = read(laz.subarray(0, roll(laz.length)), 'cut')
      if (!c) continue
      assert.deepEqual(c.positions, good.positions.slice(0, 3 * c.count))
      assert.equal(/cut off/.test(c.format), c.count < 150)
    }
    // Every byte but the four of the file's own mark, two values each.
    for (let at = 4; at < start; at++) {
      for (const by of [0x80, 1 + roll(255)]) {
        const bad = Buffer.from(laz)
        bad[at] ^= by
        read(bad, `byte ${at}`)
      }
    }
  }
})

test("a layered chunk's sizes are held to the chunk, and a layer to its own length", () => {
  const las = wildLas(7, 900, { seed: 51 })
  const laz = lazOf(las, { chunkSize: 300 })
  const start = laz.readUInt32LE(96) + 8
  const put = (at, v) => {
    const b = Buffer.from(laz)
    b.writeUInt32LE(v, start + 36 + 4 * at)
    return b
  }
  // The count, then each layer's size: none, one more or less, all there is.
  for (let i = 0; i < 11; i++) for (const v of [0, laz.readUInt32LE(start + 36 + 4 * i) + 1, laz.readUInt32LE(start + 36 + 4 * i) - 1, 0xffffffff]) assert.throws(() => cloudOf(put(i, v)), /damaged/, `${i}: ${v}`)
  // Cut off without its table: the whole chunks, and a chunk broken in a layer that is not read is not whole.
  const end = Number(laz.readBigInt64LE(start - 8))
  assert.equal(cloudOf(laz.subarray(0, end - 1)).count, 600)
})

test('chunks of a point each do not have the file read again for each', () => {
  for (const [format, table] of [[0, 'front'], [0, 'none'], [7, 'front'], [7, 'none']]) {
    const las = lasFile({ version: '1.4', format, points: grid(5000) })
    const laz = lazOf(las, { chunkSize: 1, table })
    const src = measured(laz)
    assert.equal(readLas(src, laz.subarray(0, 65536)).count, 5000)
    assert.ok(src.asked < 60, `asked ${src.asked} times`)
  }
})
