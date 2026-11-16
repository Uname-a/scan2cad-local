// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The agent loop against a fake engine and a scripted model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runAgent } from '../src/agent.js'

function fakeEngine() {
  const calls = []
  const tools = new Map(['guide_read', 'scan_qa', 'view_render', 'reverse_body_review', 'scan_open', 'bananascan_batch', 'bananascan_read'].map((n) => [n, { name: n, description: `${n}. More.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      if (name === 'view_render') return { text: '{"ok":true}', json: { ok: true }, images: [{ mime: 'image/png', data: 'AAAA' }] }
      if (name === 'guide_read') return { text: 'x'.repeat(20000), json: null, images: [] }
      if (name === 'bananascan_batch') return { text: JSON.stringify({ results: args.calls.map((c) => ({ tool: c.tool, ok: true })) }), json: null, images: [] }
      return { text: '{"score":{"withinT":91}}', json: {}, images: [] }
    },
  }
}

function scriptedLlm(turns, { vision = true } = {}) {
  const seen = []
  let i = 0
  return {
    label: 'fake',
    vision,
    seen,
    async chat(req) {
      seen.push(JSON.parse(JSON.stringify(req.messages)))
      const t = turns[Math.min(i++, turns.length - 1)]
      return { text: t.text ?? '', toolCalls: t.calls ?? [], usage: { input: 10, output: 5, cost: 0.001 } }
    },
  }
}

const job = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-agent-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  return { id: 'j1', dir, name: 'part' }
}

test('the agent calls tools, is refused the reserved ones, cuts long answers to a file, and finishes', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    { calls: [{ id: 'a', name: 'banana', args: { tool: 'guide_read', arguments: { topic: ['model'] } } }] },
    { calls: [{ id: 'b', name: 'banana', args: { tool: 'scan_open', arguments: { path: 'x.stl' } } }, { id: 'c', name: 'banana', args: { tool: 'view_render', arguments: {} } }] },
    { calls: [{ id: 'd', name: 'banana_batch', args: { calls: [{ tool: 'scan_qa' }, { tool: 'reverse_body_review', arguments: { tolerance: 0.2 } }] } }] },
    { calls: [{ id: 'e', name: 'finish', args: { status: 'met', summary: 'done', withinT: 91 } }] },
  ])
  const j = job()
  const events = []
  const r = await runAgent({ engine, llm, job: j, context: 'Part: test', maxSteps: 20, onEvent: (e) => events.push(e) })
  assert.equal(r.finish.status, 'met')
  assert.equal(r.usage.turns, 4)
  assert.ok(Math.abs(r.usage.cost - 0.004) < 1e-9)
  assert.ok(!engine.calls.some((c) => c.name === 'scan_open'), 'scan_open never reaches the engine')
  // Turn 2's history: the long guide answer was cut and saved.
  const toolMsg = llm.seen[1].find((m) => m.role === 'tool')
  assert.ok(toolMsg.results[0].content.includes('[cut at 12000'))
  assert.ok(fs.readdirSync(path.join(j.dir, 'input', 'banana-scan-work', 'answers')).length === 1)
  // Turn 3's history: the refusal and the picture.
  const t3 = llm.seen[2].filter((m) => m.role === 'tool').pop()
  assert.match(t3.results[0].content, /reserved for the pipeline/)
  assert.equal(t3.images.length, 1)
  assert.ok(engine.calls.some((c) => c.name === 'bananascan_batch' && c.args.calls.length === 2))
  assert.ok(events.some((e) => e.type === 'image'))
})

test('the budget warning comes, and a run that never finishes stops at the budget', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'x', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 8 })
  assert.equal(r.finish, null)
  assert.equal(r.usage.turns, 8)
  const last = llm.seen.at(-1)
  assert.ok(last.some((m) => m.role === 'user' && m.content[0].text.startsWith('Budget:')))
})

test('a model without vision gets no pictures, and is told so', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm(
    [{ calls: [{ id: 'v', name: 'banana', args: { tool: 'view_render', arguments: {} } }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }],
    { vision: false },
  )
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 5 })
  const t = llm.seen[1].find((m) => m.role === 'tool')
  assert.equal(t.images.length, 0)
  assert.match(t.results[0].content, /without vision/)
})

test('writing outside the job folder is refused', async () => {
  const engine = fakeEngine()
  engine.tools.set('project_save', { name: 'project_save', description: '', inputSchema: {} })
  const llm = scriptedLlm([
    { calls: [{ id: 'p', name: 'banana', args: { tool: 'project_save', arguments: { path: 'C:/Windows/evil.bananascan' } } }] },
    { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] },
  ])
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 5 })
  assert.ok(!engine.calls.some((c) => c.name === 'project_save'))
})

test('a meta-tool called through banana runs as meant, and an empty tool name gets the right form', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    { calls: [{ id: 'a', name: 'banana', args: { tool: 'banana_tools', arguments: {} } }, { id: 'b', name: 'banana', args: { arguments: {} } }] },
    { calls: [{ id: 'c', name: 'banana', args: { tool: 'finish', arguments: { status: 'not_done', summary: 's' } } }] },
  ])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 5 })
  assert.equal(r.finish.status, 'not_done')
  const t = llm.seen[1].find((m) => m.role === 'tool')
  assert.match(t.results[0].content, /guide_read —/)
  assert.match(t.results[1].content, /Name the Banana Scan tool/)
})

test('a finish with the target reached but the verdict open is sent back once with the verdict', async () => {
  const engine = fakeEngine()
  const base = engine.call
  engine.call = async (name, args) =>
    name === 'reverse_body_review' && args?.places === 3
      ? { text: '', images: [], json: { target: { target: 90, got: 93.7, met: false, next: 'not done: Flange removed after failing and not built again' } } }
      : base(name, args)
  const llm = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
    { calls: [{ id: 'p', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] },
    { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
  ])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20 })
  assert.equal(r.finish.summary, 'second', 'the first finish was sent back, the second kept')
  const sentBack = llm.seen[1].find((m) => m.role === 'user' && /verdict is still open/.test(m.content?.[0]?.text ?? ''))
  assert.ok(sentBack, 'the model was told the verdict is open')
  assert.match(sentBack.content[0].text, /Flange removed after failing/)
  assert.equal(r.usage.turns, 3)
})

test('the wrap-up warning leaves room: at 70 turns it comes with at least 10 left', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'x', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 70 })
  const at = llm.seen.findIndex((msgs) => msgs.some((m) => m.role === 'user' && /^Budget:/.test(m.content?.[0]?.text ?? '')))
  assert.ok(at > 0 && 70 - at >= 10, `warned with ${70 - at} turns left`)
})
