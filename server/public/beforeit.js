// SPDX-License-Identifier: AGPL-3.0-only
// What is asked before a run is cancelled or a part built again: only where
// something would be lost, and what (app/jobactions.js).

import { t, tn } from './i18n.js'

/**
 * Before Cancel: { text, ok, cancel }, or null to cancel at once. A change to a finished part has none of the build's
 * turns, and leaves no checkpoint: it is asked about only where an AI model makes it. asking: this page sent it in words.
 */
export function cancelWords(job, asking = false) {
  if (job.status !== 'running') return null
  if (job.result) return ['instruction', 'model'].includes(job.stage) || asking ? { text: t('Cancel this change? The part stays as it was.'), ok: t('Cancel the change'), cancel: t('Go on') } : null
  const turns = job.usage?.turns ?? 0
  return turns ? { text: tn(turns, 'Cancel this run after {n} turn of modelling? Its last checkpoint is kept: you can pick up from there.', 'Cancel this run after {n} turns of modelling? Its last checkpoint is kept: you can pick up from there.') } : null
}

/** The changes under Features that a build anew has no place for: edits, those made and not sent; kept, those offered. The words that say so, or ''. */
export const letGoWords = ({ edits = 0, kept = 0 } = {}) => (edits || kept ? t('Your changes under Features are not made yet, and are let go.') : '')

/** Before Build again: the words, or null where there is nothing to replace. model: what makes it, where it is paid for; lost: letGoWords. */
export function againWords(job, paid, lost = '') {
  if (!(job.outputs ?? []).length) return null
  return [paid?.length ? t('Build this part again with {model}? Its STEP, STL and report are replaced, and the AI model is paid for again.', { model: paid.join(' + ') }) : t('Build this part again? Its STEP, STL and report are replaced.'), lost].filter(Boolean).join(' ')
}
