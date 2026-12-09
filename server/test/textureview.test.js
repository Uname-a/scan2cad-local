// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The texture in the cleanup page's view (CLEANUP.md K63): the picture made
// for the view (at most VIEW_SIDE a side, without the brightness and contrast,
// which the view sets as they stand), kept beside the mesh with its UVs, and
// served by GET /api/jobs/{id}/clean/texture/uv and …/picture. The fixture is
// Blender's 20 mm cube with tex.png on it (texture.test.js).

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-texview-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { picturesOf, textureSource } = await import('../src/cloud/texture.js')
const { readPicture } = await import('../src/cloud/picturefile.js')
const { readState, writeState } = await import('../src/cloud/clean.js')
const { keepViewTexture, textureUvFile } = await import('../src/cloud/meshing.js')
const { apart } = await import('../src/cloud/work.js')
const { JOBS_DIR } = await import('../src/config.js')

const FIX = path.join(import.meta.dirname, 'fixtures', 'k61')

/** A picture w × h, each pixel's red its column, green its row, blue 100. */
function picture(w, h) {
  const data = new Uint8Array(3 * w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([x * 10, y * 10, 100], 3 * (y * w + x))
  return { width: w, height: h, data }
}

/** The cube's own triangles as a binary STL: the mesh as scanned, every triangle keeping its UVs. */
function cubeStl(file) {
  const src = textureSource({ scans: [{ name: 'blender.obj', units: 'mm', pose: null }], fileOf: (s) => path.join(FIX, s.name) })
  const nt = src.triangles.length / 3
  const buf = Buffer.alloc(84 + 50 * nt)
  buf.writeUInt32LE(nt, 80)
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) buf.writeFloatLE(src.positions[3 * src.triangles[3 * t + c] + a], 84 + 50 * t + 12 + 12 * c + 4 * a)
  fs.writeFileSync(file, buf)
  return file
}

test('the view\'s picture: at most its side, without the brightness and contrast the file\'s has', () => {
  // Small enough and untoned: one PNG, the file's.
  const same = picturesOf(picture(10, 6), { maxSide: 16 })
  assert.deepEqual(same.png, same.view.png)
  assert.deepEqual([same.view.width, same.view.height], [10, 6])
  // Larger than the view takes: made smaller, its shape kept; the file's at full size.
  const big = picturesOf(picture(20, 12), { maxSide: 10 })
  assert.deepEqual([big.view.width, big.view.height], [10, 6])
  const v = readPicture(Buffer.from(big.view.png))
  assert.deepEqual([v.width, v.height], [10, 6])
  // Two by two made one: their mean (red 0 and 10 → 5, green 0 and 10 → 5).
  assert.deepEqual([...v.data.subarray(0, 3)], [5, 5, 100])
  assert.equal(readPicture(Buffer.from(big.png)).width, 20)
  // Toned: the file's lighter, the view's as it was.
  const toned = picturesOf(picture(10, 6), { brightness: 40, maxSide: 16 })
  assert.equal(readPicture(Buffer.from(toned.png)).data[2], 151)
  assert.equal(readPicture(Buffer.from(toned.view.png)).data[2], 100)
})

test('the worker hands the view\'s picture back with the texture, untoned', async () => {
  const job = path.join(tmp, 'worker')
  fs.mkdirSync(path.join(job, 'input'), { recursive: true })
  for (const f of ['blender.obj', 'blender.mtl', 'tex.png']) fs.copyFileSync(path.join(FIX, f), path.join(job, 'input', f))
  writeState(job, { ...readState(job), scans: [{ k: 0, name: 'blender.obj', units: 'mm', pose: null }] })
  const stl = cubeStl(path.join(tmp, 'cube.stl'))
  const plain = await apart('texture', { jobDir: job, stl })
  const lit = await apart('texture', { jobDir: job, stl, brightness: 30, contrast: 0 })
  assert.deepEqual([lit.view.width, lit.view.height], [lit.width, lit.height])
  assert.deepEqual(readPicture(Buffer.from(lit.view.png)).data, readPicture(Buffer.from(plain.png)).data)
  assert.notDeepEqual(readPicture(Buffer.from(lit.png)).data, readPicture(Buffer.from(plain.png)).data)
})

test('GET …/clean/texture/uv and …/picture: the texture kept with the mesh last made, 404 where none', async (t) => {
  // A cleanup the store finds when it starts, its scans the textured cube.
  const id = 'k63view'
  const dir = path.join(JOBS_DIR, id)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ id, name: 'cube', purpose: 'clean', status: 'done', created: new Date().toISOString() }))
  for (const f of ['blender.obj', 'blender.mtl', 'tex.png']) fs.copyFileSync(path.join(FIX, f), path.join(dir, 'input', f))
  writeState(dir, { ...readState(dir), scans: [{ k: 0, name: 'blender.obj', units: 'mm', pose: null }] })
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  t.after(() => svc.close())
  const base = `${svc.url.replace(/\/$/, '')}/api/jobs/${id}/clean/texture`
  // No mesh made yet: none.
  assert.equal((await fetch(`${base}/uv`)).status, 404)
  assert.equal((await fetch(`${base}/picture`)).status, 404)
  assert.equal((await fetch(`${base}/other`)).status, 404)
  // Made, textured: its UVs, 6 floats a triangle in the STL's order, and the view's picture.
  const got = await apart('texture', { jobDir: dir, stl: cubeStl(path.join(dir, 'out', 'cube_clean_mesh.stl')), brightness: 20 })
  keepViewTexture(dir, got)
  const uv = await fetch(`${base}/uv`)
  assert.equal(uv.status, 200)
  assert.equal(uv.headers.get('content-type'), 'application/octet-stream')
  assert.equal(uv.headers.get('cache-control'), 'no-store')
  const floats = new Float32Array(await uv.arrayBuffer())
  assert.equal(floats.length, 6 * 12)
  assert.deepEqual(floats, got.uv)
  const pic = await fetch(`${base}/picture`)
  assert.equal(pic.headers.get('content-type'), 'image/png')
  const p = readPicture(Buffer.from(await pic.arrayBuffer()))
  assert.deepEqual([p.width, p.height], [got.view.width, got.view.height])
  // Made again without a texture: taken away.
  keepViewTexture(dir, null)
  assert.ok(!fs.existsSync(textureUvFile(dir)))
  assert.equal((await fetch(`${base}/uv`)).status, 404)
  // Not a cleanup's: refused as the other cleanup routes are.
  assert.equal((await fetch(`${svc.url.replace(/\/$/, '')}/api/jobs/none/clean/texture/uv`)).status, 404)
})

after(() => fs.rmSync(tmp, { recursive: true, force: true }))
