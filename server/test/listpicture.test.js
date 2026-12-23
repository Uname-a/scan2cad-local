// SPDX-License-Identifier: AGPL-3.0-only
// A part's picture for the parts' list (STUDIO.md W56): cut from its sheet of views without what is drawn round the
// part, or drawn from a cleanup's points; made once, and again only where the part changed.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LIST_PICTURE, ListPictures, makePicture, pictureOfCloud, pictureSource } from '../src/listpicture.js'
import { readPng, writePng } from '../src/thumbnail.js'
import { apart } from '../src/cloud/work.js'
import { resultFile } from '../src/cloud/clean.js'
import { writeCloud } from '../src/cloud/store.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-listpicture-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'svc')
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** A sheet of six views of 300 × 300: a small part low in the first, a pale plane with a line round it, a label and an axis. part: null for none. */
function sheet(part = [120, 160, 200, 200]) {
  const [width, height] = [900, 600]
  const data = Buffer.alloc(width * height * 4)
  const fill = (x0, y0, x1, y1, c) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...c, 255], (y * width + x) * 4)
  }
  fill(0, 0, width, height, [221, 220, 214])
  fill(60, 100, 260, 290, [205, 210, 214])
  fill(60, 180, 260, 182, [90, 140, 220])
  fill(8, 8, 30, 20, [255, 255, 255])
  fill(270, 250, 272, 290, [230, 60, 60])
  if (part) fill(...part, [30, 110, 110])
  return writePng({ width, height, data })
}
function folder(name, files = {}) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  for (const [f, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'out', f), b)
  return dir
}
/** A plate's points, n × n over 40 × 20 mm, with far strays. */
function plate(n = 80, strays = 0) {
  const positions = new Float32Array((n * n + strays) * 3)
  for (let i = 0; i < n * n; i++) positions.set([(40 * (i % n)) / n, (20 * Math.floor(i / n)) / n, 0], 3 * i)
  for (let i = 0; i < strays; i++) positions.set([900 + i, 900, 900], 3 * (n * n + i))
  return { count: n * n + strays, positions }
}
const cleanupOf = (dir, cloud) => {
  fs.mkdirSync(path.dirname(resultFile(dir)), { recursive: true })
  writeCloud(resultFile(dir), cloud)
}

test('a part small in its view is cut to itself: no plane, line, label or axis with it', () => {
  const dir = folder('small', { 'a_model.png': sheet() })
  assert.equal(makePicture(dir), true)
  const img = readPng(fs.readFileSync(path.join(dir, LIST_PICTURE)))
  assert.deepEqual([img.width, img.height], [80, 40])
  assert.deepEqual([...img.data.subarray(0, 4)], [30, 110, 110, 255])
})

test('a view with no part in it makes no picture, and is not read again for one', async () => {
  const dir = folder('none', { 'a_model.png': sheet(null) })
  assert.equal(makePicture(dir), false)
  assert.equal(fs.statSync(path.join(dir, LIST_PICTURE)).size, 0)
  const pictures = new ListPictures(() => assert.fail('made again'))
  assert.equal(await pictures.file(dir), null)
  // Nothing to make one from, and a picture that cannot be read.
  assert.equal(pictureSource(folder('empty')), null)
  assert.equal(await pictures.file(path.join(tmp, 'empty')), null)
  assert.equal(makePicture(folder('broken', { 'a_model.png': 'not a picture' })), false)
})

test('a cleanup’s points as a picture that fills its frame, a few far strays or not', () => {
  const a = pictureOfCloud(plate())
  const b = pictureOfCloud(plate(80, 5))
  assert.ok(a.width > 350, `the plate fills the width (${a.width} px)`)
  assert.ok(Math.abs(a.width - b.width) < 0.1 * a.width, `the strays leave it its size (${a.width}, ${b.width} px)`)
  assert.equal(pictureOfCloud({ count: 0, positions: new Float32Array() }), null)
  // Its background is clear: a corner beside the slanted plate.
  assert.equal(a.data[3], 0)
})

test('made once however many ask, and again only when the part changed', async () => {
  const dir = folder('changing')
  cleanupOf(dir, plate())
  let made = 0
  const pictures = new ListPictures(async (task, args) => {
    made++
    await new Promise((r) => setTimeout(r, 20))
    return apart(task, args)
  })
  const files = await Promise.all([pictures.file(dir), pictures.file(dir), pictures.file(dir)])
  assert.deepEqual([made, new Set(files).size], [1, 1])
  await pictures.file(dir)
  assert.equal(made, 1)
  const before = fs.readFileSync(files[0])
  cleanupOf(dir, { count: 3000, positions: plate().positions.slice(0, 9000) })
  fs.utimesSync(resultFile(dir), new Date(), new Date(Date.now() + 5000))
  await pictures.file(dir)
  assert.equal(made, 2)
  assert.ok(!fs.readFileSync(files[0]).equals(before))
})

test('GET /api/jobs/{id}/picture: the picture, or 404 where there is nothing to show', async () => {
  const job = svc.jobs.create({ name: 'a' })
  const at = `${svc.url}/api/jobs/${job.id}/picture`.replace(/([^:])\/\//, '$1/')
  assert.equal((await fetch(at)).status, 404)
  fs.writeFileSync(path.join(svc.jobs.dirOf(job.id), 'out', 'a_model.png'), sheet())
  const r = await fetch(`${at}?t=1`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'image/png')
  assert.match(r.headers.get('cache-control'), /max-age/)
  assert.equal(readPng(Buffer.from(await r.arrayBuffer())).width, 80)
  assert.equal((await fetch(at)).headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(at.replace(job.id, 'nobody'))).status, 404)
})

test('the list as rows or pictures is kept in Settings; anything else is rows', () => {
  assert.equal(svc.settings.publicView().ui.list, 'rows')
  assert.equal(svc.settings.update({ ui: { list: 'pictures' } }).ui.list, 'pictures')
  assert.equal(svc.settings.update({ ui: { level: 'engineer' } }).ui.list, 'pictures')
  assert.equal(svc.settings.update({ ui: { list: 'tiles' } }).ui.list, 'rows')
})
