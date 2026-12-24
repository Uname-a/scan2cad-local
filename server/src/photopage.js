// SPDX-License-Identifier: AGPL-3.0-only
// The reference photos (photos.js, ROADMAP.md A10) made smaller, turned the
// right way up and cut to the part of one asked for: by a hidden page of the
// browser the app has, as the graphics card's page is one (cloud/cardhost.js).
// A page, because the browser reads every photo a telephone makes, with
// nothing more to ship, and because it opens pictures from outside in a
// process shut off from the computer. What comes back is drawn anew: a JPEG
// of the pixels and nothing else.
//
// Opened at the first photo, closed after IDLE_MS without one, on a port and an
// address of this launch's own. Where there is no page, a photo that is small
// enough goes as it was kept, and one that is not is left out and said.

import http from 'node:http'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { photoBox, photoFile } from './photos.js'

export const IDLE_MS = 30 * 1000
const UP_MS = 30 * 1000
const READ_MS = 45 * 1000
const ASK_MS = 20 * 1000
/** The longest side a photo is sent with, pixels, and the least one for a model with a small context. */
export const SENT_SIDE = 1280
export const SENT_SIDE_SMALL = 768
/** One sent as it was kept, where no page can make it smaller: this large at most. */
const AS_IT_IS = { side: 2048, bytes: 3.5 * 1024 * 1024 }

/** The page's script: a photo at a time, drawn at the size asked for, answered as a JPEG. */
const SCRIPT = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function one(ask) {
  const r = await fetch('data/' + ask.id)
  if (!r.ok) return
  const img = await createImageBitmap(await r.blob(), { imageOrientation: 'from-image' })
  const [x0, y0, x1, y1] = ask.box ?? [0, 0, 1, 1]
  const w = Math.max(1, (x1 - x0) * img.width), h = Math.max(1, (y1 - y0) * img.height)
  const by = Math.min(1, ask.max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * by))
  c.height = Math.max(1, Math.round(h * by))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, x0 * img.width, y0 * img.height, w, h, 0, 0, c.width, c.height)
  img.close()
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86))
  await fetch('answer/' + ask.id + '/' + c.width + 'x' + c.height, { method: 'POST', body: out })
}
for (;;) {
  let r
  try { r = await fetch('next') } catch { break }
  if (r.status === 204) continue
  if (!r.ok) break
  const ask = await r.json()
  await one(ask).catch((e) => fetch('failed/' + ask.id, { method: 'POST', body: String(e && e.message || e).slice(0, 200) }).catch(() => wait(200)))
}
`

export class PhotoPage {
  /** open(url): shows the page there; close(): closes it, both the page host's (as CardHost's). */
  constructor({ open, close, log = () => {}, idleMs = IDLE_MS, upMs = UP_MS, readMs = READ_MS }) {
    Object.assign(this, { openPage: open, closePage: close, log, idleMs, upMs, readMs })
    this.server = null
    this.token = null
    this.starting = null
    this.asking = null
    this.idle = null
    this.queue = []
    this.current = null
  }

  /** A photo's file drawn at max pixels at most, box (photos.js photoBox) of it alone where given: { mime, data (base64), width, height }. */
  read(file, { max = SENT_SIDE, box = null } = {}) {
    return new Promise((resolve, reject) => {
      clearTimeout(this.idle)
      const job = { id: crypto.randomBytes(8).toString('hex'), file, max, box, timer: null }
      const end = (fn) => (v) => {
        if (job.over) return
        job.over = true
        clearTimeout(job.timer)
        this.queue = this.queue.filter((j) => j !== job)
        if (this.current === job) this.current = null
        fn(v)
        if (this.queue.length) return this.#next()
        this.idle = setTimeout(() => this.#down(), this.idleMs)
        this.idle.unref?.()
      }
      job.done = end(resolve)
      job.fail = end(reject)
      job.timer = setTimeout(() => {
        job.fail(new Error('the page that reads photos did not answer in time'))
        this.#down()
      }, this.upMs + this.readMs)
      this.queue.push(job)
      this.#up().then(
        () => this.#next(),
        (e) => job.fail(e),
      )
    })
  }

  async stop() {
    clearTimeout(this.idle)
    for (const j of [...this.queue, this.current]) j?.fail(new Error('the service is stopping'))
    clearTimeout(this.idle)
    await this.#down()
  }

  #next() {
    if (this.current || !this.asking || !this.queue.length) return
    const job = (this.current = this.queue.shift())
    const { res, timer } = this.asking
    this.asking = null
    clearTimeout(timer)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: job.id, max: job.max, box: job.box }))
  }

  #up() {
    this.starting ??= this.#start().catch(async (e) => {
      await this.#down()
      throw e
    })
    return this.starting
  }

  async #start() {
    this.token = crypto.randomBytes(24).toString('hex')
    const server = http.createServer((req, res) => {
      this.#serve(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
    })
    server.keepAliveTimeout = 0
    this.server = server
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    await this.openPage(`http://127.0.0.1:${server.address().port}/${this.token}/`)
  }

  async #down() {
    clearTimeout(this.idle)
    const { server, asking } = this
    this.server = this.asking = this.starting = this.token = null
    if (asking) {
      clearTimeout(asking.timer)
      asking.res.writeHead(410).end()
    }
    await Promise.resolve(this.closePage?.()).catch(() => {})
    if (server) {
      server.closeAllConnections?.()
      await new Promise((r) => server.close(r))
    }
  }

  async #serve(req, res) {
    const [, token, what, id, size] = new URL(req.url, 'http://127.0.0.1').pathname.split('/')
    const end = (code) => {
      req.resume()
      res.writeHead(code).end()
    }
    if (!this.token || token !== this.token) return end(404)
    const get = req.method === 'GET'
    if (get && !what) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'" })
      return res.end('<!doctype html><meta charset="utf-8"><title>Scan2CAD Local</title><script type="module" src="page.js"></script>')
    }
    if (get && what === 'page.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      return res.end(SCRIPT)
    }
    if (get && what === 'next') {
      const asking = { res, timer: setTimeout(() => {
        if (this.asking === asking) this.asking = null
        res.writeHead(204).end()
      }, ASK_MS) }
      this.asking = asking
      res.once('close', () => {
        clearTimeout(asking.timer)
        if (this.asking === asking) this.asking = null
      })
      return this.#next()
    }
    const job = this.current?.id === id ? this.current : null
    if (!job) return end(410)
    if (get && what === 'data') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' })
      return res.end(fs.readFileSync(job.file))
    }
    if (what !== 'answer' && what !== 'failed') return end(404)
    const parts = []
    let n = 0
    for await (const c of req) {
      if ((n += c.length) > 16 * 1024 * 1024) return end(413)
      parts.push(c)
    }
    res.writeHead(200).end()
    const body = Buffer.concat(parts)
    if (what === 'failed') return job.fail(new Error(body.toString('utf8') || 'it could not be read'))
    const [width, height] = String(size).split('x').map(Number)
    job.done({ mime: 'image/jpeg', data: body.toString('base64'), width, height })
  }
}

