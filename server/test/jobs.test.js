// SPDX-License-Identifier: AGPL-3.0-only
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
  assert.deepEqual(ja.interrupted, { kind: 'run', turns: 12, savedAt: '2026-11-17T06:00:00Z', cost: 0.31, stage: 'model' })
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
  s.start(job.id, { asked: true })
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

/** A job with an input file, not started. */
function drafted(s) {
  const job = s.create({ name: 'part.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  return job
}

/** A checkpoint on disk, as a run cut short leaves it. */
function keepCheckpoint(dir, id, turns = 9) {
  fs.writeFileSync(path.join(dir, id, 'checkpoint.json'), JSON.stringify({ turns, usage: { cost: 0.2 }, savedAt: '2026-11-30T08:00:00Z' }))
  fs.writeFileSync(path.join(dir, id, 'checkpoint.bananascan'), 'project')
}

test('a run cut short by a crash: what its model had spent is counted at the next start, once (AUDIT-2026-11-30 M3)', async () => {
  const { readLedger } = await import('../src/cost.js')
  let release
  const { s, dir } = store({
    run: (spec, ctx) =>
      new Promise((r) => {
        ctx.event({ usage: { cost: 4.1, costKnown: true, turns: 30 } })
        ctx.stage('model', 50)
        release = () => r(finished())
      }),
  })
  const job = drafted(s)
  s.start(job.id)
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 5))
  // The app gone now: on disk, the running job's record with its spend not yet counted.
  const reopened = new JobStore({ dir, engine: null, settings, runners: { run: async () => finished(), edit: async () => finished() } })
  const back = reopened.get(job.id)
  assert.equal(back.status, 'failed', 'no checkpoint: failed, as before')
  assert.deepEqual(back.spent, { cost: 4.1, costKnown: true, turns: 30, runs: 1 })
  assert.equal(back.uncounted, undefined)
  assert.deepEqual(readLedger(dir).map((e) => [e.id, e.cost]), [[job.id, 4.1]])
  // Started again: counted already, not twice.
  const again = new JobStore({ dir, engine: null, settings, runners: { run: async () => finished(), edit: async () => finished() } })
  assert.equal(again.get(job.id).spent.cost, 4.1)
  assert.equal(readLedger(dir).length, 1)
  release()
  await settle(s)
})

test('a change in words to a part built on the built-in route or by your own agent uses the model in Settings (AUDIT-2026-11-30 J8)', async () => {
  const withModel = { get: () => ({ pipeline: { useLlm: true }, llm: { provider: 'openrouter', model: 'm' } }), baseUrlFor: () => 'https://openrouter.ai/api/v1' }
  for (const how of [{ route: 'builtin' }, { agent: 'external' }]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-jobs-'))
    const seen = []
    const s = new JobStore({
      dir,
      engine: null,
      settings: withModel,
      runners: {
        run: async (spec, ctx) => (seen.push(ctx.settings.get()), fs.writeFileSync(path.join(spec.dir, 'result.json'), '{}'), finished()),
        edit: async (spec, request, ctx) => (seen.push(ctx.settings.get()), finished({ status: 'changed' })),
      },
    })
    const job = s.create({ name: 'part.stl', ...how })
    fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
    s.start(job.id, { asked: true })
    await settle(s)
    if (how.route) assert.equal(seen[0].pipeline.useLlm, false, 'built on the built-in route')
    else assert.equal(seen[0].llm.provider, 'external', 'built by your own agent')
    s.edit(job.id, { instruction: 'make the holes 8 mm' }, { asked: true })
    await settle(s)
    assert.equal(seen[1].pipeline.useLlm, true)
    assert.equal(seen[1].llm.provider, 'openrouter')
    assert.equal(s.get(job.id).status, 'changed')
  }
})

