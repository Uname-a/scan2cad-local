// SPDX-License-Identifier: AGPL-3.0-only
// The engine's page watched from outside while a call to it is out. The page
// can freeze for good in the middle of any call: seen in Chrome 159, whose
// compiler never finished the engine's sketch solver on a thread of its own,
// the page's next garbage collection waiting for that thread (STUDIO.md W68).
// Nothing asked of such a page is answered, and the engine's own time limits
// run inside it, so a run went on waiting: 34 minutes a call, one call after
// another.
//
// Silence alone does not tell a frozen page from a busy one: a patch network
// over a whole plate held the page's own thread for minutes and then came out
// right. So a page that has said nothing for a while is looked at from
// outside: where its thread has done no work at all between two looks, it
// waits for something that will not come. One still at work is left to it, as
// long as the engine lets any tool run; so is one that would work but is given
// no turn, on a computer full of other work or just awake (threadtime.js).
//
// Which page is asked and what is done with a frozen one is engine.js's.

import { stoodStill } from './threadtime.js'

/**
 * How long the page may say nothing while a call is out, ms. idle: before its thread is looked at; an idle one is
 * frozen. (Eight minutes of smoothing a scan of 4.4 million triangles, on a machine full of other work, left 11 s of
 * silence at most.) held: at work or not, past the ten minutes the engine gives a tool: its own limit could not fire.
 */
export const SILENT_MS = { idle: 15 * 1000, held: 11 * 60 * 1000 }
/** The same once a person asked for a stop, which a page that says nothing does not hear. */
export const SILENT_STOPPED_MS = { idle: 5 * 1000, held: 20 * 1000 }
/** Those that are known to hold the page's own thread for minutes, and what they had begun is given up with the page: laying patches out along a scan's creases. */
export const HOLDS_PAGE = new Set(['reverse_network_auto'])
/** The same after one of those: at work or not, it is not looked into. */
export const SILENT_HOLDING_MS = { idle: 3 * 1000, held: 3 * 1000, sure: true }
/** How often the page is looked at, and how long its thread is watched for work, ms. */
const LOOK_MS = 1000
const WORK_MS = 5000
/** Between two looks this much later than meant, ms, the computer was asleep. */
const ASLEEP_MS = 10 * 1000

/** How long a command may run in the engine unless it says otherwise, s (its registry.ts COMMAND_TIMEOUT_MS). */
const ENGINE_LIMIT_S = 600
/** Those that say otherwise, s: a round tried at several sizes. */
const OWN_LIMIT_S = { reverse_body_fillet_try: 360 }
/** Over the engine's own limit, s: a change waits as long again for one given up on before it, and two minutes for the answer. */
const MARGIN_S = ENGINE_LIMIT_S + 120
/** Many calls in one: as long as any call was given before there were limits by tool. */
const BATCH_MS = 30 * 60 * 1000

/** How long a call is waited for once the engine says it is still at work, ms: the tool's own limit in the engine, and a margin. */
export function toolLimit(tool) {
  if (tool === 'bananascan_batch') return BATCH_MS
  return ((OWN_LIMIT_S[tool] ?? ENGINE_LIMIT_S) + MARGIN_S) * 1000
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

export class PageWatch {
  /**
   * ask(): resolves once the page answers; rejects where there is no page to ask, which is not silence: a page gone is
   * found out by the call itself. Null, and nothing is watched. look(): what the page's own thread has done up to now, or
   * null where that cannot be read; still(before, after, seconds): whether it stood still for good between two of those
   * (threadtime.js). onFrozen({ idle, ms, what }): the page found frozen, what the oldest call out was;
   * it resolves to the error every call out is given.
   */
  constructor({ ask, look = async () => null, still = stoodStill, onFrozen, lookMs = LOOK_MS, workMs = WORK_MS, now = Date.now, sleep = pause }) {
    this.ask = ask
    this.look = look
    this.still = still
    this.now = now
    this.sleep = sleep
    this.onFrozen = onFrozen
    this.lookMs = lookMs
    this.workMs = workMs
    /** The calls out: { what, limits, cut, no }. */
    this.calls = new Set()
    this.looking = false
  }

  /**
   * fn(signal) with the page watched as long as it runs. Found frozen, signal is aborted, fn's answer is nobody's, and
   * this rejects with onFrozen's error. limits: how long the page may say nothing; sure: past held it is not looked into.
   */
  async over(what, fn, limits = SILENT_MS) {
    if (!this.ask) return fn(null)
    const cut = new AbortController()
    const call = { what, limits, cut }
    const frozen = new Promise((_, no) => (call.no = no))
    this.calls.add(call)
    this.#look()
    // Cut short, fn says so before the page is closed: what is told is that the page froze, or that it was cancelled.
    const answer = fn(cut.signal).then(
      (v) => (cut.signal.aborted ? frozen : v),
      (err) => (cut.signal.aborted && err?.code !== 'cancelled' ? frozen : Promise.reject(err)),
    )
    try {
      return await Promise.race([answer, frozen])
    } finally {
      this.calls.delete(call)
    }
  }

  async #look() {
    if (this.looking) return
    this.looking = true
    try {
      // The question out to the page, and how long it has been: { silent, seen }, seen the silence its thread was last looked at in.
      let out = null
      let at = this.now()
      for (;;) {
        // Before the first question too: most calls take milliseconds, and none of those is watched.
        await this.sleep(this.lookMs)
        if (!this.calls.size) return
        // The computer asleep, or this program held up, is not the page's silence: a look counts for two at most.
        const passed = this.now() - at
        const waited = Math.min(passed, 2 * this.lookMs)
        at = this.now()
        // Awake again: a page is slow at first, its memory still on the disk. It has the whole time anew.
        if (out && passed > this.lookMs + ASLEEP_MS) Object.assign(out, { silent: 0, seen: 0 })
        if (!out || out.answered) {
          out = this.#asked()
          continue
        }
        out.silent += waited
        const most = (which) => Math.min(...[...this.calls].map((c) => c.limits[which]))
        const held = out.silent >= most('held')
        if (!held && out.silent - out.seen < most('idle')) continue
        out.seen = out.silent
        const began = this.now()
        // Asked anew: the first question may have gone with a page that was opened again since.
        const again = this.#asked()
        const idle = held && [...this.calls].some((c) => c.limits.sure) ? false : await this.#idle()
        out.silent += Math.min(this.now() - began, 2 * this.workMs)
        at = this.now()
        if (again.answered) out = again
        else if ((idle || held) && !out.answered && this.calls.size) return await this.#frozen(idle, out.silent)
      }
    } finally {
      this.looking = false
      // One begun just as the last look ended.
      if (this.calls.size) this.#look()
    }
  }

  #asked() {
    const out = { answered: false, silent: 0, seen: 0 }
    const over = () => void (out.answered = true)
    Promise.resolve().then(this.ask).then(over, over)
    return out
  }

  /** Whether the page's thread stands still for good; false where that cannot be read. */
  async #idle() {
    const read = () => Promise.resolve().then(this.look).catch(() => null)
    const before = await read()
    const began = this.now()
    await this.sleep(this.workMs)
    // The computer asleep in between: nothing had its turn.
    if (before === null || this.now() - began > 2 * this.workMs) return false
    const after = await read()
    return after !== null && this.still(before, after, (this.now() - began) / 1000)
  }

  async #frozen(idle, ms) {
    const calls = [...this.calls]
    this.calls.clear()
    for (const c of calls) c.cut.abort()
    const err = await this.onFrozen({ idle, ms, what: calls[0].what })
    for (const c of calls) c.no(err)
  }
}
