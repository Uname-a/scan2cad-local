// SPDX-License-Identifier: AGPL-3.0-only
// The selections made on a cleanup's points, one after another, in one worker that keeps the cloud and what the last
// selections came to (selectwork.js, selectkept.js): a worker of its own for each (work.js) read the cloud and worked
// the whole selection out again from its first shape. Of one cleanup at a time, the last one asked for. It is let go,
// its memory with it, when another is asked for, after REST_MS without a selection, or at once where the cloud alone
// is more than is kept.

import { Worker } from 'node:worker_threads'
import { apart } from './work.js'

/** Kept this long after the last selection. */
const REST_MS = 3 * 60_000

const cancelled = () => Object.assign(new Error('Cancelled'), { code: 'cancelled' })
/** Whether a selection needs the cloud's pieces, which take a while the first time: such a one waits for them. */
const needsPieces = (sel) => ['piece', 'item', 'connected'].includes(sel?.kind) || Boolean(sel?.of && needsPieces(sel.of)) || (Array.isArray(sel?.parts) && sel.parts.some(needsPieces))

/** One cleanup's worker and what is asked of it, in turn. */
class One {
  #rest
  #worker = null
  #queue = []
  #running = null
  #timer = null
  #leaving = false

  constructor(jobDir, rest) {
    this.jobDir = jobDir
    this.#rest = rest
  }

  get held() {
    return this.#worker !== null
  }

  get busy() {
    return this.#running !== null
  }

  ask(args, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(cancelled())
      const a = { args, resolve, reject }
      const giveUp = () => {
        const at = this.#queue.indexOf(a)
        if (at >= 0) this.#queue.splice(at, 1)
        reject(cancelled())
      }
      signal?.addEventListener('abort', giveUp, { once: true })
      this.#queue.push(a)
      this.#next()
    })
  }

  /** Let go once what was asked is answered. */
  leave() {
    this.#leaving = true
    if (!this.#running) this.#end()
  }

  #end() {
    clearTimeout(this.#timer)
    const w = this.#worker
    this.#worker = null
    w?.terminate()
  }

  #start() {
    const w = new Worker(new URL('./selectwork.js', import.meta.url), { workerData: { jobDir: this.jobDir } })
    const gone = (err) => {
      if (this.#worker !== w) return
      const a = this.#running
      this.#worker = this.#running = null
      a?.reject(err)
      this.#next()
    }
    w.on('message', ({ result, error, code, over }) => {
      if (this.#worker !== w) return
      const a = this.#running
      this.#running = null
      if (error === undefined) a.resolve(result)
      else a.reject(Object.assign(new Error(error), code ? { code } : {}))
      if (over) this.#end()
      this.#next()
    })
    w.once('error', gone)
    w.once('exit', (code) => gone(new Error(`The selection’s worker stopped before it finished (exit ${code})`)))
    return w
  }

  #next() {
    clearTimeout(this.#timer)
    if (this.#running) return
    const a = this.#queue.shift()
    if (!a) {
      if (this.#leaving) return this.#end()
      // Held for the next one, but the app does not stay up for it.
      this.#worker?.unref()
      this.#timer = setTimeout(() => this.#end(), this.#rest)
      this.#timer.unref()
      return
    }
    this.#running = a
    this.#worker ??= this.#start()
    this.#worker.ref()
    this.#worker.postMessage(a.args)
  }
}

export class SelectSession {
  #rest
  #one = null

  constructor({ restMs = REST_MS } = {}) {
    this.#rest = restMs
  }

  /** Whether a cloud is held. */
  get held() {
    return this.#one?.held ?? false
  }

  #of(jobDir) {
    if (this.#one?.jobDir !== jobDir) {
      this.#one?.leave()
      this.#one = new One(jobDir, this.#rest)
    }
    return this.#one
  }

  /**
   * What previewSelection (clean.js) answers. One given up (signal) before its turn is never worked out. A plain shape
   * asked for while something long is worked out does not wait for it: a worker of its own finds it.
   */
  select(jobDir, { selection, first, box }, { signal } = {}) {
    const one = this.#of(jobDir)
    if (one.busy && !needsPieces(selection)) return apart('select', { jobDir, selection, first, box }, { signal })
    return one.ask({ selection, first, box }, signal)
  }

  /** The cloud read, its pieces told apart and, with by (mm), sorted to grow by it, before the first Item or Piece asks for them. */
  prepare(jobDir, by = null) {
    return this.#of(jobDir).ask({ prepare: true, by })
  }

  /** The cloud let go, once what was asked is answered. */
  close() {
    this.#one?.leave()
    this.#one = null
  }
}
