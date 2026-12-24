// SPDX-License-Identifier: AGPL-3.0-only
// Live deviation (ROADMAP C3): a finished part kept open in the engine while
// its numbers are tried, so a change shows in the 3D view as it is made — the
// part rebuilt, its fit, its colours against the scan — with nothing kept,
// exported or reported until "Update the part" makes it (jobs.edit).
//
// The fit is the engine's own comparison. The colours are the app's measure
// (livemeasure.js), which takes a second where the engine's readings take
// many; the part as kept is always the engine's.
//
// Opening the part is the slow step, done once. Each try starts from a
// checkpoint of the part as saved, never from the try before, so nothing adds
// up; its files lie in the job's live/<n> folder and go with the session. The
// tries run one at a time and the latest wins: one asked for while another is
// under way makes the steps left of that one fall away.
//
// The engine is shared: a job that starts takes it (JobStore.yieldEngine), and
// the session ends. Nothing is lost by that — the numbers are still in the
// page's fields.

import fs from 'node:fs'
import path from 'node:path'
import { readMakers } from './makers.js'
import { applyEdits, brokenBy, brokenWords, planEdits, readModel } from './model.js'
import { closedSolid, projectFiles, waitForBodies } from './pipeline.js'
import { compareScore } from './profile.js'
import { measureLiveApart, scanMeshApart, stepFacesApart } from './scanwork.js'
import { needsWords } from './treestate.js'
import { checkPlane, enginePlane, freeName, makeNewSketch, UNDER } from './newsketch.js'
import { checkOps, followed, playOp, scanCut, sheetOf, vanished } from './sketchedit.js'
import { sessionScanMesh } from './scanmesh.js'
import { wholeAnswer } from './spilled.js'
import { inTime, settledIn, STEP_LIMIT_MS, STOP_WAIT_MS } from './steplimit.js'

/** A finished part's statuses a session may be opened on. */
const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])
/** How long a change is given to build a solid before it is said to leave none. */
const SOLID_MS = 2000
const LIVE_DIR = 'live'
/** Where the scan's cut on a sketch's plane does not follow it — it lies on a face of the part — the cut is taken this far off it, mm: where it follows it most. */
const CUT_AT = [0.3, -0.3, 1, -1]

/** A refusal with a code the page reads: 'ended' (no session, or another part's), 'busy' (the engine is wanted elsewhere), 'stuck' (a sketch's step was given up, and the session with it). */
export class LiveError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export class LiveTry {
  /**
   * busy(): why the engine cannot be had now, or null. steps: the pipeline's, for a test's own. stepMs: a sketch step's limit.
   */
  constructor({ engine, jobs, log = () => {}, busy = () => null, steps = {}, stepMs = STEP_LIMIT_MS }) {
    this.engine = engine
    this.jobs = jobs
    this.log = log
    this.busy = busy
    this.stepMs = stepMs
    this.steps = { waitForBodies, measure: measureLiveApart, readFaces: stepFacesApart, scanMesh: scanMeshApart, readModel, applyEdits, ...steps }
    /** { id, dir, T, project, tree, mark, before, abort, latest, sheet: the sketch being changed or null, sheetLatest } */
    this.session = null
    /** The engine's work, one step after another. */
    this.work = Promise.resolve()
    /** The engine being closed after a step that never came back, or null. */
    this.closing = null
  }

  /** What the state says: the part open, or null. */
  state() {
    return this.session ? { job: this.session.id, ready: Boolean(this.session.mark) } : null
  }

