// SPDX-License-Identifier: AGPL-3.0-only
// Paid AI models are asked about where nobody pressed a button (STUDIO.md W77): a part from the inbox, a queue kept
// across a restart, a model changed since the press. It waits for the person's OK in its place, the others go past
// it, and no model is called. A press, whose model was named beside it, goes as before. Made-up models, never called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore } from '../src/jobs.js'
import { paidModels, recordSpend } from '../src/cost.js'
import { openScans } from '../src/openfiles.js'
import { ADDED } from '../src/addscan.js'

const PAID = 'OpenRouter · a/b'
const OTHER = 'OpenRouter · c/d'
const finished = (over = {}) => ({ status: 'done', review: { withinT: 80, rms: 0.05 }, tolerance: { T: 0.1 }, route: 'agent', warnings: [], finished: new Date().toISOString(), ...over })

/** A store whose runs only note what they would have used: seen [{ id, model (null: none), reviewer, fallback }]. */
function shop({ data = {}, run = async () => finished(), key = 'k', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-asks-')) } = {}) {
  const set = { llm: { provider: 'openrouter', model: 'a/b', maxCostUsd: 5, maxMonthUsd: 0 }, pipeline: { useLlm: true }, ...data }
  const settings = { get: () => set, keyFor: () => key, baseUrlFor: (p) => (p === 'custom' ? 'http://127.0.0.1:9/v1' : 'https://models.example/v1') }
  const seen = []
  const told = []
  const look = (id, ctx) => {
    const v = ctx.settings.get()
    return { id, model: v.pipeline.useLlm ? `${v.llm.provider}/${v.llm.model}` : null, reviewer: v.reviewer?.enabled === true, fallback: v.fallback?.enabled === true }
  }
  const open = () => {
    const s = new JobStore({
      dir,
      engine: null,
      settings,
      runners: {
        run: async (spec, ctx) => {
          seen.push({ ...look(spec.id, ctx), resume: spec.resume })
          const r = await run(spec, ctx, look)
          fs.mkdirSync(path.join(spec.dir, 'out'), { recursive: true })
          fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(r))
          return r
        },
        edit: async (spec, request, ctx) => (seen.push({ ...look(spec.id, ctx), request }), finished({ status: 'changed' })),
        clean: async (spec) => (seen.push({ id: spec.id, clean: true }), finished({ clean: { read: 1, kept: 1, steps: 0 } })),
      },
    })
    s.on((m) => m.type === 'asks' && told.push(m.id))
    return s
  }
  const s = open()
  const draft = (over = {}, at = s) => {
    const job = at.create({ name: 'gear.stl', ...over })
    fs.writeFileSync(at.inputPath(job.id, 'gear.stl'), 'solid g')
    return job.id
  }
  return { s, open, dir, set, settings, seen, told, draft }
}
/** Until nothing runs and nothing that may go waits. */
async function idle(s) {
  for (let i = 0; i < 400 && (s.running || s.queue.some((q) => !s.get(q.id)?.asks)); i++) await new Promise((r) => setTimeout(r, 5))
}
const logOf = (s, id) => fs.readFileSync(path.join(s.dirOf(id), 'log.jsonl'), 'utf8')

test('the paid models of a run: the one that makes the part, and the second opinion and fallback beside it', () => {
  const of = (s, opts) => paidModels({ get: () => s, baseUrlFor: () => 'https://models.example' }, opts)
  const on = { pipeline: { useLlm: true }, llm: { provider: 'openrouter', model: 'a/b' } }
  const both = { reviewer: { enabled: true, provider: 'openrouter', model: 'r' }, fallback: { enabled: true, provider: 'openrouter', model: 'f' } }
  assert.deepEqual(of(on), { main: PAID, others: [] })
  assert.deepEqual(of({ ...on, ...both }), { main: PAID, others: ['OpenRouter · r', 'OpenRouter · f'] })
  assert.deepEqual(of({ ...on, ...both }, { change: true }), { main: PAID, others: ['OpenRouter · f'] }, 'a change asks no second opinion')
  assert.deepEqual(of({ ...on, ...both, pipeline: { useLlm: false } }), { main: null, others: [] }, 'the built-in route asks neither')
  const local = { ...on, llm: { provider: 'local', model: 'q' } }
  assert.deepEqual(of({ ...local, ...both }), { main: null, others: ['OpenRouter · r'] }, 'a fallback in the cloud after a local model only where it was allowed')
  assert.deepEqual(of({ ...local, fallback: { ...both.fallback, cloudOk: true } }), { main: null, others: ['OpenRouter · f'] })
  assert.deepEqual(of({ ...on, llm: { provider: 'external' } }), { main: null, others: [] })
  assert.deepEqual(of({}), { main: null, others: [] })
})

