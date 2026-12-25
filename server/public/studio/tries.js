// SPDX-License-Identifier: AGPL-3.0-only
// What a box of Studio tries on the part before it is kept (closeform.js,
// copyform.js): several features of the engine's, laid on the part as it stood
// before the box, shown, and taken back as one. Left in the middle, or asked for
// otherwise meanwhile, the rest of it is not made and what was made is undone. No
// page needed: node tests it.

import { t } from '../i18n.js'
import { plainly } from './plaintext.js'
import { openEdges } from './rims.js'
import { joinSteps, session } from './session.js'

/** What closing.js works through, its calls made by call. */
export const through = (call) => ({
  call,
  rims: async (body) => openEdges((await call('reverse_body_describe', body === null ? {} : { body })).json),
  bodies: () => session.state.bodies,
})

/**
 * What a box tries on the part: run(fn) lays fn's work on it as it stood before the box, undo() takes it back. fn is given the
 * engine's calls to make it by (and closing.js's io): left in the middle, or asked for otherwise, it gets no further than the
 * call under way; stop, where given, ends that too, for one that is long. Asked for while one is worked out, another is let go,
 * or with last comes in its place.
 */
export function tries(host, said, { call, leave, stop = null }) {
  /** top: the steps with what was laid; seen: the view shows what was tried; leaving: it is being taken back; work: what is under way. */
  const now = { steps: 0, top: 0, mark: null, laid: false, busy: false, gone: false, seen: false, leaving: false, work: null }
  let next = null
  /** The Stops there had been when this began. */
  let stops = 0
  const halted = () => now.gone || now.leaving || next !== null
  const guarded = async (tool, args) => {
    // Another of the window's calls under way would have it refused, which is no answer to what is asked.
    while (session.busy && !halted()) await new Promise((r) => setTimeout(r, 50))
    if (halted()) throw new Error('left')
    const r = await call(tool, args)
    // No refusal of the engine's, to be tried otherwise.
    if (r.lost) throw Object.assign(new Error(plainly(r.error)), { lost: true })
    if (r.stopped || session.stops !== stops) throw Object.assign(new Error(t('Stopped.')), { stopped: true })
    return r
  }
  async function back() {
    if (now.mark && session.state.steps > now.steps) {
      const r = await call('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
    }
    now.laid = false
  }
  function run(fn, { last = false } = {}) {
    if (now.busy) return last ? ((next = fn), now.work) : undefined
    now.busy = true
    return (now.work = (async () => {
      for (let f = fn; f && !now.gone && !now.leaving; f = next) {
        next = null
        await one(f)
        if (session.stops !== stops) break
      }
      next = null
      now.busy = false
      if (now.gone) return
      host.sync()
      if (now.leaving) return
      now.seen = now.laid
      await host.shape()
    })())
  }
  async function one(fn) {
    stops = session.stops
    host.say('')
    said.textContent = t('Working it out…')
    host.sync()
    try {
      await back()
      now.steps = session.state.steps
      now.mark = (await call('history_checkpoint')).json?.checkpoint ?? null
      if (!now.mark) throw new Error(t('The engine does not answer.'))
      const r = await fn(guarded, through(guarded))
      if (halted()) throw new Error('left')
      now.laid = r.stands
      if (!r.stands) await back()
      now.top = session.state.steps
      joinSteps(now.steps, now.top)
      said.textContent = r.text
    } catch (err) {
      said.textContent = ''
      // Started afresh, the engine holds the part as it was last saved: there is nothing to go back to.
      if (err.lost) now.mark = null
      if (!now.leaving && (err.stopped || !halted())) host.say(err.message, err.stopped ? { warn: true } : { bad: true })
      await back().catch(() => {})
    }
  }
  /** What was laid is on the part still: Undo in the window's head takes it off under the box, Redo puts it back. */
  const stands = () => now.laid && session.state.steps >= now.top
  return {
    now,
    run,
    stands,
    form: {
      ready: () => stands() && !now.busy,
      // Nothing laid (a feature opened again and left as it is): no step of the box's to be one with others.
      make: async () => ({ ok: true, json: null, from: stands() ? now.steps : session.state.steps }),
      async undo() {
        now.leaving = true
        if (now.busy) stop?.().catch(() => {})
        try {
          await now.work
          await back()
        } finally {
          now.leaving = false
        }
        if (now.seen) await host.shape()
        now.seen = false
        return true
      },
      dispose() {
        now.gone = true
        leave()
      },
    },
  }
}
