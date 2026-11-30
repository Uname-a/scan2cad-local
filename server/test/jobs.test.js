// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The job queue with stand-in runners: runs and changes one at a time, a
// change that fails leaving the part as it stood, a job waiting for its
// axes letting the queue go on, runs again in other axes or units, and a
// service stopped in the middle of a change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore } from '../src/jobs.js'

const settings = { get: () => ({}) }
const finished = (over = {}) => ({ status: 'not_done', review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'profile', warnings: [], ...over })

/** A store over a fresh folder, with runners scripted per call. */
function store({ run = async () => finished(), edit = async () => finished() } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-jobs-'))
  const calls = []
  const s = new JobStore({
    dir,
    engine: null,
    settings,
    runners: {
      run: async (spec, ctx) => {
        calls.push({ kind: 'run', spec })
        const result = await run(spec, ctx)
        // As the pipeline does: a finished run leaves its result.json.
        if (result.status !== 'waiting') fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(result))
        return result
      },
      edit: async (spec, request, ctx) => {
        calls.push({ kind: 'edit', spec, request })
        return edit(spec, request, ctx)
      },
    },
  })
  return { s, dir, calls }
}

/** A job with an input file, started, and the queue left to finish. */
async function startedJob(s, opts = {}) {
  const job = s.create({ name: 'part.stl', ...opts })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  await settle(s)
  return s.get(job.id)
}

