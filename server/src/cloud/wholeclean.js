// SPDX-License-Identifier: AGPL-3.0-only
// One press from a raw capture to its STEP (CLEANUP.md K80). A scan for CAD
// cleaned before it is modelled (Settings › Pipeline, cleaning.beforeRuns, or
// taken whole from a scanner's program) gets the light cleaning of
// beforerun.js, which takes only what is surely not the part. Where the scan
// is a raw capture — a table under it, marker blocks, a clamp, several scans
// or pieces, a point cloud as its scanner's program wrote it, or fused from its
// frames — it takes the whole one click instead: runClean (cleanjobs.js) as an unattended cleanup runs it,
// aligned and merged, tidied, checked against itself, meshed. The part is then
// modelled from the mesh it ends in, in the same job.
//
// The cleanup is kept in the part's folder (WHOLE_DIR, laid out as a cleanup
// job is), with what it was made of (whole.json): a run again takes it as it
// is. "Open the cleanup" makes a cleanup of its own from it (openWhole); its
// mesh sent back takes its place (keepChanged), and the part is built again.
// What the one click was unsure of is asked there, one question at a time
// (findings.js, K81); a part that waits for them goes on by itself once the
// last is answered, its mesh made again first where the answers changed it.
//
// The mesh is left open where nothing was scanned (method open), or keeps a
// scan's own triangles where it came as a mesh: drawn closed, a side never
// scanned would be modelled and measured as if it had been.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from '../atomic.js'
import { MARKER_EXT, MESH_EXT, SIDECAR_EXT, ext, isMarkerText, plyHeader } from '../meshprep.js'
import { BASE_REACH, LEAST_KEPT, describeCleaned, nearestTo } from './beforerun.js'
import { cleanDir, readState, resultFile, writeState } from './clean.js'
import { cleanedName, runClean, sameStamp, stampOf } from './cleanjobs.js'
import { BUILT_IN } from './cleanpresets.js'
import { findingsOf } from './findings.js'
import { OPS } from './ops.js'
import { readCloud } from './store.js'
import { apart } from './work.js'

/** The part's own cleanup, in its job's folder: input, clean and out, as a cleanup job has them. */
export const WHOLE_DIR = 'cleanup'
const KEPT = 'whole.json'
export const wholeDir = (jobDir) => path.join(jobDir, WHOLE_DIR)

/** The preset it is cleaned with: Standard, its mesh as the header says. scan: every scan came as a mesh. */
export const wholePreset = ({ scan = false } = {}) => ({ ...BUILT_IN.find((b) => b.id === 'standard'), method: scan ? 'scan' : 'open' })

/**
 * Why a scan is a raw capture, from its check (analyse.js checkCloud), in words; null where it is not one. A mesh
 * (mesh: true) is not told by its loose pieces nor by marker blocks: a finished mesh's large flat triangles leave their
 * corners apart, and three of the test meshes (a CAD export, a gear) read as set among blocks; the light cleaning
 * (beforerun.js) judges those. Marker dots, specks and doubled layers alone are left to the light cleaning and the run's own steps.
 */
export function rawWhy(check, { mesh = false } = {}) {
  const step = (op, fn = () => true) => (check?.steps ?? []).some((s) => s.op === op && fn(s.params ?? {}))
  if (step('base')) return 'the table it stood on is in it'
  if (!mesh && (check?.markerPieces ?? 0) > 0) return 'marker blocks stand round it'
  if (step('delete', (p) => p.fixture)) return 'a clamp stands against it'
  if (!mesh && step('isolate', (p) => (p.remove?.length ?? 0) > (check?.markerPieces ?? 0))) return 'large pieces stand apart from it'
  return null
}

/** The makers of scanners whose programs name themselves in the clouds they write. Revo Scan's was seen ("created by revopoint 3D"); the others' are their names. */
const SCANNER_MAKERS = /revopoint|revo scan|creality|shining|einscan|exscan|einstar/i

/**
 * Whether a file is a point cloud as a scanner's program wrote it: its fused points, before a mesh was made of them or
 * anything was cut away (Revo's 34cf221e and 44a8ac6f, in which the check finds only small pieces apart). A cloud that
 * another program wrote (this one, Banana Scan) is not told by its file.
 */
