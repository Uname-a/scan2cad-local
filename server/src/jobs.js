// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Jobs: a folder each under jobs/ (input/, out/, job.json, log.jsonl), run one
// at a time — the engine has one page — in the order they were started. A
// finished part's edits (pipeline.js runEdit) wait in the same queue.
// Listeners get every change and log line (the UI's live view).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { runEdit, runPipeline } from './pipeline.js'
import { UNITS } from './units.js'
import { compose, isIdentity } from './axes.js'
import { MAX_HINTS, hintsInRun, makeHint } from './hints.js'
import { brokenOf } from './broken.js'
import { makePrepare, prepareInRun } from './prepare.js'
import { writeFileAtomic } from './atomic.js'
import { checkRoom } from './disk.js'

// waiting: stopped before modelling for the person to check the axes.
// changed: a finished part changed after the build, by hand or in words.
/** A run's checkpoint (pipeline.js), saved as it modelled: { turns, usage, savedAt }, or null. */
function readCheckpointInfo(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'checkpoint.json'), 'utf8'))
    return fs.existsSync(path.join(dir, 'checkpoint.bananascan')) ? c : null
  } catch {
    return null
  }
}

// interrupted: cut short when the app stopped; offered again from its checkpoint (pipeline.js) or, a change, in its words.
const TERMINAL = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting', 'interrupted'])

/** Model usage added up: the part's whole spend over its runs and changes. */
export function addUsage(total, u) {
  if (!u) return total ?? null
  const t = total ?? { cost: 0, costKnown: true, turns: 0, runs: 0 }
  return {
    cost: Number(((t.cost ?? 0) + (u.cost ?? 0)).toFixed(6)),
    costKnown: Boolean(t.costKnown && u.costKnown),
    turns: (t.turns ?? 0) + (u.turns ?? 0),
    runs: (t.runs ?? 0) + 1,
  }
}

/** Deleted jobs wait here (inside the jobs folder) for TRASH_DAYS days, to be brought back. */
export const TRASH = '.trash'
export const TRASH_DAYS = 7
const DELETED_AT = 'deleted-at.txt'

/** Bytes of the files in a folder, all levels down; 0 when it is missing. */
function folderBytes(dir) {
  let n = 0
  if (!fs.existsSync(dir)) return 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    n += e.isDirectory() ? folderBytes(p) : e.isFile() ? fs.statSync(p).size : 0
  }
  return n
}

export class JobStore {
  /** runners: { run, edit } in place of the pipeline's, for tests; free(dir): the disk's free bytes (disk.js), for tests. */
  constructor({ dir, engine, settings, log = () => {}, runners = { run: runPipeline, edit: runEdit }, free }) {
    this.dir = dir
    this.free = free
    this.engine = engine
    this.settings = settings
    this.syslog = log
    this.runners = runners
    this.jobs = new Map()
    /** { id } for a run, { id, request } for an edit of a finished part. */
    this.queue = []
    this.running = null
    this.listeners = new Set()
    fs.mkdirSync(dir, { recursive: true })
    this.#purgeTrash()
    this.#loadAll()
  }

