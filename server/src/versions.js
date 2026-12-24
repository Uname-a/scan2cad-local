// SPDX-License-Identifier: AGPL-3.0-only
// The versions of a part (ROADMAP C5). Before a finished part is changed or
// built again, all a run made of it is kept in the job's folder —
// versions/<n>/: its files (out/), its result and readings, and version.json —
// so it can be gone back to at once, with no engine and no model, and any two
// can be compared. Going back keeps the part as it stood first.
//
// A state of the part is known by when its run finished (result.finished): one
// kept before is not kept again. A file as it was in the version before (the
// prepared scan, its points) is the same file there, linked, not copied; a
// version is never written to once kept.

import fs from 'node:fs'
import path from 'node:path'
import { copyFileAtomic, writeFileAtomic } from './atomic.js'
import { runFacts } from './compare.js'
import { checkRoom } from './disk.js'
import { MARK_POINTS, SCAN_POINTS_NOTE } from './marks.js'
import { toRunMatrix } from './scanframe.js'
import { emptySheet } from './thumbnail.js'

export const VERSIONS = 'versions'
/** The most versions a part keeps: past it the oldest goes, but the first, the part as built. */
export const MAX_VERSIONS = 20

const versionsDir = (dir) => path.join(dir, VERSIONS)
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The versions kept of a part, oldest first: [{ n, kept, finished, status, withinT, T, rms, route, model, how }]. */
export function listVersions(dir) {
  let names
  try {
    names = fs.readdirSync(versionsDir(dir))
  } catch {
    return []
  }
  return names
    .filter((n) => /^[1-9]\d*$/.test(n))
    .map((n) => readJson(path.join(versionsDir(dir), n, 'version.json')))
    .filter((v) => Number.isInteger(v?.n) && typeof v.finished === 'string')
    .sort((a, b) => a.n - b.n)
}

/** How a state of the part came to be: { kind: 'built' | 'changed' | 'asked' | 'scan', changes, instruction, file }. */
export function howMade(result) {
  const last = result?.edits?.at(-1)
  // A scan added since (addscan.js): the part's shape is the one before, measured against more.
  const scan = result?.addedScans?.at(-1)
  if (scan && !scan.rebuilt && !(last?.at > scan.at)) return { kind: 'scan', changes: [], file: String(scan.file) }
  if (!last) return { kind: 'built', changes: [] }
  const changes = (last.changes ?? []).map(String).slice(0, 20)
  return last.instruction ? { kind: 'asked', changes, instruction: String(last.instruction).slice(0, 500) } : { kind: 'changed', changes }
}

/** The part as it stands, as a version is listed; null with nothing finished. */
export function stateOf(dir, job) {
  const result = readJson(path.join(dir, 'result.json'))
  if (typeof result?.finished !== 'string') return null
  const f = runFacts(job, result)
  return { finished: result.finished, status: job.status, withinT: f.withinT, T: f.T, rms: f.rms, route: f.route, model: f.model, how: howMade(result) }
}

/** What a version holds, by its path in the job's folder: out/, and what the run left beside it. runFiles: pipeline.js RUN_FILES. */
function filesOf(dir, runFiles) {
  const out = path.join(dir, 'out')
  const names = fs.existsSync(out) ? fs.readdirSync(out).filter((f) => fs.statSync(path.join(out, f)).isFile()) : []
  return [...names.map((f) => `out/${f}`), ...besides(runFiles).filter((f) => fs.existsSync(path.join(dir, f)))]
}
const besides = (runFiles) => [...runFiles, 'cad-tree.json', 'regions.json', SCAN_POINTS_NOTE, MARK_POINTS]

/** A file as it is: its size and when it was written, to the millisecond. */
const print = (file) => {
  const s = fs.statSync(file)
  return `${s.size}:${Math.round(s.mtimeMs)}`
}

/**
 * Keep the part as it stands. Returns its version, or null: nothing finished
 * to keep, or kept already. free: disk room, for tests.
 */
export function keepVersion(dir, job, { runFiles, free, now = new Date() } = {}) {
  const state = stateOf(dir, job)
  if (!state || !Array.isArray(job.outputs)) return null
  const had = listVersions(dir)
  if (had.some((v) => v.finished === state.finished)) return null
  const last = had.at(-1)
  const n = (last?.n ?? 0) + 1
  const files = filesOf(dir, runFiles)
  const before = new Map(Object.entries(last?.files ?? {}))
  const prints = Object.fromEntries(files.map((f) => [f, print(path.join(dir, f))]))
  const same = (f) => before.get(f) === prints[f] && fs.existsSync(path.join(versionsDir(dir), String(last.n), f))
  checkRoom(dir, files.filter((f) => !same(f)).reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0), { what: 'a version of this part', free })
  const tmp = path.join(versionsDir(dir), `.${n}.tmp`)
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(path.join(tmp, 'out'), { recursive: true })
  for (const f of files) {
    const to = path.join(tmp, f)
    if (same(f)) {
      try {
        fs.linkSync(path.join(versionsDir(dir), String(last.n), f), to)
        continue
      } catch {
        /* a disk without links: copied */
      }
    }
    copyDated(path.join(dir, f), to)
  }
  const version = { n, kept: now.toISOString(), ...state, job: { status: job.status, result: job.result ?? null, outputs: job.outputs, frame: job.frame ?? null }, files: prints }
  writeFileAtomic(path.join(tmp, 'version.json'), JSON.stringify(version))
  fs.renameSync(tmp, path.join(versionsDir(dir), String(n)))
  const all = [...had, version]
  // The oldest but the first, down to the most kept.
  for (const v of all.slice(1, Math.max(1, all.length - MAX_VERSIONS + 1))) fs.rmSync(path.join(versionsDir(dir), String(v.n)), { recursive: true, force: true })
  return version
}

