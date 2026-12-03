// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part renamed; a job deleted into the trash, brought back, and gone for
// good after a week; a part's files in one zip, read back; the sample part.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { PassThrough, Writable } from 'node:stream'
import { JobStore, TRASH, TRASH_DAYS } from '../src/jobs.js'
import { checkZipSize, streamZip, zipFiles } from '../src/zip.js'
import { CleanJobs } from '../src/cloud/cleanjobs.js'
import { SAMPLE, writeSample } from '../src/sample.js'

const store = (dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-jobfiles-'))) => ({ dir, s: new JobStore({ dir, engine: null, settings: { get: () => ({}) }, runners: { run: async () => ({}), edit: async () => ({}) } }) })

test('a part renamed: kept, trimmed, never empty', () => {
  const { s, dir } = store()
  try {
    const job = s.create({ name: 'scan_0042.stl' })
    assert.equal(s.rename(job.id, '  Fridge bracket, left  ').name, 'Fridge bracket, left')
    // Saved: read again, as at the next start.
    assert.equal(store(dir).s.get(job.id).name, 'Fridge bracket, left')
    assert.throws(() => s.rename(job.id, '   '), /cannot be empty/)
    assert.equal(s.rename(job.id, 'x'.repeat(300)).name.length, 120)
    assert.throws(() => s.rename('nope', 'a'), /No such job/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a deleted job waits in the trash, comes back as it was, and is gone for good after a week', () => {
  const { s, dir } = store()
  try {
    const job = s.create({ name: 'part.stl' })
    fs.writeFileSync(path.join(dir, job.id, 'out', 'part.step'), 'STEP')
    const seen = []
    s.on((m) => seen.push(m.type))
    s.remove(job.id)
    assert.ok(!s.get(job.id), 'gone from the list')
    assert.ok(!fs.existsSync(path.join(dir, job.id)), 'its folder moved')
    assert.ok(fs.existsSync(path.join(dir, TRASH, job.id, 'out', 'part.step')), 'into the trash, files and all')
    // The trash is not a job, at the next start.
    assert.deepEqual(store(dir).s.list().map((j) => j.id), [])
    // Brought back.
    assert.equal(s.restore(job.id).name, 'part.stl')
    assert.equal(fs.readFileSync(path.join(dir, job.id, 'out', 'part.step'), 'utf8'), 'STEP')
    // A draft deleted is cancelled first (its update), then removed; brought back, it is listed again.
    assert.deepEqual(seen, ['job', 'removed', 'job'])
    assert.throws(() => s.restore(job.id), /Nothing to bring back/, 'not twice')
    assert.throws(() => s.restore('../x'), /Nothing to bring back/)
    // Deleted again, eight days ago: the next start empties it out; one of yesterday stays.
    s.remove(job.id)
    fs.writeFileSync(path.join(dir, TRASH, job.id, 'deleted-at.txt'), new Date(Date.now() - (TRASH_DAYS + 1) * 864e5).toISOString())
    const other = s.create({ name: 'other.stl' })
    s.remove(other.id)
    const again = store(dir).s
    assert.ok(!fs.existsSync(path.join(dir, TRASH, job.id)), 'a week old: gone')
    assert.ok(fs.existsSync(path.join(dir, TRASH, other.id)), 'a day old: kept')
    assert.throws(() => again.restore(job.id), /no longer in the trash/)
    // An upload that broke off: gone at once, not kept.
    const broken = again.create({ name: 'half.stl' })
    again.remove(broken.id, { forever: true })
    assert.ok(!fs.existsSync(path.join(dir, broken.id)) && !fs.existsSync(path.join(dir, TRASH, broken.id)))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

/** The files in a zip, read back by its central directory, each checked against its CRC. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const n = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out = {}
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50)
    const method = buf.readUInt16LE(at + 10)
    const crc = buf.readUInt32LE(at + 16)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8')
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const body = buf.subarray(start, start + size)
    const data = method === 8 ? zlib.inflateRawSync(body) : body
    assert.equal(zlib.crc32(data) >>> 0, crc, `${name}: CRC`)
    out[name] = data
    at += 46 + nameLen
  }
  return out
}

test("a part's files in one zip: each read back as written, compressed where it helps, names in UTF-8", () => {
  const stl = Buffer.from('solid part\n'.repeat(2000))
  const png = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7919) % 251)) // incompressible enough: stored
  const zip = zipFiles([
    { name: 'part.stl', data: stl },
    { name: 'part_model.png', data: png },
    { name: 'Halterung_Ø8.step', data: Buffer.from('ISO-10303-21;') },
    { name: 'empty.txt', data: Buffer.alloc(0) },
  ])
  const back = unzip(zip)
  assert.deepEqual(Object.keys(back), ['part.stl', 'part_model.png', 'Halterung_Ø8.step', 'empty.txt'])
  assert.ok(back['part.stl'].equals(stl) && back['part_model.png'].equals(png))
  assert.equal(back['Halterung_Ø8.step'].toString(), 'ISO-10303-21;')
  assert.equal(back['empty.txt'].length, 0)
  assert.ok(zip.length < stl.length / 10, 'the STL deflated')
})

test('a zip written as its files are read: the same files back, more of them than one block holds', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-zip-'))
  try {
    const files = {
      'part.stl': Buffer.from('solid part\n'.repeat(200000)), // 2.2 MB: several blocks
      'part_model.png': Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7919) % 251)),
      'Halterung_Ø8.step': Buffer.from('ISO-10303-21;'),
      'empty.txt': Buffer.alloc(0),
    }
    const entries = Object.entries(files).map(([name, data], i) => {
      const file = path.join(dir, `f${i}`)
      fs.writeFileSync(file, data)
      return { name, file, size: data.length, mtime: new Date() }
    })
    const chunks = []
    // A reader slower than the disk: one write at a time, each waited for.
    const out = new Writable({ highWaterMark: 1024, write: (c, _e, done) => (chunks.push(c), setImmediate(done)) })
    await streamZip(entries, out)
    await new Promise((done) => out.end(done))
    const back = unzip(Buffer.concat(chunks))
    assert.deepEqual(Object.keys(back), Object.keys(files))
    for (const [name, data] of Object.entries(files)) assert.ok(back[name].equals(data), name)
    // A file that is gone, and a reader that goes: refused, not hung.
    await assert.rejects(streamZip([{ name: 'x', file: path.join(dir, 'none') }], new PassThrough().resume()), /ENOENT/)
    const shut = new PassThrough({ highWaterMark: 16 })
    const going = streamZip(entries, shut)
    setImmediate(() => shut.destroy())
    await assert.rejects(going)
    assert.throws(() => checkZipSize([{ name: 'a', size: 3e9 }, { name: 'b', size: 2e9 }]), /Too large/)
    checkZipSize(entries)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a half-written line in a log: left out, the rest of the log kept', () => {
  const { s, dir } = store()
  try {
    const job = s.create({ name: 'part.stl' })
    s.log(job.id, 'first')
    fs.appendFileSync(path.join(dir, job.id, 'log.jsonl'), '{"t":"2026-11-23T10:00:00.000Z","msg":"ha\nnull\n\n')
    s.log(job.id, 'second')
    s.log(job.id, 'third')
    assert.deepEqual(s.readLog(job.id).map((l) => l.msg), ['first', 'second', 'third'])
    assert.deepEqual(s.readLog(job.id, 2).map((l) => l.msg), ['second', 'third'])
    assert.deepEqual(s.readLog('none'), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the sample part: a binary STL of the plate, made on demand', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-sample-'))
  try {
    const file = path.join(dir, SAMPLE.file)
    await writeSample(file)
    const buf = fs.readFileSync(file)
    const triangles = buf.readUInt32LE(80)
    assert.ok(triangles > 10000, `${triangles} triangles`)
    assert.equal(buf.length, 84 + 50 * triangles, 'a whole binary STL')
    assert.match(SAMPLE.name, /\.stl$/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a cleanup is not started while a change to its steps is playing (AUDIT-2026-11-30 C3)', async () => {
  const { s } = store()
  const clean = new CleanJobs(s)
  const job = s.create({ name: 'plate', purpose: 'clean' })
  fs.writeFileSync(path.join(s.dirOf(job.id), 'input', 'plate.xyz'), '0 0 0\n1 0 0\n0 1 0\n')
  // A change under way: the cleanup's lock held.
  let done
  clean.locks.set(job.id, new Promise((r) => (done = r)))
  assert.throws(() => s.start(job.id), (e) => e.status === 409 && /being played/.test(e.message))
  assert.throws(() => s.rerunInUnits(job.id, 'in'), /being played/)
  assert.notEqual(s.get(job.id).units, 'in', 'its units left as they were')
  done()
  clean.locks.delete(job.id)
  assert.ok(['queued', 'running'].includes(s.start(job.id).status))
  s.cancel(job.id)
})
