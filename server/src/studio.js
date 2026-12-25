// SPDX-License-Identifier: AGPL-3.0-only
// Studio (STUDIO.md, W16): a finished part kept open in the engine while a
// person runs the engine's tools on it by hand, from a window of its own
// (studio.html). Nothing reaches the part's files until "Update the part":
// the engine's project is then saved and goes the way "Edit in Banana Scan"
// goes — measured, exported, kept as a version (pipeline.js runEdit).
//
// The routes (service.js), and what they answer. An error is { error, code }.
//
//   GET  /api/jobs/:id/studio               { open, opening, running, state, autosave, canOpen, why }
//   POST /api/jobs/:id/studio { action }
//          open { from?: 'autosave' }       { state, T, tools }
//          beat                             { ok: true }
//          undo | redo | reset              { state }
//          stop                             { ok: true, stopped: how many calls }
//          sketch { sketch: { id, bar } | null }  { ok: true }; the sketch editor opened on a sketch, or away
//          save                             { ok: true }; the session as it stands saved beside the part
//          keep                             the job's summary; the session is over
//          discard                          { ok: true }; the session is over
//   GET  /api/jobs/:id/studio/tools         { tools: [{ name, group, title, description, inputSchema, changes }], kinds }
//   POST /api/jobs/:id/studio/call { tool, args }
//                                           { ok, json, text, images, error, stopped?, lost?, trust?, state? }
//   POST /api/jobs/:id/studio/trust { element } | { dimension }
//   POST /api/jobs/:id/studio/before { feature, round | rays }: read on the part as it stood before that feature (beforefeature.js)
//                                           { trust }: the ± of what was fitted or measured (trust.js)
//   POST /api/jobs/:id/studio/shape         { seq, solid, faces, colours, fit, before, failed }
//   GET  /api/jobs/:id/studio/shape/:seq/(stl|faces|scan|reference)
//   POST /api/jobs/:id/studio/body { seq } | { seq, rays }  { bends, edges } | { walls }: the shape's own form (bodyshape.js)
//   POST /api/jobs/:id/studio/variant { name, values, stl }  { name, files, volume, size } | { name, error }, state (variants.js)
//   POST /api/jobs/:id/studio/scan          { scan: { n, triangles, pose } | null }; the scan whole, written out
//   POST /api/jobs/:id/studio/mesh { edit, given, of, preview? } | { against }
//                                           { ok, json, error, state }: the scan's mesh edited (studiomesh.js), or what the part is measured against
//   GET  /api/jobs/:id/studio/scan/:n       its triangles, a binary STL
//
// Codes: 'busy' (the engine is wanted elsewhere), 'ended' (this part is not
// open in Studio), 'stopped' (the step was stopped by "stop") and 'engine'
// (it is not running) answer 409; the rest answer 400: 'gone' (a part that
// cannot be opened), 'unchanged' and 'no_solid' (nothing to update the part
// with, or no solid: the session goes on), 'bad', 'refused' (an undo, a redo).
//
// State: { job, seq, since, changed, steps, building, canUndo, canRedo, undo, redo, T, features, rollback, parameters,
// elements, dimensions, sections, bodies, tree, scan, mesh, fit, before, did } — docs/api/http.md says each. seq goes up by
// one with every step of the engine's history made, undone or redone; the shape's seq counts the shapes.
//
// The engine is held from the moment a part is opened until its session is
// over and the engine has settled: jobs.engineHeld and the live view ask
// state(), and jobs.engineFree() is called at the end.

import fs from 'node:fs'
import path from 'node:path'
import { between } from '../public/studio/rigid.js'
import { isGone } from './afresh.js'
import { MOST_RAYS } from './bodyshape.js'
import { writeFileAtomic } from './atomic.js'
import { confineCall, opensSession, READS_INTO_PART } from './enginetools.js'
import { readMakers } from './makers.js'
import { toolRefused } from './manycopies.js'
import { looseEnds } from './looseends.js'
import { summarizeModel } from './model.js'
import { BY_HAND, handProject } from './byhand.js'
import { closedFrom, putBehind } from './behind.js'
import { checkBefore, readBefore } from './beforefeature.js'
import { closedSolid, ENGINE_EDIT_FILE, projectFiles, waitForBodies } from './pipeline.js'
import { markCarried, shareCounted } from './pastbreak.js'
import { compareCounts, compareScore } from './profile.js'
import { readTrust, restsFor } from './trust.js'
import { foundIn, guessesUnder } from '../public/studio/found.js'
import { dropEmptyWork } from './provenance.js'
import { sessionScanMesh } from './scanmesh.js'
import { bodyShapeApart, joinMeshApart, layOnReferenceApart, lieOnReferenceApart, measureLiveApart, partMeshApart, readingsApart, readReferenceApart, scanMeshApart, stepChosenApart, stepFacesApart } from './scanwork.js'
import { exportChosen } from './stepchosen.js'
import { sheetStl } from './studiosheet.js'
import { whole } from './spilled.js'
import { failuresOf, keepRefusals } from './studiorefusals.js'
import { checkOver, elementsIn, named, rewriteReadings } from './pinned.js'
import { checkPick, dropPinDraft, hasPinDraft, keepPins, pin, pinnedIn, repin } from './readings.js'
import { dropDraft, hasDraft, keepDraft, readStudioRegions, writeDraft } from './studioregions.js'
import { besideFaces, besideTold, countBesideBy, entryOf, isUnit, keepBeside, openBeside, openCopy, rescaleBeside, takeUpBeside } from './studiobeside.js'
import { compareBeside, layOnBeside } from './studiolay.js'
import { refusedOf, togetherArgs } from './studiogroups.js'
import { dropNext, HAND_FILE, keptMesh, meshEdit } from './studiomesh.js'
import { poseIn, poseOf, wholeScan } from './studioscan.js'
import { buildVariant, checkedVariant } from './variants.js'
import { HOLDS_PAGE } from './pagewatch.js'
import { inTime, settledIn, STEP_LIMIT_MS, STOP_WAIT_MS } from './steplimit.js'

/** A finished part's statuses a session may be opened on. */
const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])
const STUDIO_DIR = 'studio'
/** In the part's input/: what a tool is given to read (uploadTo), never taken for a scan. */
export const STUDIO_INPUT = 'studio'
/** The session of a window gone quiet, or as it stood at the last shape: the engine's project, and what was done beside it. */
export const AUTOSAVE_FILE = 'studio-autosave.bananascan'
const AUTOSAVE_NOTE = 'studio-autosave.json'
/** The same as it was when a change asked for in words began (askBegun). */
export const ASKED_FILE = 'studio-before-asked.bananascan'
const AUTOSAVE_NEW = 'studio-autosave.new.bananascan'
/** Without a word from the window for this long, and nothing running, the session is saved and the engine let go. */
export const QUIET_MS = 3 * 60 * 1000
const LOOK_EVERY_MS = 10 * 1000
/** How long the engine's stop waits for the session to be saved, by a page that answers at all (STOP_WAIT_MS); one that does not is not waited for. */
const LEAVE_MS = 30 * 1000
/** How long a change is given to build a solid before it is said to leave none. */
const SOLID_MS = 2000
/** Features that make no solid by themselves: on them alone there is none to wait for. */
const NO_BODY = new Set(['sketch', 'curve', 'plane', 'axis', 'point'])
/**
 * The session is saved after every change, before the next one is taken up. Where that takes longer than this, as it does
 * on a scan of millions of triangles, all of which are written each time, it waits for a pause: twice as long as a save takes,
 * and after LATEST_SAVE_MS of changes on end it is saved all the same.
 */
const SLOW_SAVE_MS = 1000
const LATEST_SAVE_MS = 2 * 60 * 1000
/** After an edit of the scan's mesh the shape may not be asked for, by which the others are saved: a brush's strokes follow each other. Saved once they rest this long. */
const MESH_REST_MS = 3000
/** A tolerance nothing lies over, mm: no patches of the scan are gathered. */
const NO_PATCHES = 1e6
/** The engine's undo history holds this many steps; past it the oldest fall off. */
const HISTORY_STEPS = 64

/** A refusal with a code the page reads (above). */
export class StudioError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** What stands before the line of a step the app's own AI model made (studioask.js). */
export const BY_MODEL = 'AI model'

/** Codes the service answers with 409; any other is 400. */
export const STUDIO_CONFLICTS = new Set(['busy', 'ended', 'stopped', 'lost', 'engine'])

/** A change asked for in words that the engine froze under twice (askBegun). title: the tool's it was in; back: the part put back as it was before. */
const twiceWords = (title, back) => `The engine stopped answering a second time in this change${title ? `, during “${title}”` : ''}: the change stops here. The part is as it was ${back ? 'before it' : 'last saved'}.`
const OVER = 'This part is not open in Studio any more.'
/** The engine's words without its code in front ("invalid_state: There is nothing to undo."). */
const plain = (err) => String(err?.message ?? err).replace(/^[a-z][a-z0-9_]*: /, '')

/** A tool's group: its name's first word, and of the reverse tools the second too, reverse_body_check → reverse.body. */
const groupOf = (name) => {
  const [a, b] = name.split('_')
  return a === 'reverse' && b ? `${a}.${b}` : a
}

/** Tools that write a file or read the engine itself, and leave the part as it is though the engine does not call them read-only. */
const ONLY_WRITES = /^(export_|reverse_export_|mesh_export|deviation_export$|project_save$|bananascan_)/
/** Tools that only read, by their names: for an engine that does not say. */
const READS = /(_list|_read|_get|_describe|_check|_compare|_review|_probe|_schema|_state|_recent|_query|_nearest|_inspect|_doctor|_candidates|_preview|_hotspots|_evidence)$|^(scan_qa|guide_read|view_render|history_checkpoint|reverse_build)$/

/** Whether a tool may change the part: false only where it is known not to, as a cut's pieces only looked at (args), by preview: true and nothing like it, or the planes along a path with none made. */
export function toolChanges(tool, args = null) {
  if (ONLY_WRITES.test(tool.name) || (tool.name === 'reverse_feature_add' && args?.preview === true) || (tool.name === 'reverse_plane_along_path' && args?.create === false)) return false
  const says = tool.annotations?.readOnlyHint
  return typeof says === 'boolean' ? !says : !READS.test(tool.name)
}

/** How many of the engine's steps the next undo or redo is: those of one edit but its last are false (session.steps). */
function reach({ steps, undone }, how) {
  let n = 1
  while (how === 'undo' ? steps.at(-1 - n) === false : undone.at(-n) === false) n++
  return n
}

/** Where the scan lies, to tell that it was moved. */
const boundsOf = (state) => JSON.stringify([state?.scan?.bounds ?? null, state?.scan?.pose ?? null])

const firstSentence = (text) => String(text ?? '').split(/(?<=[.!?])\s|\n/)[0].trim()

/** The engine's tools as Studio offers them: all but those that open or replace the session, and the batch, whose calls nobody would check. */
export function toolList(tools) {
  const list = [...tools.values()]
    .filter((t) => !opensSession(t.name, t) && t.name !== 'bananascan_batch')
    .map((t) => ({
      name: t.name,
      group: groupOf(t.name),
      title: t.title || t.annotations?.title || firstSentence(t.description) || t.name,
      description: t.description ?? '',
      inputSchema: t.inputSchema ?? { type: 'object' },
      changes: toolChanges(t),
    }))
  const feature = tools.get('reverse_feature_add')?.inputSchema?.properties?.feature
  return { tools: list, kinds: feature?.properties?.kind?.enum ?? [] }
}

