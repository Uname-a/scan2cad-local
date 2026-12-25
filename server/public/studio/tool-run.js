// SPDX-License-Identifier: AGPL-3.0-only
// What a tool's box sends and what comes back, without the page (STUDIO.md
// W21, W23): a ribbon entry's schema as its form is to draw it, the arguments
// made of what the form holds, and an engine refusal read into the fields it
// names. toolbox.js uses it; nothing here draws.

import { t, tn } from '../i18n.js'
import { helpsFor } from './fieldwords.js'
import { changesOf, fieldsOf, labelOf } from './formmodel.js'
import { forPerson, plainly } from './plaintext.js'

export { plainly } from './plaintext.js'

/** What no box shows: how the answer is worded or carried, which the box decides. */
const NEVER = ['inline']

const pointOf = (description) => ({ type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description })

/** The schema a box draws, from the tool's or the kind's own and what its ribbon entry says of it. */
export function schemaFor(entry, schema) {
  let s = entry?.reshape ? entry.reshape(schema) : schema
  const properties = { ...s.properties }
  for (const [key, n] of Object.entries(entry?.places ?? {})) {
    const said = `A point on the scan, mm. ${properties[key]?.description ?? ''}`.trim()
    properties[key] = n === 1 ? pointOf(said) : { type: 'array', items: pointOf('A point on the scan, mm.'), minItems: n, description: said }
  }
  for (const [key, words] of Object.entries(entry?.enums ?? {})) properties[key] = { type: 'string', enum: words, description: properties[key]?.description }
  return { ...s, properties }
}

/** The form's hints of an entry. */
export function hintsFor(entry, t) {
  const labels = Object.fromEntries(Object.entries(entry?.labels ?? {}).map(([k, v]) => [k, t(v)]))
  return { hide: [...NEVER, ...(entry?.hide ?? [])], labels, helps: helpsFor(entry?.id), picks: entry?.picks ?? {}, lists: entry?.lists ?? {}, need: entry?.need ?? [], oneOf: entry?.oneOf ?? [], ...chosenOf(entry, t), ...(entry?.oneOfWhen ? { oneOfWhen: entry.oneOfWhen } : {}), show: entry?.show ?? [], ...(entry?.first ? { first: entry.first } : {}) }
}

/** The words of an entry's choice between fields and of its rows, for the form. */
const chosenOf = (entry, t) => ({
  ...(entry?.choose ? { choose: { label: t(entry.choose.label), of: entry.choose.of.map((x) => ({ ...x, label: t(x.label) })) } } : {}),
  ...(entry?.rows ? { rows: Object.fromEntries(Object.entries(entry.rows).map(([k, words]) => [k, words.map((w) => t(w))])) } : {}),
})

/**
 * What changes a feature from what was sent to what is held (changesOf). Of fields the engine has but one of, the one given
 * lets the others go: "none" for those would be taken for a second one given.
 */
export function changesFor(entry, was, held, names) {
  const set = changesOf(was, held, names)
  const now = entry?.choose?.of.find((x) => set[x.key])
  if (now) for (const k of [...entry.choose.of.map((x) => x.key), ...(now.without ?? [])]) if (set[k] === null) delete set[k]
  return set
}

/** The fields the form starts from: the entry's own and those given (what is picked) over them, but for the hidden ones. */
export function startFor(entry, given = {}) {
  const all = { ...entry?.preset, ...entry?.now?.(), ...given }
  return Object.fromEntries(Object.entries(all).filter(([k]) => !entry?.hide?.includes(k)))
}

/** What the tool takes, or the feature of a kind, from what the form holds. */
export function argsFor(entry, held) {
  const set = Object.fromEntries(Object.entries(entry?.preset ?? {}).filter(([k]) => entry.hide?.includes(k)))
  const out = { ...set, ...held }
  for (const [key, n] of Object.entries(entry?.places ?? {})) {
    if (out[key] === undefined) continue
    out[key] = n === 1 ? { point: out[key] } : out[key].map((point) => ({ point }))
  }
  const all = entry?.args ? entry.args(out) : out
  return entry?.kind ? { kind: entry.kind, ...all } : all
}

