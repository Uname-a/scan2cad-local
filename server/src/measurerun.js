// SPDX-License-Identifier: AGPL-3.0-only
// The measurements asked for on a scan checked against its CAD part, taken
// (CAPTURE.md Y48, Y49): in the run itself, as it is judged (measureCheck),
// and again whenever one is added, changed or taken off in the window
// (Measuring). The second needs no engine: what the run left in the job's
// folder is enough (measured.js). The result, the reports, the CSVs and the
// record are written anew each time; the PDF, which takes a page to print,
// a moment after the last change.

import fs from 'node:fs'
import path from 'node:path'
import { writeInspection } from './inspection.js'
import { languageOf, sizesOf } from './locale.js'
import { MAX_POINTS, measurePoints } from './points.js'
import { countOf, itemsOf, measuredWords, noItems, takeMeasured, withDatums, withItem, withoutItem, writeMeasured } from './measureset.js'
import { fingerprint, readRecord, recordName, recordOf, writeRecord } from './record.js'
import { writeReport } from './report.js'
import { notSet } from './measured.js'
import { cutIn } from './cuts.js'
import { changedFields, printedFields } from './partfields.js'
import { cutSheetApart, measureItemsApart, pickedFacesApart, pointUnderApart, stepFacesApart } from './scanwork.js'
import { partFaces } from './stepfaces.js'
import { writeFileAtomic } from './atomic.js'

/**
 * A run's measurements taken as it is judged: dir, the job's folder; result, its inspect with the whole part's
 * verdict in it; measure, the list (measureset.js); plan, the measuring plan it is of, or null. Where the CAD part's
 * faces could not be read, the points alone are read through the engine (call), without their own ±.
 */
export async function measureCheck({ dir, outDir, base, result, measure, plan = null, T, call = null, log = () => {} }) {
  const items = itemsOf(measure)
  if (countOf(items) || items.datums) {
    let read
    try {
      if (!(await partFaces(dir, result, { read: stepFacesApart }))) throw new Error('its STEP is not there')
      read = await measureItemsApart({ dir, items, T, calibration: result.calibration ?? null, twenty: result.twenty ?? null })
    } catch (err) {
      log(`The CAD part's faces could not be measured on: ${err.message}`)
      if (!call) throw err
      // The engine reads points where the best fit has them: with datums, nothing is read rather than from there.
      read = notSet(items, T)
      if (!items.datums && items.points.length) {
        const { points, ...n } = await measurePoints(items.points, { call, T, e: result.inspect.verdict?.errorMm ?? 0 })
        read.points = { list: points.map((p, i) => ({ id: items.points[i].id, from: items.points[i].from, ...p })), ...n }
      }
    }
    takeMeasured(result, read, { measure: items, every: Boolean(plan), unfit: plan?.unfit })
    log(measuredWords(result.inspect))
  } else takeMeasured(result, null)
  result.measure = items
  writeMeasured(outDir, base, result.inspect)
  return result
}

/** What a finished check's status is by its verdict. */
export const statusOf = (result) => (result.inspect?.verdict?.pass ? 'done' : 'not_done')

const refuse = (why, status = 409) => Object.assign(new Error(why), { status })

const NO_CUT = 'A cut is square to X, Y or Z, at a place along it.'

/** The measurements of finished checks, changed from the window: one change of a part at a time. */
export class Measuring {
  #busy = new Map()
  #printing = new Map()

  /** settings: () => Settings.get(); printPdf(file): the page host's, or null; wait: ms after the last change the PDF is printed. */
  constructor({ jobs, settings, printPdf = null, log = () => {}, wait = 1500, headed = () => {} }) {
    Object.assign(this, { jobs, settings, printPdf, log, wait, headed })
  }

