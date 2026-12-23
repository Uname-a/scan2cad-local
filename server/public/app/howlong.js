// SPDX-License-Identifier: AGPL-3.0-only
// About how long a run takes (STUDIO.md W46), as the service works it out
// from past runs like it (server howlong.js): asked once for each job as it
// stands, said as "about", and not said at all until three are known.

import { api } from './core.js'
import { aboutTime } from '../abouttime.js'
import { t, tn } from '../i18n.js'

/** What the service says for ?query: { seconds, runs, scans }, or null where it is not known. */
export async function howLong(query) {
  const about = await api(`/api/howlong?${new URLSearchParams(query)}`)
  return about.seconds ? about : null
}

// By job, as last answered: { at, about }. One not known is asked again after a while: another part may have finished.
const heard = new Map()
const AGAIN_MS = 60e3
const keyOf = (job) => `${job.id}|${job.purpose}`
/** The answer already had for a job: null where it is not known how long, undefined where it is to be asked. */
export function heardOf(job) {
  const had = heard.get(keyOf(job))
  return had && (had.about || Date.now() - had.at < AGAIN_MS) ? had.about : undefined
}
export async function howLongFor(job) {
  const had = heardOf(job)
  if (had !== undefined) return had
  // Held at once: the steps are drawn every second, and ask while the answer is on its way.
  const now = { at: Date.now(), about: null }
  heard.set(keyOf(job), now)
  now.about = await howLong({ job: job.id })
  return now.about
}

/** Before a run: how long, and by what. */
export const takesWords = (about) =>
  about.scans > 1
    ? t('Takes {about} for the {n} scans, one after the other, going by past runs like these.', { about: aboutTime(about.seconds), n: about.scans })
    : tn(about.runs, 'Takes {about}, going by {n} past run like it.', 'Takes {about}, going by {n} past runs like it.', { about: aboutTime(about.seconds) })
/** Under a run's steps, beside its time so far. */
export const usualWords = (about) => t('usually {about}', { about: aboutTime(about.seconds) })