test('a resume cancelled while it waits keeps its pick-up offer (AUDIT-2026-11-30 J7)', async () => {
  let release = null
  const { s, dir } = store({ run: () => new Promise((r) => (release = () => r(finished()))) })
  const job = drafted(s)
  keepCheckpoint(dir, job.id)
  Object.assign(s.get(job.id), { status: 'paused', interrupted: { kind: 'run', turns: 9, savedAt: '2026-11-30T08:00:00Z', cost: 0.2, paused: true }, finished: '2026-11-30T08:00:01Z' })
  // Another run holds the queue, so the resume waits behind it.
  const other = drafted(s)
  s.start(other.id)
  s.resume(job.id)
  assert.equal(s.get(job.id).status, 'queued')
  s.cancel(job.id)
  const back = s.get(job.id)
  assert.equal(back.status, 'paused')
  assert.equal(back.interrupted.turns, 9)
  assert.equal(back.finished, '2026-11-30T08:00:01Z')
  assert.equal(back.offered, undefined)
  release()
  await settle(s)
  // Still to be picked up.
  release = null
  s.resume(job.id)
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 5))
  release()
  await settle(s)
  assert.equal(s.get(job.id).status, 'not_done')
})

test('a resume refused before it starts (no room on the disk) keeps its pick-up offer, and says why (AUDIT-2026-11-30 J7)', async () => {
  const runs = []
  const { s, dir } = store({ run: async (spec) => (runs.push(spec), finished()) })
  const job = drafted(s)
  keepCheckpoint(dir, job.id)
  Object.assign(s.get(job.id), { status: 'interrupted', interrupted: { kind: 'run', turns: 9, savedAt: '2026-11-30T08:00:00Z', cost: 0.2 } })
  s.free = () => 0
  const ended = []
  s.on((msg) => msg.type === 'finished' && ended.push(msg.outcome))
  s.resume(job.id)
  await settle(s)
  const back = s.get(job.id)
  assert.equal(runs.length, 0, 'never started')
  assert.equal(back.status, 'interrupted')
  assert.equal(back.interrupted.turns, 9)
  assert.match(back.error, /Not enough disk space/)
  assert.deepEqual(ended, ['failed'])
})

test('delete with a file of the part open elsewhere: refused, the part left as it is, never deleted for good (AUDIT-2026-11-30 J3)', async () => {
  const { s, dir } = store()
  const job = await startedJob(s)
  const rename = fs.renameSync
  fs.renameSync = (from, to) => {
    if (String(from).includes(job.id)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    return rename(from, to)
  }
  try {
    assert.throws(() => s.remove(job.id), (err) => err.code === 'busy' && /open in another program/.test(err.message))
  } finally {
    fs.renameSync = rename
  }
  assert.ok(s.get(job.id), 'still listed')
  assert.equal(s.get(job.id).status, 'not_done')
  assert.ok(fs.existsSync(path.join(dir, job.id, 'job.json')), 'its folder still there')
  // Closed elsewhere: deleted to the trash, and brought back.
  s.remove(job.id)
  assert.equal(s.get(job.id), null)
  assert.equal(s.restore(job.id).id, job.id)
})

test('one finished event per run or change; a rename saved afterwards is none (AUDIT-2026-11-30 J6)', async () => {
  const { s } = store({ edit: async () => finished({ status: 'changed' }) })
  const ended = []
  s.on((msg) => msg.type === 'finished' && ended.push([msg.outcome, msg.job.status]))
  const job = await startedJob(s)
  s.rename(job.id, 'bracket')
  s.edit(job.id, { instruction: 'make it 8 mm' })
  await settle(s)
  s.rename(job.id, 'bracket v2')
  assert.deepEqual(ended, [['made', 'not_done'], ['made', 'changed']])
})

test('the app quitting cuts a run short as a stop of the app does: offered from its checkpoint, not failed (hook for AUDIT-2026-11-30 J4)', async () => {
  const { s, dir } = store({
    run: (spec, ctx) =>
      new Promise((_, reject) => {
        ctx.stage('export', 92)
        keepCheckpoint(dir, spec.id, 4)
        ctx.signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' })))
      }),
  })
  const a = drafted(s)
  const b = drafted(s)
  s.start(a.id)
  s.start(b.id)
  // Under way: modelling, its checkpoint saved.
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, a.id, 'checkpoint.json')); i++) await new Promise((r) => setTimeout(r, 5))
  await s.shutDown()
  assert.equal(s.running, null)
  const cut = s.get(a.id)
  assert.equal(cut.status, 'interrupted')
  assert.equal(cut.interrupted.turns, 4)
  assert.equal(cut.interrupted.stage, 'export', 'the step it was at')
  assert.equal(cut.error, null)
  assert.equal(s.get(b.id).status, 'queued', 'the next did not start')
  // At the next start the one waiting is in the queue again, and the cut-short run on offer.
  const reopened = new JobStore({ dir, engine: null, settings, runners: { run: () => new Promise(() => {}), edit: async () => finished() } })
  assert.equal(reopened.get(a.id).status, 'interrupted')
  assert.ok(reopened.running?.id === b.id || reopened.queue.some((q) => q.id === b.id))
})

