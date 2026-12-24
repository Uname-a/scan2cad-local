// SPDX-License-Identifier: AGPL-3.0-only
// What the modelling kernel would not do (PARITY.md X2): each step in Studio
// that the engine refused, or took and could not build, kept in a file beside
// the part, a line each: the tool, its fields, the engine's words, how long it
// took. It says which operations fail most on the parts worked on here. Read
// in Help › Refusals; nothing is sent anywhere.

import fs from 'node:fs'
import path from 'node:path'
import { csvOf } from './csv.js'

export const REFUSALS_FILE = 'studio-refusals.jsonl'
/** Past this the older half of a part's file is let go, bytes. */
const MOST_BYTES = 2_000_000
/** Of a step's fields, as JSON: a surface over thousands of vertices is told by its beginning. */
const MOST_FIELDS = 4000

/** A step's fields, small enough to keep: long lists by their length and their first few. */
function fieldsOf(args) {
  const short = (v, deep = 0) => {
    if (Array.isArray(v)) return v.length > 24 ? [...v.slice(0, 6).map((x) => short(x, deep + 1)), `… ${v.length} in all`] : v.map((x) => short(x, deep + 1))
    if (v && typeof v === 'object') return deep > 8 ? '…' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x, deep + 1)]))
    return typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}…` : v
  }
  const kept = short(args ?? {})
  const text = JSON.stringify(kept)
  return text.length > MOST_FIELDS ? { cut: `${text.slice(0, MOST_FIELDS)}…` } : kept
}

/**
 * What a call of a tool came to that did not go through: a list of { outcome, tool, kind, name, words }, none where all is well.
 * outcome: 'refused' (the engine said no), 'failed' (the feature stands and does not build), 'broke' (a feature
 * further down no longer builds), 'lost' (the engine stopped answering). answer: the call's own { ok, json, error,
 * stopped, lost }; features: the part's as they stood, for the kind of one changed.
 */
export function failuresOf(tool, args, answer, features = []) {
  const { json } = answer
  const of = (id) => features.find((f) => f.id === id || f.name === id)
  const kind = args?.feature?.kind ?? of(args?.feature)?.kind ?? null
  if (answer.stopped) return []
  if (!answer.ok) return [{ outcome: answer.lost ? 'lost' : 'refused', tool, kind, name: null, words: answer.error }]
  const out = []
  const own = json?.feature
  const words = [json?.result, own].find((x) => x?.status === 'failed')
  if (words) out.push({ outcome: 'failed', tool, kind: own?.kind ?? kind, name: own?.name ?? null, words: words.message ?? own?.message ?? '' })
  for (const f of json?.failed ?? []) if (f.id !== own?.id) out.push({ outcome: 'broke', tool, kind: of(f.id)?.kind ?? null, name: f.name ?? null, words: f.message ?? '' })
  return out
}

/** Those added to the part's file. A file that cannot be written loses a line, never the step. */
export function keepRefusals(dir, list, { at, args = {}, ms = null, by = null } = {}) {
  if (!list.length) return
  const file = path.join(dir, REFUSALS_FILE)
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > MOST_BYTES) {
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
      fs.writeFileSync(file, `${lines.slice(lines.length >> 1).join('\n')}\n`)
    }
    const fields = fieldsOf(args)
    fs.appendFileSync(file, list.map((x) => `${JSON.stringify({ at, ...x, words: String(x.words ?? '').slice(0, 2000), ms, ...(by ? { by } : {}), fields })}\n`).join(''))
  } catch {
    /* the disk is full, or the part is being deleted */
  }
}

/** A part's own, the oldest first. */
export function readRefusals(dir) {
  let text
  try {
    text = fs.readFileSync(path.join(dir, REFUSALS_FILE), 'utf8')
  } catch {
    return []
  }
  return text.split('\n').flatMap((line) => {
    try {
      const r = line && JSON.parse(line)
      return r && typeof r === 'object' ? [r] : []
    } catch {
      return []
    }
  })
}

/** What failed, by one name: the kind of the feature, else the tool. */
export const operationOf = (r) => r.kind ?? r.tool ?? ''

/**
 * GET /api/refusals: { refusals: [those kept, each with its part { job, name }], newest first, at most `most`; total;
 * operations: [{ operation, count, parts, last: when }], the one that failed most first }. parts: [{ id, name, dir }].
 */
export function refusalsReport(parts, { most = 500 } = {}) {
  const all = parts.flatMap(({ id, name, dir }) => readRefusals(dir).map((r) => ({ job: id, name, ...r, part: name, feature: r.name ?? null })))
  all.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  const by = new Map()
  for (const r of all) {
    const key = operationOf(r)
    const o = by.get(key) ?? { operation: key, count: 0, parts: new Set(), last: r.at }
    o.count++
    o.parts.add(r.job)
    by.set(key, o)
  }
  const operations = [...by.values()].map((o) => ({ ...o, parts: o.parts.size })).sort((a, b) => b.count - a.count || b.parts - a.parts || a.operation.localeCompare(b.operation))
  return { total: all.length, operations, refusals: all.slice(0, most).map(({ name: _n, ...r }) => r) }
}

/** The same as a CSV: one line a refusal, all of them. */
export function refusalsCsv(parts) {
  const { refusals } = refusalsReport(parts, { most: Infinity })
  return csvOf([
    ['when', 'part', 'operation', 'tool', 'what came of it', 'feature', "the engine's words", 'ms', 'by', 'fields'],
    ...refusals.map((r) => [r.at, r.part, operationOf(r), r.tool, r.outcome, r.feature, r.words, r.ms, r.by ?? 'by hand', JSON.stringify(r.fields ?? {})]),
  ])
}
