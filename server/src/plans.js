// SPDX-License-Identifier: AGPL-3.0-only
// Measuring plans (CAPTURE.md Y49): what was measured on one part checked
// against its CAD part — how the scan is laid on it, its tolerance, the named
// points, chosen faces and sizes with their limits (measureset.js) — kept
// under a name with a copy of that CAD part, and run on every next scan of
// it: from New scan, from the inbox (Plans/<its name>), from a folder
// (planruns.js).
//
// A plan is of one CAD part, known by its fingerprint. A run's CAD part is
// held against it before anything is measured (planPartWrong, from the
// pipeline): another drawing of the part, whoever put it there, stops the run
// and says so. The plan is given the new one by a person (retie), and what of
// it is not on that part any more is named.
//
// plans/<id>/plan.json:
//   { plan: 1, id, name, rev, created, changed,
//     part: { file, sha256, bytes },
//     alignment: { how: 'best-fit' | 'datums', datums: [{ letter, faces }] | null },   set by A, B and C (ROADMAP B7)
//     calls: [{ tool, args }],                          the engine's commands asked for, in order (none yet)
//     scan: { units, sprayMm }, tolerance, onFail, asideTo,
//     fields: { project, inspector, … },                at the head of every part's papers (partfields.js)
//     measure: { points, faces, sizes },
//     study: { from, to, unfit: [{ id, name, share }] } | null,   a repeatability study (repeatability.js, Y93): the runs
//                                                                 between, and what it found the measuring not fit for
//     held: { at, job, name, why } | null }
// plans/<id>/part.step      the CAD part itself
// plans/<id>/history.jsonl  one line a run; or { named: <job>, serial, inspector }, a part's serial number and who
//                           measured it, typed after its run
// rev goes up with each change to what is measured, so a report names the plan as it was.
//
// A plan that asks for what this version cannot do (another alignment, a command it does not know: written by a newer
// one) is refused whole, not run without it. Only a verdict of true is a pass: null cannot be told.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { csvOf } from './csv.js'
import { freeName } from './inbox.js'
import { KINDS, countOf, datumsOf, itemsOf, readOf, wholeOf, withDatums } from './measureset.js'
import { fieldsOf } from './partfields.js'
import { chartsOf, driftsIn, laidBy } from './plancharts.js'
import { fingerprint } from './record.js'
import { unfitIn } from './repeatability.js'

/** plan.json's own layout: a newer one is left alone, not guessed at. */
export const PLAN_LAYOUT = 1
/** What is done after a part that does not pass (it fails, or cannot be told): go on; stop until a person says to go on; copy it to a folder and go on. */
export const ON_FAIL = ['go-on', 'stop', 'aside']
const MAX_PLANS = 200
/** Lines of a plan's history shown, the newest. */
const HISTORY = 500

const refuse = (why, status = 400) => Object.assign(new Error(why), { status })
const nameOf = (v) => String(v ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 60)
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

/** The engine's commands a plan may hold that a run here plays: none yet, everything measured is in measure. */
const KNOWN_CALLS = new Set()

/** A part's list (measureset.js) as a plan keeps it: what is measured, and how the scan is laid, each in its place. A CSV's points are the plan's own from here on, not read from a list dropped with each scan. */
function parted(m) {
  const { datums = null, ...measure } = itemsOf(m)
  delete measure.list
  return { measure, alignment: datums ? { how: 'datums', datums } : { how: 'best-fit', datums: null } }
}
/** What a plan measures, as a job has it: its datums among its list. */
export const measureOf = (p) => withDatums(p.measure, p.alignment?.how === 'datums' ? p.alignment.datums : null)

/** What is at the head of each part's papers, the same for every part a plan measures (partfields.js): not its serial number. */
const HEAD = ['project', 'partNumber', 'revision', 'customer', 'inspector']
const headOf = (fields) => Object.fromEntries(Object.entries(fieldsOf(fields)).filter(([k]) => HEAD.includes(k)))

/**
 * Whether a scan of this name is one of the name kept with a plan (CAPTURE.md Y16): the name itself, or it with a number of
 * its own behind it, set off: "Bracket", "Bracket 2", "bracket_03", "Bracket (2)", never "Bracket2" (another part's name).
 */
