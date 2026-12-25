// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan" jobs in the app (CLEANUP.md K1): the run the queue gives
// them in place of modelling, and what the page asks of one afterwards —
// steps added, changed, taken out, undone — each played again at once in a
// worker. A job's actions go one at a time; none while its run is under way.

import fs from 'node:fs'
import path from 'node:path'
import { MAX_SCANS, MAX_UNDO, addStep, changeStep, changeScan, cleanDir, forgetList, meshSettings, moveStep, nameOf, readState, redo, removeStep, resultIsFor, saveList, scanFile, setPoses, snapshot, undo, useList, withScans, writeState } from './clean.js'
import { answer, answerWords, asksOf, findingsOf, foundPoints, openFindings, viewOf } from './findings.js'
import { askInWords, checkProposed, runAssistant, secondLook, stateLines, whichIsPart } from './aiclean.js'
import { configureLlm, keyProblem } from '../pipeline.js'
import { runsHere } from '../llm.js'
import { PROVIDERS } from '../providers.js'
import { apart, limitFor } from './work.js'
import { CleanWork } from './cleanwork.js'
import { OPS } from './ops.js'
import { SelectSession } from './selectsession.js'
import { noteLeftOut } from './onlyscanned.js'
import { buildMesh, madeUpFile, textureUvFile, textureViewFile } from './meshing.js'
import { classifyInputs } from '../meshprep.js'
import { languageOf, sizesOf } from '../locale.js'
import { reportHtml, reportOf, writeReport } from './cleanreport.js'
import { unsureWords } from './selfcheck.js'
import { matchHoles } from '../../public/clean/holes.js'
import { withoutStep, withSplit } from './splitoff.js'
import { keepChanged, openWhole, readWhole } from './wholeclean.js'
import { alignUnattended, placeAdded } from './placescans.js'
import { allScans, nextK, putBack, renameScan, takeOut } from './scanlist.js'
import { bodiesDir, bodyFile } from './meshfit.js'
import { ListPictures } from '../listpicture.js'
import { MAX_OWN_PRESETS, keptPresets, meshFor, presetFromState, presetNamed, rememberFor, stepsFor } from './cleanpresets.js'

/** The mesh's settings and steps, as a run makes the mesh from them: a change to these makes it again. */
/** What a part sent to Scan to CAD may be for (modelIt): checking needs its CAD part, so it is not offered. */
const MODEL_PURPOSES = ['cad', 'print', 'sheet']
const meshAsAsked = (m) => JSON.stringify([m.method, m.quality, m.detail, m.size, m.holes, m.triangles, m.spikes, m.even === true, m.otherSide ?? null, m.formats, m.cloudFormats, m.wanted, stepsAsAsked(m)])

/**
 * The mesh's steps that make it what it is: an opening left open on purpose (CLEANUP.md K83) is one of them where the
 * fills there are would take it, or would have; one open anyway needs no mesh made again.
 */
function stepsAsAsked({ steps, current }) {
  const filled = [...(current?.half?.holes ?? []), ...(current?.steps ?? []).flatMap((d) => d.did?.holes ?? [])]
  const held = new Set((current?.steps ?? []).filter((d) => d.did?.held).map((d) => d.id))
  const bulk = steps.some((s) => s.enabled && ((s.op === 'fillHoles' && !s.params.of && !s.params.holes && !s.params.at) || s.op === 'repair')) || Boolean(current?.half)
  const matters = (s) => bulk && (held.has(s.id) || matchHoles([s.params], filled)[0] !== null)
  return steps.filter((s) => s.op !== 'leave' || (s.enabled && matters(s)))
}

/** The file a cleaned scan is written to, in the job's out/. */
export const cleanedName = (name) => `${String(name || 'scan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)}_clean.ply`

/** The points read: those of what was split off a scan (splitoff.js) are the scan's. */
const readOf = (state) => state.scans.reduce((n, s) => n + (s.made ? 0 : s.count), 0)

/** The scans of a job's input folder a cleanup takes: its clouds and meshes, the others (a STEP, pictures) left. */
export function scansIn(inputDir) {
  const files = fs.readdirSync(inputDir).filter((f) => !f.startsWith('.')).map((f) => path.join(inputDir, f))
  const { meshes, clouds } = classifyInputs(files)
  return [...clouds, ...meshes.filter((f) => !/\.(step|stp)$/i.test(f))].sort()
}

/** A file's size and time: whether it has changed since it was read. */
export const stampOf = (file) => {
  const st = fs.statSync(file)
  return { size: st.size, mtimeMs: st.mtimeMs }
}
/** The same stamp: a file copied with its time keeps it to under a microsecond only, never to the last digit. */
export const sameStamp = (a, b) => a?.size === b?.size && Math.abs((a?.mtimeMs ?? NaN) - (b?.mtimeMs ?? NaN)) < 1

/** The settings, whether ctx holds the store or the values. */
const settingsOf = (ctx) => (typeof ctx.settings?.get === 'function' ? ctx.settings.get() : ctx.settings) ?? {}

/**
 * A preset's steps added to a cleanup's lists (CLEANUP.md K38): the cloud's from what the check found, the mesh's
 * settings and steps where it wants a mesh — all made by the app, one undo. Returns the state, not yet played.
 */
export function withPreset(state, check, preset, holeMm = 8) {
  let next = state
  for (const { op, params } of stepsFor(check, preset)) next = { ...addStep(next, { op, params, by: 'app' }).state, undo: next.undo }
  const m = meshFor(preset, holeMm)
  if (m.settings.wanted) {
    next = meshSettings(next, m.settings)
    // The mesh's own steps only where it has none: those already there were chosen.
    if (!next.mesh.steps.length) for (const st of m.steps) next = { ...addStep(next, { ...st, by: 'app', list: 'mesh' }).state, undo: next.undo }
  }
  return { ...next, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }
}

/**
 * The queue's run of a clean job: its scans read (again only where a file changed or was added), the list of steps
 * played through where the result is not already of them, the cloud written out in the formats asked, and, where a
 * mesh is wanted, the mesh made and its steps played on the engine (meshing.js). Returns what jobs.js finishes the
 * job with.
 */
