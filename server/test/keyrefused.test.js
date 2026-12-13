// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A key the provider refuses (AUDIT Q4): from any provider, the job stops
// with plain words — the key was refused, set a new one — its checkpoint
// kept for Run again, never the built-in route in the model's place; the
// fallback model takes over only when it is set up and allowed, said in the log.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { runAgent } from '../src/agent.js'
import { createLlm, fallbackReason, isKeyRefused, LlmError } from '../src/llm.js'
import { Settings } from '../src/settings.js'
import { keepsCheckpoint, keyProblem, readCheckpoint, requireModel, reviewerConfigured, runPipeline } from '../src/pipeline.js'

// A provider that refuses the key: 401 as OpenAI does, inside a 200 as OpenRouter passes it on, or 400 as Google does.
let how = 'expired'
const asked = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const model = JSON.parse(body || '{}').model
    asked.push(model)
    if (model === 'b') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ status: 'met', summary: 'ok', withinT: 95 }) } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }))
    }
    if (how === 'in-200') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: { code: 401, message: 'User not found.' } }))
    }
    if (how === 'google') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }))
    }
    res.writeHead(401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'API key expired' } }))
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`

function fakeEngine(seen = []) {
  const tools = new Map(['guide_read', 'scan_qa', 'reverse_body_review'].map((n) => [n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } }]))
  return {
    seen,
    tools,
    hasTool: (n) => tools.has(n),
    ensurePage: async () => {},
    async call(name, args) {
      seen.push(name)
      // The project saved where asked: the checkpoint's.
      if (name === 'project_save') fs.writeFileSync(args.path, 'project')
      return { text: '{}', json: {}, images: [] }
    },
  }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-key-'))

test('a refused key, from any provider: 401 and 403, a 400 that says so, an error inside a 200', () => {
  assert.equal(isKeyRefused(new LlmError('401: API key expired', { status: 401 })), true)
  assert.equal(isKeyRefused(new LlmError('Anthropic rejected the API key.', { status: 401 })), true)
  assert.equal(isKeyRefused(new LlmError('403: Forbidden', { status: 403 })), true)
  assert.equal(isKeyRefused(new LlmError('400: API key not valid. Please pass a valid API key.', { status: 400 })), true)
  assert.equal(isKeyRefused(new LlmError('400: Incorrect API key provided', { status: 400 })), true)
  // Not a key: a bad request of our own, a rate limit, a refusal, a cancel.
  assert.equal(isKeyRefused(new LlmError('400: tools[3].parameters is invalid JSON schema', { status: 400 })), false)
  assert.equal(isKeyRefused(new LlmError('429: rate limit', { status: 429 })), false)
  assert.equal(isKeyRefused(new LlmError('The model declined.', { refusal: true })), false)
  assert.equal(isKeyRefused(Object.assign(new Error('Unauthorized'), { code: 'cancelled' })), false)
  assert.equal(fallbackReason(new LlmError('400: API key not valid.', { status: 400 })), 'key refused')
})

for (const [mode, said] of [
  ['expired', /401: API key expired/],
  ['in-200', /401: User not found/],
  ['google', /400: API key not valid/],
]) {
  test(`the model's run ends on a refused key (${mode}), and says it was the key`, async () => {
    how = mode
    const r = await runAgent({ engine: fakeEngine(), llm: createLlm({ provider: 'custom', baseUrl, model: 'a' }), job: { id: 'j', dir: tmp(), name: 'part' }, context: 'Part', maxSteps: 5 })
    assert.equal(r.keyRefused, true)
    assert.match(r.error, said)
    assert.equal(r.finish, null)
  })
}

