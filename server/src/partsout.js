// SPDX-License-Identifier: AGPL-3.0-only
// Several parts at once (ROADMAP C7, PLAN PRO-2): their STEPs into one folder
// or one zip, each under a name of its own, and their results as a table for
// a shop's records.

import fs from 'node:fs'
import path from 'node:path'
import { runFacts } from './compare.js'
import { MM_PER_INCH } from '../public/lengths.js'
import { PRINTED, printedFields } from './partfields.js'

/** The most parts one request may name. */
export const MAX_PARTS = 2000

/** The parts a request names: known ids, each once, as asked. */
export function partsOf(jobs, ids) {
  if (!Array.isArray(ids) || ids.length > MAX_PARTS) throw new Error(`Name the parts, ${MAX_PARTS} at most.`)
  return [...new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]+$/.test(id)))].map((id) => jobs.get(id)).filter(Boolean)
}

/** A file's own name, no folder in it, on any system. */
const isBare = (f) => ![...f].some((c) => c === '/' || c.charCodeAt(0) === 92)

/** A part's STEP among its files: the part itself, not the whole beside a replacement piece. Null while it is being built, or with none. */
export function stepOf(job) {
  if (job.status === 'running' || job.status === 'queued') return null
  const steps = (job.outputs ?? []).filter((f) => /\.(step|stp)$/i.test(f) && isBare(f)).sort()
  return steps.find((f) => !/_whole\./i.test(f)) ?? steps[0] ?? null
}

/** A name no other has yet, case aside (Windows): "part.step", then "part (2).step". taken is added to. */
export function ownName(name, taken) {
  const { name: stem, ext } = path.parse(name)
  for (let n = 1; ; n++) {
    const own = n === 1 ? name : `${stem} (${n})${ext}`
    if (taken.has(own.toLowerCase())) continue
    taken.add(own.toLowerCase())
    return own
  }
}

/** The parts' STEPs, { files: [{ id, file, name }], without: [ids] }: each under a name of its own, none of those taken. */
export function stepsOf(jobs, parts, taken = new Set()) {
  const files = []
  const without = []
  for (const j of parts) {
    const step = stepOf(j)
    const file = step ? path.join(jobs.dirOf(j.id), 'out', step) : null
    if (!file || !fs.existsSync(file)) without.push(j.id)
    else files.push({ id: j.id, file, name: ownName(step, taken) })
  }
  return { files, without }
}

/** The parts' STEPs copied into a folder, over nothing that is there. */
export function copySteps(jobs, parts, to) {
  const { files, without } = stepsOf(jobs, parts, new Set(fs.readdirSync(to).map((f) => f.toLowerCase())))
  for (const { file, name } of files) fs.copyFileSync(file, path.join(to, name), fs.constants.COPYFILE_EXCL)
  return { saved: files.map((f) => f.name), without }
}

/** A cell of a CSV (RFC 4180); text a spreadsheet would run as a formula is kept as text. */
export function cell(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const COLUMNS = ['Name', 'Status', 'Within tolerance (%)', 'Tolerance (mm)', 'rms (mm)', 'Cost (USD)', 'Time (min)', 'Model', 'Finished', 'Id', 'Part number', 'Revision', 'Customer', 'Material', 'Process', 'Description', 'Note']

/**
 * The parts' results as a CSV, a line a part: its figures as its last run left
 * them, the model by its name ("built-in route" for none), the cost blank
 * where a call's was not told; its lengths in the unit chosen in Settings, named in its head (sizes: 'mm' or 'in'); last, the part's own fields as they are now (partfields.js). With a byte order mark, so Excel reads it as UTF-8.
 */
export function partsCsv(jobs, parts, { sizes = 'mm' } = {}) {
  const inches = sizes === 'in'
  /** Two decimals more in inches. */
  const length = (x, d) => (Number.isFinite(x) ? Number((inches ? x / MM_PER_INCH : x).toFixed(inches ? d + 2 : d)) : null)
  const columns = inches ? COLUMNS.map((c) => c.replace('(mm)', '(in)')) : COLUMNS
  const lines = parts.map((j) => {
    let result = null
    try {
      result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8'))
    } catch {
      /* not built yet, or cleaned up */
    }
    const f = runFacts(j, j.result ? result : null)
    const own = printedFields(j)
    const round = (x, d) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null)
    return [
      j.name,
      j.status,
      f.withinT ?? j.result?.withinT,
      inches ? length(f.T ?? j.result?.T, 4) : (f.T ?? j.result?.T),
      length(f.rms, 4),
      f.cost ? (f.cost.known ? round(f.cost.usd, 4) : null) : j.result ? 0 : null,
      f.seconds === null ? null : round(f.seconds / 60, 1),
      f.builtIn ? 'built-in route' : f.model,
      f.finished ?? j.finished,
      j.id,
      ...PRINTED.map((k) => own[k]),
    ]
  })
  return `\ufeff${[columns, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`
}