/** Every job of a folder a new service finds waiting, run: what each run was told. */
async function runAfterRestart(dir) {
  const specs = []
  const s = new JobStore({ dir, engine: null, settings, runners: { run: async (spec) => (specs.push(spec), fs.writeFileSync(path.join(spec.dir, 'result.json'), '{}'), finished()), edit: async () => finished() } })
  s.setQueue({ paused: false })
  await settle(s)
  return { s, specs }
}

test('the app quits while a resumed run still waits in the queue: at the next start it goes on from its checkpoint', async () => {
  // Behind a held queue, closed properly or not at all (a crash).
  for (const quit of [true, false]) {
    const { s, dir, calls } = store()
    const job = drafted(s)
    keepCheckpoint(dir, job.id)
    Object.assign(s.get(job.id), { status: 'paused', interrupted: { kind: 'run', turns: 9, savedAt: '2026-11-30T08:00:00Z', cost: 0.2, paused: true } })
    s.setQueue({ paused: true })
    s.resume(job.id)
    if (quit) await s.shutDown()
    const { s: next, specs } = await runAfterRestart(dir)
    assert.equal(calls.length, 0)
    assert.deepEqual(specs.map((x) => [x.id, x.resume]), [[job.id, true]])
    assert.equal(next.get(job.id).status, 'not_done')
  }
})

test('the app quits as a resumed run, or a part built again, is taken from the queue and waits for the engine: it waits in the queue at the next start', async () => {
  const { s, dir, calls } = store()
  const job = drafted(s)
  keepCheckpoint(dir, job.id)
  Object.assign(s.get(job.id), { status: 'paused', interrupted: { kind: 'run', turns: 9, savedAt: '2026-11-30T08:00:00Z', cost: 0.2, paused: true } })
  let free = null
  s.yieldEngine = () => new Promise((r) => (free = r))
  s.resume(job.id)
  assert.equal(s.get(job.id).status, 'queued')
  const closed = s.shutDown()
  free()
  await closed
  assert.equal(calls.length, 0, 'never started')
  const { s: next, specs } = await runAfterRestart(dir)
  assert.deepEqual(specs.map((x) => [x.id, x.resume]), [[job.id, true]])
  // A finished part queued to be built again, likewise; cancelled at the next start, it is as it was.
  next.yieldEngine = () => new Promise((r) => (free = r))
  next.start(job.id)
  next.setQueue({ paused: true })
  const again = next.shutDown()
  free()
  await again
  const last = new JobStore({ dir, engine: null, settings, runners: {} })
  assert.deepEqual([last.get(job.id).status, last.get(job.id).resume, last.queueState().order], ['queued', false, [job.id]])
  last.cancel(job.id)
  assert.deepEqual([last.get(job.id).status, last.get(job.id).offered], ['not_done', undefined])
})

test('the app stops as a job is taken from the queue: at the next start it is still the first of those waiting', async () => {
  // Closed properly, or not at all (a crash) while the job waits for the engine.
  for (const quit of [true, false]) {
    const { s, dir, calls } = store()
    s.setQueue({ paused: true })
    const [a, b, c] = ['a.stl', 'b.stl', 'c.stl'].map((name) => {
      const j = s.create({ name })
      fs.writeFileSync(s.inputPath(j.id, name), 'solid x')
      s.start(j.id)
      return j
    })
    // The last made goes first, so that its age does not put it back there.
    s.move(c.id, 'top')
    let free = null
    s.yieldEngine = () => new Promise((r) => (free = r))
    s.setQueue({ paused: false })
    assert.equal(s.queueState().running, c.id)
    assert.deepEqual(s.queueState().order, [a.id, b.id], 'the one taken is not shown as waiting')
    if (quit) {
      const closed = s.shutDown()
      free()
      await closed
    }
    assert.equal(calls.length, 0, 'never started')
    const { specs } = await runAfterRestart(dir)
    assert.deepEqual(specs.map((x) => x.id), [c.id, a.id, b.id], quit ? 'quit' : 'crash')
  }
})