  #loadAll() {
    for (const id of fs.readdirSync(this.dir)) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'job.json'), 'utf8'))
        // A change waiting or under way when the service stopped was not
        // made; a run under way did not finish.
        if (!TERMINAL.has(j.status) && j.before) {
          // The change, kept in its words, is offered again.
          Object.assign(j, j.before, { before: undefined, error: 'The app stopped before the change was made.' })
          if (j.pending) j.interrupted = { kind: 'edit', request: j.pending, at: new Date().toISOString() }
          j.pending = undefined
        } else if (!TERMINAL.has(j.status) && j.status !== 'draft') {
          // A run with a checkpoint (pipeline.js) is offered again from it; one without starts again.
          const cp = readCheckpointInfo(path.join(this.dir, id))
          if (cp) {
            j.status = 'interrupted'
            j.interrupted = { kind: 'run', turns: cp.turns ?? 0, savedAt: cp.savedAt ?? null, cost: cp.usage?.cost ?? null }
            j.error = null
          } else {
            j.status = 'failed'
            j.error = 'The app stopped while this job ran. Retry it.'
          }
        }
        this.jobs.set(j.id, j)
      } catch {
        /* not a job folder */
      }
    }
  }

  on(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  #emit(msg) {
    for (const fn of this.listeners) {
      try {
        fn(msg)
      } catch {
        /* a listener gone */
      }
    }
  }

  #save(job) {
    // Whole or not at all: half a job.json would drop the job from the list on the next start.
    writeFileAtomic(path.join(this.dir, job.id, 'job.json'), JSON.stringify(job, null, 2))
    this.#emit({ type: 'job', job: this.summary(job) })
  }

  summary(job) {
    const { id, name, status, stage, progress, created, finished, error, description, tolerance, sprayMm, units, checkAxes, orientation, broken, scanFrame, pieces, interrupted, outputs, usage, spent, result, source, hintsChanged, prepareChanged } = job
    // The hints in the axes the last run left the part in (hints.js); none before a run has shown the scan.
    const hints = job.frame ? hintsInRun(job.hints, job.frame) : []
    return { id, name, status, stage, progress, created, finished, error, description, tolerance, sprayMm, units, checkAxes, orientation, broken: broken ?? null, scanFrame: scanFrame ?? null, pieces: pieces === true, interrupted: interrupted ?? null, outputs, usage, spent: spent ?? null, result, source, hints, hintsChanged: Boolean(hintsChanged), canHint: Boolean(job.frame), prepare: job.frame ? prepareInRun(job.prepare, job.frame) : null, prepareChanged: Boolean(prepareChanged) }
  }

  list() {
    return [...this.jobs.values()].sort((a, b) => b.created.localeCompare(a.created)).map((j) => this.summary(j))
  }

  get(id) {
    return this.jobs.get(id) ?? null
  }

  dirOf(id) {
    return path.join(this.dir, id)
  }

  create({ name, description = '', tolerance = null, sprayMm = null, units = null, checkAxes = false, broken = null, scanFrame = null, pieces = false, source = 'upload' }) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
    const id = `${stamp}-${crypto.randomBytes(3).toString('hex')}`
    fs.mkdirSync(path.join(this.dir, id, 'input'), { recursive: true })
    fs.mkdirSync(path.join(this.dir, id, 'out'), { recursive: true })
    const job = {
      id,
      name: String(name || 'part').slice(0, 120),
      description: String(description || '').slice(0, 4000),
      tolerance: Number(tolerance) > 0 ? Number(tolerance) : null,
      // The scanning spray's thickness, taken off the scan before measuring (0.2 mm at most).
      sprayMm: Number(sprayMm) > 0 ? Math.min(0.2, Number(sprayMm)) : null,
      // The file's units when the person chose them; null: the file's header, else mm (units.js).
      units: UNITS.includes(units) ? units : null,
      // Stop before modelling for the axes to be checked (axes.js), and the turn chosen.
      checkAxes: checkAxes === true,
      // Export in the scan's own coordinates (scanframe.js): true or false, or null for the settings' choice.
      scanFrame: typeof scanFrame === 'boolean' ? scanFrame : null,
      // Its scans are pieces of one part, merged into one before modelling (pieces.js).
      pieces: pieces === true,
      // A broken part (pipeline.js): rebuilt whole, or the missing piece alone with a fit clearance.
      broken: brokenOf(broken),
      orientation: null,
      // Hints placed on the scan (hints.js), in the file's coordinates; the frame the last run left the part in.
      hints: [],
      frame: null,
      status: 'draft',
      stage: null,
      progress: 0,
      created: new Date().toISOString(),
      source,
    }
    this.jobs.set(id, job)
    this.#save(job)
    return job
  }

  inputPath(id, fileName) {
    const safe = path.basename(String(fileName)).replace(/[<>:"|?*\x00-\x1f]/g, '_')
    if (!safe || safe === '.' || safe === '..') throw new Error('Bad file name')
    return path.join(this.dir, id, 'input', safe)
  }

  log(id, msg, extra = {}) {
    const line = { t: new Date().toISOString(), msg, ...extra }
    fs.appendFileSync(path.join(this.dir, id, 'log.jsonl'), `${JSON.stringify(line)}\n`)
    this.#emit({ type: 'log', id, line })
  }

  readLog(id, limit = 400) {
    try {
      const lines = fs.readFileSync(path.join(this.dir, id, 'log.jsonl'), 'utf8').trim().split('\n')
      return lines.slice(-limit).map((l) => JSON.parse(l))
    } catch {
      return []
    }
  }

  start(id, { resume = false } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') return job
    const input = path.join(this.dir, id, 'input')
    if (!fs.readdirSync(input).length) throw new Error('The job has no files yet.')
    Object.assign(job, { status: 'queued', stage: null, progress: 0, error: null, finished: null, result: null, interrupted: null, resume: resume === true })
    this.#save(job)
    this.queue.push({ id })
    this.#pump()
    return job
  }

  /**
   * Pick up what the app's stopping cut short: a run from its checkpoint, a
   * change made again in its own words.
   */
  resume(id) {
    const job = this.jobs.get(id)
    if (!job?.interrupted) throw new Error('Nothing was cut short here.')
    if (job.interrupted.kind === 'edit') {
      const request = job.interrupted.request
      job.interrupted = null
      return this.edit(id, request)
    }
    if (!readCheckpointInfo(path.join(this.dir, id))) throw new Error('Its checkpoint is gone: start it again.')
    return this.start(id, { resume: true })
  }

  /**
   * Change a finished part: request { edits } (model.js), { instruction } (the
   * model makes a change described in words) or { revert: true }.
   * The job runs again from its project, and goes back to how it stood if
   * the change cannot be made.
   */
  edit(id, request) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!['done', 'target_reached', 'not_done', 'changed'].includes(job.status)) throw new Error('Only a finished part can be changed.')
    if (!fs.existsSync(path.join(this.dir, id, 'result.json'))) throw new Error('This job has no result to change.')
    job.before = { status: job.status, stage: job.stage, progress: job.progress, finished: job.finished }
    // Kept with the job until it is made, so a change the app's stopping cut short can be offered again.
    job.pending = request
    job.interrupted = null
    Object.assign(job, { status: 'queued', stage: request.revert ? 'revert' : request.instruction ? 'instruction' : 'edit', progress: 0, error: null })
    this.#save(job)
    this.queue.push({ id, request })
    this.#pump()
    return job
  }

  /**
   * Set the part's axes and run it: choice { up, x } as seen on screen, which
   * shows the pose the job's last run left — composed with the turn before.
   * Confirms the axes of a job waiting before modelling.
   */
  setAxes(id, choice) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    const o = compose(job.orientation, choice)
    job.orientation = isIdentity(o) ? null : o
    job.axesConfirmed = true
    return this.start(id)
  }

  /**
   * Place a hint on the scan (hints.js): input in the axes the last run left
   * the part in. It is used by the next run.
   */
  /**
   * Prepare the scan (prepare.js): a box to keep, smoothing, holes to fill —
   * set in the axes the last run left the part in. preview: run again to the
   * axes check at once, so the person sees the scan as prepared before
   * anything is modelled.
   */
  setPrepare(id, input, { preview = false } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    if (!job.frame) throw new Error('The scan is prepared in the 3D view: run the job first. Tick "Check the axes first" to stop before modelling, with the scan shown.')
    job.prepare = makePrepare(input, job.frame)
    job.prepareChanged = true
    if (!preview) {
      this.#save(job)
      return job
    }
    // To the axes check again: prepared, aligned, and shown — nothing modelled until the person says so.
    job.checkAxes = true
    job.axesConfirmed = false
    return this.start(id)
  }

  addHint(id, input) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    if (!job.frame) throw new Error('Hints go on the scan in the 3D view: run the job first. Tick "Check the axes first" to stop before modelling, with the scan shown.')
    job.hints = job.hints ?? []
    if (job.hints.length >= MAX_HINTS) throw new Error(`At most ${MAX_HINTS} hints on a part.`)
    const hint = makeHint(input, job.frame)
    job.hints.push(hint)
    job.hintsChanged = true
    this.#save(job)
    return hint
  }

  removeHint(id, hintId) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    const before = job.hints?.length ?? 0
    job.hints = (job.hints ?? []).filter((h) => h.id !== hintId)
    if (job.hints.length === before) throw new Error('No such hint')
    job.hintsChanged = true
    this.#save(job)
  }

  /** Run a job again with its file read in other units (the results' "Run again in inches"). */
  rerunInUnits(id, units) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!UNITS.includes(units)) throw new Error(`Units are one of ${UNITS.join(', ')}.`)
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    job.units = units
    return this.start(id)
  }

  cancel(id) {
    const job = this.jobs.get(id)
    if (!job) return
    const editing = this.queue.some((q) => q.id === id && q.request)
    this.queue = this.queue.filter((q) => q.id !== id)
    if (this.running?.id === id) this.running.abort.abort()
    else if (editing && job.before) {
      // An edit not started: the part stays as it was.
      Object.assign(job, job.before, { before: undefined })
      this.#save(job)
    } else if (!TERMINAL.has(job.status)) {
      job.status = 'cancelled'
      this.#save(job)
    }
  }

  /** A new name for the part, as the list and its files' downloads show it (1 to 120 characters). */
  rename(id, name) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    const clean = String(name ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 120)
    if (!clean) throw new Error('A name cannot be empty.')
    job.name = clean
    this.#save(job)
    return job
  }

  /**
   * Delete a job: its folder moved into the trash (jobs/.trash), where
   * restore() can bring it back, and gone for good after TRASH_DAYS days.
   * forever: gone at once (an upload that broke off: nothing worth keeping).
   */
  remove(id, { forever = false } = {}) {
    // Refused before anything is done: a running job is cancelled by Cancel, never as a side effect of a refused delete.
    if (this.running?.id === id) throw Object.assign(new Error('This job is running: cancel it first, then delete it.'), { code: 'busy' })
    this.cancel(id)
    this.jobs.delete(id)
    const from = path.join(this.dir, id)
    const to = path.join(this.dir, TRASH, id)
    try {
      if (forever) throw new Error('not kept')
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.rmSync(to, { recursive: true, force: true })
      fs.renameSync(from, to)
      fs.writeFileSync(path.join(to, DELETED_AT), new Date().toISOString())
    } catch {
      // A folder that cannot be moved (held open): deleted as before.
      fs.rmSync(from, { recursive: true, force: true })
    }
    this.#emit({ type: 'removed', id })
  }

  /** Bring a deleted job back from the trash, as it was. */
  restore(id) {
    if (!/^[\w-]+$/.test(id) || this.jobs.has(id)) throw new Error('Nothing to bring back.')
    const from = path.join(this.dir, TRASH, id)
    if (!fs.existsSync(path.join(from, 'job.json'))) throw new Error('This job is no longer in the trash.')
    fs.rmSync(path.join(from, DELETED_AT), { force: true })
    fs.renameSync(from, path.join(this.dir, id))
    const job = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'job.json'), 'utf8'))
    this.jobs.set(job.id, job)
    this.#emit({ type: 'job', job: this.summary(job) })
    return job
  }

  /** The trash emptied of jobs deleted more than TRASH_DAYS days ago. */
  #purgeTrash() {
    const bin = path.join(this.dir, TRASH)
    if (!fs.existsSync(bin)) return
    const before = Date.now() - TRASH_DAYS * 864e5
    for (const id of fs.readdirSync(bin)) {
      const folder = path.join(bin, id)
      let at
      try {
        at = Date.parse(fs.readFileSync(path.join(folder, DELETED_AT), 'utf8'))
      } catch {
        at = fs.statSync(folder).mtimeMs
      }
      if (!(at > before)) fs.rmSync(folder, { recursive: true, force: true })
    }
  }

  async #pump() {
    if (this.running || !this.queue.length) return
    const { id, request } = this.queue.shift()
    const job = this.jobs.get(id)
    if (!job || job.status !== 'queued') return this.#pump()
    const abort = new AbortController()
    this.running = { id, abort }
    job.status = 'running'
    this.#save(job)
    let lastSave = 0
    // This run's or change's model usage (cumulative as it runs), added to the part's spend when it ends.
    let runUsage = null
    const ctx = {
      engine: this.engine,
      settings: this.settings,
      signal: abort.signal,
      log: (msg) => this.log(id, msg),
      event: (e) => {
        if (e.subtype === 'thought') this.log(id, e.text, { kind: 'thought' })
        else if (e.subtype === 'tool') this.log(id, `→ ${e.name}`, { kind: 'tool' })
        else if (e.subtype === 'tool_error') this.log(id, `✗ ${e.name}: ${e.text}`, { kind: 'tool-error' })
        else if (e.subtype === 'image') this.log(id, '(picture)', { kind: 'image' })
        this.#emit({ type: 'event', id, event: e })
        if (e.usage) {
          job.usage = e.usage
          runUsage = e.usage
          if (Date.now() - lastSave > 3000) {
            lastSave = Date.now()
            this.#save(job)
          }
        }
      },
      stage: (name, progress) => {
        job.stage = name
        job.progress = progress
        this.#save(job)
        this.log(id, `▸ ${name}`, { kind: 'stage' })
      },
    }
    try {
      // Room on the disk first: a run writes its outputs and a checkpoint holding the scan, about twice its inputs —
      // refused plainly now rather than failing part way with a full disk.
      checkRoom(this.dir, 2 * folderBytes(path.join(this.dir, id, 'input')), { what: 'this run', free: this.free })
      const spec = { id, dir: path.join(this.dir, id), name: job.name, description: job.description, tolerance: job.tolerance, sprayMm: job.sprayMm, units: job.units, orientation: job.orientation, checkAxes: job.checkAxes, axesConfirmed: job.axesConfirmed, hints: job.hints ?? [], frame: job.frame, broken: job.broken ?? null, prepare: job.prepare ?? null, scanFrame: job.scanFrame ?? null, pieces: job.pieces === true, resume: job.resume === true }
      // A run takes the hints as they are now; a change made later keeps the part's run as it was.
      if (!request) job.hintsChanged = job.prepareChanged = false
      const result = request ? await this.runners.edit(spec, request, ctx) : await this.runners.run(spec, ctx)
      job.before = undefined
      job.pending = undefined
      job.resume = false
      if (result.frame) job.frame = result.frame
      if (result.status === 'waiting') {
        // Stopped before modelling: the queue goes on while the person looks.
        Object.assign(job, { status: 'waiting', stage: 'axes', progress: 25, result: null })
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        this.log(id, 'Waiting for the axes to be checked')
        return
      }
      job.status = result.status
      job.result = {
        withinT: result.review?.withinT ?? null,
        T: result.tolerance?.T ?? null,
        route: result.route,
        manifold: result.stl?.manifold ?? null,
        warnings: result.warnings.length,
        inferred: result.agent?.finish?.inferred?.length ?? 0,
      }
      job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
      job.progress = 100
      this.log(id, `Finished: ${result.status === 'done' ? 'met' : result.status === 'target_reached' ? 'target reached, verdict open' : result.status === 'changed' ? 'changed as asked' : 'not done'} — ${job.result.withinT ?? '?'} % within ±${job.result.T} mm`)
    } catch (err) {
      const cancelled = err?.code === 'cancelled' || abort.signal.aborted
      job.pending = undefined
      job.resume = false
      if (request && job.before) {
        // A change that could not be made leaves the part as it stood.
        Object.assign(job, job.before, { before: undefined })
        job.error = cancelled ? null : `The change was not made: ${err?.message || String(err)}`
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        this.log(id, cancelled ? 'Change cancelled' : job.error, { kind: 'error' })
        return
      }
      job.status = cancelled ? 'cancelled' : 'failed'
      job.error = cancelled ? null : err?.message || String(err)
      // A cancelled run keeps its checkpoint (pipeline.js): offered to pick up, as after the app stopped, so the turns paid for are not lost.
      const cp = cancelled ? readCheckpointInfo(path.join(this.dir, id)) : null
      if (cp) job.interrupted = { kind: 'run', turns: cp.turns ?? 0, savedAt: cp.savedAt ?? null, cost: cp.usage?.cost ?? null, cancelled: true, at: new Date().toISOString() }
      job.outputs = fs.existsSync(path.join(this.dir, id, 'out')) ? fs.readdirSync(path.join(this.dir, id, 'out')) : []
      this.log(id, cancelled ? 'Cancelled' : `Failed: ${job.error}`, { kind: 'error' })
      this.syslog(`Job ${id} ${job.status}: ${job.error ?? ''}`)
    } finally {
      // Spent whether or not it worked out: the model was paid either way.
      if (runUsage) job.spent = addUsage(job.spent, runUsage)
      job.finished = new Date().toISOString()
      this.running = null
      this.#save(job)
      this.#pump()
    }
  }
}
