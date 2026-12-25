// SPDX-License-Identifier: AGPL-3.0-only
// What some tools' answers come to, in a sentence or two (STUDIO.md W41): a
// dimension measured, a scan laid on reference points (CAPTURE.md Y47), and a
// round tried at several sizes. The engine's own
// names, numbers and marks for its parts are in the copy alone.

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { areaNum, lenAsIs, lenText, saySizes, tu, unitWord } from '../lengths.js'
import { plainly } from './plaintext.js'
import { offBy, restsOnWords, whyNone } from './trustwords.js'

const ended = (s) => (!s || /[.!?]$/.test(s) ? s : `${s}.`)
const said = (...parts) => parts.map((s) => ended(saySizes(plainly(s ?? '')))).filter(Boolean).join(' ')

/**
 * dimension_add's answer: "Plane distance: 10.4 mm", and between what, how it was read, and whether it keeps its limit.
 * A straightness or a run-out the scan did not show all of is the least it can be (atLeast), "≥"; within its limit it
 * has pass null and why (untold): neither kept nor broken. trust: how far it can be trusted (server/src/trust.js): its ±
 * beside it, and a limit that ± reaches over is one that cannot be told.
 */
export function dimensionSaid(json, { trust = null } = {}) {
  const d = json?.dimension
  if (!d?.label) return []
  const show = (v) => (d.unit === '°' ? `${num(v, 2)}°` : lenText(v, 3))
  const v = d.verdict
  // "limit 0.05 mm", "nominal 10.400 mm +0.1 mm / −0.1 mm"
  const limit = saySizes(String(v?.allowance ?? '').replace(/^limit /, ''))
  const over = trust?.verdict === 'untold' && v && (v.pass === true || v.pass === false)
  const kept = !v ? '' : over ? t('Whether it is within its limit cannot be told, its ± reaches over it: {limit}.', { limit }) : v.pass === true ? t('Within its limit: {limit}.', { limit }) : v.pass === false ? t('Outside its limit: {limit}.', { limit }) : t('Whether it is within its limit cannot be told: {limit}.', { limit })
  // The engine's own opening words, said already.
  const why = v && v.pass !== true && v.pass !== false ? said(String(v.untold ?? '').replace(/^cannot be told: (.)/, (_, c) => c.toUpperCase())) : ''
  // Its furthest points apart: 0.015 mm of scatter reads a run-out of 0.10 as 0.18 (server/bench/tolerances.mjs).
  const noisy = typeof d.value === 'number' && /^(form-straightness|runout-)/.test(d.type ?? '') ? t('Read point by point, with the scan’s own noise in it: the part itself can be better.') : ''
  return [{ head: typeof d.value === 'number' ? `${d.label}: ${d.atLeast ? '≥ ' : d.atMost ? '≤ ' : ''}${show(d.value)}${trust?.u ? ` ${offBy(trust.u, d.unit)}` : ''}` : `${d.label}: ${said(d.invalid) || '–'}`, rest: [ended(d.title), said(d.detail?.replaceAll(' · ', ', ')), kept, why, over ? '' : said(v?.alarm), trust?.u ? restsOnWords(trust) : whyNone(trust), said(d.atLeast ?? d.atMost), said(d.warning), noisy].filter(Boolean).join(' ') }]
}

/** dimension_caliper's answer: the width between the jaws; it rests on the scan's highest points, so its noise is in it. */
export function caliperSaid(json) {
  const [x] = dimensionSaid(json)
  return x ? [{ ...x, rest: [x.rest, typeof json.dimension.value === 'number' ? t('It rests on the scan’s highest points: with a rough scan it reads a little large over a wall, a little small in a gap.') : ''].filter(Boolean).join(' ') }] : []
}