test('a part open in Banana Scan holds the engine whatever the queue says; let go, the queue goes on (AUDIT-2026-11-30 J9)', async () => {
  const { s } = store()
  let held = 'a part is open in Banana Scan'
  s.engineHeld = () => held
  const job = s.create({ name: 'part.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  // A set time, the tray or the command line releasing the queue does not start it.
  s.setQueue({ paused: false })
  await settle(s)
  assert.equal(s.get(job.id).status, 'queued')
  held = null
  s.engineFree()
  await settle(s)
  assert.equal(s.get(job.id).status, 'not_done')
})

test('a run under a monthly limit is told its own limit and what the month has left, apart (AUDIT-2026-11-30 M5)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-jobs-'))
  const { recordSpend } = await import('../src/cost.js')
  const { resumedCostLimit } = await import('../src/pipeline.js')
  recordSpend(dir, { id: 'earlier', usage: { cost: 2, costKnown: true } })
  const base = { pipeline: { useLlm: true }, llm: { provider: 'openrouter', model: 'm', maxCostUsd: 5, maxMonthUsd: 5 } }
  const monthly = { get: () => base, baseUrlFor: () => 'https://openrouter.ai/api/v1' }
  let seen = null
  const s = new JobStore({ dir, engine: null, settings: monthly, runners: { run: async (spec, ctx) => ((seen = ctx.settings.get()), fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(finished())), finished()), edit: async () => finished() } })
  const job = drafted(s)
  s.start(job.id, { asked: true })
  await settle(s)
  assert.equal(seen.llm.maxCostUsd, 3, 'held to what the month has left')
  assert.equal(seen.llm.runLimitUsd, 5)
  assert.equal(seen.llm.monthLeftUsd, 3)
  // Picked up after $2 spent (counted in the month already): $3 left of the run's own, $3 of the month's — not $1.
  assert.equal(resumedCostLimit(seen.llm, { cost: 2, costKnown: true }), 3)
})

test('a finished part that cannot be kept as a version is not built again: refused, the part as it was (AUDIT-2026-11-30 J10)', async () => {
  // A result with its time, as the pipeline writes it: a state of the part to keep (versions.js).
  const { s, calls } = store({ run: async () => finished({ finished: '2026-11-30T10:00:00.000Z' }) })
  const job = await startedJob(s)
  s.free = () => 0
  assert.throws(() => s.rerunInUnits(job.id, 'in'), /could not be kept as a version, so it is not built again: Not enough disk space/)
  const after = s.get(job.id)
  assert.equal(after.status, 'not_done')
  assert.equal(after.result.withinT, 80)
  assert.equal(after.units, null, 'the units as they were')
  assert.equal(calls.length, 1, 'no second run')
})

test('a finished part queued to build again and cancelled before it starts is as it was, not "cancelled" (AUDIT-2026-11-30 J10)', async () => {
  let release = null
  const { s } = store({ run: () => new Promise((r) => (release = () => r(finished()))) })
  const busy = drafted(s)
  const job = drafted(s)
  s.start(job.id)
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 5))
  release()
  await settle(s)
  const was = structuredClone(s.get(job.id))
  assert.equal(was.status, 'not_done')
  // Another run holds the queue; the part turned on screen and queued behind it, then cancelled.
  release = null
  s.start(busy.id)
  s.setAxes(job.id, { up: '+y', x: '+x' })
  assert.equal(s.get(job.id).status, 'queued')
  s.cancel(job.id)
  const back = s.get(job.id)
  assert.equal(back.status, 'not_done')
  assert.deepEqual(back.result, was.result)
  assert.equal(back.finished, was.finished)
  assert.equal(back.orientation, null, 'the turn not built is not kept')
  assert.equal(back.offered, undefined)
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 5))
  release()
  await settle(s)
  // Refused as it starts (no room on the disk for the run): as it was too, with why. Kept as a version already, the
  // part needs no room for that.
  s.free = () => 0
  s.start(job.id)
  await settle(s)
  const refused = s.get(job.id)
  assert.equal(refused.status, 'not_done')
  assert.deepEqual(refused.result, was.result)
  assert.match(refused.error, /Not enough disk space for this run/)
})

