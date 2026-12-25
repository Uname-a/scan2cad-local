// SPDX-License-Identifier: AGPL-3.0-only
// "Add a scan" to a part already built (ROADMAP.md B8): the new scan placed on
// the first in the part's own axes (cloud/placeadded.js), what the part only
// inferred held against it (cloud/addedread.js), and its new surface merged
// into the project's scan. The part's features are not touched: where it still
// fits, its faces go from inferred to measured. Where the new scan shows
// otherwise, the places are listed and the part is built again there, by the
// AI model or the built-in route (jobs.js).
//
// It goes through the queue as any change to a finished part does (jobs.js
// edit): the part as it stood is a version first, and is put back whole when
// the scan is refused, the disk is full, the change is cancelled or the app
// stops. The file is kept in the job's added/, never among the first scan's.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { apart } from './cloud/work.js'
import { closeCloudApart, cloudToSplatsApart } from './cloudwork.js'
import { CLOUD_EXT, MESH_EXT, ext, isMarkerText, isPointText } from './meshprep.js'
import { MM_PER, chooseUnits } from './units.js'
import { forgetScanPoints } from './marks.js'
import { writeFileAtomic } from './atomic.js'
import { readDeviationPly } from './deviation.js'
import { heldWords, placeWords } from './addedwords.js'

export const ADDED = 'added'
/** The scans one part takes this way. */
export const MAX_ADDED = 12
/** What the engine's own fit of the merge may still move the scan by (mm): more, and it is not where it was placed. */
const STAYS = 0.02
/** New surface under this share of the scan shows nothing the first did not. */
const SHOWS = 0.005

export const pct = (x) => (x === null ? '?' : `${Math.round(100 * x)} %`)
const mm = (x) => `${Number(Math.abs(x).toPrecision(2))} mm`

/** Whether a file can be a scan to add: { ok, why }. */
export function addable(name) {
  const e = ext(name)
  if (e === 'step' || e === 'stp') return { ok: false, why: 'A STEP is a drawing, not a scan.' }
  if ((MESH_EXT.has(e) || CLOUD_EXT.has(e)) && !isMarkerText(name)) return { ok: true, why: null }
  return { ok: false, why: `Not a scan file: ${name}` }
}

/** What a request to add a scan may hold, checked: { id, file, units, pairs, across, shows, rebuild }. */
export function addRequest(b) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 })
  if (!/^[a-f0-9]{8}$/.test(String(b?.id ?? ''))) throw bad('The scan to add is not here: send it first.')
  const file = path.basename(String(b.file ?? ''))
  const can = addable(file)
  if (!can.ok) throw bad(can.why)
  const units = b.units === undefined || b.units === null || b.units === '' || b.units === 'auto' ? null : String(b.units)
  if (units && !MM_PER[units]) throw bad('units: mm, cm, m, in or ft.')
  let pairs = null
  if (b.pairs !== undefined && b.pairs !== null) {
    const point = (p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(x))
    if (!Array.isArray(b.pairs) || b.pairs.length < 3 || b.pairs.length > 20 || !b.pairs.every((p) => point(p?.scan) && point(p?.part))) throw bad('pairs: three or more { scan: [x, y, z], part: [x, y, z] }, the same places on the new scan (as its file has them) and on the part.')
    pairs = b.pairs.map((p) => ({ scan: p.scan.map(Number), part: p.part.map(Number) }))
  }
  let across = null
  if (b.across !== undefined && b.across !== null && b.across !== '') {
    if (typeof b.across !== 'number' || !(b.across > 0 && b.across <= 10_000)) throw bad('across: what calipers read across the part, mm.')
    across = b.across
  }
  if (b.shows !== undefined && !['unseen', 'any'].includes(b.shows)) throw bad('shows: unseen or any.')
  return { id: b.id, file, units, pairs, across, shows: b.shows ?? 'unseen', rebuild: b.rebuild !== false }
}

/** Where an added scan's file lies. */
export const addedFile = (dir, a) => path.join(dir, ADDED, a.id, a.file)

/** The scans added to the part as it stands (its result). */
export function addedOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')).addedScans ?? []
  } catch {
    return []
  }
}

