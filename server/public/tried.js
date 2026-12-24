// SPDX-License-Identifier: AGPL-3.0-only
// What "Try it first" found, in words (ROADMAP C2; server pipeline.js runEdit).

import { t } from './i18n.js'
import { lenAsIs, saySizes, tu } from './lengths.js'

const pct = (x) => (x == null ? '?' : x)

/** A try in words, and whether the change can be made: { text, make }. p: the job's preview. */
export function triedWords(p) {
  const text = p.broken
    ? t('This change cannot be made: {why}', { why: p.broken.map((b) => `${b.name} (${saySizes(b.message)})`).join('; ') })
    : !p.solid
      ? t('Tried: after this change the part is no closed solid. Nothing was kept.')
      : tu('Tried: {before} % → {after} % of the scan within ±{T} mm ({changes}). Nothing was kept yet.', { before: pct(p.before?.withinT), after: pct(p.after?.withinT), T: lenAsIs(p.T), changes: saySizes((p.changes ?? []).join('; ')) })
  return { text, make: Boolean(p.solid) }
}