test('hints added while a run is paused: its pick-up goes on without them and says so; they stay marked changed (AUDIT-2026-11-30 J10)', async () => {
  const specs = []
  const { s, dir } = store({ run: async (spec) => (specs.push(spec), finished()) })
  const job = drafted(s)
  keepCheckpoint(dir, job.id)
  Object.assign(s.get(job.id), { status: 'paused', frame: { up: '+z', x: '+x' }, interrupted: { kind: 'run', turns: 9, savedAt: '2026-11-30T08:00:00Z', cost: 0.2, paused: true } })
  Object.assign(s.get(job.id), { hintsChanged: true, calipersChanged: true })
  s.resume(job.id)
  await settle(s)
  assert.equal(specs.length, 1)
  assert.equal(specs[0].resume, true)
  assert.deepEqual(specs[0].changedSince, ['hints', 'calipers'])
  assert.equal(s.get(job.id).hintsChanged, true, 'still to be used by a run from the start')
  assert.equal(s.get(job.id).calipersChanged, true)
  // A run from the start takes them.
  s.start(job.id)
  await settle(s)
  assert.equal(specs[1].changedSince, undefined)
  assert.equal(s.get(job.id).hintsChanged, false)
  const { changedWords } = await import('../src/pipeline.js')
  assert.equal(changedWords(['hints', 'calipers', 'prepare']), "hints, caliper readings and scan's preparation")
  assert.equal(changedWords([]), '')
})

test('a delete empties the trash of what is past its days, never the part just deleted (AUDIT-2026-11-30 J10)', async () => {
  const { s, dir } = store()
  const old = path.join(dir, '.trash', 'old-job')
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(path.join(old, 'deleted-at.txt'), new Date(Date.now() - 400 * 864e5).toISOString())
  const recent = path.join(dir, '.trash', 'recent-job')
  fs.mkdirSync(recent, { recursive: true })
  fs.writeFileSync(path.join(recent, 'deleted-at.txt'), new Date().toISOString())
  const job = drafted(s)
  s.remove(job.id)
  assert.ok(!fs.existsSync(old), 'past its days: gone')
  assert.ok(fs.existsSync(recent))
  assert.ok(fs.existsSync(path.join(dir, '.trash', job.id)), 'the part just deleted can be brought back')
})

test('a pause asked is told on a signal, which a pause called off makes afresh (AUDIT-2026-11-30 L6)', async () => {
  let ctxSeen = null
  let release = null
  const { s } = store({ run: (spec, ctx) => ((ctxSeen = ctx), new Promise((r) => (release = () => r(finished())))) })
  const job = drafted(s)
  s.start(job.id)
  for (let i = 0; i < 100 && !release; i++) await new Promise((r) => setTimeout(r, 5))
  const first = ctxSeen.pause.signal
  assert.equal(first.aborted, false)
  s.pause(job.id)
  assert.equal(first.aborted, true)
  s.resume(job.id)
  assert.equal(ctxSeen.pause.signal.aborted, false, 'called off: a fresh signal')
  release()
  await settle(s)
})

test('a new job is named by this computer’s day and time, not UTC’s (AUDIT-2026-11-30 V12)', async () => {
  const { jobStamp } = await import('../src/jobs.js')
  assert.equal(jobStamp(new Date(2026, 10, 30, 18, 30, 5)), '20261130-183005')
  assert.equal(jobStamp(new Date(2026, 0, 2, 3, 4, 5)), '20260102-030405')
  const { s } = store()
  const before = jobStamp()
  const job = s.create({ name: 'part.stl' })
  assert.ok(job.id.slice(0, 8) === before.slice(0, 8) || job.id.slice(0, 8) === jobStamp().slice(0, 8), job.id)
})

test('a run whose engine page lost its session keeps its checkpoint, offered to pick up (AUDIT-2026-11-30 J11)', async () => {
  const { s } = store({
    run: async (spec) => {
      fs.writeFileSync(path.join(spec.dir, 'checkpoint.bananascan'), 'project')
      fs.writeFileSync(path.join(spec.dir, 'checkpoint.json'), JSON.stringify({ result: {}, tol: { T: 0.1 }, turns: 7 }))
      throw Object.assign(new Error('The engine page was loaded again and lost the part: pick it up from its checkpoint.'), { code: 'page_lost' })
    },
  })
  const job = await startedJob(s)
  assert.equal(job.status, 'failed')
  assert.match(job.error, /lost the part/)
  assert.equal(job.interrupted?.pageLost, true)
  assert.equal(job.interrupted?.turns, 7)
})