test('the fallback model, set up and allowed, takes over from a refused key, and the log says so', async () => {
  how = 'expired'
  asked.length = 0
  const lines = []
  const r = await runAgent({ engine: fakeEngine(), llm: createLlm({ provider: 'custom', baseUrl, model: 'a' }), fallback: createLlm({ provider: 'custom', baseUrl, model: 'b' }), job: { id: 'j', dir: tmp(), name: 'part' }, context: 'Part', maxSteps: 5, log: (m) => lines.push(m) })
  assert.equal(r.keyRefused, undefined)
  assert.equal(r.fallback.reason, 'key refused')
  assert.equal(r.finish.status, 'met')
  assert.deepEqual(asked, ['a', 'b'], 'a refused key is not tried again')
  assert.ok(lines.some((l) => /failed \(key refused: 401: API key expired\): carrying on with the fallback model/.test(l)), lines.join('\n'))
})

test('a job whose key is refused stops with plain words, its checkpoint kept, the built-in route never run', async () => {
  how = 'expired'
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'input'))
  fs.mkdirSync(path.join(dir, 'out'))
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: true }, llm: { provider: 'custom', model: 'a' }, keys: { custom: { baseUrl } } })
  // Picked up from a checkpoint saved before modelling, as after the app stopped.
  fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
  const qa = { noise: { median: 0.01 } }
  fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ result: { id: 'j', name: 'part', prep: [], warnings: [], qa, scanFile: 'part.stl' }, qa, inspect: null, align: {}, bounds: { min: [0, 0, 0], max: [10, 10, 10] }, tol: { T: 0.1, why: 'the ideal' }, turns: 0, usage: null }))
  const engine = fakeEngine()
  const lines = []
  const err = await runPipeline({ id: 'j', name: 'part', dir, resume: true }, { engine, settings, log: (m) => lines.push(m), stage: () => {} }).catch((e) => e)
  assert.equal(err.code, 'key-refused')
  assert.equal(keepsCheckpoint(err), true)
  assert.match(err.message, /^The AI provider refused the key for .*\(401: API key expired\)\. Set a new key in Settings → AI model, then run it again: it picks up where it stopped\.$/)
  // Kept to pick up from, saved as the model left it.
  const cp = readCheckpoint(dir)
  assert.ok(cp, 'the checkpoint is kept')
  assert.equal(cp.turns, 0)
  // The run's clock is in the checkpoint's result, to go on counting from (runclock.js): the stage, the wait for the
  // model and the app's own call that saved the project.
  assert.ok(cp.result.clock.stages.model >= 0)
  assert.ok(cp.result.clock.modelling.thinking >= 0)
  assert.equal(cp.result.clock.engine.tools.project_save.calls, 1)
  assert.ok(engine.seen.includes('project_save'))
  // Never the built-in route quietly in its place.
  assert.ok(!engine.seen.some((t) => /^reverse_(body_check|feature_add|build)/.test(t)), engine.seen.join(' '))
  assert.ok(!lines.some((l) => /profile route/i.test(l)), lines.join('\n'))
  assert.ok(lines.some((l) => /^Stopped: The AI provider refused the key/.test(l)))
})

// ---- no key at all, and the second opinion's key (AUDIT Q4)

/** Settings in a scratch folder, OPENAI_API_KEY out of the environment while the test runs. */
function withoutEnvKey(fn) {
  const was = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  try {
    return fn()
  } finally {
    if (was !== undefined) process.env.OPENAI_API_KEY = was
  }
}
function scratchSettings(patch) {
  const s = new Settings(path.join(tmp(), 'settings.json'))
  s.update(patch)
  return s
}

