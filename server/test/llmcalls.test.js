// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The model calls themselves (AUDIT-2026-11-30 L1, L3, L5), against stand-in servers on this computer: nothing
// leaves it, and no key is used.
//   L1: a chat-completions call goes over node:http, not fetch, so a model slow to answer is waited for up to the
//       app's own limit, not fetch's five minutes without headers.
//   L3: an answer stopped at the output limit says so (cut), from either kind of provider.
//   L5: an empty answer goes back in a form providers take; an older Claude is sent the thinking it takes.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import zlib from 'node:zlib'
import { createLlm, postJson, isRetryable, fallbackReason, toOpenAiMessages, toAnthropicMessages, claudeThinking, claudeVersion, cutAtLimit, anthropicUsage, anthropicCost } from '../src/llm.js'

const seen = []
/** What the stand-in does for a path: { delay, status, body, headers, gzip, sse, hang }. */
const plans = new Map()
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const url = req.url.split('?')[0]
    seen.push({ url, body: body ? JSON.parse(body) : null })
    const plan = plans.get(url) ?? {}
    if (plan.hang) return
    setTimeout(() => {
      if (plan.sse) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        for (const e of plan.sse) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
        return res.end()
      }
      const text = typeof plan.body === 'string' ? plan.body : JSON.stringify(plan.body ?? {})
      const headers = { 'Content-Type': 'application/json', ...(plan.headers ?? {}) }
      if (plan.gzip) headers['Content-Encoding'] = 'gzip'
      res.writeHead(plan.status ?? 200, headers)
      res.end(plan.gzip ? zlib.gzipSync(text) : text)
    }, plan.delay ?? 0)
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())
const base = `http://127.0.0.1:${server.address().port}`

const req = { system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] }
const answer = (message, finish = 'stop') => ({ choices: [{ message, finish_reason: finish }], usage: { prompt_tokens: 3, completion_tokens: 2 } })

test('L1: a chat-completions call does not go through fetch, and waits for an answer whose headers come late', async () => {
  plans.set('/slow/v1/chat/completions', { delay: 1200, body: answer({ role: 'assistant', content: 'late but whole' }) })
  const realFetch = globalThis.fetch
  // fetch gives up at 300 s without headers; the call must not depend on it at all.
  globalThis.fetch = async () => {
    throw new Error('fetch was used')
  }
  try {
    const llm = createLlm({ provider: 'custom', baseUrl: `${base}/slow/v1`, model: 'm', timeoutMs: 10000 })
    const r = await llm.chat(req)
    assert.equal(r.text, 'late but whole')
    assert.equal(r.cut, false)
  } finally {
    globalThis.fetch = realFetch
  }
})

test("L1: the call's own time limit and a cancel end it, as fetch's did: a TimeoutError tried again, a cancel not", async () => {
  plans.set('/hang/v1/chat/completions', { hang: true })
  const url = `${base}/hang/v1/chat/completions`
  const t0 = Date.now()
  const timedOut = await postJson(url, { body: '{}', signal: AbortSignal.timeout(300) }).catch((e) => e)
  assert.equal(timedOut.name, 'TimeoutError')
  assert.ok(Date.now() - t0 < 5000)
  assert.equal(isRetryable(timedOut), true)
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 100)
  const cancelled = await postJson(url, { body: '{}', signal: ac.signal }).catch((e) => e)
  assert.equal(cancelled.name, 'AbortError')
  assert.equal(isRetryable(cancelled), false)
  assert.equal(fallbackReason(cancelled), null)
})

test('L1: a call that runs out the app’s own time limit is tried once more, not four times', async () => {
  plans.set('/hang2/v1/chat/completions', { hang: true })
  const before = seen.filter((s) => s.url === '/hang2/v1/chat/completions').length
  const llm = createLlm({ provider: 'custom', baseUrl: `${base}/hang2/v1`, model: 'm', timeoutMs: 150 })
  const err = await llm.chat(req).catch((e) => e)
  assert.equal(err.name, 'TimeoutError')
  assert.equal(seen.filter((s) => s.url === '/hang2/v1/chat/completions').length - before, 2)
})

