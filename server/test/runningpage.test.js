// SPDX-License-Identifier: AGPL-3.0-only
// The page while a part runs: its progress on the taskbar button (AUDIT U2),
// the pictures the model saw shown in the activity log (U13), and a stale
// token told apart from other refusals (R11).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { taskbarProgress, sameProgress } = require('../../desktop/runstate.cjs')
const { queueSummary } = require('../../desktop/tray.cjs')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-running-'))
process.env.SCANLOCAL_DATA_DIR = tmp
const { startService } = await import('../src/service.js')
const { runAgent } = await import('../src/agent.js')

test('U2: the taskbar button shows the running scan, a scan waiting for the person in yellow, else nothing', () => {
  assert.deepEqual(taskbarProgress([]), { value: -1, mode: 'none' })
  assert.deepEqual(taskbarProgress(null), { value: -1, mode: 'none' })
  // Queued alone: nothing (held, or set to run later).
  assert.deepEqual(taskbarProgress([{ status: 'queued', progress: 0 }, { status: 'done', progress: 100 }]), { value: -1, mode: 'none' })
  assert.deepEqual(taskbarProgress([{ status: 'queued' }, { status: 'running', progress: 45 }]), { value: 0.45, mode: 'normal' })
  // Just started: a sliver, so the button shows it runs.
  assert.deepEqual(taskbarProgress([{ status: 'running', progress: 0 }]), { value: 0.02, mode: 'normal' })
  assert.deepEqual(taskbarProgress([{ status: 'running', progress: 140 }]), { value: 1, mode: 'normal' })
  assert.deepEqual(taskbarProgress([{ status: 'running', progress: 60, pausing: true }]), { value: 0.6, mode: 'paused' })
  // Waiting for the person (its axes to check): yellow where it stopped; a running scan comes first.
  assert.deepEqual(taskbarProgress([{ status: 'waiting', progress: 25 }]), { value: 0.25, mode: 'paused' })
  assert.deepEqual(taskbarProgress([{ status: 'waiting', progress: 25 }, { status: 'running', progress: 70 }]), { value: 0.7, mode: 'normal' })
  // To be modelled by hand: waiting for the person as well.
  assert.deepEqual(taskbarProgress([{ status: 'byhand', progress: 40 }]), { value: 0.4, mode: 'paused' })
  // Yellow for exactly what the tray counts as waiting, whatever a part's status.
  const source = fs.readFileSync(new URL('../src/jobs.js', import.meta.url), 'utf8')
  const ended = [.../const TERMINAL = new Set\(\[([^\]]+)\]\)/.exec(source)[1].matchAll(/'(\w+)'/g)].map((m) => m[1])
  assert.ok(ended.includes('byhand') && ended.includes('waiting'))
  for (const status of [...ended, 'draft', 'queued']) assert.equal(taskbarProgress([{ status, progress: 40 }]).mode === 'paused', queueSummary([{ status }]).waiting === 1, status)
  // Set again only for a percent's change or a new mode.
  assert.ok(sameProgress({ value: 0.451, mode: 'normal' }, { value: 0.449, mode: 'normal' }))
  assert.ok(!sameProgress({ value: 0.45, mode: 'normal' }, { value: 0.47, mode: 'normal' }))
  assert.ok(!sameProgress({ value: 0.45, mode: 'normal' }, { value: 0.45, mode: 'paused' }))
  assert.ok(!sameProgress(null, { value: -1, mode: 'none' }))
})

test('U13: a picture the model saw is saved under the name its event gives', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'agent-job-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  const tools = new Map(['view_render'].map((n) => [n, { name: n, description: n, inputSchema: { type: 'object' } }]))
  const engine = {
    tools,
    hasTool: (n) => tools.has(n),
    call: async (name) => (name === 'view_render' ? { text: '{"ok":true}', json: { ok: true }, images: [{ mime: 'image/png', data: 'iVBORw0KGgo=' }] } : { text: '{}', json: {}, images: [] }),
  }
  let i = 0
  const turns = [{ calls: [{ id: 'a', name: 'banana', args: { tool: 'view_render', arguments: {} } }] }, { calls: [{ id: 'b', name: 'finish', args: { status: 'met', summary: 'done', withinT: 95 } }] }]
  const llm = { label: 'fake', vision: true, chat: async () => ({ text: '', toolCalls: turns[Math.min(i++, 1)].calls, usage: { input: 1, output: 1, cost: 0 } }) }
  const events = []
  await runAgent({ engine, llm, job: { id: 'j1', dir, name: 'part' }, context: 'Part', maxSteps: 5, onEvent: (e) => events.push(e) })
  const img = events.find((e) => e.type === 'image')
  assert.match(img.file, /^view-\d+-1\.png$/)
  assert.ok(fs.existsSync(path.join(dir, 'agent', img.file)))
})

test('U13 and R11: the service serves the pictures of a job alone, and says a refusal is for the token', async () => {
  const token = 'running-token-1234'
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, apiToken: token })
  after(() => svc.close())
  const b = svc.url.replace(/\/$/, '')
  const h = { 'x-scan2cad-token': token }

  // A stale token (the service started again): 401 with code 'token', which the page says once.
  const stale = await fetch(`${b}/api/state`, { headers: { 'x-scan2cad-token': 'an-old-token-5678' } })
  assert.equal(stale.status, 401)
  assert.equal((await stale.json()).code, 'token')

  const job = await (await fetch(`${b}/api/jobs`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'bracket.stl' }) })).json()
  const agentDir = path.join(svc.jobs.dirOf(job.id), 'agent')
  fs.mkdirSync(agentDir, { recursive: true })
  const png = Buffer.from('89504e470d0a1a0a', 'hex')
  fs.writeFileSync(path.join(agentDir, 'view-1763380000000-1.png'), png)
  fs.writeFileSync(path.join(agentDir, 'transcript.jsonl'), '{}\n')
  // The image line names its file, so the page can show it.
  svc.jobs.log(job.id, '(picture)', { kind: 'image', file: 'view-1763380000000-1.png' })
  assert.equal(svc.jobs.readLog(job.id).at(-1).file, 'view-1763380000000-1.png')

  const seen = (id, name, headers = h) => fetch(`${b}/api/jobs/${id}/seen/${name}`, { headers })
  const r = await seen(job.id, 'view-1763380000000-1.png')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'image/png')
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png)
  // Behind the token as the rest of the API.
  assert.equal((await seen(job.id, 'view-1763380000000-1.png', {})).status, 401)
  // The pictures alone: not the transcript, nothing outside the folder, no other job's, none missing.
  assert.equal((await seen(job.id, 'transcript.jsonl')).status, 404)
  assert.equal((await seen(job.id, '..%2Fjob.json')).status, 404)
  assert.equal((await seen(job.id, 'view-..%2F..%2Fjob.png')).status, 404)
  assert.equal((await seen('no-such-job', 'view-1763380000000-1.png')).status, 404)
  assert.equal((await seen(job.id, 'view-1763380000000-2.png')).status, 404)
})