test('a start nobody pressed for waits for an OK, in its place, and what is behind it goes on; the OK lets it go', async () => {
  const { s, seen, told, draft } = shop()
  const inbox = draft({ source: 'inbox' })
  const pressed = draft()
  const clean = draft({ purpose: 'clean' })
  const check = draft({ purpose: 'inspect' })
  s.start(inbox)
  s.start(pressed, { asked: true })
  for (const id of [clean, check]) s.start(id)
  await idle(s)
  assert.deepEqual(seen.map((x) => x.id), [pressed, clean, check], 'the others ran; what pays nothing is not asked about')
  const sum = s.summary(s.get(inbox))
  assert.deepEqual([sum.status, sum.asks], ['queued', [PAID]])
  assert.deepEqual(s.queueState().order, [inbox])
  assert.deepEqual(s.queueState().asks, [inbox])
  assert.deepEqual(told, [inbox], 'told once')
  assert.match(logOf(s, inbox), /Waiting for your OK: it would use OpenRouter · a\/b, which costs money/)
  // Not for a model not named, nor for a part that does not wait.
  assert.throws(() => s.allow([inbox], { models: [OTHER] }), (e) => e.status === 409 && /OpenRouter · a\/b/.test(e.message))
  assert.throws(() => s.allow([inbox]), { status: 409 })
  assert.throws(() => s.allow([pressed], { models: [PAID] }), { status: 409 })
  assert.throws(() => s.allow([inbox], { route: 'free' }), { status: 400 })
  s.allow([inbox], { models: [PAID] })
  await idle(s)
  assert.deepEqual([seen.at(-1).id, seen.at(-1).model, s.get(inbox).status], [inbox, 'openrouter/a/b', 'done'])
  assert.equal(s.get(inbox).agreed, undefined, 'the OK was for that run')
})

test('the built-in route in its place: nothing is paid; cancelled before it starts, a part is as it was', async () => {
  const { s, seen, draft } = shop({ data: { reviewer: { enabled: true, provider: 'openrouter', model: 'r' } } })
  const id = draft()
  s.start(id)
  assert.deepEqual(s.summary(s.get(id)).asks, [PAID, 'OpenRouter · r'])
  s.allow([id], { route: 'builtin' })
  await idle(s)
  assert.deepEqual([seen.at(-1).model, seen.at(-1).reviewer], [null, false])
  // A finished part, held in the queue: the built-in route chosen, then taken out again.
  const made = draft()
  s.start(made, { asked: true })
  await idle(s)
  s.setQueue({ paused: true })
  s.start(made)
  assert.ok(s.get(made).asks)
  s.allow([made], { route: 'builtin' })
  s.cancel(made)
  assert.deepEqual([s.get(made).status, s.get(made).llm, s.get(made).asks], ['done', null, undefined])
})

test('all that wait let go by one OK; cancelled or moved, one that waits is as any other in the queue', async () => {
  const { s, seen, draft } = shop()
  const ids = [draft(), draft(), draft()]
  for (const id of ids) s.start(id)
  assert.deepEqual(s.queueState().asks, ids)
  s.move(ids[2], 'top')
  s.cancel(ids[0])
  assert.deepEqual([s.get(ids[0]).status, s.get(ids[0]).asks], ['cancelled', undefined])
  s.allow(null, { models: [PAID] })
  await idle(s)
  assert.deepEqual(seen.map((x) => x.id), [ids[2], ids[1]])
  assert.throws(() => s.allow(null, { models: [PAID] }), /No part waits/)
})

