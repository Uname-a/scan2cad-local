// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
import { applyEdits, brokenBy, brokenWords, planEdits, readModel } from './model.js'
import { closedSolid, projectFiles, waitForBodies } from './pipeline.js'
import { compareScore } from './profile.js'
import { measureLiveApart } from './scanwork.js'
import { wholeAnswer } from './spilled.js'

/** A finished part's statuses a session may be opened on. */
const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])
/** How long a change is given to build a solid before it is said to leave none. */
const SOLID_MS = 2000
const LIVE_DIR = 'live'

/** A refusal with a code the page reads: 'ended' (no session, or another part's), 'busy' (the engine is wanted elsewhere). */
export class LiveError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export class LiveTry {
  /**
   * busy(): why the engine cannot be had now, or null. steps: the pipeline's, for a test's own.
   */
  constructor({ engine, jobs, log = () => {}, busy = () => null, steps = {} }) {
    this.engine = engine
    this.jobs = jobs
    this.log = log
    this.busy = busy
    this.steps = { waitForBodies, measure: measureLiveApart, readModel, applyEdits, ...steps }
    /** { id, dir, T, tree, mark, before, abort, latest } */
    this.session = null
    /** The engine's work, one step after another. */
    this.work = Promise.resolve()
  }

  /** What the state says: the part open, or null. */
  state() {
    return this.session ? { job: this.session.id, ready: Boolean(this.session.mark) } : null
  }

  #calls(s) {
    const call = async (tool, args) => {
      const r = await this.engine.call(tool, args, { signal: s.abort.signal })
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
      if (this.session !== s) throw new LiveError('ended', 'The live view of this part has ended.')
      try {
        return await fn()
      } catch (err) {
        if (s.abort.signal.aborted || err.code === 'cancelled') throw new LiveError('ended', 'The live view of this part has ended.')
        throw err
      }
    })
    this.work = run.catch(() => {})
    return run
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
    const s = { id, dir, T, project, tree: null, mark: null, before: null, abort: new AbortController(), latest: 0 }
    this.session = s
    this.#clean(dir)
    return this.#then(s, async () => {
      const { call } = this.#calls(s)
      try {
        await this.engine.ensurePage()
        await call('session_reset', { discard: true })
        await call('project_load', { path: project, discard: true })
        await this.steps.waitForBodies(call, { log: () => {}, signal: s.abort.signal })
        s.tree = await this.steps.readModel(call)
        s.before = await this.#score(s)
        s.mark = (await call('history_checkpoint', {}))?.json?.checkpoint
        if (!s.mark) throw new Error('The engine keeps no checkpoint of the part.')
      } catch (err) {
        if (this.session === s) this.session = null
        this.#clean(dir)
        throw err
      }
      this.log(`Live: ${job.name} is open`)
      return { T, before: s.before }
    })
  }

  /**
   * Try edits on the part as saved: { seq, solid, after: { withinT, rms }, changes, colours }, its shape and (colours)
   * its readings in live/<seq>; { seq, superseded: true } where a later one was asked for meanwhile; { seq, error }
   * where the engine refused it.
   */
  async try(id, edits, seq) {
    const s = this.#of(id)
    if (!Number.isInteger(seq) || seq < 1) throw new LiveError('bad', 'A try needs its number.')
    s.latest = Math.max(s.latest, seq)
    return this.#then(s, async () => {
      if (seq < s.latest) return { seq, superseded: true }
      const { call, tryCall } = this.#calls(s)
      const back = () => tryCall('history_restore', { checkpoint: s.mark })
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
      const broken = await brokenBy(call, s.tree)
      if (broken.length) return { seq, error: brokenWords(broken) }
      if (seq < s.latest) return { seq, superseded: true }
      const dir = this.#dirFor(s, seq)
      const stl = path.join(dir, 'part.stl')
      await call('reverse_export_stl', { path: stl, resolution: 'normal' })
      // The app's measure beside the engine's: another process.
      const [colours, after] = await Promise.all([this.steps.measure({ stl, jobDir: s.dir, dir }, { signal: s.abort.signal }).catch(() => null), this.#score(s)])
      return { seq, solid: true, changes, before: s.before, after: after ? { withinT: after.withinT, rms: after.rms } : null, colours: Boolean(colours?.measured) }
    })
  }

  /** End the session (id: only that part's); its steps under way stop, its files go. */
  async stop(id = null) {
    const s = this.session
    if (!s || (id && s.id !== id)) return false
    this.session = null
    s.abort.abort()
    await this.work.catch(() => {})
    this.#clean(s.dir)
    this.log('Live: the part is closed, nothing kept')
    return true
  }

  /** A file of a try: 'stl', 'scan' or 'reference', or null where it is not there. */
  file(id, seq, what) {
    if (this.session?.id !== id || !Number.isInteger(seq)) return null
    const name = { stl: 'part.stl', scan: 'live-scan.bin', reference: 'live-reference.bin' }[what]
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