export async function runClean(spec, ctx) {
  const dir = spec.dir
  const signal = ctx.signal
  const log = ctx.log ?? (() => {})
  const stage = ctx.stage ?? (() => {})
  const files = scansIn(path.join(dir, 'input'))
  if (!files.length) throw new Error('No scan to clean: a cleanup takes point clouds and meshes (PLY, XYZ, ASC, PTS, PCD, PTX, LAS, LAZ, E57, STL, OBJ, 3MF).')
  // Where the run begins, for the window's list of its stages.
  stage('clean', 5)
  let state = readState(dir)
  // Each file's scan as read before, by its name: one taken out again (CLEANUP.md K82) is not read for that.
  const was = new Map(allScans(state).filter((s) => !s.made).map((s) => [s.name, s]))
  const unread = files.filter((f) => !sameStamp(was.get(path.basename(f))?.source, stampOf(f)))
  const gone = state.scans.filter((s) => !s.made && !files.some((f) => path.basename(f) === s.name))
  const same = state.scans.length > 0 && !unread.length && !gone.length
  const out = path.join(dir, 'out', cleanedName(spec.name))
  if (!same) {
    stage('scans', 10)
    let next = nextK(state)
    const ks = unread.map((f) => was.get(path.basename(f))?.k ?? next++)
    const read = unread.length ? await apart('import', { jobDir: dir, files: unread, ks, units: spec.units ?? null }, { log, signal }) : []
    // The poses, shown and locked a scan kept by its file's name, should the same files be read again.
    const again = new Map(read.map((s, i) => [s.k, { ...s, source: stampOf(unread[i]), ...(was.has(s.name) ? { pose: was.get(s.name).pose, visible: was.get(s.name).visible, locked: was.get(s.name).locked, ...(was.get(s.name).label ? { label: was.get(s.name).label } : {}) } : {}) }]))
    const nowOf = (s) => again.get(s.k) ?? s
    const known = new Set(allScans(state).map((s) => s.k))
    state = { ...state, scans: [...state.scans.filter((s) => !gone.includes(s)).map(nowOf), ...[...again.values()].filter((s) => !known.has(s.k))], ...(state.aside ? { aside: state.aside.map(nowOf) } : {}) }
  } else log('The scans as read before: not read again')
  if (!same || !resultIsFor(dir, state) || !fs.existsSync(out)) {
    stage('steps', 40)
    state.current = await apart('replay', { jobDir: dir, state, ply: out }, { log, signal })
  }
  // Cleaned unattended (CLEANUP.md K38: the inbox, the command line, several dropped at once): the job's preset played
  // once, at its first run; changed after by hand, it is not played again.
  if (spec.cleanPreset && !state.preset) {
    const p = spec.cleanPreset
    // Several scans (CLEANUP.md K76): placed on one another and merged first, with no question.
    let aligned = null
    if (state.scans.length > 1) {
      stage('align', 50)
      try {
        aligned = await alignUnattended(dir, state, out, { log, signal })
        state = aligned.state
      } catch (err) {
        log(`Several scans, not aligned: ${err.message}. The preset ${p.name} is not played: align them, then Tidy it up.`)
        state.preset = { name: p.name, at: new Date().toISOString(), played: false, why: 'several scans' }
      }
    }
    if (state.scans.length === 1 || aligned) {
      stage('tidy', 55)
      writeState(dir, state)
      const check = await apart('check', { jobDir: dir }, { log, signal })
      const holeMm = Number(settingsOf(ctx).pipeline?.fillHolesUnderMm) || 8
      let next = withPreset(state, check, p, holeMm)
      next.current = await apart('replay', { jobDir: dir, state: next, ply: out }, { log, signal })
      log(`Cleaned with the preset ${p.name}${check.words.length ? `: ${check.words.join(', ')}` : ''}`)
      // Checked against the scans as they were (CLEANUP.md K75): a step that took part of the part tried a gentler
      // way, kept where it keeps more; what it is still unsure of said.
      stage('check', 65)
      writeState(dir, next)
      const audit = await apart('selfCheck', { jobDir: dir, state: next }, { log, signal })
      if (audit.changes.length) {
        const undo = next.undo
        for (const ch of audit.changes) next = changeStep(next, ch.id, { enabled: ch.enabled, params: ch.params })
        next = { ...next, undo }
        next.current = await apart('replay', { jobDir: dir, state: next, ply: out }, { log, signal })
      }
      // A scan left out is said first: the person may want it back.
      const unsure = [...(aligned?.left ?? []).map((l) => ({ why: 'unplaced', name: l.name, scan: l.k, at: null, pose: next.scans.find((s) => s.k === l.k)?.pose })), ...audit.unsure].slice(0, 20)
      for (const u of unsure) log(`Unsure: ${unsureWords(u)}${u.at ? ` (at ${u.at.join(', ')})` : ''}`)
      next.preset = { name: p.name, at: new Date().toISOString(), played: true, found: check.words, partKept: audit.partKept, tried: audit.tried, unsure }
      if (aligned) next.preset.aligned = { placed: aligned.placed, byMarkers: aligned.byMarkers, offered: Object.fromEntries(aligned.left.filter((l) => l.offered).map((l) => [l.k, l.offered])) }
      state = next
    }
  }
  writeState(dir, state)
  const written = [path.basename(out)]
  for (const format of state.mesh.cloudFormats ?? []) {
    if (format === 'ply') continue
    const file = out.replace(/\.ply$/i, `.${format}`)
    const r = await apart('cloudAs', { jobDir: dir, file, format }, { signal })
    // Markers (a P3, an .mkf: CLEANUP.md K62) only where the cleaned scan has some.
    if (r === 0) log(`No markers on the cleaned scan: no ${format.toUpperCase()} written`)
    else written.push(path.basename(file))
  }
  const total = readOf(state)
  log(`Cleaned: ${state.current.count.toLocaleString('en')} of ${total.toLocaleString('en')} points kept, ${state.steps.filter((s) => s.enabled).length} steps`)
  let mesh = null
  if (state.mesh.wanted) {
    if (!ctx.engine) throw new Error('A mesh is made on the engine, and there is none here.')
    // A scan's own distance; else the one its scanner's program fused it at (CAPTURE.md Y13); else 0.3 mm.
    const spacing = Math.min(...state.scans.map((x) => x.spacing || spec.capture?.spacing || 0.3))
    const holeSize = Number(settingsOf(ctx).pipeline?.fillHolesUnderMm) || 8
    const r = await buildMesh({ dir, name: spec.name, mesh: state.mesh, engine: ctx.engine, settings: { spacing, holeSize }, signal, log, stage })
    state = readState(dir)
    state.mesh = { ...state.mesh, raw: r.raw, current: r.current, stale: false }
    writeState(dir, state)
    const c = r.current
    log(`The mesh: ${(c.triangles ?? 0).toLocaleString('en')} triangles, ${c.closed ? 'closed' : `open (${c.holes.count} rim${c.holes.count === 1 ? '' : 's'})`}${c.doctor?.faults ? `, ${c.doctor.faults} faults left` : ''}`)
    mesh = { triangles: c.triangles, closed: c.closed, holes: c.holes.count, faults: c.doctor?.faults ?? null, files: c.files }
  }
  // The report (CLEANUP.md K22): JSON, and a page printed to PDF by the engine's browser where it runs, else HTML.
  const printPdf = ctx.engine && typeof ctx.engine.printPdf === 'function' ? (f) => ctx.engine.printPdf(f) : null
  try {
    written.push(...(await writeReport(path.join(dir, 'out'), readState(dir), { name: spec.name, capture: spec.capture ?? null, lang: languageOf(settingsOf(ctx)), sizes: sizesOf(settingsOf(ctx)), printPdf, log })))
  } catch (err) {
    log(`The report was not written: ${err.message}`)
  }
  // Its picture for the parts' list, there when the list asks for it (listpicture.js).
  await apart('listPicture', { jobDir: dir }, { signal }).catch((err) => {
    if (signal?.aborted) throw err
    log(`No picture for the list: ${err.message}`)
  })
  return { status: 'done', clean: { scans: state.scans.length, points: total, kept: state.current.count, steps: state.steps.filter((s) => s.enabled).length, file: path.basename(out), files: written, mesh } }
}