export function scannersCloud(file) {
  const h = ext(file) === 'ply' ? plyHeader(file) : null
  return h?.faces === 0 && h.comments.some((c) => SCANNER_MAKERS.test(c))
}

/**
 * What a kept cleanup was made of: the scans' names, sizes and times, and the units they were read in. A scan written
 * as a PLY for the engine (a glTF, an FBX) is written again by every run: the file it came from is what counts.
 */
function keyOf(jobDir, files, units) {
  const input = path.join(jobDir, 'input')
  const given = (f) => {
    if (path.dirname(path.resolve(f)) === path.resolve(input)) return f
    const n = fs.readdirSync(input).find((x) => MESH_EXT.has(ext(x)) && path.parse(x).name === path.parse(f).name)
    return n ? path.join(input, n) : f
  }
  return { units: units ?? null, files: files.map((f) => ({ name: path.basename(given(f)), ...stampOf(given(f)) })) }
}
const sameKey = (a, b) => a?.units === b.units && a.files?.length === b.files.length && a.files.every((f, i) => f.name === b.files[i].name && sameStamp(f, b.files[i]))

/** The part's kept cleanup: { key, whole, why, by, file, summary }, or null. */
export function readWhole(jobDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(wholeDir(jobDir), KEPT), 'utf8'))
  } catch {
    return null
  }
}
/** Whether the part's cleanup was changed by hand: then it is what the part is built from. */
export const changedByHand = (jobDir) => readWhole(jobDir)?.by === 'person'
const writeWhole = (jobDir, w) => writeFileAtomic(path.join(wholeDir(jobDir), KEPT), JSON.stringify(w, null, 1))

/** A file put in another folder without its bytes written twice where the disk can: a hard link, else a copy. */
function put(from, to) {
  try {
    fs.linkSync(from, to)
  } catch {
    fs.copyFileSync(from, to)
    const st = fs.statSync(from)
    fs.utimesSync(to, st.atime, st.mtime)
  }
}

/**
 * A cleanup's state in the words the part keeps of it: what was read and kept, what each step took, what is unsure and
 * not answered, and what was answered (K81).
 */
export function summaryOf(dir, extra = {}) {
  const state = readState(dir)
  const points = state.scans.reduce((n, s) => n + s.count, 0)
  const steps = (state.current?.steps ?? []).map((st) => {
    const { op } = state.steps.find((x) => x.id === st.id) ?? {}
    return { op, words: OPS[op]?.words ?? op, removed: st.before - st.after, ...(st.error ? { error: st.error } : {}) }
  })
  const p = state.preset ?? {}
  const found = findingsOf(state)
  return {
    scans: state.scans.length,
    points,
    kept: state.current?.count ?? 0,
    steps,
    found: p.found ?? [],
    partKept: p.partKept ?? null,
    unsure: found.filter((f) => !f.answered).map(({ why, share, name, at, words }) => ({ why, share, name, at, words })),
    settled: found.filter((f) => f.answered).map(({ why, words, answered }) => ({ why, words, answered })),
    ...(p.aligned ? { placed: p.aligned.placed } : {}),
    mesh: { triangles: state.mesh.current?.triangles ?? null, closed: state.mesh.current?.closed ?? null },
    ...extra,
  }
}

/** The STL a cleanup's mesh was last written to, or null. */
export function meshOf(dir) {
  const f = readState(dir).mesh.current?.files?.find((x) => /\.stl$/i.test(x))
  const file = f ? path.join(dir, 'out', f) : null
  return file && fs.existsSync(file) ? file : null
}

/** The points it left, as the PLY it wrote (with how sure each is, where the scan says), or null. */
const cloudOf = (dir, name) => {
  const file = path.join(dir, 'out', cleanedName(name))
  return fs.existsSync(file) ? file : null
}

/**
 * The mesh as the part is modelled from it: without the wide sides and holes it made up (onlyscanned.js, K48), where a
 * cleanup changed by hand was meshed closed, say. { file, left }: left what was left out, or null.
 */
async function forPart(dir, file, { settings, log, signal }) {
  const out = path.join(cleanDir(dir), 'for-part.stl')
  const across = Number(settings?.get?.()?.pipeline?.fillHolesUnderMm) || 8
  const left = await apart('onlyScanned', { jobDir: dir, stl: file, out, across }, { log, signal })
  return { file: left ? out : file, left }
}

