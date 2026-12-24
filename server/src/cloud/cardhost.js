// SPDX-License-Identifier: AGPL-3.0-only
// The graphics card for the cloud work (GPU.md GP15, GP17): the service's side
// of the hidden page that works on it (cardpage.js). A cleanup's worker
// (work.js), or the one that closes a cloud (cloudwork.js), asks for a search
// and waits; this, on the service's own thread, which stays
// free, hands the search to the page and the page's answers back into memory
// the worker shares.
//
// A page of a browser, because that is what reaches every maker's card with
// nothing more to ship: the desktop app's own Chromium, or the Chrome or Edge
// the service finds. Its graphics run in a process of their own, so a driver
// that crashes takes neither the app nor the cleanup with it: the search is
// done on the processor. (Dawn's bindings for Node, GP14's first choice, do not
// load in Electron on Windows: they are linked to node.exe.)
//
// The page is opened at the first search that wants it and closed after
// IDLE_MS without one. It is served from a port and an address of this
// launch's own, on this computer alone.

import http from 'node:http'
import fs from 'node:fs'
import crypto from 'node:crypto'

const PAGE = new URL('./cardpage.js', import.meta.url)
export const IDLE_MS = 60 * 1000
/** How long the page is given to come up and say what card it has. */
const UP_MS = 30 * 1000
/** How long the page's question for work is held before it asks again. */
const ASK_MS = 20 * 1000
/** Searches failed on the card, one after another, before it is left alone until the app is started again. */
const FAILS = 2

/** The card's page, where the service has one: the workers' tasks (work.js, cloudwork.js) ask it. */
let appHost = null
export const useCardHost = (host) => {
  appHost = host
}
/** It, where a worker may ask for the card now; else null. */
export const cardHostNow = () => (appHost?.wanted() ? appHost : null)

/** A worker's shared words: what each of the answer's two places holds (0: free, 1: an answer), then how the search stands (0, 1: failed). */
export const STATE = { slots: 2, failed: 2, words: 3 }

export class CardHost {
  /**
   * open(url): shows the page there; close(): closes it, both the page host's. wanted(): whether the card may be used
   * (Settings › Engine › Engine graphics, not on Software).
   */
  constructor({ open, close, wanted = () => true, log = () => {}, idleMs = IDLE_MS }) {
    this.openPage = open
    this.closePage = close
    this.isWanted = wanted
    this.log = log
    this.idleMs = idleMs
    this.server = null
    this.token = null
    this.info = null
    /** Why the card is not used for the rest of this launch, once that is known. */
    this.off = null
    this.fails = 0
    this.queue = []
    this.current = null
    this.asking = null
    this.starting = null
    this.idle = null
  }

  /** Whether a worker may ask for the card at all. */
  wanted() {
    return !this.off && Boolean(this.isWanted())
  }

