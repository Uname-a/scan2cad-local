// SPDX-License-Identifier: AGPL-3.0-only
// What was measured on a scan checked against its CAD part (server measureset.js, CAPTURE.md Y48), in the window's
// words: a value with its own ±, its verdict, and the part's sentence where it is these that decide it. No page is
// needed here, so the tests read it as it is.

import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'

export const KINDS = ['points', 'faces', 'sizes']
/** What was read of a kind, item by item (result.inspect). */
export const readOf = (inspect, kind) => (kind === 'points' ? inspect?.points?.points : inspect?.[kind]?.list) ?? []

/** An item's verdict as a word and a colour: { text, cls }. */
export function itemVerdict(x) {
  if (x.gone) return { text: t('not on this CAD part'), cls: 'warn' }
  return { in: { text: t('within'), cls: 'ok' }, out: { text: t('outside'), cls: 'bad' }, untold: { text: t('cannot be told'), cls: 'warn' }, none: { text: t('no scan there'), cls: 'dim' } }[x.verdict] ?? { text: '—', cls: 'dim' }
}

const deg = (v) => `${num(v, 2)}°`
/** An item's value with its own ±, and what it is held to: { value, limits }. */
export function itemValue(kind, x) {
  const by = x.kind === 'angle' ? deg : (v) => len(v, 3)
  if (kind === 'points') return { value: x.deviationMm == null ? '—' : tu(x.u == null ? '{v} mm' : '{v} ± {u} mm', { v: signed(x.deviationMm, by), u: by(x.u ?? 0) }), limits: tu('±{T} mm', { T: by(x.tolMm) }) }
  if (kind === 'faces') return { value: x.withinPct == null ? '—' : t('{pct} % within', { pct: num(x.withinPct, 1) }), limits: tu('±{T} mm', { T: by(x.tolMm) }) }
  const unit = x.kind === 'angle' ? (s) => s : (s) => tu('{v} mm', { v: s })
  const value = x.value == null ? '—' : unit(`${x.kind === 'diameter' ? 'Ø' : ''}${by(x.value)} ± ${by(x.u)}`)
  const limits = x.lower == null ? t('at most {v}', { v: by(x.upper) }) : x.upper == null ? t('at least {v}', { v: by(x.lower) }) : t('{a} to {b}', { a: by(x.lower), b: by(x.upper) })
  return { value, limits }
}
/** With its sign, but for one that reads as nothing at the figures shown. */
const signed = (v, by) => {
  const s = by(Math.abs(v))
  return `${!/[1-9]/.test(s) ? '' : v > 0 ? '+' : '−'}${s}`
}

const SAID = { points: [mark('{n} named point outside its tolerance'), mark('{n} named points outside their tolerance')], faces: [mark('{n} face outside its tolerance'), mark('{n} faces outside their tolerance')], sizes: [mark('{n} size outside its limits'), mark('{n} sizes outside their limits')] }

/**
 * The part's sentence where what was measured on it decides the verdict and the whole part's own share does not:
 * { cls, text }, or null (app/detail.js verdictOf says it then).
 */
export function measuredVerdict(result) {
  const i = result?.inspect
  const iv = i?.verdict
  if (!iv || !i.whole || iv.pass === i.whole.pass) return null
  const names = (v) => KINDS.flatMap((k) => readOf(i, k).filter((x) => x.verdict === v).map((x) => x.name))
  const some = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ', …' : ''}`
  const whole = tu('The scan as a whole: {pct} % within ±{T} mm of {file}.', { pct: num(i.whole.withinT, 1), T: len(i.whole.T), file: i.reference })
  if (iv.pass === false) {
    const out = KINDS.map((k) => [k, readOf(i, k).filter((x) => x.verdict === 'out').length]).filter(([, n]) => n)
    return { cls: 'look', text: `${t('Fail: {what} ({names}).', { what: out.map(([k, n]) => tn(n, ...SAID[k])).join('; '), names: some(names('out')) })} ${whole}` }
  }
  const open = names('untold')
  return { cls: 'close', text: `${open.length ? t('Cannot be told: {names} lie within their own ± of a limit.', { names: some(open) }) : t('Cannot be told: {names} could not be read off the scan.', { names: some(names('none')) })} ${whole}` }
}