test('picked up after a restart, a pressed run that would pay is asked about, and still is after another; one that pays nothing runs', async () => {
  const { s, open, dir, seen, draft } = shop()
  s.setQueue({ paused: true })
  const [pressed, unasked, free] = [draft(), draft(), draft({ route: 'builtin' })]
  s.start(pressed, { asked: true })
  s.start(unasked)
  s.start(free, { asked: true })
  assert.deepEqual(s.queueState().asks, [unasked], 'held, it says so at once')
  // As the version before left it: a queued job with no word of an agreement.
  const old = path.join(dir, pressed, 'job.json')
  const j = JSON.parse(fs.readFileSync(old, 'utf8'))
  assert.deepEqual(j.agreed, [PAID])
  s.closing = true
  let s2 = open()
  assert.deepEqual(s2.queueState().asks, [pressed, unasked])
  s2.closing = true
  delete j.agreed
  fs.writeFileSync(old, JSON.stringify(j))
  s2 = open()
  assert.deepEqual(s2.queueState().asks, [pressed, unasked])
  s2.setQueue({ paused: false })
  await idle(s2)
  assert.deepEqual(seen.map((x) => x.id), [free])
  assert.deepEqual(s2.queueState().order, [pressed, unasked])
  s2.allow([unasked], { models: [PAID] })
  await idle(s2)
  assert.deepEqual(seen.map((x) => x.id), [free, unasked])
})

test('the model switched after the press: asked where another paid one would be used; switched off, it goes', async () => {
  const { s, set, seen, told, draft } = shop()
  s.setQueue({ paused: true })
  const id = draft()
  s.start(id, { asked: true })
  assert.equal(s.summary(s.get(id)).asks, null)
  assert.deepEqual(s.summary(s.get(id)).pays, [PAID])
  set.llm = { ...set.llm, model: 'c/d' }
  s.settingsChanged()
  assert.deepEqual(s.summary(s.get(id)).asks, [OTHER])
  // The OK shown was for the one before: the page is told which it is now.
  assert.throws(() => s.allow([id], { models: [PAID] }), /c\/d/)
  set.llm = { ...set.llm, model: 'a/b' }
  s.settingsChanged()
  assert.equal(s.summary(s.get(id)).asks, null, 'back to the one agreed to')
  set.llm = { ...set.llm, model: 'c/d' }
  s.setQueue({ paused: false })
  await idle(s)
  assert.equal(seen.length, 0)
  set.pipeline = { useLlm: false }
  s.settingsChanged()
  await idle(s)
  assert.deepEqual([seen.length, seen[0].model], [1, null])
  assert.deepEqual(told, [id, id])
})

test('a model switched while the part is made: it goes on with the one it began with; switched off, it is off', async () => {
  let go
  const views = []
  const shopped = shop({
    run: async (spec, ctx, look) => {
      await new Promise((r) => (go = r))
      views.push(look(spec.id, ctx))
      return finished()
    },
  })
  const { s, set, draft } = shopped
  const during = async (change, before) => {
    before?.()
    go = null
    s.start(draft(), { asked: true })
    for (let i = 0; i < 200 && !go; i++) await new Promise((r) => setTimeout(r, 5))
    change()
    go()
    await idle(s)
    return views.at(-1)
  }
  const paid = { ...set.llm }
  assert.equal((await during(() => (set.llm = { ...paid, model: 'c/d' }))).model, 'openrouter/a/b')
  assert.equal((await during(() => (set.pipeline = { useLlm: false }), () => (set.llm = paid))).model, null)
  assert.equal((await during(() => (set.pipeline = { useLlm: true }))).model, null, 'begun on the built-in route, no model is paid')
  assert.equal((await during(() => (set.llm = paid), () => (set.llm = { ...paid, provider: 'custom', model: 'here' }))).model, 'custom/here')
  assert.equal((await during(() => (set.reviewer = { enabled: true, provider: 'openrouter', model: 'r' }))).reviewer, false)
})

test('a paid second opinion or fallback nobody was told of is left out, and the run goes on', async () => {
  const others = { reviewer: { enabled: true, provider: 'openrouter', model: 'r' }, fallback: { enabled: true, provider: 'openrouter', model: 'f', cloudOk: true } }
  const { s, seen, draft } = shop({ data: { llm: { provider: 'local', model: 'q' }, ...others } })
  const own = draft()
  s.start(own)
  await idle(s)
  assert.deepEqual([seen[0].model, seen[0].reviewer, seen[0].fallback], ['local/q', false, false])
  assert.match(logOf(s, own), /Left out of this run: OpenRouter · r and OpenRouter · f/)
  s.start(draft(), { asked: true })
  await idle(s)
  assert.deepEqual([seen[1].reviewer, seen[1].fallback], [true, true], 'named at the press, they are asked')
})

