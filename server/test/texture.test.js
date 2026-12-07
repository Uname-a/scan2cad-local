// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The texture carried onto a cleaned mesh (CLEANUP.md K63): read a triangle
// at a time from each textured format, kept where a triangle is the scan's
// own, laid on again where it is not, and written in OBJ, PLY, glTF, GLB and
// FBX so it reads back the same. The fixture is Blender's 20 mm cube with
// tex.png on it, red on the left half and blue on the right (formatsin.test.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { meshTexture, packPictures, textureFor, textureSource, toneOf, writePng } from '../src/cloud/texture.js'
import { readPicture, sampleAt } from '../src/cloud/picturefile.js'
import { writeMeshAs } from '../src/cloud/files.js'

const FIX = path.join(import.meta.dirname, 'fixtures', 'k61')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-texture-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** The source's triangles as a binary STL, each corner moved by `by` mm. */
function stlOf(src, file, by = 0) {
  const nt = src.triangles.length / 3
  const buf = Buffer.alloc(84 + 50 * nt)
  buf.writeUInt32LE(nt, 80)
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) buf.writeFloatLE(src.positions[3 * src.triangles[3 * t + c] + a] + by, 84 + 50 * t + 12 + 12 * c + 4 * a)
  fs.writeFileSync(file, buf)
  return file
}

/** Each triangle's colour at its middle, by where its middle is: Map("x,y,z" → [r, g, b]). */
function middles(positions, triangles, uv, pic) {
  const out = new Map()
  const rgb = new Uint8Array(3)
  for (let t = 0; t < triangles.length / 3; t++) {
    const m = [0, 1, 2].map((a) => (positions[3 * triangles[3 * t] + a] + positions[3 * triangles[3 * t + 1] + a] + positions[3 * triangles[3 * t + 2] + a]) / 3)
    sampleAt(pic, (uv[6 * t] + uv[6 * t + 2] + uv[6 * t + 4]) / 3, (uv[6 * t + 1] + uv[6 * t + 3] + uv[6 * t + 5]) / 3, rgb)
    out.set(m.map((v) => v.toFixed(2)).join(','), [...rgb])
  }
  return out
}

/** The source's triangles each cut in four, `times` over, as a binary STL: a mesh made again, none of its triangles the scan's. */
function finerStl(src, file, times) {
  let tris = []
  for (let t = 0; t < src.triangles.length / 3; t++) tris.push([0, 1, 2].map((c) => Array.from(src.positions.subarray(3 * src.triangles[3 * t + c], 3 * src.triangles[3 * t + c] + 3))))
  const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2)
  for (let k = 0; k < times; k++)
    tris = tris.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)]
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
    })
  const buf = Buffer.alloc(84 + 50 * tris.length)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((p, c) => p.forEach((v, a) => buf.writeFloatLE(v, 84 + 50 * i + 12 + 12 * c + 4 * a))))
  fs.writeFileSync(file, buf)
  return { file, positions: Float32Array.from(tris.flat(2)), triangles: Uint32Array.from({ length: 3 * tris.length }, (_, i) => i) }
}

const source = () => textureSource({ scans: [{ name: 'blender.obj', units: 'mm', pose: null }], fileOf: (s) => path.join(FIX, s.name) })

test('each textured format reads to the same UVs a triangle', () => {
  const obj = meshTexture(path.join(FIX, 'blender.obj'))
  assert.equal(obj.tex.page.length, 12)
  assert.deepEqual([obj.tex.pictures[0].width, obj.tex.pictures[0].height], [32, 32])
  for (const f of ['blender.glb', 'blender_sep.gltf', 'blender_tex.fbx']) {
    const m = meshTexture(path.join(FIX, f))
    assert.ok(m, f)
    for (let i = 0; i < obj.tex.uv.length; i++) assert.ok(Math.abs(m.tex.uv[i] - obj.tex.uv[i]) < 1e-6, `${f} uv ${i}`)
  }
  // No picture: none.
  assert.equal(meshTexture(path.join(FIX, 'blender_vc.obj')), null)
})

test('a triangle that is the scan\'s own keeps its UVs; one moved is laid on again, the same colour', () => {
  const src = source()
  assert.ok(src)
  const same = textureFor(stlOf(src, path.join(tmp, 'same.stl')), src)
  assert.equal(same.kept, 12)
  assert.equal(same.baked, 0)
  assert.deepEqual(Array.from(same.uv), Array.from(src.uv))
  const moved = textureFor(stlOf(src, path.join(tmp, 'moved.stl'), 0.001), src, { maxBaked: 12 * 100 })
  assert.equal(moved.kept, 0)
  assert.equal(moved.baked, 12)
  // Every triangle's middle the colour it had: red or blue, nothing between.
  const a = middles(src.positions, src.triangles, same.uv, same.picture)
  const b = middles(src.positions, src.triangles, moved.uv, moved.picture)
  for (const [k, c] of a) assert.deepEqual(b.get(k), c, k)
})

