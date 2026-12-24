// SPDX-License-Identifier: AGPL-3.0-only
// LAS and E57 point clouds (las.js, e57.js) through readPointCloud: points, units, far clouds moved near the origin,
// and E57's pages, packets, poses and invalid points. The E57 files are the writer's (cloudfiles.js), whose output
// libE57Format reads alike (checked through FreeCAD 1.1's Points import; its figures are the ones held to here).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readPointCloud } from '../src/pointcloud.js'
import { lasHeader, lasUnits } from '../src/las.js'
import { parseXml, poseOf, codecOf } from '../src/e57.js'
import { chooseUnits } from '../src/units.js'
import { lasFile, e57File } from './cloudfiles.js'

const grid = () => {
  const pts = []
  for (let i = 0; i < 1000; i++) pts.push([(i % 10) * 1.5 + 0.12345, (Math.floor(i / 10) % 10) * 2.25 - 3.5, Math.floor(i / 100) * 0.75 + 10])
  return pts
}

/** A cloud read from bytes written to a file of that name. */
function read(name, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clouds-'))
  try {
    const f = path.join(dir, name)
    fs.writeFileSync(f, bytes)
    return readPointCloud(f)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const box = (c) => {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < c.count; i++) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], c.positions[3 * i + k])
    hi[k] = Math.max(hi[k], c.positions[3 * i + k])
  }
  return { lo: lo.map((v) => Number(v.toFixed(4))), hi: hi.map((v) => Number(v.toFixed(4))) }
}

test('LAS 1.2 and 1.4, old and new point formats: the points as written, in metres', () => {
  const pts = grid()
  for (const [version, format] of [['1.2', 0], ['1.2', 3], ['1.4', 6], ['1.4', 7]]) {
    const c = read('a.las', lasFile({ version, format, points: pts, scale: [0.00001, 0.00001, 0.00001] }))
    assert.equal(c.count, 1000, `${version} format ${format}`)
    assert.deepEqual(box(c), { lo: [0.1235, -3.5, 10], hi: [13.6235, 16.75, 16.75] })
    assert.match(c.format, new RegExp(`^las ${version.replace('.', '\\.')}, point format ${format}$`))
  }
  const h = lasHeader(lasFile({ version: '1.4', format: 6, points: pts }))
  assert.equal(h.count, 1000)
  assert.equal(h.recordLength, 30)
})

test('LAS in feet, by its GeoTIFF keys or its WKT, comes out in metres', () => {
  const pts = [[0, 0, 0], [100, 0, 0], [0, 10, 1], ...grid()]
  const ft = read('ft.las', lasFile({ points: pts, units: 'ft' }))
  assert.ok(Math.abs(ft.positions[3] - 30.48) < 1e-4)
  assert.match(ft.format, /feet turned to metres/)
  const us = read('us.las', lasFile({ points: pts, units: 'usft' }))
  assert.ok(Math.abs(us.positions[3] - (100 * 1200) / 3937) < 1e-4)
  const wkt = read('wkt.las', lasFile({ points: pts, wktUnit: 'US survey foot' }))
  assert.match(wkt.format, /US survey feet/)
  const buf = lasFile({ points: pts, units: 'm' })
  assert.equal(lasUnits(buf, lasHeader(buf)), 'm')
  assert.equal(chooseUnits('x.las').units, 'm')
  assert.equal(chooseUnits('x.e57').units, 'm')
})

test('a survey far from the origin is moved near it, by whole metres, and said', () => {
  const far = grid().map(([x, y, z]) => [x + 512345.678, y + 4123456.789, z + 250])
  const c = read('far.las', lasFile({ points: far, offset: [512000, 4123000, 0] }))
  assert.match(c.format, /moved by \(-\d+, -\d+, -\d+\) m to near the origin/)
  const b = box(c)
  // The points keep their millimetres: the box is as wide as the grid's.
  assert.ok(Math.abs(b.hi[0] - b.lo[0] - 13.5) < 1e-3 && Math.abs(b.hi[1] - b.lo[1] - 20.25) < 1e-3)
  assert.ok(Math.abs(b.lo[0]) < 20 && Math.abs(b.lo[1]) < 20)
})

test('LAZ is told apart and refused, with what to do', () => {
  const buf = lasFile({ points: grid() })
  buf.writeUInt8(0x80 | 0, 104)
  assert.throws(() => read('a.laz', buf), /LAZ file \(LAS compressed\).*save it as LAS, PLY or E57/)
})

test('E57: points as libE57Format reads them, the invalid left out, across packets and pages', () => {
  const c = read('scan.e57', e57File({ scans: [{ points: grid(), invalid: [5, 6, 7] }] }))
  // FreeCAD (libE57Format): 997 points, box [0.1235, -3.5, 10] to [13.6235, 16.75, 16.75].
  assert.equal(c.count, 997)
  assert.deepEqual(box(c), { lo: [0.1235, -3.5, 10], hi: [13.6235, 16.75, 16.75] })
  assert.match(c.format, /^e57, 1 scan$/)
})

