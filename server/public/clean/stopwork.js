// SPDX-License-Identifier: AGPL-3.0-only
// Stop, beside the sentence under the cleanup's view: there while the service
// works out something asked of the cleanup shown that takes a while (a step
// played, dots looked for), and it is then given up, the cleanup as it was
// (AUDIT-2026-11-30 C1). What the AI model is asked is not among it.

/** Shown once something has taken this long, ms: most is done sooner. */
export const AFTER_MS = 1500

/** The cleanup a request is worked out for, or null where there is nothing of it to stop. */
export const workOf = (url) => /^\/api\/jobs\/([\w-]+)\/clean\/(?!ai\b|stop\b|report\b)/.exec(url)?.[1] ?? null

/**
 * button: Stop. shown(): the id of the cleanup shown. ask(url, opts): a request to the service, its answer. Returns
 * ask, with Stop shown while what it asks for is worked out.
 */
export function initStop(button, { shown, ask, now = () => Date.now(), later = setTimeout }) {
  const going = new Set()
  const show = () => {
    const id = shown()
    button.hidden = ![...going].some((g) => g.id === id && now() - g.since >= AFTER_MS)
    if (button.hidden) button.disabled = false
  }
  button.onclick = async () => {
    // Asked once: what it stops then answers for itself, that it was stopped.
    button.disabled = true
    await ask(`/api/jobs/${shown()}/clean/stop`, { method: 'POST', body: '{}' }).catch(() => {})
  }
  return (url, opts) => {
    const answer = ask(url, opts)
    const id = workOf(url)
    if (!id) return answer
    const g = { id, since: now() }
    going.add(g)
    later(show, AFTER_MS)
    const over = () => {
      going.delete(g)
      show()
    }
    answer.then(over, over)
    return answer
  }
}
