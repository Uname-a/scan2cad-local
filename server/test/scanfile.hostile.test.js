// SPDX-License-Identifier: AGPL-3.0-only
// A mesh scan's file made to hurt the reader (CLEANUP.md K49, F1–F4): each refused at once, none read wrong.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { scanPoints, scanTriangles, unzip } from '../src/scanfile.js'
import { readMesh } from '../src/cloud/meshread.js'
import { readCloud, readHeader, writeCloud } from '../src/cloud/store.js'
import { linesIn, readPointCloud } from '../src/pointcloud.js'
import { lasFile } from './cloudfiles.js'

const inTemp = (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hostile-'))
  try {
    return fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const verts = (n, at = (i) => `${i} ${i % 7} ${i % 3}`) => Array.from({ length: n }, (_, i) => at(i)).join('\n')

test('a PLY that says it has more than it holds is refused at once, not read for ever (F1)', () => inTemp((dir) => {
  const ascii = path.join(dir, 'a.ply')
  fs.writeFileSync(ascii, `ply\nformat ascii 1.0\nelement vertex 100\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nelement junk 9000000000000000\nproperty float a\nend_header\n${verts(100)}\n3 0 1 2\n`)
  const t0 = Date.now()
  assert.throws(() => scanTriangles(ascii), /room for|not a count/)
  const head = Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 100\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nelement junk 9000000000000000\nproperty float a\nend_header\n', 'latin1')
  const body = Buffer.alloc(1200 + 13)
  for (let i = 0; i < 300; i++) body.writeFloatLE(i, 4 * i)
  body[1200] = 3
  ;[0, 1, 2].forEach((v, k) => body.writeInt32LE(v, 1201 + 4 * k))
  const bin = path.join(dir, 'b.ply')
  fs.writeFileSync(bin, Buffer.concat([head, body]))
  assert.throws(() => scanTriangles(bin), /room for|not a count/)
  // Faces said but not there.
  const cut = path.join(dir, 'c.ply')
  fs.writeFileSync(cut, Buffer.concat([Buffer.from(head.toString('latin1').replace('element face 1', 'element face 50').replace('element junk 9000000000000000\nproperty float a\n', ''), 'latin1'), body]))
  assert.throws(() => scanTriangles(cut), /ends before/)
  assert.ok(Date.now() - t0 < 5000)
}))

test('a PLY face of thousands of corners is refused, not fanned into millions of triangles (F3)', () => inTemp((dir) => {
  const f = path.join(dir, 'fan.ply')
  fs.writeFileSync(f, `ply\nformat ascii 1.0\nelement vertex 100\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list int int vertex_indices\nend_header\n${verts(100)}\n5000 ${Array.from({ length: 5000 }, (_, i) => i % 100).join(' ')}\n`)
  assert.throws(() => scanTriangles(f), /5000 corners/)
}))

test('a PLY with a vertex not a number is refused, not read with its faces on the wrong corners (F4)', () => inTemp((dir) => {
  const f = path.join(dir, 'nan.ply')
  fs.writeFileSync(f, `ply\nformat ascii 1.0\nelement vertex 102\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\nnan 0 0\n${verts(101, (i) => `${i + 1} 0 0`)}\n3 1 2 3\n`)
  assert.throws(() => scanTriangles(f), /not numbers/)
  // And a face naming a vertex past the last.
  const g = path.join(dir, 'past.ply')
  fs.writeFileSync(g, `ply\nformat ascii 1.0\nelement vertex 100\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n${verts(100)}\n3 1 2 300\n`)
  assert.throws(() => scanTriangles(g), /does not have/)
}))

test('an ordinary PLY mesh still reads, quads fanned', () => inTemp((dir) => {
  const f = path.join(dir, 'ok.ply')
  fs.writeFileSync(f, `ply\nformat ascii 1.0\nelement vertex 100\nproperty float x\nproperty float y\nproperty float z\nelement face 2\nproperty list uchar int vertex_indices\nend_header\n${verts(100)}\n3 0 1 2\n4 3 4 5 6\n`)
  assert.deepEqual([...scanTriangles(f).triangles], [0, 1, 2, 3, 4, 5, 3, 5, 6])
}))

// A zip by hand: one deflated file, and as many directory entries as asked, each on the same bytes or each its own.
function zipOf(files) {
  const locals = []
  const dirs = []
  let at = 0
  const placed = new Map()
  for (const { name, data, sameAs } of files) {
    const nm = Buffer.from(name)
    let local = placed.get(sameAs)
    const packed = zlib.deflateRawSync(data ?? Buffer.alloc(0))
    if (local === undefined) {
      const h = Buffer.alloc(30)
      h.writeUInt32LE(0x04034b50, 0)
      h.writeUInt16LE(8, 8)
      h.writeUInt32LE(packed.length, 18)
      h.writeUInt32LE(data.length, 22)
      h.writeUInt16LE(nm.length, 26)
      local = { at, size: packed.length, full: data.length }
      placed.set(name, local)
      locals.push(h, nm, packed)
      at += 30 + nm.length + packed.length
    }
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(8, 10)
    c.writeUInt32LE(local.size, 20)
    c.writeUInt32LE(local.full, 24)
    c.writeUInt16LE(nm.length, 28)
    c.writeUInt32LE(local.at, 42)
    dirs.push(c, nm)
  }
  const cd = Buffer.concat(dirs)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...locals, cd, end])
}

