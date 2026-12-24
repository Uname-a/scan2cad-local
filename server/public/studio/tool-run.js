// SPDX-License-Identifier: AGPL-3.0-only
// What a tool's box sends and what comes back, without the page (STUDIO.md
// W21, W23): a ribbon entry's schema as its form is to draw it, the arguments
// made of what the form holds, and an engine refusal read into the fields it
// names. toolbox.js uses it; nothing here draws.

import { fieldsOf, labelOf } from './formmodel.js'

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
  return { hide: [...NEVER, ...(entry?.hide ?? [])], labels, picks: entry?.picks ?? {}, lists: entry?.lists ?? {}, need: entry?.need ?? [], oneOf: entry?.oneOf ?? [], ...(entry?.oneOfWhen ? { oneOfWhen: entry.oneOfWhen } : {}), show: entry?.show ?? [], ...(entry?.first ? { first: entry.first } : {}) }
}

/** The fields the form starts from: the entry's own and those given (what is picked) over them, but for the hidden ones. */
export function startFor(entry, given = {}) {
  const all = { ...entry?.preset, ...given }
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

/** An engine's message without what only a program can use: the tools it names in brackets, the kernel's own numbers. */
export const plainly = (text) => String(text ?? '').replace(/\s*\([^()]*\b(?:reverse|element|scan)[._][a-z][^()]*\)/g, '').replace(/\s*\([A-Z]\w+ing: [^()]*\)\s*$/, '').trim()

/**
 * An engine's refusal as what is wrong and where: [{ path?, text }]. "input.feature.radius: must be more than 0" names
 * a field; one said twice of the same field keeps the last, the most exact. entry: for the fields the box drew otherwise.
 */
export function refusalOf(error, entry = null) {
  const text = plainly(String(error ?? '').replace(FOR_PROGRAMS, ''))
  const parts = text.split(/;\s+(?=(?:input|exprs)\.[\w.[\]]+:)/)
  const out = []
  for (const part of parts) {
    const m = /^(?:invalid_input:\s*)?(input|exprs)\.([\w.[\]]+):\s*([\s\S]+)$/.exec(part)
    if (!m) {
      out.push({ text: part })
      continue
    }
    let path = m[2].replace(/\[(\d+)\]/g, '.$1').replace(/^(feature|set)(\.|$)/, '')
    path = path.replace(/^exprs\./, '')
    for (const key of Object.keys(entry?.places ?? {})) if (path.startsWith(`${key}.`)) path = path.replace(/\.point(?=\.|$)/, '')
    if (entry?.kind === 'sketch') path = path.replace(/^sketch\./, '')
    const said = m[3].trim()
    const before = out.findIndex((x) => x.path === path)
    if (before >= 0) out.splice(before, 1)
    out.push(path ? { path, text: said } : { text: said })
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

/** The engine's own warnings worth a person's reading: not those that send a program to its guide. */
export function warningsOf(json) {
  const all = [json?.warning, json?.warnings, json?.result?.warning].flat().filter(Boolean)
  return all.map((w) => (typeof w === 'string' ? w : (w.message ?? w.text ?? ''))).filter((w) => w && !/guide_read/.test(w))
}

/** A tool's own title for a box, or its name made words. */
export const titleOf = (def, name) => def?.title ?? labelOf(name)

/** The tools that change the scan, which the part is measured against. */
export const changesScan = (def) => Boolean(def?.changes) && /^(mesh_|align_|scan_)/.test(def.name)