async function settle(s) {
  for (let i = 0; i < 200 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
}

test('a run finishes with its verdict; a change that fails leaves the part as it stood', async () => {
  const { s, calls } = store({
    edit: async () => {
      throw new Error('After the change there is no closed solid: nothing was exported. Try another value.')
    },
  })
  const job = await startedJob(s)
  assert.equal(job.status, 'not_done')
  assert.equal(job.result.withinT, 80)
  const finishedAt = job.finished
  s.edit(job.id, { edits: [{ type: 'feature', id: 1, value: 5 }] })
  assert.ok(['queued', 'running'].includes(s.get(job.id).status), 'the change waits its turn or runs')
  await settle(s)
  const after = s.get(job.id)
  assert.equal(after.status, 'not_done', 'back to how it stood')
  assert.equal(after.result.withinT, 80, 'its result kept')
  assert.match(after.error, /^The change was not made: After the change there is no closed solid/)
  assert.equal(after.before, undefined)
  assert.ok(after.finished >= finishedAt)
  assert.deepEqual(calls.map((c) => c.kind), ['run', 'edit'])
})

test('only a finished part can be changed, and a change not started can be cancelled', async () => {
  let release
  const { s } = store({ run: () => new Promise((r) => (release = () => r(finished()))) })
  const a = s.create({ name: 'a.stl' })
  fs.writeFileSync(s.inputPath(a.id, 'a.stl'), 'x')
  s.start(a.id)
  assert.throws(() => s.edit(a.id, { edits: [] }), /Only a finished part can be changed/)
  release()
  await settle(s)
  // Hold the queue with a second run, so the change waits behind it.
  const b = s.create({ name: 'b.stl' })
  fs.writeFileSync(s.inputPath(b.id, 'b.stl'), 'x')
  s.start(b.id)
  s.edit(a.id, { revert: true })
  assert.equal(s.get(a.id).status, 'queued')
  s.cancel(a.id)
  assert.equal(s.get(a.id).status, 'not_done', 'a change cancelled before it ran leaves the part as it was')
  release()
  await settle(s)
})

test('a job waiting for its axes lets the queue go on, and confirming runs it with them', async () => {
  const { s, calls } = store({
    run: async (spec) => (spec.checkAxes && !spec.axesConfirmed ? { status: 'waiting', warnings: [] } : finished()),
  })
  const waiting = s.create({ name: 'w.stl', checkAxes: true })
  fs.writeFileSync(s.inputPath(waiting.id, 'w.stl'), 'x')
  const other = s.create({ name: 'o.stl' })
  fs.writeFileSync(s.inputPath(other.id, 'o.stl'), 'x')
  s.start(waiting.id)
  s.start(other.id)
  await settle(s)
  assert.equal(s.get(waiting.id).status, 'waiting')
  assert.equal(s.get(waiting.id).stage, 'axes')
  assert.equal(s.get(other.id).status, 'not_done', 'the next job ran meanwhile')
  s.setAxes(waiting.id, { up: '+y', x: '+x' })
  await settle(s)
  const done = s.get(waiting.id)
  assert.equal(done.status, 'not_done')
  assert.deepEqual(done.orientation, { up: '+y', x: '+x' })
  const last = calls.at(-1).spec
  assert.equal(last.axesConfirmed, true)
  assert.deepEqual(last.orientation, { up: '+y', x: '+x' })
  // Turned again on screen: composed with the turn before; back to square, no turn kept.
  s.setAxes(waiting.id, { up: '-y', x: '+x' })
  await settle(s)
  assert.equal(s.get(waiting.id).orientation, null)
})

test('run again in other units', async () => {
  const { s, calls } = store()
  const job = await startedJob(s)
  assert.throws(() => s.rerunInUnits(job.id, 'furlong'), /Units are one of/)
  s.rerunInUnits(job.id, 'in')
  await settle(s)
  assert.equal(s.get(job.id).units, 'in')
  assert.equal(calls.at(-1).spec.units, 'in')
})

test('a change under way when the service stopped is not made: the part is as it stood', async () => {
  const { s, dir } = store()
  const job = await startedJob(s)
  s.edit(job.id, { instruction: 'make it 8 mm' })
  // As the service stopping now leaves it on disk: the change queued, the part's state kept in before.
  const saved = JSON.parse(fs.readFileSync(path.join(dir, job.id, 'job.json'), 'utf8'))
  assert.ok(['queued', 'running'].includes(saved.status))
  assert.equal(saved.stage, 'instruction')
  assert.equal(saved.before.status, 'not_done')
  const reopened = new JobStore({ dir, engine: null, settings, runners: { run: async () => finished(), edit: async () => finished() } })
  const back = reopened.get(job.id)
  assert.equal(back.status, 'not_done')
  assert.match(back.error, /stopped before the change was made/)
  await settle(s)
})

test('the part’s model spend adds up over its run and its changes, a failed change included; a changed part can be changed again', async () => {
  const usage = (cost, turns) => ({ usage: { cost, costKnown: true, turns } })
  let fail = false
  const { s } = store({
    run: async (spec, ctx) => {
      ctx.event(usage(0.3, 20))
      ctx.event(usage(0.72, 51)) // cumulative as the run goes: the last one counts
      return finished()
    },
    edit: async (spec, request, ctx) => {
      ctx.event(usage(0.05, 8))
      if (fail) throw new Error('the model found no way to make it')
      return finished({ status: 'changed' })
    },
  })
  const job = await startedJob(s)
  assert.deepEqual(s.summary(s.get(job.id)).spent, { cost: 0.72, costKnown: true, turns: 51, runs: 1 })
  s.edit(job.id, { instruction: 'make the arm 10 mm longer' })
  await settle(s)
  assert.equal(s.get(job.id).status, 'changed')
  fail = true
  s.edit(job.id, { instruction: 'and a hole' })
  await settle(s)
  const after = s.summary(s.get(job.id))
  assert.equal(after.status, 'changed', 'a changed part can be changed again; a failed change leaves it changed')
  assert.deepEqual(after.spent, { cost: 0.82, costKnown: true, turns: 67, runs: 3 })
  assert.deepEqual(after.usage, { cost: 0.05, costKnown: true, turns: 8 }, 'usage: the last run or change alone')
})

test('a run the app\'s stopping cut short: offered again from its checkpoint, or failed without one', async () => {
  const { s, dir } = store()
  const a = s.create({ name: 'a.stl' })
  const b = s.create({ name: 'b.stl' })
  for (const j of [a, b]) {
    fs.writeFileSync(s.inputPath(j.id, 'x.stl'), 'solid x')
    // As the app stopping mid-run leaves them on disk.
    const file = path.join(dir, j.id, 'job.json')
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), status: 'running', stage: 'model' }))
  }
  fs.writeFileSync(path.join(dir, a.id, 'checkpoint.json'), JSON.stringify({ turns: 12, usage: { cost: 0.31 }, savedAt: '2026-11-17T06:00:00Z', result: {}, tol: { T: 0.1 } }))
  fs.writeFileSync(path.join(dir, a.id, 'checkpoint.bananascan'), 'project')
  const calls = []
  const reopened = new JobStore({ dir, engine: null, settings, runners: { run: async (spec) => (calls.push(spec), fs.writeFileSync(path.join(spec.dir, 'result.json'), '{}'), finished()), edit: async () => finished() } })
  const ja = reopened.get(a.id)
  assert.equal(ja.status, 'interrupted')
  assert.deepEqual(ja.interrupted, { kind: 'run', turns: 12, savedAt: '2026-11-17T06:00:00Z', cost: 0.31 })
  assert.equal(reopened.summary(ja).interrupted.turns, 12)
  const jb = reopened.get(b.id)
  assert.equal(jb.status, 'failed')
  assert.match(jb.error, /stopped while this job ran/)
  assert.throws(() => reopened.resume(b.id), /Nothing was cut short/)
  // Picked up: the run is told to resume; afterwards it is a run like any.
  reopened.resume(a.id)
  await settle(reopened)
  assert.equal(calls[0].resume, true)
  assert.equal(reopened.get(a.id).status, 'not_done')
  assert.equal(reopened.get(a.id).interrupted, null)
  await settle(s)
})

test('a change the app\'s stopping cut short is kept in its words, and made again on asking', async () => {
  const { s, dir } = store()
  const job = await startedJob(s)
  s.edit(job.id, { instruction: 'make it 8 mm' })
  const edits = []
  const reopened = new JobStore({ dir, engine: null, settings, runners: { run: async () => finished(), edit: async (spec, request) => (edits.push(request), finished({ status: 'changed' })) } })
  const back = reopened.get(job.id)
  assert.equal(back.status, 'not_done')
  assert.deepEqual(back.interrupted.request, { instruction: 'make it 8 mm' })
  reopened.resume(job.id)
  await settle(reopened)
  assert.deepEqual(edits, [{ instruction: 'make it 8 mm' }])
  assert.equal(reopened.get(job.id).status, 'changed')
  assert.equal(reopened.get(job.id).interrupted, null)
  await settle(s)
})

