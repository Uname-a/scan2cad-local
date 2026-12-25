// SPDX-License-Identifier: AGPL-3.0-only
// "Model it by hand" (src/byhand.js, STUDIO.md W60): the run cut in two. The
// queue with stand-in runners: the scan prepared and the job waiting, the
// second half from Studio's project, and the job back to waiting with what was
// drawn kept, whatever stops that half. Then Studio on a scan with no part.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clearHalf, dropHandWork, handReady, handSteps, waitByHand } from '../src/byhand.js'
import { PageLostError } from '../src/engine.js'
import { JobStore } from '../src/jobs.js'
import { AUTOSAVE_FILE, Studio } from '../src/studio.js'

const settings = { get: () => ({ llm: { provider: 'openrouter', model: 'm' }, pipeline: { useLlm: true } }) }
const WORK = { project: 'work.bananascan', note: 'work.json', did: ['Add a feature: Sketch 1', 'Add a feature: Extrude 1'] }

/** A queue whose first half leaves a checkpoint as the pipeline does, and whose second is `second`. */
function store({ second = async () => ({ status: 'not_done', review: { withinT: 80 }, tolerance: { T: 0.1 }, route: 'hand', warnings: [] }) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-byhand-'))
  const specs = []
  const told = []
  const run = async (spec, ctx) => {
    specs.push({ ...spec, useLlm: ctx.settings.get().pipeline.useLlm })
    if (spec.handed) return second(spec, ctx)
    for (const f of ['checkpoint.json', 'checkpoint.bananascan']) fs.writeFileSync(path.join(spec.dir, f), '{}')
    return { status: spec.byHand ? 'byhand' : 'not_done', tolerance: { T: 0.1 }, warnings: [] }
  }
  const make = () => {
    const s = new JobStore({ dir, engine: null, settings, runners: { run } })
    s.on((m) => m.type === 'finished' && told.push(m.outcome))
    return s
  }
  return { s: make(), make, dir, specs, told }
}
async function settle(s) {
  for (let i = 0; i < 400 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
}
/** A job by this route, its scan prepared, and a project as Studio leaves it. */
async function prepared(s) {
  const job = s.create({ name: 'part.stl', route: 'hand' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  await settle(s)
  for (const f of [WORK.project, WORK.note]) fs.writeFileSync(path.join(s.dirOf(job.id), f), 'x')
  return s.get(job.id)
}

test('the route is kept with the job; a cleanup and a check against a CAD part have none', () => {
  const { s } = store()
  assert.deepEqual(s.create({ route: 'hand' }).llm, { provider: 'hand' })
  assert.equal(s.create({ route: 'hand', purpose: 'clean' }).llm, undefined)
  assert.equal(s.create({ route: 'hand', purpose: 'inspect' }).llm, undefined)
  assert.deepEqual(s.create({ route: 'hand', agent: 'external' }).llm, { provider: 'external' })
})

test('the scan is prepared with no AI model, and the job waits while the queue goes on', async () => {
  const { s, specs, told } = store()
  const job = await prepared(s)
  assert.deepEqual([job.status, job.stage, job.result, job.error], ['byhand', 'byhand', null, null])
  assert.ok(job.finished)
  assert.deepEqual([specs[0].byHand, specs[0].handed, specs[0].useLlm], [true, null, false])
  assert.deepEqual(told, ['byhand'])
  assert.equal(s.running, null)
})

test('handed over from Studio: the second half runs from its project, and the part is finished', async () => {
  const { s, specs } = store()
  const job = await prepared(s)
  const waited = job.finished
  s.finishByHand(job.id, WORK)
  await settle(s)
  const spec = specs.at(-1)
  assert.deepEqual([spec.byHand, spec.resume, spec.handed.project, spec.handed.did.length, spec.useLlm], [false, true, WORK.project, 2, false])
  assert.deepEqual([job.status, job.result.withinT, job.result.route, job.handed], ['not_done', 80, 'hand', undefined])
  assert.notEqual(job.finished, waited, 'made now: the session saved before is no longer offered')
  // Built again, its scan is prepared again and waits again, the part as it was kept as a version.
  s.start(job.id)
  await settle(s)
  assert.deepEqual([job.status, specs.at(-1).byHand], ['byhand', true])
})

test('a second half that fails, or is cancelled as it runs or waits, leaves the job waiting as it was', async () => {
  let go = null
  const { s, told } = store({ second: (spec, ctx) => new Promise((_, no) => { go = no; ctx.signal.addEventListener('abort', () => no(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))) }) })
  const job = await prepared(s)
  const waited = job.finished
  const as = (error) => {
    assert.deepEqual([job.status, job.stage, job.finished, job.handed, job.offered, job.error], ['byhand', 'byhand', waited, undefined, undefined, error])
    assert.ok(fs.existsSync(path.join(s.dirOf(job.id), WORK.project)))
  }
  s.finishByHand(job.id, WORK)
  while (!go) await new Promise((r) => setTimeout(r, 5))
  go(new Error('There is no closed solid.'))
  await settle(s)
  as('The part was not made: There is no closed solid.')
  go = null
  s.finishByHand(job.id, WORK)
  while (!go) await new Promise((r) => setTimeout(r, 5))
  go(new PageLostError('reverse_export_step'))
  await settle(s)
  as('The part was not made: The engine stopped while it was being finished. Update the part again.')
  s.finishByHand(job.id, WORK)
  await new Promise((r) => setTimeout(r, 30))
  s.cancel(job.id)
  await settle(s)
  as(null)
  s.setQueue({ paused: true })
  s.finishByHand(job.id, WORK)
  assert.equal(job.status, 'queued')
  s.cancel(job.id)
  as(null)
  assert.equal(job.resume, false)
  assert.deepEqual(told, ['byhand', 'failed', 'failed', 'cancelled'])
})

test('the app stopped: a second half that ran goes back to waiting, one in the queue is run', async () => {
  const { s, make, dir, specs } = store()
  const job = await prepared(s)
  const waited = job.finished
  s.setQueue({ paused: true })
  s.finishByHand(job.id, WORK)
  // Found queued at the next start: still held over from Studio.
  const again = make()
  assert.deepEqual([again.get(job.id).status, again.get(job.id).handed.project], ['queued', WORK.project])
  // The page's list of steps goes by it.
  assert.equal(again.summary(again.get(job.id)).handed, true)
  again.setQueue({ paused: false })
  await settle(again)
  assert.equal(specs.at(-1).handed.project, WORK.project)
  assert.equal(again.get(job.id).status, 'not_done')
  // Found running: cut short.
  const file = path.join(dir, job.id, 'job.json')
  fs.writeFileSync(file, JSON.stringify({ ...job, status: 'running' }))
  const cut = make().get(job.id)
  assert.deepEqual([cut.status, cut.finished, cut.handed], ['byhand', waited, undefined])
  assert.match(cut.error, /What you made in Studio is kept/)
})

test('refused: not waiting, nothing saved, the prepared scan gone; prepared again only once Studio let it go', async () => {
  const { s } = store()
  const job = await prepared(s)
  assert.throws(() => s.finishByHand(job.id, { ...WORK, project: 'none.bananascan' }), /not saved/)
  s.inStudio = (id) => id === job.id
  assert.throws(() => s.start(job.id), (e) => e.status === 409 && /open in Studio/.test(e.message))
  assert.throws(() => s.setAxes(job.id, { up: '+x', x: '+y' }), /open in Studio/)
  assert.deepEqual([job.status, job.orientation], ['byhand', null])
  s.inStudio = null
  fs.rmSync(path.join(s.dirOf(job.id), 'checkpoint.bananascan'))
  assert.throws(() => s.finishByHand(job.id, WORK), /prepare it again/)
  const other = s.create({ name: 'b' })
  assert.throws(() => s.finishByHand(other.id, WORK), /not waiting/)
})

test('the files of the halves: the points for the view, what a half that failed wrote, the session once it is used', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-byhand-'))
  fs.mkdirSync(path.join(dir, 'out'))
  const asked = []
  const result = await waitByHand({ dir, result: { tolerance: { T: 0.1 } }, bounds: { min: [0, 0, 0] }, tryCall: async (...a) => asked.push(a) })
  assert.deepEqual([result.status, result.bounds, asked[0][0], path.basename(asked[0][1].path)], ['byhand', { min: [0, 0, 0] }, 'export_cloud', 'scan-points.ply'])
  for (const f of ['a_prep.bananascan', 'a.step', 'a.stl']) fs.writeFileSync(path.join(dir, 'out', f), 'x')
  clearHalf(dir)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')), ['a_prep.bananascan'])
  assert.equal(handReady(dir), false)
  fs.writeFileSync(path.join(dir, 'w.json'), 'x')
  dropHandWork(dir, ['w.json', 'gone.json'])
  assert.equal(fs.existsSync(path.join(dir, 'w.json')), false)
  assert.deepEqual(handSteps(['a', 'a', '', 'b', 'a']), ['a', 'b', 'a'])
})

// ---- Studio on a scan with no part yet

/** Studio over a stand-in engine that holds what was added; a solid once an extrude is among it. */
function rig() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-byhand-'))
  const dir = path.join(root, 'j')
  fs.mkdirSync(dir)
  for (const f of ['checkpoint.json', 'checkpoint.bananascan']) fs.writeFileSync(path.join(dir, f), '')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ status: 'byhand', tolerance: { T: 0.1 } }))
  const job = { id: 'j', name: 'Scan', status: 'byhand', finished: 'f1' }
  const loads = []
  const waits = []
  const handed = []
  let made = []
  // The history begins again with a project opened.
  let had = 0
  const engine = {
    tools: new Map([['reverse_feature_add', { name: 'reverse_feature_add', title: 'Add a feature', inputSchema: { type: 'object', properties: { feature: { type: 'object' } } }, annotations: { readOnlyHint: false } }]]),
    ensurePage: async () => {},
    call: async (name, args) => {
      if (name === 'project_load') {
        loads.push(path.basename(args.path))
        made = fs.readFileSync(args.path, 'utf8').split(',').filter(Boolean)
        had = made.length
      }
      if (name === 'project_save') fs.writeFileSync(args.path, made.join())
      if (name === 'reverse_feature_add') made.push(args.feature.kind)
      if (name === 'history_checkpoint') return { json: { checkpoint: `c${made.length}`, steps: made.length - had } }
      if (name === 'reverse_body_compare') return { json: made.includes('extrude') ? { within: 500, read: 1000, rms: 0.2 } : {} }
      if (name === 'session_state') return { json: { plugins: { reverse: { bodies: made.includes('extrude') ? [{ id: 9, closed: true }] : [] } } } }
      if (name === 'reverse_feature_list') return { json: { features: made.map((kind, i) => ({ id: i + 1, name: `${kind} ${i + 1}`, kind, status: 'ok' })) } }
      if (/^reverse_export_/.test(name)) fs.writeFileSync(args.path, 'x')
      return { json: {} }
    },
  }
  const jobs = {
    get: () => job,
    dirOf: () => dir,
    engineFree: () => {},
    edit: () => assert.fail('there is no part to change'),
    finishByHand: (id, work) => (handed.push({ id, ...work, saved: fs.readFileSync(path.join(dir, work.project), 'utf8') }), Object.assign(job, { status: 'queued' })),
  }
  const waitForBodies = async (_, { solidMs }) => {
    waits.push(solidMs)
    if (!made.includes('extrude')) throw Object.assign(new Error('none'), { code: 'no_solid' })
    return { bodies: [{ closed: true, solids: 1 }] }
  }
  const studio = new Studio({ engine, jobs, steps: { waitForBodies, measure: async () => null, readFaces: async () => null } })
  return { studio, job, dir, loads, waits, handed, add: (kind) => studio.call('j', 'reverse_feature_add', { feature: { kind } }) }
}