/** Uploads never taken in (the change refused, cancelled), and files of no version still kept: gone. keep: their ids. */
export function dropUnused(dir, keep) {
  const root = path.join(dir, ADDED)
  let names
  try {
    names = fs.readdirSync(root)
  } catch {
    return
  }
  for (const n of names) if (!keep.has(n)) fs.rmSync(path.join(root, n), { recursive: true, force: true })
}

const printOf = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** The same file as the first scan, or as one added before: its name, or null. */
function sameAs(file, dir, before) {
  const size = fs.statSync(file).size
  const others = [...fs.readdirSync(path.join(dir, 'input')).map((f) => path.join(dir, 'input', f)), ...before.map((a) => addedFile(dir, a))]
  let mine = null
  for (const f of others) {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile() || fs.statSync(f).size !== size) continue
    mine ??= printOf(file)
    if (printOf(f) === mine) return path.basename(f)
  }
  return null
}

/** Why a scan was not placed, and what to do: a sentence or two. */
export function refusalWords(place) {
  const again = 'Leave marker dots on the part in both scans, or scan it standing so that this scan also sees some of what the first did.'
  const points = 'Or give three points that are the same on both.'
  switch (place.why) {
    case 'little':
    case 'nothing':
      return `it could not be placed on the first scan: ${place.onPart >= 0.5 ? `only ${pct(place.overlap)} of it lies on surface the first one has` : 'the two share too little of the same shape'}. Is it the same part, in the same units? ${again} ${points}`
    case 'conflict':
      return `it could not be placed on the first scan: where it fits best, ${pct(place.inside)} of the one passes through the other. If the part bent or a scan has the table in it, scan it again or clean it first. ${points}`
    case 'ambiguous':
      return `it fits the part in ${place.ways ?? 'more than one'} different ways, and nothing tells which is right. ${again} ${points}`
    case 'loose': {
      const how = place.loose.map((l) => (l.how === 'round' ? `turn about ${l.axis}` : `slide along ${l.axis}`)).join(' and ')
      // A flat part turned over: its rim is all both scans saw. One size settles it.
      const flat = place.loose.filter((l) => l.how !== 'round')
      const across = flat.length === 1 ? ` Say what calipers read across the part along ${flat[0].axis}, and it is placed by that.` : ''
      return `it could not be placed surely: the surface the two scans share would let it ${how}, and what it measured there would be made up.${across} ${again} ${points}`
    }
    case 'across':
      return place.least ? `the calipers' figure cannot be the size across it there: one of the scans alone is ${mm(place.least)} from its face to where its walls end.` : "with the calipers' figure it does not lie on the first scan. Is it the size across the part from the side of the one scan to the side of the other?"
    case 'points':
      return `the points given do not agree with one another: the same distances differ by ${mm(place.rms)} between the two scans. Pick them again.`
    default:
      return 'it could not be placed on the first scan.'
  }
}

/** Why a scan was not placed, as the part keeps it so that it can be placed by hand (jobs.js refusedScan): { id, file, units, shows, rebuild, why, words, along }; along: the one way it slides, which calipers settle, or null. */
export function refusedScan(request, err) {
  const place = err?.code === 'not-placed' ? err.place : null
  if (!place || place.placed || !request) return null
  const slides = (place.loose ?? []).filter((l) => l.how !== 'round')
  return { id: request.id, file: request.file, units: request.units, shows: request.shows, rebuild: request.rebuild, why: place.why, words: err.message, along: slides.length === 1 ? slides[0].axis : null }
}

const refused = (why, place = null) => Object.assign(new Error(why), { code: 'not-placed', place })

/** A file's first 4 KB, as text. */
function headOf(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const b = Buffer.alloc(4096)
    return b.toString('latin1', 0, fs.readSync(fd, b, 0, b.length, 0))
  } finally {
    fs.closeSync(fd)
  }
}

