// SPDX-License-Identifier: AGPL-3.0-only
// One question at a time, and of those asked meanwhile only the last: how the cleanup's page asks the service for a
// selection's points. A selection holds the ones it was made from, so five Grows pressed while one is worked out are
// one question more, for all five; no old answer comes in after a newer question.

export class LastOnly {
  #run
  #now = null
  #next = null

  /** run(what, signal) → its answer; signal: it is given up. */
  constructor(run) {
    this.#run = run
  }

  /** The answer, or null where another was asked after it or it was given up. of: a question of something else gives up the one running. */
  ask(what, of = null) {
    if (this.#now && this.#now.of !== of) this.drop()
    return new Promise((resolve, reject) => {
      this.#next?.resolve(null)
      this.#next = { what, of, resolve, reject }
      this.#go()
    })
  }

  /** The one running and the one waiting given up. */
  drop() {
    for (const q of [this.#now, this.#next]) q?.resolve(null)
    this.#now?.stop.abort()
    this.#now = this.#next = null
  }

  async #go() {
    if (this.#now || !this.#next) return
    const q = this.#next
    this.#now = q
    this.#next = null
    q.stop = new AbortController()
    let answer = null
    let error = null
    try {
      answer = await this.#run(q.what, q.stop.signal)
    } catch (err) {
      error = err
    }
    // Given up meanwhile: another may be running in its place.
    if (this.#now !== q) return
    this.#now = null
    if (this.#next) q.resolve(null)
    else if (error) q.reject(error)
    else q.resolve(answer)
    this.#go()
  }
}

/** Bytes sent as base64. */
export function bytesOf(text) {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
