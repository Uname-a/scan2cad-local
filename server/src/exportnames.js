// SPDX-License-Identifier: AGPL-3.0-only
// Export choices (AUDIT F14): the STEP, STL and 3MF named by a pattern, and an
// STL in inches beside the one in millimetres.
//
// The STEP is AP214, or AP242 where Settings asks for it. Not in inches:
// Banana Scan's export writes millimetres, its mending of the file works in
// them, and a STEP file says its unit, so a CAD program set to inches opens
// the millimetre STEP at its true size. One in inches, or of some bodies or
// their surfaces alone, is made beside it when asked for (stepchosen.js).

import fs from 'node:fs'
import path from 'node:path'

/** What the STEP export is asked for: AP242 where Settings says so; AP214 is the engine's own, and not said. */
export const stepSchema = (choice) => (choice === 'AP242' ? { schema: 'AP242' } : {})

/** The words a naming pattern may hold. */
export const NAME_TOKENS = ['name', 'date', 'id', 'preset']
export const DEFAULT_PATTERN = '{name}'

/** Text made safe as part of a file name: letters, digits, - _ . ( ) and spaces as _. */
function clean(s) {
  return String(s ?? '').replace(/[^\p{L}\p{N}\-_.()]+/gu, '_')
}

/** What a job's record says of its preset (job.json), or null. */
function presetOf(dir) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8')).preset
    return typeof p === 'string' && p ? p : null
  } catch {
    return null
  }
}

/**
 * A part's files' name, without extension, from the naming pattern: {name} the part (as the list shows it),
 * {date} the day it was added (YYYY-MM-DD, from its job id), {id} the job, {preset} its preset. What is left
 * empty, or anything gone wrong, gives fallback (the part's name as before).
 * job: { id, name, dir, preset? }.
 */
export function outputBase(pattern, job, fallback) {
  const pat = typeof pattern === 'string' && pattern.trim() ? pattern.trim() : DEFAULT_PATTERN
  if (pat === DEFAULT_PATTERN) return fallback
  const id = String(job?.id ?? '')
  const stamp = /^(\d{4})(\d{2})(\d{2})-/.exec(id)
  const values = {
    name: String(job?.name ?? 'part').replace(/\.[A-Za-z0-9]{1,5}$/, ''),
    date: stamp ? `${stamp[1]}-${stamp[2]}-${stamp[3]}` : '',
    id,
    preset: job?.preset ?? (job?.dir ? presetOf(job.dir) : null) ?? '',
  }
  const out = clean(pat.replace(/\{(\w+)\}/g, (m, k) => (NAME_TOKENS.includes(k) ? clean(values[k]) : k)))
    .replace(/[_\-.]{2,}/g, (run) => run[0])
    .replace(/^[_\-.]+|[_\-.]+$/g, '')
    .slice(0, 100)
    // Never a name Windows keeps for a device, whatever follows its first dot: "nul" from {name}_{preset} with no
    // preset would be written as nul.step (AUDIT-2026-11-30 S15). The same _ as the part's own name gets.
    .replace(/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?=\.|$)/i, '$1_')
  return out || fallback
}

/**
 * An STL in inches from one in millimetres: every vertex divided by 25.4, the normals as they are. A binary STL
 * only (the engine writes them); returns { file, triangles } or null for one that is not.
 */
export function stlInches(fromFile, toFile) {
  const b = fs.readFileSync(fromFile)
  if (b.length < 84) return null
  const n = b.readUInt32LE(80)
  if (b.length !== 84 + 50 * n) return null
  const out = Buffer.from(b)
  out.fill(0, 0, 80)
  out.write('Scan2CAD Local: STL in inches (vertices / 25.4)', 0, 'latin1')
  for (let i = 0; i < n; i++) {
    const at = 84 + 50 * i + 12
    for (let k = 0; k < 9; k++) out.writeFloatLE(b.readFloatLE(at + 4 * k) / 25.4, at + 4 * k)
  }
  fs.writeFileSync(toFile, out)
  return { file: path.basename(toFile), triangles: n }
}

/** Earlier files of this part under another name (the pattern changed since), gone; the new ones kept. */
export function dropRenamed(outDir, before, now) {
  const keep = new Set(now.filter(Boolean))
  for (const f of before) if (f && !keep.has(f) && path.basename(f) === f) fs.rmSync(path.join(outDir, f), { force: true })
}