test('E57: two scans, single and double floats, the second through its pose', () => {
  const pts = grid()
  const c = read('two.e57', e57File({ scans: [{ points: pts.slice(0, 400), as: 'single' }, { points: pts.slice(400), as: 'double', pose: { w: Math.cos(Math.PI / 8), x: 0, y: 0, z: Math.sin(Math.PI / 8), tx: 100, ty: -20, tz: 5 } }] }))
  // FreeCAD (libE57Format): 1000 points, box [0.1235, -22.3876, 10] to [112.1081, 16.75, 21.75].
  assert.equal(c.count, 1000)
  assert.deepEqual(box(c), { lo: [0.1235, -22.3876, 10], hi: [112.1081, 16.75, 21.75] })
  assert.match(c.format, /^e57, 2 scans$/)
})

test('E57: points as range, azimuth and elevation', () => {
  const c = read('sph.e57', e57File({ scans: [{ points: grid(), as: 'spherical' }] }))
  assert.equal(c.count, 1000)
  assert.deepEqual(box(c), { lo: [0.1235, -3.5, 10], hi: [13.6235, 16.75, 16.75] })
})

test('E57’s description: XML with CDATA, a pose as a rotation, a field’s packing', () => {
  const x = parseXml('<?xml version="1.0"?><e57Root type="Structure"><name type="String"><![CDATA[a <b> & c]]></name><pose type="Structure"><rotation type="Structure"><w type="Float">0.7071067811865476</w><x type="Float">0</x><y type="Float">0</y><z type="Float">0.7071067811865476</z></rotation></pose></e57Root>')
  const root = x.children[0]
  assert.equal(root.children[0].text, 'a <b> & c')
  const { R, T } = poseOf(root.children[1])
  assert.deepEqual(R.map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, -1, 0, 1, 0, 0, 0, 0, 1])
  assert.deepEqual(T, [0, 0, 0])
  assert.deepEqual(codecOf({ type: 'ScaledInteger', el: { attrs: { minimum: '-100', maximum: '155', scale: '0.5', offset: '1' } } }), { kind: 'int', bits: 8, min: -100, scale: 0.5, offset: 1 })
  assert.deepEqual(codecOf({ type: 'Integer', el: { attrs: { minimum: '7', maximum: '7' } } }), { kind: 'int', bits: 0, min: 7, scale: 1, offset: 0 })
  assert.deepEqual(codecOf({ type: 'Float', el: { attrs: { precision: 'single' } } }), { kind: 'f32' })
})

test('E57: a file that is not one, or holds no scans, is said plainly', () => {
  const buf = e57File({ scans: [{ points: grid() }] })
  buf.write('ASTM-E58', 0, 'latin1')
  assert.throws(() => read('bad.e57', buf))
})

test('E57: pages of 1024 bytes and packets of whole words only, the file read by the block (AUDIT-2026-11-30 F6)', async () => {
  const { readE57 } = await import('../src/e57.js')
  const good = e57File({ scans: [{ points: grid() }] })
  /** Read through a source that counts how often it is asked. */
  const counted = (buf) => {
    const src = { size: buf.length, asked: 0, read: (into, at, len, pos) => (src.asked++, pos >= buf.length ? 0 : buf.copy(into, at, pos, Math.min(buf.length, pos + len))) }
    return src
  }
  const src = counted(good)
  assert.equal(readE57(src, good.subarray(0, 48)).count, 1000)
  assert.ok(src.asked < 10, `the file asked ${src.asked} times`)
  // Any other page size: refused before anything is read.
  for (const size of [0, 5, 512, 1023, 2048, 2 ** 40]) {
    const bad = Buffer.from(good)
    bad.writeBigUInt64LE(BigInt(size), 40)
    const s = counted(bad)
    assert.throws(() => readE57(s, bad.subarray(0, 48)), /pages of \d+ bytes/, String(size))
    assert.equal(s.asked, 0)
  }
  // The first packet (after the 48-byte header and the section's 32) of a length that is no whole number of words.
  for (const length of [1, 2, 3, 6, 1001]) {
    const bad = Buffer.from(good)
    bad.writeUInt8(2, 80)
    bad.writeUInt16LE(length - 1, 82)
    assert.throws(() => readE57(counted(bad), bad.subarray(0, 48)), new RegExp(`a packet of ${length} bytes`))
  }
  // Two scans naming one long section: together more than the file holds.
  const two = e57File({ scans: [{ points: grid().slice(0, 900) }, { points: grid() }] })
  const second = [...two.toString('latin1').matchAll(/fileOffset="(\d+)"/g)][1][1]
  const twice = Buffer.from(two)
  twice.write('48'.padStart(second.length, '0'), twice.lastIndexOf(`fileOffset="${second}"`) + 12, 'latin1')
  twice.writeBigUInt64LE(BigInt(Math.floor(two.length * 0.6)), 56)
  assert.throws(() => readE57(counted(twice), twice.subarray(0, 48)), /not where the file says/)
})

