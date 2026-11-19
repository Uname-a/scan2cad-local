// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Money (PLAN phase 4): a price you give makes any provider's cost known, so the spend limits apply to it (COST-1);
// a token limit stops a run whatever it costs (COST-1); where a model's cost comes from, Anthropic's table dated
// (COST-4); Claude through OpenRouter asks for its prompt cache (COST-2); the inbox counts the scans it already
// holds and can leave them where they are (COST-3).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { Settings, DEFAULTS } from '../src/settings.js'
import { ANTHROPIC_PRICES_AS_OF, costFromPrice, createLlm } from '../src/llm.js'
import { costSource, priceOf } from '../src/cost.js'
import { runAgent } from '../src/agent.js'
import { spendWarnings, tokenLimit } from '../src/pipeline.js'
import { Inbox, scansWaiting } from '../src/inbox.js'

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-price-'))
const settingsIn = (dir) => new Settings(path.join(dir, 'settings.json'))

test('a price given per provider and model is kept checked, and found again', () => {
  const s = settingsIn(scratch())
  s.update({
    prices: [
      { provider: 'openai', model: 'gpt-x', input: 2, output: 8 },
      { provider: 'openai', model: 'gpt-x', input: 3, output: 9 }, // the last for a model wins
      { provider: 'local', model: 'm', input: 1, output: 1 }, // this computer: nothing to pay, never priced
      { provider: 'nope', model: 'm', input: 1, output: 1 },
      { provider: 'google', model: 'g', input: -1, output: 1 },
      { provider: 'anthropic', model: '', input: 4, output: 20 }, // no model named: the provider's default
    ],
  })
  assert.deepEqual(s.priceFor('openai', 'gpt-x'), { input: 3, output: 9 })
  assert.equal(s.priceFor('openai', 'other'), null)
  assert.equal(s.priceFor('local', 'm'), null)
  assert.equal(s.priceFor('google', 'g'), null, 'a negative price is dropped')
  assert.deepEqual(s.priceFor('anthropic', ''), null, 'kept under the name given, empty')
  assert.equal(s.get().prices.length, 2)
  assert.equal(DEFAULTS.llm.maxRunMTokens, 0, 'no token limit unless set')
  s.update({ llm: { maxRunMTokens: 5000 } })
  assert.equal(s.get().llm.maxRunMTokens, 0, 'out of range: back to none')
  s.update({ llm: { maxRunMTokens: 4.5 } })
  assert.equal(tokenLimit(s.get()), 4_500_000)
  assert.equal(tokenLimit(s.get(), { input: 4_000_000, output: 100_000 }), 900_000, 'a run picked up: what it used counted')
  assert.equal(tokenLimit(s.get(), { input: 9_000_000, output: 0 }), 900_000, 'never under a fifth')
})

// A provider that says nothing of cost (an OpenAI-compatible server), and one at OpenRouter's address.
const seen = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    seen.push({ url: req.url, body: JSON.parse(body) })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1_000_000, completion_tokens: 100_000 } }))
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())
const base = `http://127.0.0.1:${server.address().port}`

test('a call to a provider that says no cost is priced from the price given; without one its cost stays unknown', async () => {
  const priced = createLlm({ provider: 'custom', baseUrl: `${base}/v1`, model: 'm', price: { input: 2, output: 10 } })
  assert.equal((await priced.chat({ system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })).usage.cost, 3)
  const unpriced = createLlm({ provider: 'custom', baseUrl: `${base}/v1`, model: 'm' })
  assert.equal((await unpriced.chat({ system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })).usage.cost, null)
  assert.equal(costFromPrice({ input: 500_000, output: 0 }, { input: 4, output: 0 }), 2)
})

test('Claude through OpenRouter asks for its automatic prompt cache; other models do not', async () => {
  seen.length = 0
  for (const model of ['anthropic/claude-opus-5-5', 'openai/gpt-6.1-sol']) {
    const llm = createLlm({ provider: 'custom', baseUrl: `${base}/openrouter.ai/api/v1`, model })
    await llm.chat({ system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })
  }
  assert.deepEqual(seen[0].body.cache_control, { type: 'ephemeral' })
  assert.equal(seen[1].body.cache_control, undefined)
})

