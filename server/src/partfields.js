// SPDX-License-Identifier: AGPL-3.0-only
// A part's own fields (STUDIO.md W53, CAPTURE.md Y52): the project it is of,
// its number, revision and serial number, the customer, who inspected it and a
// note, beside the material, process and description it is made with. They
// are the shop's, for its papers: in the report's head, the inspection PDF
// and the CSV of several parts, and found by the list's search. The AI model
// is not told these; material and process it reads in the description
// (presets.js describe), as before.
//
// job.fields holds those filled in: { project, partNumber, revision, serial,
// customer, inspector, note, material, process, temperature }: the last the
// part's own as it was measured, °C (parttemp.js).

import { mark } from '../public/i18n.js'
import { describe } from './presets.js'

/** Those that are the shop's own, as a request or a details file names them, with their longest. */
const OWN = { project: 120, partNumber: 80, revision: 40, serial: 80, customer: 120, inspector: 80, note: 1000, temperature: 8 }
export const OWN_FIELDS = Object.keys(OWN)
const LENGTHS = { ...OWN, material: 80, process: 80 }

/** As they are printed, in this order. */
const LABELS = { project: mark('Project'), partNumber: mark('Part number'), revision: mark('Revision'), serial: mark('Serial number'), customer: mark('Customer'), inspector: mark('Inspector'), material: mark('Material'), process: mark('Process'), description: mark('Description'), note: mark('Note'), temperature: mark('Part temperature (°C)') }
export const PRINTED = Object.keys(LABELS)

/** The fields given, made safe to keep: only those filled in, on one line but for the note. */
export function fieldsOf(given) {
  const out = {}
  for (const [k, max] of Object.entries(LENGTHS)) {
    if (typeof given?.[k] !== 'string' && typeof given?.[k] !== 'number') continue
    const s = String(given[k]).replace(k === 'note' ? /[\u0000-\u0009\u000b-\u001f\u007f]+/g : /[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)
    if (k === 'temperature') {
      const c = Number(s.replace(',', '.').replace(/\s*°?\s*c$/i, ''))
      if (s && c >= -60 && c <= 250) out[k] = String(c)
    } else if (s) out[k] = s
  }
  return out
}

/**
 * The fields after a change: patch's own ones over them ('' takes one out). description: the part's new one, where it
 * changed. Material and process open it; written over there, what the person wrote is all that is kept of them.
 */
export function changedFields(fields, patch, description) {
  const next = { ...fields }
  for (const k of OWN_FIELDS) if (Object.hasOwn(patch, k)) next[k] = patch[k] ?? ''
  const head = describe(next)
  if (description !== undefined && head && !description.startsWith(head)) delete next.material, delete next.process
  return fieldsOf(next)
}

/** All that is printed of a part, by key, only what is filled in: the material and process apart from the description's other words. */
export function printedFields(job) {
  const f = fieldsOf(job?.fields)
  const head = describe({ material: f.material, process: f.process })
  const words = String(job?.description ?? '').trim()
  const all = { ...f, description: head && words.startsWith(head) ? words.slice(head.length).trim() : words }
  return Object.fromEntries(PRINTED.filter((k) => all[k]).map((k) => [k, all[k]]))
}

/** The same as lines to print: [{ key, label, value }], the labels in the language of t. */
export const fieldLines = (printed, t) => PRINTED.filter((k) => printed?.[k]).map((key) => ({ key, label: t(LABELS[key]), value: String(printed[key]) }))