test('E57: many small packets of one field alone are gathered in time by their number (AUDIT-2026-11-30 F6)', async () => {
  const { readE57 } = await import('../src/e57.js')
  // x's bytes alone, 4 to a packet, half a million packets: no point ever whole. Copied whole at each, that was 500 GB.
  const packets = 500_000
  const xml = Buffer.from('<e57Root type="Structure"><data3D type="Vector"><vectorChild type="Structure"><points type="CompressedVector" fileOffset="48" recordCount="1000000"><prototype type="Structure"><cartesianX type="Float" precision="single"/><cartesianY type="Float" precision="single"/><cartesianZ type="Float" precision="single"/></prototype></points></vectorChild></data3D></e57Root>')
  const sectionLength = 32 + 12 * packets
  const body = Buffer.alloc(48 + sectionLength + xml.length)
  body.writeUInt8(1, 48)
  body.writeBigUInt64LE(BigInt(sectionLength), 56)
  body.writeBigUInt64LE(80n, 64)
  for (let i = 0; i < packets; i++) {
    const at = 80 + 12 * i
    body.writeUInt8(1, at)
    body.writeUInt16LE(11, at + 2)
    body.writeUInt16LE(1, at + 4)
    body.writeUInt16LE(4, at + 6)
  }
  xml.copy(body, 48 + sectionLength)
  const xmlAt = 48 + sectionLength
  body.write('ASTM-E57', 0, 'latin1')
  body.writeUInt32LE(1, 8)
  body.writeBigUInt64LE(BigInt(Math.floor(xmlAt / 1020) * 1024 + (xmlAt % 1020)), 24)
  body.writeBigUInt64LE(BigInt(xml.length), 32)
  body.writeBigUInt64LE(1024n, 40)
  const pages = Math.ceil(body.length / 1020)
  const file = Buffer.alloc(pages * 1024)
  for (let p = 0; p < pages; p++) body.copy(file, p * 1024, p * 1020, Math.min(body.length, (p + 1) * 1020))
  const src = { size: file.length, read: (into, at, len, pos) => (pos >= file.length ? 0 : file.copy(into, at, pos, Math.min(file.length, pos + len))) }
  const t0 = Date.now()
  assert.equal(readE57(src, file.subarray(0, 48)).count, 0)
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`)
})

test('E57: counts and lengths from the file held to its size, and an unclosed CDATA read once (AUDIT-2026-11-30 S11)', async () => {
  const { readE57 } = await import('../src/e57.js')
  const good = e57File({ scans: [{ points: grid(), invalid: [5, 6, 7] }] })
  const swap = (buf, from, to) => {
    assert.equal(from.length, to.length)
    const out = Buffer.from(buf)
    let at = 0
    let n = 0
    while ((at = out.indexOf(from, at, 'latin1')) >= 0) {
      out.write(to, at, 'latin1')
      at += from.length
      n++
    }
    assert.ok(n > 0, from)
    return out
  }
  // A record count far past what the file holds: the points there are read, no room made for the rest.
  assert.equal(read('many.e57', swap(good, 'recordCount="1000"', 'recordCount="9e99"')).count, 997)
  // x, y and z that take no bits (minimum = maximum) and no invalid-state field: one point, not 9e99 of them from nothing.
  let none = swap(good, 'minimum="-100000000" maximum="100000000"', 'minimum="0000000005" maximum="000000005"')
  none = swap(none, 'cartesianInvalidState', 'cartesianInvalidStatX')
  none = swap(none, 'recordCount="1000"', 'recordCount="9e99"')
  assert.throws(() => read('none.e57', none), /only 1 points/)
  // A description longer than the file: refused before room is made for it.
  const long = Buffer.from(good)
  long.writeBigUInt64LE(2n ** 40n, 32)
  const src = { size: long.length, read: (into, at, len, pos) => (pos >= long.length ? 0 : long.copy(into, at, pos, Math.min(long.length, pos + len))) }
  assert.throws(() => readE57(src, long.subarray(0, 48)), /ends before its data does/)
  // Unclosed CDATA, comments and instructions by the tens of thousands: read in one pass, the text before them kept.
  const t0 = Date.now()
  const x = parseXml(`<a>kept${'<![CDATA[x'.repeat(30000)}`)
  assert.equal(x.children[0].text, 'kept')
  parseXml(`<a>${'<!--x'.repeat(30000)}`)
  parseXml(`<a>${'<?x'.repeat(30000)}`)
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`)
  // A stray < is still skipped and what follows it read as text.
  assert.equal(parseXml('<a>1 < 2</a>').children[0].text, '1  2')
})