test('L1: nothing listening is a network failure, as from fetch (tried again, then the fallback’s "unreachable")', async () => {
  const closed = http.createServer()
  await new Promise((r) => closed.listen(0, '127.0.0.1', r))
  const port = closed.address().port
  await new Promise((r) => closed.close(r))
  const err = await postJson(`http://127.0.0.1:${port}/v1/chat/completions`, { body: '{}' }).catch((e) => e)
  assert.equal(err.name, 'TypeError')
  assert.equal(err.message, 'fetch failed')
  assert.ok(err.cause)
  assert.equal(isRetryable(err), true)
  assert.equal(fallbackReason(err), 'unreachable')
})

test('L1: an answer the server compressed anyway is read; an error status keeps its Retry-After', async () => {
  plans.set('/gz/v1/chat/completions', { gzip: true, body: answer({ role: 'assistant', content: 'zipped' }) })
  assert.equal((await createLlm({ provider: 'custom', baseUrl: `${base}/gz/v1`, model: 'm' }).chat(req)).text, 'zipped')
  plans.set('/bad/v1/chat/completions', { status: 400, headers: { 'Retry-After': '3' }, body: { error: { message: 'no such thing' } } })
  const err = await createLlm({ provider: 'custom', baseUrl: `${base}/bad/v1`, model: 'm' })
    .chat(req)
    .catch((e) => e)
  assert.equal(err.status, 400)
  assert.equal(err.retryAfterMs, 3000)
  assert.match(err.message, /no such thing/)
})

test('L3: an answer stopped at the output limit is marked cut, from a chat-completions server', async () => {
  plans.set('/cut/v1/chat/completions', { body: answer({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'banana', arguments: '{"tool":"reverse_feature_add","arguments":{"type":"ho' } }] }, 'length') })
  const r = await createLlm({ provider: 'custom', baseUrl: `${base}/cut/v1`, model: 'm' }).chat(req)
  assert.equal(r.cut, true)
  assert.equal(r.stop, 'length')
  assert.ok(r.toolCalls[0].args.__unparsed !== undefined)
  for (const s of ['length', 'max_tokens', 'model_context_window_exceeded']) assert.equal(cutAtLimit(s), true, s)
  for (const s of ['stop', 'end_turn', 'tool_use', 'tool_calls', undefined, null]) assert.equal(cutAtLimit(s), false, String(s))
})

