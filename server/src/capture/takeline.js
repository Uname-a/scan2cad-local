// SPDX-License-Identifier: AGPL-3.0-only
// Scans taken one after another (CAPTURE.md Y83), whichever scanner program
// made them: a line for each add-on, in which each scan is copied in, or fused
// again from its frames, once the one before it is; the job it becomes then
// waits its turn in the app's own queue. So a person scans part after part, or
// ticks what was scanned before, and goes on scanning while each is worked on.
//
// Only in memory: the app stopped, what was still in line is not taken, and
// stands in the scanner's program as before.

/** Add-ons at work on a project's frames, one at a time each: a set, with free(id), done once id is not in it. */
export class Busy extends Set {
  #waiting = new Map()
  delete(id) {
    const had = super.delete(id)
    const them = this.#waiting.get(id) ?? []
    this.#waiting.delete(id)
    for (const go of them) go()
    return had
  }
  async free(id) {
    while (this.has(id)) await new Promise((go) => this.#waiting.set(id, [...(this.#waiting.get(id) ?? []), go]))
  }
}

/** onChange(id): an add-on's line is another one than it was. */
export class TakeLine {
  #lines = new Map() // id → { now: name | null, next: [{ name, run, done }] }
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange
  }

  /** run() behind those in line for the add-on. Resolves when it is over, or dropped; what it throws is its own to say. */
  add(id, name, run) {
    if (!this.#lines.has(id)) this.#lines.set(id, { now: null, next: [] })
    const line = this.#lines.get(id)
    return new Promise((done) => {
      line.next.push({ name, run, done })
      if (line.now === null) this.#go(id, line)
      else this.onChange(id)
    })
  }

  async #go(id, line) {
    for (let x = line.next.shift(); x; x = line.next.shift()) {
      line.now = x.name
      this.onChange(id)
      try {
        await x.run()
      } catch {
        /* said by run itself */
      }
      line.now = null
      x.done()
    }
    this.onChange(id)
  }

  /** What is being taken and what waits behind it, their names: { now, next }, or null for none. */
  of(id) {
    const line = this.#lines.get(id)
    return line && (line.now !== null || line.next.length) ? { now: line.now, next: line.next.map((x) => x.name) } : null
  }

  /** Those not begun taken out of the line; how many they were. */
  drop(id) {
    const gone = this.#lines.get(id)?.next.splice(0) ?? []
    for (const x of gone) x.done()
    if (gone.length) this.onChange(id)
    return gone.length
  }
}
