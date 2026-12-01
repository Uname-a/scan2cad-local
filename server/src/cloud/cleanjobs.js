// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// "Clean the scan" jobs in the app (CLEANUP.md K1): the run the queue gives
// them in place of modelling, and what the page asks of one afterwards —
// steps added, changed, taken out, undone — each played again at once in a
// worker. A job's actions go one at a time; none while its run is under way.

import fs from 'node:fs'
import path from 'node:path'
import { addStep, changeStep, changeScan, forgetList, moveStep, readState, redo, removeStep, resultIsFor, saveList, undo, useList, viewOf, writeState } from './clean.js'
import { apart } from './work.js'
import { classifyInputs } from '../meshprep.js'

/** The file a cleaned scan is written to, in the job's out/. */
export const cleanedName = (name) => `${String(name || 'scan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)}_clean.ply`

/** The scans of a job's input folder a cleanup takes: its clouds and meshes, the others (a STEP, pictures) left. */
export function scansIn(inputDir) {
  const files = fs.readdirSync(inputDir).filter((f) => !f.startsWith('.')).map((f) => path.join(inputDir, f))
  const { meshes, clouds } = classifyInputs(files)
  return [...clouds, ...meshes.filter((f) => !/\.(step|stp)$/i.test(f))].sort()
}

/**
 * The queue's run of a clean job: its scans read (anew, a file added since read too), the list of steps it has kept
 * played through, and the result written out as a PLY. Returns what jobs.js finishes the job with.
 */
export async function runClean(spec, ctx) {
  const dir = spec.dir
  const signal = ctx.signal
  const log = ctx.log ?? (() => {})
  const stage = ctx.stage ?? (() => {})
  const files = scansIn(path.join(dir, 'input'))
  if (!files.length) throw new Error('No scan to clean: a cleanup takes point clouds and meshes (PLY, XYZ, ASC, PTS, PCD, PTX, LAS, E57, STL, OBJ, 3MF).')
  stage('Reading the scans', 10)
  const scans = await apart('import', { jobDir: dir, files, units: spec.units ?? null }, { log, signal })
  let state = readState(dir)
  // The poses, shown and locked a scan kept by its file's name, should the same files be read again.
  const was = new Map(state.scans.map((s) => [s.name, s]))
  state = { ...state, scans: scans.map((s) => ({ ...s, ...(was.has(s.name) ? { pose: was.get(s.name).pose, visible: was.get(s.name).visible, locked: was.get(s.name).locked } : {}) })) }
  stage('Playing the steps', 60)
  const out = path.join(dir, 'out', cleanedName(spec.name))
  state.current = await apart('replay', { jobDir: dir, state, ply: out }, { log, signal })
  writeState(dir, state)
  const total = scans.reduce((s, x) => s + x.count, 0)
  log(`Cleaned: ${state.current.count.toLocaleString('en')} of ${total.toLocaleString('en')} points kept, ${state.steps.filter((s) => s.enabled).length} steps`)
  return { status: 'done', clean: { scans: scans.length, points: total, kept: state.current.count, steps: state.steps.filter((s) => s.enabled).length, file: path.basename(out) } }
}

