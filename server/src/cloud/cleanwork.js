// SPDX-License-Identifier: AGPL-3.0-only
// What the page asks of a cleanup, worked out in workers (work.js) one at a
// time a cleanup, each stoppable, and stopped by itself where it runs past any
// time it should take (AUDIT-2026-11-30 C1): asked over and over, the page had
// as many workers going as it asked for, each with the cloud in memory, and
// one that did not end held the cleanup until the app was closed.

import { apart, givenUp } from './work.js'

export class CleanWork {
  #run
  /** What each cleanup (its folder) has going and waiting, in turn; the first is the one going. */
  #of = new Map()

  /** run: a task in a worker (work.js apart). */
  constructor({ run = apart } = {}) {
    this.#run = run
  }

  /**
   * One task in a worker of its own, once those asked of this cleanup before it are done. signal: given up, it is not
   * begun, or is stopped. limit: ms without a word from it, past which it is stopped.
   */
  ask(jobDir, task, args, { log, signal, limit } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(givenUp())
      const stop = new AbortController()
      const a = { task, args, log, limit, stop, resolve, reject, going: false }
      a.drop = () => this.#giveUp(jobDir, a, givenUp())
      a.done = () => signal?.removeEventListener('abort', a.drop)
      signal?.addEventListener('abort', a.drop, { once: true })
      const line = this.#of.get(jobDir) ?? []
      this.#of.set(jobDir, line)
      line.push(a)
      this.#next(jobDir)
    })
  }

  /** What is going and what waits, given up: whether there was anything. */
  stop(jobDir) {
    const line = [...(this.#of.get(jobDir) ?? [])]
    // Those waiting first: none is begun as the one before it ends.
    for (const a of line.reverse()) this.#giveUp(jobDir, a, givenUp('stopped'))
    return line.length > 0
  }

  #giveUp(jobDir, a, err) {
    if (a.going) return a.stop.abort(err)
    const line = this.#of.get(jobDir)
    const at = line?.indexOf(a) ?? -1
    if (at < 0) return
    line.splice(at, 1)
    a.done()
    a.reject(err)
  }

  #next(jobDir) {
    const line = this.#of.get(jobDir)
    const a = line[0]
    if (!a) return void this.#of.delete(jobDir)
    if (a.going) return
    a.going = true
    const over = (fn) => (v) => {
      line.shift()
      a.done()
      fn(v)
      this.#next(jobDir)
    }
    this.#run(a.task, a.args, { log: a.log, signal: a.stop.signal, limit: a.limit, whole: true }).then(over(a.resolve), over(a.reject))
  }
}