/** A streamed Claude answer: a tool call cut at max_tokens, its input half written. */
const cutStream = [
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'banana', input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"tool": "reverse_feature_add", "arguments": {"type": "hole", "rad' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'max_tokens', stop_sequence: null }, usage: { output_tokens: 64000 } },
  { type: 'message_stop' },
]

test('L3: a Claude answer stopped at max_tokens is marked cut, its half-written call as the SDK parsed it', async () => {
  plans.set('/claude-cut/v1/messages', { sse: cutStream })
  const r = await createLlm({ provider: 'anthropic', apiKey: 'stand-in', baseUrl: `${base}/claude-cut`, model: 'claude-opus-5-5' }).chat(req)
  assert.equal(r.stop, 'max_tokens')
  assert.equal(r.cut, true)
  assert.equal(r.toolCalls.length, 1)
  assert.equal(r.toolCalls[0].args.tool, 'reverse_feature_add')
})

test('L5: an older Claude is sent the thinking it takes; 4.6 and later adaptive thinking and the effort', async () => {
  assert.equal(claudeVersion('claude-opus-4-20250514'), 400, 'a date is not a minor version')
  assert.equal(claudeVersion('claude-opus-4-1-20250805'), 401)
  assert.equal(claudeVersion('claude-3-7-sonnet-20250219'), 307)
  assert.equal(claudeVersion('claude-haiku-4-5-20251001'), 405)
  assert.equal(claudeVersion('claude-sonnet-4-6'), 406)
  assert.equal(claudeVersion('claude-fable-5-2'), null)
  for (const model of ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-mythos-preview']) {
    assert.deepEqual(claudeThinking(model, 'max', 64000), { thinking: { type: 'adaptive' }, output_config: { effort: 'max' } }, model)
  }
  // Haiku 4.5 and Sonnet 4.5: a budget, no effort.
  for (const model of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5-20250929', 'claude-opus-4-1']) {
    assert.deepEqual(claudeThinking(model, 'high', 64000), { thinking: { type: 'enabled', budget_tokens: 16000 } }, model)
  }
  // Opus 4.5: a budget, and an effort of low, medium or high only.
  assert.deepEqual(claudeThinking('claude-opus-4-5-20251101', 'max', 64000), { thinking: { type: 'enabled', budget_tokens: 32000 }, output_config: { effort: 'high' } })
  assert.deepEqual(claudeThinking('claude-opus-4-5', 'low', 64000), { thinking: { type: 'enabled', budget_tokens: 2048 }, output_config: { effort: 'low' } })
  // The budget stays under the output limit; with no room for the least budget, no thinking.
  assert.deepEqual(claudeThinking('claude-haiku-4-5', 'max', 16000), { thinking: { type: 'enabled', budget_tokens: 8000 } })
  assert.deepEqual(claudeThinking('claude-haiku-4-5', 'low', 2000), {})
  // Claude 3 before 3.7 does not think.
  assert.deepEqual(claudeThinking('claude-3-5-haiku-20241022', 'high', 8000), {})
})

test('L5: the request to an older Claude carries no adaptive thinking and no effort', async () => {
  plans.set('/claude-old/v1/messages', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'stand-in' } } })
  for (const [model, want] of [
    ['claude-haiku-4-5', { thinking: { type: 'enabled', budget_tokens: 8000 }, output_config: undefined }],
    ['claude-opus-4-5', { thinking: { type: 'enabled', budget_tokens: 8000 }, output_config: { effort: 'high' } }],
    ['claude-opus-5-5', { thinking: { type: 'adaptive' }, output_config: { effort: 'xhigh' } }],
  ]) {
    seen.length = 0
    const err = await createLlm({ provider: 'anthropic', apiKey: 'stand-in', baseUrl: `${base}/claude-old`, model, effort: 'xhigh', maxOutputTokens: 16000 })
      .chat(req)
      .catch((e) => e)
    assert.equal(err.status, 400, model)
    const body = seen.find((s) => s.url === '/claude-old/v1/messages').body
    assert.deepEqual(body.thinking, want.thinking, model)
    assert.deepEqual(body.output_config, want.output_config, model)
  }
})

test('L5: an empty answer goes back with a word, to either kind of provider', () => {
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    { role: 'assistant', text: '', toolCalls: [] },
    { role: 'user', content: [{ type: 'text', text: 'Continue.' }] },
    { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'banana', args: { tool: 'scan_qa' } }] },
    { role: 'tool', results: [{ id: 'c1', name: 'banana', content: '{}' }] },
    { role: 'assistant', text: '', toolCalls: [], raw: { anthropicContent: [] } },
    { role: 'assistant', text: '', toolCalls: [], raw: { anthropicContent: [{ type: 'text', text: '' }] } },
  ]
  const o = toOpenAiMessages('s', history, false)
  assert.equal(o[2].content, '(no answer)', 'no text and no tool call: a word, not null')
  assert.equal(o[4].content, null, 'with tool calls, null as OpenAI gives it')
  assert.equal(o[4].tool_calls.length, 1)
  const a = toAnthropicMessages(history, false)
  assert.deepEqual(a[1].content, [{ type: 'text', text: '(no answer)' }], 'no blocks: a word, not an empty list')
  assert.deepEqual(a[3].content, [{ type: 'tool_use', id: 'c1', name: 'banana', input: { tool: 'scan_qa' } }])
  assert.deepEqual(a[5].content, [{ type: 'text', text: '(no answer)' }], "Claude's own empty answer")
  assert.deepEqual(a[6].content, [{ type: 'text', text: '(no answer)' }], 'only an empty text block')
  // An answer with something in it goes back unchanged, thinking included.
  const kept = [{ type: 'thinking', thinking: 't', signature: 'sig' }, { type: 'text', text: '' }, { type: 'tool_use', id: 'x', name: 'finish', input: {} }]
  assert.equal(toAnthropicMessages([{ role: 'assistant', text: '', toolCalls: [], raw: { anthropicContent: kept } }], false)[0].content, kept)
})

