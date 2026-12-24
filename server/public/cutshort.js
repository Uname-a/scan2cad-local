// SPDX-License-Identifier: AGPL-3.0-only
// What the page says of a run the app's stopping cut short (jobs.js interrupted): how far it had got, by the turns its
// checkpoint holds and the step it was at.

import { num } from './format.js'
import { t, tn } from './i18n.js'

/** The steps of a run once the part is modelled (pipeline.js stage()). */
const AFTER = ['review', 'export', 'verify', 'report']

/** Where a run stopped: 'before' the modelling, in the 'model'ling, 'after' it, or null where it is not known. stage: the step it was at. */
export const cutAt = (stage) => (!stage ? null : stage === 'model' ? 'model' : AFTER.includes(stage) ? 'after' : 'before')

/** Of a run the person cancelled, as HTML: turns paid for are spoken of only where there were any. */
export const cancelledWords = (cut) => (cut.turns ? t('This run was <b>cancelled</b>. Its last checkpoint is kept, so the turns paid for are not lost.') : t('This run was <b>cancelled</b>. Its last checkpoint is kept.'))

/** The sentences, as HTML. cut: the job's interrupted; stage: the job's own, for a run cut short before its step was kept in there. */
export function cutWords(cut, stage = null) {
  if (cut.turns) {
    return cut.cost
      ? tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling, ${cost} spent. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling, ${cost} spent. Its last checkpoint is kept.', { cost: num(cut.cost, 2) })
      : tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling. Its last checkpoint is kept.')
  }
  // No turn kept: the built-in route, which has none, or an AI model in its first few. The checkpoint is the prepared scan.
  const at = cutAt(cut.stage ?? stage)
  if (at === 'before') return t('This run was <b>cut short</b> when the app stopped, before modelling began. Its last checkpoint is kept.')
  if (at === 'model') return t('This run was <b>cut short</b> when the app stopped, while the part was being modelled. The scan is kept as it was prepared: modelling starts again from there.')
  if (at === 'after') return t('This run was <b>cut short</b> when the app stopped, after the part was modelled and before it was finished. The scan is kept as it was prepared: modelling starts again from there.')
  return t('This run was <b>cut short</b> when the app stopped. Its last checkpoint is kept.')
}
