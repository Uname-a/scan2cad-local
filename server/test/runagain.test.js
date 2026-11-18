// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
import { recordSpend } from '../src/cost.js'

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
      edit: async () => finished(),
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
  s.start(job.id)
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