  /**
   * A worker's message: { search } a search to run, { free, id } a place of the answer taken and free again, { done, id }
   * no more wanted (late: true where the page stopped answering). owner: the worker, for drop().
   */
  handle(owner, m) {
    if (m.search) {
      const job = { ...m.search, owner, waiting: null, over: false }
      if (!this.wanted()) return this.#fail(job, this.off ?? 'the graphics card is not to be used')
      clearTimeout(this.idle)
      this.queue.push(job)
      this.#up().then(
        () => this.#next(),
        (e) => this.#giveUp(e.message),
      )
      return
    }
    const job = this.current?.id === m.id ? this.current : this.queue.find((j) => j.id === m.id)
    if (!job) return
    if (m.late) {
      this.fails++
      this.log('The graphics card did not answer a cleanup in time: its search goes on on the processor')
      this.#fail(job, 'the graphics card did not answer in time')
      if (this.fails >= FAILS) this.#giveUp(`the graphics card failed ${this.fails} times`)
      else this.#down()
    } else if (m.done) this.#over(job)
    else if (m.free !== undefined) job.waiting?.()
  }

  /** A worker gone (finished, or its cleanup cancelled): its searches with it. */
  drop(owner) {
    for (const job of [...this.queue, this.current]) if (job?.owner === owner) this.#over(job)
  }

  async stop() {
    clearTimeout(this.idle)
    for (const job of [...this.queue, this.current]) if (job) this.#fail(job, 'the service is stopping')
    await this.#down()
  }

  // ---- the searches

  #fail(job, why) {
    const text = Buffer.from(String(why)).subarray(0, job.why.length)
    job.why.fill(0)
    job.why.set(text)
    Atomics.store(job.state, STATE.failed, 1)
    for (let i = 0; i < STATE.words; i++) Atomics.notify(job.state, i)
    this.#over(job)
  }

  #over(job) {
    job.over = true
    job.waiting?.()
    this.queue = this.queue.filter((j) => j !== job)
    if (this.current === job) this.current = null
    if (this.current || this.queue.length) return this.#next()
    clearTimeout(this.idle)
    if (this.server) {
      this.idle = setTimeout(() => this.#down(), this.idleMs)
      this.idle.unref?.()
    }
  }

  /** The next search given to the page, where the page is asking and none is under way. */
  #next() {
    if (this.current || !this.asking || !this.queue.length) return
    const job = (this.current = this.queue.shift())
    const { res, timer } = this.asking
    this.asking = null
    clearTimeout(timer)
    const sizes = Object.fromEntries(Object.entries(job.data).map(([k, v]) => [k, v.byteLength]))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: job.id, ...job.ask, sizes }))
  }

  /** The card not used again in this launch: every search waiting done on the processor. */
  #giveUp(why) {
    if (!this.off) this.log(`Cleanups work on the processor: ${why}`)
    this.off ??= why
    for (const job of [...this.queue, this.current]) if (job) this.#fail(job, why)
    this.#down()
  }

  // ---- the page

  /** The page up, its card known. */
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
    // An answer is held until the worker has room for it: no limit of the server's own on that.
    server.requestTimeout = 0
    // Nor is a quiet connection closed: on a busy computer the page's next question met the closing, and the card was
    // given up for it. The page is the only one here, and stop() closes them all.
    server.keepAliveTimeout = 0
    this.server = server
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    let timer = null
    const hello = new Promise((resolve, reject) => {
      this.hello = resolve
      timer = setTimeout(() => reject(new Error('the page for the graphics card did not come up')), UP_MS)
    })
    hello.catch(() => {})
    try {
      await this.openPage(`http://127.0.0.1:${server.address().port}/${this.token}/`)
      const { info, why } = await hello
      if (!info) throw new Error(why ?? 'no graphics card')
      this.info = info
    } finally {
      clearTimeout(timer)
    }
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
    const [, token, what, id, which] = new URL(req.url, 'http://127.0.0.1').pathname.split('/')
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
      return res.end(fs.readFileSync(PAGE))
    }
    if (get && what === 'next') {
      this.asking = { res, timer: setTimeout(() => {
        this.asking = null
        res.writeHead(204).end()
      }, ASK_MS) }
      res.once('close', () => {
        if (this.asking?.res !== res) return
        clearTimeout(this.asking.timer)
        this.asking = null
      })
      return this.#next()
    }
    if (what === 'hello') return this.hello?.(JSON.parse(await textOf(req))), end(200)
    const job = this.current?.id === id ? this.current : null
    if (!job || job.over) return end(410)
    if (get && what === 'data') {
      const a = job.data[which]
      if (!a) return end(404)
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': a.byteLength })
      return res.end(Buffer.from(a.buffer, a.byteOffset, a.byteLength))
    }
    if (what === 'answer') return this.#answer(job, Number(which), req, res)
    const body = JSON.parse(await textOf(req))
    end(200)
    if (what === 'done') {
      this.fails = 0
      job.used?.(body.ms)
      // The answers themselves are the worker's to finish with: it says when it is done.
      this.current = null
      this.#over(job)
    } else if (what === 'failed') {
      this.fails++
      this.log(`The graphics card stopped a cleanup's search, which goes on on the processor: ${body.why}`)
      this.#fail(job, body.why)
      if (this.fails >= FAILS) this.#giveUp(`the graphics card failed ${this.fails} times (${body.why})`)
      // Its device gone, the page is of no use: a new one at the next search.
      else if (body.lost) await this.#down()
    }
  }

  /** A part of an answer into its place, once the worker has taken what lay there. */
  async #answer(job, part, req, res) {
    const slot = part % STATE.slots
    while (!job.over && Atomics.load(job.state, slot) !== 0) await new Promise((r) => (job.waiting = r))
    job.waiting = null
    if (job.over) {
      req.resume()
      return res.writeHead(410).end()
    }
    let at = slot * job.ask.part * job.ask.each
    const end = at + job.ask.part * job.ask.each
    for await (const chunk of req) {
      if (at + chunk.length > end) throw new Error('an answer longer than its place')
      job.out.set(chunk, at)
      at += chunk.length
    }
    if (job.over) return res.writeHead(410).end()
    Atomics.store(job.state, slot, 1)
    Atomics.notify(job.state, slot)
    res.writeHead(200).end()
  }
}

async function textOf(req) {
  const parts = []
  for await (const c of req) parts.push(c)
  return Buffer.concat(parts).toString('utf8')
}
