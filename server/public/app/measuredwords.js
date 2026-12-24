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
  const value = x.value == null ? '—' : unit(`${{ diameter: 'Ø', radius: 'R' }[x.kind] ?? ''}${by(x.value)} ± ${by(x.u)}`)
  const limits = x.lower == null ? t('at most {v}', { v: by(x.upper) }) : x.upper == null ? t('at least {v}', { v: by(x.lower) }) : t('{a} to {b}', { a: by(x.lower), b: by(x.upper) })
  return { value, limits }
}
/** With its sign, but for one that reads as nothing at the figures shown. */
const signed = (v, by) => {
  const s = by(Math.abs(v))
  return `${!/[1-9]/.test(s) ? '' : v > 0 ? '+' : '−'}${s}`
}

/** Why the scan could not be set by its datums (result.inspect.datums), in words. */
export function datumsWhy(d) {
  if (d.gone?.length) return t('{which} not on this CAD part', { which: d.gone.join(', ') })
  if (d.missing?.length) return t('no scan on {which}', { which: d.missing.join(', ') })
  return d.letter ? t('{which} does not set the part', { which: d.letter }) : t('the CAD part’s faces could not be read')
}
/** The datums as a line of the list: { value, limits, text, cls }. */
export function datumsLine(d) {
  if (!d.set) return { value: '—', limits: '', text: datumsWhy(d), cls: 'warn' }
  return { value: tu('{mm} mm and {deg}° from the best fit', { mm: len(d.movedMm, 3), deg: num(d.turnedDeg, 3) }), limits: tu('own ± up to {u} mm', { u: len(d.u, 3) }), text: t('set'), cls: 'ok' }
}

const GROUPS = [['cylinder', mark('Holes and pins')], ['slot', mark('Slots and keys')], ['cone', mark('Cones')], ['sphere', mark('Spheres')], ['circle', mark('Circles')], ['plane', mark('Flat faces')]]
/** Every feature read off the scan (server measured.js readFeatures) by kind, round ones first: [{ head, list }]. */
export const featureGroups = (features) => GROUPS.map(([kind, head]) => ({ head: t(head), list: features.filter((f) => f.kind === kind) })).filter((g) => g.list.length)
const FEATURE = { cylinder: mark('Cylinder {n}'), cone: mark('Cone {n}'), sphere: mark('Sphere {n}'), circle: mark('Circle {n}'), plane: mark('Plane {n}'), slot: mark('Slot {n}') }
export const featureName = (f) => t(FEATURE[f.kind], { n: f.id.slice(f.kind.length) })
/** One of them as a line of the list: { value (with its ±), nominal, more }. */
export function featureLine(f) {
  if (f.kind === 'slot') return slotLine(f)
  const cone = f.kind === 'cone'
  const by = cone ? deg : (v) => len(v, 3)
  const unit = (s) => (cone ? s : tu('{v} mm', { v: s }))
  const round = cone || f.kind === 'plane' ? '' : 'Ø'
  const nominal = f.kind === 'plane' ? '' : t('CAD {v}', { v: `${round}${by(f.nominal)}` })
  if (!f.read) return { value: t('no scan there'), nominal, more: '' }
  const value = unit(`${f.kind === 'plane' ? signed(f.value, by) : `${round}${by(f.value)}`} ± ${by(f.u)}`)
  const more = [
    f.kind === 'plane' ? t('off the CAD part, outward +') : { bore: t('a hole'), boss: t('a pin') }[f.side],
    f.off === undefined ? '' : tu('its place {v} ± {u} mm off', { v: len(f.off, 3), u: len(f.offU, 3) }),
    f.leanDeg === undefined ? '' : t('leans {v}°', { v: num(f.leanDeg, 3) }),
    t('{pct} % of it seen', { pct: Math.round(f.seenPct) }),
  ]
  return { value, nominal, more: more.filter(Boolean).join('; ') }
}

