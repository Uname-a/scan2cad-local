// SPDX-License-Identifier: AGPL-3.0-only
// Where the reason stands that a change to a finished part was not made
// (STUDIO.md W54): beside what it was asked with where the person still is, else
// once at the part's head, when the part is next shown. No page is needed
// here, so the tests read it as it is; app/refusals.js shows it.

/** The reasons seen kept, of as many parts. */
const KEPT = 100

/** The engine's words without its code before them: "The change was not made: invalid_input: rows: …". */
const plainWords = (text) => String(text).replace(/(^|: )[a-z]+(?:_[a-z]+)+: /, '$1')

/**
 * What stands of the last change refused: { text, key }, or null. key tells it from an earlier one of the same words. A
 * change the app's stopping cut short has a line of its own, with a button to make it again.
 */
export const refusalOf = (job, finished) => (job?.error && finished.includes(job.status) && !job.interrupted ? { text: plainWords(job.error), key: `${job.finished} ${job.error}` } : null)

/**
 * Where it is said: 'box', beside what the change was asked with; 'head', at the part's head; or null. sent: the change
 * went from this page, which waited for its end; boxSeen: its box can be seen there; seen: the keys of those said, by part.
 */
export function whereSaid(job, refusal, { sent = false, boxSeen = false, seen = {} } = {}) {
  if (!refusal) return null
  if (sent) return boxSeen ? 'box' : 'head'
  return seen[job.id] === refusal.key ? null : 'head'
}

/** The keys seen with this one among them, the part last seen at the end; the oldest let go. */
export function nowSeen(seen, job, refusal) {
  const { [job.id]: _was, ...rest } = seen
  return Object.fromEntries([...Object.entries(rest), [job.id, refusal.key]].slice(-KEPT))
}
