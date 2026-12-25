// SPDX-License-Identifier: AGPL-3.0-only
// The routes of a STEP with what is chosen in it (stepchosen.js, PARITY.md X39):
//
//   GET  /api/jobs/<id>/step          the bodies in the finished part's STEP, and the coordinate systems it can be written in
//   POST /api/jobs/<id>/step          { bodies, what, schema, names, colours, units, system }: the STEP, made of that one
//   POST /api/jobs/<id>/studio/step   the same of the part as it stands in Studio, bodies by the engine's numbers
//
// The file is the answer; nothing of it stays with the part.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { stepOf } from './partsout.js'
import { SCANNER, intoSystem, stepBodies, stepChoice } from './stepchosen.js'
import { stepChosenApart } from './scanwork.js'

const PATH = /^\/api\/jobs\/([\w-]+)\/(studio\/)?step$/
const refuse = (why, status) => Object.assign(new Error(why), { status })

/** The finished part's own record: the job holds a few figures of it only. */
const recordOf = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
  } catch {
    return null
  }
}

/** What a finished part's STEP can be written in beside the axes its files have: { systems: names, scanner: whether those are the scanner's }. */
function systemsIn(result) {
  const scanner = result?.exportFrame === 'scan'
  return { systems: [...(result?.systems ?? []).map((s) => s.name), ...(!scanner && result?.frame?.rotation ? [SCANNER] : [])], scanner }
}

/** What a file is called after what was chosen: part_surfaces_in.step; its bodies' names are in it. */
export const chosenName = (base, { what, units, bodies, system }) => `${base}${bodies ? '_chosen' : ''}${system ? `_${system.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')}` : ''}${what === 'surfaces' ? '_surfaces' : ''}${units === 'in' ? '_in' : ''}.step`

/** True where the request was one of these, answered. */
export async function stepRoutes({ req, res, p, m, send, sendFile, readJson, jobs, studio, fileName, schema, conflicts }) {
  const mm = p.match(PATH)
  if (!mm || (m !== 'POST' && (m !== 'GET' || mm[2]))) return false
  const job = jobs.get(mm[1])
  const dir = job && path.join(jobs.dirOf(job.id), `.step-${crypto.randomBytes(6).toString('hex')}`)
  try {
    if (!job) throw refuse('No such job', 404)
    const step = mm[2] ? null : stepOf(job)
    const from = step && path.join(jobs.dirOf(job.id), 'out', step)
    if (!mm[2] && (!from || !fs.existsSync(from))) throw job.status === 'running' ? refuse('The part is being worked on: ask again when it is done.', 409) : refuse('This part has no STEP file.', 404)
    if (m === 'GET') return (send(res, 200, { file: step, bodies: stepBodies(fs.readFileSync(from, 'latin1')), schema: schema(), ...systemsIn(recordOf(jobs.dirOf(job.id))) }), true)
    const { bodies = null, ...rest } = await readJson(req)
    const choice = stepChoice({ schema: schema(), ...rest, title: null, bodies })
    fs.mkdirSync(dir, { recursive: true })
    const made = mm[2] ? (await studio.exportStep(job.id, { ...choice, dir })).file : path.join(dir, 'chosen.step')
    if (!mm[2]) await stepChosenApart({ from, to: made, choice, move: intoSystem(choice.system, choice.system && recordOf(jobs.dirOf(job.id))) })
    const base = mm[2] ? fileName(job.name) : path.parse(step).name
    sendFile(res, chosenName(base, choice), 'application/step', fs.readFileSync(made))
  } catch (err) {
    send(res, err.status ?? (conflicts.has(err.code) ? 409 : 400), { error: err.message, code: err.code ?? null, ...(err.state ? { state: err.state } : {}) })
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
  return true
}
