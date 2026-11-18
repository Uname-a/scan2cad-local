// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The cost of a part before it runs, and the month's spend against its limit
// (AUDIT F3): past parts first, then the price times a typical part's tokens;
// the ledger each run is added to; the monthly limit stopping a new run.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CACHED_SHARE, TYPICAL_TOKENS, estimatePart, modelLabel, monthRefusal, monthSpend, priceOf, readLedger, recordSpend } from '../src/cost.js'
import { anthropicPrice } from '../src/llm.js'

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cost-'))
const label = modelLabel('openrouter', 'openai/gpt-6.1-sol')
const run = (cost, { input = 900_000, output = 30_000, turns = 40, who = label, known = true } = {}) => ({
  usage: { input, output, cost, costKnown: known, turns, byModel: { [who]: { input, output, cost, costKnown: known, turns } } },
})

test('the estimate is what this model cost on past parts here, the middle one of them', () => {
  const e = estimatePart({ provider: 'openrouter', model: 'openai/gpt-6.1-sol', jobs: [run(0.84), run(1.2), run(3.1), run(9, { turns: 1 }), {}], maxCostUsd: 5 })
  assert.equal(e.basis, 'past')
  assert.equal(e.runs, 3, 'a run of one turn stopped early: not counted')
  assert.equal(e.usd, 1.2)
  assert.equal(e.capped, false)
})

test('with no past part on this model: its price times the tokens past parts took, else the stated default', () => {
  const price = { input: 2, output: 10 }
  const other = run(4, { who: modelLabel('anthropic', 'claude-opus-5-5'), input: 1_000_000, output: 40_000 })
  const fromPast = estimatePart({ provider: 'openrouter', model: 'openai/gpt-6.1-sol', jobs: [other], price })
  assert.equal(fromPast.basis, 'price')
  assert.equal(fromPast.runs, 1)
  assert.equal(fromPast.usd, (1_000_000 * 2 + 40_000 * 10) / 1e6)
  const fresh = estimatePart({ provider: 'openrouter', model: 'openai/gpt-6.1-sol', jobs: [], price })
  assert.deepEqual(fresh.tokens, TYPICAL_TOKENS)
  assert.equal(fresh.usd, (TYPICAL_TOKENS.input * 2 + TYPICAL_TOKENS.output * 10) / 1e6)
})

test("Claude's price takes its prompt cache into account, and the spend limit per run caps the estimate", () => {
  const p = anthropicPrice('claude-opus-5-5')
  assert.deepEqual(p, { input: 4, output: 20, readShare: 0.05 })
  assert.equal(anthropicPrice('claude-opus-5-5-20261101').input, 4)
  assert.equal(anthropicPrice('not-a-claude'), null)
  const e = estimatePart({ provider: 'anthropic', model: 'claude-opus-5-5', jobs: [], price: p, maxCostUsd: 100 })
  const inPrice = 4 * ((1 - CACHED_SHARE) * 1.25 + CACHED_SHARE * 0.05)
  assert.ok(Math.abs(e.usd - (TYPICAL_TOKENS.input * inPrice + TYPICAL_TOKENS.output * 20) / 1e6) < 1e-3)
  const capped = estimatePart({ provider: 'anthropic', model: 'claude-opus-5-5', jobs: [], price: { input: 100, output: 500 }, maxCostUsd: 5 })
  assert.equal(capped.usd, 5)
  assert.equal(capped.capped, true)
})

test('a model on this computer costs nothing; one with no price known says so', () => {
  assert.deepEqual(estimatePart({ provider: 'local', local: true }).usd, 0)
  const e = estimatePart({ provider: 'openai', model: 'gpt-x', jobs: [] })
  assert.equal(e.basis, 'unknown')
  assert.equal(e.usd, null)
})

test("OpenRouter's listed price is asked once and kept; a list that fails gives no price", async () => {
  const settings = { baseUrlFor: () => 'https://openrouter.example/api/v1', keyFor: () => 'k' }
  let asked = 0
  const list = async () => {
    asked++
    return [{ id: 'a/b', price: { input: 3, output: 15 } }]
  }
  assert.deepEqual(await priceOf(settings, 'openrouter', 'a/b', { list }), { input: 3, output: 15 })
  assert.deepEqual(await priceOf(settings, 'openrouter', 'a/b', { list }), { input: 3, output: 15 })
  assert.equal(asked, 1)
  assert.equal(await priceOf(settings, 'openrouter', 'c/d', { list }), null)
  const down = { baseUrlFor: () => 'https://elsewhere.example/v1', keyFor: () => '' }
  assert.equal(await priceOf(down, 'openrouter', 'a/b', { list: async () => Promise.reject(new Error('offline')) }), null)
  assert.equal((await priceOf(settings, 'anthropic', 'claude-sonnet-5-5')).input, 2)
  assert.equal(await priceOf(settings, 'openai', 'gpt-x'), null)
})

test("the month: each run's spend in the ledger, this month's added up, the parts before the ledger counted once", () => {
  const dir = scratch()
  const nov = new Date(2026, 10, 17, 12)
  const before = [
    { id: 'old', finished: new Date(2026, 10, 2).toISOString(), spent: { cost: 2.5, costKnown: true } },
    { id: 'october', finished: new Date(2026, 9, 30).toISOString(), spent: { cost: 9, costKnown: true } },
  ]
  // No ledger yet: the parts finished this month.
  assert.equal(monthSpend(dir, { jobs: before, now: nov }).spent, 2.5)
  recordSpend(dir, { id: 'a', usage: { cost: 1.25, costKnown: true }, at: nov }, before)
  recordSpend(dir, { id: 'b', usage: { cost: 0, costKnown: true }, at: nov }, before) // free: not written
  recordSpend(dir, { id: 'c', usage: { cost: 0.5, costKnown: false }, at: nov }, before)
  assert.equal(readLedger(dir).length, 3, 'the part from before, then a and c')
  fs.appendFileSync(path.join(dir, 'spend.jsonl'), '{"t": "cut sh')
  const m = monthSpend(dir, { limit: 4, jobs: before, now: nov })
  assert.deepEqual({ spent: m.spent, known: m.known, runs: m.runs, left: m.left, reached: m.reached }, { spent: 4.25, known: false, runs: 3, left: 0, reached: true })
  assert.equal(monthSpend(dir, { limit: 4, now: new Date(2026, 11, 1) }).spent, 0, 'December starts at nothing')
  assert.equal(monthSpend(dir, { now: nov }).reached, false, 'no limit, never reached')
})

test('the monthly limit refuses a run only when the run would pay a model', () => {
  const settings = (s) => ({ get: () => s, baseUrlFor: () => '' })
  const month = { reached: true, spent: 50.2, limit: 50 }
  assert.match(monthRefusal(settings({ pipeline: { useLlm: true }, llm: { provider: 'openrouter' } }), month), /monthly limit \(\$50\.00\)/)
  assert.equal(monthRefusal(settings({ pipeline: { useLlm: true }, llm: { provider: 'local' } }), month), null)
  assert.equal(monthRefusal(settings({ pipeline: { useLlm: false }, llm: { provider: 'openrouter' } }), month), null)
  assert.equal(monthRefusal(settings({ pipeline: { useLlm: true }, llm: { provider: 'openrouter' } }), { ...month, reached: false }), null)
})
