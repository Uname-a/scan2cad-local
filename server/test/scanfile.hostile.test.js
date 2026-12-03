// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A mesh scan's file made to hurt the reader (CLEANUP.md K49, F1–F4): each refused at once, none read wrong.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { scanTriangles, unzip } from '../src/scanfile.js'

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