/** A slot as a line of the list: its width by its length, the larger of the two ±, and each with its own when pointed at. */
function slotLine(f) {
  const by = (v) => len(v, 3)
  const nominal = t('CAD {v}', { v: `${by(f.nominal)} × ${by(f.lengthNominal)}` })
  if (!f.read) return { value: t('no scan there'), nominal, more: '' }
  const more = [
    { bore: t('a slot'), boss: t('a key') }[f.side],
    tu('{v} ± {u} mm wide', { v: by(f.value), u: by(f.u) }),
    tu('{v} ± {u} mm long over its ends', { v: by(f.length), u: by(f.lengthU) }),
    tu('its middle {v} ± {u} mm off', { v: by(f.off), u: by(f.offU) }),
    t('{pct} % of it seen', { pct: Math.round(f.seenPct) }),
  ]
  return { value: tu('{v} mm', { v: `${by(f.value)} × ${by(f.length)} ± ${by(Math.max(f.u, f.lengthU))}` }), nominal, more: more.join('; ') }
}

const SAID = { points: [mark('{n} named point outside its tolerance'), mark('{n} named points outside their tolerance')], faces: [mark('{n} face outside its tolerance'), mark('{n} faces outside their tolerance')], sizes: [mark('{n} size outside its limits'), mark('{n} sizes outside their limits')] }

/**
 * The part's sentence where what was measured on it decides the verdict and the whole part's own share does not:
 * { cls, text }, or null (app/detail.js verdictOf says it then).
 */
export function measuredVerdict(result) {
  const i = result?.inspect
  const iv = i?.verdict
  if (!iv || !i.whole) return null
  const d = i.datums
  if (d && !d.set) return { cls: 'close', text: t('Cannot be told: the scan could not be set by its datums ({why}), so nothing was read from them.', { why: datumsWhy(d) }) }
  // Set by its datums, the whole part is judged as it lies by them, not by the best fit.
  const own = d?.verdict ?? i.whole
  if (iv.pass === own.pass) {
    if (!d) return null
    const vars = { pct: num(d.withinT, 1), T: len(own.T), file: i.reference, mark: num(own.passPct), u: len(d.u, 3) }
    if (iv.pass === null) return { cls: 'close', text: tu('Cannot be told: set by its datums A, B and C, {pct} % of the scan is within ±{T} mm of {file}, against the {mark} % it takes to pass, and the datums’ own ±{u} mm and the scanner’s error could take it either way.', vars) }
    return iv.pass ? { cls: 'good', text: tu('Pass: set by its datums A, B and C, {pct} % of the scan is within ±{T} mm of {file}.', vars) } : { cls: 'look', text: tu('Fail: set by its datums A, B and C, {pct} % of the scan is within ±{T} mm of {file}, under the {mark} % it takes to pass.', vars) }
  }
  const names = (v) => KINDS.flatMap((k) => readOf(i, k).filter((x) => x.verdict === v).map((x) => x.name))
  const some = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ', …' : ''}`
  const share = { pct: num(own.withinT, 1), T: len(own.T), file: i.reference }
  const whole = d ? tu('The scan as a whole, set by its datums: {pct} % within ±{T} mm of {file}.', share) : tu('The scan as a whole: {pct} % within ±{T} mm of {file}.', share)
  if (iv.pass === false) {
    const out = KINDS.map((k) => [k, readOf(i, k).filter((x) => x.verdict === 'out').length]).filter(([, n]) => n)
    return { cls: 'look', text: `${t('Fail: {what} ({names}).', { what: out.map(([k, n]) => tn(n, ...SAID[k])).join('; '), names: some(names('out')) })} ${whole}` }
  }
  const open = names('untold')
  return { cls: 'close', text: `${open.length ? t('Cannot be told: {names} lie within their own ± of a limit.', { names: some(open) }) : t('Cannot be told: {names} could not be read off the scan.', { names: some(names('none')) })} ${whole}` }
}