  /** The engine's calls for a session, over as soon as it is. ms: how long one may take (steplimit.js). */
  #calls(s, ms = null) {
    const call = async (tool, args) => {
      const r = await inTime(this.engine.call(tool, args, { signal: s.abort.signal }), { ms, signal: s.abort.signal })
      return r?.json?.truncated ? { ...r, json: wholeAnswer(r.json) } : r
    }
    const tryCall = async (tool, args) => {
      try {
        return await call(tool, args)
      } catch (err) {
        if (err.code === 'cancelled') throw err
        return null
      }
    }
    return { call, tryCall }
  }

  /** A step done after the ones before it, refused where its session has ended meanwhile. */
  #then(s, fn) {
    const run = this.work.then(async () => {
      // Behind a step that was given up: the same to say, and to try again.
      if (s.stuck) throw s.stuck
      if (this.session !== s) throw new LiveError('ended', 'The live view of this part has ended.')
      try {
        return await fn()
      } catch (err) {
        if (err.code === 'stuck' && this.session === s) throw this.#giveUp(s)
        if (s.abort.signal.aborted || err.code === 'cancelled') throw new LiveError('ended', 'The live view of this part has ended.')
        throw err
      }
    })
    // The next one after the engine is closed, where this one was given up.
    this.work = run.catch(() => {}).then(() => this.closing)
    return run
  }

  /** A step that never came back: the engine's page is taken for dead and closed, the session over. The next one opens the part in a fresh page. */
  #giveUp(s) {
    this.log(`Live: the engine did not answer a sketch step in ${this.stepMs / 1000} s: the step is given up and the engine closed, to start afresh`)
    this.session = null
    s.abort.abort()
    this.#clean(s.dir)
    const closing = Promise.resolve(this.engine.stop?.())
      .catch((err) => this.log(`Live: the engine could not be closed: ${err.message}`))
      .finally(() => {
        if (this.closing === closing) this.closing = null
      })
    this.closing = closing
    s.stuck = new LiveError('stuck', `The engine did not answer in ${this.stepMs / 1000} s: this step was given up. Try it again: the engine starts afresh.`)
    return s.stuck
  }

  #of(id) {
    if (this.session?.id !== id) throw new LiveError('ended', 'The live view of this part has ended.')
    return this.session
  }

  async #score(s) {
    const { tryCall } = this.#calls(s)
    return compareScore((await tryCall('reverse_body_compare', { tolerance: s.T, detail: 'score' }))?.json)
  }

  /** Open a finished part: { T, before: { withinT, rms } }. One already open for it is kept. */
  async start(id) {
    const job = this.jobs.get(id)
    if (!job) throw new LiveError('gone', 'No such job')
    if (!FINISHED.has(job.status)) throw new LiveError('busy', 'Only a finished part can be changed.')
    const why = this.busy()
    if (why) throw new LiveError('busy', why)
    if (this.session?.id === id) {
      // A page opened again counts its tries from one.
      const s = this.session
      s.latest = 0
      s.sheetLatest = 0
      return this.#then(s, () => ({ T: s.T, before: s.before }))
    }
    await this.stop()
    const dir = this.jobs.dirOf(id)
    const { project } = projectFiles(dir, job.name)
    let result
    try {
      result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
    } catch {
      throw new LiveError('gone', 'This part has no result to change.')
    }
    if (!fs.existsSync(project)) throw new LiveError('gone', 'This part has no Banana Scan project to open.')
    if (result.broken?.files) throw new LiveError('gone', 'A replacement piece is not shown live: try the change first instead.')
    const T = result.tolerance?.T
    if (!(T > 0)) throw new LiveError('gone', 'This part has no tolerance to measure by.')
    const s = { id, dir, T, project, tree: null, mark: null, before: null, abort: new AbortController(), latest: 0, sheet: null, sheetLatest: 0 }
    this.session = s
    this.#clean(dir)
    return this.#then(s, async () => {
      const { call } = this.#calls(s)
      try {
        await this.engine.ensurePage()
        await this.#load(s)
        s.tree = await this.steps.readModel(call)
        s.before = await this.#score(s)
      } catch (err) {
        if (this.session === s) this.session = null
        this.#clean(dir)
        throw err
      }
      this.log(`Live: ${job.name} is open`)
      return { T, before: s.before }
    })
  }

  /** The part as saved, opened in the engine, and a checkpoint of it. */
  async #load(s) {
    const { call } = this.#calls(s)
    s.sheet = null
    await call('session_reset', { discard: true })
    await call('project_load', { path: s.project, discard: true })
    await this.steps.waitForBodies(call, { log: () => {}, signal: s.abort.signal })
    const mark = (await call('history_checkpoint', {}))?.json?.checkpoint
    if (!mark) throw new Error('The engine keeps no checkpoint of the part.')
    s.mark = mark
  }

  /** The part as saved again: back to its checkpoint, or opened afresh where the engine's history no longer reaches it. */
  async #asSaved(s) {
    const { tryCall } = this.#calls(s)
    s.sheet = null
    if (!(await tryCall('history_restore', { checkpoint: s.mark }))) await this.#load(s)
  }

  /**
   * A sketch of the part as saved, changed by `ops` (sketchedit.js), the list whole each time: what it holds already is
   * kept, a shorter list is an undo. The features above it are held back, so a step is a solve and no more. Returns
   * { seq, sheet, applied: how many steps stand }, and refused { at, why } where a step could not be made;
   * { seq, superseded: true } where a later one was asked for meanwhile. cut: the scan's too, at an offset.
   */
  async sketch(id, { sketch, ops = [], seq, cut }) {
    const s = this.#of(id)
    if (!Number.isInteger(seq) || seq < 1) throw new LiveError('bad', 'A try needs its number.')
    checkOps(ops)
    // A sketch on a new plane: made in the session, the same each time (newsketch.js).
    const fresh = sketch?.new ? checkPlane(sketch.new) : null
    if (typeof fresh === 'string') throw new LiveError('bad', fresh)
    const ref = fresh ? { key: JSON.stringify(fresh), fresh } : { key: sketch, id: sketch }
    s.sheetLatest = seq
    return this.#then(s, async () => {
      if (seq !== s.sheetLatest) return { seq, superseded: true }
      const { call } = this.#calls(s, this.stepMs)
      if (s.sheet?.ref.key !== ref.key) await this.#openSheet(s, ref)
      const same = (i) => JSON.stringify(s.sheet.done[i].op) === JSON.stringify(ops[i])
      let keep = 0
      while (keep < s.sheet.done.length && keep < ops.length && same(keep)) keep++
      if (keep < s.sheet.done.length) await this.#backTo(s, keep)
      let refused = null
      for (let i = keep; i < ops.length; i++) {
        try {
          await this.#step(s, ops[i])
        } catch (err) {
          if (['cancelled', 'stuck'].includes(err.code) || s.abort.signal.aborted) throw err
          refused = { at: i, why: err.message.replace(/^[a-z_]+: /, '') }
          break
        }
      }
      const f = (await call('reverse_feature_list', { feature: s.sheet.id, detail: 'full' })).json
      return { seq, sheet: sheetOf(f, s.sheet.done.at(-1)?.answer), applied: s.sheet.done.length, ...(refused ? { refused } : {}), ...(cut ? { cut: await this.#cut(s, cut.offset) } : {}) }
    })
  }

  /** A step on the sketch open, and a checkpoint after it; one that leaves a piece no size is taken back and refused. */
  async #step(s, op) {
    const { call } = this.#calls(s, this.stepMs)
    const sheet = s.sheet
    const answer = await playOp(call, sheet.id, op)
    const gone = vanished((await call('reverse_feature_list', { feature: sheet.id, detail: 'full' })).json?.sketch).filter((id) => !sheet.none.includes(id))
    if (gone.length) {
      await this.#backTo(s, sheet.done.length)
      throw new Error(`It would leave piece ${gone.join(', ')} without any size.`)
    }
    s.sheet.done.push({ op, answer, mark: (await call('history_checkpoint', {}))?.json?.checkpoint })
  }

  /** A sketch opened: the part as saved, the rollback bar just under it. */
  async #openSheet(s, ref) {
    await this.#asSaved(s)
    const { call } = this.#calls(s)
    const sketch = ref.fresh ? (await makeNewSketch(call, ref.fresh, freeName('Sketch', new Set((s.tree?.features ?? []).map((x) => x.name))))).id : ref.id
    const f = (await call('reverse_feature_list', { feature: sketch, detail: 'full' })).json
    if (f?.kind !== 'sketch' || !f.sketch) throw new LiveError('gone', 'There is no such sketch in this part.')
    await call('reverse_feature_rollback', { after: sketch, detail: 'none' })
    const mark = (await call('history_checkpoint', {}))?.json?.checkpoint
    s.sheet = { id: sketch, ref, plane: f.plane, pieces: f.sketch.entities ?? [], mark, done: [], none: vanished(f.sketch) }
  }

  /** The first `n` steps of the sketch only: back to the checkpoint after them, or played again where it is gone. */
  async #backTo(s, n) {
    const { tryCall } = this.#calls(s)
    const kept = s.sheet.done.slice(0, n)
    if (await tryCall('history_restore', { checkpoint: kept.at(-1)?.mark ?? s.sheet.mark })) {
      s.sheet.done = kept
      return
    }
    await this.#openSheet(s, s.sheet.ref)
    for (const { op } of kept) await this.#step(s, op)
  }

  /** The scan cut on the sketch's plane, or that far along its normal; null: on it, or a little off it where it follows the sketch better by a fifth. */
  async #cut(s, offset) {
    const { call } = this.#calls(s, this.stepMs)
    if (offset !== null && !Number.isFinite(offset)) throw new LiveError('bad', 'The cut needs its height.')
    const cut = async (at) => ({ offset: at, chains: await scanCut(call, s.sheet.plane, at) })
    // A new sketch has nothing for the cut to follow: what lies just under its plane is what there is to draw by.
    if (offset === null && s.sheet.ref.fresh) {
      const under = await cut(-enginePlane(s.sheet.ref.fresh).way * UNDER)
      return under.chains.length ? under : await cut(0)
    }
    const on = await cut(offset ?? 0)
    if (offset !== null) return on
    let best = { ...on, follows: followed(s.sheet.pieces, on.chains) }
    for (const at of best.follows > 0.8 ? [] : CUT_AT) {
      const c = await cut(at)
      const follows = followed(s.sheet.pieces, c.chains)
      if (follows > best.follows + (best.offset === 0 ? 0.2 : 0)) best = { ...c, follows }
    }
    return { offset: best.offset, chains: best.chains }
  }

  /**
   * Try edits on the part as saved: { seq, solid, after: { withinT, rms }, changes, colours }, its shape and (colours)
   * its readings in live/<seq>; { seq, superseded: true } where a later one was asked for meanwhile; { seq, error }
   * where the engine refused it. faces: its faces too, as the page shows them (stepfaces.js); said in the answer.
   */
  async try(id, edits, seq, { faces = false } = {}) {
    const s = this.#of(id)
    if (!Number.isInteger(seq) || seq < 1) throw new LiveError('bad', 'A try needs its number.')
    s.latest = Math.max(s.latest, seq)
    return this.#then(s, async () => {
      if (seq < s.latest) return { seq, superseded: true }
      const { call, tryCall } = this.#calls(s)
      const back = () => this.#asSaved(s)
      let plan
      try {
        plan = planEdits(s.tree, edits)
      } catch (err) {
        return { seq, error: err.message }
      }
      await back()
      let changes
      try {
        changes = await this.steps.applyEdits(call, plan)
      } catch (err) {
        if (err.code === 'cancelled') throw err
        await back()
        return { seq, error: err.message }
      }
      let check = null
      try {
        check = await this.steps.waitForBodies(call, { log: () => {}, signal: s.abort.signal, solidMs: SOLID_MS, pauseMs: 250 })
      } catch (err) {
        if (err.code !== 'no_solid') throw err
      }
      if (!check || !closedSolid(check)) return { seq, solid: false, changes, before: s.before, after: null }
      // A solid, but without a feature the part had: no such part is shown.
      const broken = await brokenBy(call, s.tree, plan)
      if (broken.length) return { seq, error: needsWords(broken, plan.states) || brokenWords(broken) }
      if (seq < s.latest) return { seq, superseded: true }
      const dir = this.#dirFor(s, seq)
      const stl = path.join(dir, 'part.stl')
      await call('reverse_export_stl', { path: stl, resolution: 'normal' })
      // The app's measure beside the engine's: another process.
      // Its faces, off a STEP of it: a try without them is shown by its STL.
      const step = path.join(dir, 'part.step')
      const written = faces ? await tryCall('reverse_export_step', { path: step }) : null
      const made = written ? await readMakers(tryCall) : null
      const [colours, after, read] = await Promise.all([this.steps.measure({ stl, jobDir: s.dir, dir }, { signal: s.abort.signal }).catch(() => null), this.#score(s), written ? this.steps.readFaces({ step, file: path.join(dir, 'faces.bin'), made }, { signal: s.abort.signal }).catch(() => null) : null])
      return { seq, solid: true, changes, before: s.before, after: after ? { withinT: after.withinT, rms: after.rms } : null, colours: Boolean(colours?.measured), ...(faces ? { faces: Boolean(read) } : {}) }
    })
  }

  /** End the session (id: only that part's); its steps under way stop, its files go. One that does not stop is waited for a few seconds only. */
  async stop(id = null) {
    const s = this.session
    if (!s || (id && s.id !== id)) {
      await this.closing
      return false
    }
    this.session = null
    s.abort.abort()
    if (!(await settledIn(this.work, STOP_WAIT_MS))) this.work = Promise.resolve()
    this.#clean(s.dir)
    this.log('Live: the part is closed, nothing kept')
    return true
  }

  /** The scan's triangles for the sketch editor (scanmesh.js): their file. */
  async scanMesh(id) {
    const s = this.#of(id)
    s.scanMesh ??= sessionScanMesh({ dir: path.join(s.dir, LIVE_DIR), then: (fn) => this.#then(s, () => fn(this.#calls(s))), write: (args) => this.steps.scanMesh(args, { signal: s.abort.signal }) }).catch((err) => {
      s.scanMesh = null
      throw this.session === s ? err : new LiveError('ended', 'The live view of this part has ended.')
    })
    return s.scanMesh
  }

  /** A file of a try: 'stl', 'scan', 'reference' or 'faces', or null where it is not there. */
  file(id, seq, what) {
    if (this.session?.id !== id || !Number.isInteger(seq)) return null
    const name = { stl: 'part.stl', scan: 'live-scan.bin', reference: 'live-reference.bin', faces: 'faces.bin' }[what]
    if (!name) return null
    const f = path.join(this.session.dir, LIVE_DIR, String(seq), name)
    return fs.existsSync(f) ? f : null
  }

  /** A try's folder; the ones before the last are taken away. */
  #dirFor(s, seq) {
    const root = path.join(s.dir, LIVE_DIR)
    const dir = path.join(root, String(seq))
    fs.mkdirSync(dir, { recursive: true })
    for (const d of fs.readdirSync(root)) if (Number(d) < seq - 1) fs.rmSync(path.join(root, d), { recursive: true, force: true })
    return dir
  }

  #clean(dir) {
    try {
      fs.rmSync(path.join(dir, LIVE_DIR), { recursive: true, force: true })
    } catch {
      /* a file still read by the page: gone with the next session */
    }
  }
}
