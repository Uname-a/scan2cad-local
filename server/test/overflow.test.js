// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// R7: a context that overflows hands over and carries on, against a scripted OpenAI-compatible server that answers
// as llama-server does, and scripted models that answer as Anthropic and OpenRouter do. R14: pictures in one millisecond.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { isContextOverflow, runAgent, shrinkHistory } from '../src/agent.js'
import { LlmError, createLlm } from '../src/llm.js'

function fakeEngine({ images = 1, tools: extra = [] } = {}) {
  const calls = []
  const names = ['guide_read', 'scan_qa', 'view_render', 'reverse_body_review', 'reverse_feature_list', ...extra]
  const tools = new Map(names.map((n) => [n, { name: n, description: `${n}. More.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      if (name === 'view_render') return { text: '{"ok":true}', json: { ok: true }, images: Array.from({ length: images }, () => ({ mime: 'image/png', data: 'AAAA' })) }
      if (name === 'guide_read') return { text: 'g'.repeat(20000), json: null, images: [] }
      if (name === 'reverse_body_review') return { text: '{"score":{"withinT":88},"target":{"met":false}}', json: {}, images: [] }
      return { text: '{"ok":true}', json: {}, images: [] }
    },
  }
}

const job = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-overflow-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  return { id: 'j1', dir, name: 'part' }
}

const call = (id, tool, args = {}) => ({ id, name: 'banana', args: { tool, arguments: args } })
const finishCall = (id) => ({ id, name: 'finish', args: { status: 'not_done', summary: 'stopped' } })
const textOf = (messages) => JSON.stringify(messages)

test("each provider's words for a full context are recognised; a rate limit, a bad key or a cancel is not", () => {
  const full = [
    // OpenAI, as llm.js carries it ("<status>: <error.message>")
    new LlmError("400: This model's maximum context length is 128000 tokens. However, your messages resulted in 131072 tokens. Please reduce the length of the messages.", { status: 400 }),
    // OpenRouter
    new LlmError("400: This endpoint's maximum context length is 32768 tokens. However, you requested about 40211 tokens (24211 of text input, 16000 in the output).", { status: 400 }),
    // Anthropic, as llm.js carries the SDK's error
    new LlmError('Anthropic: 400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 215034 tokens > 200000 maximum"}}', { status: 400 }),
    new LlmError('Anthropic: 400 input length and `max_tokens` exceed context limit: 190000 + 16000 > 200000, decrease input length or `max_tokens` and try again', { status: 400 }),
    // llama.cpp's llama-server, and an older build
    new LlmError('400: the request exceeds the available context size, try increasing it', { status: 400 }),
    new LlmError('500: input is too large to process. increase the physical batch size', { status: 500 }),
    // LM Studio
    new LlmError('400: Trying to keep the first 9817 tokens when context the overflows. However, the model is loaded with context length of only 8192 tokens, which is not enough.', { status: 400 }),
    // Gemini through its OpenAI-compatible address, Mistral
    new LlmError('400: The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).', { status: 400 }),
    new LlmError('400: Prompt contains 40000 tokens and 0 draft tokens, too large for model with 32768 maximum context length', { status: 400 }),
    Object.assign(new Error('Request failed'), { code: 'context_length_exceeded' }),
  ]
  for (const err of full) assert.ok(isContextOverflow(err), err.message)
  const not = [
    new LlmError('429: Rate limit reached for tokens per minute: please reduce the length of the messages or wait.', { status: 429 }),
    new LlmError('Anthropic rejected the API key.', { status: 401 }),
    new LlmError('500: internal server error', { status: 500 }),
    new LlmError('400: max_tokens is too large: 50000. This model supports at most 16384 completion tokens.', { status: 400 }),
    Object.assign(new Error('Cancelled'), { code: 'cancelled' }),
    null,
  ]
  for (const err of not) assert.ok(!isContextOverflow(err), err?.message ?? 'null')
})

test('shrinkHistory leaves the history as it was, drops pictures and old answers, and keeps every call with its answer', () => {
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Part' }] }]
  for (let i = 0; i < 7; i++) {
    messages.push({ role: 'assistant', text: `turn ${i}`, toolCalls: [{ id: `c${i}`, name: 'banana', args: {} }], raw: { anthropicContent: [{ type: 'thinking', signature: 's' }] } })
    messages.push({ role: 'tool', results: [{ id: `c${i}`, name: 'banana', content: 'a'.repeat(5000), isError: false }], images: [{ mime: 'image/png', data: 'AAAA' }] })
  }
  messages.push({ role: 'user', content: [{ type: 'text', text: 'Budget: '.repeat(1000) }] })
  const before = JSON.stringify(messages)
  const one = shrinkHistory(messages, 1)
  assert.equal(JSON.stringify(messages), before, 'the original is not changed')
  assert.equal(one.length, messages.length)
  assert.ok(one.every((m) => m.role !== 'tool' || m.images.length === 0), 'no pictures')
  assert.match(one[2].results[0].content, /^\[an earlier answer of 5000 characters/)
  assert.ok(one.at(-2).results[0].content.length < 1600 && one.at(-2).results[0].content.startsWith('aaa'), 'the last round kept, cut short')
  assert.ok(one.at(-1).content[0].text.length < 3100, "the app's own long message cut")
  assert.deepEqual(one[1].raw, messages[1].raw, "the model's own messages go back as they came")
  const two = shrinkHistory(messages, 2)
  assert.equal(two[0], messages[0], 'the opening stays')
  assert.equal(two.filter((m) => m.role === 'assistant').length, 4, 'the last four rounds')
  assert.match(two.at(-2).results[0].content, /^\[an earlier answer/)
  for (let i = 1; i < two.length; i++) if (two[i].role === 'assistant') assert.equal(two[i + 1].results[0].id, two[i].toolCalls[0].id, 'each call is followed by its answer')
  assert.equal(shrinkHistory(messages, 0), messages)
})

/**
 * A scripted OpenAI-compatible server: refuses, as llama-server does, any request whose messages hold more than
 * `limit` characters; otherwise answers the handover request (its last message asks for one) with a handover, and each other request
 * with the next scripted turn.
 */
async function scriptedServer(turns, limit) {
  const seen = []
  let i = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const r = JSON.parse(body)
      const size = r.messages.filter((m) => m.role !== 'system').reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length) + JSON.stringify(m.tool_calls ?? '').length, 0)
      const handover = JSON.stringify(r.messages.at(-1)?.content ?? '').includes('Write a handover for yourself')
      seen.push({ size, handover, messages: r.messages })
      if (size > limit) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ error: { code: 400, message: 'the request exceeds the available context size, try increasing it', type: 'exceed_context_size_error', n_prompt_tokens: Math.round(size / 3), n_ctx: Math.round(limit / 3) } }))
      }
      const message = handover
        ? { role: 'assistant', content: 'HANDOVER: the guide is read; next, scan_qa and the plan.' }
        : (() => {
            const t = turns[Math.min(i++, turns.length - 1)]
            return { role: 'assistant', content: t.text ?? '', tool_calls: (t.calls ?? []).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
          })()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage: { prompt_tokens: Math.round(size / 3), completion_tokens: 5 } }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.close())
  return { seen, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }
}

test('llama-server says the context is full: the agent hands over from a shortened history, answers are cut shorter, and the run carries on', async () => {
  // The model's context is not known (contextTokens unset), so the agent assumes a cloud model's: 12 000-character answers.
  const { seen, baseUrl } = await scriptedServer(
    [
      { text: 'Reading the guide.', calls: [call('a', 'guide_read', { topic: ['model'] })] },
      { calls: [call('b', 'guide_read', { topic: ['model'], section: 'gates' })] },
      { calls: [finishCall('f')] },
    ],
    9000,
  )
  const llm = createLlm({ provider: 'custom', baseUrl, model: 'small', timeoutMs: 5000 })
  const engine = fakeEngine()
  const j = job()
  const logs = []
  const r = await runAgent({ engine, llm, job: j, context: 'Part: test', maxSteps: 20, log: (s) => logs.push(s), primer: false })
  assert.equal(r.error, undefined, r.error)
  assert.equal(r.finish?.status, 'not_done')
  const refused = seen.findIndex((s) => s.size > 9000)
  assert.ok(refused > 0, 'the second turn overflowed')
  assert.ok(seen[refused + 1].handover && seen[refused + 1].size <= 9000, 'then a handover from a shortened history')
  const fresh = seen[refused + 2]
  assert.match(textOf(fresh.messages), /HANDOVER: the guide is read/, 'the fresh context carries the handover')
  assert.ok(!textOf(fresh.messages).includes('ggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggg'), 'and not the long answer')
  // From then on answers are cut shorter: the second guide answer fits.
  const last = seen.at(-1).messages.filter((m) => m.role === 'tool').pop()
  assert.match(last.content, /\[cut at 1500 of 20000 characters/)
  assert.ok(seen.every((s, k) => k === refused || s.size <= 9000), 'only the one request overflowed')
  assert.ok(logs.some((l) => /smaller than assumed/.test(l)))
  const transcript = fs.readFileSync(path.join(j.dir, 'agent', 'transcript.jsonl'), 'utf8')
  assert.match(transcript, /"overflow":"400: the request exceeds the available context size/)
})

/** A scripted model that throws as llm.js does for Anthropic when the history is over `limit` characters, handovers included. */
function anthropicLike(turns, limit, { handoverFits = true } = {}) {
  const seen = []
  let i = 0
  return {
    label: 'fake-anthropic',
    vision: true,
    seen,
    async chat(req) {
      const text = textOf(req.messages)
      const handover = JSON.stringify(req.messages.at(-1) ?? '').includes('Write a handover for yourself')
      seen.push({ handover, text })
      if (text.length > limit || (!handoverFits && handover)) {
        throw new LlmError('Anthropic: 400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 215034 tokens > 200000 maximum"}}', { status: 400 })
      }
      if (handover) return { text: 'HANDOVER from the model', toolCalls: [], usage: { input: 1, output: 1, cost: 0 } }
      const t = turns[Math.min(i++, turns.length - 1)]
      return { text: t.text ?? '', toolCalls: t.calls ?? [], usage: { input: 1, output: 1, cost: 0 } }
    },
  }
}

test('when not even a shortened history fits, the app writes the handover from the record, and the run carries on', async () => {
  const llm = anthropicLike(
    [
      { text: 'Plan: a bracket, T 0.2.', calls: [call('a', 'reverse_body_review', { tolerance: 0.2 })] },
      { calls: [call('b', 'guide_read', { topic: ['model'] })] },
      { calls: [finishCall('f')] },
    ],
    10000,
    { handoverFits: false },
  )
  const r = await runAgent({ engine: fakeEngine(), llm, job: job(), context: 'Part: bracket', maxSteps: 20, primer: false })
  assert.equal(r.error, undefined, r.error)
  assert.equal(r.finish?.status, 'not_done')
  const handovers = llm.seen.filter((s) => s.handover)
  assert.equal(handovers.length, 2, 'asked twice, from shorter histories, before giving up on the model')
  const fresh = llm.seen.at(-1).text
  assert.match(fresh, /Put together by the app/)
  assert.match(fresh, /reverse_body_review, guide_read/, 'the tools called')
  assert.match(fresh, /Plan: a bracket, T 0\.2\./, "the model's own last notes")
  assert.match(fresh, /withinT/, 'the last review')
})

test('a context too small even when fresh ends the run with a clear error, not a loop', async () => {
  const llm = anthropicLike([{ calls: [finishCall('f')] }], 10)
  const r = await runAgent({ engine: fakeEngine(), llm, job: job(), context: 'Part: a long opening '.repeat(5), maxSteps: 20 })
  assert.match(r.error, /context is too small for this part/)
  assert.equal(r.finish, null)
  assert.ok(llm.seen.length < 15, `${llm.seen.length} calls`)
})

test("one turn's answers together are capped: later ones are cut harder, each saved whole; the tool list is cut too", async () => {
  const extra = Array.from({ length: 400 }, (_, k) => `tool_${k}`)
  const engine = fakeEngine({ tools: extra })
  for (const n of extra) engine.tools.get(n).description = `${n} does a great deal. ${'x'.repeat(200)}`
  const seen = []
  let i = 0
  const turns = [
    { calls: [1, 2, 3, 4, 5].map((k) => call(`g${k}`, 'guide_read', { section: String(k) })) },
    { calls: [{ id: 't', name: 'banana_tools', args: {} }] },
    { calls: [finishCall('f')] },
  ]
  const llm = {
    vision: true,
    async chat(req) {
      seen.push(req.messages)
      const t = turns[Math.min(i++, turns.length - 1)]
      return { text: '', toolCalls: t.calls, usage: { input: 1, output: 1, cost: 0 } }
    },
  }
  const j = job()
  await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 20 })
  const five = seen[1].find((m) => m.role === 'tool').results.map((x) => x.content)
  const total = five.reduce((n, c) => n + c.length, 0)
  assert.ok(total < 36000 + 2 * 800 + 5 * 300, `five answers add ${total} characters`)
  assert.match(five[0], /\[cut at 12000 of 20000/)
  assert.match(five[4], /\[cut at 800 of 20000/, 'the last cut to the least')
  assert.equal(fs.readdirSync(path.join(j.dir, 'input', 'banana-scan-work', 'answers')).filter((f) => f.includes('guide_read')).length, 5)
  const list = seen.at(-1).find((m) => m.role === 'tool' && m.results[0].name === 'banana_tools').results[0].content
  assert.match(list, /\[cut at 12000 of \d+ characters; the full answer is in banana-scan-work\/answers\/\d+-tools\.json/)
})

test('two pictures in the same millisecond are two files (R14)', async () => {
  const engine = fakeEngine({ images: 3 })
  const turns = [{ calls: [call('v', 'view_render')] }, { calls: [finishCall('f')] }]
  let i = 0
  const llm = { vision: true, async chat() { const t = turns[Math.min(i++, 1)]; return { text: '', toolCalls: t.calls, usage: { input: 1, output: 1, cost: 0 } } } }
  const realNow = Date.now
  Date.now = () => 1763000000000
  const j = job()
  try {
    await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 5, primer: false })
  } finally {
    Date.now = realNow
  }
  const views = fs.readdirSync(path.join(j.dir, 'agent')).filter((f) => f.startsWith('view-'))
  assert.equal(views.length, 3, views.join(', '))
})

test('a context smaller than assumed: the guides read for the model taken out of its opening, and the run carries on', async () => {
  // 30 000 characters: the guides read for it (20 000) fit the first request, not one with an answer or two on top.
  const { seen, baseUrl } = await scriptedServer(
    [{ calls: [call('a', 'scan_qa')] }, { calls: [call('b', 'view_render')] }, { calls: [call('c', 'scan_qa')] }, { calls: [finishCall('f')] }],
    24000,
  )
  const llm = createLlm({ provider: 'custom', baseUrl, model: 'small', timeoutMs: 5000 })
  const engine = fakeEngine()
  // A long answer to push the history past the limit.
  const base = engine.call
  engine.call = async (name, args) => (name === 'scan_qa' ? { text: 'q'.repeat(6000), json: {}, images: [] } : base(name, args))
  const logs = []
  const r = await runAgent({ engine, llm, job: job(), context: 'Part: test', maxSteps: 20, log: (s) => logs.push(s) })
  assert.equal(r.error, undefined, r.error)
  assert.equal(r.finish?.status, 'not_done')
  assert.match(textOf(seen[0].messages), /Read and asked for you before your first turn/, 'the first request had the guides')
  assert.ok(logs.some((l) => /taken out of its opening/.test(l)))
  const last = seen.at(-1)
  assert.doesNotMatch(textOf(last.messages), /Read and asked for you before your first turn/, 'later requests do not')
  assert.match(last.messages[0].content, /First read the app's guides/, 'the system prompt says to read them again')
})