export function isOfName(scan, kept) {
  const [s, k] = [scan, kept].map((x) => String(x ?? '').trim().toLowerCase())
  return Boolean(k) && s.startsWith(k) && /^(?:[\s_.#(-]+\d[\d\s_.:)-]*)?$/.test(s.slice(k.length))
}

/** What a job keeps of the plan it is run with. */
export const planRef = (p) => ({ id: p.id, name: p.name, rev: p.rev, sha256: p.part.sha256, file: p.part.file, alignment: p.alignment, calls: p.calls ?? [], ...(p.study?.unfit?.length ? { unfit: p.study.unfit } : {}) })

/** What a plan asks for that this version cannot do, in words, or null. */
export function planUnknown(ref) {
  const how = ref.alignment?.how ?? 'best-fit'
  const lays = how === 'best-fit' || (how === 'datums' && datumsOf(ref.alignment.datums))
  const asked = [...new Set([...(lays ? [] : [`the alignment “${how}”`]), ...(ref.calls ?? []).map((c) => String(c?.tool ?? 'a command with no name')).filter((c) => !KNOWN_CALLS.has(c))])]
  return asked.length ? `The plan “${ref.name}” asks for ${asked.slice(0, 4).join(', ')}, which this version of the app cannot do. Nothing was measured.` : null
}

/**
 * Why a run with a plan is not made, or null: every STEP in the job (steps, their paths) must be the plan's CAD part to
 * the byte. ref: as planRef gives it.
 */
export async function planPartWrong(ref, steps) {
  const unknown = planUnknown(ref)
  if (unknown) return unknown
  if (!steps.length) return `The CAD part of the plan “${ref.name}” is not in this job, so nothing was measured.`
  for (const f of steps)
    if ((await fingerprint(f)) !== ref.sha256)
      return `${path.basename(f)} is not the CAD part the plan “${ref.name}” was made on: it has changed since, or is of another part. Nothing was measured. Give the plan the new CAD part (Measuring plans → Change the CAD part), or check this scan without the plan.`
  return null
}

/** A run's line in its plan's history: the scan, the verdict, and every item with its value, its own ± and pass or fail. */
export function historyLine(job, result, { at = new Date().toISOString() } = {}) {
  const i = result?.inspect
  const base = { at, job: job.id, scan: job.name, source: job.source ?? null, ...(job.fields?.serial ? { serial: job.fields.serial } : {}), ...(job.fields?.inspector ? { inspector: job.fields.inspector } : {}), rev: job.plan?.rev ?? null, ...(job.plan?.own ? { own: true } : {}) }
  if (!i?.verdict) return { ...base, pass: null, error: String(job.error ?? 'It could not be measured.').slice(0, 400) }
  const value = { points: (x) => x.deviationMm, faces: (x) => x.withinPct, sizes: (x) => x.value }
  const items = KINDS.flatMap((kind) => readOf(i, kind).map((x) => ({ kind, id: x.id, name: x.name, value: value[kind](x) ?? null, u: x.u ?? null, ...(kind === 'sizes' ? { of: x.kind, lower: x.lower ?? null, upper: x.upper ?? null } : { tolMm: x.tolMm }), verdict: x.verdict })))
  return { ...base, pass: i.verdict.pass, untold: i.verdict.untold === true, withinT: wholeOf(i).withinT ?? null, T: i.verdict.T ?? null, wholePass: wholeOf(i).pass, ...(i.datums ? { datums: i.datums.set } : {}), laid: laidBy(job.plan?.sha256, (job.plan?.own ? result.measure?.datums : job.plan?.alignment?.datums) ?? null), items }
}

/** A plan's history as a CSV: a line a run, the oldest first, a column for each item's value and its verdict. */
export function historyCsv(lines) {
  // As given the newest is first: turned round before the sort, those of the same millisecond stay in the order they came.
  const order = [...lines].reverse().sort((a, b) => a.at.localeCompare(b.at))
  const cols = new Map()
  for (const l of order) for (const x of l.items ?? []) cols.set(`${x.kind} ${x.id}`, x.name)
  // The parts' numbers last, where any has one.
  const numbered = lines.some((l) => l.serial)
  const word = (l) => (l.error ? 'not measured' : l.pass === true ? 'pass' : l.pass === false ? 'fail' : 'cannot be told')
  const rows = [['when', 'scan', 'plan_rev', 'result', 'within_pct', ...[...cols.values()].flatMap((n) => [n, `${n} ±`, `${n} verdict`]), ...(numbered ? ['number'] : [])]]
  for (const l of order) {
    const by = new Map((l.items ?? []).map((x) => [`${x.kind} ${x.id}`, x]))
    rows.push([l.at, l.scan, l.rev, word(l), l.withinT, ...[...cols.keys()].flatMap((k) => [by.get(k)?.value, by.get(k)?.u, by.get(k)?.verdict]), ...(numbered ? [l.serial] : [])])
  }
  return csvOf(rows)
}

export class Plans {
  /** dir: the plans' folder. itemsOn({ file, items }), readFaces({ step, file }): another CAD part's faces (scanwork.js), for retie. */
  constructor({ dir, log = () => {}, itemsOn = null, readFaces = null }) {
    Object.assign(this, { dir, log, itemsOn, readFaces })
    this.plans = new Map()
    this.listeners = new Set()
    let dirs = []
    try {
      dirs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch {
      /* none yet */
    }
    for (const d of dirs) {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(dir, d.name, 'plan.json'), 'utf8'))
        if (p.id !== d.name || !(p.plan >= 1 && p.plan <= PLAN_LAYOUT) || !p.part?.sha256) continue
        this.plans.set(p.id, { ...p, measure: itemsOf(p.measure) })
      } catch (err) {
        log(`Measuring plan ${d.name} could not be read: ${err.message}`)
      }
    }
  }

  dirOf = (id) => path.join(this.dir, id)
  /** The plan's CAD part. */
  stepOf = (id) => path.join(this.dir, id, 'part.step')
  get = (id) => this.plans.get(id) ?? null
  byName = (name) => [...this.plans.values()].find((p) => same(p.name, nameOf(name))) ?? null
  list = () => [...this.plans.values()].sort((a, b) => a.name.localeCompare(b.name))
  /** The plan a scan of this name from a scanner's program is measured by unasked (Y16), the longest name kept first, or null. */
  forScan = (name) => [...this.plans.values()].filter((p) => isOfName(name, p.scanName)).sort((a, b) => b.scanName.length - a.scanName.length)[0] ?? null

  /** Heard after each change: the window's lists. */
  onChange(fn) {
    this.listeners.add(fn)
  }
  #save(p) {
    writeFileAtomic(path.join(this.dirOf(p.id), 'plan.json'), JSON.stringify(p, null, 2))
    this.plans.set(p.id, p)
    for (const fn of this.listeners) fn(p)
    return p
  }
  #must(id) {
    const p = this.get(id)
    if (!p) throw refuse('No such measuring plan.', 404)
    return p
  }
  #name(name, id = null) {
    const n = nameOf(name)
    if (!n) throw refuse('Give the plan a name.')
    const other = this.byName(n)
    if (other && other.id !== id) throw refuse(`There is a plan named “${other.name}” already.`, 409)
    return n
  }

  /** A plan made of what was measured on a part: step, its CAD part's file; measure (measureset.js); tolerance, mm; fields, the part's own (partfields.js). */
  async create({ name, step, file, measure, tolerance, fields = null, scan = {}, onFail = 'go-on', asideTo = '' }) {
    if (this.plans.size >= MAX_PLANS) throw refuse(`There are ${MAX_PLANS} plans already.`)
    const n = this.#name(name)
    const { measure: items, alignment } = parted(measure)
    if (!countOf(items) && !(tolerance > 0)) throw refuse('Nothing is measured on this part yet.')
    const id = crypto.randomBytes(5).toString('hex')
    fs.mkdirSync(this.dirOf(id), { recursive: true })
    try {
      fs.copyFileSync(step, this.stepOf(id))
      const now = new Date().toISOString()
      return this.#save({ plan: PLAN_LAYOUT, id, name: n, rev: 1, created: now, changed: now, part: { file: path.basename(file ?? step), sha256: await fingerprint(this.stepOf(id)), bytes: fs.statSync(this.stepOf(id)).size }, alignment, calls: [], scan: { units: scan.units ?? null, sprayMm: scan.sprayMm ?? null }, tolerance: tolerance > 0 ? Number(tolerance) : null, onFail: ON_FAIL.includes(onFail) ? onFail : 'go-on', asideTo: String(asideTo ?? ''), measure: items, fields: headOf(fields), held: null })
    } catch (err) {
      fs.rmSync(this.dirOf(id), { recursive: true, force: true })
      throw err
    }
  }

  /** Only what is named in patch: name, onFail, asideTo, scanName, fields, tolerance, measure. The last two make it another rev. */
  change(id, patch) {
    const p = { ...this.#must(id) }
    if (patch.name !== undefined) p.name = this.#name(patch.name, id)
    if (patch.onFail !== undefined) {
      if (!ON_FAIL.includes(patch.onFail)) throw refuse('No such choice for a part that does not pass.')
      p.onFail = patch.onFail
    }
    if (patch.asideTo !== undefined) {
      const to = String(patch.asideTo ?? '').trim()
      if (to && !path.isAbsolute(to)) throw refuse('Give the whole path of the folder.')
      p.asideTo = to
    }
    if (patch.scanName !== undefined) {
      const scanName = nameOf(patch.scanName)
      const other = scanName && this.list().find((x) => x.id !== id && x.scanName && same(x.scanName, scanName))
      if (other) throw refuse(`Scans named “${other.scanName}” are measured by the plan “${other.name}” already.`, 409)
      p.scanName = scanName
    }
    if (patch.fields !== undefined) p.fields = headOf({ ...p.fields, ...patch.fields })
    const before = JSON.stringify([p.tolerance, p.measure, p.alignment])
    if (patch.tolerance !== undefined) {
      if (!(Number(patch.tolerance) > 0 && Number(patch.tolerance) < 100)) throw refuse('The tolerance is a number of millimetres.')
      p.tolerance = Number(patch.tolerance)
    }
    if (patch.measure !== undefined) Object.assign(p, parted(patch.measure))
    if (JSON.stringify([p.tolerance, p.measure, p.alignment]) !== before) Object.assign(p, { rev: p.rev + 1, changed: new Date().toISOString() }, p.study ? { study: { ...p.study, unfit: unfitIn(p, this.history(id, Infinity)) } } : {})
    return this.#save(p)
  }

  /**
   * The plan given another drawing of its part: each face it measures looked for there by what it is. { plan, lost: the
   * names of what is not on the new part }: with any lost, only done when a person says to leave them out (leave).
   */
  async retie(id, { step, file, leave = false }) {
    const p = this.#must(id)
    if (p.calls?.length) throw refuse('This plan has commands of the engine in it, which say where things are on the old CAD part: make it anew on the new one.', 409)
    const sha256 = await fingerprint(step)
    if (!sha256) throw refuse('The CAD part could not be read.')
    if (sha256 === p.part.sha256) return { plan: p, lost: [], same: true }
    const scratch = path.join(this.dirOf(id), `faces-${crypto.randomBytes(3).toString('hex')}.bin`)
    const old = `${scratch}.old`
    let got
    try {
      await this.readFaces({ step, file: scratch })
      await this.readFaces({ step: this.stepOf(id), file: old })
      got = await this.itemsOn({ file: scratch, was: old, items: measureOf(p) })
    } catch (err) {
      throw refuse(`${path.basename(file ?? step)} could not be read as a CAD part: ${err.message}`, 422)
    } finally {
      for (const f of [scratch, old]) fs.rmSync(f, { force: true })
    }
    // Without a datum the scan lies another way and every value is another one: that is a new plan, not this one with less in it.
    const { datums, ...items } = got.items
    if (datums === null) throw refuse(`${got.lost.filter((n) => /^datum [ABC]$/.test(n)).join(' and ')} of this plan ${got.lost.filter((n) => /^datum [ABC]$/.test(n)).length > 1 ? 'are' : 'is'} not on ${path.basename(file ?? step)} as the plan has it, and the scan is set by it. Check a scan against the new CAD part, pick its datums there and save a new plan.`, 409)
    if (got.lost.length && !leave) return { plan: p, lost: got.lost, asked: true }
    // Changed meanwhile: that change is not written over.
    if (this.get(id) !== p) throw refuse('The plan was changed meanwhile: try again.', 409)
    fs.copyFileSync(step, `${this.stepOf(id)}.new`)
    fs.renameSync(`${this.stepOf(id)}.new`, this.stepOf(id))
    return { plan: this.#save({ ...p, rev: p.rev + 1, changed: new Date().toISOString(), part: { file: path.basename(file ?? step), sha256, bytes: fs.statSync(step).size }, measure: { ...p.measure, ...items }, ...(datums ? { alignment: { ...p.alignment, datums } } : {}) }), lost: got.lost }
  }

  remove(id) {
    this.#must(id)
    fs.rmSync(this.dirOf(id), { recursive: true, force: true })
    this.plans.delete(id)
    for (const fn of this.listeners) fn(null)
  }

  /** Stopped after a part that did not pass, and let go on again by a person. */
  hold(id, held) {
    return this.#save({ ...this.#must(id), held })
  }
  release(id) {
    return this.#save({ ...this.#must(id), held: null })
  }
  /** A repeatability study (repeatability.js) begun with the next run, in place of the last one, or ended with what it found. */
  study(id, on) {
    const p = this.#must(id)
    const at = new Date().toISOString()
    if (on) return this.#save({ ...p, study: { from: at, to: null, unfit: [] } })
    if (!p.study || p.study.to) return p
    const ended = { ...p, study: { ...p.study, to: at } }
    return this.#save({ ...ended, study: { ...ended.study, unfit: unfitIn(ended, this.history(id, Infinity)) } })
  }
  /** Whether a next scan may be taken unasked (the inbox, a folder): not held, and where it stops at a part that does not pass, only once the last has ended. */
  ready(p, jobs) {
    return !p.held && (p.onFail !== 'stop' || !jobs.list().some((j) => j.plan?.id === p.id && ['queued', 'running'].includes(j.status)))
  }

  /** The runs made with it, newest first. */
  history(id, limit = HISTORY) {
    let text
    try {
      text = fs.readFileSync(path.join(this.dirOf(id), 'history.jsonl'), 'utf8')
    } catch {
      return []
    }
    const out = []
    // A number typed after a run stands in place of the run's own; the last typed counts.
    const named = new Map()
    for (const line of text.split('\n').reverse()) {
      if (!line.trim()) continue
      try {
        const l = JSON.parse(line)
        if (l.named) {
          if (!named.has(l.named)) named.set(l.named, l)
          continue
        }
        const now = named.get(l.job)
        if (now) l.serial = now.serial || undefined
        // Not in a line from before the person was kept.
        if (now && 'inspector' in now) l.inspector = now.inspector || undefined
        out.push(l)
      } catch {
        /* cut short */
      }
      if (out.length >= limit) break
    }
    return out
  }

  /**
   * A job with a plan has ended (jobs.js 'finished'): its line in the history, and what the plan says of a part that
   * does not pass. dir: the job's folder; result: its result.json, or null. Returns the line, with the drifts towards a limit this part brought (plancharts.js).
   */
  finished(job, { dir, result }) {
    const p = this.get(job.plan?.id)
    if (!p) return null
    const line = historyLine(job, result)
    if (line.pass !== true && p.onFail === 'aside') {
      try {
        line.aside = this.#setAside(p, job, dir)
      } catch (err) {
        this.log(`${job.name}: it could not be set aside: ${err.message}`)
      }
    }
    const drifting = () => driftsIn(chartsOf(p, this.history(p.id, Infinity)))
    const before = new Set(drifting().map((d) => `${d.id} ${d.towards}`))
    fs.appendFileSync(path.join(this.dirOf(p.id), 'history.jsonl'), `${JSON.stringify(line)}\n`)
    // Only what this part brought: one said already is not said at each next part.
    const drifts = drifting().filter((d) => !before.has(`${d.id} ${d.towards}`))
    for (const d of drifts) this.log(`Measuring plan “${p.name}”: ${d.name} drifts towards its ${d.towards} limit, ${d.perPart} a part over the last ${d.over} parts; no part has failed for it yet`)
    if (line.pass !== true && p.onFail === 'stop') this.hold(p.id, { at: line.at, job: job.id, name: job.name, why: line.error ? 'error' : line.pass === false ? 'fail' : 'untold' })
    else for (const fn of this.listeners) fn(p)
    return { ...line, drifts }
  }

  /** A part's serial number, or who measured it, typed after its run: its line in the history has it from here on. */
  numbered(job) {
    const p = this.get(job.plan?.id)
    if (!p) return
    const line = this.history(p.id, Infinity).find((l) => l.job === job.id)
    const { serial = '', inspector = '' } = job.fields ?? {}
    if (!line || ((line.serial ?? '') === serial && (line.inspector ?? '') === inspector)) return
    fs.appendFileSync(path.join(this.dirOf(p.id), 'history.jsonl'), `${JSON.stringify({ named: job.id, serial, inspector, at: new Date().toISOString() })}\n`)
    for (const fn of this.listeners) fn(p)
  }

  /** Where a plan's parts that do not pass are copied. */
  asideFolder = (p) => p.asideTo || path.join(this.dirOf(p.id), 'set-aside')

  #setAside(p, job, dir) {
    const to = freeName(this.asideFolder(p), job.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || job.id)
    fs.mkdirSync(to, { recursive: true })
    const input = path.join(dir, 'input')
    const out = path.join(dir, 'out')
    for (const from of [input, out])
      for (const f of fs.existsSync(from) ? fs.readdirSync(from) : []) {
        // The scan and the papers: not the CAD part, which the plan has, nor the engine's project.
        if (/\.(step|stp|bananascan)$/i.test(f) || !fs.statSync(path.join(from, f)).isFile()) continue
        fs.copyFileSync(path.join(from, f), path.join(to, f))
      }
    return to
  }
}
