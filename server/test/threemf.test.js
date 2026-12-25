// SPDX-License-Identifier: AGPL-3.0-only
// The mesh as a 3MF with its colours (src/cloud/threemf.js, CLEANUP.md K48, K53, K63): amber where made up, the points'
// colours elsewhere, or the scans' picture; its shape read back by the app's own reader.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { writeMeshAs } from '../src/cloud/files.js'
import { scanTriangles, unzip } from '../src/scanfile.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-3mf-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** Two squares of 10 mm at right angles, two triangles each, as a binary STL; more: corners of triangles beside them. */
const SQUARES = [
  [[0, 0, 0], [10, 0, 0], [10, 10, 0]],
  [[0, 0, 0], [10, 10, 0], [0, 10, 0]],
  [[0, 0, 0], [0, 0, 10], [10, 0, 10]],
  [[0, 0, 0], [10, 0, 10], [10, 0, 0]],
]
function stl(name, tris = SQUARES) {
  const buf = Buffer.alloc(84 + 50 * tris.length)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((p, c) => p.forEach((v, a) => buf.writeFloatLE(v, 96 + 50 * i + 12 * c + 4 * a))))
  const file = path.join(tmp, name)
  fs.writeFileSync(file, buf)
  return file
}
const model = (file) => unzip(fs.readFileSync(file)).find((e) => /\.model$/.test(e.name)).data.toString('utf8')
/** Each triangle's three corners' colours, or their u v. */
function painted(xml, tag) {
  const of = [...xml.matchAll(tag === 'color' ? /<m:color color="([^"]+)"\/>/g : /<m:tex2coord u="([^"]+)" v="([^"]+)"\/>/g)].map((m) => (tag === 'color' ? m[1] : [Number(m[1]), Number(m[2])]))
  return [...xml.matchAll(/<triangle v1="\d+" v2="\d+" v3="\d+" pid="2" p1="(\d+)"(?: p2="(\d+)" p3="(\d+)")?\/>/g)].map((m) => [of[m[1]], of[m[2] ?? m[1]], of[m[3] ?? m[1]]])
}

test('what is made up is amber to its edges, the scanned beside it grey, and the shape reads back', () => {
  const from = stl('grey.stl')
  const file = path.join(tmp, 'grey.3mf')
  assert.deepEqual(writeMeshAs(from, file, '3mf', { madeUp: Uint8Array.from([0, 1, 0, 0]) }), { vertices: 6, triangles: 4 })
  const [grey, amber] = ['#BFC4CC', '#F29E21']
  assert.deepEqual(painted(model(file), 'color'), [grey, amber, grey, grey].map((c) => [c, c, c]))
  const back = scanTriangles(file)
  assert.deepEqual([...back.triangles].map((v) => [...back.positions.slice(3 * v, 3 * v + 3)]), SQUARES.flat())
  assert.match(model(file), /<model unit="millimeter"/)
})

test('the points\' colours go to the corners, a made-up triangle amber all the same', () => {
  const from = stl('points.stl')
  const file = path.join(tmp, 'points.3mf')
  const cloud = { positions: Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10]), colors: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 1, 2, 3, 9, 8, 7]), count: 5 }
  writeMeshAs(from, file, '3mf', { madeUp: Uint8Array.from([0, 0, 1, 0]), colours: { cloud, reach: 1 } })
  assert.deepEqual(painted(model(file), 'color'), [
    ['#FF0000', '#00FF00', '#0000FF'],
    ['#FF0000', '#0000FF', '#010203'],
    ['#F29E21', '#F29E21', '#F29E21'],
    // No point near the corner at 10, 0, 10: the scanned grey.
    ['#FF0000', '#BFC4CC', '#00FF00'],
  ])
})

test('with a picture: the picture inside, its place at each corner, and the vertices still one a place', () => {
  const from = stl('picture.stl')
  const file = path.join(tmp, 'picture.3mf')
  const png = Buffer.from('not looked at')
  // Each triangle a place of its own in the picture: every corner's vertex is split at a seam.
  const uv = Float32Array.from({ length: 24 }, (_, i) => i / 32)
  assert.deepEqual(writeMeshAs(from, file, '3mf', { madeUp: new Uint8Array(4), texture: { uv, png, picture: 'x.png' } }), { vertices: 6, triangles: 4 })
  const zip = unzip(fs.readFileSync(file))
  assert.deepEqual(zip.map((e) => e.name), ['[Content_Types].xml', '_rels/.rels', '3D/_rels/3dmodel.model.rels', '3D/Textures/texture.png', '3D/3dmodel.model'])
  assert.deepEqual(zip[3].data, png)
  assert.match(zip[2].data.toString(), /Target="\/3D\/Textures\/texture\.png"/)
  assert.deepEqual(painted(model(file), 'uv').flat(2), [...uv])
  assert.equal(scanTriangles(file).positions.length, 18)
})

test('a triangle with two corners at one place is left out, as a 3MF allows none; without colours it says none', () => {
  const file = path.join(tmp, 'thin.3mf')
  assert.equal(writeMeshAs(stl('thin.stl', [...SQUARES, [[1, 1, 1], [1, 1, 1], [2, 2, 2]]]), file, '3mf').triangles, 4)
  assert.doesNotMatch(model(file), /pid=|colorgroup/)
})

test('a mesh larger than one block of its text reads back whole', () => {
  const n = 60_000
  const tris = Array.from({ length: n }, (_, i) => [[i, 0, 0], [i + 0.5, 0, 0], [i, 1, 0.25]])
  const file = path.join(tmp, 'large.3mf')
  assert.deepEqual(writeMeshAs(stl('large.stl', tris), file, '3mf', { madeUp: Uint8Array.from({ length: n }, (_, i) => i % 2) }), { vertices: 3 * n, triangles: n })
  const back = scanTriangles(file)
  assert.equal(back.triangles.length, 3 * n)
  assert.deepEqual([...back.positions.slice(-3)], [n - 1, 1, 0.25])
})