/** align_references' answer: how well the scan lies on its references as a whole, then how far each is off, one held no way at all as only read. */
export function referencesSaid(json) {
  if (!json?.references?.length) return []
  const mm = (v) => lenText(v, 3)
  const each = json.references.map((r) => {
    const at = r.off.map((v, i) => `${'XYZ'[i]} ${mm(v)}`).join(', ')
    return r.weight === 0 ? t('{name}, read only: off by {at}.', { name: r.name, at }) : t('{name}: {held} off where it is held ({at}).', { name: r.name, held: mm(r.held), at })
  })
  return [{ head: t('The scan lies on its reference points to {rms} (RMS).', { rms: mm(json.rms) }), rest: each.join(' ') }]
}

/** A face replaced: how far the new one lies off the old, out of the body or into it, and what was healed over first. */
export function replacedSaid(json) {
  const r = json?.result?.replaced
  if (!r) return ''
  const [least, most] = r.off.map((v) => lenText(v, 2))
  return [r.off[0] === r.off[1] ? t('The new face lies {off} off the old one.', { off: most }) : t('The new face lies {least} to {most} off the old one.', { least, most }), r.healed ? tn(r.healed, '{n} face beside it was healed over first.', '{n} faces beside it were healed over first.') : ''].filter(Boolean).join(' ')
}

/** Faces split: how many pieces there are of them now. */
export const partedSaid = (json) => (json?.result?.parted ? tn(json.result.parted.pieces.length, 'It is one face still.', 'It is {n} faces now.') : '')

/** A face untrimmed: how large its surface is now, what went of its edges, and how far it was carried on. */
export function untrimmedSaid(json) {
  const r = json?.result?.untrimmed
  if (!r) return ''
  const [area, from] = [r.area, r.from].map((v) => `${areaNum(v, v < 10 ? 2 : 0)} ${unitWord('mm²')}`)
  return [
    t('The surface is {area}, where the face is {from}.', { area, from }),
    r.holes ? tn(r.holes, 'One hole is closed.', '{n} holes are closed.') : '',
    r.outer === 'kept' ? t('Its outer edge is as it was.') : r.by > 0 ? (r.outer === 'part' ? t('It goes on past the edges picked by {by}.', { by: lenText(r.by, 2) }) : t('It goes on past the face by {by}.', { by: lenText(r.by, 2) })) : '',
    r.toPoint ? t('The cone ends in its point.') : '',
  ].filter(Boolean).join(' ')
}

/** What the engine's sentence says beyond the sizes, which are said here with their unit: earlier rounds in the way, a crash. */
const MORE = [/\bBuilds at (?:none tried|[\d., ]+)\. ?/, /\bFails at [\d., ]+\. ?/, /\bNot tried, out of time: [\d., ]+\. ?/, /\bNothing was kept; .*$/]
/** A message that is the kernel's alone: "Filleting: operation failed [faulty edges: 26311]". */
const KERNEL = /^[A-Z]\w+ing: /

/** reverse_body_fillet_try's answer: the sizes that build, those that do not and why, those there was no time for. */
export function roundsSaid(json) {
  const tries = json?.tries ?? []
  if (!tries.length) return []
  const at = (list) => tu('{n} mm', { n: list.map((x) => lenAsIs(x.size, 3)).join(', ') })
  const [built, failed, left] = [(x) => x.builds, (x) => x.tried !== false && !x.builds, (x) => x.tried === false].map((is) => tries.filter(is))
  const why = (list, key) => said(...new Set(list.map((x) => x[key]).filter((s) => s && !KERNEL.test(s))))
  const out = []
  if (built.length) out.push({ head: t('It builds at {sizes}.', { sizes: at(built) }), rest: [built.length > 1 ? t('The largest that builds is {size}.', { size: at([built.reduce((a, b) => (b.size > a.size ? b : a))]) }) : '', why(built, 'note')].filter(Boolean).join(' ') })
  if (failed.length) out.push({ head: t('It does not build at {sizes}.', { sizes: at(failed) }), rest: why(failed, 'message') })
  if (left.length) out.push({ head: t('There was no time to try {sizes}.', { sizes: at(left) }), rest: '' })
  const more = said(MORE.reduce((s, is) => s.replace(is, ''), json.status ?? '').trim())
  out.at(-1).rest = [out.at(-1).rest, more, t('Nothing was kept: the part is as it was.')].filter(Boolean).join(' ')
  return out
}