const picksIn = (f) => ['face', 'edge', 'point', 'normal', 'plane', 'element'].includes(f.pick) || (f.fields ?? []).some(picksIn) || (f.item ? picksIn(f.item) : false) || (f.variants ?? []).some((v) => picksIn(v.field))

/** What stays in the form for the next one ("OK and again"): the sizes and the choices; not what was picked, nor a name. */
export function keepFor(schema, hints, held) {
  const fields = fieldsOf(schema, { hints })
  return Object.fromEntries(Object.entries(held).filter(([k]) => k !== 'name' && k !== 'kind' && !fields.some((f) => f.key === k && picksIn(f))))
}

// ---- refusals

/** The advice for a program the engine ends some refusals with: of no use in a window. */
const FOR_PROGRAMS = /\s*—\s*reverse\.feature\.schema \{[^}]*\} gives the fields\.?\s*$/

/** A field's value the engine does not take, said by its schema's checker: in the form's own words. */
function shapeSaid(said, path) {
  if (/^required\b/.test(said)) return { why: 'needed' }
  if (/^expected an? (?:number|integer)\b/.test(said)) return { why: 'number' }
  if (/^expected /.test(said)) return { text: t('What is given here is not of the kind this takes.') }
  if (/^not a known field\b/.test(said)) return { text: t('It has no “{field}”.', { field: labelOf(path.split('.').at(-1)) }), bare: true }
  return { text: plainly(said) }
}