/** The file as a mesh the engine and the arithmetic read, in the job's scratch folder: { file, units, from }. */
async function asMesh({ file, units: chosen, work, clean, log, signal }) {
  let units = chooseUnits(file, chosen)
  const e = ext(file)
  let cloud = CLOUD_EXT.has(e) || isPointText(file)
  let at = file
  if (clean) {
    const out = path.join(work, `cleaned.${cloud ? 'ply' : 'stl'}`)
    try {
      const r = await apart('forRun', { file, workDir: path.join(work, 'clean'), out, units: chosen ?? null, mesh: !cloud }, { log, signal })
      if (r.used) {
        log(`Cleaned before it is added: ${(r.points - r.kept).toLocaleString('en')} of ${r.points.toLocaleString('en')} points taken away`)
        at = out
        units = { units: 'mm', from: `${r.units}, put in mm when it was cleaned` }
      }
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      log(`It could not be cleaned before it is added (${err.message}): taken as it was scanned`)
    }
  }
  // A PLY of points alone is a cloud whatever its name says.
  if (!cloud && ext(at) === 'ply') cloud = !/element face [1-9]/.test(headOf(at))
  if (cloud) {
    const c = await cloudToSplatsApart(at, path.join(work, 'points.stl'), { log, signal })
    at = path.join(work, 'closed.stl')
    await closeCloudApart(c.data, at, { log, signal })
  }
  return { file: at, units: units.units, from: units.from }
}

/** x ↦ R x + t of a run's frame, as a pose (16 numbers, a column after another). */
const poseOf = ({ rotation: R, translation: t }) => [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, t[0], t[1], t[2], 1]
const inFrame = (p, f) => [0, 1, 2].map((a) => f.rotation[3 * a] * p[0] + f.rotation[3 * a + 1] * p[1] + f.rotation[3 * a + 2] * p[2] + f.translation[a])

/** A pose into the run's axes, as one into the first file's own, mm there before the calipers' scale c: what a later run starts from. */
export function poseInFile(T, frame, c) {
  const R = frame.rotation
  const t = frame.translation
  const at = (v) => [0, 1, 2].map((a) => R[a] * v[0] + R[3 + a] * v[1] + R[6 + a] * v[2])
  const cols = [0, 1, 2].flatMap((k) => [...at([T[4 * k], T[4 * k + 1], T[4 * k + 2]]), 0])
  return [...cols, ...at([T[12] - t[0], T[13] - t[1], T[14] - t[2]]).map((v) => v / c), 1]
}

/** The new surface merged into the engine's scan where it was placed. Throws where the engine puts it elsewhere. */
export async function mergeAt({ file, holds, call, tryCall }) {
  await call('mesh_merge_open', { path: file, units: 'mm' })
  let kept = false
  try {
    const p = (await call('mesh_merge_place', { pairs: holds.map((h) => ({ other: h, mesh: h })) })).json?.placement
    const R = p?.rotation
    const t = p?.translation
    // How far it moves the points it is held by: the farthest apart of the scan.
    const off = R && t ? Math.max(...holds.map((h) => Math.hypot(...[0, 1, 2].map((a) => R[3 * a] * h[0] + R[3 * a + 1] * h[1] + R[3 * a + 2] * h[2] + t[a] - h[a])))) : Infinity
    if (!(off <= STAYS)) throw new Error(`the engine put it ${Number.isFinite(off) ? `${off.toFixed(3)} mm off` : 'nowhere near'} where it was placed`)
    const edit = (await call('mesh_merge', { dropDoubled: true })).json
    kept = true
    await call('mesh_use_edited', {})
    return { off, added: edit?.report?.added ?? null }
  } finally {
    if (!kept) await tryCall('mesh_merge_clear', {}, { quiet: true })
  }
}

/** The part's faces as they were backed before: what the adding changes. */
const sureness = (p) => (p ? { backedPct: p.backedPct ?? null, inferredPct: p.inferredPct ?? null, faces: p.faces ?? null } : null)

/**
 * A scan added to the open project's part (pipeline.js editOnce): placed, read, merged; its record put on the result.
 * Throws, code 'not-placed' with why and what to do, where it cannot be placed surely or shows nothing new.
 */
