// SPDX-License-Identifier: AGPL-3.0-only
// Presets for parts (AUDIT F4): material, process, tolerance and a
// description, saved under a name in Settings (settings.presets, held by
// settings.js) and picked for the next scan, or found by the inbox for a
// scan saved unattended — in a subfolder named after the preset, or with a
// details file beside it: part.stl and part.json, the JSON holding any of
// { preset, material, process, tolerance, description } and the part's own
// { project, partNumber, revision, serial, customer, inspector, note }
// (partfields.js).
//
// A job keeps the details as its description and tolerance, as when they
// are typed: "Material: … Process: …" opens the description the model reads.

import fs from 'node:fs'
import { OWN_FIELDS } from './partfields.js'

/** The details file beside a scan: the scan's name with .json. Larger than this, it is not read. */
const DETAILS_MAX_BYTES = 64 * 1024

/** The preset of this name, case aside, or null. */
export function presetNamed(presets, name) {
  const n = String(name ?? '').trim().toLowerCase()
  return n ? ((presets ?? []).find((p) => p.name.toLowerCase() === n) ?? null) : null
}

/** A job's description from its details: material and process first, then the words given. */
export function describe({ material = '', process = '', description = '' } = {}) {
  const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80)
  const m = clean(material)
  const p = clean(process)
  const head = [m && `Material: ${m}.`, p && `Process: ${p}.`].filter(Boolean).join(' ')
  const words = String(description ?? '').trim()
  return [head, words].filter(Boolean).join(' ').slice(0, 4000)
}

/**
 * The details a job is made with, from a preset and what is given over it (a field given wins over the preset's):
 * { description, tolerance, preset, material, process } — preset the name used, or null. given: { preset, material,
 * process, tolerance, description }. An unknown preset name is said in unknown, and nothing taken from it.
 */
export function jobDetails(presets, given = {}) {
  const p = presetNamed(presets, given.preset)
  const pick = (k) => (given[k] !== undefined && given[k] !== null && given[k] !== '' ? given[k] : (p?.[k] ?? ''))
  const tol = Number(pick('tolerance'))
  return {
    description: describe({ material: pick('material'), process: pick('process'), description: pick('description') }),
    tolerance: tol > 0 && tol <= 100 ? tol : null,
    preset: p?.name ?? null,
    unknown: given.preset && !p ? String(given.preset).slice(0, 60) : null,
    material: pick('material'),
    process: pick('process'),
  }
}

/** A scan's details file, read: its fields as given, or { error } when it is there but not details. */
export function readDetailsFile(file) {
  let text
  try {
    if (fs.statSync(file).size > DETAILS_MAX_BYTES) return { error: `larger than ${DETAILS_MAX_BYTES / 1024} KB` }
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    return { error: err.code === 'ENOENT' ? 'gone' : err.message }
  }
  let d
  try {
    d = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (err) {
    return { error: `not JSON (${err.message})` }
  }
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return { error: 'not an object of details' }
  const out = {}
  for (const k of ['preset', 'material', 'process', 'description', ...OWN_FIELDS]) {
    if (typeof d[k] === 'string') out[k] = d[k]
    // A serial number written as a number.
    else if (typeof d[k] === 'number' && OWN_FIELDS.includes(k)) out[k] = String(d[k])
  }
  // Measured by a measuring plan (plans.js), by its name.
  if (typeof d.plan === 'string' && d.plan.trim()) out.plan = d.plan
  // To clean, not model (CLEANUP.md K39): a cleanup preset's name, or true for Settings' own.
  if ((typeof d.clean === 'string' && d.clean.trim()) || d.clean === true) out.clean = d.clean
  if (typeof d.tolerance === 'number' || (typeof d.tolerance === 'string' && d.tolerance.trim())) out.tolerance = Number(d.tolerance)
  return out
}
