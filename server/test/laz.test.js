// SPDX-License-Identifier: AGPL-3.0-only
// LAZ point clouds (laz.js, lazcoder.js): records packed by the tests' own compressor (lazfile.js) come out byte for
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

const LENGTH = { 0: 20, 1: 28, 2: 26, 3: 34 }

/**
 * A LAS file of n records with values of every kind a scanner writes and many it does not: steady runs and jumps from one
 * end of the range to the other, every pairing of return numbers, GPS times that stand, step, step back, skip and come
 * from several flight lines at once, colours grey, near one another and anywhere.
 */
function wildLas(format, n, { extra = 0, seed = 1 } = {}) {
  const roll = dice(seed)
  const length = LENGTH[format] + extra
  const las = lasFile({ format, points: Array.from({ length: n }, () => [0, 0, 0]) })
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
    for (const o of [14, 15, 16, 17]) if (roll(8) === 0) r[o] = roll(256)
    if (roll(20) === 0) r.writeUInt16LE(roll(3) ? roll(65536) : [0, 65535][roll(2)], 18)
    if (format & 1) {
      if (roll(200) === 0) step = [1e-5, 2.5e-6, 0.003][roll(3)]
      if (roll(12) === 0) line = roll(4)
      const how = roll(40)
      times[line] += how < 8 ? 0 : how < 28 ? step : how < 31 ? step * roll(30) : how < 33 ? step * roll(900) : how < 35 ? -step * roll(25) : how === 35 ? roll(1e6) : how === 36 ? step / 1000 : step * (1 + roll(100) / 1e4)
      r.writeDoubleLE(times[line], 20)
    }
    const at = { 2: 20, 3: 28 }[format]
    if (at) {
      const how = roll(8)
      if (how < 2) for (const o of [0, 2, 4]) r.writeUInt16LE([0, 257 * roll(256), roll(65536)][how ? 1 : roll(3)], at + o)
      if (how === 2) for (const o of [0, 1, 2, 3, 4, 5]) r[at + o] = roll(256)
      if (how === 3) for (const o of [0, 2, 4]) r[at + o] = (r[at + o] + roll(9)) & 255
      if (how === 4) r.copy(r, at + 2, at, at + 2) && r.copy(r, at + 4, at, at + 2)
      if (how === 5) for (const o of [1, 3, 5]) r[at + o] = [0, 255][roll(2)]
    }
    for (let o = LENGTH[format]; o < length; o++) if (roll(4) === 0) r[o] = roll(256)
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

test('what cannot be read is refused by name, with a way round', () => {
  const las = lasFile({ format: 0, points: grid() })
  const way = /save it as LAS, PLY or E57, which this app reads/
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
  refused(like(6, { compressor: 3 }), /packed in layers \(LASzip compressor 3, point format 6/)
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

test('bytes changed anywhere are found: refused, or the points are the ones written', () => {
  const las = wildLas(3, 1200, { extra: 1, seed: 33 })
  for (const table of ['front', 'none']) {
    const laz = lazOf(las, { chunkSize: 400, table })
    const start = laz.readUInt32LE(96) + 8
    const roll = dice(5)
    let refused = 0
    let short = 0
    let first = 0
    for (let i = 0; i < 400; i++) {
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
      if (recordsOf(las).subarray(0, got.length).equals(got)) {
        short++
        continue
      }
      // ... or a chunk whose first record, which nothing in the format covers, was the one changed.
      const same = [0, 1, 2].filter((c) => got.subarray(c * 400 * 35, (c + 1) * 400 * 35).equals(recordsOf(las).subarray(c * 400 * 35, (c + 1) * 400 * 35)))
      assert.equal(same.length, 2, `byte ${at} changed, and more than one chunk with it`)
      const c = [0, 1, 2].find((v) => !same.includes(v))
      assert.notDeepEqual(got.subarray(c * 400 * 35, c * 400 * 35 + 35), recordsOf(las).subarray(c * 400 * 35, c * 400 * 35 + 35), `byte ${at} changed, unseen`)
      first++
    }
    assert.ok(refused + short > 380, `${refused} refused, ${short} read in whole chunks`)
    assert.ok(first < 20, `${first} in a first record`)
  }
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

test('chunks of a point each do not have the file read again for each', () => {
  const las = lasFile({ format: 0, points: grid(5000) })
  for (const table of ['front', 'none']) {
    const laz = lazOf(las, { chunkSize: 1, table })
    const src = measured(laz)
    assert.equal(readLas(src, laz.subarray(0, 65536)).count, 5000)
    assert.ok(src.asked < 20, `asked ${src.asked} times`)
  }
})