test('a zip that unpacks past its cap, or names the same bytes twice, is refused; files not wanted are not unpacked (F2)', () => {
  const big = Buffer.alloc(4 << 20)
  // Over the cap in all, though each file is under it.
  const four = zipOf([0, 1, 2, 3].map((i) => ({ name: `f${i}.bin`, data: big })))
  assert.throws(() => unzip(four, { max: 10 << 20 }), /more than 10 MB/)
  assert.equal(unzip(four, { max: 20 << 20 }).length, 4)
  // Eight names on one file's bytes.
  const same = zipOf([{ name: 'a.bin', data: big }, ...[1, 2, 3, 4, 5, 6, 7].map((i) => ({ name: `b${i}.bin`, sameAs: 'a.bin' }))])
  assert.throws(() => unzip(same), /same bytes/)
  // Only the model unpacked: the big file beside it is passed over.
  const model = Buffer.from('<model unit="millimeter"><vertex x="0" y="0" z="0"/></model>')
  const threeMf = zipOf([{ name: 'junk.bin', data: big }, { name: '3D/3dmodel.model', data: model }])
  const got = unzip(threeMf, { only: (n) => /\.model$/i.test(n), max: 1 << 20 })
  assert.deepEqual(got.map((x) => x.name), ['3D/3dmodel.model'])
})

test('a text cloud is given room for the points it can hold, not for its line ends (F7)', () => inTemp((dir) => {
  const size = 4 << 20
  const ends = Buffer.alloc(65536, 10)
  assert.ok(linesIn(ends, size) <= size / 6 + 1)
  assert.ok(linesIn(ends, size, 7) <= size / 14 + 1)
  // An ordinary file's is as before: about its lines.
  const line = '12.345 -6.789 101.112\n'
  const n = linesIn(Buffer.from(line.repeat(100)), 100_000 * line.length)
  assert.ok(n >= 100_000 && n < 104_000, String(n))
  // The densest there is still reads whole.
  const f = path.join(dir, 'dense.xyz')
  fs.writeFileSync(f, '1 2 3\n'.repeat(5000))
  assert.equal(readPointCloud(f).count, 5000)
  const g = path.join(dir, 'empty.xyz')
  fs.writeFileSync(g, `1 2 3\n${'\n'.repeat(70_000)}${'1 2 3\n'.repeat(499)}`)
  assert.equal(readPointCloud(g).count, 500)
}))

test('a LAS record too short to hold a point is refused (F8)', () => inTemp((dir) => {
  const good = lasFile({ format: 0, points: Array.from({ length: 500 }, (_, i) => [i, 1, 2]) })
  const f = path.join(dir, 'a.las')
  fs.writeFileSync(f, good)
  assert.equal(readPointCloud(f).count, 500)
  for (const short of [12, 13, 19]) {
    const b = Buffer.from(good)
    b.writeUInt16LE(short, 105)
    fs.writeFileSync(f, b)
    assert.throws(() => readPointCloud(f), new RegExp(`${short}-byte records`))
  }
}))

test("a cleanup cloud's counts are not taken for room before the file is seen to hold them (F9)", () => inTemp((dir) => {
  const f = path.join(dir, 'c.s2cc')
  writeCloud(f, { count: 100, positions: new Float32Array(300) }, { note: 'x'.repeat(20) })
  assert.equal(readCloud(f).count, 100)
  const good = fs.readFileSync(f)
  const put = (from, to) => {
    const b = Buffer.from(good)
    const at = b.indexOf(from)
    assert.ok(at > 0)
    // The same length, so the header's own is right: the note gives up its letters.
    const text = b.toString('latin1', 12, 12 + b.readUInt32LE(8))
    const made = text.replace(from, to)
    const more = made.length - text.length
    b.write(more > 0 ? made.replace('x'.repeat(more), '') : made.padEnd(text.length), 12, 'latin1')
    fs.writeFileSync(f, b)
  }
  put('"count":100', '"count":1000000000')
  assert.throws(() => readCloud(f), /ends before its points/)
  assert.throws(() => readHeader(f), /ends before its points/)
  put('"count":100', '"count":-10')
  assert.throws(() => readCloud(f), /header is damaged/)
  const b = Buffer.from(good)
  b.writeUInt32LE(0xfffffff0, 8)
  fs.writeFileSync(f, b)
  assert.throws(() => readHeader(f), /ends before its points/)
}))

test('an OBJ whose line does not end is refused, not joined up for minutes (F10)', () => inTemp((dir) => {
  const f = path.join(dir, 'long.obj')
  fs.writeFileSync(f, `v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n# ${'x'.repeat(40 << 20)}`)
  const t0 = Date.now()
  assert.throws(() => scanPoints(f), /a line runs past 1 MB/)
  assert.throws(() => readMesh(f), /a line runs past 1 MB/)
  assert.ok(Date.now() - t0 < 5000)
}))