test('where a cost comes from: this computer, your price, Anthropic’s dated table, OpenRouter, or nothing', async () => {
  const s = settingsIn(scratch())
  assert.equal(costSource(s, 'ollama', 'q').source, 'local')
  assert.equal(costSource(s, 'openrouter', 'x').source, 'provider')
  assert.deepEqual(costSource(s, 'anthropic', 'claude-opus-5-5'), { source: 'table', asOf: ANTHROPIC_PRICES_AS_OF })
  assert.deepEqual(costSource(s, 'anthropic', 'claude-unknown-9'), { source: 'none', unlisted: true })
  assert.equal(costSource(s, 'openai', 'gpt-x').source, 'none')
  s.update({ prices: [{ provider: 'openai', model: 'gpt-x', input: 2, output: 8 }] })
  assert.equal(costSource(s, 'openai', 'gpt-x').source, 'yours')
  assert.deepEqual(await priceOf(s, 'openai', 'gpt-x'), { input: 2, output: 8 }, 'and the estimate uses it')
})

test('the token limit stops a run whatever it costs, warned at 80 %', async () => {
  const engine = {
    tools: new Map([['scan_qa', { name: 'scan_qa', description: 'qa', inputSchema: { type: 'object' } }]]),
    hasTool: () => true,
    call: async () => ({ text: '{}', json: {}, images: [] }),
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-tok-'))
  fs.mkdirSync(path.join(dir, 'input'))
  const told = []
  const llm = {
    label: 'unpriced',
    vision: false,
    async chat(req) {
      told.push(req.messages.at(-1))
      return { text: '', toolCalls: [{ id: `c${told.length}`, name: 'banana', args: { tool: 'scan_qa', arguments: {} } }], usage: { input: 300_000, output: 10_000, cost: null } }
    },
  }
  const logs = []
  const r = await runAgent({ engine, llm, job: { id: 'j', dir, name: 'part' }, context: 'Part', maxSteps: 50, maxCost: 5, maxTokens: 1_000_000, log: (m) => logs.push(m) })
  assert.equal(r.stoppedBy, 'tokens')
  assert.equal(r.usage.turns, 4, 'stopped once 1 million read and written')
  assert.ok(told.some((m) => m.role === 'user' && /Tokens: .* million limit used/.test(m.content?.[0]?.text ?? '')), 'warned to wrap up')
  const result = { warnings: [] }
  spendWarnings(result, r, 5)
  assert.match(result.warnings[0], /token limit stopped the model at 1\.2 million tokens/)
})

test('the inbox counts the scans already in its folder, and can leave them where they are', async () => {
  const folder = scratch()
  for (const f of ['a.stl', 'b.ply', 'notes.txt', '.hidden.stl', 'tex.png']) fs.writeFileSync(path.join(folder, f), 'x')
  fs.mkdirSync(path.join(folder, 'Cast'))
  fs.writeFileSync(path.join(folder, 'Cast', 'c.stl'), 'x')
  assert.equal(scansWaiting(folder), 2, 'scans only: no notes, no hidden file, no texture')
  assert.equal(scansWaiting(folder, [{ name: 'Cast' }]), 3, "a preset's subfolder counted too")
  const made = []
  const jobs = { create: ({ name }) => (made.push(name), { id: name }), inputPath: (id, f) => path.join(scratch(), f), start: () => {}, remove: () => {} }
  const inbox = new Inbox({ jobs, folder, log: () => {} })
  inbox.skipExisting()
  // The files held still: taken only once they change, and a new one as usual.
  const t0 = Date.now()
  await inbox.scan(t0)
  await inbox.scan(t0 + 10_000)
  assert.deepEqual(made, [])
  fs.writeFileSync(path.join(folder, 'new.stl'), 'x')
  await inbox.scan(t0 + 20_000)
  await inbox.scan(t0 + 30_000)
  assert.deepEqual(made, ['new.stl'])
})

test('Claude through OpenRouter is estimated with its prompt cache, from the cache price OpenRouter lists', async () => {
  const s = settingsIn(scratch())
  const list = async () => [
    { id: 'anthropic/claude-sonnet-5.5', price: { input: 2, output: 10, cacheRead: 0.1 } },
    { id: 'openai/gpt-6.1-sol', price: { input: 1.25, output: 10 } },
  ]
  assert.deepEqual(await priceOf(s, 'openrouter', 'anthropic/claude-sonnet-5.5', { list }), { input: 2, output: 10, readShare: 0.05 })
  assert.deepEqual(await priceOf(s, 'openrouter', 'openai/gpt-6.1-sol', { list }), { input: 1.25, output: 10 }, 'no cache asked for: as listed')
})
