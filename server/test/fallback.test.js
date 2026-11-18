// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The fallback model (AUDIT F6): the run carries on with it when the first fails for good, from where it stood;
// never from a model on this computer to one in the cloud without the person's leave.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { runAgent, portable } from '../src/agent.js'
import { createLlm, fallbackFor, fallbackReason, LlmError } from '../src/llm.js'
import { Settings, checkValues, DEFAULTS } from '../src/settings.js'
import { addedUsage } from '../src/pipeline.js'
import { renderReport } from '../src/report.js'

function fakeEngine() {
  const calls = []
  const tools = new Map(['guide_read', 'scan_qa', 'reverse_body_review'].map((n) => [n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      return { text: '{"score":{"withinT":91}}', json: {}, images: [] }
    },
  }
}

const job = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-fb-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  return { id: 'j1', dir, name: 'part' }
}

/** A model that answers `turns` in order, then throws `fail` on every call after. */
function failingAfter(n, fail, { label = 'first', raw } = {}) {
  let i = 0
  return {
    label,
    vision: true,
    calls: 0,
    async chat() {
      this.calls++
      if (i++ >= n) throw fail
      return { text: '', toolCalls: [{ id: `toolu:${i}`, name: 'banana', args: { tool: 'scan_qa', arguments: {} } }], raw, usage: { input: 100, output: 10, cost: 0.01 } }
    },
  }
}

function finishingModel(label = 'second') {
  const seen = []
  return {
    label,
    vision: true,
    seen,
    async chat(req) {
      seen.push(JSON.parse(JSON.stringify(req.messages)))
      return { text: 'carrying on', toolCalls: [{ id: 'f1', name: 'finish', args: { status: 'met', summary: 'done', withinT: 91 } }], usage: { input: 50, output: 5, cost: 0.002 } }
    },
  }
}

test('which failures hand over to the fallback, and which do not', () => {
  assert.equal(fallbackReason(new LlmError('503: overloaded', { status: 503 })), 'down')
  assert.equal(fallbackReason(new LlmError('429', { status: 429, retryable: true })), 'rate-limited')
  assert.equal(fallbackReason(new LlmError('401: bad key', { status: 401 })), 'key refused')
  assert.equal(fallbackReason(new LlmError('404: no such model', { status: 404 })), 'model not found')
  assert.equal(fallbackReason(new LlmError('400: foo/bar is not a valid model ID', { status: 400 })), 'model not found')
  assert.equal(fallbackReason(new LlmError('The model declined (cyber).', { refusal: true })), 'refused')
  assert.equal(fallbackReason(Object.assign(new TypeError('fetch failed'), {})), 'unreachable')
  // This app's own bad request, a cancel, a bug: no.
  assert.equal(fallbackReason(new LlmError('400: tools[3].parameters is invalid JSON schema', { status: 400 })), null)
  assert.equal(fallbackReason(Object.assign(new Error('cancelled'), { code: 'cancelled' })), null)
  assert.equal(fallbackReason(new TypeError("Cannot read properties of undefined (reading 'x')")), null)
})