test('Studio opens the prepared scan with nothing on it, its fit not known, and waits for no solid', async () => {
  const { studio, loads, waits } = rig()
  assert.equal(studio.view('j').canOpen, true)
  const { state, T } = await studio.open('j')
  assert.deepEqual([loads, waits, T], [['checkpoint.bananascan'], [0], 0.1])
  assert.deepEqual([state.byHand, state.features, state.bodies, state.fit, state.before, state.changed], [true, [], [], null, null, false])
  await assert.rejects(studio.keep('j'), (e) => e.code === 'unchanged' && /Nothing is modelled yet/.test(e.message))
  await studio.close()
})

test('no solid is waited for where nothing the scan has on it could make one (PARITY.md X1)', async () => {
  const { studio, waits, add } = rig()
  await studio.open('j')
  await studio.shape('j')
  await add('sketch')
  assert.equal((await studio.shape('j')).solid, false)
  assert.deepEqual(waits, [0, 0, 0])
  await add('extrude')
  assert.equal((await studio.shape('j')).solid, true)
  assert.ok(waits.at(-1) > 0)
  await studio.close()
})

test('a sketch alone is kept to go on from, and is no part; with a solid the job is handed over, the session kept until it is made', async () => {
  const { studio, job, dir, loads, handed, add } = rig()
  await studio.open('j')
  await add('sketch')
  assert.equal((await studio.shape('j')).solid, false)
  await studio.work
  assert.ok(fs.existsSync(path.join(dir, AUTOSAVE_FILE)))
  await assert.rejects(studio.keep('j'), (e) => e.code === 'no_solid' && /Extrude or Revolve/.test(e.message))
  await studio.leave()
  assert.equal(studio.view('j').autosave, true)
  await studio.open('j', { from: 'autosave' })
  assert.equal(loads.at(-1), AUTOSAVE_FILE)
  await add('extrude')
  const shape = await studio.shape('j')
  assert.deepEqual([shape.solid, shape.fit.withinT, shape.before], [true, 50, null])
  await studio.keep('j')
  assert.equal(studio.state(), null)
  assert.deepEqual([handed[0].id, handed[0].project, handed[0].saved, handed[0].did.length], ['j', AUTOSAVE_FILE, 'sketch,extrude', 2])
  // Not finished, the job waits again as it was: the session is offered again.
  job.status = 'byhand'
  assert.equal(studio.view('j').autosave, true)
  await studio.close()
})

test('discard keeps nothing, and the scan can be opened again', async () => {
  const { studio, job, dir, add } = rig()
  await studio.open('j')
  await add('extrude')
  await studio.shape('j')
  await studio.discard('j')
  assert.deepEqual([job.status, fs.existsSync(path.join(dir, AUTOSAVE_FILE)), studio.view('j').autosave, studio.view('j').canOpen], ['byhand', false, false, true])
  await studio.close()
})