  /** A finished check's folder and result, or an error said plainly. */
  #of(id) {
    const job = this.jobs.get(id)
    if (!job) throw refuse('No such job', 404)
    if (job.status === 'queued' || job.status === 'running') throw refuse('Wait for the job to finish first.')
    const dir = this.jobs.dirOf(id)
    let result = null
    try {
      result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
    } catch {
      /* said below */
    }
    if (!result?.inspect?.verdict) throw refuse('Points and faces are measured on a scan checked against a CAD part, once the check is finished.')
    if (!fs.existsSync(path.join(dir, 'deviation-scan.ply'))) throw refuse('The readings of this check were cleared to free disk space: run it again.')
    return { job, dir, result }
  }

  async #faces(id) {
    const at = this.#of(id)
    if (!(await partFaces(at.dir, at.result, { read: stepFacesApart }))) throw refuse('The CAD part this scan was checked against is no longer in the job.')
    return at
  }

  /** What is measured on a part: { measure, inspect: { check, points, faces, sizes, datums } }. */
  read(id) {
    const { job, result } = this.#of(id)
    const { check, points, faces, sizes, datums, verdict, reference } = result.inspect
    return { measure: { ...noItems(), ...(job.measure ?? result.measure) }, inspect: { check, points, faces, sizes, datums, verdict, reference }, T: result.tolerance?.T ?? null, room: MAX_POINTS, fields: job.fields ?? {} }
  }

  /**
   * Every plane, cylinder, cone, sphere, circle and slot of the CAD part, read off the scan as its points and sizes are, by the
   * datums where it has them (measured.js readFeatures): { features, left, datums }. Kept nowhere: read when asked.
   */
  async features(id) {
    const { dir, job, result } = await this.#faces(id)
    const datums = (job.measure ?? result.measure)?.datums
    const read = await measureItemsApart({ dir, items: { ...noItems(), ...(datums ? { datums } : {}) }, T: result.tolerance?.T, calibration: result.calibration ?? null, twenty: result.twenty ?? null, features: true })
    if (!read.features) throw refuse('The scan could not be set by its datums, so nothing is read from them.', 422)
    return { features: read.features.list, left: read.features.left, datums: Boolean(datums), name: result.name ?? null }
  }

  /** The CAD part cut square to an axis, with the scan beside the cut (measured.js cutSheet): plane XY, XZ or YZ; offset, mm along it, the middle where none is given. */
  async cut(id, plane, offset = null) {
    if (!cutIn({ plane, offset: offset ?? 0 })) throw refuse(NO_CUT, 400)
    const { dir, job, result } = await this.#faces(id)
    const sheet = await cutSheetApart({ dir, cut: { plane, offset }, datums: (job.measure ?? result.measure)?.datums ?? null })
    if (sheet.why) throw refuse('The scan could not be set by its datums, so nothing is read from them.', 422)
    return { ...sheet, T: result.tolerance?.T ?? null }
  }

  /** The place on the CAD part under a click on the scan: { at, normal, off }. */
  async under(id, at) {
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite)) throw refuse('A place is x, y and z.', 400)
    const { dir } = await this.#faces(id)
    const p = await pointUnderApart({ dir, at })
    if (!p) throw refuse('The CAD part is more than 5 mm from there: click where the scan lies on it.', 422)
    return p
  }

  /** What faces picked are (measured.js pickedFaces): as 'faces', 'size', 'length' (a slot's) or 'datums' (a list each of A, B and C, or of the first of them). */
  async picked(id, which, as, onCut = null) {
    const some = (w) => Array.isArray(w) && w.length > 0 && w.length <= 500 && w.every(Number.isInteger)
    if (as === 'datums' ? !Array.isArray(which) || !which.length || which.length > 3 || !which.every(some) : !some(which)) throw refuse('Pick the faces first.', 400)
    const { dir } = await this.#faces(id)
    const cut = onCut && cutIn(onCut)
    if (onCut && !cut) throw refuse(NO_CUT, 400)
    const r = await pickedFacesApart({ dir, which, as, cut })
    if (!r.why) return r
    throw refuse(
      {
        kind: 'A size is read between flat and round (cylindrical) faces: one picked is neither.',
        'one-flat': 'One flat face has no size of its own: pick the face opposite it too, or a round one.',
        'not-parallel': 'These two faces are neither parallel nor both flat, so there is no one distance between them.',
        'same-place': 'These two faces lie in one place: there is no distance between them.',
        'cut-apart': 'The cut does not go through that face there.',
        'cut-lean': 'A size on a cut is read between walls square to it, within 10°, and round ones whose axis is: one picked leans more.',
        'cut-kind': 'A size on a cut is read between straight lines and arcs: one picked is neither.',
        ends: 'A slot’s length is read over its two round ends: pick those.',
        many: 'A size is of one round face, or between two faces: more were picked.',
        'datum-kind': `Datum ${r.letter} is a flat face or a round (cylindrical) one: this is neither.`,
        'datum-apart': `The faces picked for datum ${r.letter} do not lie in one plane, or on one round.`,
        'datum-flat': 'Datum A is the flat face the part is set on: pick a flat one.',
        'datum-across': `Datum ${r.letter} has to stand across A: a side face, or a hole or pin square to it.`,
        'datum-square': `Datum ${r.letter}, a round one, has to stand square to A.`,
        'datum-same': 'Datum C says nothing A and B have not said: pick a face across both, or a hole away from B.',
      }[r.why] ?? 'These faces are not on the CAD part any more.',
      422,
    )
  }

  /** An item added or changed, and the part measured again. x: as measureset.js itemOf, or { which: [faces picked] } for faces and sizes. kind 'datums': which, the faces of A, B and C, a list each. */
  add(id, kind, x) {
    return this.#change(id, async (measure) => {
      if (kind === 'datums') return withDatums(measure, (await this.picked(id, x.which, 'datums')).datums)
      const item = { ...x }
      if (Array.isArray(x.which)) Object.assign(item, await this.picked(id, x.which, kind !== 'sizes' ? 'faces' : x.kind === 'length' ? 'length' : 'size', kind === 'sizes' ? x.cut : null))
      if (kind === 'sizes' && Number.isFinite(item.nominal)) {
        // Limits given as they stand off the CAD part's own size ("+0.1, −0.05").
        if (Number.isFinite(x.under)) item.lower = item.nominal - Math.abs(x.under)
        if (Number.isFinite(x.over)) item.upper = item.nominal + Math.abs(x.over)
      }
      return withItem(measure, kind, item).measure
    })
  }

  remove(id, itemId) {
    return this.#change(id, (measure) => {
      const left = withoutItem(measure, itemId)
      if (!left) throw refuse('No such measurement.', 404)
      return left
    })
  }

  /** The whole list put in place of what is there (a plan taken for a part already checked). */
  replace(id, items) {
    return this.#change(id, () => itemsOf(items))
  }

  /** What is at the head of its papers (partfields.js: project, partNumber, revision, serial, customer, inspector, note), only what is named; the papers written anew with it. */
  header(id, patch) {
    return this.#change(id, null, (job) => changedFields(job.fields, patch ?? {}))
  }

  /** One change after another: fn gives the new list, or, null, head the new fields. */
  #change(id, fn, head = null) {
    const before = this.#busy.get(id) ?? Promise.resolve()
    const now = before.catch(() => {}).then(async () => {
      const { job, result } = this.#of(id)
      if (head) {
        await this.#measure(id, { ...noItems(), ...(job.measure ?? result.measure) }, head(job))
        // Its number, in its measuring plan's history too (plans.js).
        this.headed(this.jobs.get(id))
        return this.read(id)
      }
      const measure = await fn({ ...noItems(), ...job.measure })
      // Its list is no longer the measuring plan's (plans.js): said in the record, and offered to the plan.
      const { plan } = job
      if (plan) job.plan = { ...plan, own: true }
      try {
        await this.#measure(id, measure)
      } catch (err) {
        if (plan) job.plan = plan
        throw err
      }
      return this.read(id)
    })
    const kept = now.catch(() => {}).finally(() => this.#busy.get(id) === kept && this.#busy.delete(id))
    this.#busy.set(id, kept)
    return now
  }

  async #measure(id, measure, fields = null) {
    const { job, dir, result } = await this.#faces(id)
    const outDir = path.join(dir, 'out')
    const report = fs.readdirSync(outDir).find((f) => f.endsWith('_REPORT.md'))
    const base = report ? report.slice(0, -'_REPORT.md'.length) : 'part'
    const s = this.settings()
    const papers = { lang: languageOf(s), sizes: sizesOf(s) }
    await measureCheck({ dir, outDir, base, result, measure, plan: job.plan ?? null, T: result.tolerance?.T, log: (m) => this.jobs.log(id, m) })
    // Begun meanwhile (Run again): that run's result is its own.
    if (this.jobs.get(id) !== job || ['queued', 'running'].includes(job.status)) throw refuse('The part began to run again: measure once it has finished.')
    result.status = statusOf(result)
    if (fields) result.fields = printedFields({ ...job, fields })
    // The PDF there is of what was measured before: gone until it is printed again.
    for (const kind of ['pdf', 'html']) fs.rmSync(path.join(outDir, `${base}_inspection.${kind}`), { force: true })
    result.inspection = await writeInspection({ ...papers, result, outDir, base, printPdf: null, sections: sectionsOf(dir) })
    writeFileAtomic(path.join(dir, 'result.json'), JSON.stringify(result, null, 2))
    writeReport(path.join(outDir, `${base}_REPORT.md`), result, papers)
    await this.#record({ job, outDir, base, result })
    this.jobs.setMeasured(id, { measure: result.measure, result, fields, outputs: fs.readdirSync(outDir) })
    this.#printSoon(id, { dir, outDir, base, papers })
  }

  /** The record of the run (record.js) with what is measured now, its files' fingerprints and versions as the run wrote them. */
  async #record({ job, outDir, base, result }) {
    const file = path.join(outDir, recordName(base))
    const was = readRecord(file)
    if (!was) return
    const report = `${base}_REPORT.md`
    writeRecord(file, recordOf({ job, result, files: was.files, report: { file: report, sha256: await fingerprint(path.join(outDir, report)) }, versions: was.versions, who: was.who }))
  }

  #printSoon(id, at) {
    if (!this.printPdf) return
    clearTimeout(this.#printing.get(id))
    const timer = setTimeout(() => {
      // A change being measured now: after it.
      if (this.#busy.has(id)) return this.#printSoon(id, at)
      this.#printing.delete(id)
      this.#print(id, at).catch((err) => this.log(`${id}: the inspection report was not printed again: ${err.message}`))
    }, this.wait)
    timer.unref?.()
    this.#printing.set(id, timer)
  }

  async #print(id, { dir, outDir, base, papers }) {
    const { job, result } = this.#of(id)
    const inspection = await writeInspection({ ...papers, result, outDir, base, printPdf: this.printPdf, log: (m) => this.log(`${id}: ${m}`), sections: sectionsOf(dir) })
    if (!inspection.pdf || this.jobs.get(id) !== job || ['queued', 'running'].includes(job.status)) return
    // Changed again while it printed: the change wrote its own and set its own timer.
    if (this.#printing.has(id)) return void fs.rmSync(path.join(outDir, inspection.file), { force: true })
    writeFileAtomic(path.join(dir, 'result.json'), JSON.stringify({ ...result, inspection }, null, 2))
    this.jobs.setMeasured(id, { outputs: fs.readdirSync(outDir) })
  }

  /** The app closing: nothing more is printed. */
  stop() {
    for (const t of this.#printing.values()) clearTimeout(t)
    this.#printing.clear()
  }
}

function sectionsOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'sections.json'), 'utf8'))
  } catch {
    return []
  }
}
