// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// OpenAI itself (AUDIT A12): max_completion_tokens, which its reasoning models
// need in place of max_tokens, and the Effort setting as reasoning_effort —
// left off, and the call made again, for a model that refuses it. Other
// servers as before. A stand-in for the call (llm.js transport): nothing leaves the computer.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createLlm, openAiBody, transport } from '../src/llm.js'

const realPost = transport.post
afterEach(() => {
  transport.post = realPost
})

const req = { system: 'You model parts.', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], tools: [] }

test('OpenAI itself gets max_completion_tokens and the effort; OpenRouter and the rest max_tokens and none', () => {
  const openai = openAiBody({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.1', maxOutputTokens: 9000, effort: 'max' }, req)
  assert.equal(openai.max_completion_tokens, 9000)
  assert.equal(openai.max_tokens, undefined)
  // Theirs stops at high.
  assert.equal(openai.reasoning_effort, 'high')
  assert.equal(openAiBody({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.1', effort: 'low' }, req).reasoning_effort, 'low')
  assert.equal(openAiBody({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.1' }, req).reasoning_effort, undefined)
  for (const baseUrl of ['https://openrouter.ai/api/v1', 'https://api.deepseek.com/v1', 'http://127.0.0.1:8080/v1', 'https://api.openai.com.example.net/v1']) {
    const b = openAiBody({ baseUrl, model: 'm', maxOutputTokens: 9000, effort: 'high' }, req)
    assert.equal(b.max_tokens, 9000, baseUrl)
    assert.equal(b.max_completion_tokens, undefined, baseUrl)
    assert.equal(b.reasoning_effort, undefined, baseUrl)
  }
})

test('a model that refuses reasoning_effort is asked again without it, and not sent it after', async () => {
  const bodies = []
  transport.post = async (url, init) => {
    const body = JSON.parse(init.body)
    bodies.push(body)
    if (body.reasoning_effort) return new Response(JSON.stringify({ error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model.", type: 'invalid_request_error' } }), { status: 400 })
    return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 })
  }
  const llm = createLlm({ provider: 'openai', apiKey: 'test-key', model: 'gpt-older', effort: 'high' })
  const r = await llm.chat(req)
  assert.equal(r.text, 'Hi')
  assert.equal(bodies.length, 2)
  assert.equal(bodies[0].reasoning_effort, 'high')
  assert.equal(bodies[1].reasoning_effort, undefined)
  assert.equal(bodies[1].max_completion_tokens, 16000)
  await llm.chat(req)
  assert.equal(bodies.length, 3)
  assert.equal(bodies[2].reasoning_effort, undefined)
})

test('a local model: its turn capped, and the built-in runner’s loop-breaking sampling sent to it alone', async () => {
  const { localLlmConfig, LOCAL_TURN_TOKENS, RUNNER_SAMPLING } = await import('../src/pipeline.js')
  const s = { llm: { provider: 'local', vision: true, maxOutputTokens: 16000 } }
  const builtin = localLlmConfig(s, { baseUrl: 'http://127.0.0.1:8475/v1', model: 'gemma-4-12b', contextTokens: 65536, vision: true, runtime: 'builtin' })
  assert.equal(builtin.maxOutputTokens, LOCAL_TURN_TOKENS)
  assert.deepEqual(builtin.sampling, RUNNER_SAMPLING)
  // A small context caps it lower still; LM Studio and Ollama get no llama.cpp fields.
  const lms = localLlmConfig(s, { baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', contextTokens: 16384, runtime: 'lmstudio' })
  assert.equal(lms.maxOutputTokens, 4096)
  assert.equal(lms.sampling, undefined)
  const body = openAiBody({ baseUrl: 'http://127.0.0.1:8475/v1', model: 'gemma-4-12b', maxOutputTokens: 6000, sampling: { ...RUNNER_SAMPLING, max_tokens: 1, model: 'x' } }, req)
  assert.equal(body.dry_multiplier, 0.8)
  assert.equal(body.dry_penalty_last_n, 1024)
  // Never over the request's own fields.
  assert.equal(body.max_tokens, 6000)
  assert.equal(body.model, 'gemma-4-12b')
  assert.equal(openAiBody({ baseUrl: 'https://openrouter.ai/api/v1', model: 'm' }, req).dry_multiplier, undefined)
})
