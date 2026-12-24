// SPDX-License-Identifier: AGPL-3.0-only
// What two tools' answers come to, in a sentence or two (STUDIO.md W41): a
// dimension measured, and a round tried at several sizes. The engine's own
// names, numbers and marks for its parts are in the copy alone.

import { t } from '../i18n.js'
import { num } from '../format.js'
import { lenAsIs, lenText, saySizes, tu } from '../lengths.js'
import { plainly } from './plaintext.js'

const ended = (s) => (!s || /[.!?]$/.test(s) ? s : `${s}.`)
const said = (...parts) => parts.map((s) => ended(saySizes(plainly(s ?? '')))).filter(Boolean).join(' ')

/** dimension_add's answer: "Plane distance: 10.4 mm", and between what, how it was read, and whether it keeps its limit. */
export function dimensionSaid(json) {
  const d = json?.dimension
  if (!d?.label) return []
  const show = (v) => (d.unit === '°' ? `${num(v, 2)}°` : lenText(v, 3))
  const v = d.verdict
  // "limit 0.05 mm", "nominal 10.400 mm +0.1 mm / −0.1 mm"
  const limit = saySizes(String(v?.allowance ?? '').replace(/^limit /, ''))
  const kept = !v ? '' : v.pass ? t('Within its limit: {limit}.', { limit }) : t('Outside its limit: {limit}.', { limit })
  return [{ head: typeof d.value === 'number' ? `${d.label}: ${show(d.value)}` : `${d.label}: ${said(d.invalid) || '–'}`, rest: [ended(d.title), said(d.detail?.replaceAll(' · ', ', ')), kept, said(v?.alarm), said(d.warning)].filter(Boolean).join(' ') }]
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