test('a model that goes down mid-run: the fallback carries on from where it stood, said in the log, spend per model', async () => {
  const engine = fakeEngine()
  const first = failingAfter(2, new LlmError('503: The service is overloaded', { status: 503, retryable: true }), { raw: { anthropicContent: [{ type: 'thinking', signature: 'sig' }] } })
  const second = finishingModel()
  const lines = []
  const events = []
  const j = job()
  const r = await runAgent({ engine, llm: first, fallback: second, job: j, context: 'Part: test', maxSteps: 20, log: (m) => lines.push(m), onEvent: (e) => events.push(e) })
  assert.equal(r.error, undefined)
  assert.equal(r.finish.status, 'met')
  assert.deepEqual({ ...r.fallback, error: undefined }, { from: 'first', to: 'second', reason: 'down', error: undefined, turn: 3 })
  assert.match(r.fallback.error, /overloaded/)
  // The fallback read the whole run so far: the opening, both turns and their answers, in the common form.
  const h = second.seen[0]
  assert.equal(h.filter((m) => m.role === 'tool').length, 2)
  assert.ok(h.filter((m) => m.role === 'assistant').every((m) => m.raw === undefined), "the first provider's own record does not go to the second")
  assert.deepEqual(h.filter((m) => m.role === 'assistant').map((m) => m.toolCalls[0].id), ['toolu_1', 'toolu_2'])
  assert.deepEqual(h.filter((m) => m.role === 'tool').map((m) => m.results[0].id), ['toolu_1', 'toolu_2'])
  // Said in the log and the transcript; counted per model.
  assert.ok(lines.some((l) => /first failed \(down: 503: The service is overloaded\): carrying on with the fallback model, second, from turn 3/.test(l)), lines.join('\n'))
  assert.ok(events.some((e) => e.type === 'fallback' && e.to === 'second'))
  const transcript = fs.readFileSync(path.join(j.dir, 'agent', 'transcript.jsonl'), 'utf8')
  assert.match(transcript, /"fallback":\{"from":"first","to":"second","reason":"down"/)
  assert.equal(r.usage.turns, 3)
  assert.deepEqual(Object.keys(r.usage.byModel), ['first', 'second'])
  assert.equal(r.usage.byModel.first.turns, 2)
  assert.equal(r.usage.byModel.second.turns, 1)
  assert.ok(Math.abs(r.usage.byModel.first.cost - 0.02) < 1e-9)
  assert.ok(Math.abs(r.usage.cost - 0.022) < 1e-9)
  // The report says so: who took over, and what each spent.
  const md = renderReport({ name: 'part', status: 'done', route: 'agent', agent: { model: 'first', usage: r.usage, finish: r.finish, fallback: r.fallback }, review: {}, tolerance: { T: 0.2 } })
  assert.match(md, /\| Fallback \| first failed at turn 3 \(down\): second carried on \|/)
  assert.match(md, /\| — first \| 2 turns/)
  assert.match(md, /\| — second \| 1 turns/)
})

test('a refusal hands over too; with no fallback the run stops with the error, as before', async () => {
  const refusal = new LlmError('The model declined (cyber).', { refusal: true })
  const r = await runAgent({ engine: fakeEngine(), llm: failingAfter(0, refusal), fallback: finishingModel(), job: job(), context: 'Part', maxSteps: 5 })
  assert.equal(r.finish.status, 'met')
  assert.equal(r.fallback.reason, 'refused')
  const alone = await runAgent({ engine: fakeEngine(), llm: failingAfter(0, refusal), job: job(), context: 'Part', maxSteps: 5 })
  assert.match(alone.error, /declined/)
  assert.equal(alone.fallback, null)
})

test('a failure the fallback is not for (a bad request of our own) stops the run, the fallback unasked', async () => {
  const second = finishingModel()
  const r = await runAgent({ engine: fakeEngine(), llm: failingAfter(1, new LlmError('400: tools[0] schema invalid', { status: 400 })), fallback: second, job: job(), context: 'Part', maxSteps: 5 })
  assert.match(r.error, /schema invalid/)
  assert.equal(second.seen.length, 0)
  assert.equal(r.fallback, null)
})

test('the fallback that fails too ends the run: no third try, no going back', async () => {
  const first = failingAfter(1, new LlmError('503', { status: 503 }))
  const second = failingAfter(0, new LlmError('429: rate limit', { status: 429 }), { label: 'second' })
  const r = await runAgent({ engine: fakeEngine(), llm: first, fallback: second, job: job(), context: 'Part', maxSteps: 5 })
  assert.match(r.error, /rate limit/)
  assert.equal(first.calls, 2)
  assert.equal(second.calls, 1)
})

test('portable: an empty answer gets a word, ids the common form, user turns untouched', () => {
  const user = { role: 'user', content: [{ type: 'text', text: 'x' }] }
  const out = portable([user, { role: 'assistant', text: '', toolCalls: [], raw: { reasoning_details: [1] } }])
  assert.equal(out[0], user)
  assert.deepEqual(out[1], { role: 'assistant', text: '(no answer)', toolCalls: [] })
})

// ---- through the real provider code: an OpenAI-compatible server on this computer

let mode = { a: 'down', b: 'finish' }
const asked = []
const server = http.createServer(async (req, res) => {
  let body = ''
  for await (const c of req) body += c
  const b = JSON.parse(body)
  asked.push(b.model)
  const how = mode[b.model]
  if (how === 'down') {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '0' })
    return res.end(JSON.stringify({ error: { message: 'upstream overloaded' } }))
  }
  if (how === 'refuse') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: null, refusal: 'I cannot help with that.' } }] }))
  }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ status: 'met', summary: 'ok', withinT: 95 }) } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`

test('through the provider code: a server that answers 503 (its retries spent), then the fallback', async () => {
  mode = { a: 'down', b: 'finish' }
  asked.length = 0
  const first = createLlm({ provider: 'custom', baseUrl, model: 'a' })
  const second = createLlm({ provider: 'custom', baseUrl, model: 'b' })
  const r = await runAgent({ engine: fakeEngine(), llm: first, fallback: second, job: job(), context: 'Part', maxSteps: 5 })
  assert.equal(r.finish.status, 'met')
  assert.equal(r.fallback.reason, 'down')
  assert.deepEqual(asked, ['a', 'a', 'a', 'a', 'a', 'b'], 'the first tried five times (its retries), then the fallback once')
})

test('through the provider code: an OpenAI-style refusal is a refusal', async () => {
  mode = { a: 'refuse', b: 'finish' }
  const r = await runAgent({ engine: fakeEngine(), llm: createLlm({ provider: 'custom', baseUrl, model: 'a' }), fallback: createLlm({ provider: 'custom', baseUrl, model: 'b' }), job: job(), context: 'Part', maxSteps: 5 })
  assert.equal(r.fallback.reason, 'refused')
  assert.match(r.fallback.error, /cannot help/)
})

// ---- the setting, and the consent

function settingsWith(patch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-fbs-'))
  const s = new Settings(path.join(dir, 'settings.json'))
  s.update(patch)
  return s
}

test('no fallback to the cloud from a model on this computer without leave', async () => {
  // A local model (Ollama), the fallback in the cloud, not allowed: refused, said why, nothing created.
  const local = settingsWith({ llm: { provider: 'ollama', model: 'qwen' }, keys: { openrouter: { apiKey: 'sk-or-test-1234' } }, fallback: { enabled: true, provider: 'openrouter', model: 'x/y' } })
  const fb = fallbackFor(local)
  assert.equal(fb.llm, undefined)
  assert.match(fb.refused, /would send this part to OpenRouter/)
  // Allowed: used.
  local.update({ fallback: { cloudOk: true } })
  assert.equal(fallbackFor(local).llm.model, 'x/y')
  // A custom server at a local address counts as this computer too.
  const custom = settingsWith({ llm: { provider: 'custom', model: 'm' }, keys: { custom: { baseUrl: 'http://127.0.0.1:9999/v1' }, openrouter: { apiKey: 'sk-or-test-1234' } }, fallback: { enabled: true, provider: 'openrouter', model: 'x/y' } })
  assert.ok(fallbackFor(custom).refused)
  // Local to local, and cloud to cloud, need no more leave than they had.
  const l2l = settingsWith({ llm: { provider: 'ollama', model: 'qwen' }, fallback: { enabled: true, provider: 'lmstudio', model: 'other' } })
  assert.equal(fallbackFor(l2l).llm.model, 'other')
  const c2c = settingsWith({ llm: { provider: 'anthropic', model: 'claude-opus-5-5' }, keys: { anthropic: { apiKey: 'sk-ant-test-1' }, openrouter: { apiKey: 'sk-or-test-1234' } }, fallback: { enabled: true, provider: 'openrouter', model: 'x/y' } })
  assert.equal(fallbackFor(c2c).llm.model, 'x/y')
  // Off, or the same model as the first: none.
  assert.equal(fallbackFor(settingsWith({ fallback: { enabled: false, provider: 'openrouter', model: 'x/y' } })), null)
  assert.equal(fallbackFor(settingsWith({ llm: { provider: 'openrouter', model: 'x/y' }, fallback: { enabled: true, provider: 'openrouter', model: 'x/y' } })), null)
  // No key for it: not used, and the run will say why.
  assert.match(fallbackFor(settingsWith({ llm: { provider: 'anthropic', model: 'claude-opus-5-5' }, fallback: { enabled: true, provider: 'openai', model: 'gpt' } })).refused, /No API key for OpenAI/)

  // In a run: the local model fails, the refusal is logged once, the cloud is never asked.
  const lines = []
  const r = await runAgent({ engine: fakeEngine(), llm: failingAfter(1, new LlmError('500: runner crashed', { status: 500 })), fallbackRefused: fallbackFor(settingsWith({ llm: { provider: 'ollama', model: 'q' }, keys: { openrouter: { apiKey: 'sk-or-test-1234' } }, fallback: { enabled: true, provider: 'openrouter', model: 'x/y' } })).refused, job: job(), context: 'Part', maxSteps: 5, log: (m) => lines.push(m) })
  assert.match(r.error, /runner crashed/)
  assert.equal(r.fallback, null)
  assert.equal(lines.filter((l) => /was not used: the model runs on this computer/.test(l)).length, 1)
})

test('the fallback settings are held to their types and choices', () => {
  const d = checkValues({ ...structuredClone(DEFAULTS), fallback: { enabled: 'yes', provider: 'local', model: 5, vision: true, cloudOk: 'true' } })
  assert.deepEqual(d.fallback, { enabled: false, provider: 'openrouter', model: '', vision: true, cloudOk: false })
  const ok = checkValues({ ...structuredClone(DEFAULTS), fallback: { enabled: true, provider: 'ollama', model: 'q', vision: false, cloudOk: true } })
  assert.deepEqual(ok.fallback, { enabled: true, provider: 'ollama', model: 'q', vision: false, cloudOk: true })
  const missing = checkValues({ llm: DEFAULTS.llm })
  assert.deepEqual(missing.fallback, DEFAULTS.fallback)
})

test('spend per model adds up over a run that was picked up', () => {
  const a = { input: 1, output: 1, cost: 1, costKnown: true, turns: 1, byModel: { first: { input: 1, output: 1, cost: 1, costKnown: true, turns: 1 } } }
  const b = { input: 2, output: 2, cost: 2, costKnown: true, turns: 2, byModel: { first: { input: 1, output: 1, cost: 1, costKnown: true, turns: 1 }, second: { input: 1, output: 1, cost: 1, costKnown: true, turns: 1 } } }
  const s = addedUsage(a, b)
  assert.equal(s.turns, 3)
  assert.equal(s.byModel.first.turns, 2)
  assert.equal(s.byModel.second.turns, 1)
  assert.equal(a.byModel.first.turns, 1, 'the first is not changed')
})