test('a change tried first leaves the part as it stood, its effect kept beside it until a change is made', async () => {
  const preview = { edits: [{ type: 'feature', id: 1, value: 5 }], changes: ['Extrude 1 to 5 mm'], T: 0.2, before: { withinT: 80 }, after: { withinT: 83.5 }, solid: true, at: '2026-11-22T00:00:00Z' }
  const { s, calls } = store({ edit: async (spec, request) => (request.preview ? { status: 'preview', preview } : finished({ review: { withinT: 83.5 } })) })
  const job = await startedJob(s)
  const finishedAt = job.finished
  s.edit(job.id, { edits: preview.edits, preview: true })
  assert.equal(s.get(job.id).stage, 'try')
  await settle(s)
  const tried = s.get(job.id)
  assert.equal(tried.status, 'not_done', 'as it stood')
  assert.equal(tried.result.withinT, 80, 'its result kept')
  assert.equal(tried.finished, finishedAt, 'not finished again: nothing was made')
  assert.equal(tried.pending, undefined)
  assert.deepEqual(s.summary(tried).preview, preview)
  // Made: the change runs as any other, and what was tried goes.
  s.edit(job.id, { edits: preview.edits })
  assert.equal(s.summary(s.get(job.id)).preview, null)
  await settle(s)
  assert.equal(s.get(job.id).result.withinT, 83.5)
  assert.deepEqual(calls.map((c) => [c.kind, c.request?.preview === true]), [['run', false], ['edit', true], ['edit', false]])
})

test('the month spent with a local model first: no paid second opinion or fallback, and the limit is not 0 (AUDIT-2026-11-30 M2)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-jobs-'))
  const { recordSpend } = await import('../src/cost.js')
  recordSpend(dir, { id: 'earlier', usage: { cost: 5, costKnown: true } })
  const base = {
    pipeline: { useLlm: true },
    llm: { provider: 'local', model: 'qwen', maxCostUsd: 5, maxMonthUsd: 5 },
    reviewer: { enabled: true, provider: 'openrouter', model: 'm' },
    fallback: { enabled: true, provider: 'openrouter', model: 'm', cloudOk: true },
  }
  const monthly = { get: () => base, baseUrlFor: (p) => (p === 'openrouter' ? 'https://openrouter.ai/api/v1' : '') }
  let seen = null
  const s = new JobStore({ dir, engine: null, settings: monthly, runners: { run: async (spec, ctx) => ((seen = ctx.settings.get()), fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(finished())), finished()), edit: async () => finished() } })
  const job = s.create({ name: 'part.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  await settle(s)
  assert.ok(seen, 'the run was let through: its first model runs here')
  assert.ok(seen.llm.maxCostUsd > 0 && seen.llm.maxCostUsd < 0.01, `a limit that stops at the first paid call, not 0: ${seen.llm.maxCostUsd}`)
  assert.equal(seen.reviewer.enabled, false)
  assert.equal(seen.fallback.enabled, false)
})

test('a change that fails after writing some files puts the part’s files back as they stood (AUDIT-2026-11-30 J1)', async () => {
  let s
  ;({ s } = store({
    run: async (spec) => {
      fs.mkdirSync(path.join(spec.dir, 'out'), { recursive: true })
      fs.writeFileSync(path.join(spec.dir, 'out', 'part.step'), 'STEP as built')
      return finished({ finished: '2026-11-30T10:00:00.000Z' })
    },
    edit: async (spec) => {
      // The export got as far as the STEP, then failed.
      fs.writeFileSync(path.join(spec.dir, 'out', 'part.step'), 'STEP changed')
      throw new Error('The STL could not be written')
    },
  }))
  const job = await startedJob(s)
  s.edit(job.id, { edits: [{ type: 'feature', id: 1, value: 5 }] })
  await settle(s)
  const after = s.get(job.id)
  assert.match(after.error, /^The change was not made: The STL could not be written/)
  assert.equal(fs.readFileSync(path.join(s.dirOf(job.id), 'out', 'part.step'), 'utf8'), 'STEP as built')
  assert.equal(after.before, undefined)
  assert.equal(after.version, undefined, 'nothing of the change left on the job')
})

test('the queue says it is shorter only once the job is running: an engine switch waiting sees it busy (AUDIT-2026-11-30 J2)', async () => {
  const { s } = store()
  const seen = []
  s.on((msg) => {
    if (msg.type === 'queue') seen.push({ order: msg.queue.order.length, running: Boolean(s.running) })
  })
  await startedJob(s)
  const idle = seen.filter((x) => x.order === 0 && !x.running)
  // Only after the run ended may the queue look idle.
  assert.ok(seen.some((x) => x.order === 0 && x.running), 'the queue emptied while the job ran')
  assert.ok(idle.every((x) => seen.indexOf(x) > seen.findIndex((y) => y.running)), `idle only after the run: ${JSON.stringify(seen)}`)
})
