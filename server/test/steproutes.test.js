// SPDX-License-Identifier: AGPL-3.0-only
// The routes of a STEP with what is chosen in it (steproutes.js, PARITY.md X39), and what its form asks for.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-step-svc-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const { Studio } = await import('../src/studio.js')
const { stepBodies } = await import('../src/stepchosen.js')
const { choiceOf, writable } = await import('../public/stepform.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')
const post = (p, body = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const nameOf = (r) => decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition'))[1])

const k = await OcctKernel.init()
const doc = k.createXCAFDocument()
doc.addShape(k.makeBox(10, 10, 10), { name: 'Base', color: [1, 0, 0] })
doc.addShape(k.makeSphere(4), { name: 'Ball' })
const STEP = doc.exportSTEP({})

test('the finished part’s STEP again, with what was chosen in it; its own file and folder as they were', async () => {
  const id = (await (await post('/api/jobs', { name: 'Flange.stl' })).json()).id
  assert.equal((await fetch(`${base}/api/jobs/${id}/step`)).status, 404)
  const out = path.join(svc.jobs.dirOf(id), 'out')
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'Flange.step'), STEP)
  Object.assign(svc.jobs.get(id), { status: 'done', outputs: ['Flange.step', 'Flange_whole.step'] })
  const has = await (await fetch(`${base}/api/jobs/${id}/step`)).json()
  assert.deepEqual([has.file, has.schema, has.bodies.map((b) => [b.n, b.name, b.colour])], ['Flange.step', 'AP214', [[1, 'Base', '#ff0000'], [2, 'Ball', null]]])
  const before = fs.readdirSync(svc.jobs.dirOf(id))
  const r = await post(`/api/jobs/${id}/step`, { bodies: [2], what: 'surfaces', schema: 'AP242', units: 'in' })
  assert.equal(r.status, 200)
  assert.equal(nameOf(r), 'Flange_chosen_surfaces_in.step')
  const text = await r.text()
  assert.deepEqual(stepBodies(text), [{ n: 1, name: 'Ball', colour: null, surface: true }])
  assert.match(text, /AP242/)
  assert.equal(nameOf(await post(`/api/jobs/${id}/step`)), 'Flange.step')
  // The coordinate systems its record names, and the scanner’s.
  assert.deepEqual([has.systems, has.scanner], [[], false])
  fs.writeFileSync(path.join(svc.jobs.dirOf(id), 'result.json'), JSON.stringify({ exportFrame: 'run', frame: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 7] }, systems: [{ name: 'Jig/1', origin: [5, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }] }))
  assert.deepEqual((await (await fetch(`${base}/api/jobs/${id}/step`)).json()).systems, ['Jig/1', 'scanner'])
  const jig = await post(`/api/jobs/${id}/step`, { bodies: [1], system: 'Jig/1' })
  assert.equal(nameOf(jig), 'Flange_chosen_Jig-1.step')
  const { xmin, zmin } = k.getBoundingBox(k.importStep(await jig.text()))
  assert.ok(Math.abs(xmin + 5) < 1e-3 && Math.abs(zmin) < 1e-3, `${xmin} ${zmin}`)
  assert.equal((await post(`/api/jobs/${id}/step`, { system: 'Other' })).status, 400)
  fs.rmSync(path.join(svc.jobs.dirOf(id), 'result.json'))
  const no = await post(`/api/jobs/${id}/step`, { bodies: [7] })
  assert.deepEqual([no.status, (await no.json()).error], [400, 'There is no body 7 in this STEP.'])
  assert.equal((await post(`/api/jobs/${id}/step`, { units: 'ft' })).status, 400)
  assert.equal((await post('/api/jobs/nope/step')).status, 404)
  assert.deepEqual(fs.readdirSync(svc.jobs.dirOf(id)), before)
  assert.equal(fs.readFileSync(path.join(out, 'Flange.step'), 'utf8'), STEP)
})

test('the part as it stands in Studio: the engine asked for the bodies by its numbers, and only while it is open', async (t) => {
  const id = (await (await post('/api/jobs', { name: 'Lid.stl' })).json()).id
  const no = await post(`/api/jobs/${id}/studio/step`)
  assert.deepEqual([no.status, (await no.json()).code], [409, 'ended'])
  const asked = []
  t.mock.method(Studio.prototype, 'exportStep', async (job, { dir, ...choice }) => {
    asked.push([job, choice])
    fs.writeFileSync(path.join(dir, 'part.step'), STEP)
    return { file: path.join(dir, 'part.step') }
  })
  const r = await post(`/api/jobs/${id}/studio/step`, { bodies: [12, 13.01], colours: false })
  assert.equal(r.status, 200)
  assert.equal(nameOf(r), 'Lid_chosen.step')
  assert.deepEqual(asked, [[id, { bodies: [12, 13.01], what: 'solids', schema: 'AP214', names: true, colours: false, units: 'mm', title: null, system: null }]])
  assert.deepEqual(fs.readdirSync(svc.jobs.dirOf(id)).filter((f) => f.startsWith('.step-')), [])
})

test('the form asks for the bodies ticked, and for none by number where all are', () => {
  const rest = { what: 'solids', schema: 'AP214', units: 'mm', names: true, colours: true }
  assert.equal(choiceOf([{ key: 1, on: true }, { key: 2, on: true }], rest).bodies, null)
  assert.deepEqual(choiceOf([{ key: 1, on: false }, { key: 2, on: true }], rest), { bodies: [2], ...rest })
  assert.equal(choiceOf([], { ...rest, system: 'Jig' }).system, 'Jig')
})

test('Studio offers the bodies a STEP can hold, and names those it cannot', () => {
  const bodies = [{ id: 4, name: 'Plate', solid: true }, { id: 6, name: 'Sheet', solid: false }, { id: 9, name: 'Net', solid: false }]
  const got = writable({ bodies, features: [{ id: 9, kind: 'network' }, { id: 6, kind: 'surface' }] })
  assert.deepEqual([got.taken.map((b) => b.name), got.left.map((b) => b.name)], [['Plate', 'Net'], ['Sheet']])
})