/** Why the base the one click took is not to be trusted (beforerun.js BASE_REACH), or null. */
function baseDoubt(dir, check) {
  const state = readState(dir)
  const base = (state.current?.steps ?? []).find((st) => state.steps.find((x) => x.id === st.id)?.op === 'base' && st.did?.plane)
  if (!base) return null
  const gap = nearestTo(readCloud(resultFile(dir)), base.did.plane)
  const stand = check && check.blocks >= 2 && check.blocksOnBase !== null && check.blocksOnBase <= BASE_REACH
  return gap > BASE_REACH && !stand ? `what it took for a base is ${gap.toFixed(1)} mm from the rest, which does not stand on it: maybe a flat part` : null
}

/**
 * The scans of a CAD run cleaned whole where they are a raw capture. job: the run's spec (dir, name, units, capture);
 * files: its scan, or a part in pieces' scans. Returns { whole: true, file (an STL, mm), left (forPart), cloud, summary, by, at } or { whole:
 * false, why }: then the light cleaning is the run's. What was found is kept, so that a run again does not ask again.
 */
export async function cleanWhole({ job, files }, { engine, settings, log = () => {}, signal } = {}) {
  const dir = wholeDir(job.dir)
  const key = keyOf(job.dir, files, job.units)
  const had = readWhole(job.dir)
  if (had && sameKey(had.key, key)) {
    if (!had.whole) return { whole: false, why: had.why }
    if (readState(dir).mesh.stale) {
      // Its answers changed the points (K81): the mesh made of them again, nothing else played again.
      log('What the cleanup was unsure of was answered: its mesh made again')
      await runClean({ id: job.id, dir, name: job.name, units: job.units ?? null, capture: job.capture ?? null }, { engine, settings, log, signal })
      had.summary = summaryOf(dir, { why: had.summary?.why })
      writeWhole(job.dir, had)
    }
    const file = meshOf(dir)
    if (file) {
      log(had.by === 'person' ? 'Cleaned as you changed it: the cleanup taken as it stands' : 'Cleaned whole before: the cleanup taken as it stands')
      return { whole: true, ...(await forPart(dir, file, { settings, log, signal })), cloud: cloudOf(dir, job.name), summary: had.summary, by: had.by, at: had.at }
    }
  }
  const mesh = files.every((f) => MESH_EXT.has(ext(f)) && !(ext(f) === 'ply' && plyHeader(f)?.faces === 0))
  fs.rmSync(dir, { recursive: true, force: true })
  for (const d of ['input', 'out', 'clean']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  const no = (why) => {
    for (const d of ['input', 'out', 'clean']) fs.rmSync(path.join(dir, d), { recursive: true, force: true })
    writeWhole(job.dir, { key, whole: false, why })
    return { whole: false, why }
  }
  // The scans with the marker lists and pictures dropped beside them; no other scan of the job.
  for (const f of files) put(f, path.join(dir, 'input', path.basename(f)))
  const given = path.join(job.dir, 'input')
  for (const n of fs.existsSync(given) ? fs.readdirSync(given) : []) {
    const from = path.join(given, n)
    const to = path.join(dir, 'input', n)
    if (!fs.existsSync(to) && fs.statSync(from).isFile() && (MARKER_EXT.has(ext(n)) || isMarkerText(from) || SIDECAR_EXT.has(ext(n)))) put(from, to)
  }
  // The check reads what the scanner's program said of the scan from here (analyse.js captureOf).
  writeFileAtomic(path.join(dir, 'job.json'), JSON.stringify({ capture: job.capture ?? null }))

  let why = files.length > 1 ? `${files.length} scans of one part` : job.capture?.fused ? 'it was fused from its scanner’s frames' : null
  let check = null
  if (files.length === 1) {
    const file = path.join(dir, 'input', path.basename(files[0]))
    const scans = await apart('import', { jobDir: dir, files: [file], units: job.units ?? null }, { log, signal })
    const state = { ...readState(dir), scans: scans.map((s) => ({ ...s, source: stampOf(file) })) }
    state.current = await apart('replay', { jobDir: dir, state }, { log, signal })
    writeState(dir, state)
    check = await apart('check', { jobDir: dir }, { log, signal })
    why ??= rawWhy(check, { mesh }) ?? (scannersCloud(file) ? 'its points are as its scanner’s program wrote them' : null)
  }
  if (!why) return no('not a raw capture')
  log(`A raw capture (${why}): cleaned whole before it is modelled, as Clean a scan’s one click does`)
  const made = await runClean({ id: job.id, dir, name: job.name, units: job.units ?? null, capture: job.capture ?? null, cleanPreset: wholePreset({ scan: mesh && files.length === 1 }) }, { engine, settings, log, signal })
  const state = readState(dir)
  if (state.preset?.played === false) return no('its scans could not be placed on one another')
  const file = meshOf(dir)
  if (!file) return no('no mesh was made of it')
  if (made.clean.kept < LEAST_KEPT * made.clean.points) return no(`it would keep only ${made.clean.kept.toLocaleString('en')} of ${made.clean.points.toLocaleString('en')} points`)
  const doubt = baseDoubt(dir, check)
  if (doubt) return no(doubt)
  const summary = summaryOf(dir, { why })
  const at = new Date().toISOString()
  writeWhole(job.dir, { key, whole: true, by: 'app', at, summary })
  return { whole: true, ...(await forPart(dir, file, { settings, log, signal })), cloud: cloudOf(dir, job.name), summary, by: 'app', at }
}

/** What a cleanup took, in one line of English: the report's preparation line and the log. */
export function describeWhole(s, by = 'app') {
  const d = describeCleaned({ points: s.points, kept: s.kept, steps: s.steps })
  const settled = (s.settled ?? []).map((u) => `${u.words}: ${u.answered === 'keep' ? 'kept' : 'taken away'}`)
  const notes = [...(settled.length ? [`answered: ${settled.join('; ')}`] : []), ...(s.unsure?.length && by !== 'person' ? [`unsure of: ${s.unsure.map((u) => u.words).join('; ')}`] : [])]
  return {
    step: d.step.replace(/^cleaned the scan first \([^)]*\)/, `cleaned the scan whole first (${by === 'person' ? 'as changed by hand' : s.why ?? 'a raw capture'})${s.scans > 1 ? `, ${s.placed ?? s.scans} of ${s.scans} scans placed on one another and merged` : ''}`),
    note: notes.length ? notes.join('. ') : undefined,
  }
}

