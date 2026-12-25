// SPDX-License-Identifier: AGPL-3.0-only
// The routes of the measuring plans (plans.js, planruns.js; CAPTURE.md Y49):
//
//   GET    /api/plans                     the plans, each with its folder run and its last runs' tally
//   POST   /api/plans                     { job, name, onFail }: one made of what is measured on a finished check
//   GET    /api/plans/<id>                one, with its history
//   POST   /api/plans/<id>                { name, onFail, asideTo, scanName, tolerance, fromJob }: changed; fromJob: it takes the
//                                         list as it is on that job now
//   DELETE /api/plans/<id>
//   GET    /api/plans/<id>/history.csv
//   PUT    /api/plans/<id>/part?name=     the CAD part changed for the file sent; ?leave: what is not on it left out
//   POST   /api/plans/<id>/run            { folder, count, hours, fromNow }; { stop: true }
//   POST   /api/plans/<id>/release        go on after a part that did not pass
//   POST   /api/plans/<id>/study          { on }: a repeatability study begun, or ended (repeatability.js, Y93)
//   GET    /api/plans/<id>/study.csv

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { countOf } from './measureset.js'
import { chartsOf, lotCsv } from './plancharts.js'
import { historyCsv, planRef } from './plans.js'
import { studyCsv, studyFrom } from './repeatability.js'
import { shownStep } from './stepfaces.js'

const PATH = /^\/api\/plans(?:\/([\w-]+))?(?:\/(history\.csv|lot\.csv|study\.csv|part|run|release|study))?$/
const refuse = (why, status = 400) => Object.assign(new Error(why), { status })

/** A plan as the window lists it. */
export function planSummary(p, { runs, plans, history = plans.history(p.id) }) {
  const tally = { pass: 0, fail: 0, untold: 0, error: 0 }
  // A part run again, or measured again under its serial number, counts as it came out last.
  const seen = new Set()
  const partOf = (l) => (l.serial ? `no ${l.serial.toLowerCase()}` : l.job)
  for (const l of history) if (!seen.has(partOf(l)) && seen.add(partOf(l))) tally[l.error ? 'error' : l.pass === true ? 'pass' : l.pass === false ? 'fail' : 'untold']++
  return { id: p.id, name: p.name, rev: p.rev, changed: p.changed, part: p.part, alignment: p.alignment, tolerance: p.tolerance, fields: p.fields ?? {}, onFail: p.onFail, asideTo: p.asideTo, aside: plans.asideFolder(p), scanName: p.scanName ?? '', held: p.held, count: countOf(p.measure), items: Object.fromEntries(['points', 'faces', 'sizes'].map((k) => [k, p.measure[k].length])), run: runs.of(p.id), runs: history.length, tally, last: history[0] ? { at: history[0].at, scan: history[0].scan, job: history[0].job } : null }
}

export async function planRoutes({ req, res, p, m, url, send, readJson, receiveUpload, plans, runs, jobs, maxUpload }) {
  const mm = p.match(PATH)
  if (!mm) return false
  const [, id, what] = mm
  const say = (plan) => planSummary(plan, { runs, plans })
  /** What is measured on a finished check: { step, file, measure, tolerance }. */
  const ofJob = (jobId) => {
    const job = jobs.get(String(jobId ?? ''))
    if (!job) throw refuse('No such job', 404)
    const dir = jobs.dirOf(job.id)
    let result = null
    try {
      result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
    } catch {
      /* said below */
    }
    if (!result?.inspect?.verdict || ['queued', 'running'].includes(job.status)) throw refuse('A plan is made of a scan checked against its CAD part, once the check is finished.', 409)
    const step = shownStep(dir, result)
    if (!step) throw refuse('The CAD part this scan was checked against is no longer in the job.', 409)
    return { step, file: result.inspect.reference, measure: job.measure ?? result.measure, tolerance: result.tolerance?.T, fields: job.fields, scan: { units: job.units, sprayMm: job.sprayMm } }
  }
  try {
    if (!id) {
      if (m === 'GET') return send(res, 200, plans.list().map(say)), true
      if (m !== 'POST') return false
      const b = await readJson(req)
      return send(res, 200, say(await plans.create({ ...ofJob(b.job), name: b.name, onFail: b.onFail, asideTo: b.asideTo }))), true
    }
    const plan = plans.get(id)
    if (!plan) throw refuse('No such measuring plan.', 404)
    if (!what && m === 'GET') {
      const history = plans.history(id)
      return send(res, 200, { ...planSummary(plan, { runs, plans, history }), measure: plan.measure, history, charts: chartsOf(plan, plans.history(id, Infinity)), study: studyFrom(plan, plans.history(id, Infinity)) }), true
    }
    if (!what && m === 'POST') {
      const { fromJob, ...patch } = await readJson(req)
      delete patch.measure
      if (fromJob) {
        const from = ofJob(fromJob)
        // The list of a check against another drawing says where things are on that one.
        if (jobs.get(fromJob).plan?.id !== id) throw refuse('This part was not measured by this plan.', 409)
        Object.assign(patch, { measure: from.measure })
      }
      const now = plans.change(id, patch)
      if (fromJob) jobs.setPlan(fromJob, planRef(now))
      return send(res, 200, say(now)), true
    }
    if (!what && m === 'DELETE') {
      runs.stop(id, 'gone')
      plans.remove(id)
      return send(res, 200, { ok: true }), true
    }
    const csv = { 'history.csv': ['history', (_, lines) => historyCsv(lines)], 'lot.csv': ['lot', lotCsv], 'study.csv': ['repeatability', studyCsv] }[what]
    if (csv && m === 'GET') {
      const [name, of] = csv
      const body = Buffer.from(`\uFEFF${of(plan, plans.history(id, Infinity))}`)
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="plan-${what}"; filename*=UTF-8''${encodeURIComponent(`${plan.name} ${name}.csv`)}`, 'Cache-Control': 'no-store' })
      res.end(body)
      return true
    }
    if (what === 'part' && m === 'PUT') {
      const file = path.basename(url.searchParams.get('name') || 'part.step')
      if (!/\.(step|stp)$/i.test(file)) throw refuse('The CAD part is a STEP file.')
      const target = path.join(plans.dirOf(id), `new-${crypto.randomBytes(4).toString('hex')}.step`)
      try {
        await receiveUpload(req, res, target, `${target}.part`, maxUpload)
        if (!fs.existsSync(target)) return true // answered already: too large, or broken off
        const r = await plans.retie(id, { step: target, file, leave: url.searchParams.has('leave') })
        send(res, 200, { ...say(r.plan), lost: r.lost, asked: r.asked === true, same: r.same === true })
      } finally {
        fs.rmSync(target, { force: true })
      }
      return true
    }
    if (what === 'run' && m === 'POST') {
      const b = await readJson(req)
      if (b.stop === true) runs.stop(id)
      else runs.start(id, { folder: b.folder, count: b.count ?? null, hours: b.hours ?? null, fromNow: b.fromNow === true })
      return send(res, 200, say(plans.get(id))), true
    }
    if (what === 'study' && m === 'POST') return send(res, 200, say(plans.study(id, (await readJson(req)).on === true))), true
    if (what === 'release' && m === 'POST') return send(res, 200, say(plans.release(id))), true
    return false
  } catch (err) {
    if (!err.status) throw err
    send(res, err.status, { error: err.message })
    return true
  }
}
