// SPDX-License-Identifier: AGPL-3.0-only
// Variants of a part from a table (PARITY.md X33): each a name and what its
// parameters are to be. One is built at a time on the part open in Studio,
// written out under its name, and the part put back as it was. The files lie
// beside the part's own, in variants/, until they are made again.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { stepSchema } from './exportnames.js'
import { safeName } from './pipeline.js'
import { refusedOf, togetherArgs } from './studiogroups.js'

export const VARIANTS_FILE = 'studio-variants.json'
export const VARIANTS_DIR = 'variants'
const MOST = 60
const bad = (message) => Object.assign(new Error(message), { code: 'bad' })

/** The table: [{ name, values: { a parameter's name: its expression } }]. A parameter a variant says nothing of stays as in the part. */
export function readVariants(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, VARIANTS_FILE), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function checkedVariant(v) {
  const name = typeof v?.name === 'string' ? v.name.trim().slice(0, 60) : ''
  const values = v?.values ?? {}
  if (!name || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length > 500 || Object.values(values).some((x) => typeof x !== 'string' || x.length > 300)) throw bad('A variant is { name, values: { parameter: expression } }.')
  return { name, values: Object.fromEntries(Object.entries(values).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x)) }
}

/** Its files' name, after the part's. A slash in it is a sign like another, no folder: of "M8/B" safeName would leave the B. */
export const stemFor = (part, name) => `${safeName(part)}_${safeName(`${name.replace(/[/\\]/g, '_')}.step`)}`

export function writeVariants(dir, list) {
  if (!Array.isArray(list) || list.length > MOST) throw bad(`The variants are a list, ${MOST} at most.`)
  const out = list.map(checkedVariant)
  if (out.length) writeFileAtomic(path.join(dir, VARIANTS_FILE), JSON.stringify(out))
  else fs.rmSync(path.join(dir, VARIANTS_FILE), { force: true })
  return { variants: out }
}

/** The files made of variants, by name: [{ file, size }]. */
export function variantFiles(dir) {
  const at = path.join(dir, VARIANTS_DIR)
  if (!fs.existsSync(at)) return []
  return fs.readdirSync(at).filter((f) => /\.(step|stl)$/i.test(f)).sort().map((file) => ({ file, size: fs.statSync(path.join(at, file)).size }))
}
/** One of them on disk, or null. */
export function variantFile(dir, name) {
  return variantFiles(dir).some((f) => f.file === name) ? path.join(dir, VARIANTS_DIR, name) : null
}

/**
 * One variant built and written: the part is left as the variant has it (studio.js puts it back). parameters: the part's;
 * stem: its files' name; check: togetherArgs' check of a call; built(): waits for a closed solid. Answers { name, files,
 * volume (mm³), size (mm) } or { name, error }.
 */
export async function buildVariant(variant, { dir, stem, stl = false, schema, parameters, check, call, built }) {
  const { name, values } = variant
  const by = new Map(parameters.map((p) => [p.name, p]))
  const gone = Object.keys(values).filter((k) => !by.has(k))
  if (gone.length) return { name, error: `The part has no parameter ${gone.join(', ')}.` }
  const at = path.join(dir, VARIANTS_DIR)
  const file = (ext) => path.join(at, `${stem}.${ext}`)
  // Files of an earlier make never pass for this one's.
  for (const ext of ['step', 'stl']) fs.rmSync(file(ext), { force: true })
  const sets = Object.entries(values).filter(([k, x]) => x !== by.get(k).expression).map(([k, expression]) => ({ tool: 'reverse_parameter_set', args: { parameter: by.get(k).id, expression } }))
  try {
    if (sets.length) {
      const no = refusedOf((await call('bananascan_batch', togetherArgs(sets, check)))?.json)
      if (no) return { name, error: no.error }
    }
    // A feature that failed says more than that there is no solid for want of it.
    let none = null
    await built().catch((err) => {
      if (err.code === 'cancelled' || err.code === 'page_lost') throw err
      none = err
    })
    const failed = ((await call('reverse_feature_list', { detail: 'brief' }))?.json?.features ?? []).filter((f) => f.status === 'failed')
    if (failed.length) return { name, error: `${failed[0].name} was not built: ${failed[0].message ?? 'the engine gives no reason'}` }
    if (none) throw none
    const bodies = ((await call('session_state'))?.json?.plugins?.reverse?.bodies ?? []).filter((b) => b.closed && b.visible !== false)
    fs.mkdirSync(at, { recursive: true })
    await call('reverse_export_step', { path: file('step'), ...stepSchema(schema) })
    if (stl) await call('reverse_export_stl', { path: file('stl'), resolution: 'normal' })
    const lo = [0, 1, 2].map((k) => Math.min(...bodies.map((b) => b.bounds?.min?.[k] ?? Infinity)))
    const hi = [0, 1, 2].map((k) => Math.max(...bodies.map((b) => b.bounds?.max?.[k] ?? -Infinity)))
    const size = hi.map((x, k) => x - lo[k])
    return { name, files: ['step', ...(stl ? ['stl'] : [])].map((ext) => `${stem}.${ext}`), volume: bodies.reduce((v, b) => v + (b.volume ?? 0), 0), size: size.every(Number.isFinite) ? size : null }
  } catch (err) {
    if (err.code === 'cancelled' || err.code === 'page_lost') throw err
    return { name, error: String(err.message ?? err) }
  }
}