/** What the page asks of clean jobs: one action at a time a job. */
export class CleanJobs {
  /** jobs: the store (jobs.js). */
  constructor(jobs) {
    this.jobs = jobs
    this.locks = new Map()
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
   * view. A change whose playing fails is not kept.
   */
  change(id, change) {
    return this.#one(id, async () => {
      const job = this.#job(id)
      const dir = this.#dir(id)
      const state = readState(dir)
      if (!state.scans.length) throw Object.assign(new Error('Its scans are not read yet: run it first.'), { status: 409 })
      const next = change(state)
      // Played again where the steps or a scan's pose changed; a scan shown or hidden is the view's alone.
      const poses = (s) => JSON.stringify(s.scans.map((x) => x.pose))
      const stepsChanged = JSON.stringify(next.steps) !== JSON.stringify(state.steps) || poses(next) !== poses(state)
      // A step added last, to a result made from the list as it was: played on that result alone, not from the scans.
      const n = state.steps.length
      const appended = next.steps.length === n + 1 && JSON.stringify(next.steps.slice(0, n)) === JSON.stringify(state.steps) && poses(next) === poses(state) && resultIsFor(dir, state)
      const from = appended ? { current: state.current, step: next.steps[n] } : null
      const ply = path.join(dir, 'out', cleanedName(job.name))
      if (stepsChanged || !resultIsFor(dir, next)) next.current = await apart('replay', { jobDir: dir, state: next, from, ply }, { log: (l) => this.jobs.log(id, l) })
      writeState(dir, next)
      if (stepsChanged) this.jobs.cleanChanged?.(id, { kept: next.current.count, steps: next.steps.filter((s) => s.enabled).length })
      return { ...viewOf(next), ready: true }
    })
  }

  addStep(id, { op, params, by, before }) {
    let added = null
    return this.change(id, (s) => {
      const r = addStep(s, { op, params, by, before })
      added = r.step
      return r.state
    }).then((v) => ({ ...v, added: added?.id ?? null }))
  }

  changeStep(id, stepId, body) {
    return this.change(id, (s) => changeStep(s, stepId, body))
  }

  removeStep(id, stepId) {
    return this.change(id, (s) => removeStep(s, stepId))
  }

  moveStep(id, stepId, before) {
    return this.change(id, (s) => moveStep(s, stepId, before ?? null))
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

  changeScan(id, k, body) {
    return this.change(id, (s) => changeScan(s, k, body))
  }

  /**
   * What the cloud holds, read without changing it (analyse.js): 'pieces' (and the view's points' piece), 'dots' or
   * 'check'.
   */
  analyse(id, what, { first = 600000, box = null, sizes, find } = {}) {
    this.#job(id, { idle: false })
    const jobDir = this.#dir(id)
    if (what === 'pieces') {
      const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
      return apart('pieces', { jobDir, first: Math.max(0, Math.min(5_000_000, Math.floor(Number(first) || 0))), box: b })
    }
    if (what === 'dots') return apart('dots', { jobDir, sizes, find })
    if (what === 'check') return apart('check', { jobDir })
    throw Object.assign(new Error('Analyse: pieces, dots or check.'), { status: 400 })
  }

  /**
   * One click (CLEANUP.md K14, ahead of K23): the scan checked, and the steps it calls for added together — one change,
   * one undo — made by the app. Returns the cleanup, with check: what the check found.
   */
  async tidy(id) {
    const check = await this.analyse(id, 'check')
    const view = await this.change(id, (s) => {
      let next = s
      for (const { op, params } of check.steps) next = { ...addStep(next, { op, params, by: 'app' }).state, undo: next.undo }
      // One undo for the lot: the list as it was before the first.
      return { ...next, undo: [...s.undo, s.steps].slice(-50) }
    })
    return { ...view, check }
  }

  /** The first max points of the result (an even sample), or, with box, the first max inside it. */
  points(id, { max = 500000, box = null } = {}) {
    this.#job(id, { idle: false })
    const m = Math.max(1000, Math.min(5_000_000, Math.floor(Number(max) || 500000)))
    return box ? apart('box', { jobDir: this.#dir(id), box, max: m }) : apart('sample', { jobDir: this.#dir(id), max: m })
  }

  /** How many points a selection takes of the whole result, and which of its first `first` (of those inside box, with one). */
  select(id, selection, first = 500000, box = null) {
    this.#job(id, { idle: false })
    const b = box && Array.isArray(box.min) && Array.isArray(box.max) ? { min: box.min.map(Number), max: box.max.map(Number) } : null
    return apart('select', { jobDir: this.#dir(id), selection, first: Math.max(0, Math.min(5_000_000, Math.floor(Number(first) || 0))), box: b })
  }
}

/**
 * The points as bytes for the page: a little header (count, total, flags: 1 colour, 2 scan), then x y z as float32,
 * the colours as bytes (r g b), the scan of each as a byte, each part padded to 4 bytes.
 */
export function packPoints({ count, total, positions, colors, scan }) {
  const pad4 = (n) => (n + 3) & ~3
  const flags = (colors ? 1 : 0) | (scan ? 2 : 0)
  const size = 12 + count * 12 + (colors ? pad4(count * 3) : 0) + (scan ? pad4(count) : 0)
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
  if (scan) Buffer.from(scan.buffer, scan.byteOffset, count).copy(buf, o)
  return buf
}