test('with no key to call the model by, or stopped first for the axes, nothing is asked', async () => {
  const none = shop({ key: '' })
  none.s.start(none.draft())
  await idle(none.s)
  assert.equal(none.seen.length, 1, 'it runs, to stop and say that a key is missing')
  const axes = shop({ run: async (spec) => (spec.axesConfirmed ? finished() : { status: 'waiting', warnings: [] }) })
  const id = axes.draft({ checkAxes: true })
  axes.s.start(id)
  await idle(axes.s)
  assert.equal(axes.s.get(id).status, 'waiting')
  axes.s.setAxes(id, { up: '+z', x: '+x' })
  await idle(axes.s)
  assert.equal(axes.s.get(id).status, 'done', 'confirming the axes is a press')
})

test('over the monthly limit the OK is refused and the part keeps waiting; the built-in route still goes', async () => {
  const { s, dir, set, seen, draft } = shop()
  const id = draft()
  s.start(id)
  set.llm = { ...set.llm, maxMonthUsd: 1 }
  recordSpend(dir, { id: 'x', usage: { cost: 2, costKnown: true } })
  assert.throws(() => s.allow([id], { models: [PAID] }), (e) => e.code === 'month-limit' && /monthly limit/.test(e.message))
  assert.deepEqual([s.get(id).status, s.queueState().asks], ['queued', [id]])
  s.allow([id], { route: 'builtin' })
  await idle(s)
  assert.equal(seen.at(-1).model, null)
})

test('a run cut short, picked up: a press goes on from its checkpoint; one that waits after a restart keeps it', async () => {
  const { s, open, dir, seen, draft } = shop()
  const id = draft()
  Object.assign(s.get(id), { status: 'interrupted', interrupted: { kind: 'run', turns: 3 } })
  fs.writeFileSync(path.join(dir, id, 'checkpoint.json'), JSON.stringify({ turns: 3 }))
  fs.writeFileSync(path.join(dir, id, 'checkpoint.bananascan'), 'x')
  s.setQueue({ paused: true })
  s.resume(id)
  s.closing = true
  const s2 = open()
  assert.deepEqual(s2.queueState().asks, [id])
  s2.setQueue({ paused: false })
  s2.allow([id], { models: [PAID] })
  await idle(s2)
  assert.deepEqual([seen[0].model, seen[0].resume], ['openrouter/a/b', true])
})

test('a change in words: a press names Settings’ model; the built-in route is no answer to one that waits', async () => {
  const { s, set, seen, draft } = shop()
  const id = draft()
  s.start(id, { asked: true })
  await idle(s)
  s.setQueue({ paused: true })
  s.edit(id, { instruction: 'make the holes Ø8' }, { asked: true })
  assert.equal(s.get(id).asks, undefined)
  set.llm = { ...set.llm, model: 'c/d' }
  s.settingsChanged()
  assert.deepEqual(s.get(id).asks, { models: [OTHER] })
  assert.throws(() => s.allow([id], { route: 'builtin' }), /in words/)
  s.setQueue({ paused: false })
  s.allow([id], { models: [OTHER] })
  await idle(s)
  assert.equal(seen.at(-1).model, 'openrouter/c/d')
  // By numbers, no model is asked: no OK either.
  s.edit(id, { edits: [] })
  await idle(s)
  assert.equal(seen.at(-1).request.edits.length, 0)
})

test('a scan opened from the file manager waits for an OK; a scan added names the model that may build the part again', async () => {
  const { s, dir, seen, draft } = shop()
  const file = path.join(dir, '..', `opened-${process.pid}.stl`)
  fs.writeFileSync(file, 'solid o')
  const [opened] = openScans(s, [file])
  fs.rmSync(file)
  await idle(s)
  assert.deepEqual([s.queueState().asks, seen.length], [[opened], 0])
  s.cancel(opened)
  const id = draft()
  s.start(id, { asked: true })
  await idle(s)
  const at = path.join(s.dirOf(id), ADDED, 'aaaa0001')
  fs.mkdirSync(at, { recursive: true })
  fs.writeFileSync(path.join(at, 'u.stl'), 'solid u')
  s.setQueue({ paused: true })
  s.addScan(id, { id: 'aaaa0001', file: 'u.stl' })
  assert.deepEqual([s.get(id).agreed, s.get(id).asks], [[PAID], undefined])
})