/** The marker sizes and the ways of finding asked for, held to what the markers step takes; those not given left out. */
function dotsAsked({ sizes, find }) {
  const p = OPS.markers.check({ sizes: sizes ?? undefined, find: find ?? undefined })
  return { ...(sizes ? { sizes: p.sizes } : {}), ...(find ? { find: p.find } : {}) }
}

/** What the parts' list says of a cleanup, its list changed. */
const countsOf = (state) => ({ kept: state.current.count, steps: state.steps.filter((s) => s.enabled).length, scans: state.scans.length, points: readOf(state) })

/** What the page asks of clean jobs: one action at a time a job. */
export class CleanJobs {
  /** jobs: the store (jobs.js). */
  constructor(jobs) {
    this.jobs = jobs
    this.locks = new Map()
    // The parts' pictures for the list, a cleanup's made again as its points change.
    this.pictures = new ListPictures(apart)
    // What the page asks for, one worker a cleanup at a time, stoppable and within a time (cleanwork.js).
    this.work = new CleanWork()
    // The selections on the view's points, each gone on from the one before (selectsession.js).
    this.selecting = new SelectSession({ aside: (...a) => this.work.ask(...a) })
    // The store asks before it runs a cleanup (jobs.js #cleanAtRest).
    jobs.cleanBusy = (id) => this.locks.has(id)
  }

