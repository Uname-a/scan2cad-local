// SPDX-License-Identifier: AGPL-3.0-only
// Jobs: a folder each under jobs/ (input/, out/, job.json, log.jsonl), run one
// at a time — the engine has one page — in the order they were started. A
// finished part's edits (pipeline.js runEdit) wait in the same queue.
// Listeners get every change and log line (the UI's live view).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { EDIT_SAVE, RUN_FILES, madeByRun, requireModel, runEdit, runPipeline } from './pipeline.js'
import { UNITS } from './units.js'
import { skinsOf } from '../public/places.js'
import { compose, isIdentity } from './axes.js'
import { MAX_HINTS, hintsInRun, makeHint } from './hints.js'
import { MAX_CALIPERS, calipersInRun, makeCaliper } from './caliper.js'
/** A new job's calibration: an id the settings hold, null for none; what new scans take when nothing (or one not there) is said. */
const calibrationOf = (said, held) => {
  if (said === 'none') return null
  return held?.list?.some((c) => c.id === said) ? said : held?.use || null
}

/** What a part may be for (settings pipeline.purpose); 'clean': the scan cleaned, nothing modelled (cloud/cleanjobs.js). */
export const PURPOSES = ['cad', 'print', 'inspect', 'sheet', 'clean']
import { brokenOf } from './broken.js'
import { copyPhotos } from './photos.js'
import { checkPiecePairs } from './pieces.js'
import { runClean } from './cloud/cleanjobs.js'
import { WHOLE_DIR, changedByHand, readWhole } from './cloud/wholeclean.js'
import { readState } from './cloud/clean.js'
import { pairsFromPlaces, partPieces } from './cloud/piecepairs.js'
import { boxInRun, makePrepare, prepareInRun } from './prepare.js'
import { dropParts } from './partsplit.js'
import { dropLook, lookFrame, lookTools, lookUnits } from './look.js'
import { changedFields, fieldsOf, printedFields } from './partfields.js'
import { describe } from './presets.js'
import { MARKS, MARK_POINTS, SCAN_POINTS_NOTE, keepMarks } from './marks.js'
import { writeFileAtomic } from './atomic.js'
import { MAX_VERSIONS, VERSIONS, keepVersion, listVersions, restoreVersion, stateOf } from './versions.js'
import { checkRoom } from './disk.js'
import { modelLabel, monthRefusal, monthSpend, paidModels, recordSpend } from './cost.js'
import { PROVIDERS } from './providers.js'
import { runsHere } from './llm.js'
import { keptCapture, trialOf } from './capture/capture.js'
import { BY_HAND, byHand, handReady } from './byhand.js'
import { ADDED, addRequest, addedOf, dropUnused, fitsWorse, mendedAt, notMended, pct, rebuildPlan, refusedScan } from './addscan.js'
import { checkedWords } from './inspect.js'
import { scaleOf } from './scaledcopy.js'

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
// Its stage: the step the run was at (public/cutshort.js says it).
// byhand: its scan prepared, waiting for the person to model it in Studio (byhand.js).
// paused: stopped on asking at a safe point (between the AI model's turns), its checkpoint kept to resume from.
const TERMINAL = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting', 'interrupted', 'paused', 'byhand'])

/** Two boxes ({ min, max }, mm) the same to the tenth of a millimetre the page shows them at. */
const sameBox = (a, b) => Boolean(a && b) && ['min', 'max'].every((k) => Array.isArray(a[k]) && a[k].length === 3 && a[k].every((v, i) => Math.abs(Number(v) - b[k][i]) <= 0.051))

/** The queue's order and hold, kept in the jobs folder: a queue held for the night outlasts a restart. */
const QUEUE_FILE = 'queue.json'

/**
 * When a held queue starts: "HH:MM" the next time the clock shows it (today,
 * else tomorrow), or a date and time within 30 days. Throws on anything else.
 */
export function runTime(value, now = new Date()) {
  const s = String(value ?? '').trim()
  const hm = s.match(/^(\d{1,2}):(\d{2})$/)
  let at
  if (hm) {
    const [h, m] = [Number(hm[1]), Number(hm[2])]
    if (h > 23 || m > 59) throw new Error(`Not a time of day: ${s}`)
    at = new Date(now)
    at.setHours(h, m, 0, 0)
    if (at <= now) at.setDate(at.getDate() + 1)
  } else {
    at = new Date(s)
    if (!s || Number.isNaN(at.getTime())) throw new Error(`Not a time: ${s || '(none)'}. Give HH:MM, or a date and time.`)
    if (at <= now) throw new Error('That time has passed.')
    if (at - now > 30 * 864e5) throw new Error('A time within 30 days.')
  }
  return at
}

/**
 * The start of a new job's id, "YYYYMMDD-HHMMSS", by this computer's clock: a part's files named with {date}
 * (exportnames.js reads it from the id) carry the day it was added here, not the day in UTC — added at 18:30 on
 * 30 November west of Greenwich, it was named 1 December (AUDIT-2026-11-30 V12). The list orders by job.created, not
 * by the id, so ids made before this, in UTC, sort as they did.
 */
export function jobStamp(d = new Date()) {
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
}

// ---- Clean-up of old parts' working files (AUDIT R5): the outputs (out/), job.json and log.jsonl always stay.
/** What can go, by kind; each off unless the rules say so. */
export const CLEAN_KINDS = ['transcripts', 'pictures', 'checkpoints', 'readings', 'versions', 'inputs']
/** The rules when nothing says otherwise: an old part's transcripts, pictures and checkpoints, after 30 days. */
export const CLEAN_DEFAULTS = { days: 30, transcripts: true, pictures: true, checkpoints: true, readings: false, versions: false, inputs: false }
/** A part cleaned only once it rests: finished, failed or cancelled — never one waiting, paused or cut short, whose files are still needed. */
const CLEANABLE = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled'])
/** A part with something to show for it: changed, kept and gone back to. */
const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])
const CHECKPOINT_FILES = ['checkpoint.json', 'checkpoint.bananascan', EDIT_SAVE]
/** What the parts list keeps of a check against a CAD part: set by its datums, the share the verdict goes by too. */
export const inspectBrief = (i) => ({
  reference: i.reference,
  pass: i.verdict?.pass ?? null,
  rms: i.fit?.rms ?? null,
  ...(i.datums?.set && i.datums.withinT != null ? { withinT: i.datums.withinT } : {}),
})

/** The readings the 3D view colours a part by (pipeline.js): without them the deviation view is empty. */
const READING_FILES = ['scan-points.ply', 'deviation-scan.ply', 'deviation-reference.ply', 'markers-scan.ply', 'scan-faces.bin', 'scan-datums.bin', SCAN_POINTS_NOTE, MARK_POINTS]

/** The files (paths in the job folder, with /) that the kinds asked for would take from one job. */
export function cleanableFiles(jobDir, kinds) {
  const out = new Set()
  const add = (rel) => fs.existsSync(path.join(jobDir, rel)) && out.add(rel)
  const list = (rel) => {
    try {
      return fs.readdirSync(path.join(jobDir, rel))
    } catch {
      return []
    }
  }
  // The AI model's record of the run, and the long answers it was handed in files (agent.js).
  if (kinds.transcripts) ['agent/transcript.jsonl', 'input/banana-scan-work'].forEach(add)
  // The pictures the model looked at as it worked; the part's own pictures are outputs, in out/.
  if (kinds.pictures) list('agent').filter((f) => f !== 'transcript.jsonl').forEach((f) => add(`agent/${f}`))
  if (kinds.checkpoints) CHECKPOINT_FILES.forEach(add)
  // A cleanup's mesh as its steps left it before, kept for the next change to go on from (cloud/meshplayed.js).
  if (kinds.checkpoints) list('clean').filter((f) => f.startsWith('mesh-played')).forEach((f) => add(`clean/${f}`))
  if (kinds.readings) READING_FILES.forEach(add)
  // The part as it was before each change (versions.js): the part as it stands stays.
  if (kinds.versions) add(VERSIONS)
  // The part's own cleanup of a raw capture (cloud/wholeclean.js): made again by the next run, but for one changed by hand.
  if ((kinds.checkpoints && !changedByHand(jobDir)) || kinds.inputs) add(WHOLE_DIR)
  // The scans as given: without them the part cannot be built again.
  if (kinds.inputs) list('input').filter((f) => !madeByRun(f)).forEach((f) => add(`input/${f}`))
  return [...out]
}

/**
 * Old parts' working files moved to the trash (TRASH, emptied after
 * TRASH_DAYS days): of each job in `dir` that rests (CLEANABLE) and ended
 * more than rules.days days ago, the kinds the rules name. The outputs,
 * job.json and log.jsonl stay; the job's record says what went. jobs: the
 * store's own job objects (else job.json read from each folder); skip: ids
 * not to touch (running, queued); save(job): how a changed job is written.
 * Returns { days, kinds, jobs: [{ id, name, files, bytes }], files, bytes, dryRun }.
 */
export function cleanJobs(dir, rules = {}, { now = Date.now(), dryRun = false, jobs = null, skip = new Set(), save = null } = {}) {
  const r = { ...CLEAN_DEFAULTS, ...rules }
  const days = Number(r.days)
  if (!(days >= 0)) throw new Error('Days: a number, 0 or more.')
  const kinds = CLEAN_KINDS.filter((k) => r[k] === true)
  const report = { days, kinds, jobs: [], files: 0, bytes: 0, dryRun: dryRun === true }
  if (!kinds.length) return report
  const list =
    jobs ??
    fs.readdirSync(dir).flatMap((id) => {
      try {
        return [JSON.parse(fs.readFileSync(path.join(dir, id, 'job.json'), 'utf8'))]
      } catch {
        return []
      }
    })
  const write = save ?? ((job) => writeFileAtomic(path.join(dir, job.id, 'job.json'), JSON.stringify(job, null, 2)))
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
  for (const job of list) {
    if (!job?.id || skip.has(job.id) || !CLEANABLE.has(job.status)) continue
    const ended = Date.parse(job.finished ?? job.created)
    if (!(now - ended > days * 864e5)) continue
    const jobDir = path.join(dir, job.id)
    const files = cleanableFiles(jobDir, Object.fromEntries(kinds.map((k) => [k, true])))
    if (!files.length) continue
    const bytes = files.reduce((n, rel) => n + folderBytes(path.join(jobDir, rel)), 0)
    report.jobs.push({ id: job.id, name: job.name, files: files.length, bytes })
    report.files += files.length
    report.bytes += bytes
    if (dryRun) continue
    const bin = path.join(dir, TRASH, `${job.id}~cleaned-${stamp}`)
    for (const rel of files) {
      const from = path.join(jobDir, rel)
      try {
        fs.mkdirSync(path.dirname(path.join(bin, rel)), { recursive: true })
        fs.renameSync(from, path.join(bin, rel))
      } catch {
        // A file that cannot be moved (held open): deleted.
        fs.rmSync(from, { recursive: true, force: true })
      }
    }
    if (fs.existsSync(bin)) fs.writeFileSync(path.join(bin, DELETED_AT), new Date(now).toISOString())
    // A cancelled run's checkpoint gone: nothing left to pick up from.
    if (kinds.includes('checkpoints') && job.interrupted?.kind === 'run') job.interrupted = null
    if (kinds.includes('versions')) job.versions = 0
    job.cleaned = { at: new Date(now).toISOString(), kinds, files: files.length, bytes }
    write(job)
  }
  return report
}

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
export const DELETED_AT = 'deleted-at.txt'

/** Bytes of the files in a folder, all levels down (a file: its own); 0 when it is missing. */
function folderBytes(dir) {
  let n = 0
  if (!fs.existsSync(dir)) return 0
  if (fs.statSync(dir).isFile()) return fs.statSync(dir).size
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    n += e.isDirectory() ? folderBytes(p) : e.isFile() ? fs.statSync(p).size : 0
  }
  return n
}

/**
 * A folder moved; tried again a few times over a moment where Windows refuses it (a virus scanner or the search
 * indexer holding a file lets go within moments; a file open in another program does not). Whether it moved.
 */
export function moveFolder(from, to, { tries = 5, waitMs = 150 } = {}) {
  for (let i = 1; ; i++) {
    try {
      fs.renameSync(from, to)
      return true
    } catch (err) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(err?.code)) return false
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs)
    }
  }
}

