// SPDX-License-Identifier: AGPL-3.0-only
// A sketch step's own time limit (STUDIO.md W68). The engine's page can freeze
// for good in the middle of one: seen in Chrome 159, whose compiler never
// finished the engine's sketch solver on a thread of its own, the page's next
// garbage collection waiting for that thread. Nothing asked of such a page is
// answered again, "stop the build" included, and the engine's own limits run
// in that page. So the step is given up here, and the page closed with it.

/**
 * How long a step on a sketch may take, ms. One takes 0.03 to 0.2 s, and 0.7 s was the slowest of 66 on a machine full
 * of other work (the fulcrum, 23 December): some thirty times that, and still a wait a person sits out.
 */
export const STEP_LIMIT_MS = 20000

/** How long the end of a session waits for what it was doing, ms: cut short, that ends at once unless something does not hear it. */
export const STOP_WAIT_MS = 5000

/** A promise's answer, or a refusal with code 'stuck' once ms are over, or 'cancelled' as soon as signal says so. What it answers after is nobody's. */
export function inTime(promise, { ms = null, signal = null } = {}) {
  let timer = null
  let cut = null
  const given = new Promise((_, no) => {
    const end = (code, text) => no(Object.assign(new Error(text), { code }))
    if (ms !== null) timer = setTimeout(() => end('stuck', `No answer in ${ms / 1000} s`), ms)
    if (!signal) return
    cut = () => end('cancelled', 'Cancelled')
    if (signal.aborted) cut()
    else signal.addEventListener('abort', cut, { once: true })
  })
  return Promise.race([promise, given]).finally(() => {
    clearTimeout(timer)
    if (cut) signal.removeEventListener('abort', cut)
  })
}

/** Resolves once promise has settled, either way, or ms are over: whether it settled. */
export const settledIn = (promise, ms) =>
  inTime(promise, { ms }).then(
    () => true,
    (err) => err?.code !== 'stuck',
  )