/** What a call did, in a line: the tool's title, the names of what it made or changed, and a guess it is or stands on. */
export function didLine(tool, args, json, state) {
  const title = tool?.title || tool?.annotations?.title || tool?.name || 'A change'
  const named = (v, list) => {
    if (v && typeof v === 'object') return v.name ?? named(v.feature ?? v.id, list)
    return (typeof v === 'number' ? list?.find((x) => x.id === v)?.name : v) ?? null
  }
  const of = (one, many, list) => [one, ...(Array.isArray(many) ? many : [])].map((v) => named(v, list)).filter((v) => typeof v === 'string' && v)
  // What the engine says it made first (a name given by it), then what the call named.
  const tries = [
    [json?.feature, json?.features, state?.features],
    [args?.feature, args?.features, state?.features],
    [json?.element, json?.elements, state?.elements],
    [args?.element, args?.elements, state?.elements],
    [args?.parameter ?? (args?.expression ? args?.name : null), args?.parameters, state?.parameters],
    [args?.body, args?.bodies, state?.bodies],
    [args?.dimension ?? json?.dimension, null, state?.dimensions],
  ]
  const names = [...new Set(tries.map((t) => of(...t)).find((n) => n.length) ?? [])]
  const said = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
  const under = guessesUnder(args?.feature, state?.elements ?? []).map((e) => e.name)
  const guess = foundIn(json?.element)?.guess ? ' (a guess)' : under.length ? ` (on a guess: ${under.join(', ')})` : ''
  return `${title}${said ? `: ${said}` : ''}${typeof args?.expression === 'string' ? ` = ${args.expression}` : ''}${guess}`.slice(0, 200)
}

/** The part's features as the engine's list of them has them. */
const featuresOf = (brief) => (brief?.features ?? []).map((f) => ({ ...f, suppressed: f.status === 'suppressed', rolledBack: f.status === 'rolled back' }))
/** The part's bodies as the engine's session_state has them. */
const bodiesOf = (session) => (session?.plugins?.reverse?.bodies ?? []).map((b) => ({ ...b, solid: b.closed === true }))

export class Studio {
  /**
   * busy(id): why the engine cannot be had now for that part, or null. stopLive(): the live view let go of the engine.
   * tell({ job, open }): a part opened, or its session over. now: the clock; later: a call put off. steps: the pipeline's, for a test's own.
   */
  constructor({ engine, jobs, log = () => {}, busy = () => null, stopLive = async () => {}, tell = () => {}, now = Date.now, steps = {}, stepMs = STEP_LIMIT_MS, leaveMs = LEAVE_MS, heardMs = STOP_WAIT_MS, later = setTimeout, papers = () => ({}) }) {
    this.engine = engine
    this.jobs = jobs
    this.log = log
    this.busy = busy
    this.stopLive = stopLive
    this.tell = tell
    this.now = now
    this.stepMs = stepMs
    this.leaveMs = leaveMs
    this.heardMs = heardMs
    this.later = later
    this.papers = papers
    this.steps = { waitForBodies, measure: measureLiveApart, readFaces: stepFacesApart, readBody: bodyShapeApart, scanMesh: scanMeshApart, readings: readingsApart, readReference: readReferenceApart, layOnReference: layOnReferenceApart, lieOnReference: lieOnReferenceApart, writeStep: stepChosenApart, partMesh: partMeshApart, joinMesh: joinMeshApart, ...steps }
    /** The part open: see open(). Set as long as the engine is held. */
    this.session = null
    /** The engine's work, one step after another. */
    this.work = Promise.resolve()
    this.timer = setInterval(() => this.lookQuiet().catch(() => {}), LOOK_EVERY_MS)
    this.timer.unref?.()
  }

  /** What /api/state says: the part open, or null. */
  state() {
    return this.session ? { job: this.session.id, since: this.session.since } : null
  }

  // ---- what a part can do

  /** Why a part cannot be opened now: { code, message }, or null. */
  #refusal(id) {
    const job = this.jobs.get(id)
    if (!job) return { code: 'gone', message: 'No such job' }
    if (['queued', 'running'].includes(job.status)) return { code: 'busy', message: 'This part is being built: open it in Studio when it has finished.' }
    if (!FINISHED.has(job.status) && job.status !== BY_HAND) return { code: 'gone', message: 'Only a finished part can be opened in Studio.' }
    if (!fs.existsSync(this.#project(job))) return { code: 'gone', message: 'This part has no Banana Scan project to open.' }
    if (!(this.#result(id)?.tolerance?.T > 0)) return { code: 'gone', message: 'This part has no tolerance to measure by.' }
    if (this.session && this.session.id !== id) return { code: 'busy', message: `${this.jobs.get(this.session.id)?.name ?? 'Another part'} is open in Studio: update it or discard its changes first.` }
    const why = this.busy(id)
    return why ? { code: 'busy', message: why } : null
  }

  /** What is opened: a finished part's project, or the prepared scan's of a part modelled by hand (byhand.js). */
  #project(job) {
    const dir = this.jobs.dirOf(job.id)
    return job.status === BY_HAND ? handProject(dir) : projectFiles(dir, job.name).project
  }

  #result(id) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.jobs.dirOf(id), 'result.json'), 'utf8'))
    } catch {
      return null
    }
  }