/** How often the clean-up rules are applied while the app runs, when they are on in the settings. */
const CLEAN_EVERY_MS = 24 * 3600e3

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
    /**
     * The job under way: { id, abort, request, pausing, paused } — pausing: asked to pause at the
     * next safe point; paused: stopped there (pipeline.js calls ctx.pause.now()).
     */
    this.running = null
    /** Asked before a job takes the engine: whoever has it meanwhile (live.js) lets it go. */
    this.yieldEngine = null
    /**
     * Set by the service: a reason the engine is the person's and no job may start on it (a part open in Banana Scan
     * for hand editing), or null. Held apart from the queue's pause, which a set time, the tray or the command line
     * can release (AUDIT-2026-11-30 J9). Call engineFree() when it no longer holds.
     */
    this.engineHeld = null
    /** The queue held: paused, nothing new starts; runAt: until then (ISO), when it starts by itself. */
    this.hold = { paused: false, runAt: null }
    this.holdTimer = null
    /** The app is quitting (shutDown): nothing new starts, and the job under way is cut short as by the app's stopping. */
    this.closing = false
    /** Told once nothing runs, after shutDown. */
    this.idleWaiters = []
    this.listeners = new Set()
    fs.mkdirSync(dir, { recursive: true })
    this.#purgeTrash()
    const saved = this.#readQueue()
    this.hold = saved.hold
    this.#loadAll(saved.order)
    this.#armHold()
    // The clean-up rules (settings cleanup), when they are on: a while after start, then once a day.
    this.#scheduleClean(120e3)
    this.#pump()
  }

  #readQueue() {
    try {
      const q = JSON.parse(fs.readFileSync(path.join(this.dir, QUEUE_FILE), 'utf8'))
      const runAt = typeof q.runAt === 'string' && !Number.isNaN(Date.parse(q.runAt)) ? q.runAt : null
      return { hold: { paused: q.paused === true || Boolean(runAt), runAt }, order: Array.isArray(q.order) ? q.order.map(String) : [] }
    } catch {
      return { hold: { paused: false, runAt: null }, order: [] }
    }
  }

  #loadAll(order = []) {
    const waiting = []
    for (const id of fs.readdirSync(this.dir)) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'job.json'), 'utf8'))
        // Asked to pause when the app stopped: the stop came first.
        j.pausing = undefined
        // What a press agreed to pay is for the queue it was pressed in: picked up after a restart, a paid model is
        // asked about again (#lookOver, STUDIO.md W77).
        j.agreed = undefined
        if (j.status !== 'queued' || j.before) j.asks = undefined
        // A change waiting or under way when the service stopped was not
        // made; a run under way did not finish.
        if (j.status === 'queued' && !j.before) {
          // A run waiting in the queue (not begun): back in the queue, where it was.
          waiting.push(j)
        } else if (!TERMINAL.has(j.status) && j.before) {
          // The change, kept in its words, is offered again; one under way may have written some of its files: the
          // part as it stood put back (AUDIT-2026-11-30 J1).
          const { version, ...before } = j.before
          if (j.status === 'running' && version != null) {
            try {
              restoreVersion(path.join(this.dir, id), version, { runFiles: RUN_FILES })
            } catch (e) {
              this.syslog(`Job ${id}: the files of the part as it stood could not be put back: ${e.message}`)
            }
          }
          Object.assign(j, before, { before: undefined, error: j.pending?.addScan ? 'The app stopped before the scan was added.' : 'The app stopped before the change was made.' })
          if (j.pending) j.interrupted = { kind: 'edit', request: j.pending, at: new Date().toISOString() }
          j.pending = undefined
        } else if (j.handed && !TERMINAL.has(j.status) && handReady(path.join(this.dir, id))) {
          // A part modelled by hand, cut short while it was measured: back to where Studio left it.
          Object.assign(j, { ...j.handed.was, handed: undefined, resume: false, error: 'The app stopped before the part was finished. What you made in Studio is kept: open it there and update the part again.' })
        } else if (j.status === 'running' && j.rebuild) {
          // Being built again for an added scan (addscan.js): the part as it stood, that scan in it.
          const { version } = j.rebuild
          j.rebuild = undefined
          const was = restoreVersion(path.join(this.dir, id), version, { runFiles: RUN_FILES })
          Object.assign(j, { status: was.status, stage: 'report', progress: 100, result: was.result ?? null, outputs: fs.readdirSync(path.join(this.dir, id, 'out')), resume: false, finished: new Date().toISOString(), error: 'The app stopped while the part was built again for the added scan: it is as it was, that scan in it.' })
          if (was.frame) j.frame = was.frame
        } else if (!TERMINAL.has(j.status) && j.status !== 'draft') {
          // A run with a checkpoint (pipeline.js) is offered again from it; one without starts again.
          const cp = readCheckpointInfo(path.join(this.dir, id))
          if (cp) {
            j.status = 'interrupted'
            j.interrupted = { kind: 'run', turns: cp.turns ?? 0, savedAt: cp.savedAt ?? null, cost: cp.usage?.cost ?? null, stage: j.stage ?? null }
            j.error = null
          } else {
            j.status = 'failed'
            j.error = 'The app stopped while this job ran. Retry it.'
          }
        }
        // A pick-up kept while its resume waited (start): only a job still waiting in the queue holds one.
        if (j.status !== 'queued') j.offered = undefined
        this.jobs.set(j.id, j)
      } catch {
        /* not a job folder */
      }
    }
    // A run or change the app's stopping cut short (a crash, a quit): what its model had spent by then, kept on its
    // record as it ran, is added to the part's spend and the month's now, once all parts are read (AUDIT-2026-11-30 M3).
    for (const j of this.jobs.values()) {
      if (!j.uncounted) continue
      this.#count(j)
      try {
        this.#save(j)
      } catch (err) {
        this.syslog(`Job ${j.id}: its spend could not be saved: ${err.message}`)
      }
    }
    // In the saved order; any the order does not name (it could not be written) after, oldest first.
    const rank = (j) => (order.includes(j.id) ? order.indexOf(j.id) : order.length)
    waiting.sort((a, b) => rank(a) - rank(b) || a.created.localeCompare(b.created))
    for (const j of waiting) this.queue.push({ id: j.id })
  }

  /** The queue as the page and the command line show it: held or not, until when, what runs, what waits in order. */
  queueState() {
    const order = this.queue.map((q) => q.id)
    // asks: those of the order that wait for the person's OK to a paid model; the others go on past them.
    return { paused: this.hold.paused, runAt: this.hold.runAt, running: this.running?.id ?? null, pausing: Boolean(this.running?.pausing), order, asks: order.filter((id) => this.jobs.get(id)?.asks) }
  }

  /** The queue's order and hold written (best effort: a full disk must not stop the queue), and told to listeners. */
  #saveQueue() {
    // The job taken from the queue is written first until its run begins: should the app stop before then, it waits
    // again at the next start, and where it was.
    const taken = this.running && !this.running.request && this.jobs.get(this.running.id)?.status === 'queued' ? [this.running.id] : []
    try {
      writeFileAtomic(path.join(this.dir, QUEUE_FILE), JSON.stringify({ paused: this.hold.paused, runAt: this.hold.runAt, order: [...taken, ...this.queue.filter((q) => !q.request).map((q) => q.id)] }, null, 2))
    } catch (err) {
      this.syslog(`The queue's order could not be saved: ${err.message}`)
    }
    this.#emit({ type: 'queue', queue: this.queueState() })
  }

  /** The settings were saved (settings.js onSaved): the jobs waiting are looked at again, for the models they would pay now. */
  settingsChanged() {
    this.#pump()
  }

  /**
   * The paid models a job's next run may call, or the change it waits for (request): { main, others }, by label
   * (cost.js paidModels). None for a cleanup, a check against a CAD part, a part modelled by hand, a change by numbers.
   */
  #payable(job, request = null) {
    if (request ? !request.instruction : ['clean', 'inspect'].includes(job.purpose) || job.handed) return { main: null, others: [] }
    return paidModels(this.#runSettings(job, null, request), { change: Boolean(request) })
  }

  /** The paid models a new part would call by the settings as they are, by label: what a press for a scan still to come agrees to. job: the part it is to be added to. */
  wouldPay(job = null) {
    if (job) return this.#told(job, { addScan: {} })
    const { main, others } = paidModels(this.settings)
    return main ? [main, ...others] : others
  }

  /** What a press agrees to: the paid models named beside it. A scan added may have the part built again after it. */
  #told(job, request = null) {
    const again = request?.addScan && request.addScan.rebuild !== false && job.llm?.provider !== 'none'
    const { main, others } = this.#payable(job, again ? { instruction: true } : request)
    return [main, ...others].filter(Boolean)
  }

  /** The paid models a waiting job must be given an OK for before it runs, the one that makes the part first, or null. */
  #toAsk(job, request = null) {
    const { main, others } = this.#payable(job, request)
    if (!main || job.agreed?.includes(main)) return null
    if (!request) {
      // Stopped for the axes before any model is called: going on from there is a press.
      if (!job.resume && job.checkAxes && !job.axesConfirmed) return null
      // Its model had finished when it was cut short: only checked and exported from there.
      if (job.resume && readCheckpointInfo(path.join(this.dir, job.id))?.modelled === true) return null
    }
    try {
      requireModel(this.#runSettings(job, null, request))
    } catch (err) {
      // No key to call it with: it stops before it starts, and says so.
      if (err.code === 'no-key') return null
    }
    return [main, ...others]
  }

  /**
   * The one gate for paid models (STUDIO.md W77): every waiting job that would pay a model nobody agreed to for it —
   * started by the inbox, kept across a restart, or the model changed since the press — is marked as asking (job.asks),
   * and told once. The pump passes over those; the person's OK (allow) or other settings let them go.
   */
  #lookOver() {
    let changed = false
    for (const { id, request } of this.queue) {
      const job = this.jobs.get(id)
      if (job?.status !== 'queued') continue
      const models = this.#toAsk(job, request)
      if (JSON.stringify(models) === JSON.stringify(job.asks?.models ?? null)) continue
      const first = models && !job.asks
      job.asks = models ? { models } : undefined
      changed = true
      try {
        this.#save(job)
      } catch (err) {
        this.syslog(`Job ${id}: that it waits for an OK could not be saved: ${err.message}`)
      }
      if (!first) continue
      this.#tryLog(id, `Waiting for your OK: it would use ${models.join(' and ')}, which costs money`)
      this.#emit({ type: 'asks', id, job: this.summary(job) })
    }
    if (changed) this.#emit({ type: 'queue', queue: this.queueState() })
  }

  /**
   * The person's OK for jobs that ask (#lookOver): ids, or null for all of them. route 'model': built with the paid
   * models named to the person (models, by label), refused where a job would by now pay another one; 'builtin': by the
   * built-in route, which pays nothing. Returns the jobs let go.
   */
  allow(ids = null, { route = 'model', models = [] } = {}) {
    if (!['model', 'builtin'].includes(route)) throw Object.assign(new Error('Say route: "model" or "builtin".'), { status: 400 })
    this.#lookOver()
    const asking = this.queue.filter((q) => this.jobs.get(q.id)?.asks && (!ids || ids.includes(q.id)))
    if (!asking.length) throw Object.assign(new Error(ids ? 'This part does not wait for an OK.' : 'No part waits for an OK.'), { status: 409 })
    const jobs = asking.map((q) => this.jobs.get(q.id))
    if (route === 'model') {
      const other = jobs.flatMap((j) => j.asks.models).find((m) => !models.includes(m))
      if (other) throw Object.assign(new Error(`It would use ${other}, which costs money: name it in the OK.`), { status: 409 })
      // Over the monthly limit it would be let go only to fail: it keeps its place and waits.
      const limit = Number(this.settings.get()?.llm?.maxMonthUsd) || 0
      const refused = limit > 0 && monthRefusal(this.#runSettings(jobs[0], null, asking[0].request), monthSpend(this.dir, { limit, jobs: [...this.jobs.values()] }))
      if (refused) throw Object.assign(new Error(refused), { status: 409, code: 'month-limit' })
    } else if (asking.some((q) => q.request)) throw Object.assign(new Error('A change in words is made by an AI model: give your OK, or cancel it.'), { status: 409 })
    for (const job of jobs) {
      if (route === 'model') job.agreed = job.asks.models
      else {
        // Cancelled before it starts, it is as it was, its model too.
        if (job.offered) job.offered = { llm: job.llm ?? null, ...job.offered }
        job.llm = { provider: 'none' }
        // From the start: a checkpoint holds a part half made by a model.
        job.resume = false
      }
      job.asks = undefined
      this.#save(job)
      this.#tryLog(job.id, route === 'model' ? `Your OK: ${job.agreed.join(' and ')} may be used` : 'To be built by the built-in route, which costs nothing')
    }
    this.#saveQueue()
    this.#pump()
    return jobs
  }

  /**
   * Hold or release the queue: { paused: true } holds it (the job under way
   * runs on; nothing new starts), { paused: false } releases it, { runAt }
   * holds it until then ("HH:MM" or a date and time: runTime) — "run
   * tonight". runAt null or "" drops the time.
   */
  /** The engine is no longer held for the person (engineHeld): the queue goes on if nothing else holds it. */
  engineFree() {
    this.#pump()
  }

  setQueue({ paused, runAt } = {}) {
    if (runAt !== undefined && runAt !== null && runAt !== '') this.hold = { paused: true, runAt: runTime(runAt).toISOString() }
    else if (typeof paused === 'boolean') this.hold = { paused, runAt: null }
    else if (runAt === null || runAt === '') this.hold = { paused: false, runAt: null }
    else throw new Error('Say paused: true or false, or runAt: a time (HH:MM).')
    this.syslog(this.hold.runAt ? `Queue held until ${this.hold.runAt}` : this.hold.paused ? 'Queue paused' : 'Queue resumed')
    this.#armHold()
    this.#saveQueue()
    this.#pump()
    return this.queueState()
  }

  /** A time set for the queue: checked each minute (a sleeping computer's timers run late), released when it comes. */
  #armHold() {
    clearTimeout(this.holdTimer)
    this.holdTimer = null
    if (!this.hold.runAt) return
    const wait = Date.parse(this.hold.runAt) - Date.now()
    if (wait <= 0) {
      this.hold = { paused: false, runAt: null }
      this.syslog('The queue started at its set time')
      this.#saveQueue()
      this.#pump()
      return
    }
    this.holdTimer = setTimeout(() => this.#armHold(), Math.min(wait, 60e3))
    this.holdTimer.unref?.()
  }

  /**
   * A job waiting in the queue moved: to "up", "down", "top", "bottom", or a
   * position (1 is next). A job under way is not in the queue.
   */
  move(id, to) {
    const i = this.queue.findIndex((q) => q.id === id)
    if (i < 0) throw new Error('This job is not waiting in the queue.')
    const last = this.queue.length - 1
    const where = { up: i - 1, down: i + 1, top: 0, bottom: last }[to] ?? (/^\d+$/.test(String(to)) ? Number(to) - 1 : NaN)
    if (Number.isNaN(where)) throw new Error('Move it up, down, top, bottom, or to a position (1 is next).')
    const [item] = this.queue.splice(i, 1)
    this.queue.splice(Math.max(0, Math.min(last, where)), 0, item)
    this.#saveQueue()
    return this.queueState()
  }

  /**
   * Pause the job under way at the next safe point — after the AI model's
   * turn, or before modelling begins — with its checkpoint saved there; it
   * is picked up later by resume(). A run of the built-in route pauses only
   * before it models: once begun, it finishes.
   */
  pause(id) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    const run = this.running
    if (run?.id !== id) throw new Error(job.status === 'queued' ? 'This job has not started: pause the queue to hold it, or move it down.' : 'Only a running job can be paused.')
    if (run.request) throw new Error('A change to a finished part cannot be paused: cancel it, and the part stays as it was.')
    if (run.pausing) return job
    run.pausing = true
    run.pauseAbort.abort()
    job.pausing = true
    this.#save(job)
    this.#tryLog(id, 'Pausing: the run stops at the next safe point, its checkpoint kept')
    this.#emit({ type: 'queue', queue: this.queueState() })
    return job
  }

  /** The clean-up rules applied now (cleanJobs): the settings' rules, with `rules` over them; running and queued jobs untouched. */
  cleanup(rules = {}, { dryRun = false } = {}) {
    const { enabled: _on, ...fromSettings } = this.settings?.get?.()?.cleanup ?? {}
    const given = Object.fromEntries(Object.entries(rules).filter(([k, v]) => (k === 'days' || CLEAN_KINDS.includes(k)) && v !== undefined && v !== null))
    this.#purgeTrash()
    const busy = new Set([this.running?.id, ...this.queue.map((q) => q.id)].filter(Boolean))
    return cleanJobs(this.dir, { ...fromSettings, ...given }, { dryRun, jobs: [...this.jobs.values()], skip: busy, save: (job) => this.#save(job) })
  }

  #scheduleClean(delay) {
    const t = setTimeout(() => {
      // The trash emptied of what is past its days once a day too, not only at start: an app left running for weeks
      // kept every deleted part (AUDIT-2026-11-30 J10). Whatever the clean-up rules say.
      this.#purgeTrash()
      try {
        if (this.settings?.get?.()?.cleanup?.enabled === true) {
          const r = this.cleanup()
          if (r.files) this.syslog(`Clean-up: ${r.files} working file${r.files === 1 ? '' : 's'} of ${r.jobs.length} part${r.jobs.length === 1 ? '' : 's'} older than ${r.days} days moved to the trash (${Math.round(r.bytes / 1048576)} MB)`)
        }
      } catch (err) {
        this.syslog(`Clean-up failed: ${err.message}`)
      }
      this.#scheduleClean(CLEAN_EVERY_MS)
    }, delay)
    t.unref?.()
  }

  /** A line in the job's log that may not be written (a full disk): never stops what called it. */
  #tryLog(id, msg, extra) {
    try {
      this.log(id, msg, extra)
    } catch {
      /* the log could not be written */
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

  /** dir: the job's folder, unless it was just moved (to the trash, remove()). */
  #save(job, dir = path.join(this.dir, job.id)) {
    // Whole or not at all: half a job.json would drop the job from the list on the next start.
    writeFileAtomic(path.join(dir, 'job.json'), JSON.stringify(job, null, 2))
    this.#emit({ type: 'job', job: this.summary(job) })
  }

  /**
   * A run's or change's model spend (job.uncounted: { usage, at }, kept on the record as it runs) added to the part's
   * spend and the month's (cost.js), once: spent whether or not it worked out, the model was paid either way.
   */
  #count(job) {
    const u = job.uncounted
    job.uncounted = undefined
    if (!u?.usage) return
    job.spent = addUsage(job.spent, u.usage)
    try {
      recordSpend(this.dir, { id: job.id, usage: u.usage, at: u.at && !Number.isNaN(Date.parse(u.at)) ? new Date(u.at) : new Date() }, [...this.jobs.values()])
    } catch (err) {
      this.syslog(`The spend of job ${job.id} could not be added to the month's: ${err.message}`)
    }
  }

  summary(job) {
    const { id, name, status, stage, progress, created, finished, error, description, tolerance, sprayMm, units, checkAxes, orientation, broken, scanFrame, pieces, interrupted, outputs, usage, spent, result, source, hintsChanged, prepareChanged, calipersChanged, preset, llm, againOf, purpose, versions, fields } = job
    // The hints in the axes the last run left the part in (hints.js); before any run, in the scan's own as it is looked
    // at (look.js); none where neither shows the scan.
    const frame = this.frameFor(job)
    const hints = frame ? hintsInRun(job.hints, frame) : []
    return { runUsage: job.uncounted?.usage ?? null, id, name, status, stage, progress, created, finished, error, description, fields: fields ?? {}, tolerance, sprayMm, units, checkAxes, orientation, broken: broken ?? null, photos: job.photos ?? [], refusedScan: job.refusedScan ?? null, scanFrame: scanFrame ?? null, pieces: pieces === true, piecePairs: job.piecePairs ?? null, piecesClean: job.piecesClean ?? null, piecesFor: job.piecesFor ?? null, interrupted: interrupted ?? null, pausing: job.pausing === true, canPause: this.running?.id === id && !this.running.request, handed: Boolean(job.handed), outputs, usage, spent: spent ?? null, result, source, hints, hintsChanged: Boolean(hintsChanged), canHint: Boolean(frame) && status !== BY_HAND, prepare: frame ? prepareInRun(job.prepare, frame) : null, prepareChanged: Boolean(prepareChanged), calipers: frame ? calipersInRun(job.calipers, frame) : [], calipersChanged: Boolean(calipersChanged), purpose: purpose ?? null, cleanPreset: job.cleanPreset?.name ?? null, preview: job.preview ?? null, preset: preset ?? null, llm: llm ?? null, againOf: againOf ?? null, versions: versions ?? 0, look: this.canLook(job), pictured: job.pictured ?? null, copyScale: job.copyScale ?? null, trial: trialOf(job.capture), group: job.group ?? null, pinned: job.pinned === true, ...(job.splitFrom ? { splitFrom: job.splitFrom } : {}), ...(this.partsMade(job).length ? { splitInto: this.partsMade(job) } : {}), ...(job.plan ? { plan: { id: job.plan.id, name: job.plan.name, rev: job.plan.rev, own: job.plan.own === true } } : {}), waitFor: status === 'waiting' ? (job.waitFor ?? 'axes') : null, cleanOf: job.cleanOf?.id ?? null, asks: job.asks?.models ?? null, pays: job.agreed?.length ? job.agreed : null }
  }

  /**
   * Whether a job is looked at before it runs (look.js): not started yet, or cancelled before any run showed its
   * scan. The window then shows the scan as its file has it, with what to set and one button to start.
   */
  canLook(job) {
    return Boolean(job) && !job.frame && !job.interrupted && (job.status === 'draft' || job.status === 'cancelled')
  }

  /** The scan is cleaned into a copy in millimetres before this job is modelled (pipeline.js cleanfirst). */
  cleanedFirst(job) {
    return job.purpose !== 'clean' && (job.cleanFirst === true || this.settings?.get?.()?.cleaning?.beforeRuns === true)
  }

  /**
   * The frame a job's hints, box and marks are placed in: the one its last run left the part in; before any run, the
   * scan as its file has it, once it was read for a look and can be marked there (look.js lookTools). Else null.
   */
  frameFor(job) {
    if (job.frame) return job.frame
    if (!this.canLook(job) || !job.look) return null
    const units = lookUnits(job.look, job.units).units
    return lookTools(job.look, { cleanedFirst: this.cleanedFirst(job), units, purpose: job.purpose }).mark ? lookFrame(units) : null
  }

  /**
   * A job's scan was read for a look (look.js readLook): what its tools need of the facts kept with the job, so that
   * every summary need not read them again.
   */
  setLook(id, facts) {
    const job = this.jobs.get(id)
    if (!job || !this.canLook(job)) return job ?? null
    const look = { key: facts.key, shown: Boolean(facts.shown), pieces: facts.pieces === true, far: facts.far === true, unread: facts.unread === true, unitsAuto: facts.unitsAuto ?? null, unitsFixed: facts.unitsFixed === true }
    if (JSON.stringify(job.look ?? null) === JSON.stringify(look)) return job
    job.look = look
    this.#save(job)
    return job
  }

  /**
   * What a job is to be, changed before it runs (the window's look at a scan, look.js): only what is named in patch,
   * checked as create() checks it. purpose: among the CAD ones (cad, print, sheet), for a job that is one of them.
   * cleanPreset: a cleanup's preset as it is now, or null for one cleaned by hand.
   */
  setDetails(id, patch = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!this.canLook(job)) throw Object.assign(new Error('What a part is to be is set before its first run: this one has run. Build it again, or use its tools.'), { status: 409 })
    const has = (k) => Object.hasOwn(patch, k)
    if (has('description')) job.description = String(patch.description ?? '').slice(0, 4000)
    // A check's material, which its panel asks for apart: the words it opened the description with follow it.
    if (has('material')) {
      const { description } = printedFields(job)
      job.fields = fieldsOf({ ...job.fields, material: patch.material ?? '' })
      if (!has('description')) job.description = describe({ ...job.fields, description })
    }
    job.fields = changedFields(job.fields, patch, has('description') ? job.description : undefined)
    if (has('tolerance')) job.tolerance = Number(patch.tolerance) > 0 ? Number(patch.tolerance) : null
    if (has('sprayMm')) job.sprayMm = Number(patch.sprayMm) > 0 ? Math.min(0.2, Number(patch.sprayMm)) : null
    if (has('units')) job.units = UNITS.includes(patch.units) ? patch.units : null
    if (has('checkAxes')) job.checkAxes = patch.checkAxes === true
    if (has('scanFrame')) job.scanFrame = typeof patch.scanFrame === 'boolean' ? patch.scanFrame : null
    const CAD = ['cad', 'print', 'sheet']
    if (has('purpose') && CAD.includes(patch.purpose) && (job.purpose === null || CAD.includes(job.purpose))) job.purpose = patch.purpose
    if (has('cleanPreset') && job.purpose === 'clean') {
      if (patch.cleanPreset && typeof patch.cleanPreset === 'object') job.cleanPreset = patch.cleanPreset
      else delete job.cleanPreset
    }
    this.#save(job)
    return job
  }

  /** The reference photos a job holds (photos.js, photoroutes.js), changed and kept. */
  setPhotos(id, photos) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    job.photos = photos.length ? photos : undefined
    this.#save(job)
    return job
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

  create({ name, description = '', tolerance = null, sprayMm = null, units = null, checkAxes = false, broken = null, scanFrame = null, hideNames = null, pieces = false, agent = null, route = null, purpose = null, calibration = null, cleanPreset = null, cleanFirst = false, source = 'upload', capture = null, fields = null, group = null, plan = null, measure = null, cleanOf = null }) {
    const id = `${jobStamp()}-${crypto.randomBytes(3).toString('hex')}`
    fs.mkdirSync(path.join(this.dir, id, 'input'), { recursive: true })
    fs.mkdirSync(path.join(this.dir, id, 'out'), { recursive: true })
    const job = {
      id,
      name: String(name || 'part').slice(0, 120),
      description: String(description || '').slice(0, 4000),
      // The part's own fields, for its papers and the search (partfields.js): only those filled in.
      fields: fieldsOf(fields),
      tolerance: Number(tolerance) > 0 ? Number(tolerance) : null,
      // The scanning spray's thickness, taken off the scan before measuring (0.2 mm at most).
      sprayMm: Number(sprayMm) > 0 ? Math.min(0.2, Number(sprayMm)) : null,
      // The file's units when the person chose them; null: the file's header, else mm (units.js).
      units: UNITS.includes(units) ? units : null,
      // Stop before modelling for the axes to be checked (axes.js), and the turn chosen.
      checkAxes: checkAxes === true,
      // Export in the scan's own coordinates (scanframe.js): true or false, or null for the settings' choice.
      scanFrame: typeof scanFrame === 'boolean' ? scanFrame : null,
      // Its and its files' names kept out of what the AI model reads (agent.js nameHider): true or false, or null for the settings' choice.
      hideNames: typeof hideNames === 'boolean' ? hideNames : null,
      // Its scans are pieces of one part, merged into one before modelling (pieces.js).
      pieces: pieces === true,
      // What it is for (settings pipeline.purpose): the files it leads with, and a cut outline for sheet.
      purpose: PURPOSES.includes(purpose) ? purpose : null,
      // A cleanup cleaned unattended (CLEANUP.md K38, cloud/cleanpresets.js): the preset as it was when the scan came in,
      // played by its first run; null: cleaned by hand.
      ...(purpose === 'clean' && cleanPreset && typeof cleanPreset === 'object' ? { cleanPreset } : {}),
      // Cleaned before it is modelled whatever Settings say (CAPTURE.md Y41, a scan taken whole from a scanner's program):
      // only what is not the part taken away, as cleaning.beforeRuns does (cloud/beforerun.js).
      ...(cleanFirst === true && purpose !== 'clean' ? { cleanFirst: true } : {}),
      // A cleanup opened from a part whose scan was cleaned whole (CLEANUP.md K80): { id: the part's, at: which of its
      // cleanups }. Its mesh sent back builds that part again.
      ...(cleanOf?.id && purpose === 'clean' ? { cleanOf: { id: String(cleanOf.id), at: cleanOf.at ?? null } } : {}),
      // The scanner calibration it is corrected by (calibration.js): one of the settings' by its id, 'none', or not said: the one
      // new scans take as the job is added. Kept by id, so a calibration named or applied otherwise later holds for a run again.
      calibration: calibrationOf(calibration, this.settings?.get?.()?.calibration),
      // A broken part (pipeline.js): rebuilt whole, or the missing piece alone with a fit clearance.
      broken: brokenOf(broken),
      // Modelled by the person's own AI agent over the app's MCP server (external.js), in place of the settings' model.
      ...(agent === 'external' ? { llm: { provider: 'external' } } : {}),
      // The built-in route alone, no AI model whatever Settings say (the command line's --route builtin).
      ...(agent !== 'external' && route === 'builtin' ? { llm: { provider: 'none' } } : {}),
      // By the person, in Studio, once its scan is prepared (byhand.js). A cleanup and a check against a CAD part model nothing.
      ...(agent !== 'external' && route === 'hand' && !['clean', 'inspect'].includes(purpose) ? { llm: { provider: 'hand' } } : {}),
      orientation: null,
      // Hints placed on the scan (hints.js), in the file's coordinates; the frame the last run left the part in.
      hints: [],
      // Caliper readings (caliper.js): lengths on the scan, in the file's coordinates, with what the calipers read.
      calipers: [],
      frame: null,
      status: 'draft',
      stage: null,
      progress: 0,
      created: new Date().toISOString(),
      source,
      // Where it stands in the parts' list (place, STUDIO.md W58): a part made from another is in that one's group.
      ...(group ? { group } : {}),
      // What a scan taken through a scanner add-on was made with (capture/capture.js keptCapture, CAPTURE.md Y13), for the
      // cleanup and the report.
      ...(keptCapture(capture) ? { capture: keptCapture(capture) } : {}),
      // Measured by a measuring plan (plans.js, CAPTURE.md Y49): which, at which rev, on which CAD part; and its list.
      ...(plan ? { plan, measure } : {}),
    }
    this.jobs.set(id, job)
    this.#save(job)
    return job
  }

  /** A scan that says it is a copy at another scale (scaledcopy.js) known for one, from its files as they are now. */
  noteCopy(id) {
    const job = this.jobs.get(id)
    const input = path.join(this.dir, id, 'input')
    if (!job || !fs.existsSync(input)) return
    const is = fs.readdirSync(input).map((f) => scaleOf(path.join(input, f))).find(Boolean) ?? null
    if ((job.copyScale ?? null) === is) return
    job.copyScale = is
    this.#save(job)
  }

  inputPath(id, fileName) {
    // Windows refuses a name ending in a dot or a space, and one whose stem is a device's (CON, NUL, COM1 …): the second gets a _.
    let safe = path.basename(String(fileName)).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '')
    if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(safe)) safe = `_${safe}`
    if (!safe || safe === '.' || safe === '..') throw new Error('Bad file name')
    return path.join(this.dir, id, 'input', safe)
  }

  log(id, msg, extra = {}) {
    const line = { t: new Date().toISOString(), msg, ...extra }
    fs.appendFileSync(path.join(this.dir, id, 'log.jsonl'), `${JSON.stringify(line)}\n`)
    this.#emit({ type: 'log', id, line })
  }

  readLog(id, limit = 400) {
    let lines
    try {
      lines = fs.readFileSync(path.join(this.dir, id, 'log.jsonl'), 'utf8').split('\n')
    } catch {
      return []
    }
    // A line cut short (the app stopped, the disk full) is left out, the rest stay (PLAN BUG-5).
    const out = []
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
      if (!lines[i].trim()) continue
      try {
        const line = JSON.parse(lines[i])
        if (line !== null && typeof line === 'object') out.push(line)
      } catch {
        // A half-written line.
      }
    }
    return out.reverse()
  }

  /**
   * Queue a run of the job. resume: from its checkpoint. was: what the caller changed of the job just before
   * (setAxes, rerunInUnits, setPrepare), as it stood: put back with the part when the run does not start.
   */
  /**
   * A cleanup is not run while a change to its steps is being played (cloud/cleanjobs.js sets cleanBusy): the two
   * would each write its list, and the files could come from either (AUDIT-2026-11-30 C3).
   */
  #cleanAtRest(job) {
    if (job.purpose === 'clean' && this.cleanBusy?.(job.id)) throw Object.assign(new Error('A change to its steps is being played: start it again when that is done.'), { status: 409 })
  }

  /**
   * What is open in Studio is not run from outside it: queued, it could no longer be updated from there, and the run
   * would clear a scan with no part yet from under it. Studio's own hand-over is no such run.
   */
  #notInStudio(job) {
    if (!this.inStudio?.(job.id)) return
    throw Object.assign(new Error(job.status === BY_HAND ? 'It is open in Studio: update the part or discard what was done there first.' : 'This part is open in Studio: update it or discard its changes there first.'), { status: 409, code: 'busy' })
  }

  /**
   * asked: a person asked for this run, the paid model it uses named to them before it (public/whichmodel.js); agreed:
   * the paid models agreed to for it earlier. With neither, a run that would pay a model waits for an OK (#lookOver).
   */
  start(id, { resume = false, was = {}, handed = null, asked = false, agreed = null } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') return job
    this.#cleanAtRest(job)
    try {
      if (!handed) this.#notInStudio(job)
    } catch (err) {
      Object.assign(job, was)
      throw err
    }
    const input = path.join(this.dir, id, 'input')
    if (!fs.readdirSync(input).length) throw new Error('The job has no files yet.')
    this.noteCopy(id)
    // A finished part is kept as a version before it is built again, or not built again: the run would clear it with
    // nothing to go back to (AUDIT-2026-11-30 J10). Refused, it is left as it was.
    // A cleanup keeps no versions: its list of steps has its own undo, and its outputs (millions of points) would fill the disk.
    if (!resume && job.purpose !== 'clean') {
      try {
        this.#keep(job, { must: true })
      } catch (err) {
        Object.assign(job, was)
        throw new Error(`The part as it stands could not be kept as a version, so it is not built again: ${err.message}`, { cause: err })
      }
    }
    // The model a part was built with (runAgain) was chosen for that run alone: once made, building it again follows
    // Settings as they are now, so an AI model switched off there is never paid for (public/whichmodel.js says which
    // before the press). A run not finished yet keeps its own; so do the built-in route, the person's agent and their hand.
    if (!resume && FINISHED.has(job.status) && PROVIDERS[job.llm?.provider]) {
      was = { ...was, llm: job.llm }
      job.llm = null
    }
    // A run's pick-up on offer (paused, cut short, cancelled), kept until the run begins: cancelled while it waits, or
    // refused before it starts, the checkpoint is still there and so is the offer (AUDIT-2026-11-30 J7). So is a
    // finished part queued to build again: cancelled or refused before the run begins, it is as it was, never
    // "cancelled" (AUDIT-2026-11-30 J10); its files are touched only once the run begins.
    const offered =
      job.interrupted?.kind === 'run'
        ? { status: job.status, interrupted: job.interrupted, finished: job.finished ?? null, ...was }
        : FINISHED.has(job.status) || job.status === BY_HAND
          ? { status: job.status, stage: job.stage ?? null, progress: job.progress ?? 0, finished: job.finished ?? null, result: job.result ?? null, error: job.error ?? null, interrupted: job.interrupted ?? null, ...was }
          : undefined
    Object.assign(job, { status: 'queued', stage: null, progress: 0, error: null, finished: null, result: null, interrupted: null, resume: resume === true, offered, handed: handed ?? undefined })
    // Built again for an added scan (#buildAgain): said once it is queued; a run asked for by the person is their own.
    if (!resume) job.rebuild = undefined
    job.agreed = asked ? this.#told(job) : (agreed ?? undefined)
    job.asks = undefined
    this.#save(job)
    this.queue.push({ id })
    this.#saveQueue()
    this.#pump()
    return job
  }

  /**
   * A part given to the person's own AI agent (external.js) after a run that could not call its model: run again for it,
   * from the checkpoint where one was kept (ROADMAP D10).
   */
  forAgent(id) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('The part is in the queue already.')
    if (['clean', 'inspect'].includes(job.purpose)) throw new Error('An AI agent has nothing to model here.')
    const was = { llm: job.llm ?? null }
    job.llm = { provider: 'external' }
    try {
      return this.start(id, { resume: job.interrupted?.kind === 'run', was, asked: true })
    } catch (err) {
      Object.assign(job, was)
      throw err
    }
  }

  /**
   * A part modelled by hand handed over from Studio (byhand.js): the second half of its run queued, from the session's
   * project (a file beside the job, note its note; also: others that go with it once the part is made) and what was done.
   * Not finished, it is as it was, the project kept.
   */
  finishByHand(id, { project, note, did = [], also = [] }) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status !== BY_HAND) throw new Error('This scan is not waiting to be modelled by hand.')
    const dir = path.join(this.dir, id)
    if (!handReady(dir)) throw new Error('The prepared scan is gone: prepare it again.')
    if (!fs.existsSync(path.join(dir, project))) throw new Error('What was made in Studio was not saved.')
    const was = { status: BY_HAND, stage: BY_HAND, progress: job.progress ?? 25, finished: job.finished ?? null, result: null }
    return this.start(id, { resume: true, handed: { project, note, did, was, ...(also.length ? { also } : {}) }, asked: true })
  }

  /**
   * Pick up what the app's stopping cut short: a run from its checkpoint, a
   * change made again in its own words.
   */
  resume(id) {
    const job = this.jobs.get(id)
    // Asked to pause and not yet paused: the pause called off, the run goes on.
    if (job && this.running?.id === id && this.running.pausing && !this.running.paused) {
      this.running.pausing = false
      // A pause asked again is told afresh.
      this.running.pauseAbort = new AbortController()
      job.pausing = false
      this.#save(job)
      this.#tryLog(id, 'The pause is called off: the run goes on')
      this.#emit({ type: 'queue', queue: this.queueState() })
      return job
    }
    if (!job?.interrupted) throw new Error('Nothing was cut short here.')
    if (job.interrupted.kind === 'edit') {
      const request = job.interrupted.request
      this.#notInStudio(job)
      job.interrupted = null
      return this.edit(id, request, { asked: true })
    }
    if (!readCheckpointInfo(path.join(this.dir, id))) throw new Error('Its checkpoint is gone: start it again.')
    return this.start(id, { resume: true, asked: true })
  }

  /**
   * Change a finished part: request { edits } (model.js), { instruction } (the
   * model makes a change described in words) or { revert: true }.
   * The job runs again from its project, and goes back to how it stood if
   * the change cannot be made. asked, agreed: as start() has them.
   */
  edit(id, request, { asked = false, agreed = null } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!FINISHED.has(job.status)) throw new Error('Only a finished part can be changed.')
    if (!fs.existsSync(path.join(this.dir, id, 'result.json'))) throw new Error('This job has no result to change.')
    if (!request.studio) this.#notInStudio(job)
    // Tried first, nothing is kept of the change, nor of the part.
    // A scan added (addscan.js) is refused where the part cannot be kept: nothing would bring it back.
    if (!request.preview) this.#keep(job, { must: Boolean(request.addScan) })
    // The version that holds the part as it stands: put back whole if the change fails part way (AUDIT-2026-11-30 J1).
    const now = request.preview ? null : stateOf(path.join(this.dir, id), job)
    const kept = now ? (listVersions(path.join(this.dir, id)).find((v) => v.finished === now.finished)?.n ?? null) : null
    job.before = { status: job.status, stage: job.stage, progress: job.progress, finished: job.finished, version: kept }
    // Kept with the job until it is made, so a change the app's stopping cut short can be offered again.
    job.pending = request
    job.interrupted = null
    Object.assign(job, { status: 'queued', stage: request.revert ? 'revert' : request.addScan ? 'add' : request.instruction ? 'instruction' : request.preview ? 'try' : 'edit', progress: 0, error: null })
    // A change made, or another tried, replaces what was tried before.
    job.preview = undefined
    job.agreed = asked ? this.#told(job, request) : (agreed ?? undefined)
    job.asks = undefined
    this.#save(job)
    this.queue.push({ id, request })
    this.#saveQueue()
    this.#pump()
    return job
  }

  /**
   * The part as it stands kept as a version (versions.js), before it is changed or built again. Not kept (a full disk):
   * said, and the change goes on — unless must, where the part as it stands would be gone.
   */
  #keep(job, { must = false } = {}) {
    if (!FINISHED.has(job.status)) return null
    const dir = path.join(this.dir, job.id)
    try {
      const v = keepVersion(dir, job, { runFiles: RUN_FILES, free: this.free })
      if (v) this.#tryLog(job.id, `Kept as version ${v.n}`)
      job.versions = listVersions(dir).length
      return v
    } catch (err) {
      if (must) throw err
      this.#tryLog(job.id, `The part as it stood could not be kept as a version: ${err.message}`, { kind: 'error' })
      return null
    }
  }

  /** The versions kept of a part, newest first, and the part as it stands (null with nothing finished). */
  versions(id) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    const dir = path.join(this.dir, id)
    const now = FINISHED.has(job.status) ? stateOf(dir, job) : null
    return { now, max: MAX_VERSIONS, versions: listVersions(dir).reverse().map(({ files: _files, job: _job, ...v }) => v) }
  }

  /** The part as a version had it, files and all; the part as it stands is kept as a version first. */
  toVersion(id, n) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!CLEANABLE.has(job.status)) throw new Error('Wait for the job to finish first.')
    this.#keep(job, { must: true })
    const was = restoreVersion(path.join(this.dir, id), n, { runFiles: RUN_FILES })
    Object.assign(job, { status: was.status, stage: 'report', progress: 100, error: null, interrupted: null, finished: new Date().toISOString(), result: was.result ?? null, outputs: fs.readdirSync(path.join(this.dir, id, 'out')) })
    if (was.frame) job.frame = was.frame
    for (const k of ['before', 'pending', 'preview']) job[k] = undefined
    job.versions = listVersions(path.join(this.dir, id)).length
    this.#save(job)
    // The scans added to it by then (addscan.js): a run from the start merges those.
    job.added = addedOf(path.join(this.dir, id))
    this.#save(job)
    this.log(id, `Back to version ${n}`)
    return job
  }

  /**
   * A scan added to a finished part (addscan.js, ROADMAP.md B8): its file sent to added/<id>/ first. b: { id, file,
   * units, pairs, across, shows, rebuild }. Queued as a change is; refused, cancelled or cut short, the part is as it was.
   */
  addScan(id, b, how = { asked: true }) {
    this.takesScan(id)
    const addScan = addRequest(b)
    if (!fs.existsSync(path.join(this.dir, id, ADDED, addScan.id, addScan.file))) throw Object.assign(new Error('The scan to add is not here: send it first.'), { status: 400 })
    return this.edit(id, { addScan }, how)
  }

  /** The part a scan can be added to, or the reason it cannot thrown. */
  takesScan(id) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (job.purpose === 'clean' || job.purpose === 'inspect') throw Object.assign(new Error('A scan is added to a part that was built.'), { status: 409 })
    if (!FINISHED.has(job.status)) throw Object.assign(new Error('Only a finished part takes another scan.'), { status: 409 })
    return job
  }

  /**
   * After a scan was added and shows otherwise than the part: built again there, by the AI model (a change in words) or
   * the built-in route (a run, the part as it stands kept as a version, gone back to where the run does not do).
   * agreed: the paid models named as the scan was added.
   */
  #buildAgain(job, plan, agreed) {
    const id = job.id
    try {
      if (plan.how === 'model') {
        this.edit(id, { instruction: plan.instruction, forScan: plan.scan }, { agreed })
        return
      }
      const now = stateOf(path.join(this.dir, id), job)
      this.start(id, { agreed })
      const version = listVersions(path.join(this.dir, id)).find((v) => v.finished === now?.finished)
      job.rebuild = version ? { version: version.n, scan: plan.scan } : undefined
      this.#save(job)
    } catch (err) {
      this.#tryLog(id, `Not built again: ${err.message} The part is as it was, the added scan in it.`, { kind: 'error' })
    }
  }

  /** The part as it stood before it was built again for an added scan, put back: why, told as the part's error (null: nothing wrong). */
  #putBack(job, why) {
    const { version } = job.rebuild
    job.rebuild = undefined
    try {
      const was = restoreVersion(path.join(this.dir, job.id), version, { runFiles: RUN_FILES })
      Object.assign(job, { status: was.status, stage: 'report', progress: 100, interrupted: null, offered: undefined, result: was.result ?? null, outputs: fs.readdirSync(path.join(this.dir, job.id, 'out')), error: why })
      if (was.frame) job.frame = was.frame
      return true
    } catch (e) {
      this.#tryLog(job.id, `The part as it stood could not be put back: ${e.message}. Go back to version ${version} under Versions.`, { kind: 'error' })
      return false
    }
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
    const was = { orientation: job.orientation ?? null, axesConfirmed: job.axesConfirmed, cleanConfirmed: job.cleanConfirmed }
    const o = compose(job.orientation, choice)
    job.orientation = isIdentity(o) ? null : o
    job.axesConfirmed = true
    // The scan as cleaned was in the view with them: what that cleanup (by when it was made) was unsure of is settled
    // too (CLEANUP.md K80).
    if (job.status === 'waiting' && job.waitFor === 'cleaned') job.cleanConfirmed = readWhole(path.join(this.dir, id))?.at ?? null
    return this.start(id, { was, asked: true })
  }

  /**
   * Place a hint on the scan (hints.js): input in the axes the last run left
   * the part in. It is used by the next run.
   */
  /**
   * Prepare the scan (prepare.js): a box to keep, smoothing, holes to fill, what was brushed away —
   * set in the axes the last run left the part in. preview: run again to the
   * axes check at once, so the person sees the scan as prepared before
   * anything is modelled.
   */
  setPrepare(id, input, { preview = false } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    if (preview) this.#notInStudio(job)
    const frame = this.frameFor(job)
    if (!frame) throw new Error('The scan is prepared in the 3D view: run the job first. Tick "Check the axes first" to stop before modelling, with the scan shown.')
    // Looked at before any run (look.js): the box is drawn on the scan as its file has it, and cut there.
    const looking = !job.frame
    const prepare = makePrepare(input, frame)
    if (prepare.box && looking) prepare.boxFrame = 'file'
    else if (prepare.box && job.prepare?.boxFrame === 'file' && sameBox(input.box, boxInRun(job.prepare, frame))) {
      // The box as it was drawn on the file, shown squared to this run's axes and sent back untouched: kept as drawn,
      // or the box round its turned corners, the larger, would take its place.
      prepare.box = job.prepare.box
      prepare.boxFrame = 'file'
    }
    // The brush's marks (marks.js): as they were when the page says nothing of them, none for null.
    const marks = input?.marks === undefined ? (job.prepare?.marks ?? null) : keepMarks(path.join(this.dir, id), input.marks)
    job.prepare = marks ? { ...prepare, marks } : prepare
    job.prepareChanged = true
    // Before any run there is nothing to go back to and show: kept for the run the person starts.
    if (!preview || looking) {
      this.#save(job)
      return job
    }
    // To the axes check again: prepared, aligned, and shown — nothing modelled until the person says so.
    const was = { checkAxes: job.checkAxes, axesConfirmed: job.axesConfirmed }
    job.checkAxes = true
    job.axesConfirmed = false
    return this.start(id, { was, asked: true })
  }

  addHint(id, input) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    const frame = this.frameFor(job)
    if (!frame) throw new Error('Hints go on the scan in the 3D view: run the job first. Tick "Check the axes first" to stop before modelling, with the scan shown.')
    job.hints = job.hints ?? []
    if (job.hints.length >= MAX_HINTS) throw new Error(`At most ${MAX_HINTS} hints on a part.`)
    const hint = makeHint(input, frame)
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

  /**
   * A caliper reading (caliper.js): two points in the axes the last run left the part in, with what the
   * calipers read there. The next run scales the scan to it before anything is measured.
   */
  addCaliper(id, input) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    const frame = this.frameFor(job)
    if (!frame) throw new Error('A length is measured on the scan in the 3D view: run the job first. Tick "Check the axes first" to stop before modelling, with the scan shown.')
    job.calipers = job.calipers ?? []
    if (job.calipers.length >= MAX_CALIPERS) throw new Error(`At most ${MAX_CALIPERS} caliper readings on a part.`)
    const c = makeCaliper(input, frame)
    job.calipers.push(c)
    job.calipersChanged = true
    this.#save(job)
    return c
  }

  /**
   * What is measured on a finished check changed and read again (measurerun.js Measuring): its list, the verdict now,
   * the files there are.
   */
  setMeasured(id, { measure = null, result = null, outputs = null, fields = null }) {
    const job = this.jobs.get(id)
    if (!job) return
    if (measure) job.measure = measure
    if (fields) job.fields = fields
    if (result) {
      job.status = result.status
      if (job.result?.inspect) job.result.inspect = inspectBrief(result.inspect)
    }
    if (outputs) job.outputs = outputs
    this.#save(job)
  }

  /** What the part is measured by, its list taken by the plan since (planroutes.js): the plan as it is now. */
  setPlan(id, plan) {
    const job = this.jobs.get(id)
    if (job) this.#save(Object.assign(job, { plan }))
  }

  removeCaliper(id, caliperId) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    const before = job.calipers?.length ?? 0
    job.calipers = (job.calipers ?? []).filter((c) => c.id !== caliperId)
    if (job.calipers.length === before) throw new Error('No such caliper reading')
    job.calipersChanged = true
    this.#save(job)
  }

  /** Run a job again with its file read in other units (the results' "Run again in inches"). */
  rerunInUnits(id, units) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (!UNITS.includes(units)) throw new Error(`Units are one of ${UNITS.join(', ')}.`)
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    this.#cleanAtRest(job)
    const was = { units: job.units }
    job.units = units
    return this.start(id, { was, asked: true })
  }

  /** The preset a new job's details came from (presets.js), kept for the files' naming pattern. Returns the job. */
  /** A cleanup's AI help (CLEANUP.md phase 4): its model's spend counted on the part and the month, as a run's is. */
  addSpend(id, usage) {
    const job = this.jobs.get(id)
    if (!job || !usage) return
    job.uncounted = { usage, at: new Date().toISOString() }
    this.#count(job)
    this.#save(job)
  }

  /** The scan that could not be placed on the part is not wanted: its file goes. */
  leaveScan(id, scan) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (job.refusedScan?.id !== scan) throw Object.assign(new Error('That scan is not waiting to be placed.'), { status: 404 })
    if (!FINISHED.has(job.status)) throw Object.assign(new Error('The part is being built: wait until it is done.'), { status: 409 })
    job.refusedScan = undefined
    this.#dropAdded(job)
    this.#save(job)
    return job
  }

  /** The files of added scans that neither the part nor a version of it holds: gone. */
  #dropAdded(job) {
    const dir = path.join(this.dir, job.id)
    try {
      const keep = new Set([...(job.added ?? []), ...(job.refusedScan ? [job.refusedScan] : []), ...addedOf(dir)].map((a) => a.id))
      for (const v of listVersions(dir)) for (const a of addedOf(path.join(dir, VERSIONS, String(v.n)))) keep.add(a.id)
      dropUnused(dir, keep)
    } catch (err) {
      this.syslog(`Job ${job.id}: an added scan's file could not be removed: ${err.message}`)
    }
  }

  /** A scan was added: how the part is built again where it shows otherwise, or null; said in the log. */
  #afterAdding(job, result, request) {
    let llm = false
    // A part the person had the built-in route make pays no model for this either.
    if (job.llm?.provider !== 'none') {
      const s = this.#runSettings(job, null, { instruction: true })
      try {
        requireModel(s)
        llm = s.get().pipeline?.useLlm === true && s.get().llm?.provider !== 'external'
      } catch {
        /* no model set up */
      }
    }
    const plan = rebuildPlan({ result, request: request.addScan, llm })
    if (plan.how) {
      this.log(job.id, `To be built again where the added scan shows otherwise, by ${plan.how === 'model' ? 'the AI model' : 'the built-in route'}`)
      return { ...plan, scan: request.addScan.id }
    }
    if (plan.why === 'fits') this.log(job.id, 'The part fits the added scan: nothing to build again')
    else this.log(job.id, 'The part differs from the added scan at the places listed: left as it is')
    return null
  }

  /** What an AI model working outside a run has spent so far, kept on the record: cut short, the next start counts it. */
  holdSpend(id, usage) {
    const job = this.jobs.get(id)
    if (!job) return
    job.uncounted = { usage, at: new Date().toISOString() }
    this.#save(job)
  }

  /**
   * What AI help outside a run may spend: { refused (why it may not, or null), limit ($ for the one action, the run's
   * limit and what is left of the month's; 0 for none) }.
   */
  spendRoom() {
    const s = this.settings?.get?.() ?? {}
    const run = Number(s.llm?.maxCostUsd) > 0 ? Number(s.llm.maxCostUsd) : 0
    const monthLimit = Number(s.llm?.maxMonthUsd) || 0
    if (!monthLimit) return { refused: null, limit: run }
    const month = monthSpend(this.dir, { limit: monthLimit, jobs: [...this.jobs.values()] })
    const refused = monthRefusal(this.settings, month)
    return { refused, limit: refused ? 0 : run ? Math.min(run, month.left) : month.left }
  }

  /** Pairs of points for a part scanned in pieces (pieces.js checkPiecePairs, CLEANUP.md K31): used by its next run. */
  setPiecePairs(id, pairs) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (job.status === 'queued' || job.status === 'running') throw Object.assign(new Error('It is running: wait for it to finish.'), { status: 409 })
    job.piecePairs = checkPiecePairs(pairs)
    this.#save(job)
    return job
  }

  /**
   * A part scanned in pieces placed by hand (CLEANUP.md K54): its pieces opened in a cleanup of their own, linked to
   * it, where they are placed by shape, marker dots or three points (piecesToPart brings the places back). The one
   * made before is given again while it is kept. Returns the cleanup job.
   */
  placePieces(id) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (!job.pieces) throw Object.assign(new Error('This part was not dropped as pieces of one part.'), { status: 400 })
    const made = job.piecesClean && this.jobs.get(job.piecesClean)
    if (made) return made
    const from = path.join(this.dir, id, 'input')
    const pieces = partPieces(from)
    if (pieces.length < 2) throw Object.assign(new Error('Its scans are no longer kept, or there is only one piece.'), { status: 400 })
    checkRoom(this.dir, 3 * pieces.reduce((n, f) => n + fs.statSync(f).size, 0), { what: 'a copy of its pieces', free: this.free })
    const c = this.create({ name: `${job.name} · pieces`, units: job.units, purpose: 'clean', calibration: 'none', source: job.source, group: job.group })
    c.piecesFor = { job: id, name: job.name, first: path.basename(pieces[0]) }
    try {
      for (const f of pieces) fs.copyFileSync(f, path.join(this.dir, c.id, 'input', path.basename(f)))
    } catch (err) {
      this.remove(c.id, { forever: true })
      throw new Error(`Its pieces could not be copied: ${err.message}`, { cause: err })
    }
    this.#save(c)
    job.piecesClean = c.id
    this.#save(job)
    this.log(c.id, `The pieces of ${job.name} (${id}), to be placed: ${pieces.map((f) => path.basename(f)).join(', ')}, the first ${c.piecesFor.first}`)
    return this.start(c.id, { asked: true })
  }

  /**
   * The places of a part's pieces, as its cleanup has them (placePieces), kept as the part's pairs for its next run.
   * Returns { part (its summary), pieces ([{ name, moved }]) }.
   */
  piecesToPart(cleanId) {
    const c = this.jobs.get(cleanId)
    if (!c) throw Object.assign(new Error('No such job'), { status: 404 })
    if (!c.piecesFor) throw Object.assign(new Error('This cleanup is not the pieces of a part.'), { status: 400 })
    const part = this.jobs.get(c.piecesFor.job)
    if (!part) throw Object.assign(new Error('The part these pieces are of is no longer here.'), { status: 404 })
    const state = readState(path.join(this.dir, cleanId))
    if (state.scans.length < 2) throw Object.assign(new Error('The pieces are not read yet.'), { status: 409 })
    // The run stretches the pieces' files by a calibration's scale per axis before it merges them (pipeline.js).
    const cal = this.settings?.get?.()?.calibration?.list?.find((x) => x.id === part.calibration) ?? null
    const stretch = cal?.apply === 'axes' ? cal.axes?.factors ?? null : null
    const { pairs, pieces } = pairsFromPlaces(path.join(this.dir, cleanId), state, c.piecesFor.first, { stretch })
    this.setPiecePairs(part.id, pairs)
    this.log(part.id, `Pieces placed in the cleanup ${cleanId}: ${pieces.map((p) => p.name).join(', ')}, for its next run`)
    return { part: this.summary(part), pieces }
  }

  /** The jobs a scan was taken apart into (splitInto), those still here. */
  partsMade(job) {
    return (job.splitInto ?? []).filter((id) => this.jobs.has(id))
  }

  /**
   * Parts of one scan, each made a job of its own (ROADMAP.md A9; what splits a scan by hand comes in here too, K88):
   * pieces [{ file (written already, moved into its job), min, max (its box in the scan file's units) }] in the scan
   * file's own units and coordinates; units: which those are. Each has this job's details (but its serial number, which is one part's), the hints that lie on it and
   * every caliper reading (the scan's scale is theirs all), is exported where it lay in the scan (scanframe.js), and is
   * started; all in one group. This job stays as it is, not run, and names them. Returns the parts' jobs.
   */
  splitInto(id, pieces, { units = 'mm' } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw Object.assign(new Error('No such job'), { status: 404 })
    if (!this.canLook(job)) throw Object.assign(new Error('A scan is taken apart before its first run: this one has run.'), { status: 409 })
    if (pieces.length < 1) throw Object.assign(new Error('No parts to model.'), { status: 400 })
    // Dots go: a file is named after its part up to the last one (pipeline.js safeName).
    const name = job.name.replace(/\./g, ' ').slice(0, 100)
    const group = job.group ?? job.name.slice(0, 60)
    const made = []
    try {
      pieces.forEach((p, i) => {
        const c = this.create({ name: `${name} part ${i + 1}`, description: job.description, tolerance: job.tolerance, sprayMm: job.sprayMm, units, checkAxes: job.checkAxes, scanFrame: true, hideNames: job.hideNames, purpose: job.purpose, calibration: job.calibration ?? 'none', cleanFirst: job.cleanFirst === true, source: job.source, capture: job.capture ?? null, fields: job.fields ? { ...job.fields, serial: '' } : null, group })
        made.push(c)
        const on = (h) => h.at.every((v, a) => v >= p.min[a] - 0.02 * (p.max[a] - p.min[a]) && v <= p.max[a] + 0.02 * (p.max[a] - p.min[a]))
        Object.assign(c, { preset: job.preset ?? null, hints: structuredClone((job.hints ?? []).filter(on)), calipers: structuredClone(job.calipers ?? []), prepare: job.prepare ? { ...structuredClone(job.prepare), box: null, marks: null } : null, splitFrom: { id, name: job.name, k: i + 1, of: pieces.length }, photos: copyPhotos(path.join(this.dir, id), path.join(this.dir, c.id), job.photos) })
        if (job.llm) c.llm = structuredClone(job.llm)
        fs.renameSync(p.file, this.inputPath(c.id, `${name} part ${i + 1}${path.extname(p.file)}`))
      })
    } catch (err) {
      for (const c of made) this.remove(c.id, { forever: true })
      throw err
    }
    job.group = group
    job.splitInto = made.map((c) => c.id)
    this.#save(job)
    this.log(id, `Taken apart: ${made.length === 1 ? 'one part' : `${made.length} parts`} of it modelled by itself (${job.splitInto.join(', ')})`)
    for (const c of made) {
      this.#save(c)
      this.log(c.id, `Part ${c.splitFrom.k} of ${pieces.length} in the scan ${job.name} (${id}), exported where it lay in it`)
      this.start(c.id, { asked: true })
    }
    return made
  }

  markPreset(job, name) {
    if (!job || typeof name !== 'string' || !name) return job
    job.preset = name.slice(0, 60)
    this.#save(job)
    return job
  }

  /**
   * The part built again with another model, beside this one (AUDIT F5): a new job with the same scans and
   * details, run with model { provider, model } in place of the one in Settings, or { provider: 'none' } for the
   * built-in route. The two can then be compared (compare.js).
   */
  runAgain(id, { provider, model = '' } = {}) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('No such job')
    if (job.status === 'queued' || job.status === 'running') throw new Error('Wait for the job to finish first.')
    if (provider !== 'none' && !PROVIDERS[provider]) throw new Error(`Unknown provider "${provider}".`)
    const from = path.join(this.dir, id, 'input')
    // The scans as given: not the copies a run made of them.
    const files = fs.existsSync(from) ? fs.readdirSync(from).filter((f) => !madeByRun(f) && fs.statSync(path.join(from, f)).isFile()) : []
    if (!files.length) throw new Error('Its scans are no longer kept (cleaned up): drop the scan again to build it with another model.')
    checkRoom(this.dir, 2 * folderBytes(from), { what: 'a copy of its scans', free: this.free })
    const again = this.create({ name: job.name, description: job.description, tolerance: job.tolerance, sprayMm: job.sprayMm, units: job.units, broken: job.broken, scanFrame: job.scanFrame, pieces: job.pieces, purpose: job.purpose, calibration: job.calibration ?? 'none', cleanFirst: job.cleanFirst === true, source: job.source, capture: job.capture ?? null, fields: job.fields ?? null, group: job.group })
    Object.assign(again, { preset: job.preset ?? null, hideNames: job.hideNames ?? null, orientation: job.orientation, hints: structuredClone(job.hints ?? []), calipers: structuredClone(job.calipers ?? []), prepare: job.prepare?.marks ? { box: null, smooth: 'none', fillHolesMm: null, marks: structuredClone(job.prepare.marks) } : null, llm: provider === 'none' ? { provider: 'none' } : { provider, model: String(model ?? '').trim().slice(0, 200) }, againOf: id, photos: copyPhotos(path.join(this.dir, id), path.join(this.dir, again.id), job.photos) })
    try {
      for (const f of files) fs.copyFileSync(path.join(from, f), path.join(this.dir, again.id, 'input', f))
      if (again.prepare?.marks) fs.copyFileSync(path.join(this.dir, id, MARKS), path.join(this.dir, again.id, MARKS))
      // Its cleanup too (CLEANUP.md K80), as the person left it: known by its scans' own times.
      if (readWhole(path.join(this.dir, id))) {
        for (const f of files) {
          const st = fs.statSync(path.join(from, f))
          fs.utimesSync(path.join(this.dir, again.id, 'input', f), st.atime, st.mtime)
        }
        fs.cpSync(path.join(this.dir, id, WHOLE_DIR), path.join(this.dir, again.id, WHOLE_DIR), { recursive: true, preserveTimestamps: true })
        again.cleanConfirmed = job.cleanConfirmed ?? null
      }
    } catch (err) {
      this.remove(again.id, { forever: true })
      throw new Error(`Its scans could not be copied: ${err.message}`, { cause: err })
    }
    this.#save(again)
    this.log(again.id, `Built again from ${job.name} (${id}) with ${provider === 'none' ? 'the built-in route' : `${PROVIDERS[provider].label} · ${again.llm.model || PROVIDERS[provider].defaultModel || 'its model'}`}`)
    return this.start(again.id, { asked: true })
  }

  /**
   * The settings a run sees: a model of its own (runAgain) in place of Settings', and the spend limit per run
   * held to what the month has left (cost.js). Everything else, keys too, as set. request: the change it makes, if one.
   * agreed: the paid models this run may call, by label; one switched to while it runs is not among them, and it goes on
   * with the model it began with, without a second opinion or fallback nobody agreed to.
   */
  #runSettings(job, monthLeft, request = null, agreed = null) {
    // A change in words is made by the model in Settings, whatever the part was built with: never refused for the "no
    // model" it was built with (AUDIT-2026-11-30 J8), and never by a model other than the one named beside the button.
    const own = request?.instruction ? null : (job.llm ?? null)
    if (!own && monthLeft == null && !agreed) return this.settings
    const base = this.settings ?? {}
    const away = ({ provider, model }) => PROVIDERS[provider] && !runsHere(base, provider, model)
    let began = null
    const get = () => {
      const d = base.get?.() ?? {}
      const llm = { ...d.llm }
      const pipeline = { ...d.pipeline }
      if (own?.provider === 'none' || own?.provider === 'hand') pipeline.useLlm = false
      else if (own) {
        Object.assign(llm, { provider: own.provider, model: own.model ?? '' })
        pipeline.useLlm = true
      }
      const out = { ...d, llm, pipeline }
      if (agreed) {
        const { main } = paidModels({ get: () => out, baseUrlFor: (p) => base.baseUrlFor?.(p) })
        if (began && main && !agreed.includes(main)) {
          Object.assign(llm, began.llm)
          pipeline.useLlm = began.useLlm
        }
        for (const k of ['reviewer', 'fallback']) if (d[k]?.enabled && away(d[k]) && !agreed.includes(modelLabel(d[k].provider, d[k].model))) out[k] = { ...d[k], enabled: false }
      }
      // Nothing left of the month (a run let through because its first model runs here): no paid second opinion or
      // fallback is asked, and the limit is never 0, which the agent reads as no limit (AUDIT-2026-11-30 M2).
      if (monthLeft != null && monthLeft <= 0) {
        llm.maxCostUsd = 0.000001
        if (d.reviewer?.enabled && !runsHere(base, d.reviewer.provider, d.reviewer.model)) out.reviewer = { ...d.reviewer, enabled: false }
        if (d.fallback?.enabled && !runsHere(base, d.fallback.provider, d.fallback.model)) out.fallback = { ...d.fallback, enabled: false }
      } else if (monthLeft != null) {
        // Both kept beside the limit they make: a run picked up from its checkpoint takes the cut-short run's spend off
        // its own limit, not off the month's, which counted it already (pipeline.js resumedCostLimit, AUDIT-2026-11-30 M5).
        llm.runLimitUsd = Number(llm.maxCostUsd) > 0 ? Number(llm.maxCostUsd) : 0
        llm.monthLeftUsd = monthLeft
        llm.maxCostUsd = Number(llm.maxCostUsd) > 0 ? Math.min(llm.maxCostUsd, monthLeft) : monthLeft
      }
      return out
    }
    // What it began with, read now, before anything can be switched.
    if (agreed) began = (({ llm: { provider, model, vision, contextTokens }, pipeline }) => ({ llm: { provider, model, vision, contextTokens }, useLlm: pipeline.useLlm }))(get())
    return new Proxy(base, {
      get: (t, k) => (k === 'get' ? get : typeof t[k] === 'function' ? t[k].bind(t) : t[k]),
    })
  }

  /** dir: where the job's folder is now, when it was just moved (remove()). */
  cancel(id, { dir } = {}) {
    const job = this.jobs.get(id)
    if (!job) return
    const editing = this.queue.some((q) => q.id === id && q.request)
    const queued = this.queue.length
    this.queue = this.queue.filter((q) => q.id !== id)
    if (this.queue.length !== queued) this.#saveQueue()
    if (this.running?.id !== id) job.asks = job.agreed = undefined
    if (this.running?.id === id) this.running.abort.abort()
    else if (editing && job.before) {
      // An edit not started: the part stays as it was.
      const { version: _version, ...before } = job.before
      Object.assign(job, before, { before: undefined })
      this.#save(job, dir)
    } else if (job.status === 'queued' && job.offered) {
      // A pick-up cancelled before it started: offered again as it was, its checkpoint untouched (AUDIT-2026-11-30 J7).
      Object.assign(job, { ...job.offered, offered: undefined, resume: false, handed: undefined })
      this.#save(job, dir)
    } else if (!TERMINAL.has(job.status)) {
      job.status = 'cancelled'
      this.#save(job, dir)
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
   * A cleanup's result as its steps changed it (cloud/cleanjobs.js): how many points are kept and how many steps are
   * on, and its files. A finished cleanup only; the page hears of it as of any change to the job.
   */
  cleanChanged(id, { kept, steps, scans, points }) {
    const job = this.jobs.get(id)
    if (!job?.result?.clean || !FINISHED.has(job.status)) return null
    job.result = { ...job.result, clean: { ...job.result.clean, kept, steps, ...(scans ? { scans, points } : {}) } }
    job.outputs = fs.existsSync(path.join(this.dir, id, 'out')) ? fs.readdirSync(path.join(this.dir, id, 'out')) : []
    this.#save(job)
    return job
  }

  /**
   * Where parts stand in the list (STUDIO.md W58), kept with each one's record; their folders stay where they are.
   * group: a name of 60 characters at most, '' or null for out of any, written as the group of that name already is;
   * pinned: at the list's top. Only what is given changes. Returns the parts' summaries.
   */
  place(ids, { group, pinned } = {}) {
    if (group === undefined && pinned === undefined) throw new Error('Say a group, or pinned.')
    if (group !== undefined && group !== null && typeof group !== 'string') throw new Error('A group is a name.')
    if (pinned !== undefined && typeof pinned !== 'boolean') throw new Error('pinned: true or false.')
    let name = String(group ?? '').replace(/[\x00-\x1f\s]+/g, ' ').trim().slice(0, 60).trim()
    if (name) name = [...this.jobs.values()].find((j) => j.group?.toLowerCase() === name.toLowerCase() && !ids.includes(j.id))?.group ?? name
    const jobs = ids.map((id) => this.jobs.get(id)).filter(Boolean)
    for (const job of jobs) {
      if (group !== undefined) {
        if (name) job.group = name
        else delete job.group
      }
      if (pinned === true) job.pinned = true
      else if (pinned === false) delete job.pinned
      // Told once for them all: a message a part would have the page draw its list anew for each.
      writeFileAtomic(path.join(this.dir, job.id, 'job.json'), JSON.stringify(job, null, 2))
    }
    if (jobs.length) this.#emit({ type: 'placed', ids: jobs.map((j) => j.id) })
    return jobs.map((j) => this.summary(j))
  }

  /** A cleanup's picture for the list was made again after a change (listpicture.js): the page is told, to load the new one. */
  pictured(id) {
    const job = this.jobs.get(id)
    if (!job) return
    job.pictured = new Date().toISOString()
    this.#save(job)
  }

  /**
   * Delete a job: its folder moved into the trash (jobs/.trash), where
   * restore() can bring it back, and gone for good after TRASH_DAYS days.
   * forever: gone at once (an upload that broke off: nothing worth keeping).
   */
  remove(id, { forever = false } = {}) {
    // Refused before anything is done: a running job is cancelled by Cancel, never as a side effect of a refused delete.
    if (this.running?.id === id) throw Object.assign(new Error('This job is running: cancel it first, then delete it.'), { code: 'busy' })
    const from = path.join(this.dir, id)
    const to = path.join(this.dir, TRASH, id)
    let moved = false
    if (!forever && fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.rmSync(to, { recursive: true, force: true })
      // Windows will not move a folder with a file open in another program: tried again for a moment, then refused with
      // the part left as it is. Deleted for good in the trash's place, Undo could not bring it back (AUDIT-2026-11-30 J3).
      moved = moveFolder(from, to)
      if (!moved) throw Object.assign(new Error('A file of this part is open in another program: close it there, then delete the part again.'), { code: 'busy' })
    }
    // Out of the queue, its record written where its folder now is.
    try {
      this.cancel(id, { dir: moved ? to : from })
    } catch (err) {
      this.syslog(`Job ${id}: its record could not be written as it was deleted: ${err.message}`)
    }
    this.jobs.delete(id)
    if (moved) {
      try {
        fs.writeFileSync(path.join(to, DELETED_AT), new Date().toISOString())
      } catch {
        /* dated by the folder's own time when the trash is emptied */
      }
    } else fs.rmSync(from, { recursive: true, force: true })
    this.#emit({ type: 'removed', id })
    // What else in the trash is past its days goes now (AUDIT-2026-11-30 J10); never the part just put there.
    this.#purgeTrash(id)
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

  /**
   * The trash emptied of jobs deleted more than TRASH_DAYS days ago: at start, once a day (#scheduleClean) and at each
   * delete. A folder that cannot go now (a file of it open elsewhere) is left for the next time; never throws.
   * spare: a job just deleted, left whatever its folder's dates say.
   */
  #purgeTrash(spare = null) {
    const bin = path.join(this.dir, TRASH)
    let ids
    try {
      ids = fs.readdirSync(bin)
    } catch {
      return
    }
    const before = Date.now() - TRASH_DAYS * 864e5
    let gone = 0
    for (const id of ids) {
      if (id === spare) continue
      const folder = path.join(bin, id)
      try {
        let at
        try {
          at = Date.parse(fs.readFileSync(path.join(folder, DELETED_AT), 'utf8'))
        } catch {
          at = fs.statSync(folder).mtimeMs
        }
        // One a delete for good did not get to the end of (forgood.js) goes on going.
        if (!(at > before) || id.endsWith('~going')) {
          fs.rmSync(folder, { recursive: true, force: true })
          gone++
        }
      } catch (err) {
        this.syslog(`The trash: ${id} could not be emptied yet: ${err.message}`)
      }
    }
    if (gone) this.onPurged?.()
  }

  /**
   * The app is quitting (a hook for AUDIT-2026-11-30 J4): nothing new starts, and the job under way is stopped as the
   * app's stopping stops it — a run cut short, offered to pick up from its checkpoint (pipeline.js keeps it on an
   * abort); a change put back as the part stood and offered again in its words — never recorded as failed or
   * cancelled. Resolves once nothing runs; the engine may then be stopped.
   */
  shutDown() {
    this.closing = true
    clearTimeout(this.holdTimer)
    if (!this.running) return Promise.resolve()
    this.running.abort.abort()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  async #pump() {
    if (this.closing) {
      if (!this.running) for (const tell of this.idleWaiters.splice(0)) tell()
      return
    }
    this.#lookOver()
    if (this.running || this.hold.paused || this.engineHeld?.()) return
    // The first that asks nothing: one that waits for an OK keeps its place, and those behind it go on.
    const next = this.queue.findIndex((q) => !this.jobs.get(q.id)?.asks)
    if (next < 0) return
    const [{ id, request }] = this.queue.splice(next, 1)
    const job = this.jobs.get(id)
    // The paid models this run may call, and its settings held to them from now on.
    const agreed = job?.agreed ?? []
    if (!job || job.status !== 'queued') {
      this.#saveQueue()
      return this.#pump()
    }
    const abort = new AbortController()
    // pauseAbort: fired when a pause is asked, ending a wait to try a model call again (llm.js, AUDIT-2026-11-30 L6).
    const run = { id, abort, request: Boolean(request), pausing: false, paused: false, pauseAbort: new AbortController() }
    // Running before the queue says it is shorter: an engine update waiting for an idle queue must not see one now
    // and switch engines under this job (AUDIT-2026-11-30 J2).
    this.running = run
    this.#saveQueue()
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
        else if (e.subtype === 'image') this.log(id, '(picture)', { kind: 'image', ...(e.file ? { file: e.file } : {}) })
        this.#emit({ type: 'event', id, event: e })
        if (e.usage) {
          job.usage = e.usage
          runUsage = e.usage
          // Kept on the record until it is counted as the run ends: cut short by a crash or a quit, it is counted at
          // the next start (AUDIT-2026-11-30 M3).
          job.uncounted = { usage: e.usage, at: new Date().toISOString() }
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
      // Pausing (pause()): pipeline.js asks at each safe point, and stops the run there once its checkpoint is saved.
      pause: request
        ? null
        : {
            requested: () => run.pausing && !abort.signal.aborted,
            /** Fired when a pause is asked: a failed model call waiting to be tried again stops waiting (agent.js). */
            get signal() {
              return run.pauseAbort.signal
            },
            now: () => {
              run.paused = true
              abort.abort()
            },
          },
    }
    // The files of the part as it stood before this change, put back for it to be made again (pipeline.js runEdit).
    const version = request ? job.before?.version : null
    if (version != null) ctx.asItStood = () => restoreVersion(path.join(this.dir, id), version, { runFiles: RUN_FILES })
    // A change tried first finishes nothing: the part keeps the time it was last made.
    let tried = false
    // Handed to the pipeline: before then nothing of the part, nor its checkpoint, was touched.
    let begun = false
    // Stopped before it began, left as it stood: it keeps the time it was last made.
    let untouched = false
    // How it ended, told once as a 'finished' event (below): 'made', 'waiting', 'failed', 'cancelled', 'paused' or
    // 'stopped' (the app quitting); none for a change only tried.
    let outcome = null
    // The change asked, kept to offer again should the app's quitting cut it short.
    const asked = job.pending
    // Once a scan was added: how the part is built again where it shows otherwise (#buildAgain).
    let again = null
    try {
      if (this.yieldEngine) await this.yieldEngine(id)
      // The monthly limit (cost.js): a run that would pay a model does not start once the month's spend reaches it.
      if (!request || request.instruction) {
        const { others } = this.#payable(job, request)
        const left = others.filter((m) => !agreed.includes(m))
        if (left.length) this.log(id, `Left out of this run: ${left.join(' and ')}, which costs money and was not named when it was started`)
        const limit = Number(this.settings.get()?.llm?.maxMonthUsd) || 0
        if (limit > 0) {
          const runSettings = this.#runSettings(job, null, request)
          const month = monthSpend(this.dir, { limit, jobs: [...this.jobs.values()] })
          const refused = monthRefusal(runSettings, month)
          if (refused) throw Object.assign(new Error(refused), { code: 'month-limit' })
          ctx.settings = this.#runSettings(job, month.left, request, agreed)
        } else ctx.settings = this.#runSettings(job, null, request, agreed)
      }
      job.status = 'running'
      // What was read of the scan to look at it before any run (look.js) goes: the run writes its own points to show.
      if (job.look) {
        job.look = undefined
        dropLook(path.join(this.dir, id))
        dropParts(path.join(this.dir, id))
      }
      this.#save(job)
      // Room on the disk first: a run writes its outputs and a checkpoint holding the scan, about twice its inputs —
      // refused plainly now rather than failing part way with a full disk.
      checkRoom(this.dir, 2 * (folderBytes(path.join(this.dir, id, 'input')) + folderBytes(path.join(this.dir, id, ADDED))), { what: 'this run', free: this.free })
      const calibration = this.settings?.get?.()?.calibration?.list?.find((c) => c.id === job.calibration) ?? null
      const spec = { id, dir: path.join(this.dir, id), name: job.name, description: job.description, fields: job.fields ?? {}, tolerance: job.tolerance, sprayMm: job.sprayMm, units: job.units, orientation: job.orientation, checkAxes: job.checkAxes, axesConfirmed: job.axesConfirmed, hints: job.hints ?? [], calipers: job.calipers ?? [], frame: job.frame, broken: job.broken ?? null, photos: job.photos ?? [], prepare: job.prepare ?? null, scanFrame: job.scanFrame ?? null, hideNames: job.hideNames ?? null, pieces: job.pieces === true, piecePairs: job.piecePairs ?? null, purpose: job.purpose ?? null, copyScale: job.copyScale ?? null, cleanPreset: job.cleanPreset ?? null, cleanFirst: job.cleanFirst === true, capture: job.capture ?? null, source: job.source ?? null, calibration, calibrationMissing: Boolean(job.calibration) && !calibration, resume: job.resume === true, byHand: byHand(job) && !job.handed, handed: job.handed ?? null, measure: job.measure ?? null, plan: job.plan ?? null, added: job.added ?? [], cleanConfirmed: job.cleanConfirmed ?? null }
      // The pause handle (pipeline.js modelAndFinish) rides on the spec unlisted, so the spec stays plain data to copy or save.
      Object.defineProperty(spec, 'pause', { value: ctx.pause, enumerable: false })
      // A run picked up from its checkpoint goes on with the hints, caliper readings and preparation it began with:
      // those changed since (added while it was paused) are not used by it, said in its log and report, and still
      // marked changed for a run from the start (pipeline.js, AUDIT-2026-11-30 J10).
      if (!request && job.resume) spec.changedSince = [job.hintsChanged && 'hints', job.calipersChanged && 'calipers', job.prepareChanged && 'prepare'].filter(Boolean)
      // Cancelled while it waited for the engine: stopped before anything is touched.
      if (abort.signal.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
      begun = true
      job.offered = undefined
      // A run from the start takes the hints as they are now; a change made later keeps the part's run as it was.
      if (!request && !job.resume) job.hintsChanged = job.prepareChanged = job.calipersChanged = false
      const result = request ? await this.runners.edit(spec, request, ctx) : job.purpose === 'clean' ? await (this.runners.clean ?? runClean)(spec, ctx) : await this.runners.run(spec, ctx)
      const stood = job.before
      job.before = undefined
      job.pending = undefined
      job.resume = false
      if (result.frame) job.frame = result.frame
      // Marks of another scan than this one (marks.js): not used, and gone.
      if (result.marksDropped && job.prepare?.marks) {
        delete job.prepare.marks
        keepMarks(path.join(this.dir, id), null)
      }
      if (result.status === 'preview') {
        // A change tried first (pipeline.js runEdit): the part as it was, the change's effect kept beside it.
        Object.assign(job, stood, { preview: result.preview })
        tried = true
        this.log(id, result.preview.after ? `Tried: ${result.preview.before?.withinT ?? '?'} % → ${result.preview.after.withinT} % within ±${result.preview.T} mm` : result.preview.broken ? 'Tried: the change breaks a feature' : 'Tried: the change leaves no closed solid')
        return
      }
      if (result.status === 'waiting') {
        // Stopped before modelling: the queue goes on while the person looks. For its axes, or for what the cleanup of a
        // raw capture is unsure of (CLEANUP.md K80).
        Object.assign(job, { status: 'waiting', stage: 'axes', progress: 25, result: null, waitFor: result.waitFor ?? 'axes' })
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        this.log(id, job.waitFor === 'cleaned' ? 'Waiting: the cleanup is unsure of a place' : 'Waiting for the axes to be checked')
        outcome = 'waiting'
        return
      }
      if (result.status === BY_HAND) {
        // Prepared, and the person's to model (byhand.js): the queue goes on until Studio hands the part back.
        Object.assign(job, { status: BY_HAND, stage: BY_HAND, progress: 25, result: null })
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        this.log(id, 'Waiting to be modelled in Studio')
        outcome = BY_HAND
        return
      }
      job.handed = undefined
      job.status = result.status
      outcome = 'made'
      if (result.clean) {
        // A cleanup (cloud/cleanjobs.js): what was read and kept, no fit to a model.
        job.result = { clean: result.clean, withinT: null, T: null }
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        job.progress = 100
        return
      }
      job.result = {
        withinT: result.review?.withinT ?? null,
        T: result.tolerance?.T ?? null,
        // Judged at the model's own looser T (looser.js), where it counted.
        judged: result.judgedAt ? { T: result.judgedAt.T, withinT: result.judgedAt.withinT } : null,
        route: result.route,
        manifold: result.stl?.manifold ?? null,
        // What keeps a good share from being a good match (the page's grade, AUDIT-2026-11-30 V2).
        anglesOff: result.angles?.off ?? 0,
        skins: skinsOf(result.fins).length,
        hollows: (result.bodyCheck ?? []).reduce((n, b) => n + (Number(b.voids) || 0), 0),
        warnings: result.warnings.length,
        inferred: result.agent?.finish?.inferred?.length ?? 0,
        // The scale the calipers set (caliper.js), for the Measure tool to say.
        scaled: result.scaled ? { factor: result.scaled.factor, pct: result.scaled.pct } : null,
        // The scanner calibration it was corrected by (calibration.js).
        calibration: result.calibration ?? null,
        // The last scan added to it (addscan.js), and where it showed otherwise.
        added: result.addedScans?.length ? { file: result.addedScans.at(-1).file, count: result.addedScans.length, places: result.addedScans.at(-1).places?.length ?? 0, rebuilt: result.addedScans.at(-1).rebuilt === true } : null,
        // Checked against a CAD part (inspect.js): the STEP's name and the verdict.
        inspect: result.inspect ? inspectBrief(result.inspect) : null,
      }
      // What was measured on it (measurerun.js), a CSV's points among it: kept for the window and the next run.
      if (result.measure) job.measure = result.measure
      job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
      job.progress = 100
      if (request) {
        job.added = result.addedScans?.length ? result.addedScans : undefined
        if (request.addScan) {
          job.refusedScan = undefined
          again = this.#afterAdding(job, result, request)
          // Files sent before it and never added.
          this.#dropAdded(job)
        }
        if (request.forScan && stood?.version != null) {
          const m = mendedAt(path.join(this.dir, id), path.join(this.dir, id, VERSIONS, String(stood.version)))
          if (!m.mended) {
            notMended(path.join(this.dir, id), result)
            job.added = result.addedScans
            job.result.added.rebuilt = false
            this.log(id, `Where the added scan shows otherwise the part is not mended: ${pct(m.now)} of it within tolerance there, ${pct(m.was)} before`, { kind: 'error' })
          }
        }
      } else if (job.rebuild) {
        // Built again for an added scan by the built-in route: kept only where it was mended there, and fits no worse.
        const was = listVersions(path.join(this.dir, id)).find((v) => v.n === job.rebuild.version)
        const m = was && mendedAt(path.join(this.dir, id), path.join(this.dir, id, VERSIONS, String(was.n)))
        if (was && (!m.mended || fitsWorse(job.result, was))) {
          const how = m.mended ? `fits worse (${job.result.withinT ?? '?'} % within ±${job.result.T} mm, ${was.withinT ?? '?'} % within ±${was.T} mm before)` : `is not mended where the added scan shows otherwise (${pct(m.now)} of it within tolerance there, ${pct(m.was)} before)`
          const said = `Built again by the built-in route, the part ${how}: it stays as it was, the added scan in it. Change it there by hand, or in words with an AI model.`
          if (this.#putBack(job, said)) {
            this.log(id, said)
            return
          }
        }
        job.rebuild = undefined
      }
      if (run.pausing) this.log(id, 'It finished before it reached a point to pause at')
      this.log(id, `Finished: ${job.result.inspect ? checkedWords(result.inspect.verdict) : result.status === 'done' ? 'met' : result.status === 'target_reached' ? 'target reached, verdict open' : result.status === 'changed' ? 'changed as asked' : 'not done'} — ${job.result.withinT ?? '?'} % within ±${job.result.T} mm${job.result.judged ? `, judged at the model's ±${job.result.judged.T} mm: ${job.result.judged.withinT ?? '?'} %` : ''}`)
    } catch (err) {
      const cancelled = err?.code === 'cancelled' || abort.signal.aborted
      // Stopped by the app quitting (shutDown), not by the person: cut short, as the next start would find it.
      const stopped = cancelled && this.closing
      const resuming = job.resume === true
      job.pending = undefined
      job.resume = false
      outcome = stopped ? 'stopped' : cancelled ? 'cancelled' : 'failed'
      if (request && job.before) {
        // A change that could not be made leaves the part as it stood: its files too, which an export cut short
        // or failing part way had already replaced (AUDIT-2026-11-30 J1).
        const { version, ...before } = job.before
        if (version != null) {
          try {
            restoreVersion(path.join(this.dir, id), version, { runFiles: RUN_FILES })
          } catch (e) {
            this.#tryLog(id, `The files of the part as it stood could not be put back: ${e.message}. Go back to version ${version} under Versions.`, { kind: 'error' })
          }
        }
        Object.assign(job, before, { before: undefined })
        job.error = stopped ? (request.addScan ? 'The app stopped before the scan was added.' : 'The app stopped before the change was made.') : cancelled ? null : `${request.addScan ? 'The scan was not added' : 'The change was not made'}: ${err?.message || String(err)}`
        // Cut short by the app quitting: offered again in its words, as after any stop of the app.
        if (stopped && asked) job.interrupted = { kind: 'edit', request: asked, at: new Date().toISOString() }
        job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        this.#tryLog(id, stopped ? job.error : cancelled ? 'Change cancelled' : job.error, { kind: 'error' })
        // The file of a scan not added goes, but one offered again as the app quits, and one that could not be placed:
        // that can be placed by hand (addscan.js refusedScan), until another is sent or it is left out.
        if (request.addScan && !job.interrupted) {
          const waiting = job.refusedScan
          const same = waiting?.id === request.addScan.id
          const refused = refusedScan(request.addScan, err)
          // Points picked badly say nothing of the way it slides: what calipers read there still places it.
          if (refused && same) refused.along ??= waiting.along
          job.refusedScan = refused ?? (cancelled || same ? waiting : undefined)
          this.#dropAdded(job)
        }
        return
      }
      if (job.rebuild && begun) {
        // Being built again for an added scan: the part as it stood, the added scan in it, never a failed one.
        const paused = cancelled && run.paused && Boolean(readCheckpointInfo(path.join(this.dir, id)))
        const why = stopped ? 'The app stopped while the part was built again for the added scan: it is as it was, that scan in it.' : cancelled ? null : `The part could not be built again for the added scan (${err?.message || String(err)}): it is as it was, that scan in it.`
        if (!paused && this.#putBack(job, why)) {
          this.#tryLog(id, why ?? 'Cancelled: the part is as it was, the added scan in it', { kind: 'error' })
          return
        }
      }
      if (job.handed && handReady(path.join(this.dir, id))) {
        // A part modelled by hand that did not come to its end: back to Studio's, what was drawn there kept. Not begun
        // as the app quits, it waits in the queue at the next start.
        // The engine's page lost under it: said without the tool it was at, or a run's checkpoint, which this has not.
        const why = err?.code === 'page_lost' ? 'The engine stopped while it was being finished. Update the part again.' : err?.message || String(err)
        untouched = true
        if (stopped && !begun) Object.assign(job, { status: 'queued', error: null, resume: true })
        else {
          Object.assign(job, { ...job.handed.was, handed: undefined, offered: undefined, error: stopped ? 'The app stopped before the part was finished. What you made in Studio is kept: open it there and update the part again.' : cancelled ? null : `The part was not made: ${why}` })
          job.outputs = fs.readdirSync(path.join(this.dir, id, 'out'))
        }
        this.#tryLog(id, cancelled && !stopped ? 'Cancelled. What was made in Studio is kept.' : (job.error ?? 'Not started: the app is quitting'), { kind: 'error' })
        return
      }
      job.handed = undefined
      // Stopped before it began (the monthly limit, no room on the disk, cancelled as it waited for the engine): nothing
      // touched its checkpoint, so the pick-up it was offered stands, with why it did not start (AUDIT-2026-11-30 J7).
      // A finished part queued to build again, likewise: as it was, files and all (AUDIT-2026-11-30 J10).
      const pickUp = job.offered?.interrupted?.kind === 'run'
      if (!begun && job.offered && (!pickUp || readCheckpointInfo(path.join(this.dir, id)))) {
        // The app quitting: it waits in the queue at the next start as the others do, still to go on from its checkpoint.
        if (stopped) {
          Object.assign(job, { status: 'queued', error: null, resume: resuming })
          untouched = true
          this.#tryLog(id, 'Not started: the app is quitting', { kind: 'error' })
          return
        }
        Object.assign(job, job.offered, { offered: undefined, rebuild: undefined, error: cancelled ? null : err?.message || String(err) })
        untouched = true
        const kept = pickUp ? 'Its checkpoint is still kept.' : 'The part is as it was.'
        this.#tryLog(id, cancelled ? `Cancelled before it started. ${kept}` : `Not started: ${job.error} ${kept}`, { kind: 'error' })
        return
      }
      job.offered = undefined
      if (stopped) {
        // The app quitting: a run not yet begun waits in the queue at the next start; one under way is cut short, offered
        // from its checkpoint as #loadAll offers it, or failed without one.
        const cp = begun ? readCheckpointInfo(path.join(this.dir, id)) : null
        if (!begun) Object.assign(job, { status: 'queued', error: null })
        else if (cp) Object.assign(job, { status: 'interrupted', error: null, interrupted: { kind: 'run', turns: cp.turns ?? 0, savedAt: cp.savedAt ?? null, cost: cp.usage?.cost ?? null, stage: job.stage ?? null } })
        else Object.assign(job, { status: 'failed', error: 'The app stopped while this job ran. Retry it.' })
        untouched = !begun
        this.#tryLog(id, begun ? 'Cut short: the app is quitting' : 'Not started: the app is quitting', { kind: 'error' })
        return
      }
      // A cancelled run keeps its checkpoint (pipeline.js): offered to pick up, as after the app stopped, so the turns paid for are not lost.
      // So does a run the provider refused the key of (AUDIT Q4): it fails, said plainly, and picks up once a new key is set.
      const keyRefused = !cancelled && err?.code === 'key-refused'
      // No key set at all: stopped before it started, any checkpoint an earlier run kept still there to pick up.
      const keyMissing = !cancelled && err?.code === 'no-key'
      // The engine's page lost its session mid-run (engine.js, AUDIT-2026-11-30 J11): the checkpoint kept, to pick up.
      const pageLost = !cancelled && err?.code === 'page_lost'
      const cp = cancelled || keyRefused || keyMissing || pageLost ? readCheckpointInfo(path.join(this.dir, id)) : null
      // Paused at a safe point (pause()), its checkpoint saved there: resumed from it later.
      const paused = cancelled && run.paused && Boolean(cp)
      job.status = paused ? 'paused' : cancelled ? 'cancelled' : 'failed'
      if (paused) outcome = 'paused'
      job.error = cancelled ? null : err?.message || String(err)
      if (cp) job.interrupted = { kind: 'run', turns: cp.turns ?? 0, savedAt: cp.savedAt ?? null, cost: cp.usage?.cost ?? null, ...(paused ? { paused: true } : keyRefused ? { keyRefused: true } : keyMissing ? { keyMissing: true } : pageLost ? { pageLost: true } : { cancelled: true }), at: new Date().toISOString() }
      job.outputs = fs.existsSync(path.join(this.dir, id, 'out')) ? fs.readdirSync(path.join(this.dir, id, 'out')) : []
      this.#tryLog(id, paused ? `Paused${cp.turns ? ` after ${cp.turns} turns of modelling` : ' before modelling'}: its checkpoint is kept, to resume from` : cancelled ? 'Cancelled' : `Failed: ${job.error}`, { kind: paused ? 'stage' : 'error' })
      this.syslog(`Job ${id} ${job.status}: ${job.error ?? ''}`)
    } finally {
      // Spent whether or not it worked out, added to the part's and the month's (cost.js, for the monthly limit): the
      // model was paid either way.
      // Stopped for a look at the scan, the run agreed to is not over: what goes on from there is the same one.
      if (job.status !== 'waiting') job.agreed = undefined
      job.uncounted = runUsage ? { usage: runUsage, at: new Date().toISOString() } : undefined
      this.#count(job)
      if (!tried && !untouched) job.finished = new Date().toISOString()
      job.pausing = undefined
      this.running = null
      try {
        this.#save(job)
      } catch (err) {
        // The job's record could not be written (a full disk, AUDIT R10): it is failed, said, and the queue goes on.
        job.status = 'failed'
        job.error = `Its record could not be saved: ${err?.message || String(err)}. Is the disk full? Make room, then run it again.`
        outcome = 'failed'
        this.syslog(`Job ${id} failed: ${job.error}`)
        this.#emit({ type: 'job', job: this.summary(job) })
      }
      // Told once, as the run or change ends: what the desktop app's notifications and the person's on-finish program go
      // by. A part's record saved later (a rename, a hint, the clean-up) is no finish (AUDIT-2026-11-30 J6).
      if (outcome) this.#emit({ type: 'finished', id, outcome, job: this.summary(job) })
      if (again && !this.closing) this.#buildAgain(job, again, agreed)
      // Taken as the app quit and never begun: back at the head of the queue, where it was.
      if (this.closing && untouched && job.status === 'queued') this.queue.unshift({ id })
      this.#saveQueue()
      this.#pump()
    }
  }
}