/** The part's cleanup copied into a cleanup job's folder (to: its input, clean and out), as it stands. */
export function openWhole(jobDir, to) {
  const dir = wholeDir(jobDir)
  if (!readWhole(jobDir)?.whole || !fs.existsSync(cleanDir(dir))) throw Object.assign(new Error('This part has no cleanup to open: its scan was not cleaned whole, or its working files are gone. Build it again.'), { status: 409 })
  for (const d of ['input', 'clean', 'out']) fs.cpSync(path.join(dir, d), path.join(to, d), { recursive: true, preserveTimestamps: true })
}

/**
 * A cleanup changed by hand (from: its job's folder) put in the place of the part's own, for the part's next run.
 * Returns when it was put there, which names it.
 */
export function keepChanged(jobDir, from) {
  const had = readWhole(jobDir)
  if (!had?.whole) throw Object.assign(new Error('The part’s own cleanup is gone: build the part again first.'), { status: 409 })
  const dir = wholeDir(jobDir)
  // Beside it first, then in its place: a full disk part way leaves the one there was.
  const next = `${dir}-next`
  fs.rmSync(next, { recursive: true, force: true })
  try {
    for (const d of ['input', 'clean', 'out']) fs.cpSync(path.join(from, d), path.join(next, d), { recursive: true, preserveTimestamps: true })
    // Sent as it stands: what is not answered in it is taken as settled.
    const summary = summaryOf(next, { why: had.summary?.why, unsure: [] })
    const at = new Date().toISOString()
    fs.writeFileSync(path.join(next, KEPT), JSON.stringify({ key: had.key, whole: true, by: 'person', at, summary }, null, 1))
    fs.rmSync(dir, { recursive: true, force: true })
    fs.renameSync(next, dir)
    return at
  } finally {
    fs.rmSync(next, { recursive: true, force: true })
  }
}
