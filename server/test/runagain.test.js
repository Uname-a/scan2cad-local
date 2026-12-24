// SPDX-License-Identifier: AGPL-3.0-only
// Run again with another model, and two runs side by side (AUDIT F5); the
// monthly limit stopping a new run, and a run's own limit held to what the
// month has left (AUDIT F3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore } from '../src/jobs.js'
import { clock, compareRuns, money, runFacts } from '../src/compare.js'
import { paidModels as paidHere, recordSpend } from '../src/cost.js'
import { PROVIDERS } from '../src/providers.js'
import { modelNext, paidModels, paidWords } from '../public/whichmodel.js'

const finished = (over = {}) => ({ status: 'done', review: { withinT: 80, rms: 0.05 }, tolerance: { T: 0.1 }, route: 'agent', warnings: [], ...over })

function store({ run = async () => finished(), base = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-again-'))
  const data = { llm: { provider: 'openrouter', model: 'openai/gpt-6.1-sol', maxCostUsd: 5, maxMonthUsd: 0 }, pipeline: { useLlm: true }, ...base }
  const settings = { get: () => data, keyFor: () => 'k', baseUrlFor: () => '' }
  const seen = []
  const s = new JobStore({
    dir,
    engine: null,
    settings,
    runners: {
      run: async (spec, ctx) => {
        const view = ctx.settings.get()
        seen.push({ id: spec.id, llm: { ...view.llm }, useLlm: view.pipeline.useLlm, key: ctx.settings.keyFor('openrouter') })
        const result = await run(spec, ctx)
        fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(result))
        return result
      },
      edit: async (spec, request, ctx) => {
        const view = ctx.settings.get()
        seen.push({ id: spec.id, request, llm: { ...view.llm }, useLlm: view.pipeline.useLlm })
        return finished()
      },
    },
  })
  return { s, dir, data, seen }
}

