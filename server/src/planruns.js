// SPDX-License-Identifier: AGPL-3.0-only
// A measuring plan run on every scan in a folder (CAPTURE.md Y49): those in it
// and those saved into it, one after another, until it has measured as many
// as asked, for as long as asked, or until a person stops it. The folder's
// files are only read. A part that does not pass goes by the plan (plans.js
// onFail): the next is taken only once this one has ended, so "stop" is before
// the next part, not after three more.
//
// What each folder run has done is kept beside its plan (run.json), so it goes on after the app starts again.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { texturesOf } from './inbox.js'
import { SIDECAR_EXT, ext } from './meshprep.js'
import { fieldsOf } from './partfields.js'
import { measureOf, planRef } from './plans.js'
import { readDetailsFile } from './presets.js'
import { overlaps, scansWaiting } from './watched.js'

const STABLE_MS = 4000
const refuse = (why, status = 400) => Object.assign(new Error(why), { status })
const stemOf = (f) => path.basename(f, path.extname(f)).toLowerCase()
const keyOf = (f) => (process.platform === 'win32' ? path.resolve(f).toLowerCase() : path.resolve(f))
const stamp = (f) => {
  const s = fs.statSync(f)
  return `${s.size} ${s.mtimeMs}`
}

/**
 * A draft job to measure a scan by a plan: files, copied into it with the plan's own CAD part. steps: STEPs found beside
 * the scan, copied in too, so that the run holds them against the plan's (plans.js planPartWrong).
 */
export function planJob({ jobs, plans, plan, name, files = [], steps = [], source, details = {} }) {
  const job = jobs.create({ ...details, ...(name ? { name } : {}), ...(source ? { source } : {}), ...planDetails(plan), fields: { ...plan.fields, ...filled(details.fields) } })
  try {
    // The plan's own first: one of the same name found beside the scan goes over it, and is held against it.
    fs.copyFileSync(plans.stepOf(plan.id), jobs.inputPath(job.id, plan.part.file))
    for (const f of [...files, ...steps]) fs.copyFileSync(f, jobs.inputPath(job.id, path.basename(f)))
    return job
  } catch (err) {
    try {
      jobs.remove(job.id)
    } catch {
      /* the draft's folder stays; nothing runs */
    }
    throw err
  }
}
/** Only what was filled in for this scan goes over the plan's. */
const filled = (fields) => Object.fromEntries(Object.entries(fields ?? {}).filter(([, v]) => (typeof v === 'string' && v.trim()) || typeof v === 'number'))
/** What a job made with a plan has of it (jobs.create). */
export const planDetails = (plan) => ({ purpose: 'inspect', agent: null, route: null, pieces: false, ...(plan.tolerance ? { tolerance: plan.tolerance } : {}), ...(plan.scan?.units ? { units: plan.scan.units } : {}), ...(plan.scan?.sprayMm ? { sprayMm: plan.scan.sprayMm } : {}), plan: planRef(plan), measure: measureOf(plan) })