/** Regions offered at most. */
const OFFERED = 12
/** "Sketch 1 has 2 closed regions — say which in regions (…): [{ key, area, inside, holes, min, max }, …]": which there are, each to be chosen; null where it is not that. */
function regionsSaid(text) {
  const m = /^(.+) has \d+ closed regions — say which in regions [^[]*(\[\{.*\}\])\s*$/s.exec(text)
  if (!m) return null
  let regions
  try {
    regions = JSON.parse(m[2])
  } catch {
    return null
  }
  if (!regions.every((r) => r.inside?.length === 2 && r.min?.length === 2 && r.max?.length === 2)) return null
  const largest = [...regions].sort((a, b) => b.area - a.area).slice(0, OFFERED)
  const more = regions.length > OFFERED ? ` ${t('The {n} largest are listed.', { n: OFFERED })}` : ''
  return {
    path: 'regions',
    text: tn(regions.length, '{name} has {n} closed region. Choose which to use.', '{name} has {n} closed regions. Choose which to use.', { name: m[1] }) + more,
    bare: true,
    // By a point inside it, the form has two numbers to show, and an edit of the sketch finds it again.
    offers: largest.map((r) => ({ size: [r.max[0] - r.min[0], r.max[1] - r.min[1]], at: r.min.map((v, i) => (v + r.max[i]) / 2), holes: r.holes ?? 0, value: { at: r.inside.map((x) => Math.round(x * 1e4) / 1e4) } })),
  }
}

/** The field a sentence speaks of without its path: "sheet: Plate is a solid", or how many elements or numbers it takes. The sentence without the field's name. */
function fieldNamed(text, keys) {
  const m = /^([a-z]\w*): (.)/s.exec(text)
  if (m && keys.includes(m[1])) return { path: m[1], text: m[2].toUpperCase() + text.slice(m[0].length) }
  const key = / takes \d+ source elements? /.test(text) ? 'refs' : / takes \d+ numbers? /.test(text) ? 'params' : / — name a type\.$/.test(text) ? 'type' : null
  return key && keys.includes(key) ? { path: key, text } : { text }
}

/**
 * An engine's refusal as what is wrong and where: [{ path?, text | why, offers? }]. "input.feature.radius: must be more
 * than 0" names a field; one said twice of the same field keeps the last, the most exact. entry: for the fields the box
 * drew otherwise; keys: the fields the tool has. offers: what the field could be given, for the form to show as buttons.
 */
export function refusalOf(error, entry = null, keys = []) {
  const text = String(error ?? '').replace(FOR_PROGRAMS, '').trim()
  const regions = regionsSaid(text)
  if (regions) return [keys.includes('regions') ? regions : { text: plainly(text) }]
  const parts = text.split(/;\s+(?=(?:input|exprs)\.[\w.[\]]+:)/)
  const out = []
  for (const part of parts) {
    const m = /^(?:invalid_input:\s*)?(input|exprs)\.([\w.[\]]+):\s*([\s\S]+)$/.exec(part)
    if (!m) {
      const { path, text: said } = fieldNamed(part, keys)
      out.push({ ...(path ? { path, bare: true } : {}), text: plainly(said) })
      continue
    }
    let path = m[2].replace(/\[(\d+)\]/g, '.$1').replace(/^(feature|set)(\.|$)/, '')
    path = path.replace(/^exprs\./, '')
    for (const key of Object.keys(entry?.places ?? {})) if (path.startsWith(`${key}.`)) path = path.replace(/\.point(?=\.|$)/, '')
    if (entry?.kind === 'sketch') path = path.replace(/^sketch\./, '')
    const said = shapeSaid(m[3].trim(), path)
    const before = out.findIndex((x) => x.path === path)
    if (before >= 0) out.splice(before, 1)
    out.push(path ? { path, ...said } : said)
  }
  return out
}

/** The field whose number a failed build's message speaks of: "The edge does not round at 500 mm" → 'radius'. Null for none. */
export function fieldSpokenOf(message, held) {
  let found = null
  const look = (v, path) => {
    if (found) return
    if (typeof v === 'number' && v !== 0) {
      const n = String(v).replace(/[.\-+]/g, '\\$&')
      if (new RegExp(`(^|[^\\d.])${n} ?(mm|°|degrees)`).test(message)) found = path
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) look(x, path ? `${path}.${k}` : k)
  }
  look(held, '')
  return found
}

/** The engine's own warnings worth a person's reading: not what sends a program to its guide. */
export function warningsOf(json) {
  const all = [json?.warning, json?.warnings, json?.result?.warning].flat().filter(Boolean)
  return all.map((w) => (typeof w === 'string' ? w : (w.message ?? w.text ?? ''))).map((w) => forPerson(w)).filter(Boolean)
}

/** What is wrong with a comparison that read none of the scan, its box being off the part; '' where it read some. */
export const nothingRead = (json, held) => (held?.within && (json?.score?.read ?? json?.read) === 0 ? t('None of the scan lies inside this box, so nothing was compared.') : '')

/** A tool's own title for a box, or its name made words. */
export const titleOf = (def, name) => def?.title ?? labelOf(name)

/** The tools that change the scan, which the part is measured against. */
export const changesScan = (def) => Boolean(def?.changes) && /^(mesh_|align_(?!system_)|scan_)/.test(def.name)

/** Why what was made does not build, by the engine's answer, or null. */
export const failureOf = (json) => (json?.result?.status === 'failed' || json?.feature?.status === 'failed' ? (json.result?.message ?? json.feature?.message ?? t('The engine could not build it.')) : null)

/**
 * What makes several things, made whole or not at all: where it answers an error, leaves something that does not build or
 * throws part way (a session that ended apart), what it had made by then is taken back. seq(): the part's count of changes;
 * back(): the part as it was before. Answers what it answered, with why.
 */
export async function allOrNone(make, { seq, back }) {
  const was = seq()
  const got = await make().catch((err) => {
    if (err.code === 'ended') throw err
    return { ok: false, error: err.message }
  })
  const why = got.ok ? failureOf(got.json) : got.error
  if (why && seq() !== was) await back()
  return { ...got, why }
}
