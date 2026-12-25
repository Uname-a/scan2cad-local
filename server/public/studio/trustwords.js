// SPDX-License-Identifier: AGPL-3.0-only
// How far a fitted element or a dimension can be trusted, in words (CAPTURE.md
// Y94): the ± the server works out (server/src/trust.js), what it rests on,
// and why there is none.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { inches, len, lenText } from '../lengths.js'

/** "± 0.004", never less than the last figure shown: rounded up. unit: '°' of an angle, 'mm' where its unit is to be said. */
export function offBy(u, unit = '') {
  // Four decimals of an inch.
  const step = unit === '°' ? 0.01 : inches() ? 0.00254 : 0.001
  const up = Math.max(1, Math.ceil(u / step - 1e-6)) * step
  return `± ${unit === '°' ? `${num(up, 2)}°` : unit ? lenText(up, 3) : len(up, 3)}`
}

/** What a ± has in it. */
export const restsOnWords = (trust) =>
  trust.scanner
    ? t('The ± is at 95 in 100: the scatter of the points, how much was seen, and the scanner’s error by its last check.')
    : t('The ± is at 95 in 100, from the scatter of the points and how much was seen. No check of the scanner is on record, so its own error is not in it.')

/** Why there is no ±, where that is of use to know; else ''. */
export function whyNone(trust) {
  if (trust?.why === 'numbers') return t('No ±: it rests on what was typed in or picked, or is made of others in a way whose error is not worked out.')
  if (trust?.why === 'cut') return t('No ±: the fit left out points nearer than three times their scatter, so what it kept looks better than the scan is. Fit it at 3, and the ± is said.')
  if (trust?.why === 'turned') return t('No ±: its direction was laid square to something, and not read off the scan.')
  if (trust?.why === 'held') return t('No ±: this size was given, and not read off the scan.')
  if (trust?.why === 'few') return t('No ±: too few points hold it.')
  return ''
}

const seen = ({ share, roundDeg, tubeDeg, spineDeg } = {}) => {
  const deg = roundDeg ?? spineDeg ?? tubeDeg
  if (deg !== undefined) return t('{deg}° of it seen', { deg: num(deg, 0) })
  return share === undefined ? '' : t('{pct} % of it seen', { pct: num(100 * share, 0) })
}

/** A fitted element's own numbers, a line each: what it rests on, its sizes, how well its place and its direction are known. */
export function elementWords(trust) {
  if (!trust) return []
  if (trust.why) return [whyNone(trust)].filter(Boolean)
  const size = (label, x) => (x ? `${label} ${lenText(x.value, 3)} ${offBy(x.u)}` : '')
  const s = trust.sizes
  return [
    [t('{n} points, {mm} of scatter', { n: num(trust.used), mm: lenText(trust.sigma, 3) }), seen(trust.coverage)].filter(Boolean).join(', '),
    ...[size('Ø', s.diameter), size(t('Tube Ø'), s.tube), size(t('Ring Ø'), s.ring), size(t('Width'), s.width), size(t('Length'), s.length)],
    [t('Its place {u}', { u: offBy(trust.place, 'mm') }), trust.lean === null ? '' : t('its direction {u}', { u: offBy(trust.lean, '°') })].filter(Boolean).join(', '),
    restsOnWords(trust),
  ].filter(Boolean)
}