let page = null
/** The service's page for photos (service.js). */
export const usePhotoPage = (p) => {
  page = p
}

/** One of a job's photos as the model is sent it: { mime, data, width, height }, or { why } where it cannot be. */
export async function sentPhoto(jobDir, photo, { max = SENT_SIDE, box = null } = {}) {
  const file = photoFile(jobDir, photo)
  let why
  try {
    if (page) return await page.read(file, { max, box: photoBox(box) })
    why = 'there is no browser to make it smaller with'
  } catch (err) {
    why = err.message
  }
  if (!box && photo.bytes <= AS_IT_IS.bytes && Math.max(photo.width, photo.height) <= AS_IT_IS.side) {
    try {
      return { mime: photo.mime, data: fs.readFileSync(file).toString('base64'), width: photo.width, height: photo.height }
    } catch (err) {
      why = err.code === 'ENOENT' ? 'its file is gone' : err.message
    }
  }
  return { why }
}

/**
 * A run's photos for its model (agent.js opts.photos): { list, pictures (each as sentPhoto, or null), show(n, box) }.
 * Null where none are given. Said in the log, by their numbers alone.
 */
export async function photosToSend({ jobDir, photos, small = false, sees = true, log = () => {} }) {
  if (!photos?.length) return null
  const max = small ? SENT_SIDE_SMALL : SENT_SIDE
  const pictures = []
  if (sees) {
    for (const [k, p] of photos.entries()) {
      const got = await sentPhoto(jobDir, p, { max })
      if (got.why) log(`Photo ${k + 1} is not shown to the AI model: ${got.why}`)
      pictures.push(got.why ? null : got)
    }
    const n = pictures.filter(Boolean).length
    if (n) log(`${n} photo${n === 1 ? '' : 's'} for the AI model, ${max} pixels at most: ${photos.flatMap((p, k) => (pictures[k] ? [`photo ${k + 1} (${p.shows}) ${pictures[k].width} × ${pictures[k].height}`] : [])).join(', ')}`)
  }
  return {
    list: photos,
    pictures,
    show: async (n, box) => {
      const p = photos[Number(n) - 1]
      if (!Number.isInteger(Number(n)) || !p) return { why: `there ${photos.length === 1 ? 'is one photo' : `are ${photos.length} photos`}, numbered from 1` }
      return sentPhoto(jobDir, p, { max: SENT_SIDE, box: photoBox(box) })
    },
  }
}