/**
 * The part as a version had it: its files put back in place of those there.
 * Returns what its record held, { status, result, outputs, frame }. The part
 * as it stands is the caller's to keep first.
 */
export function restoreVersion(dir, n, { runFiles }) {
  const v = listVersions(dir).find((x) => x.n === n)
  if (!v) throw new Error('This version is not kept any more.')
  const from = path.join(versionsDir(dir), String(n))
  const files = Object.keys(v.files).filter((f) => /^(out\/)?[^\\/:]+$/.test(f) && !f.includes('..'))
  const missing = files.find((f) => !fs.existsSync(path.join(from, f)))
  if (missing) throw new Error(`This version cannot be gone back to: ${path.basename(missing)} is not there.`)
  // Beside the part first, whole, so a full disk leaves it as it was.
  const next = path.join(dir, 'out.next')
  fs.rmSync(next, { recursive: true, force: true })
  fs.mkdirSync(next)
  try {
    for (const f of files) if (f.startsWith('out/')) copyDated(path.join(from, f), path.join(next, f.slice(4)))
  } catch (err) {
    fs.rmSync(next, { recursive: true, force: true })
    throw err
  }
  const out = path.join(dir, 'out')
  fs.rmSync(out, { recursive: true, force: true })
  fs.renameSync(next, out)
  for (const f of besides(runFiles)) {
    const src = path.join(from, f)
    if (files.includes(f)) {
      copyFileAtomic(src, path.join(dir, f))
      date(src, path.join(dir, f))
    } else fs.rmSync(path.join(dir, f), { force: true })
  }
  return v.job
}

/** Copied with when it was written (a copy keeps that on Windows alone), so the next version finds it unchanged. */
function copyDated(from, to) {
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE)
  date(from, to)
}
function date(from, to) {
  const s = fs.statSync(from)
  // To the whole millisecond print() reads. Set to the nanosecond as it was, each copy lost up to a
  // microsecond (libuv keeps microseconds, a double in seconds less), and a copy of a copy could
  // round to the millisecond before: the same file read as changed.
  fs.utimesSync(to, Math.round(s.atimeMs) / 1000, Math.round(s.mtimeMs) / 1000)
}

/** A version's file to look at or save: 'picture' or 'step', its full path, or null. n 'now': the part as it stands. */
export function versionFile(dir, n, what) {
  const out = n === 'now' ? path.join(dir, 'out') : path.join(versionsDir(dir), String(n), 'out')
  let names
  try {
    names = fs.readdirSync(out)
  } catch {
    return null
  }
  const found = what === 'picture' ? names.find((f) => /_model\.png$/i.test(f)) : names.filter((f) => /\.(step|stp)$/i.test(f)).sort((a, b) => /_whole\./i.test(a) - /_whole\./i.test(b) || (a < b ? -1 : 1))[0]
  // A sheet with no part on it: the part over its scan instead, pictured at the same time.
  const over = what === 'picture' && found && emptySheet(path.join(out, found)) && names.find((f) => /_views\.png$/i.test(f))
  return found ? path.join(out, over || found) : null
}

/**
 * What the two live views show of a version (public/twoparts.js; STUDIO.md W57), or null where it is not kept: its fit,
 * the scan it was built on and where that scan lies in its axes, and its files: stl, reference (the readings on the part,
 * if they are kept), each a full path. toRun: the 4×4 its STL is placed by, where that is in the scanner's coordinates.
 */
export function versionSide(dir, job, n) {
  const home = n === 'now' ? dir : path.join(versionsDir(dir), String(n))
  const result = n === 'now' || listVersions(dir).some((v) => v.n === n) ? readJson(path.join(home, 'result.json')) : null
  if (!result) return null
  const there = (f) => (f && fs.existsSync(f) ? f : null)
  // The names are of the record, so only their last part is used. A broken part: the whole of it, not the piece.
  const inOut = (name) => (typeof name === 'string' && name ? there(path.join(home, 'out', path.basename(name))) : null)
  const f = runFacts(job, result)
  const frame = result.frame?.rotation && result.frame?.translation ? result.frame : null
  const map = result.deviationMap?.reference ? there(path.join(home, 'deviation-reference.ply')) : null
  return {
    facts: { job: job.id, n, name: job.name, finished: f.finished, withinT: f.withinT, T: f.T, scan: result.scanPrint ?? null, frame, toRun: result.exportFrame === 'scan' && frame ? toRunMatrix(frame) : null, readings: Boolean(map) },
    files: { stl: inOut(result.broken?.files?.stl) ?? inOut(result.stl?.file), reference: map },
  }
}

/** A version's facts for compare.js; n 'now': the part as it stands. Null where it is not kept. */
export function versionFacts(dir, job, n) {
  if (n === 'now') {
    const result = readJson(path.join(dir, 'result.json'))
    return result ? runFacts(job, result) : null
  }
  const v = listVersions(dir).find((x) => x.n === n)
  const result = v ? readJson(path.join(versionsDir(dir), String(n), 'result.json')) : null
  return result ? runFacts({ ...job, status: v.status }, result) : null
}