test('L6: a cancel or a pause asked ends the wait to try a call again, not two minutes later', async () => {
  // Rate-limited, told to come back in 100 s (held to the 2 minutes the app waits at most).
  plans.set('/busy/v1/chat/completions', { status: 429, headers: { 'Retry-After': '100' }, body: { error: { message: 'slow down' } } })
  const llm = createLlm({ provider: 'custom', baseUrl: `${base}/busy/v1`, model: 'm' })
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 150)
  let t0 = Date.now()
  const cancelled = await llm.chat({ ...req, signal: ac.signal }).catch((e) => e)
  assert.equal(cancelled.name, 'AbortError')
  assert.ok(Date.now() - t0 < 5000, `cancelled in ${Date.now() - t0} ms`)
  assert.equal(fallbackReason(cancelled), null, 'no fallback for a cancel')
  const pause = new AbortController()
  setTimeout(() => pause.abort(), 150)
  t0 = Date.now()
  const paused = await llm.chat({ ...req, stopWaiting: pause.signal }).catch((e) => e)
  assert.equal(paused.code, 'wait-stopped')
  assert.ok(Date.now() - t0 < 5000, `stopped waiting in ${Date.now() - t0} ms`)
  assert.equal(isRetryable(paused), false)
  assert.equal(fallbackReason(paused), null, 'a pause is no reason for the fallback model')
})

/** Usage of an attempt, as usage.iterations gives it. */
const attempt = (type, model, input, output) => ({ type, model, input_tokens: input, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null })

test('M5: Claude answered by its refusal fallback counts the declined attempt too, each at its own model’s price', async () => {
  const declined = attempt('message', 'claude-opus-5-5', 20000, 300)
  const served = attempt('fallback_message', 'claude-opus-5', 20000, 1500)
  const msg = { model: 'claude-opus-5', usage: { input_tokens: 20000, output_tokens: 1500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, iterations: [declined, served] } }
  const u = anthropicUsage(msg, 'claude-opus-5-5')
  assert.equal(u.input, 40000)
  assert.equal(u.output, 1800)
  assert.ok(Math.abs(u.cost - (anthropicCost('claude-opus-5-5', declined) + anthropicCost('claude-opus-5', served))) < 1e-12)
  assert.ok(u.cost > anthropicCost('claude-opus-5', msg.usage), 'more than the top-level usage alone')
  // No fallback: the top-level usage, as before.
  const plain = { model: 'claude-opus-5-5', usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, iterations: [attempt('message', 'claude-opus-5-5', 100, 10)] } }
  assert.deepEqual(anthropicUsage(plain, 'claude-opus-5-5'), { input: 100, output: 10, cost: anthropicCost('claude-opus-5-5', plain.usage) })
  // An attempt by a model not in the table: the cost is not known.
  assert.equal(anthropicUsage({ model: 'claude-x', usage: { ...msg.usage, iterations: [declined, attempt('fallback_message', 'claude-x', 1, 1)] } }, 'claude-opus-5-5').cost, null)

  // Through the SDK's stream: the iterations sent with the message's end are read.
  plans.set('/claude-fb/v1/messages', {
    sse: [
      { type: 'message_start', message: { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-opus-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20000, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'answered' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1500, iterations: [declined, served] } },
      { type: 'message_stop' },
    ],
  })
  const r = await createLlm({ provider: 'anthropic', apiKey: 'stand-in', baseUrl: `${base}/claude-fb`, model: 'claude-opus-5-5' }).chat(req)
  assert.equal(r.text, 'answered')
  assert.equal(r.usage.output, 1800)
  assert.ok(Math.abs(r.usage.cost - u.cost) < 1e-12)
})