test('the picture written as PNG reads back; brightness and contrast set on it', () => {
  const pic = { width: 3, height: 2, data: Uint8Array.from([0, 64, 128, 255, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140]) }
  const back = readPicture(writePng(pic))
  assert.deepEqual([back.width, back.height], [3, 2])
  assert.deepEqual(Array.from(back.data), Array.from(pic.data))
  const t = toneOf({ ...pic, data: pic.data.slice() }, { brightness: 20 })
  assert.equal(t.data[0], 26)
  assert.equal(t.data[3], 255)
  const c = toneOf({ ...pic, data: pic.data.slice() }, { contrast: -100 })
  assert.ok(c.data.every((x) => x === 128 || x === 127))
  assert.equal(toneOf(pic).data, pic.data)
})

test('two scans\' pictures side by side', () => {
  const red = { width: 4, height: 2, data: new Uint8Array(24).fill(0).map((_, i) => (i % 3 === 0 ? 255 : 0)) }
  const blue = { width: 2, height: 2, data: new Uint8Array(12).map((_, i) => (i % 3 === 2 ? 255 : 0)) }
  const { atlas, cells } = packPictures([red, blue])
  assert.deepEqual([atlas.width, atlas.height], [8, 2])
  assert.deepEqual(cells, [{ x: 0, y: 0, w: 4, h: 2 }, { x: 4, y: 0, w: 2, h: 2 }])
  assert.deepEqual(Array.from(atlas.data.subarray(12, 15)), [0, 0, 255])
  // Made smaller to fit.
  const small = packPictures([red, blue], 4)
  assert.deepEqual([small.atlas.width, small.atlas.height], [4, 1])
})

test('the mesh written textured in each format reads back with the same colours', () => {
  // Made again finer (a PLY of a dozen points is no scan to read back), so every triangle laid on again.
  const src = source()
  const fine = finerStl(src, path.join(tmp, 'mesh.stl'), 3)
  const stl = fine.file
  const t = textureFor(stl, src)
  assert.equal(t.baked, 768)
  const png = writePng(t.picture)
  const want = middles(fine.positions, fine.triangles, t.uv, t.picture)
  const dir = path.join(tmp, 'out')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'mesh_texture.png'), png)
  for (const format of ['obj', 'ply', 'glb', 'gltf', 'fbx']) {
    const file = path.join(dir, `mesh.${format}`)
    const r = writeMeshAs(stl, file, format, { texture: { uv: t.uv, png, picture: 'mesh_texture.png' } })
    assert.equal(r.triangles, 768, format)
    if (format === 'obj') assert.deepEqual(r.extra, ['mesh.mtl'])
    // A glTF or GLB carries the picture inside: it reads with the PNG gone.
    if (format === 'gltf' || format === 'fbx') fs.renameSync(path.join(dir, 'mesh_texture.png'), path.join(dir, 'away.png'))
    const m = meshTexture(file)
    if (format === 'gltf' || format === 'fbx') fs.renameSync(path.join(dir, 'away.png'), path.join(dir, 'mesh_texture.png'))
    assert.ok(m, format)
    // glTF is read in metres (turned back to Z up as it is read): back to mm to compare places.
    const P = format === 'glb' || format === 'gltf' ? m.positions.map((v) => v * 1000) : m.positions
    const got = middles(P, m.triangles, m.tex.uv, m.tex.pictures[0])
    assert.equal(got.size, want.size, format)
    // Within 2 of 255 (an OBJ's UVs are written to six places).
    for (const [k, c] of want) assert.ok(got.get(k)?.every((x, a) => Math.abs(x - c[a]) <= 2), `${format} at ${k}: ${got.get(k)} for ${c}`)
  }
})

test('a cleanup\'s texture made in the worker from its scans, and its settings checked', async () => {
  const { apart } = await import('../src/cloud/work.js')
  const { meshSettings, readState, writeState } = await import('../src/cloud/clean.js')
  const job = path.join(tmp, 'job')
  fs.mkdirSync(path.join(job, 'input'), { recursive: true })
  for (const f of ['blender.obj', 'blender.mtl', 'tex.png']) fs.copyFileSync(path.join(FIX, f), path.join(job, 'input', f))
  writeState(job, { ...readState(job), scans: [{ k: 0, name: 'blender.obj', units: 'mm', pose: null }] })
  const stl = stlOf(source(), path.join(tmp, 'job.stl'))
  const got = await apart('texture', { jobDir: job, stl, brightness: 10, contrast: 0 })
  assert.equal(got.kept, 12)
  assert.equal(got.uv.length, 72)
  const pic = readPicture(Buffer.from(got.png))
  assert.deepEqual([pic.width, pic.height], [got.width, got.height])
  // A scan with no picture: none.
  writeState(job, { ...readState(job), scans: [{ k: 0, name: 'plain.stl', units: 'mm', pose: null }] })
  assert.equal(await apart('texture', { jobDir: job, stl }), null)
  // The settings: on or off, brightness and contrast −100 to 100.
  const s = readState(job)
  const m = meshSettings(s, { texture: false, brightness: 30, contrast: '-20' }).mesh
  assert.deepEqual([m.texture, m.brightness, m.contrast], [false, 30, -20])
  assert.equal(meshSettings(s, { brightness: '' }).mesh.brightness, 0)
  assert.throws(() => meshSettings(s, { contrast: 101 }), /−100 to 100/)
  assert.throws(() => meshSettings(s, { texture: 'yes' }), /Texture/)
})