export async function addScanTo({ job, request, result, changed = false, settings, call, tryCall, log, stage, signal }) {
  const a = request.addScan
  const dir = job.dir
  const file = addedFile(dir, a)
  if (!fs.existsSync(file)) throw new Error('the scan to add is no longer here: add it again.')
  if (result.route === 'inspect') throw new Error('this scan was checked against a CAD part: there is no part of its own to add to.')
  if (!result.frame) throw new Error('this part was built by an older version of the app, which did not keep where its scan lay: run it again, then add the scan.')
  const before = result.addedScans ?? []
  if (before.length >= MAX_ADDED) throw new Error(`a part takes ${MAX_ADDED} added scans at most.`)
  const twin = sameAs(file, dir, before)
  if (twin) throw refused(`it is the same file as ${twin}, which the part has already.`)
  const work = path.join(dir, 'added-work')
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  try {
    stage('add', 15)
    log(`Adding a scan: ${a.file}`)
    const T = result.tolerance?.T ?? 0.1
    const mesh = await asMesh({ file, units: a.units, work, clean: settings.cleaning?.beforeRuns === true || job.cleanFirst === true, log, signal })
    // The first scan's own scale (the calipers', a uniform calibration's), which the same scanner gives this one.
    const scale = (result.frame.mmPerUnit ?? 1) / (MM_PER[result.units?.units] ?? 1)
    const factor = MM_PER[mesh.units] * scale
    const stretch = result.frame.stretch ?? null
    const firstPly = path.join(work, 'first.ply')
    const partStl = path.join(work, 'part.stl')
    await call('export_cloud', { format: 'ply', path: firstPly })
    const whole = result.broken?.piece ? result.broken.whole : null
    await call('reverse_export_stl', { path: partStl, resolution: 'normal', ...(whole ? { bodies: [whole] } : {}) })
    stage('place', 25)
    const k = [0, 1, 2].map((i) => factor * (stretch?.[i] ?? 1))
    const r = await apart(
      'addScan',
      {
        firstPly,
        partStl,
        file: mesh.file,
        factor,
        stretch,
        sprayMm: job.sprayMm > 0 ? job.sprayMm : 0,
        tolerance: T,
        frame: poseOf(result.frame),
        // The first scan's marker dots, taken off it before it was aligned.
        dots: (result.markers ?? []).map((d) => inFrame(d.center, result.frame)),
        pairs: a.pairs?.map((p) => ({ other: p.scan.map((v, i) => v * k[i]), mesh: p.part })) ?? null,
        across: a.across ?? null,
        asked: (result.scanAgain?.places ?? []).filter((p) => p.why !== 'noisy').map((p) => p.box),
        shows: a.shows,
        out: path.join(work, 'new.stl'),
      },
      { log, signal },
    )
    const { place, read, wrote } = r
    if (!place.placed) {
      log(`Not placed (${place.why}): ${pct(place.overlap)} of it on the first scan, ${pct(place.onPart)} on the part`)
      throw refused(refusalWords(place), { ...place, T: undefined })
    }
    const by = { markers: `by ${place.dots} marker dots both scans have`, points: 'from the points given', frame: 'where its file put it', shape: 'by the shape the two share' }[place.source]
    log(`Placed ${by}: ${pct(place.overlap)} of it on the first scan, ${place.rms?.toFixed(3) ?? '?'} mm RMS; ${pct(read.fresh)} where the first saw nothing (${read.freshArea} mm²), ${read.within === null ? '' : `${pct(read.within)} of that on the part to ±${T} mm`}`)
    if (place.across) log(`Its size across along ${place.across.axis} is the ${place.across.mm} mm the calipers read`)
    const byHand = place.source === 'points' && place.loose?.length ? place.loose : null
    if (byHand) log(`Held by the points given alone: ${byHand.map((l) => (l.how === 'round' ? `turned about ${l.axis}` : `along ${l.axis}`)).join(', ')}`)
    if (place.taken === 'unseen') log('The part looks the same turned over: taken as the side the first scan did not see')
    if (!(read.fresh >= SHOWS) || !wrote.added) throw refused('it shows nothing the first scan did not see: the part is as well measured as before.', place)
    stage('merge', 40)
    const merged = await mergeAt({ file: path.join(work, 'new.stl'), holds: wrote.holds, call, tryCall })
    log(`Merged: ${wrote.added.toLocaleString('en')} triangles added, ${wrote.doubled.toLocaleString('en')} left out where the first scan has them`)
    for (const p of read.places) log(`Otherwise than the part: ${placeWords(p)}`)
    const n3 = (x) => (x === null || x === undefined ? null : Math.round(x * 1000) / 1000)
    result.addedScans = [
      ...before,
      {
        id: a.id,
        file: a.file,
        at: new Date().toISOString(),
        units: mesh.units,
        chosenUnits: a.units,
        firstUnits: result.units?.units ?? 'mm',
        source: place.source,
        taken: place.taken ?? null,
        dots: place.dots,
        ...(place.across ? { across: place.across } : {}),
        ...(byHand ? { byHand } : {}),
        overlap: n3(place.overlap),
        rms: n3(place.rms),
        moved: n3(merged.off),
        points: r.points,
        added: wrote.added,
        fresh: n3(read.fresh),
        freshArea: read.freshArea,
        within: n3(read.within),
        T,
        places: read.places,
        more: read.more,
        before: sureness(result.provenance),
        // What was asked for, held against what is still wanting once the part is measured anew (scanagain.js).
        ...(result.scanAgain?.places?.length ? { asked: result.scanAgain.places } : {}),
        ...(changed ? { afterChange: true } : {}),
        pose: poseInFile(place.T, result.frame, scale),
      },
    ]
    if (result.scan?.triangles) result.scan = { ...result.scan, triangles: result.scan.triangles + wrote.added }
    result.prep = [...(result.prep ?? []), addedStep(result.addedScans.at(-1))]
    // Written again from the merged scan as the part is finished; marks numbered on the first scan alone stay its own.
    forgetScanPoints(dir, { marked: Boolean(result.marked) })
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

/** What was added, as the report's preparation lists it. */
export function addedStep(a) {
  const by = { markers: `by ${a.dots} marker dots`, points: 'from points given', frame: 'in its file’s own frame', shape: 'by shape' }[a.source] ?? 'where it was placed before'
  return {
    step: `added a scan, ${a.file}, placed ${by} (${pct(a.overlap)} of it on the first, ${a.rms} mm RMS)`,
    note: [`${a.freshArea} mm² the first scan did not see; what both saw is the first one's.`, a.taken === 'unseen' ? 'The part looks the same turned over: it was taken as the side not seen before.' : '', ...heldWords(a)].filter(Boolean).join(' '),
  }
}

/** What the AI model is asked, where the added scan shows otherwise. */
export function rebuildInstruction(a) {
  const boxes = a.places.map((p, i) => `${i + 1}. ${placeWords(p)}; within x ${p.box.min[0]} to ${p.box.max[0]}, y ${p.box.min[1]} to ${p.box.max[1]}, z ${p.box.min[2]} to ${p.box.max[2]}.`)
  return [
    `A second scan (${a.file}) was added to this part's scan. It shows surface the part was built without, and the part differs from it at ${a.places.length === 1 ? 'one place' : `${a.places.length} places`}:`,
    ...boxes,
    'Measure the scan there and change the part to fit it. Change only what those places need: leave every other feature and size as it is.',
  ].join('\n')
}

/**
 * How a part is built again after a scan was added: { how: 'model', instruction }, { how: 'builtin' }, or null with
 * why ('fits': nothing to change, 'off': not asked for, 'picked': points picked alone hold the scan there, 'hand': changed or made by hand, 'outside': the person's own
 * agent made it, 'nomodel'). llm: the settings' model for changes, as set up, or null.
 */
export function rebuildPlan({ result, request, llm }) {
  const a = result.addedScans?.at(-1)
  if (!a?.places?.length) return { how: null, why: 'fits' }
  if (request?.rebuild === false) return { how: null, why: 'off' }
  // Half a millimetre of picking shows as places too: no part is built, and no model paid, for that.
  if (a.byHand?.length) return { how: null, why: 'picked' }
  if (llm) return { how: 'model', instruction: rebuildInstruction(a) }
  if (result.route !== 'profile') return { how: null, why: 'nomodel' }
  if (result.edits?.length) return { how: null, why: 'hand' }
  return { how: 'builtin' }
}

/** Whether a part built again (its record's result) fits worse than it did (a version, versions.js): by half a percent, or at a looser tolerance. */
export const fitsWorse = (now, was) => !(now?.withinT >= (was.withinT ?? 0) - 0.5) || now.T > 1.05 * was.T

/** The last added scan's places stand as they were, whatever was changed: told so on the part's result, written too. */
export function notMended(dir, result) {
  const a = result.addedScans?.at(-1)
  if (!a) return
  a.rebuilt = false
  const file = path.join(dir, 'result.json')
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (kept.addedScans?.length) kept.addedScans.at(-1).rebuilt = false
  writeFileAtomic(file, JSON.stringify(kept, null, 2))
}

/** Built again, a place counts as mended where this share of the scan off the part there lies on it since. */
const MENDED = 0.5

/** The share of the scan within ±T of the part at the places (in the axes of frame), by the readings kept in dir; null where there are none. */
function shareAt(dir, places, frame, T) {
  let r
  let F
  try {
    r = readDeviationPly(path.join(dir, 'deviation-scan.ply'))
    F = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')).frame ?? frame
  } catch {
    return null
  }
  const R = F.rotation
  const t = F.translation
  let n = 0
  let on = 0
  for (let i = 0; i < r.count; i++) {
    const d = [0, 1, 2].map((a) => r.positions[3 * i + a] - t[a])
    const p = inFrame([0, 1, 2].map((a) => R[a] * d[0] + R[3 + a] * d[1] + R[6 + a] * d[2]), frame)
    if (!places.some(({ box: b }) => p.every((v, a) => v >= b.min[a] && v <= b.max[a]))) continue
    n++
    if (Math.abs(r.values[i]) <= T) on++
  }
  return n ? on / n : null
}

/**
 * Whether a part built again was mended where the last added scan shows otherwise: { mended, was, now }, the shares of
 * the scan on it there, before (the version's folder) and since. The whole part's fit does not tell: it can rise a
 * little with the place left as it was, and the part have lost its dimensions for it.
 */
export function mendedAt(dir, before) {
  let old
  try {
    old = JSON.parse(fs.readFileSync(path.join(before, 'result.json'), 'utf8'))
  } catch {
    return { mended: false, was: null, now: null }
  }
  const places = old.addedScans?.at(-1)?.places ?? []
  const T = old.tolerance?.T ?? 0.1
  const was = old.frame ? shareAt(before, places, old.frame, T) : null
  const now = old.frame ? shareAt(dir, places, old.frame, T) : null
  return { mended: was !== null && now !== null && now - was >= MENDED * (1 - was) && now > was, was, now }
}

/**
 * The scans added to a part, merged in a run from the start (pipeline.js runJob), where they were placed before: the
 * scan just opened stands in its file's axes at scale (the calipers' and the calibration's). Returns their records.
 */
export async function mergeAdded({ job, units, scale, stretch, settings, call, tryCall, log, signal, warn }) {
  const done = []
  for (const a of job.added ?? []) {
    const file = addedFile(job.dir, a)
    const work = path.join(job.dir, 'added-work')
    try {
      if (!fs.existsSync(file)) throw new Error('its file is no longer kept')
      if (units !== a.firstUnits) throw new Error(`the first scan is now read in ${units}, not ${a.firstUnits}: add it again`)
      fs.rmSync(work, { recursive: true, force: true })
      fs.mkdirSync(work, { recursive: true })
      const mesh = await asMesh({ file, units: a.chosenUnits, work, clean: settings.cleaning?.beforeRuns === true || job.cleanFirst === true, log, signal })
      const firstPly = path.join(work, 'first.ply')
      await call('export_cloud', { format: 'ply', path: firstPly })
      const at = a.pose.map((v, i) => (i >= 12 && i < 15 ? v * scale : v))
      const r = await apart('addScan', { firstPly, file: mesh.file, factor: MM_PER[mesh.units] * scale, stretch, sprayMm: 0, at, out: path.join(work, 'new.stl') }, { log, signal })
      if (r.wrote.added) await mergeAt({ file: path.join(work, 'new.stl'), holds: r.wrote.holds, call, tryCall })
      log(`Merged the scan added to it, ${a.file}, where it was placed before: ${r.wrote.added.toLocaleString('en')} triangles`)
      done.push({ ...a, added: r.wrote.added, rebuilt: true })
    } catch (err) {
      if (err.code === 'cancelled' || err.code === 'page_lost' || signal?.aborted) throw err
      log(`The scan added to it, ${a.file}, was not merged: ${err.message}`)
      warn(`The scan added to this part, ${a.file}, was left out of this run: ${err.message}.`)
    } finally {
      fs.rmSync(work, { recursive: true, force: true })
    }
  }
  return done
}