export class PlanRuns {
  /** taken(): [{ folder, what }], folders the app takes scans from already. now(): a clock, for the tests. */
  constructor({ plans, jobs, log = () => {}, taken = () => [], intervalMs = 3000, stableMs = STABLE_MS, now = Date.now }) {
    Object.assign(this, { plans, jobs, log, taken, intervalMs, stableMs, now })
    this.runs = new Map()
    this.seen = new Map()
    for (const p of plans.list()) {
      try {
        this.runs.set(p.id, JSON.parse(fs.readFileSync(this.#file(p.id), 'utf8')))
      } catch {
        /* none */
      }
    }
  }
  #file = (id) => path.join(this.plans.dirOf(id), 'run.json')
  #save(id, run) {
    this.runs.set(id, run)
    writeFileAtomic(this.#file(id), JSON.stringify(run, null, 1))
    return run
  }

  open() {
    this.timer ??= setInterval(() => this.look(), this.intervalMs)
    this.timer.unref?.()
  }
  close() {
    clearInterval(this.timer)
    this.timer = null
  }

  /** A plan's folder run, for the window: { folder, on, count, until, done, waiting, ended } or null. */
  of(id) {
    const r = this.runs.get(id)
    if (!r) return null
    const { folder, on, count, until, done, ended } = r
    return { folder, on, count, until, done: done.length, waiting: on ? this.#fresh(r).length : 0, ended: ended ?? null }
  }

  /** Begin: folder; count, stop after so many; hours, stop after so long; fromNow: what the folder holds already left out. */
  start(id, { folder, count = null, hours = null, fromNow = false }) {
    const plan = this.plans.get(id)
    if (!plan) throw refuse('No such measuring plan.', 404)
    const dir = String(folder ?? '').trim()
    if (!dir || !path.isAbsolute(dir)) throw refuse('Give the whole path of the folder.')
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw refuse(`There is no folder ${dir}.`)
    if (count !== null && !(Number.isInteger(count) && count > 0)) throw refuse('How many parts is a whole number.')
    if (hours !== null && !(hours > 0 && hours <= 24 * 366)) throw refuse('How long is a number of hours.')
    const others = [...this.taken(), ...[...this.runs].filter(([x, r]) => x !== id && r.on).map(([x, r]) => ({ folder: r.folder, what: `the plan “${this.plans.get(x)?.name}” is run on` })), { folder: this.plans.asideFolder(plan), what: 'the parts that do not pass are copied to' }]
    const clash = others.find((o) => o.folder && overlaps(dir, o.folder))
    if (clash) throw refuse(`This is the folder ${clash.what}, or one in it, or it holds it. Choose another.`)
    // Beginning is a person saying to go on.
    if (plan.held) this.plans.release(id)
    const run = { folder: dir, on: true, since: new Date(this.now()).toISOString(), count, until: hours ? new Date(this.now() + hours * 3600e3).toISOString() : null, done: [], job: null, taken: {}, ended: null }
    if (fromNow) for (const f of scansWaiting(dir)) run.taken[keyOf(f)] = stamp(f)
    this.log(`Measuring plan “${plan.name}”: run on the scans in ${dir}${count ? `, ${count} of them` : ''}${hours ? `, for ${hours} h` : ''}`)
    this.#save(id, run)
    this.look()
    return this.of(id)
  }

  /** Ended: why, 'person', 'count', 'time' or 'gone'. A part being measured is measured to its end. */
  stop(id, why = 'person') {
    const r = this.runs.get(id)
    if (!r?.on) return this.of(id)
    this.#save(id, { ...r, on: false, ended: { why, at: new Date(this.now()).toISOString() } })
    this.log(`Measuring plan “${this.plans.get(id)?.name ?? id}”: its folder run ended (${{ person: 'stopped', count: 'as many measured as asked', time: 'its time is over', gone: 'the plan is gone' }[why]}), ${r.done.length} measured`)
    return this.of(id)
  }

  #fresh(r) {
    return scansWaiting(r.folder).filter((f) => {
      try {
        return r.taken[keyOf(f)] !== stamp(f)
      } catch {
        return false
      }
    })
  }

  /** One look at each folder: the jobs begun, [id]. */
  look() {
    const made = []
    for (const [id, r] of this.runs) {
      if (!r.on) continue
      const plan = this.plans.get(id)
      if (!plan) {
        this.runs.delete(id)
        continue
      }
      // One at a time, whatever the plan does with a part that does not pass.
      const last = r.job ? this.jobs.get(r.job) : null
      if (last && ['queued', 'running'].includes(last.status)) continue
      if (r.count && r.done.length >= r.count) {
        this.stop(id, 'count')
        continue
      }
      if (r.until && this.now() >= Date.parse(r.until)) {
        this.stop(id, 'time')
        continue
      }
      if (plan.held) continue
      try {
        const job = this.#next(plan, r)
        if (job) made.push(job)
      } catch (err) {
        this.log(`Measuring plan “${plan.name}”: ${err.message}`)
      }
    }
    return made
  }

  #next(plan, r) {
    for (const f of this.#fresh(r).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs || a.localeCompare(b))) {
      // Still being written: once it has held still.
      const now = stamp(f)
      const was = this.seen.get(f)
      if (was?.stamp !== now) this.seen.set(f, { stamp: now, since: this.now() })
      if (was?.stamp !== now || this.now() - was.since < this.stableMs) continue
      this.seen.delete(f)
      const dir = r.folder
      const beside = fs.readdirSync(dir).map((x) => path.join(dir, x))
      const own = beside.filter((x) => x !== f && stemOf(x) === stemOf(f) && SIDECAR_EXT.has(ext(x)))
      const files = [f, ...own, ...texturesOf(dir, own)]
      // The part's serial number and its other fields, from a details file beside it (presets.js), as in the inbox.
      const said = beside.find((x) => ext(x) === 'json' && stemOf(x) === stemOf(f))
      const details = said ? readDetailsFile(said) : {}
      if (details.error) this.log(`Measuring plan “${plan.name}”: ${path.basename(said)} was not read as details for ${path.basename(f)} (${details.error}): it is measured without them.`)
      // Taken before the job is made: one that cannot be copied is not tried at every look.
      const taken = { ...r.taken, [keyOf(f)]: now }
      let job
      try {
        job = planJob({ jobs: this.jobs, plans: this.plans, plan, name: path.basename(f), files, steps: beside.filter((x) => ['step', 'stp'].includes(ext(x))), source: 'plan', details: { fields: fieldsOf(details) } })
      } catch (err) {
        this.#save(plan.id, { ...r, taken })
        throw new Error(`${path.basename(f)} could not be copied into a job (${err.message}): left out until it changes`, { cause: err })
      }
      this.#save(plan.id, { ...r, taken, job: job.id, done: [...r.done, job.id] })
      this.jobs.start(job.id)
      this.log(`Measuring plan “${plan.name}”: ${path.basename(f)} → job ${job.id}`)
      return job.id
    }
    return null
  }
}