test('no key for a cloud model: said plainly; a key in the environment, a model on this computer or the AI model off need none', () =>
  withoutEnvKey(() => {
    const none = scratchSettings({ pipeline: { useLlm: true }, llm: { provider: 'openai', model: 'gpt-x' } })
    assert.equal(keyProblem(none, { provider: 'openai', model: 'gpt-x' }), 'No key is set for OpenAI: set one in Settings → AI model.')
    assert.throws(() => requireModel(none), (err) => err.code === 'no-key' && /^No key is set for OpenAI: set one in Settings → AI model\. To build with the built-in route instead, switch the AI model off\.$/.test(err.message))
    process.env.OPENAI_API_KEY = 'sk-test-env-1'
    assert.equal(keyProblem(none, { provider: 'openai', model: 'gpt-x' }), null, 'a key in the environment')
    delete process.env.OPENAI_API_KEY
    assert.equal(keyProblem(none, { provider: 'ollama', model: 'q' }), null, 'on this computer')
    const off = scratchSettings({ pipeline: { useLlm: false }, llm: { provider: 'openai', model: 'gpt-x' } })
    assert.doesNotThrow(() => requireModel(off), 'the built-in route was chosen')
    // A custom server with no address: said too.
    assert.match(keyProblem(none, { provider: 'custom', model: 'm' }), /No base URL for Custom OpenAI-compatible \(Custom OpenAI-compatible\): set it in Settings → AI model\./)
  }))

test('a job with no key stops before it starts: nothing asked of the engine, the last run’s files and its checkpoint kept', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'input'))
  fs.mkdirSync(path.join(dir, 'out'))
  fs.writeFileSync(path.join(dir, 'out', 'part.step'), 'the last run')
  fs.writeFileSync(path.join(dir, 'result.json'), '{"status":"done"}')
  fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
  fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ result: {}, tol: { T: 0.1 }, turns: 3 }))
  const engine = fakeEngine()
  const lines = []
  const err = await withoutEnvKey(() => {
    const settings = scratchSettings({ pipeline: { useLlm: true }, llm: { provider: 'openai', model: 'gpt-x' } })
    return runPipeline({ id: 'j', name: 'part', dir }, { engine, settings, log: (m) => lines.push(m), stage: () => {} }).catch((e) => e)
  })
  assert.equal(err.code, 'no-key')
  assert.match(err.message, /^No key is set for OpenAI/)
  assert.deepEqual(engine.seen, [], 'nothing done')
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'part.step'), 'utf8'), 'the last run')
  assert.ok(fs.existsSync(path.join(dir, 'result.json')))
  assert.ok(readCheckpoint(dir), 'the checkpoint kept to pick up from')
  assert.ok(lines.some((l) => /^Stopped: No key is set for OpenAI/.test(l)))
})

test('the second opinion with no key: not asked, and said', () =>
  withoutEnvKey(() => {
    const warned = []
    const s = scratchSettings({ reviewer: { enabled: true, provider: 'openai', model: 'gpt-review' } })
    assert.equal(reviewerConfigured(s, (w) => warned.push(w)), null)
    assert.deepEqual(warned, ['The second-opinion model (gpt-review) was not asked: No key is set for OpenAI: set one in Settings → AI model.'])
  }))

test('the second opinion’s key refused: the part finishes without it, said in the log and passed on for the report', async () => {
  how = 'expired'
  const lines = []
  // A model that finishes, not met: the second opinion is asked once before that finish is accepted.
  const modeller = {
    label: 'modeller',
    vision: true,
    async chat() {
      return { text: '', toolCalls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'close', withinT: 80 } }], usage: { input: 10, output: 2, cost: 0 } }
    },
  }
  const reviewer = createLlm({ provider: 'custom', baseUrl, model: 'a' })
  const r = await runAgent({ engine: fakeEngine(), llm: modeller, reviewer, job: { id: 'j', dir: tmp(), name: 'part' }, context: 'Part', maxSteps: 20, log: (m) => lines.push(m) })
  assert.equal(r.finish.status, 'not_done', 'the part finished all the same')
  assert.equal(r.keyRefused, undefined, 'the run is not stopped for the reviewer’s key')
  assert.match(r.reviewer.error, /^The second-opinion model \(.*\) refused its key \(401: API key expired\): the part was finished without its review\. Set a new key for it in Settings → AI model\.$/)
  assert.ok(lines.includes(r.reviewer.error))
})