async function settle(s) {
  for (let i = 0; i < 200 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
}

async function builtJob(s, opts = {}) {
  const job = s.create({ name: 'gear.stl', description: 'Material: Steel.', tolerance: 0.1, ...opts })
  fs.writeFileSync(s.inputPath(job.id, 'gear.stl'), 'solid g')
  s.start(job.id, { asked: true })
  await settle(s)
  return s.get(job.id)
}

test('run again with another model: a new job beside the first, its scans and details, run with that model alone', async () => {
  const { s, seen, data } = store()
  const first = await builtJob(s)
  s.markPreset(first, 'Steel gears')
  const again = s.runAgain(first.id, { provider: 'anthropic', model: 'claude-opus-5-5' })
  await settle(s)
  assert.notEqual(again.id, first.id)
  const a = s.get(again.id)
  assert.equal(a.status, 'done')
  assert.equal(a.againOf, first.id)
  assert.equal(a.preset, 'Steel gears')
  assert.equal(a.description, 'Material: Steel.')
  assert.deepEqual(fs.readdirSync(path.join(s.dir, again.id, 'input')), ['gear.stl'])
  assert.deepEqual(seen.map((x) => [x.llm.provider, x.llm.model]), [
    ['openrouter', 'openai/gpt-6.1-sol'],
    ['anthropic', 'claude-opus-5-5'],
  ])
  assert.equal(seen[1].key, 'k', 'keys and the rest of the settings as set')
  assert.equal(data.llm.provider, 'openrouter', "Settings' own model is not changed")
  assert.deepEqual(s.summary(a).llm, { provider: 'anthropic', model: 'claude-opus-5-5' })
  // The built-in route: no model at all.
  s.runAgain(first.id, { provider: 'none' })
  await settle(s)
  assert.equal(seen[2].useLlm, false)
  assert.throws(() => s.runAgain(first.id, { provider: 'nobody' }), /Unknown provider/)
  fs.rmSync(path.join(s.dir, first.id, 'input', 'gear.stl'))
  assert.throws(() => s.runAgain(first.id, { provider: 'anthropic' }), /no longer kept/)
})

/** What the page says a press would use, beside what the run then has: the two must agree before anything is paid. */
const said = (s, data, id, opts) => modelNext(s.summary(s.get(id)), { settings: { ...data, keys: {} }, providers: PROVIDERS }, opts)?.label ?? null
const used = (x) => (x.useLlm ? `${PROVIDERS[x.llm.provider].label} · ${x.llm.model}` : null)

test('a part built with a model of its own, built again: by Settings as they are now, so none is paid with the AI model off', async () => {
  const { s, seen, data } = store()
  const first = await builtJob(s)
  const own = s.runAgain(first.id, { provider: 'anthropic', model: 'claude-opus-5-5' })
  await settle(s)
  assert.equal(used(seen.at(-1)), 'Anthropic (Claude) · claude-opus-5-5')
  // Switched off in Settings: every way a run starts on it, the page saying the same before.
  data.pipeline.useLlm = false
  for (const go of [() => s.start(own.id, { asked: true }), () => s.setAxes(own.id, { up: '+x', x: '+y' }), () => s.rerunInUnits(own.id, 'in')]) {
    // As an older version of the app left the record: its model still on it.
    s.get(own.id).llm = { provider: 'anthropic', model: 'claude-opus-5-5' }
    assert.equal(said(s, data, own.id), null)
    const runs = seen.length
    go()
    await settle(s)
    assert.equal(seen.length, runs + 1)
    assert.equal(used(seen.at(-1)), null)
  }
  // On, with another model: that one.
  data.pipeline.useLlm = true
  assert.equal(said(s, data, own.id), 'OpenRouter · openai/gpt-6.1-sol')
  s.start(own.id, { asked: true })
  await settle(s)
  assert.equal(used(seen.at(-1)), 'OpenRouter · openai/gpt-6.1-sol')
  // Built on the built-in route by choice: it stays so, whatever is switched on since.
  const free = s.runAgain(first.id, { provider: 'none' })
  await settle(s)
  assert.equal(said(s, data, free.id), null)
  s.start(free.id, { asked: true })
  await settle(s)
  assert.equal(used(seen.at(-1)), null)
})

test('a run not finished yet keeps the model chosen for it, and it is named; taken back from the queue, a part keeps its own', async () => {
  let fail = false
  const run = async () => {
    if (fail) throw new Error('the engine stopped')
    return finished()
  }
  const { s, seen, data } = store({ run })
  const first = await builtJob(s)
  fail = true
  data.pipeline.useLlm = false
  const own = s.runAgain(first.id, { provider: 'anthropic', model: 'claude-opus-5-5' })
  await settle(s)
  assert.equal(s.get(own.id).status, 'failed')
  assert.equal(said(s, data, own.id), 'Anthropic (Claude) · claude-opus-5-5')
  fail = false
  s.start(own.id, { asked: true })
  await settle(s)
  assert.equal(used(seen.at(-1)), 'Anthropic (Claude) · claude-opus-5-5')
  s.hold.paused = true
  s.start(own.id, { asked: true })
  assert.equal(s.get(own.id).llm, null)
  s.cancel(own.id)
  assert.equal(s.get(own.id).status, 'done')
  assert.deepEqual(s.get(own.id).llm, { provider: 'anthropic', model: 'claude-opus-5-5' })
})

test('a change in words is made by the model in Settings, the one named beside the button, not by the one the part was built with', async () => {
  const { s, seen, data } = store()
  const first = await builtJob(s)
  const own = s.runAgain(first.id, { provider: 'anthropic', model: 'claude-opus-5-5' })
  await settle(s)
  assert.equal(said(s, data, own.id, { change: true }), 'OpenRouter · openai/gpt-6.1-sol')
  s.edit(own.id, { instruction: 'make the holes Ø8' }, { asked: true })
  await settle(s)
  assert.equal(used(seen.at(-1)), 'OpenRouter · openai/gpt-6.1-sol')
  // Switched off before it is made (cut short, then made again): no model, so the change is refused (pipeline.js runEdit).
  data.pipeline.useLlm = false
  assert.equal(said(s, data, own.id, { change: true }), null)
  s.edit(own.id, { instruction: 'make the holes Ø9' }, { asked: true })
  await settle(s)
  assert.equal(seen.at(-1).useLlm, false)
})

test('named before the press: a model that costs money, and nothing where none is paid', () => {
  const state = (llm, useLlm = true, keys = {}) => ({ settings: { llm, pipeline: { useLlm }, keys }, providers: PROVIDERS })
  const paid = state({ provider: 'openrouter', model: 'openai/gpt-6.1-sol' })
  assert.match(paidWords({ status: 'done' }, paid), /OpenRouter · openai\/gpt-6\.1-sol/)
  assert.equal(paidWords({ status: 'done' }, state({ provider: 'openrouter', model: 'x' }, false)), '')
  assert.equal(paidWords({ status: 'done' }, state({ provider: 'local', model: 'x' })), '')
  assert.equal(paidWords({ status: 'done' }, state({ provider: 'custom', model: 'x' }, true, { custom: { baseUrl: 'http://127.0.0.1:9/v1' } })), '')
  assert.match(paidWords({ status: 'done' }, state({ provider: 'custom', model: 'x' }, true, { custom: { baseUrl: 'https://models.example/v1' } })), /costs money/)
  for (const purpose of ['clean', 'inspect']) assert.equal(paidWords({ status: 'done', purpose }, paid), '')
  for (const provider of ['none', 'hand', 'external']) assert.equal(paidWords({ status: 'done', llm: { provider } }, paid), '')
  // Settings with no model named: the provider's own.
  assert.match(paidWords({ status: 'draft' }, state({ provider: 'anthropic', model: '' })), /claude-opus-5-5/)
})

test('the page names every model that costs money a run may ask, as the service has them: the second opinion and the fallback too', () => {
  const extra = { reviewer: { enabled: true, provider: 'anthropic', model: '' }, fallback: { enabled: true, provider: 'openrouter', model: 'f' } }
  const mains = [{ provider: 'openrouter', model: 'm' }, { provider: 'openrouter', model: 'f' }, { provider: 'local', model: 'q' }, { provider: 'custom', model: 'x' }]
  for (const llm of mains) {
    for (const cloudOk of [false, true]) {
      for (const useLlm of [true, false]) {
        for (const change of [false, true]) {
          const s = { ...extra, fallback: { ...extra.fallback, cloudOk }, llm, pipeline: { useLlm }, keys: { custom: { baseUrl: 'http://127.0.0.1:9/v1' } } }
          const { main, others } = paidHere({ get: () => s, baseUrlFor: (p) => s.keys[p]?.baseUrl ?? 'https://models.example' }, { change })
          assert.deepEqual(paidModels({ status: 'draft' }, { settings: s, providers: PROVIDERS }, { change }), [main, ...others].filter(Boolean), JSON.stringify({ llm, cloudOk, useLlm, change }))
        }
      }
    }
  }
  const s = { ...extra, llm: { provider: 'openrouter', model: 'm' }, pipeline: { useLlm: true }, keys: {} }
  assert.match(paidWords({}, { settings: s, providers: PROVIDERS }), /OpenRouter · m, and Anthropic \(Claude\) · \S+, OpenRouter · f for a second opinion/)
})

test('the monthly limit: a run with a paid model is refused once the month reaches it; its own limit held to what is left', async () => {
  const { s, seen, dir } = store({ base: { llm: { provider: 'openrouter', model: 'm', maxCostUsd: 5, maxMonthUsd: 10 }, pipeline: { useLlm: true } } })
  recordSpend(dir, { id: 'x', usage: { cost: 8, costKnown: true } })
  await builtJob(s)
  assert.equal(seen.at(-1).llm.maxCostUsd, 2, 'the run may spend the $2 the month has left, not its own $5')
  recordSpend(dir, { id: 'y', usage: { cost: 2.5, costKnown: true } })
  const refused = await builtJob(s)
  assert.equal(refused.status, 'failed')
  assert.match(refused.error, /monthly limit \(\$10\.00\)/)
  assert.equal(seen.length, 1, 'the runner never started')
  // The built-in route pays no one: it runs.
  const free = s.create({ name: 'plate.stl' })
  fs.writeFileSync(s.inputPath(free.id, 'plate.stl'), 'solid p')
  s.runAgain((await builtJob(s)).id, { provider: 'none' })
  await settle(s)
  assert.equal(seen.at(-1).useLlm, false)
})

test("a run's spend goes into the month's ledger as it ends", async () => {
  const { s, dir } = store({
    run: async (spec, ctx) => {
      ctx.event({ usage: { input: 10, output: 2, cost: 0.75, costKnown: true, turns: 4 } })
      return finished()
    },
  })
  await builtJob(s)
  const lines = fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(lines.length, 1)
  assert.equal(lines[0].cost, 0.75)
})

test('two runs compared: which is better at each figure, scores only when held to the same tolerance', () => {
  const job = (id) => ({ id, name: 'gear.stl', status: 'done' })
  const a = runFacts(job('a'), { ...finished({ review: { withinT: 62.5, rms: 0.08, p95: 0.2, missing: 10, excess: 4 } }), started: '2026-11-17T10:00:00Z', finished: '2026-11-17T10:07:30Z', agent: { model: 'OpenRouter · m', usage: { cost: 0.84, costKnown: true, turns: 30 } } })
  const b = runFacts(job('b'), { ...finished({ route: 'profile', review: { withinT: 6.7, rms: 0.5, p95: 1.1, missing: 90, excess: 30 } }), started: '2026-11-17T11:00:00Z', finished: '2026-11-17T11:02:00Z' })
  assert.equal(a.seconds, 450)
  assert.equal(b.builtIn, true)
  const c = compareRuns(a, b)
  const better = Object.fromEntries(c.rows.map((r) => [r.key, r.better]))
  assert.deepEqual(better, { withinT: 'a', rms: 'a', p95: 'a', missing: 'a', excess: 'a', cost: 'b', seconds: 'b', warnings: null })
  const otherT = compareRuns(a, { ...b, T: 0.2 })
  assert.equal(otherT.sameT, false)
  assert.equal(otherT.rows.find((r) => r.key === 'withinT').better, null)
  assert.equal(otherT.rows.find((r) => r.key === 'missing').better, 'a')
  // The bench's forms.
  assert.equal(money({ usd: 0.84, known: false }), '≥$0.84')
  assert.equal(money(null), '$0')
  assert.equal(clock(450), '7:30')
})
