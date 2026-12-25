// SPDX-License-Identifier: AGPL-3.0-only
// A part scanned in pieces — its top, then turned over for its underside —
// comes as several files, each with surface the others lack. A job marked
// `pieces` merges them into one scan before anything is measured: the
// first opened as the scan, each other one placed on it where the two share
// surface and added (Banana Scan's Merge scans, mesh.merge_*), and the
// merged mesh taken into use. A piece that cannot be placed is left out, and
// said so: the part is modelled from what could be merged.

import path from 'node:path'
import fs from 'node:fs'
import { isGone } from './afresh.js'
import { ext } from './meshprep.js'

/**
 * The job's scans as pieces of one part: one file per piece (the richest
 * format where a piece came in several — classifyInputs ranks them so), CAD
 * files left out, and the largest first — the one the others are placed on.
 */
export function piecesOf(meshes) {
  const seen = new Set()
  const pieces = []
  for (const f of meshes) {
    if (ext(f) === 'step' || ext(f) === 'stp') continue
    const key = path.basename(f, path.extname(f)).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    pieces.push(f)
  }
  const size = (f) => {
    try {
      return fs.statSync(f).size
    } catch {
      return 0
    }
  }
  return pieces.sort((a, b) => size(b) - size(a))
}

/**
 * Pairs of points given for the pieces (CLEANUP.md K31): { [file name]: [{ other: [x, y, z] (on that piece, in its
 * file's coordinates), mesh: [x, y, z] (the same place on the first piece) }, …] }, three or more a piece, checked;
 * null for none. Throws where they are not so.
 */
export function checkPiecePairs(pairs) {
  if (pairs === undefined || pairs === null) return null
  if (typeof pairs !== 'object' || Array.isArray(pairs)) throw new Error('Pairs for the pieces: { file name: [{ other, mesh }] }.')
  const ok = (p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x)))
  const out = {}
  for (const [file, list] of Object.entries(pairs).slice(0, 32)) {
    if (!Array.isArray(list) || list.length < 3 || list.length > 50 || !list.every((q) => ok(q?.other) && ok(q?.mesh))) throw new Error(`${file}: three to 50 pairs, each { other: [x, y, z], mesh: [x, y, z] }.`)
    out[path.basename(String(file))] = list.map((q) => ({ other: q.other.map(Number), mesh: q.mesh.map(Number) }))
  }
  return Object.keys(out).length ? out : null
}

/**
 * Merge `others` into the scan open in the engine, one after another, each
 * in its own units (unitsOf(file)), placed by the pairs given for it where
 * there are some (pairsOf(name), name: nameOf(file)), else by the shape the two share. Returns
 * what became of each: placed and merged, with how; or left out, with why.
 * opened(file, units): what the engine is given to open, where it does not read a file in those units.
 * The merged mesh is taken into use once anything was merged.
 */
export async function mergePieces({ others, unitsOf, call, tryCall, log, pairsOf = () => null, nameOf = (file) => path.basename(file), opened = async (file, units) => ({ path: file, units }) }) {
  const done = []
  for (const file of others) {
    // A piece by its own name: a copy made of it (cleaned, calibrated) is told by the piece's.
    const name = nameOf(file)
    try {
      await call('mesh_merge_open', await opened(file, unitsOf(file).units))
    } catch (err) {
      // An engine without Merge scans (older than the pin that has it), or a file it cannot read.
      if (isGone(err)) throw err
      log(`${name} could not be opened to merge: ${err.message}`)
      done.push({ file: name, merged: false, why: err.message })
      continue
    }
    let placement
    try {
      const pairs = pairsOf(name)
      placement = (await call('mesh_merge_place', pairs ? { pairs } : {})).json?.placement
    } catch (err) {
      if (isGone(err)) throw err
      await tryCall('mesh_merge_clear', {}, { quiet: true })
      log(`${name} could not be placed on the scan: ${err.message}`)
      done.push({ file: name, merged: false, why: err.message })
      continue
    }
    const edit = (await call('mesh_merge', { dropDoubled: true })).json
    const added = edit?.report?.added ?? 0
    const doubled = edit?.report?.doubled ?? 0
    log(
      `Merged ${name}: placed ${placement.source === 'frame' ? 'where its file put it' : placement.source === 'points' ? 'from the points given for it' : 'by the shape the two share'}, ${Math.round(placement.overlap * 100)} % of it on the scan at ${placement.rms} mm RMS; ${added.toLocaleString('en')} triangles added, ${doubled.toLocaleString('en')} left out where it doubled the scan${placement.ambiguous ? '. Another placement fitted nearly as well' : ''}`,
    )
    done.push({ file: name, merged: true, source: placement.source, overlap: placement.overlap, rms: placement.rms, ambiguous: placement.ambiguous === true, added, doubled })
  }
  if (done.some((d) => d.merged)) await call('mesh_use_edited', {})
  return done
}

/** What the merge did, as the report's preparation lists it; and a warning for each piece left out, or placed doubtfully. */
export function describePieces(done) {
  const merged = done.filter((d) => d.merged)
  const out = { prep: null, warnings: [] }
  if (merged.length) {
    out.prep = {
      step: `merged ${merged.length} more scan${merged.length === 1 ? '' : 's'} of the part into this one: ${merged.map((d) => `${d.file} (${Math.round(d.overlap * 100)} % on it, ${d.rms} mm RMS)`).join(', ')}`,
      note: 'Each placed where the two scans share surface; what only scanned the same surface again was left out, so the two meet along a seam.',
    }
  }
  for (const d of done) {
    if (!d.merged) out.warnings.push(`${d.file} was not merged (${d.why.replace(/\s*Pick three points.*$/, '')}). The part is modelled without the surface only it has.`)
    else if (d.ambiguous) out.warnings.push(`${d.file} was merged, but another placement fitted it nearly as well: check the part where it joins the scan.`)
  }
  return out
}