  /** The job, checked to be a clean job at rest (its run not under way). */
  #job(id, { idle = true } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (job.purpose !== 'clean') throw Object.assign(new Error('This part is not a cleanup.'), { status: 409 })
    if (idle && (job.status === 'queued' || job.status === 'running')) throw Object.assign(new Error('Its scans are being read: wait for the run to finish.'), { status: 409 })
    return job
  }

  #dir(id) {
    return this.jobs.dirOf(id)
  }

  /** A task on the job's cloud in its turn (cleanwork.js), within the time its points give it. */
  #work(id, task, args, { log, signal } = {}) {
    return this.work.ask(this.#dir(id), task, args, { log, signal, limit: this.#limit(id) })
  }

  /** How long one step or one look at the job's cloud may take, ms. */
  #limit(id) {
    return limitFor(readState(this.#dir(id)).scans.reduce((n, s) => n + (Number(s.count) || 0), 0))
  }

  /** What the page asked of the cleanup and is not done, stopped: the cleanup as it was before. Returns { stopped }. */
  stop(id) {
    this.#job(id, { idle: false })
    const dir = this.#dir(id)
    const was = [this.work.stop(dir), this.selecting.stop(dir)]
    if (was.includes(true)) this.jobs.log(id, 'Stopped by you: the cleanup is as it was before')
    return { stopped: was.includes(true) }
  }

  /** fn run once the job's earlier actions are done. */
  #one(id, fn) {
    const before = this.locks.get(id) ?? Promise.resolve()
    const p = before.catch(() => {}).then(fn)
    this.locks.set(id, p)
    p.finally(() => this.locks.get(id) === p && this.locks.delete(id)).catch(() => {})
    return p
  }

  /** The cleanup as it stands, for the page: its scans, its steps, what playing them left, what can be undone. */
  view(id) {
    this.#job(id, { idle: false })
    const state = readState(this.#dir(id))
    return { ...viewOf(state), ready: state.scans.length > 0 && resultIsFor(this.#dir(id), state) }
  }

  /**
   * The list changed by change(state) → state, played again, kept, and the cleaned PLY written again. Returns the
   * view. A change whose playing fails is not kept. The one that settles the last place a waiting part asked about, by
   * an answer or by any step, sends the part on (#goesOn). said: what the log says of it.
   */
  change(id, change, { said = null, answered = false } = {}) {
    // The mesh's run is started once the change is kept and its lock let go: the queue refuses a cleanup while a
    // change to it is under way (K49 C3), so started from inside, it never ran.
    let start = false
    let asked = answered
    return this.#one(id, async () => {
      const job = this.#job(id)
      const dir = this.#dir(id)
      const state = readState(dir)
      asked ||= openFindings(state).length > 0
      if (!state.scans.length) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
      const next = change(state)
      // Played again where the steps or a scan's pose changed; a scan shown or hidden is the view's alone.
      const poses = (s) => JSON.stringify(s.scans.map((x) => [x.k, x.pose]))
      const stepsChanged = JSON.stringify(next.steps) !== JSON.stringify(state.steps) || poses(next) !== poses(state)
      // A step added last, to a result made from the list as it was: played on that result alone, not from the scans.
      const n = state.steps.length
      const appended = next.steps.length === n + 1 && JSON.stringify(next.steps.slice(0, n)) === JSON.stringify(state.steps) && poses(next) === poses(state) && resultIsFor(dir, state)
      const from = appended ? { current: state.current, step: next.steps[n] } : null
      const ply = path.join(dir, 'out', cleanedName(job.name))
      const played = stepsChanged || !resultIsFor(dir, next)
      if (played) next.current = await this.#work(id, 'replay', { jobDir: dir, state: next, from, ply }, { log: (l) => this.jobs.log(id, l) })
      if (played && asksOf(next)) next.standing = await this.#work(id, 'standing', { jobDir: dir, state: next })
      // A mesh made from the cloud as it was is not of it now: said so, and made again when asked (not at every step).
      if (stepsChanged && next.mesh.current) next.mesh = { ...next.mesh, stale: true }
      writeState(dir, next)
      if (stepsChanged) this.jobs.cleanChanged?.(id, countsOf(next))
      // The mesh's settings or steps changed, and a mesh wanted: the run that makes it, in the queue (the engine has
      // one page).
      start = next.mesh.wanted && meshAsAsked(next.mesh) !== meshAsAsked(state.mesh) && typeof this.jobs.start === 'function'
      // Made beside the answer, which does not wait for it; where a run starts, it is the run's.
      if (played && !start) this.#picture(id)
      if (said) this.jobs.log(id, said(findingsOf(next)))
      return { ...viewOf(next), ready: true, queued: start }
    })
      .then((v) => (asked && !start ? this.#goesOn(id, v) : v))
      .then((v) => (start ? this.#started(id, v) : v))
  }

  /**
   * In the cleanup of a part that waits for its unsure places (K80): once every one is settled, the part is sent on,
   * and the view names it (sentTo). A place no answer settles counts when its points are gone, or back (findings.js
   * standing): a selection deleted, the step in doubt changed.
   */
  async #goesOn(id, v) {
    const part = this.jobs.get(this.jobs.get(id)?.cleanOf?.id)
    if (part?.status !== 'waiting' || part.waitFor !== 'cleaned' || !v.findings.length || v.findings.some((f) => !f.answered)) return v
    try {
      await this.#backTo(id, part, { settled: true })
      return { ...v, sentTo: part.id }
    } catch (err) {
      // What was changed is kept all the same: the part is sent for by hand.
      this.jobs.log(id, `Every place is settled, but ${part.name} could not be built from it: ${err.message}`)
      return v
    }
  }

  /** The picture for the list made of the points as they are now, and the page told. */
  #picture(id) {
    this.pictures
      .file(this.#dir(id))
      .then(() => this.jobs.pictured?.(id))
      // None made: the one before stays, and it is tried again when next asked for.
      .catch(() => {})
  }

  /** The cleanup's run queued after a change was kept, its lock let go; the view says whether it went in. */
  #started(id, view) {
    try {
      this.jobs.start(id)
      return view
    } catch (err) {
      // Another change came in between: it is kept, and the mesh is made when asked again.
      if (err.status === 409) return { ...view, queued: false }
      throw err
    }
  }

  /** A step added to a list: list 'cloud' (the default) or 'mesh'. */
  addStep(id, { op, params, by, before, list = 'cloud' }) {
    let added = null
    return this.change(id, (s) => {
      const r = addStep(s, { op, params, by, before, list })
      added = r.step
      return r.state
    }).then((v) => ({ ...v, added: added?.id ?? null }))
  }

  changeStep(id, stepId, body, list = 'cloud') {
    return this.change(id, (s) => changeStep(s, stepId, body, list))
  }

  removeStep(id, stepId, list = 'cloud') {
    return this.change(id, (s) => (list === 'cloud' ? withoutStep(s, stepId) : removeStep(s, stepId, list)))
  }

  moveStep(id, stepId, before, list = 'cloud') {
    return this.change(id, (s) => moveStep(s, stepId, before ?? null, list))
  }

  /**
   * How the mesh is made and written ({ method, quality, formats, cloudFormats, wanted }): made again in the queue where
   * wanted. With defaults (Simple's one click, CLEANUP.md K23), a mesh with no steps of its own gets the app's: Mesh
   * Doctor's repair, and the holes under the size Settings give filled with tangent patches — a larger opening is
   * listed, never closed without asking.
   */
  meshSettings(id, { defaults = false, fillHolesMm = 8, preset = null, ...body } = {}) {
    // A preset's mesh (CLEANUP.md K38): its holes' size and its repair, in place of the app's.
    const p = preset ? this.#preset(preset) : null
    return this.change(id, (s) => {
      let next = meshSettings(s, body)
      if (defaults && next.mesh.steps.every((x) => x.op === 'leave')) {
        const steps = p ? meshFor({ ...p, mesh: true }, fillHolesMm).steps : meshFor(null, fillHolesMm).steps
        // One undo for them all: the first step's.
        steps.forEach((st, i) => {
          const added = addStep(next, { ...st, by: 'app', list: 'mesh' }).state
          next = i ? { ...added, undo: next.undo } : added
        })
      }
      return next
    })
  }

  /** A cleanup preset by name (cleanpresets.js), among the built-in ones and yours; refused when there is none. */
  #preset(name) {
    const p = presetNamed(this.jobs.settings?.get?.()?.cleaning?.presets, name)
    if (!p) throw Object.assign(new Error(`No cleanup preset named "${String(name).slice(0, 60)}".`), { status: 400 })
    return p
  }

  /**
   * The cleanup's list as it stands kept as a preset of yours (CLEANUP.md K38), for this scanner: one of that name
   * replaced. fuseMm: the distance a scan is fused again at from its frames (K78), mm, 0 for not; none: the one this
   * scan was fused again at, if it was. Returns { preset, left: what a preset cannot hold, presets: yours now }.
   */
  async savePreset(id, { name, scanner = '', fuseMm = null } = {}) {
    const job = this.#job(id, { idle: false })
    const settings = this.jobs.settings
    if (!settings?.update) throw Object.assign(new Error('Presets are kept in Settings, and there are none here.'), { status: 409 })
    // The distance given; else, a scan fused again from its frames (K78), its distance kept for the next one.
    const given = fuseMm === null || fuseMm === undefined || fuseMm === '' ? null : Number(fuseMm)
    if (given !== null && !(given >= 0 && given <= 10)) throw Object.assign(new Error('A distance to fuse at from 0 to 10 mm, or none.'), { status: 400 })
    const fused = given ?? (job.capture?.fused && job.capture.spacing > 0 ? job.capture.spacing : null)
    const { preset, left } = presetFromState(readState(this.#dir(id)), { name, scanner, fused })
    if (!preset) throw Object.assign(new Error(presetNamed([], name) ? 'That name is a built-in preset’s: give it another.' : 'Give the preset a name.'), { status: 400 })
    const c = settings.get().cleaning ?? {}
    const others = (c.presets ?? []).filter((p) => p.name.toLowerCase() !== preset.name.toLowerCase())
    if (others.length >= MAX_OWN_PRESETS) throw Object.assign(new Error(`At most ${MAX_OWN_PRESETS} presets of your own: delete one first.`), { status: 409 })
    const presets = keptPresets([...others, preset])
    await settings.update({ cleaning: { presets, lastFor: rememberFor(c.lastFor, preset.scanner, preset.name) } })
    return { preset, left, presets }
  }

  /**
   * Send to Scan to CAD (CLEANUP.md K22, K79): a new part from the cleaned scan's mesh, made and of the points as they
   * are, started in the queue for its STEP. A cleanup ends in a mesh: with none, or one the points have changed
   * since, it is refused. purpose: what the part is for in Scan to CAD (cad, print or sheet; else cad).
   * Returns the new part's summary.
   */
  modelIt(id, { purpose = 'cad' } = {}) {
    // The cleanup of a part (openFor below): its mesh goes back to that part, while the part is there.
    const of = this.jobs.get(id)?.cleanOf?.id
    const part = of ? this.jobs.get(of) : null
    if (part) return this.#backTo(id, part)
    return this.#one(id, async () => {
      const job = this.#job(id)
      const from = this.#meshReady(this.#dir(id))
      const made = this.jobs.create({ name: job.name, description: job.description, fields: job.fields ?? null, tolerance: job.tolerance, units: 'mm', purpose: MODEL_PURPOSES.includes(purpose) ? purpose : 'cad', source: 'cleanup', group: job.group })
      const to = this.jobs.inputPath(made.id, path.basename(from))
      // What the mesh made up is left open in the part's copy (onlyscanned.js, K48): no face is fitted to a guess.
      const left = await this.#work(id, 'onlyScanned', { jobDir: this.#dir(id), stl: from, out: to }).catch((err) => {
        this.jobs.log(made.id, `What the cleanup made up could not be told in its mesh: ${err.message}`)
        return null
      })
      if (left) noteLeftOut(this.#dir(made.id), path.basename(from), left)
      else fs.copyFileSync(from, to)
      return this.jobs.summary(this.jobs.start(made.id, { asked: true }))
    })
  }

  /** A mesh ready to be modelled: made, and of the points as they stand. Else it throws. */
  #meshReady(dir) {
    const state = readState(dir)
    const f = state.mesh.current?.files?.find((x) => /\.stl$/i.test(x))
    if (!f || !fs.existsSync(path.join(dir, 'out', f))) throw Object.assign(new Error('Make the mesh first: the CAD part is made from it.'), { status: 409 })
    if (state.mesh.stale) throw Object.assign(new Error('The points changed since the mesh was made: make it again first.'), { status: 409 })
    return path.join(dir, 'out', f)
  }

  /**
   * A part's own cleanup, made of its raw capture before it was modelled (CLEANUP.md K80, wholeclean.js), opened as a
   * cleanup to look at and change: the one opened before, where it is still of that cleanup, else a copy of it.
   */
  openFor(partId) {
    const part = this.jobs.get(partId)
    if (!part) throw Object.assign(new Error('No such job'), { status: 404 })
    if (part.status === 'queued' || part.status === 'running') throw Object.assign(new Error('Wait for the part to finish first.'), { status: 409 })
    const at = readWhole(this.#dir(partId))?.at ?? null
    const open = this.jobs.list().find((j) => j.cleanOf === partId && this.jobs.get(j.id).cleanOf.at === at && !['failed', 'cancelled'].includes(j.status))
    if (at && open) return open
    const made = this.jobs.create({ name: part.name, description: part.description, tolerance: part.tolerance, units: part.units, purpose: 'clean', source: 'part', cleanOf: { id: partId, at }, capture: part.capture ?? null })
    try {
      openWhole(this.#dir(partId), this.#dir(made.id))
    } catch (err) {
      this.jobs.remove(made.id, { forever: true })
      throw err
    }
    // Run once, as any cleanup is: its scans and steps are as played, so nothing is read or taken again.
    return this.jobs.summary(this.jobs.start(made.id))
  }

  /**
   * A part's cleanup sent back to it: the part built again from its mesh, the part before kept as a version. settled: by
   * the last answer, whose points the mesh may not follow yet: the part's run makes it again first (wholeclean.js).
   */
  #backTo(id, part, { settled = false } = {}) {
    return this.#one(id, async () => {
      const job = this.#job(id)
      if (!settled) this.#meshReady(this.#dir(id))
      if (part.status === 'queued' || part.status === 'running') throw Object.assign(new Error('The part is being built: wait for it to finish first.'), { status: 409 })
      job.cleanOf = { id: part.id, at: keepChanged(this.#dir(part.id), this.#dir(id)) }
      this.jobs.log(id, settled ? `Every place is settled: ${part.name} is built from this cleanup` : `Sent back to ${part.name}: the part is built again from this mesh`)
      // Sent back by a press, or by the last answer: that goes on with the run the person started, and asks for a paid
      // model not named then (jobs.js start).
      return this.jobs.summary(this.jobs.start(part.id, settled ? { agreed: part.agreed } : { asked: true }))
    })
  }

  /** Where a body to cut away or join is kept (CLEANUP.md K90), its folder made. */
  bodyPath(id, name) {
    this.#job(id, { idle: false })
    const file = path.join(bodiesDir(this.#dir(id)), bodyFile(name))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    return file
  }

  /** The mesh made again as it is asked, the cloud's steps changed since (stale), or its run failed. */
  remesh(id) {
    return this.#one(id, async () => {
      this.#job(id)
      const state = readState(this.#dir(id))
      if (!state.mesh.wanted) throw Object.assign(new Error('No mesh is asked for: make one first.'), { status: 409 })
      return { ...viewOf(state), ready: true, queued: true }
    }).then((v) => {
      // Started with its lock let go, as change() does.
      this.jobs.start(id)
      return v
    })
  }

  undo(id) {
    return this.change(id, undo)
  }

  redo(id) {
    return this.change(id, redo)
  }

  saveList(id, name) {
    return this.change(id, (s) => saveList(s, name))
  }

  useList(id, name) {
    return this.change(id, (s) => useList(s, name))
  }

  forgetList(id, name) {
    return this.change(id, (s) => forgetList(s, name))
  }

  /** A scan shown or hidden, locked or not (the view's), or given a name (name; '' for its file's again), one undo. */
  changeScan(id, k, { name, ...body } = {}) {
    return this.change(id, (s) => (name !== undefined ? withScans(s, (x) => renameScan(x, k, name)) : changeScan(s, k, body)))
  }

  /** A scan taken out of the cleanup (CLEANUP.md K82), one undo: the steps made on it with the others stay as they are. */
  takeOutScan(id, k) {
    return this.change(id, (s) => withScans(s, (x) => takeOut(x, k)))
  }

  /** A scan taken out before, had back. */
  putBackScan(id, k) {
    return this.change(id, (s) => withScans(s, (x) => putBack(x, k)))
  }

  /**
   * The files sent to the cleanup since its scans were read, joined to it (CLEANUP.md K82, placescans.js placeAdded):
   * read, each placed on the scans there and merged where it is sure, else left out and asked about; one undo. A file
   * that cannot be read is taken away again, and nothing is changed. Returns the view, with added: { scans, placed,
   * left ([{ k, name, why }]) }.
   */
  addScans(id) {
    return this.#one(id, async () => {
      const job = this.#job(id)
      const dir = this.#dir(id)
      const state = readState(dir)
      if (!state.scans.length) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
      const known = new Set(allScans(state).map((s) => s.name))
      const files = scansIn(path.join(dir, 'input')).filter((f) => !known.has(path.basename(f)))
      if (!files.length) throw Object.assign(new Error('No scan to add: send its file first.'), { status: 400 })
      const log = (l) => this.jobs.log(id, l)
      const first = nextK(state)
      const ks = files.map((_, i) => first + i)
      try {
        if (state.scans.length + files.length > MAX_SCANS || ks.at(-1) > 255) throw Object.assign(new Error(`At most ${MAX_SCANS} scans in one cleanup.`), { status: 409 })
        const read = await this.#work(id, 'import', { jobDir: dir, files, ks, units: job.units ?? null }, { log })
        const scans = read.map((s, i) => ({ ...s, source: stampOf(files[i]) }))
        const own = this.jobs.settings?.get?.()?.cleaning?.presets
        const { state: next, placed, left } = await placeAdded(dir, state, scans, {
          preset: state.preset?.played ? presetNamed(own, state.preset.name) : null,
          log,
          run: (task, args, { log: l } = {}) => this.#work(id, task, args, { log: l }),
        })
        next.current = await this.#work(id, 'replay', { jobDir: dir, state: next, ply: path.join(dir, 'out', cleanedName(job.name)) }, { log })
        if (next.mesh.current) next.mesh = { ...next.mesh, stale: true }
        writeState(dir, next)
        this.jobs.cleanChanged?.(id, countsOf(next))
        this.#picture(id)
        return { ...viewOf(next), ready: true, added: { scans: ks, placed, left } }
      } catch (err) {
        // Nothing of it kept: the cleanup is as it was, and a run again does not find the files.
        for (const f of files) fs.rmSync(f, { force: true })
        for (const k of ks) fs.rmSync(scanFile(dir, k), { force: true })
        throw err
      }
    })
  }

  /**
   * A selection of the cleaned scan split off (CLEANUP.md K88, splitoff.js), one undo: a scan of its own in this cleanup,
   * named so. note: the words of the step that takes it from the scans it was on. Returns the view.
   */
  splitOff(id, { selection, name, note } = {}) {
    return this.#one(id, async () => {
      this.#job(id)
      const dir = this.#dir(id)
      const state = readState(dir)
      if (!state.scans.length || !resultIsFor(dir, state)) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
      if (state.scans.length >= MAX_SCANS) throw Object.assign(new Error(`At most ${MAX_SCANS} scans in one cleanup.`), { status: 409 })
      const { state: next, scan } = withSplit(state, { selection, name, note: note || `Split off: ${name || 'a selection'}` })
      const on = next.steps.filter((s) => s.enabled)
      const t = Date.now()
      const { entry, removed, count } = await this.#work(id, 'splitOff', { jobDir: dir, selection, k: scan.k, header: { steps: on.map((s) => s.id), scans: next.scans.map((s) => s.k) } })
      Object.assign(scan, entry)
      next.current = { ...state.current, steps: [...state.current.steps, { id: on.at(-1).id, before: count, after: count - removed, did: { removed }, ms: Date.now() - t }], at: new Date().toISOString() }
      writeState(dir, next)
      this.jobs.cleanChanged?.(id, countsOf(next))
      this.jobs.log(id, `Split off: ${removed.toLocaleString('en')} points, a scan of their own (${scan.label})`)
      return { ...viewOf(next), ready: true }
    })
  }

  /** A selection of the cleaned scan made a cleanup of its own, where it lies; this one is left as it is. Returns its summary. */
  splitToCleanup(id, { selection, name } = {}) {
    return this.#one(id, async () => {
      const job = this.#job(id)
      const made = this.jobs.create({ name: String(name || `${job.name}, a part`).slice(0, 120), description: job.description, fields: job.fields ?? null, tolerance: job.tolerance, units: 'mm', purpose: 'clean', source: 'cleanup', group: job.group })
      try {
        await this.#work(id, 'writeSelected', { jobDir: this.#dir(id), selection, file: this.jobs.inputPath(made.id, `${cleanedName(made.name).replace(/_clean\.ply$/, '')}.ply`) })
      } catch (err) {
        this.jobs.remove(made.id, { forever: true })
        throw err
      }
      return this.jobs.summary(this.jobs.start(made.id))
    })
  }

  /** One scan's points of the cleaned scan, as a PLY made for this once: { name, file }, the file the asker's to delete. */
  async scanPly(id, k) {
    const job = this.#job(id, { idle: false })
    const dir = this.#dir(id)
    const s = readState(dir).scans.find((x) => x.k === k)
    if (!s) throw Object.assign(new Error('No such scan.'), { status: 404 })
    const file = path.join(cleanDir(dir), `save-${k}-${Date.now().toString(36)}.ply`)
    await this.#work(id, 'writeSelected', { jobDir: dir, selection: { kind: 'scan', scan: k }, file })
    const [base, its] = [job.name, nameOf(s)].map((n) => n.replace(/\.[^.]+$/, ''))
    return { name: cleanedName(its.startsWith(base) ? its : `${base} ${its}`), file }
  }

  /**
   * What the one click was unsure of answered (findings.js, CLEANUP.md K81): is 'keep', 'take', or null to ask again. In
   * the cleanup of a part that waits for these answers (K80), the last one sends the part on (#goesOn).
   */
  answer(id, finding, is) {
    return this.change(id, (s) => answer(s, finding, is), { said: (found) => answerWords(found.find((f) => f.id === finding), is), answered: is !== null })
  }

  /** What the one click was unsure of, each with its answers and what was answered; points: those they are about. */
  findings(id, { points = false } = {}) {
    this.#job(id, { idle: false })
    return points ? foundPoints(this.#dir(id)) : findingsOf(readState(this.#dir(id)))
  }

  /** Where scans stand, kept ({ k: pose }), one undo: the cloud played again from the scans so placed. */
  setPoses(id, poses) {
    return this.change(id, (s) => setPoses(s, poses))
  }

  /**
   * Scans placed on one another (CLEANUP.md phase 3), as a proposal — nothing kept: how 'auto' (by shape, K25), 'pairs'
   * (three or more pairs of points, K26: move, pairs, fine), 'markers' (their dots, K27: sizes) or 'picked' (three or
   * more markers picked on each of two scans, K69: move, onto, from, to, fine). which: the scans (their k), all shown
   * ones by default.
   */
  align(id, { how = 'auto', which = null, move, onto, pairs, from, to, fine = true, sizes } = {}) {
    this.#job(id)
    const jobDir = this.#dir(id)
    const state = readState(jobDir)
    if (state.scans.length < 2) throw Object.assign(new Error('One scan: nothing to align it with.'), { status: 409 })
    if (!resultIsFor(jobDir, state)) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
    const ks = Array.isArray(which) ? which.map(Number).filter((k) => state.scans.some((s) => s.k === k)) : null
    const log = (l) => this.jobs.log(id, l)
    if (how === 'auto') return this.#work(id, 'alignAuto', { jobDir, state, which: ks }, { log })
    if (how === 'pairs') return this.#work(id, 'alignPairs', { jobDir, state, move: Number(move), pairs, fine: fine !== false })
    if (how === 'markers') return this.#work(id, 'alignMarkers', { jobDir, state, sizes: dotsAsked({ sizes }).sizes, which: ks }, { log })
    if (how === 'picked') return this.#work(id, 'alignPicked', { jobDir, state, move: Number(move), onto: Number(onto), from, to, fine: fine !== false })
    throw Object.assign(new Error('Align: auto, pairs, markers or picked.'), { status: 400 })
  }

  // ---------------------------------------------------------------- the AI model's help (CLEANUP.md phase 4)

  /**
   * The AI help as it can be: { on, model, local (pictures stay on this computer), vision } — or { on: false, why:
   * 'off' (the AI model switched off), 'switch' (its help in a cleanup switched off), 'external' (your own agent: it
   * has the cleanup's tools over the MCP server), 'key' (problem: what is missing) }.
   */
  aiStatus() {
    const settings = this.jobs.settings
    const s = settings?.get?.() ?? {}
    const provider = s.llm?.provider
    if (!s.pipeline?.useLlm) return { on: false, why: 'off' }
    if (s.pipeline?.cleanAi === false) return { on: false, why: 'switch' }
    if (provider === 'external') return { on: false, why: 'external' }
    const problem = keyProblem(settings, { provider, model: s.llm.model, vision: s.llm.vision })
    if (problem) return { on: false, why: 'key', problem }
    const info = PROVIDERS[provider]
    return { on: true, model: `${info?.label ?? provider}${s.llm.model ? ` · ${s.llm.model}` : ''}`, local: runsHere(settings, provider, s.llm.model), vision: s.llm.vision !== false }
  }

  /** The model ready for a cleanup's action, within the month's limit, and what the action may spend. */
  async #aiReady(id) {
    const job = this.#job(id)
    const jobDir = this.#dir(id)
    const state = readState(jobDir)
    if (!state.scans.length || !resultIsFor(jobDir, state)) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
    const st = this.aiStatus()
    if (!st.on) {
      const why = { off: 'The AI model is switched off in Settings.', switch: 'The AI help is switched off for cleanups.', external: 'The AI model is your own agent: it has the cleanup’s tools (scan2cad_clean) over the app’s MCP server.' }
      throw Object.assign(new Error(st.problem ?? why[st.why]), { status: 409 })
    }
    const room = this.jobs.spendRoom?.() ?? { refused: null, limit: 0 }
    if (room.refused) throw Object.assign(new Error(room.refused), { status: 409 })
    const log = (l) => this.jobs.log(id, l)
    const m = await configureLlm(this.jobs.settings, { log, warn: log })
    if (!m) throw Object.assign(new Error('The AI model could not be started: see Settings → AI model.'), { status: 409 })
    let spent = 0
    const spend = (u) => {
      if (!u) return
      spent += Number(u.cost) || 0
      this.jobs.addSpend?.(id, u)
    }
    // "Keep names out of what the AI model reads": the scans as scan 0, scan 1 (AUDIT-2026-11-30 C4).
    const hideNames = job.hideNames ?? this.jobs.settings?.get?.()?.privacy?.hideNames === true
    return { job, jobDir, state, llm: m.llm, room, spend, log, spent: () => spent, hideNames }
  }

  /** Which of these is the part? (K33): the model's labels beside the rules', with the steps both agree on. */
  async aiPieces(id) {
    const r = await this.#aiReady(id)
    r.log(`Asking ${r.llm.label} which of the pieces is the part`)
    const prep = await this.#work(id, 'aiPrepare', { jobDir: r.jobDir, closeups: true })
    const out = await whichIsPart({ llm: r.llm, prep, description: r.job.description ?? '', spend: r.spend })
    r.log(`The AI model: ${out.pieces.map((p) => `${p.letter} ${p.model}${p.agree ? '' : ` (the rules: ${p.rules})`}`).join(', ')}; $${r.spent().toFixed(3)}`)
    return { ...out, model: r.llm.label, vision: r.llm.vision }
  }

  /** Ask in words (K34): the steps the model proposes for an instruction, checked; nothing added yet. */
  async aiWords(id, text) {
    if (!String(text ?? '').trim()) throw Object.assign(new Error('Say what to do.'), { status: 400 })
    const r = await this.#aiReady(id)
    r.log(`Asking ${r.llm.label}: ${String(text).slice(0, 200)}`)
    const prep = await this.#work(id, 'aiPrepare', { jobDir: r.jobDir, closeups: false })
    const out = await askInWords({ llm: r.llm, prep, state: r.state, text, spend: r.spend, hideNames: r.hideNames })
    return { ...out, model: r.llm.label }
  }

  /** A second look at doubtful places (K36): suggestions, each with the step it would add. */
  async aiLook(id) {
    const r = await this.#aiReady(id)
    const look = await this.#work(id, 'aiLook', { jobDir: r.jobDir, state: r.state })
    if (!look.items.length) return { items: [], model: r.llm.label }
    r.log(`Asking ${r.llm.label} for a second look at ${look.items.length} place${look.items.length === 1 ? '' : 's'}`)
    const out = await secondLook({ llm: r.llm, look, spend: r.spend })
    return { ...out, model: r.llm.label }
  }

  /**
   * The cleanup assistant (K35): the model works the list with the cleanup's tools, within the turn and spend limits
   * a run has. Its steps are the list's, made by the AI model, each undoable.
   */
  async aiAssist(id, ask = '') {
    const r = await this.#aiReady(id)
    const s = this.jobs.settings.get()
    const maxTurns = Math.max(3, Math.min(40, Number(s.llm?.maxSteps) || 30))
    r.log(`The cleanup assistant (${r.llm.label}) starts${ask ? `: ${String(ask).slice(0, 200)}` : ''}`)
    const on = {
      state: async () => stateLines(readState(r.jobDir), { hideNames: r.hideNames }).join('\n'),
      render: async (focus) => {
        const x = await this.#work(id, 'aiRender', { jobDir: r.jobDir, focus })
        return { text: x.lines.join('\n'), images: x.pngs }
      },
      apply: async (step) => {
        const v = await this.addStep(id, { ...step, by: 'ai' })
        const d = v.current?.steps?.find((x) => x.id === v.added)
        if (step.list === 'mesh') return `Added mesh step ${v.added}; the mesh is made again in the queue.`
        return d?.error ? `Added ${v.added}, but not applied: ${d.error}` : `Added ${v.added}: ${d ? (d.before - d.after).toLocaleString('en') : 0} points taken, ${v.current.count.toLocaleString('en')} left.`
      },
      undo: async () => {
        const v = await this.undo(id)
        return `Undone: ${v.steps.length} steps now, ${v.current.count.toLocaleString('en')} points.`
      },
    }
    const out = await runAssistant({ llm: r.llm, ask, description: r.job.description ?? '', on, maxTurns, maxCost: r.room.limit, spend: r.spend, log: r.log })
    r.log(`The cleanup assistant: ${out.summary.slice(0, 300)} (${out.turns} turns, $${r.spent().toFixed(3)})`)
    return { ...out, spent: +r.spent().toFixed(4), model: r.llm.label, view: this.view(id) }
  }

  /** Steps the AI model proposed, kept: added by it, together, one undo. Those that do not check are said, not added. */
  aiApply(id, steps) {
    const { ok, refused } = checkProposed(steps)
    if (!ok.length) return Promise.reject(Object.assign(new Error(refused[0]?.why ?? 'No step to add.'), { status: 400 }))
    return this.change(id, (s) => {
      let next = s
      for (const st of ok) next = { ...addStep(next, { op: st.op, params: st.params, by: 'ai', list: st.list }).state, undo: next.undo }
      return { ...next, undo: [...s.undo, snapshot(s)].slice(-MAX_UNDO) }
    }).then((v) => ({ ...v, refused }))
  }

  /**
   * The report as it stands (CLEANUP.md K22), for the page to open and print: { html, json }. A run writes it beside
   * the cleaned scan; this one follows every step changed since.
   */
  report(id) {
    const job = this.#job(id, { idle: false })
    const state = readState(this.#dir(id))
    if (!state.scans.length) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
    const r = reportOf(state, { name: job.name, capture: job.capture ?? null })
    return { json: r, html: reportHtml(r, { lang: languageOf(this.jobs.settings?.get?.() ?? {}), sizes: sizesOf(this.jobs.settings?.get?.() ?? {}) }) }
  }

  /**
   * What of the mesh is made up rather than scanned (CLEANUP.md K48): a byte a triangle of its STL, 1 where made up;
   * empty where no mesh was made since this was kept.
   */
  madeUp(id) {
    this.#job(id, { idle: false })
    const f = madeUpFile(this.#dir(id))
    return fs.existsSync(f) ? fs.readFileSync(f) : Buffer.alloc(0)
  }

  /**
   * The texture laid on the mesh last made, as the view takes it (CLEANUP.md K63): what 'uv' (Float32 u v a corner of
   * each triangle of its STL, in the STL's order) or 'picture' (PNG); null where none was.
   */
  texture(id, what) {
    this.#job(id, { idle: false })
    if (what !== 'uv' && what !== 'picture') throw Object.assign(new Error('A texture: its uv or its picture.'), { status: 404 })
    const f = (what === 'uv' ? textureUvFile : textureViewFile)(this.#dir(id))
    return fs.existsSync(f) ? fs.readFileSync(f) : null
  }

  /** Where a pick should land (CLEANUP.md K26): a marker dot's or a round rim's centre near it, or null. */
  snap(id, point) {
    this.#job(id, { idle: false })
    if (!Array.isArray(point) || point.length !== 3 || !point.every((v) => Number.isFinite(Number(v)))) throw Object.assign(new Error('Snap: a point, x y z.'), { status: 400 })
    return this.#work(id, 'snap', { jobDir: this.#dir(id), point: point.map(Number) })
  }

  /** Pictures of the cleaned cloud for an agent (K32): the lettered sheet and the pieces' table; with focus a close-up. */
  async pictures(id, focus = null) {
    this.#job(id, { idle: false })
    const x = await this.#work(id, 'aiRender', { jobDir: this.#dir(id), focus })
    return { text: x.lines.join('\n'), images: x.pngs.map((p) => Buffer.from(p).toString('base64')) }
  }

  /** The gaps between the scans, for the view's points (the first `first`, or those inside box): CLEANUP.md K29. */
  gaps(id, { first = 600000, box = null } = {}) {
    this.#job(id, { idle: false })
    const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
    const jobDir = this.#dir(id)
    return this.#work(id, 'gaps', { jobDir, state: readState(jobDir), first: Math.max(1000, Math.min(5_000_000, Math.floor(Number(first) || 600000))), box: b })
  }

  /** How far the points the view shows lie from where they were read, or with mesh, its triangles from the points: moved.js, K84. */
  async moved(id, { first = 600000, box = null, mesh = false } = {}) {
    this.#job(id, { idle: false })
    const jobDir = this.#dir(id)
    const state = readState(jobDir)
    const stl = mesh ? state.mesh.current?.files?.find((f) => /\.stl$/i.test(f)) : null
    if (mesh && !stl) throw Object.assign(new Error('There is no mesh yet.'), { status: 409 })
    const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
    return this.#work(id, 'moved', { jobDir, state, stl, first: Math.max(1000, Math.min(5_000_000, Math.floor(Number(first) || 600000))), box: b })
  }

  /** The points in a thin slab at a plane, laid flat: slice.js, K87. */
  async slice(id, { point, normal, thick }) {
    this.#job(id, { idle: false })
    const three = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
    if (!three(point) || !three(normal) || !(Math.hypot(...normal) > 1e-6)) throw Object.assign(new Error('A slice needs a point and a normal, x,y,z each.'), { status: 400 })
    return this.#work(id, 'slice', { jobDir: this.#dir(id), point, normal, thick: Math.min(50, Math.max(0.01, Number(thick) || 0.5)) })
  }

  /**
   * What the cloud holds, read without changing it (analyse.js): 'pieces' (and the view's points' piece), 'dots',
   * 'planes' (the marker files' cutting planes, K66) or 'check'. listed: the marker files' markers alone, even where a markers step took them out, the search only where
   * they give none (the cutting plane through three markers, K66). signal: given up, it is not worked out further.
   */
  analyse(id, what, { first = 600000, box = null, sizes, find, listed = false, signal } = {}) {
    this.#job(id, { idle: false })
    const jobDir = this.#dir(id)
    if (what === 'pieces') {
      const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
      return this.#work(id, 'pieces', { jobDir, first: Math.max(0, Math.min(5_000_000, Math.floor(Number(first) || 0))), box: b }, { signal })
    }
    if (what === 'dots') return this.#work(id, 'dots', { jobDir, ...dotsAsked({ sizes, find }), listed: listed === true }, { signal })
    if (what === 'planes') return this.#work(id, 'planes', { jobDir }, { signal })
    if (what === 'check') return this.#work(id, 'check', { jobDir }, { signal })
    throw Object.assign(new Error('Analyse: pieces, dots, planes or check.'), { status: 400 })
  }

  /**
   * One click (CLEANUP.md K14, ahead of K23): the scan checked, and the steps it calls for added together — one change,
   * one undo — made by the app. Returns the cleanup, with check: what the check found.
   */
  async tidy(id, { preset = null } = {}) {
    // With a preset (CLEANUP.md K38): what the check found, done as the preset says, smoothing and thinning too; its
    // mesh is left to Make the mesh. Without: the check's steps as they are.
    const p = preset ? this.#preset(preset) : null
    const check = await this.analyse(id, 'check')
    const view = await this.change(id, (s) => {
      let next = s
      for (const { op, params } of p ? stepsFor(check, p) : check.steps) next = { ...addStep(next, { op, params, by: 'app' }).state, undo: next.undo }
      // One undo for the lot: the lists as they were before the first.
      return { ...next, undo: [...s.undo, snapshot(s)].slice(-50) }
    })
    return { ...view, check, preset: p?.name ?? null }
  }

  /** The first max points of the result (an even sample), or, with box, the first max inside it. */
  points(id, { max = 500000, box = null, before = false, list = null, signal } = {}) {
    this.#job(id, { idle: false })
    const m = Math.max(1000, Math.min(5_000_000, Math.floor(Number(max) || 500000)))
    // What a kept list leaves of the scans, beside what the steps do now (CLEANUP.md K94).
    if (list) return this.#work(id, 'keptList', { jobDir: this.#dir(id), state: useList(readState(this.#dir(id)), list), max: m }, { signal })
    // The scans as read, before the steps (CLEANUP.md K23).
    if (before) return this.#work(id, 'before', { jobDir: this.#dir(id), scans: readState(this.#dir(id)).scans.filter((s) => !s.made), max: m }, { signal })
    return box ? this.#work(id, 'box', { jobDir: this.#dir(id), box, max: m }, { signal }) : this.#work(id, 'sample', { jobDir: this.#dir(id), max: m }, { signal })
  }

  /**
   * How many points a selection takes of the whole result, and which of its first `first` (of those inside box, with
   * one). signal: given up, it is not worked out where its turn has not come.
   */
  select(id, selection, first = 500000, box = null, { signal } = {}) {
    this.#job(id, { idle: false })
    const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
    return this.selecting.select(this.#dir(id), { selection, first: Math.max(0, Math.min(5_000_000, Math.floor(Number(first) || 0))), box: b }, { signal, limit: this.#limit(id) })
  }

  /** The points read, their pieces told apart, and sorted to grow by `by` mm, ahead of the first Item or Piece (the page, as the tool is taken up). */
  prepareSelect(id, by = null) {
    this.#job(id, { idle: false })
    return this.selecting.prepare(this.#dir(id), Number(by) > 0 && Number(by) <= 50 ? Number(by) : null, { limit: this.#limit(id) })
  }
}

/**
 * The points as bytes for the page: a little header (count, total, flags: 1 colour, 2 scan), then x y z as float32,
 * the colours as bytes (r g b), the scan of each as a byte, each part padded to 4 bytes.
 */
export function packPoints({ count, total, positions, colors, scan, frames, scatter }) {
  const pad4 = (n) => (n + 3) & ~3
  const sure = Boolean(frames && scatter)
  const flags = (colors ? 1 : 0) | (scan ? 2 : 0) | (sure ? 4 : 0)
  const size = 12 + count * 12 + (colors ? pad4(count * 3) : 0) + (scan ? pad4(count) : 0) + (sure ? count * 4 + pad4(count * 2) : 0)
  const buf = Buffer.alloc(size)
  buf.writeUInt32LE(count, 0)
  buf.writeUInt32LE(total, 4)
  buf.writeUInt32LE(flags, 8)
  let o = 12
  Buffer.from(positions.buffer, positions.byteOffset, count * 12).copy(buf, o)
  o += count * 12
  if (colors) {
    Buffer.from(colors.buffer, colors.byteOffset, count * 3).copy(buf, o)
    o += pad4(count * 3)
  }
  if (scan) {
    Buffer.from(scan.buffer, scan.byteOffset, count).copy(buf, o)
    o += pad4(count)
  }
  if (sure) {
    Buffer.from(scatter.buffer, scatter.byteOffset, count * 4).copy(buf, o)
    o += count * 4
    Buffer.from(frames.buffer, frames.byteOffset, count * 2).copy(buf, o)
  }
  return buf
}
