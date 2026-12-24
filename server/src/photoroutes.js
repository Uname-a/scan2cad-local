// SPDX-License-Identifier: AGPL-3.0-only
// The routes of a part's reference photos (photos.js, ROADMAP.md A10):
//
//   GET    /api/jobs/<id>/photos          { photos, most: how many a run is given }
//   PUT    /api/jobs/<id>/photos          the photo's bytes; ?shows=now|before|side &note= &change=1 (given with a change)
//   GET    /api/jobs/<id>/photos/<photo>  the picture, as it is kept: nothing in it but the picture
//   POST   /api/jobs/<id>/photos/<photo>  { shows, note }
//   DELETE /api/jobs/<id>/photos/<photo>

import fs from 'node:fs'
import path from 'node:path'
import { MAX_PHOTO_BYTES, MAX_PHOTOS, keepPhoto, photoFile, photosDir, retold } from './photos.js'

const PATH = /^\/api\/jobs\/([\w-]+)\/photos(?:\/([\da-f]+))?$/
const refuse = (why, status) => Object.assign(new Error(why), { status })

/** A request's body whole, up to max bytes; more is refused with 413. */
async function bytesOf(req, max) {
  const parts = []
  let n = 0
  for await (const c of req) {
    if ((n += c.length) > max) throw refuse(`This photo is over ${max / 1024 / 1024} MB: save it smaller and give that.`, 413)
    parts.push(c)
  }
  return Buffer.concat(parts)
}

export async function photoRoutes({ req, res, p, m, url, send, readJson, jobs, headers = () => ({}) }) {
  const mm = p.match(PATH)
  if (!mm) return false
  try {
    const job = jobs.get(mm[1])
    if (!job) throw refuse('No such job', 404)
    const dir = jobs.dirOf(job.id)
    const all = () => jobs.get(job.id)?.photos ?? []
    const say = (photos) => send(res, 200, { photos, most: MAX_PHOTOS })
    const changing = () => {
      if (['running', 'queued'].includes(jobs.get(job.id)?.status)) throw refuse('This part is being built: its photos are changed once it is done, or cancelled.', 409)
    }
    if (!mm[2]) {
      if (m === 'GET') return say(all()), true
      if (m !== 'PUT') return false
      changing()
      const buf = await bytesOf(req, MAX_PHOTO_BYTES)
      changing()
      const q = url.searchParams
      const photo = keepPhoto(dir, buf, { shows: q.get('shows'), note: q.get('note'), change: q.get('change') === '1' }, all())
      jobs.setPhotos(job.id, [...all(), photo])
      send(res, 200, { photo, photos: all() })
      return true
    }
    const photo = all().find((x) => x.id === mm[2])
    if (!photo) throw refuse('No such photo', 404)
    const file = photoFile(dir, photo)
    if (m === 'GET') {
      if (!fs.existsSync(file)) throw refuse('This photo’s file is gone.', 404)
      res.writeHead(200, { 'Content-Type': photo.mime, 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'private, max-age=86400', ...headers(file) })
      fs.createReadStream(file).pipe(res)
      return true
    }
    if (m === 'POST') {
      const b = await readJson(req)
      changing()
      jobs.setPhotos(job.id, all().map((x) => (x.id === photo.id ? retold(x, b) : x)))
      return say(all()), true
    }
    if (m === 'DELETE') {
      changing()
      jobs.setPhotos(job.id, all().filter((x) => x.id !== photo.id))
      fs.rmSync(file, { force: true })
      if (!all().length) fs.rmSync(photosDir(dir), { recursive: true, force: true })
      return say(all()), true
    }
    return false
  } catch (err) {
    if (!err.status) throw err
    if (!res.headersSent) send(res, err.status, { error: err.message })
    // What is still on its way is read and dropped, so that the answer is read first.
    if (!req.complete) {
      req.resume()
      setTimeout(() => req.destroy(), 2000).unref()
    }
    return true
  }
}

/** The photos of a scan's own folder (the inbox, the command line), kept with its job: { kept, refused: [{ name, why }] }. */
export function photosFromFiles(jobs, id, files, { shows = 'now' } = {}) {
  let kept = 0
  const refused = []
  for (const f of files) {
    try {
      if (fs.statSync(f).size > MAX_PHOTO_BYTES) throw refuse(`it is over ${MAX_PHOTO_BYTES / 1024 / 1024} MB`, 413)
      const have = jobs.get(id)?.photos ?? []
      jobs.setPhotos(id, [...have, keepPhoto(jobs.dirOf(id), fs.readFileSync(f), { shows }, have)])
      kept++
    } catch (err) {
      refused.push({ name: path.basename(f), why: err.message })
    }
  }
  return { kept, refused }
}