  /** The session saved beside a part: { did, before, at }, or null: none, or the part has been changed since. */
  #autosaved(id) {
    const dir = this.jobs.dirOf(id)
    if (!fs.existsSync(path.join(dir, AUTOSAVE_FILE))) return null
    try {
      const note = JSON.parse(fs.readFileSync(path.join(dir, AUTOSAVE_NOTE), 'utf8'))
      return note.finished === (this.jobs.get(id)?.finished ?? null) ? note : null
    } catch {
      return null
    }
  }

  #dropAutosave(dir) {
    for (const f of [AUTOSAVE_FILE, AUTOSAVE_NOTE, AUTOSAVE_NEW, ASKED_FILE, HAND_FILE]) {
      try {
        fs.rmSync(path.join(dir, f), { force: true })
      } catch {
        /* open in another program: it names the part's earlier state, so it is not offered once the part changes */
      }
    }
  }

  /** GET /studio. */
  view(id) {
    const s = this.session?.id === id && !this.session.over ? this.session : null
    const no = s ? null : this.#refusal(id)
    return { open: Boolean(s), opening: Boolean(s && !s.state), running: s?.running ?? null, state: s?.state ?? null, autosave: !s && Boolean(this.#autosaved(id)), canOpen: !no, why: no?.message ?? null }
  }

  /** The engine's tools (toolList); it must be running. */
  tools() {
    if (!this.engine.tools?.size) throw new StudioError('engine', 'The engine is not running: start it first.')
    return toolList(this.engine.tools)
  }

  // ---- one step after another

  #of(id) {
    if (!this.session || this.session.id !== id || this.session.over) throw new StudioError('ended', OVER)
    return this.session
  }

  /**
   * A step done after the ones before it. fn is given the calls: call (an engine tool, its answer whole), tryCall (null
   * where refused) and signal. quiet: the app's own step, no sign of the window. Stopped by stop() ('stopped'), or cut
   * short by the session's end or the engine's page lost ('ended'). A page that froze under it (pagewatch.js) is started
   * afresh with the part as it was last saved, and the session goes on from there ('lost', with the state).
   * While a change asked for in words is made (s.asked), the app's own steps are gone on from too: the change is told.
   */
  #then(s, what, fn, { quiet = false } = {}) {
    const ac = new AbortController()
    if (!quiet) {
      s.calls.add(ac)
      s.last = this.now()
    }
    s.busy++
    const run = this.work.then(async () => {
      try {
        if (this.session !== s || s.over) throw new StudioError('ended', OVER)
        if (ac.signal.aborted) throw new StudioError('stopped', 'Stopped.')
        if (!quiet) s.running = what
        return await fn(this.#calls(AbortSignal.any([s.abort.signal, ac.signal])))
      } catch (err) {
        if (err instanceof StudioError && err.code !== 'ended') throw err
        if (this.session !== s || s.over) throw new StudioError('ended', OVER)
        let gone = err.code === 'page_lost' ? err : null
        if (!gone && ac.signal.aborted) {
          // The engine was made to stop what it was building: the part may stand differently now.
          const failed = s.state ? await this.#refresh(s, { line: 'Stopped a step' }).then(() => null, (e) => e) : null
          if (failed?.code !== 'page_lost') throw new StudioError('stopped', 'Stopped.')
          if (this.session !== s || s.over) throw new StudioError('ended', OVER)
          gone = failed
        }
        if (gone) {
          // Not for the app's own steps, which the window does not hear the end of, nor as the session opens or is left.
          const goesOn = gone.frozen && (!quiet || s.asked) && s.state && what !== 'open' && !s.leaving
          const lost = goesOn ? await this.#thawed(s, what, ac.signal.aborted).catch(() => null) : null
          if (lost) throw lost
          const saved = Boolean(this.#autosaved(s.id))
          this.#finish(s)
          throw new StudioError('ended', `The engine’s page was lost, and this session with it. ${saved ? 'It can be picked up as it stood at the last look: open the part in Studio again.' : 'Open the part in Studio again.'}`)
        }
        throw err
      } finally {
        s.busy--
        s.calls.delete(ac)
        if (!quiet) {
          s.running = null
          s.last = this.now()
        }
      }
    })
    this.work = run.catch(() => {})
    return run
  }

  #calls(signal) {
    const call = async (tool, args = {}) => whole(await this.engine.call(tool, args, { signal }))
    const tryCall = async (tool, args = {}) => {
      try {
        return await call(tool, args)
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        return null
      }
    }
    return { call, tryCall, signal }
  }

  // ---- open and close

  /** Open a finished part, or its saved session (from: 'autosave'): { state, T, tools }. One already open answers its state. */
  async open(id, { from = null } = {}) {
    // A session just ended lets the engine settle first.
    if (this.session?.over) await this.closing
    const opened = (s, left = null) => ({ state: s.state, T: s.T, tools: toolList(this.engine.tools ?? new Map()).tools.length, left })
    if (this.session?.id === id) {
      const s = this.session
      // The window went away with its sketch editor open, and is back.
      if (s.state && s.sketch) return this.#then(s, 'open', async ({ tryCall }) => opened(s, await this.#endSketch(s, tryCall)))
      return s.state ? ((s.last = this.now()), opened(s)) : this.#then(s, 'open', async () => opened(s))
    }
    const no = this.#refusal(id)
    if (no) throw new StudioError(no.code, no.message)
    if (from !== null && from !== 'autosave') throw new StudioError('bad', 'A part is opened as it is, or from: "autosave".')
    const saved = from ? this.#autosaved(id) : null
    if (from && !saved) throw new StudioError('gone', 'There is no saved Studio session of this part to pick up.')
    const job = this.jobs.get(id)
    const dir = this.jobs.dirOf(id)
    const s = {
      id,
      dir,
      name: job.name,
      since: new Date(this.now()).toISOString(),
      T: this.#result(id).tolerance.T,
      points: poseIn(this.#result(id).frame),
      project: saved ? path.join(dir, AUTOSAVE_FILE) : this.#project(job),
      // A scan with no part yet (byhand.js): "Update the part" ends its run, and there is no part to compare with.
      byHand: job.status === BY_HAND,
      // Known to hold no solid yet: none is waited for as it opens.
      bodiless: job.status === BY_HAND && (!saved || saved.solid === false),
      // What was done before this session, where it picks one up.
      saved: Boolean(saved),
      // The sketch open in the window's editor, or null: see sketch().
      sketch: null,
      earlier: saved?.did ?? [],
      // One item a step of the engine's history since the opening: its line, null where one call made several, or false: one with the next, undone and done again with it.
      steps: [],
      undone: [],
      // The scan's mesh as edited (studiomesh.js): { id, edits: a line each } as this session found it, or null; each edit since, { at: the steps
      // there were with it, id, line }; the last id given; and which of the two the part is measured against.
      meshBase: null,
      meshed: [],
      meshIds: 0,
      meshWas: 0,
      against: saved?.mesh?.against ?? 'opened',
      // Opened anew on the way, with no history behind it (#asOpened).
      anew: false,
      // What its fitted elements rest on, as read (trust.js).
      evidence: new Map(),
      mark: null,
      depth: 0,
      seq: 0,
      state: null,
      fit: null,
      before: saved?.before ?? null,
      shapes: 0,
      shape: null,
      wrote: false,
      last: this.now(),
      busy: 0,
      running: null,
      calls: new Set(),
      // What of it was said not to build, for the count of what fails (#refused).
      failedSaid: new Set(),
      abort: new AbortController(),
      over: false,
      // How often the engine was started afresh under it, and the change asked for in words that is being made: see askBegun().
      life: 0,
      asked: null,
      // What it was doing when it last froze.
      froze: null,
      // How long the last save took, ms (before the first, the reading of it); when the next is made, and since when something is not saved: see #saveSoon.
      saveMs: 0,
      saveAt: null,
      unsavedAt: null,
    }
    this.session = s
    this.#clean(dir)
    this.tell({ job: id, open: true })
    return this.#then(s, 'open', async ({ call, tryCall, signal }) => {
      try {
        await this.stopLive()
        await this.engine.ensurePage()
        await this.#load(s, { call, signal })
        await this.#refresh(s, { must: true })
        s.scanAt = boundsOf(s.state)
        // Against the scan as opened, a part with an edited mesh is measured with its shape; how well it fitted, its last run says.
        const kept = this.#edits(s).length ? this.#result(id).review : null
        s.fit = this.#againstOpened(s) ? null : await this.#score(s, tryCall)
        if (!s.byHand) s.before ??= Number.isFinite(kept?.withinT) ? { withinT: kept.withinT, rms: kept.rms ?? null } : s.fit
        s.state = { ...s.state, fit: s.fit, before: s.before }
      } catch (err) {
        const stopped = signal.aborted
        // The page lost says so itself (#then).
        if (err.code !== 'page_lost' && this.session === s && !s.over) this.#finish(s)
        if (stopped) throw new StudioError('stopped', 'Stopped: the part was not opened.')
        if (err.code === 'page_lost' || err.code === 'ended') throw err
        // With its reason, though the session is over by now.
        throw new StudioError(err.code ?? null, plain(err))
      }
      this.log(`Studio: ${s.name} is open${saved ? ', picked up where it was left' : ''}`)
      return opened(s, saved?.left ?? null)
    })
  }

  /** The part (or the saved session, or project: the part as it stood) opened in the engine, and the mark "reset" goes back to. */
  async #load(s, { call, signal }, project = null) {
    s.anew = project !== null
    s.meshed = []
    if (project) s.meshBase = null
    const opened = project ?? (await this.#withMesh(s, signal))
    await call('session_reset', { discard: true })
    const from = this.now()
    await call('project_load', { path: opened, discard: true })
    s.saveMs = this.now() - from
    try {
      await this.steps.waitForBodies(call, { log: () => {}, signal, ...(s.bodiless ? { solidMs: 0 } : s.saved || project ? { solidMs: 10000 } : {}) })
    } catch (err) {
      // A session may have been left at a point with no solid: the person goes on from there. A finished part has one.
      if (!(s.saved || s.byHand || project) || err.code !== 'no_solid') throw err
    }
    const { deviation, scan } = (await call('session_state'))?.json ?? {}
    try {
      await takeUpBeside({ dir: s.dir, tmp: path.join(s.dir, STUDIO_DIR), project: s.project, beside: deviation?.beside ?? null, scan: poseOf(scan), saved: s.saved, tol: s.T, call, read: (args) => this.steps.readReference(args, { signal }) })
    } catch (err) {
      if (isGone(err)) throw err
      this.log(`Studio: the reference beside ${s.name} could not be brought back: ${plain(err)}`)
    }
    const at = (await call('history_checkpoint'))?.json ?? {}
    s.mark = at.checkpoint
    if (!s.mark) throw new Error('The engine keeps no mark of the part.')
    s.steps = []
    s.undone = []
    // A reference of an older part is put beside it in a step: none of the person's.
    s.depth = s.base = at.steps ?? 0
  }

  /** The project to open: a part whose mesh was edited here before, with that mesh in the scan's place (studiomesh.js). */
  async #withMesh(s, signal) {
    const found = (edits) => (s.meshBase = edits?.length ? { id: ++s.meshIds, edits } : null)
    found(s.saved ? this.#autosaved(s.id)?.mesh?.edits : null)
    const kept = s.saved ? null : keptMesh(s.dir)
    if (!kept) return s.project
    const out = path.join(s.dir, STUDIO_DIR, 'opened.bananascan')
    fs.mkdirSync(path.dirname(out), { recursive: true })
    const got = await this.steps.joinMesh({ project: s.project, dir: s.dir, out, opened: this.#openedPoints(s) }, { signal })
    if (got.other) {
      this.log(`Studio: the edited mesh kept with ${s.name} is of another scan: it is left out`)
      return s.project
    }
    found(kept.edits)
    return out
  }

  /** The vertices of the scan as opened, as the engine numbers them, and the pose they were written in. */
  #openedPoints(s) {
    const ply = path.join(s.dir, 'scan-points.ply')
    return fs.existsSync(ply) ? { ply, pose: s.points } : null
  }

  /** The edits of the mesh in use, a line each: none, and it is the scan as opened. */
  #edits(s) {
    return [...(s.meshBase?.edits ?? []), ...s.meshed.filter((m) => m.at <= s.steps.length).map((m) => m.line)]
  }
  /** What tells the mesh in use from another in this session: 0, the scan as opened. */
  #meshId(s) {
    return s.meshed.findLast((m) => m.at <= s.steps.length)?.id ?? s.meshBase?.id ?? 0
  }
  /** Whether the mesh is edited and the part measured against the scan as opened, which the engine does not hold. */
  #againstOpened(s) {
    return s.against === 'opened' && this.#meshId(s) !== 0
  }

  /** What is handed over to be made the part: out, the project with the scan as opened in it, and the edited mesh beside it. False where the mesh is not edited. */
  async #handMesh(s, saved, out, signal) {
    dropNext(s.dir)
    const edits = this.#edits(s)
    if (!edits.length) return false
    // Not edited since it was kept: of the same time, which tells whether the part as built had it (pipeline.js editOnce).
    const kept = keptMesh(s.dir)
    await this.#part(s, { saved, out, dir: s.dir, edits, ...(kept?.at && String(kept.edits) === String(edits) ? { at: kept.at } : {}) }, signal)
    return true
  }
  async #part(s, args, signal) {
    const { lost } = await this.steps.partMesh({ project: this.#project(this.jobs.get(s.id)), ...args, opened: this.#openedPoints(s) }, { signal })
    if (lost) this.log(`Studio: ${lost} selection${lost === 1 ? '' : 's'} on the edited mesh of ${s.name} ${lost === 1 ? 'has' : 'have'} no place on the scan as opened`)
  }

  /** The session over, the engine let go: called with nothing of it running on the engine but the step that calls it. */
  #finish(s) {
    if (this.session !== s) return
    s.over = true
    clearTimeout(s.saveAt)
    s.abort.abort()
    this.session = null
    this.#clean(s.dir)
    // The engine's own folder for long answers, made beside the project it opened: each is read and removed, the folder left.
    for (const d of [s.dir, path.join(s.dir, 'out')]) {
      try {
        dropEmptyWork(d)
      } catch {
        /* gone with the next */
      }
    }
    this.tell({ job: s.id, open: false })
    this.jobs.engineFree?.()
  }

  /** Ended from outside its steps: what runs is stopped, and the engine let go once it has settled. */
  #shut(s) {
    s.over = true
    s.abort.abort()
    this.closing = this.work.then(() => this.#finish(s))
    return this.closing
  }

  /** "Discard": over, nothing kept, any saved session removed. */
  async discard(id) {
    const s = this.#of(id)
    await this.#shut(s)
    this.#dropAutosave(s.dir)
    dropDraft(s.dir)
    dropPinDraft(s.dir)
    dropNext(s.dir)
    this.log(`Studio: ${s.name} is closed, nothing kept`)
    return { ok: true }
  }

  /** Over with the session saved to be picked up: the engine wanted for something that cannot wait (it is being stopped, the app closes). */
  async leave() {
    const s = this.session
    if (!s || s.over) return this.closing
    s.leaving = true
    for (const ac of s.calls) ac.abort()
    // A frozen page saves nothing: the session stays as it was last saved, and nobody waits for it.
    if (!(await this.engine.frozen?.())) {
      // A small question first: a frozen page would take the whole of the save's time, and save nothing.
      let hear
      const heard = new Promise((r) => (hear = r))
      const left = this.#leave(s, hear)
      if ((await settledIn(Promise.race([heard, left]), this.heardMs)) && (await settledIn(left, this.leaveMs))) return
    }
    this.log(`Studio: the engine does not answer: the session of ${s.name} is closed as it was last saved`)
    this.#finish(s)
    this.work = Promise.resolve()
  }

  /** The job is gone: its session with it. */
  async forget(id) {
    if (this.session?.id === id && !this.session.over) await this.#shut(this.session)
  }

  /** heard(): the engine's page answers. */
  async #leave(s, heard = null) {
    s.leaving = true
    await this.#then(s, 'autosave', async ({ call, tryCall }) => {
      try {
        if (heard) heard(await tryCall('session_state'))
        const left = s.state ? await this.#endSketch(s, tryCall) : null
        if (s.state) await this.#autosave(s, call, left)
      } finally {
        this.#finish(s)
      }
    }, { quiet: true }).catch((err) => {
      if (err.code !== 'ended') this.log(`Studio: the session of ${s.name} could not be saved: ${plain(err)}`)
    })
  }

  /** A window gone quiet: its session saved and the engine let go. Asked by the timer. */
  async lookQuiet() {
    const s = this.session
    if (!s || s.over || s.busy || this.now() - s.last < QUIET_MS) return false
    this.log(`Studio: nothing heard from the window of ${s.name}: its session is ${this.#changed(s) ? 'saved and ' : ''}closed`)
    await this.#leave(s)
    return true
  }

  /** The session saved beside the part as it stands, unless it is already: what a step that never comes back goes back to. */
  async save(id) {
    const s = this.#of(id)
    if (s.kept !== s.seq) {
      const seq = s.seq
      await this.#then(s, 'autosave', async ({ call }) => this.#autosave(s, call), { quiet: true })
      s.kept = seq
    }
    return { ok: true }
  }

  /**
   * A change asked for in words begins (studioask.js): the part saved as it stands, to be put back should the engine
   * freeze under the change a second time. s.asked: { freezes, begun, before: its saved session's note (null: the part as
   * made; undefined: it could not be saved) }.
   */
  async askBegun(id) {
    const s = this.#of(id)
    s.asked = { freezes: 0, begun: false, before: undefined }
    try {
      await this.save(id)
      let note = null
      if (this.#changed(s)) {
        note = fs.readFileSync(path.join(s.dir, AUTOSAVE_NOTE), 'utf8')
        await fs.promises.copyFile(path.join(s.dir, AUTOSAVE_FILE), path.join(s.dir, ASKED_FILE), fs.constants.COPYFILE_FICLONE)
      }
      s.asked.before = note
    } catch (err) {
      if (err instanceof StudioError || isGone(err)) throw err
      this.log(`Studio: the part of ${s.name} could not be saved before the change asked for: ${plain(err)}`)
    }
    s.asked.begun = true
  }

  /** That change is over. s: the session it was made in, whatever became of it. */
  askOver(s) {
    s.asked = null
    try {
      fs.rmSync(path.join(s.dir, ASKED_FILE), { force: true })
    } catch {
      /* written over by the next */
    }
  }

  /** The saved session as it was when the change asked for in words began, for #afresh to open. */
  #backBeforeAsked(s) {
    const { before } = s.asked
    if (before === null) {
      this.#dropAutosave(s.dir)
      s.wrote = s.saved = false
      return
    }
    fs.renameSync(path.join(s.dir, ASKED_FILE), path.join(s.dir, AUTOSAVE_FILE))
    writeFileAtomic(path.join(s.dir, AUTOSAVE_NOTE), before)
    s.wrote = true
  }

  /**
   * A step that never came back (steplimit.js): the engine's page is taken for dead and closed, and the part opened in a
   * fresh one as it was last saved, the session going on from there. Where that cannot be, the session is over.
   */
  async #afresh(s, why = `did not answer a sketch step in ${this.stepMs / 1000} s`) {
    this.log(`Studio: the engine ${why}: the step is given up and the engine started afresh`)
    // Its own calls: the step's may have been stopped.
    const calls = this.#calls(s.abort.signal)
    try {
      await this.engine.stop?.()
      await this.engine.ensurePage()
      // Only this session's own: one left by another, not picked up when the part was opened, is not what it stood as.
      const saved = s.wrote || s.saved ? this.#autosaved(s.id) : null
      s.saved = Boolean(saved)
      s.earlier = saved?.did ?? []
      s.project = saved ? path.join(s.dir, AUTOSAVE_FILE) : this.#project(this.jobs.get(s.id))
      s.shape = null
      await this.#load(s, calls)
      s.life++
      s.seq++
      await this.#refresh(s, { must: true })
      s.kept = s.seq
      return s.state
    } catch (err) {
      this.log(`Studio: the engine could not be started afresh: ${plain(err)}`)
      // The session ends as with any page lost, and says whether it can be picked up (#then).
      throw Object.assign(new Error('The page was lost.'), { code: 'page_lost' })
    }
  }

  /**
   * The engine's page frozen under a step, or not hearing its Stop, and closed (engine.js): the part as it was last saved
   * on a fresh one. The refusal that says so, and what is lost, with the state.
   */
  async #thawed(s, what, stopped) {
    const was = this.#did(s).length
    const kept = s.kept === s.seq
    const title = this.engine.tools?.get(what)?.title
    // A second time under one change asked for in words: that change is over, the part as it stood before it.
    const twice = !stopped && s.asked?.begun && ++s.asked.freezes > 1
    const back = twice && s.asked.before !== undefined
    if (back) this.#backBeforeAsked(s)
    s.froze = what
    const state = await this.#afresh(s, `stopped answering during ${what}`)
    if (twice) return Object.assign(new StudioError('lost', twiceWords(title, back)), { state, over: true })
    const n = kept ? 0 : Math.max(was - this.#did(s).length, 0)
    const how = stopped ? 'The engine did not answer Stop, and was started afresh.' : `The engine stopped answering${title ? ` during “${title}”` : ''} and was started afresh.`
    const part = !n ? 'The part is as it was before this step.' : `The part is as it was last saved: the ${n === 1 ? 'step before this one is' : `${n} steps before this one are`} lost too.`
    return Object.assign(new StudioError('lost', `${how} ${part}`), { state })
  }

  /** The engine's project saved beside the part, with what was done. Nothing changed: nothing to pick up. left: the sketch that was open in the editor. */
  async #autosave(s, call, left = null) {
    if (!this.#changed(s)) {
      if (s.wrote) this.#dropAutosave(s.dir)
      s.wrote = false
      return
    }
    // Under another name first: a save cut short leaves the last one whole.
    const fresh = path.join(s.dir, AUTOSAVE_NEW)
    const from = this.now()
    await call('project_save', { path: fresh })
    s.saveMs = this.now() - from
    s.unsavedAt = null
    writeFileAtomic(path.join(s.dir, AUTOSAVE_NOTE), JSON.stringify({ finished: this.jobs.get(s.id)?.finished ?? null, did: this.#did(s), before: s.before, ...(this.#edits(s).length ? { mesh: { edits: this.#edits(s), against: s.against } } : {}), solid: s.shape?.of === s.seq ? s.shape.answer.solid : null, ...(left ? { left } : {}), at: new Date(this.now()).toISOString() }))
    fs.renameSync(fresh, path.join(s.dir, AUTOSAVE_FILE))
    s.wrote = true
  }

  /** "Update the part": the engine's project saved, and the change queued as "Edit in Banana Scan" queues its own. The job. */
  async keep(id) {
    const s = this.#of(id)
    return this.#then(s, 'keep', async ({ call, tryCall, signal }) => {
      // Only the scan's regions or the readings pinned are others: they are the part's from now on, and nothing is built again for them.
      if (!this.#changed(s) && this.#beside(s)) {
        const regions = keepDraft(s.dir)
        const pins = keepPins(s.dir)
        if (pins && !s.byHand) await this.#papersAgain(s, tryCall)
        this.log(`Studio: ${s.name} is closed, its ${[regions && 'regions', pins && 'readings'].filter(Boolean).join(' and ')} kept`)
        this.#finish(s)
        return this.jobs.get(id)
      }
      if (!this.#changed(s)) throw new StudioError('unchanged', s.byHand ? 'Nothing is modelled yet: there is nothing to make the part of.' : 'Nothing was changed: there is nothing to update the part with.')
      try {
        await this.steps.waitForBodies(call, { log: () => {}, signal, solidMs: SOLID_MS, pauseMs: 250 })
      } catch (err) {
        // Queued, it would be refused, and what was done here lost with the session.
        if (err.code !== 'no_solid') throw err
        if (s.byHand) throw new StudioError('no_solid', 'There is no closed solid yet: make one first, with a sketch and then Extrude or Revolve.')
        throw new StudioError('no_solid', 'The part has no closed solid as it stands: undo the last step, or mend it, then update the part.')
      }
      if (s.byHand) {
        // The session as saved is what the run ends on, and stays until it has: one that fails is picked up from it.
        await this.#autosave(s, call)
        const parted = await this.#handMesh(s, path.join(s.dir, AUTOSAVE_FILE), path.join(s.dir, HAND_FILE), signal)
        keepDraft(s.dir)
        keepPins(s.dir)
        keepBeside(s.dir, s.beside)
        const made = this.jobs.finishByHand(id, { project: parted ? HAND_FILE : AUTOSAVE_FILE, note: AUTOSAVE_NOTE, did: this.#did(s), ...(parted ? { also: [AUTOSAVE_FILE] } : {}) })
        this.log(`Studio: ${s.name} is closed, the part to be checked and exported`)
        this.#finish(s)
        return made
      }
      const edited = path.join(s.dir, ENGINE_EDIT_FILE)
      await call('project_save', { path: edited })
      await this.#handMesh(s, edited, edited, signal)
      // Queued while the engine is still held: it starts once the session is over. One that is refused leaves the session open.
      const job = this.jobs.edit(id, { fromEngine: true, studio: this.#did(s) })
      this.#dropAutosave(s.dir)
      keepDraft(s.dir)
      keepPins(s.dir)
      keepBeside(s.dir, s.beside)
      this.log(`Studio: ${s.name} is closed, its changes to be measured and exported`)
      this.#finish(s)
      return job
    })
  }

  // ---- the state

  #did(s) {
    return [...s.earlier, ...s.steps.filter(Boolean)]
  }

  /** Whether the session as it stands can be saved to go on from. */
  #holds(s) {
    return (s.byHand || s.shape?.answer.solid) && !s.over
  }

  /** Whether the part stands otherwise than as kept. */
  #changed(s) {
    return s.saved || s.anew || s.steps.length > 0
  }

  /**
   * The share of the scan within ±T and the typical distance, and no more: on a scan of millions of points the engine's
   * patches over the tolerance and its look at what lies past the reach take most of the comparison's time. Without the
   * second, every point not read lies past the reach.
   */
  async #score(s, tryCall) {
    const known = s.vertices > 0
    const json = (await tryCall('reverse_body_compare', { range: s.T, tolerance: NO_PATCHES, patches: 0, features: 0, ...(known ? { far: 0 } : {}), detail: 'score' }))?.json
    const r = compareScore(json && known ? { ...json, far: { count: Math.max(s.vertices - json.read, 0) } } : json)
    return r ? { withinT: r.withinT, rms: Number.isFinite(r.rms) ? r.rms : null } : null
  }

  /**
   * The part read again after a step, and the history's steps matched with what was done: line, what the call did;
   * how: 'undo', 'redo', 'restore' (n steps) for the history's own; changes: the tool may have changed the part.
   * made: how many steps the call made, where that is known; mesh: the scan's mesh is another by them.
   * A reading that fails leaves the state as it was, unless must.
   */
  async #refresh(s, { line = null, how = null, n = 1, changes = false, must = false, made: known = null, mesh = false } = {}) {
    const { call } = this.#calls(s.abort.signal)
    try {
      const at = (await call('history_checkpoint'))?.json ?? {}
      const grew = (at.steps ?? 0) - s.depth
      const was = s.steps.length
      if (how === 'undo' || how === 'restore') {
        for (let i = 0; i < n && s.steps.length; i++) s.undone.push(s.steps.pop())
      } else if (how === 'redo') {
        for (let i = 0; i < n; i++) s.steps.push(s.undone.pop() ?? null)
      } else {
        // Full, or cut down to its size, the history grows no more though a step was made.
        const made = known ?? (grew > 0 ? grew : changes && (grew < 0 || s.depth >= HISTORY_STEPS) ? 1 : 0)
        if (made) {
          // Of those undone, none can be done again.
          s.meshed = s.meshed.filter((m) => m.at <= was)
          s.steps.push(...Array(made - 1).fill(known ? false : null), line ?? 'A change')
          if (mesh) s.meshed.push({ at: s.steps.length, id: ++s.meshIds, line: line ?? 'The edited mesh taken into use' })
          s.undone = []
          s.putBack = false
        }
      }
      s.depth = at.steps ?? 0
      if (s.steps.length !== was || grew) s.seq++
      const session = (await call('session_state'))?.json ?? {}
      const brief = (await call('reverse_feature_list', { detail: 'brief' }))?.json ?? {}
      const full = (await call('reverse_feature_list', { detail: 'full' }))?.json ?? {}
      const parameters = (await call('reverse_parameter_list'))?.json ?? {}
      s.closedFrom = closedFrom(full.features)
      s.full = full.features ?? []
      const label = (x) => (x ? String(x).replace(/^Agent: /, '') : null)
      s.vertices = session.scan?.vertices ?? null
      s.beside = session.deviation?.beside ?? null
      // Undone or done again, a step is shown where it was made: the engine's pictures are of the part again after it.
      if (how && session.workspace === 'deviation') await call('workspace_set', { workspace: 'reverse' })
      // Undo shows it again as it stood: the window draws it itself.
      if (s.beside?.shown) await call('view_set', { show: { beside: false } })
      const edit = this.#meshId(s)
      if (edit !== s.meshWas) {
        // Read off the mesh there was before.
        s.evidence.clear()
        s.scanMesh = null
        s.meshWas = edit
      }
      const edits = this.#edits(s)
      const editAt = (steps) => s.meshed.find((m) => m.at === steps)?.line
      s.state = {
        job: s.id,
        seq: s.seq,
        since: s.since,
        changed: this.#changed(s) || this.#beside(s),
        byHand: s.byHand,
        // Where in its history of steps it stands: what was undone is not counted.
        steps: s.steps.length,
        building: ['waiting', 'building'].includes(brief.build),
        canUndo: Boolean(session.history?.undo) && (s.steps.length > 0 || !s.base),
        // What a variant did and was taken back is nothing of the person's to do again.
        canRedo: Boolean(session.history?.redo) && !(s.putBack && !s.undone.length),
        undo: s.base && !s.steps.length ? null : editAt(s.steps.length) ?? label(session.history?.undo),
        redo: editAt(s.steps.length + reach(s, 'redo')) ?? label(session.history?.redo),
        T: s.T,
        features: featuresOf(brief),
        rollback: brief.rollback ?? null,
        parameters: parameters.parameters ?? [],
        elements: session.elements ?? [],
        dimensions: session.dimensions ?? [],
        sections: session.sections ?? [],
        systems: session.scan?.systems ?? [],
        bodies: bodiesOf(session),
        tree: summarizeModel(brief, full, parameters),
        scan: session.scan ? { fileName: session.scan.fileName, triangles: session.scan.triangles, bounds: session.scan.bounds, pose: poseOf(session.scan), points: s.points, ...(edit ? { edit } : {}) } : null,
        mesh: edits.length ? { edits, against: s.against } : null,
        reference: besideTold(s.dir, s.beside, poseOf(session.scan)),
        fit: s.fit,
        before: s.before,
        did: this.#did(s),
      }
    } catch (err) {
      if (must || err.code === 'page_lost' || err.code === 'cancelled') throw err
      this.log(`Studio: the part’s state could not be read: ${plain(err)}`)
    }
    return s.state
  }

  // ---- what the window asks

  /** The window is still there. */
  beat(id) {
    this.#of(id).last = this.now()
    return { ok: true }
  }

  /**
   * The window's sketch editor opened on a sketch, said before it moves the rollback bar: { id, bar }, bar what
   * reverse_feature_rollback takes to put it back; or null, away again, its end made by itself.
   */
  sketch(id, sketch = null) {
    const s = this.#of(id)
    s.last = this.now()
    if (sketch !== null && (!Number.isInteger(sketch?.id) || !(sketch.bar?.to === null || Number.isInteger(sketch.bar?.to)))) throw new StudioError('bad', 'Name the sketch, and where the rollback bar stood.')
    // was: the steps before the editor's; from: those with the bar moved, its first (call()).
    s.sketch = sketch && { id: sketch.id, bar: sketch.bar.to, was: s.steps.length, from: null }
    return { ok: true }
  }

  /**
   * The window gone with its sketch editor open: the features the editor held back brought back, the sketch as it had
   * got; the name of the sketch, or null where nothing was drawn. Its steps are one line of what was done, as Done has it.
   */
  async #endSketch(s, tryCall) {
    const o = s.sketch
    if (!o) return null
    s.sketch = null
    if (s.steps.length <= (o.from ?? o.was)) {
      // Only the bar was moved: undone, there is nothing to pick up.
      for (let n = s.steps.length - o.was; n > 0 && (await tryCall('history_undo')); n--) await this.#refresh(s, { how: 'undo' })
      if (s.steps.length <= o.was) return null
    }
    const { name } = s.state.features.find((f) => f.id === o.id) ?? {}
    await tryCall('reverse_feature_rollback', { to: o.bar, detail: 'none' })
    await this.#refresh(s, { changes: true })
    s.steps.fill(null, o.was)
    s.steps[o.was] = didLine(this.engine.tools?.get('reverse_feature_update'), { feature: o.id }, null, s.state)
    s.state = { ...s.state, did: this.#did(s) }
    return name ?? null
  }

  /** How many steps the session has made and not undone. */
  depth(id) {
    return this.#of(id).steps.length
  }

  /** How often the engine was started afresh under the session: with it, the history and its checkpoints begin again. */
  life(id) {
    return this.#of(id).life
  }

  /** Whether a tool of the engine's may change the part, by its name and what it is given. */
  changes(tool, args) {
    const def = this.engine.tools?.get(tool)
    return Boolean(def) && toolChanges(def, args)
  }

  /** The calls under way and waiting are stopped; how many. */
  stop(id) {
    const s = this.#of(id)
    const stopped = s.calls.size
    for (const ac of s.calls) ac.abort()
    s.last = this.now()
    return { ok: true, stopped }
  }

  undo(id) {
    return this.#history(id, 'undo')
  }

  redo(id) {
    return this.#history(id, 'redo')
  }

  async #history(id, how) {
    const s = this.#of(id)
    return this.#then(s, how, async ({ call, tryCall }) => {
      if (how === 'redo' && s.putBack && !s.undone.length) throw new StudioError('refused', 'There is nothing to redo.')
      if (how === 'undo' && s.base && !s.steps.length) throw new StudioError('refused', 'There is nothing to undo.')
      const n = reach(s, how)
      try {
        await call(`history_${how}`)
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        throw new StudioError('refused', plain(err))
      }
      return { state: await this.#refresh(s, { how, n: 1 + (await this.#rest(how, n - 1, tryCall)) }) }
    })
  }
  /** The other steps of one that is several to the engine and one to the person; how many of them there were. */
  async #rest(how, n, tryCall) {
    let done = 0
    while (done < n && (await tryCall(`history_${how}`))) done++
    return done
  }

  /** The part as opened: back to the mark, or opened afresh where the history no longer reaches it. */
  async reset(id) {
    const s = this.#of(id)
    return this.#then(s, 'reset', async ({ call, tryCall, signal }) => {
      dropDraft(s.dir)
      dropPinDraft(s.dir)
      const r = s.steps.length < HISTORY_STEPS && !s.anew ? await tryCall('history_restore', { checkpoint: s.mark }) : null
      const n = r?.json?.undone?.length ?? 0
      if (r && n === s.steps.length) return { state: await this.#refresh(s, { how: 'restore', n }) }
      if (s.anew) s.earlier = s.anewFrom
      await this.#load(s, { call, signal })
      s.seq++
      return { state: await this.#refresh(s, { must: true }) }
    })
  }

  // ---- the scan's mesh (studiomesh.js, PARITY.md X34, X35)

  /**
   * One edit of the scan's mesh, taken into use: edit, its name, given, its sizes and what of the scan it is of, by the
   * vertices' numbers in the scan whole written out last (of: its n); preview: only what it would do. One step to undo.
   * edit 'opened': the scan as opened again, which begins a new history. Or against: 'opened' or 'edited', what the part
   * is measured against from now on. Answers { ok, json: the engine's answer, error, state }.
   */
  async mesh(id, { edit = null, given = {}, of = null, preview = false, against = null } = {}) {
    const s = this.#of(id)
    if (against !== null) {
      if (!['opened', 'edited'].includes(against)) throw new StudioError('bad', 'Measured against the scan as opened, or as edited: opened or edited.')
      if (against !== s.against) {
        // The shape is another to who reads it: its colours and its figure are.
        s.seq++
        Object.assign(s, { against, shape: null, fit: null })
        s.state = { ...s.state, seq: s.seq, fit: null, mesh: s.state.mesh && { ...s.state.mesh, against } }
      }
      return { ok: true, json: null, error: null, state: s.state }
    }
    if (edit === 'opened') return this.#asOpened(s)
    const { calls, line, long } = meshEdit(edit, given, { preview: preview === true })
    const holds = () => this.#holds(s)
    const done = await this.#then(s, 'mesh', async ({ call }) => {
      if (['vertices', 'a', 'b'].some((k) => given[k]) && (of !== s.whole?.n || s.whole?.edit !== this.#meshId(s))) throw new StudioError('bad', 'The scan has changed since that was selected: select it again.')
      if ((await call('session_state')).json?.plugins?.mesh?.copy) throw new StudioError('bad', 'A tool under All tools has made an edited copy of the scan that is not in use: take it into use with “Use the edited mesh for analysis”, or throw it away with “Discard the edits”, first.')
      // What is not saved yet is, first: stopped, a long one can cost the engine's page (below).
      if (long && holds() && this.#changed(s) && s.kept !== s.seq) {
        await this.#autosave(s, call)
        s.kept = s.seq
      }
      let made = 0
      let json = null
      try {
        for (const [tool, args] of calls) {
          const r = await call(tool, args)
          json ??= r.json ?? {}
          if (!preview) made++
        }
        if (preview) return { ok: true, json, error: null, state: s.state }
        await call('mesh_use_edited')
        made++
      } catch (err) {
        if (err.code === 'page_lost') throw err
        if (err.code === 'cancelled') {
          await this.#stoppedEdit(s, preview ? null : made)
          throw err
        }
        // None of it where one is refused.
        if (!preview) await this.#takeBack(s, made)
        return { ok: false, json: null, error: plain(err), state: s.state }
      }
      return { ok: true, json, error: null, state: await this.#refresh(s, { line, made, mesh: true }) }
    })
    if (done.ok && !preview && holds()) this.#saveSoon(s, MESH_REST_MS)
    return done
  }

  /**
   * An edit of the mesh stopped: taken back, not with the step's own signal (made; null: it was only looked at). The engine works
   * one out on a thread that hears no Stop, for minutes on a large scan, and answers nothing till then: past a while its page
   * is taken for frozen, and the session goes on in a fresh one from the last save (#thawed). With something not saved yet, as
   * strokes one upon another, it is waited for instead: nothing done before is given up for a Stop.
   */
  async #stoppedEdit(s, made) {
    const saved = s.kept === s.seq || !this.#changed(s)
    const late = new AbortController()
    const signal = AbortSignal.any([s.abort.signal, late.signal])
    try {
      await inTime(made === null ? this.#calls(signal).tryCall('history_checkpoint') : this.#takeBack(s, made, signal), { ms: saved ? this.stepMs : null })
    } catch (err) {
      late.abort()
      throw err.code === 'stuck' ? Object.assign(new Error('The engine did not hear Stop.'), { code: 'page_lost', frozen: true }) : err
    }
  }

  /** The engine's steps past those the session knows of taken back; made: how many there are at least. */
  async #takeBack(s, made, signal = s.abort.signal) {
    const { tryCall } = this.#calls(signal)
    let back = 0
    for (; back < 8; back++) {
      const steps = (await tryCall('history_checkpoint'))?.json?.steps ?? 0
      if (!(steps > s.depth) && back >= made) break
      if (!(await tryCall('history_undo'))) break
    }
    if (!back) return
    s.undone = []
    s.putBack = true
    await this.#refresh(s, { how: 'restore', n: 0 })
  }

  /** The scan as opened again in the mesh's place, the part as it stands. The engine has no step for that: the part is opened anew, and what was done before is not undone step by step any more. */
  async #asOpened(s) {
    return this.#then(s, 'mesh', async ({ call, signal }) => {
      if (!this.#edits(s).length) throw new StudioError('bad', 'The mesh is as it was opened.')
      const dir = path.join(s.dir, STUDIO_DIR)
      fs.mkdirSync(dir, { recursive: true })
      const [saved, out] = [path.join(dir, 'edited.bananascan'), path.join(dir, 'anew.bananascan')]
      await call('project_save', { path: saved })
      await this.#part(s, { saved, out, dir, edits: this.#edits(s) }, signal)
      if (!s.anew) s.anewFrom = s.earlier
      s.earlier = [...this.#did(s), 'The scan’s mesh as it was opened again']
      s.shape = null
      await this.#load(s, { call, signal }, out)
      s.seq++
      return { ok: true, json: null, error: null, state: await this.#refresh(s, { must: true }) }
    })
  }

  /**
   * One tool run on the part: its answer, or the engine's refusal in its own words (ok: false). step: one of the sketch
   * editor's, given up after a time of its own. lost: true, given up, or the engine's page frozen: the part as last saved,
   * in a fresh page. by: who made it where that is not the person (studioask.js), said in its line. life: the session's
   * (life()) as who calls last knew it: started afresh since, the call is not made, but answered as one lost. over: true,
   * lost for the second time under one change asked for in words, which ends with it.
   */
  async call(id, tool, args = {}, how = {}) {
    const s = this.#of(id)
    const { features = [] } = s.state ?? {}
    // Its turn may be long in coming: timed from where the engine is given it.
    const clock = { from: this.now() }
    const answer = await this.#callOne(s, tool, args, { ...how, clock })
    // What the engine would not do is counted (studiorefusals.js); what the app itself did not send is not.
    if (clock.asked) this.#refused(s, failuresOf(tool, args, answer, features), { args, ms: this.now() - clock.from, by: how.by })
    return answer
  }

  /**
   * Changes that waited (studiogroups.js WAITS), done one after the other and built once, at the last; none of them where one
   * is refused: { ok, state } or { ok: false, error, index } with which.
   */
  async together(id, calls) {
    const s = this.#of(id)
    const args = togetherArgs(calls, (tool, given) => confineCall(tool, given, s.dir, this.engine.tools?.get(tool)))
    return this.#then(s, 'together', async ({ call }) => {
      let r = null
      let error = null
      try {
        r = await call('bananascan_batch', args)
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        error = plain(err)
      }
      const no = error === null ? refusedOf(r?.json) : { error }
      const state = await this.#refresh(s, { line: `${calls.length} changes built together`, changes: !no })
      return no ? { ok: false, ...no, state } : { ok: true, state }
    })
  }

  /**
   * One variant of the part (variants.js): its parameters set, built, written out under its name, and the part put back as it
   * was, though it was stopped midway. stem: its files' name; schema: the STEP's, as the settings have it.
   */
  async variant(id, given, { stem, schema } = {}) {
    const s = this.#of(id)
    const variant = checkedVariant(given)
    const stl = given.stl === true
    return this.#then(s, 'variant', async ({ call, signal }) => {
      // Not with the step's own signal: a Stop must not leave the part with the variant's sizes.
      const own = this.#calls(s.abort.signal)
      const checkpoint = (await call('history_checkpoint'))?.json?.checkpoint
      let r
      try {
        const check = (tool, args) => confineCall(tool, args, s.dir, this.engine.tools?.get(tool))
        const built = () => this.steps.waitForBodies(call, { log: () => {}, signal, solidMs: SOLID_MS, pauseMs: 250 })
        r = await buildVariant(variant, { dir: s.dir, stem, stl, schema, parameters: s.state.parameters, check, call, built })
      } finally {
        const back = await own.tryCall('history_restore', { checkpoint })
        // What was undone before cannot be done again: the engine's history went another way.
        s.undone = []
        s.putBack = true
        await this.#refresh(s, back ? { how: 'restore', n: 0 } : { line: `The variant ${variant.name}, which could not be taken back`, changes: true })
        if (!back) this.log(`Studio: the part could not be put back as it was before the variant ${variant.name}`)
      }
      return { ...r, state: s.state }
    })
  }

  /**
   * Read on the part as it stood before one of its features (beforefeature.js), and the part put back as it was, though the
   * reading failed or was stopped: no step of the history. { feature: its id, and what checkBefore takes }.
   */
  async before(id, { feature, ...what } = {}) {
    const s = this.#of(id)
    const asked = checkBefore(what)
    if (typeof asked === 'string') throw new StudioError('bad', asked)
    return this.#then(s, 'before', async ({ call }) => {
      const to = s.state.features.findIndex((f) => f.id === feature)
      if (to < 0) throw new StudioError('bad', 'The part has no such feature any more.')
      // Not with the step's own signal: a Stop must not leave the part rolled back.
      const own = this.#calls(s.abort.signal)
      const checkpoint = (await call('history_checkpoint'))?.json?.checkpoint
      let r
      try {
        await call('reverse_feature_rollback', { to, detail: 'none' })
        r = await readBefore(call, asked)
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        r = { error: plain(err) }
      } finally {
        const back = await own.tryCall('history_restore', { checkpoint })
        // What was undone before cannot be done again: the engine's history went another way.
        s.undone = []
        s.putBack = true
        await this.#refresh(s, back ? { how: 'restore', n: 0 } : { line: 'Rolled back for a reading, which could not be taken back', changes: true })
      }
      return { ...r, state: s.state }
    })
  }

  /** What failed, kept once: a feature that does not build is said by the step that made it, and by every shape after it. */
  #refused(s, list, about) {
    const said = (x) => `${x.name} ${x.words}`
    const news = list.filter((x) => x.outcome === 'refused' || x.outcome === 'lost' || x.outcome === 'failed' && x.tool || !s.failedSaid.has(said(x)))
    for (const x of list) if (x.name) s.failedSaid.add(said(x))
    keepRefusals(s.dir, news, { at: new Date(this.now()).toISOString(), ...about })
  }

  async #callOne(s, tool, args, { step = false, by = null, life = null, clock }) {
    const def = this.engine.tools?.get(tool)
    const no = (error) => ({ ok: false, json: null, text: '', images: [], error })
    s.last = this.now()
    if (typeof tool !== 'string' || !tool) return no('Name the tool to run.')
    if (!def) return no(`The engine has no tool “${tool}”.`)
    if (opensSession(tool, def)) return no(`${def.title ?? tool} opens or replaces what is on the engine: it cannot be used while a part is open in Studio.`)
    if (tool === 'bananascan_batch') return no('Run the tools one at a time.')
    const checked = confineCall(tool, args ?? {}, s.dir, def)
    if (checked.refused) return no(checked.refused)
    const changes = toolChanges(def, args)
    const how = { history_undo: 'undo', history_redo: 'redo', history_restore: 'restore' }[tool] ?? null
    try {
      return await this.#then(s, tool, async (calls) => {
        clock.from = this.now()
        if (life !== null && life !== s.life) {
          const over = s.asked?.freezes > 1
          throw Object.assign(new StudioError('lost', over ? twiceWords(null, s.asked.before !== undefined) : 'The engine stopped answering after your last call, and was started afresh. This call was not made. The part is as it was last saved.'), { state: s.state, over })
        }
        const call = step ? (name, given) => inTime(calls.call(name, given), { ms: this.stepMs, signal: calls.signal }) : calls.call
        // The app's own AI model decides for itself; anyone else's slip is not sent.
        const many = by === BY_MODEL ? null : toolRefused(tool, checked.args, s.state)
        if (many) return no(many)
        let r = null
        let refused = null
        clock.asked = true
        try {
          // Stopped, this one can cost the engine's page (pagewatch.js): what is not saved yet is, first.
          if (HOLDS_PAGE.has(tool) && this.#holds(s) && this.#changed(s) && s.kept !== s.seq) {
            await this.#autosave(s, calls.call)
            s.kept = s.seq
          }
          r = await call(tool, checked.args)
        } catch (err) {
          if (err.code === 'cancelled' || err.code === 'page_lost') throw err
          if (err.code === 'stuck') return { ...no(`The engine did not answer in ${this.stepMs / 1000} s: this step was given up, and the engine started afresh.`), lost: true, state: await this.#afresh(s) }
          refused = plain(err)
        } finally {
          if (READS_INTO_PART.has(tool)) this.#dropRead(s, checked.args)
        }
        const seq = s.seq
        // One of the person's that is several of the engine's goes whole.
        const more = refused || !['undo', 'redo'].includes(how) ? 0 : await this.#rest(how, reach(s, how) - 1, calls.tryCall)
        // Refused, some of it may have been done all the same (the first of several features).
        const state = changes ? await this.#refresh(s, how ? { how: refused ? 'restore' : how, n: refused ? 0 : how === 'restore' ? (r?.json?.undone?.length ?? 0) : 1 + more } : { mesh: tool === 'mesh_use_edited' && !refused, line: `${by ? `${by}: ` : ''}${didLine(def, checked.args, r?.json, s.state)}`, changes: !refused }) : null
        if (s.sketch && tool === 'reverse_feature_rollback') s.sketch.from ??= s.steps.length
        if (refused) return { ...no(refused), ...(state && s.seq !== seq ? { state } : {}) }
        if (tool === 'reverse_body_review' && r.json?.places?.length) r = { ...r, json: await this.#carriedOn(s, r.json, checked.args, calls.tryCall) }
        // Measured by the person: with how far it can be trusted. No reason to fail the step.
        const trust = tool === 'dimension_add' && !by && r.json?.dimension ? await this.#trusted(s, { dimension: r.json.dimension }, calls.tryCall).catch(() => null) : null
        return { ok: true, json: r.json ?? null, text: r.json == null ? (r.text ?? '') : '', images: r.images ?? [], error: null, ...(trust ? { trust } : {}), ...(state ? { state } : {}) }
      })
    } catch (err) {
      if (err.code === 'lost') return { ...no(err.message), lost: true, state: err.state, ...(err.over ? { over: true } : {}) }
      if (err.code === 'stopped') return { ...no(err.message), stopped: true, ...(s.state ? { state: s.state } : {}) }
      throw err
    }
  }

  /**
   * A review's answer with the places marked where a broken part was carried on past its scan, as the run marks its own
   * (pastbreak.js), and the share of the scan without them (thisSide), by the engine's own count. args: the review's.
   * Not once the scan was moved here: the run says where they are in the axes it left the part in.
   */
  async #carriedOn(s, review, args, tryCall) {
    if (boundsOf(s.state) !== s.scanAt) return review
    const places = markCarried(review.places, this.#result(s.id))
    const boxes = places.filter((p) => p.pastBreak).map((p) => p.box)
    if (!boxes.length) return review
    const count = async (within) => compareCounts((await tryCall('reverse_body_compare', { range: review.tolerance ?? s.T, tolerance: review.tolerance ?? s.T, detail: 'score', ...(args.bodies ? { bodies: args.bodies } : {}), ...(within ? { within } : {}) }))?.json)
    const thisSide = await shareCounted(count, boxes)
    return { ...review, places, ...(thisSide ? { thisSide } : {}) }
  }

  #check(s) {
    return checkOver(this.#result(s.id)?.calibration, s.state.scan?.bounds)
  }

  /** What is kept beside the part and is no step of it: its regions, and the readings pinned. */
  #beside(s) {
    return hasDraft(s.dir) || hasPinDraft(s.dir)
  }

  /** How far a fitted element, or a dimension, can be trusted (trust.js), with the scanner's last check in it where the scan has one. */
  #trusted(s, what, tryCall) {
    return readTrust(what, { state: s.state, tryCall, kept: s.evidence, check: this.#check(s) })
  }

  /** The same asked for by the window: { element } or { dimension }, an id. The app's own step: nothing of the part changes. */
  async trust(id, { element = null, dimension = null } = {}) {
    const s = this.#of(id)
    if (![element, dimension].some(Number.isInteger)) throw new StudioError('bad', 'Name an element or a dimension by its id.')
    return this.#then(s, 'trust', ({ tryCall }) => this.#trusted(s, Number.isInteger(element) ? { element } : { dimension }, tryCall), { quiet: true })
  }

  /**
   * Readings between any two things (readings.js, PARITY.md X31), on the part as last shown and the scan where it lies.
   * read: { a, b, anchor }, as the window says what was picked; pin: the same, kept, with a name; name: { id, name };
   * drop: an id. seq: the shape the faces picked are of. Answers { reading } for the first alone, else { pinned: all of
   * them read, state }.
   */
  async readings(id, { read = null, pin: one = null, name = null, drop = null, seq = null } = {}) {
    const s = this.#of(id)
    const given = read ?? one
    let pick = null
    if (given) {
      const { a, b = null, anchor = 'centre' } = given
      if (!['centre', 'near', 'far'].includes(anchor)) throw new StudioError('bad', 'The anchor is centre, near or far.')
      pick = { a: checkPick(a), b: b && checkPick(b), anchor }
      // A face's number is of the shape it was picked on.
      if (seq !== null && s.shape && seq !== s.shape.answer.seq && [a, b].some((x) => ['face', 'edge'].includes(x?.what))) throw new StudioError('bad', 'The part has changed since that was picked: pick it again.')
    }
    if (name && !repin(s.dir, name.id, String(name.name ?? '')) || drop !== null && !repin(s.dir, drop, null)) throw new StudioError('bad', 'That reading is not pinned.')
    const kept = read ? [] : pinnedIn(s.dir).list
    const answer = await this.#then(s, 'readings', async ({ tryCall, signal }) => {
      const { elements, features, scan } = s.state
      const ids = elementsIn([...(pick ? [pick] : []), ...kept])
      const dir = s.shape?.answer.solid ? path.join(s.dir, STUDIO_DIR, String(s.shape.answer.seq)) : path.join(s.dir, STUDIO_DIR, 'none')
      const rests = await restsFor(ids, { state: s.state, tryCall, kept: s.evidence })
      const got = !pick && !kept.length ? [] : await this.steps.readings({ picks: pick ? [pick] : [], kept, dir, jobDir: s.dir, live: s.shape?.answer.colours === true, move: between(s.points, scan?.pose ?? null), pose: scan?.pose ?? null, elements, rests, check: this.#check(s) }, { signal })
      return got.map(({ kept: ref, reading }) => ({ ref, reading: named(reading, { features, elements }) }))
    }, { quiet: true })
    if (read) return { reading: answer[0].reading }
    const [first, rest] = one ? [answer[0], answer.slice(1)] : [null, answer]
    if (first) {
      const at = pin(s.dir, first.ref, one.name)
      rest.push({ ...first, ref: pinnedIn(s.dir).list.find((r) => r.id === at) })
    }
    s.state = { ...s.state, changed: this.#changed(s) || this.#beside(s) }
    return { pinned: rest.map(({ ref, reading }) => ({ id: ref.id, name: ref.name, ...reading })), state: s.state }
  }

  /** The part's papers with the readings as pinned now, the part itself as it was. Not made: the readings stand, and are in the papers of the next change. */
  async #papersAgain(s, tryCall) {
    try {
      const outputs = await rewriteReadings({ dir: s.dir, tryCall, printPdf: (file) => this.engine.printPdf(file), papers: this.papers(), log: this.log, take: this.steps.readings, readFaces: this.steps.readFaces })
      this.jobs.setMeasured(s.id, { outputs })
    } catch (err) {
      if (err.code === 'page_lost') throw err
      this.log(`Studio: the readings of ${s.name} are kept, but its report could not be written again: ${plain(err)}`)
    }
  }

  /** The part as it stands, built and read; its files in studio/<seq>/, of the latest two. */
  async shape(id) {
    const s = this.#of(id)
    const made = await this.#then(s, 'shape', async ({ call, tryCall, signal }) => {
      // Nothing changed since the last: the same again.
      if (s.shape?.of === s.seq && s.shape.answer.faces && s.shape.answer.colours) return s.shape.answer
      let check = null
      try {
        // A surface a solid was closed from is not written a second time beside it.
        await putBehind({ from: s.closedFrom ?? new Set(), bodies: s.state.bodies, put: (s.behind ??= new Set()), set: (body, visible) => tryCall('reverse_body_set', { body, visible }) })
        check = await this.steps.waitForBodies(call, { log: () => {}, signal, solidMs: this.#makesNone(s) ? 0 : SOLID_MS, pauseMs: 250 })
      } catch (err) {
        if (err.code !== 'no_solid') throw err
      }
      const brief = (await call('reverse_feature_list', { detail: 'brief' }))?.json
      const now = brief?.features ?? []
      const failed = now.filter((f) => f.status === 'failed').map((f) => ({ id: f.id, name: f.name, message: f.message ?? '' }))
      this.#refused(s, failed.map((f) => ({ outcome: 'failed', tool: null, kind: now.find((x) => x.id === f.id)?.kind ?? null, name: f.name, words: f.message })), { args: {} })
      const seq = ++s.shapes
      // Read while the engine still built them (an alignment that carries the part answers before it has), they are read anew.
      const anew = s.state.building
      if (anew) s.state = { ...s.state, features: featuresOf(brief), bodies: bodiesOf((await call('session_state'))?.json) }
      const answer = { seq, ...(anew ? { bodies: s.state.bodies } : {}), solid: Boolean(check && closedSolid(check)), faces: false, colours: false, fit: null, before: s.before, failed, unbuilt: now.filter((f) => f.status === 'not built').map((f) => f.id), loose: await looseEnds(tryCall, s.full).catch(() => ({})) }
      if (answer.solid) {
        const dir = this.#dirFor(s, seq)
        const stl = path.join(dir, 'part.stl')
        await call('reverse_export_stl', { path: stl, resolution: 'normal' })
        const step = path.join(dir, 'part.step')
        const written = await tryCall('reverse_export_step', { path: step })
        const makers = written ? await readMakers(tryCall) : null
        // The scan's mesh edited: its points as the engine has them, or those of the scan as opened, which the engine has not and the app measures alone.
        const own = this.#againstOpened(s)
        const now = s.state.scan?.pose ?? null
        const edited = this.#meshId(s) !== 0 && !own ? await this.#whole(s, call) : null
        const from = edited ? { points: edited.points, move: between(edited.pose, now) } : { ...(own && !fs.existsSync(path.join(s.dir, 'deviation-scan.ply')) ? { points: path.join(s.dir, 'scan-points.ply') } : {}), move: between(s.points, now) }
        // The app's measure beside the engine's: another process.
        const [colours, score, faces] = await Promise.all([
          this.steps.measure({ stl, jobDir: s.dir, dir, ...from, ...(own ? { T: s.T } : {}) }, { signal }).catch(() => null),
          own ? null : this.#score(s, tryCall),
          written ? this.steps.readFaces({ step, file: path.join(dir, 'faces.bin'), made: makers }, { signal }).catch(() => null) : null,
        ])
        if (signal.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
        Object.assign(answer, { faces: Boolean(faces), colours: Boolean(colours?.measured), fit: own ? (colours?.fit ?? null) : score, ...(this.#meshId(s) ? { against: s.against } : {}) })
      }
      s.fit = answer.fit
      s.state = { ...s.state, fit: s.fit, building: false }
      s.shape = { of: s.seq, answer }
      return answer
    })
    // Kept beside the part after the answer is given: a page lost costs what was done since at most.
    if ((made.solid || s.byHand) && !s.over && s.kept !== s.seq) this.#saveSoon(s)
    return made
  }

  /**
   * The form of a shape (seq, of the latest two), read off its STEP without the engine (bodyshape.js): how its faces bend and meet; with
   * rays [{ at, dir }], the thickness along them.
   */
  async body(id, { seq, rays = null } = {}) {
    const s = this.#of(id)
    const numbers = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
    if (rays && !(Array.isArray(rays) && rays.length && rays.length <= MOST_RAYS && rays.every((r) => numbers(r?.at) && numbers(r.dir) && r.dir.some(Boolean) && Number.isInteger(r.face ?? 0)))) throw new StudioError('bad', `Name 1 to ${MOST_RAYS} rays, each by a place and a direction.`)
    const step = Number.isInteger(seq) ? path.join(s.dir, STUDIO_DIR, String(seq), 'part.step') : ''
    if (!step || !fs.existsSync(step)) throw new StudioError('gone', 'That shape is no longer there.')
    if (rays) return this.steps.readBody({ step, rays }, { signal: s.abort.signal })
    if (s.body?.seq !== seq) {
      const mine = (s.body = { seq, read: this.steps.readBody({ step }, { signal: s.abort.signal }) })
      mine.read.catch(() => s.body === mine && (s.body = null))
    }
    return s.body.read
  }

  /** The session as it stands saved: at once, or where a save is slow or more is to come at the next pause (pause: how long at least, ms). */
  #saveSoon(s, pause = 0) {
    clearTimeout(s.saveAt)
    const save = () => {
      if (s.over || this.session !== s || s.kept === s.seq) return
      const { seq } = s
      this.#then(s, 'autosave', async ({ call }) => {
        await this.#autosave(s, call)
        s.kept = seq
      }, { quiet: true }).catch((err) => err.code !== 'ended' && this.log(`Studio: the session of ${s.name} could not be saved: ${plain(err)}`))
    }
    s.unsavedAt ??= this.now()
    const slow = s.saveMs > SLOW_SAVE_MS
    if ((!slow && !pause) || this.now() - s.unsavedAt > LATEST_SAVE_MS) return save()
    // A step under way by then: after a pause as long again.
    s.saveAt = this.later(() => (s.busy ? this.#saveSoon(s, pause) : save()), Math.max(pause, slow ? 2 * s.saveMs : 0))
    s.saveAt?.unref?.()
  }

  /** The part as it stands written as a STEP in dir, with what is chosen of it (stepchosen.js exportChosen): { file }. */
  async exportStep(id, { dir, name = 'part', ...choice }) {
    const s = this.#of(id)
    return this.#then(s, 'export_step', ({ call, signal }) => exportChosen({ ...choice, dir, name, call, write: (args) => this.steps.writeStep(args, { signal }) }))
  }

  /** Whether nothing the part holds as last read can make a solid: a scan with sketches on it at most. */
  #makesNone(s) {
    return Boolean(s.state) && !s.state.bodies.length && s.state.features.every((f) => NO_BODY.has(f.kind))
  }

  /** The scan's triangles for the sketch editor (scanmesh.js): their file. */
  async scanMesh(id) {
    const s = this.#of(id)
    s.scanMesh ??= sessionScanMesh({ dir: path.join(s.dir, STUDIO_DIR), edit: this.#meshId(s), then: (fn) => this.#then(s, 'export_stl', fn, { quiet: true }), write: (args) => this.steps.scanMesh(args, { signal: s.abort.signal }) }).catch((err) => {
      s.scanMesh = null
      throw this.session === s && !s.over ? err : new StudioError('ended', OVER)
    })
    return s.scanMesh
  }

  /** One open surface of the part as triangles, for the window to draw (studiosheet.js): an STL's bytes. */
  async sheet(id, body) {
    const s = this.#of(id)
    return this.#then(s, 'export_stl', ({ call }) => {
      if (!s.state?.bodies.some((b) => b.id === body && !b.solid)) throw new StudioError('gone', 'That surface is no longer there.')
      return sheetStl({ body, dir: path.join(s.dir, STUDIO_DIR), call })
    }, { quiet: true })
  }

  /** The scan whole (studioscan.js), for the window to cut and select on: { n, triangles, pose }, or null where it has no triangles. */
  async scanWhole(id) {
    const s = this.#of(id)
    const got = await this.#then(s, 'export_stl', ({ call }) => this.#whole(s, call), { quiet: true })
    return got && { n: got.n, triangles: got.triangles, pose: got.pose }
  }
  async #whole(s, call) {
    return (s.whole = (await wholeScan({ dir: path.join(s.dir, STUDIO_DIR), had: s.whole, call, edit: this.#meshId(s) })) ?? null)
  }

  /** Its file, by its number, or with points its vertices' in the engine's order; null where it is another's. */
  scanFile(id, n, points = false) {
    const got = this.session?.id === id ? this.session.whole : null
    const file = points ? got?.points : got?.file
    return got?.n === n && file && fs.existsSync(file) ? file : null
  }

  /** The faces of a reference beside the part (studiobeside.js, PARITY.md X9), by its number: their file, or null. */
  referenceFile(id, seq) {
    return besideFaces(this.jobs.dirOf(id), seq)
  }
  /** A file read as the reference, in place of the one there is; units: a mesh's. { state } */
  async setReference(id, from, name, units = 'mm') {
    const s = this.#of(id)
    if (!isUnit(units)) throw new StudioError('bad', 'The unit is mm, cm, m or in.')
    return this.#onReference(s, `Reference: ${name}`, ({ call, read }) => openBeside({ dir: s.dir, tmp: path.dirname(from), from, name, units, call, read }).then(() => ({})))
  }
  /**
   * What is asked of it, one of: remove: true; home: true, back where its file has it; units, another of a mesh's; lay, the
   * scan laid on it or it on the scan (studiolay.js layOnBeside): { laid }; compare: 'scan' or 'part', read against it: { compared }.
   * With the state then. One that fails leaves the part as it was.
   */
  async changeReference(id, { remove = false, home = false, units = null, lay = null, compare = null } = {}) {
    const s = this.#of(id)
    const there = entryOf(s.dir, s.beside)
    if (!there) throw new StudioError('bad', 'There is no reference beside this part.')
    if (compare !== null) {
      if (!['scan', 'part'].includes(compare)) throw new StudioError('bad', 'Compare the scan, or the part.')
      return this.#then(s, 'reference', async ({ call }) => {
        try {
          // Its colours are put away again though it was stopped: not with the step's own signal.
          return { compared: await compareBeside({ of: compare, call, back: this.#calls(s.abort.signal).tryCall }), state: s.state }
        } catch (err) {
          throw isGone(err) ? err : new StudioError('bad', plain(err))
        }
      })
    }
    const at = { dir: s.dir, tmp: path.join(s.dir, STUDIO_DIR) }
    if (remove) return this.#onReference(s, `Reference ${there.name} taken away`, ({ call }) => call('deviation_remove_beside').then(() => ({})))
    if (home) return this.#onReference(s, `Reference ${there.name} back where its file has it`, ({ call }) => openCopy({ ...at, e: there, call }).then(() => ({})))
    if (units !== null) {
      if (!isUnit(units) || !there.units) throw new StudioError('bad', there.units ? 'The unit is mm, cm, m or in.' : 'That file says its unit itself.')
      return this.#onReference(s, `Reference ${there.name} read in ${units}`, ({ call, read }) => rescaleBeside({ ...at, e: there, units, call, read }).then(() => ({})))
    }
    const { how = 'best', pairs = [], faces = [], close = true, moves = 'scan' } = lay ?? {}
    const place = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
    if (!['best', 'points', 'datums'].includes(how) || !['scan', 'reference'].includes(moves) || !Array.isArray(pairs) || !pairs.every((p) => place(p?.scan) && place(p?.reference)) || !Array.isArray(faces) || !faces.every(Number.isInteger)) throw new StudioError('bad', 'Say how: best, points with pairs of { scan, reference }, or datums with three faces.')
    if (how === 'points' && (pairs.length < 3 || pairs.length > 50)) throw new StudioError('bad', 'Three pairs of points at least, 50 at most.')
    const got = await this.scanWhole(id)
    const places = (pose) => (got ? { stl: s.whole.file, move: between(got.pose, pose) } : { ply: path.join(s.dir, 'scan-points.ply'), move: between(s.points, pose) })
    return this.#onReference(s, moves === 'scan' ? `Scan laid on ${there.name}` : `Reference ${there.name} laid on the scan`, async ({ call, signal }) => ({
      laid: await layOnBeside({ how, pairs, faces, close: close !== false, moves }, { ...at, call, signal, lay: this.steps.layOnReference, lie: this.steps.lieOnReference, places, modelled: s.state.features.length > 0, tol: s.T }),
    }))
  }
  /** Steps on the engine's reference made as one, line: what fn answers, with the state then. Where it fails the part is put back as it was. */
  #onReference(s, line, fn) {
    return this.#then(s, 'reference', async ({ call, signal }) => {
      const checkpoint = (await call('history_checkpoint'))?.json?.checkpoint
      let got
      try {
        got = await fn({ call, signal, read: (args) => this.steps.readReference(args, { signal }) })
        await countBesideBy(s.T, call)
        // The engine turns to its deviation for it: a picture taken after would show that map.
        await call('workspace_set', { workspace: 'reverse' })
      } catch (err) {
        if (err.code === 'page_lost') throw err
        // Not with the step's own signal: a Stop too leaves the part as it was.
        const { tryCall } = this.#calls(s.abort.signal)
        const back = await tryCall('history_restore', { checkpoint })
        await tryCall('workspace_set', { workspace: 'reverse' })
        // What was undone before it cannot be done again: the engine's history went another way.
        if (back?.json?.undone?.length) Object.assign(s, { undone: [], putBack: true })
        await this.#refresh(s, { how: 'restore', n: 0 })
        throw isGone(err) ? err : new StudioError('bad', plain(err))
      }
      return { ...got, state: await this.#refresh(s, { line, changes: true }) }
    })
  }

  /** The scan's regions as they stand (studioregions.js), or null; and those the window made or changed, kept as a draft until the part is updated. */
  regions(id) {
    return readStudioRegions(this.#of(id).dir)
  }
  keepRegions(id, doc) {
    const s = this.#of(id)
    // In the mm this run read the file in: another may take other units.
    const { frame, review, tolerance } = this.#result(id) ?? {}
    const { mmPerUnit, stretch } = frame ?? {}
    // And how well the part fits as it is: a run on them that fits less well says so (handfaces.js).
    const fit = Number.isFinite(review?.withinT) ? { withinT: review.withinT, T: tolerance?.T } : null
    if (doc) writeDraft(s.dir, { ...doc, mm: { mmPerUnit, stretch }, ...(fit ? { fit } : {}) })
    // Undone to what the part has: nothing of it to keep.
    else dropDraft(s.dir)
    s.state = { ...s.state, changed: this.#changed(s) || this.#beside(s) }
    return { state: s.state }
  }

  /** A file of a shape: 'stl', 'scan', 'reference' or 'faces', or null where it is not there. */
  file(id, seq, what) {
    if (this.session?.id !== id || !Number.isInteger(seq)) return null
    const name = { stl: 'part.stl', scan: 'live-scan.bin', reference: 'live-reference.bin', faces: 'faces.bin' }[what]
    if (!name) return null
    const f = path.join(this.session.dir, STUDIO_DIR, String(seq), name)
    return fs.existsSync(f) ? f : null
  }

  /** A shape's folder; the ones before the last are taken away. */
  #dirFor(s, seq) {
    const root = path.join(s.dir, STUDIO_DIR)
    const dir = path.join(root, String(seq))
    fs.mkdirSync(dir, { recursive: true })
    const old = fs.readdirSync(root).map(Number).filter((n) => n < seq).sort((a, b) => b - a)
    for (const n of old.slice(1)) {
      try {
        fs.rmSync(path.join(root, String(n)), { recursive: true, force: true })
      } catch {
        /* still read by the page: gone with the next shape */
      }
    }
    return dir
  }

  #clean(dir) {
    for (const d of [path.join(dir, STUDIO_DIR), path.join(dir, 'input', STUDIO_INPUT)]) {
      try {
        fs.rmSync(d, { recursive: true, force: true })
      } catch {
        /* a file still read by the page: gone with the next session */
      }
    }
  }

  /**
   * Where a file for one of the tools to read is put (a STEP to import): input/studio/ of the part open here, apart from
   * its scans. A STEP among the scans is the CAD part a run checks the scan against instead of modelling (pipeline.js);
   * one left there by an import would turn the next "Build again" into that. Gone once read, and with the session.
   */
  uploadTo(id, name) {
    const s = this.#of(id)
    const dir = path.join(s.dir, 'input', STUDIO_INPUT)
    fs.mkdirSync(dir, { recursive: true })
    return path.join(dir, path.basename(name))
  }

  /** What a tool read into the part from input/studio/ is not needed again: the engine keeps it with the project. */
  #dropRead(s, args) {
    const dir = path.join(s.dir, 'input', STUDIO_INPUT)
    for (const v of Object.values(args ?? {})) {
      if (typeof v !== 'string' || path.dirname(path.resolve(v)) !== path.resolve(dir)) continue
      try {
        fs.rmSync(v, { force: true })
      } catch {
        /* still held: gone with the session */
      }
    }
  }

  /** The service closes: the session saved, the engine let go. */
  async close() {
    clearInterval(this.timer)
    await this.leave()
  }
}
