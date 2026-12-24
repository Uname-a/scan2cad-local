// SPDX-License-Identifier: AGPL-3.0-only
// The person's own AI agents over the service (agentroutes.js, ROADMAP D10):
// connected and taken out at a click, one opened only for a part that waits
// for it, the part said to be whose, and a part whose run had no key given to
// their agent. Against stand-ins (fakeagents.js), never this computer's agents.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeAgents } from './fakeagents.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-agents-svc-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const { runExternalAgent } = await import('../src/external.js')
const fake = fakeAgents(path.join(tmp, 'agents of theirs'))
const opened = []
const svc = await startService({ port: 0, log: () => {}, openInbox: false, ownAgents: { env: fake.env, home: fake.home, probe: async () => 20, terminal: { file: 'term', words: (dir, program, args) => args }, window: async (_f, words) => opened.push(words) } })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')
const get = async (p) => (await fetch(base + p)).json()
const post = async (p, body = {}) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}
const rowOf = async (id) => (await get('/api/agents')).agents.find((a) => a.id === id)

test('the window\'s state asks no agent; the list does; connect and disconnect are each one call', async () => {
  await get('/api/state')
  assert.equal(fake.calls().length, 0)
  assert.equal((await rowOf('codex')).entry, 'no')
  const on = await post('/api/agents/codex/connect')
  // The engine's note is not agreed to yet: connected, and said not to be ready.
  assert.deepEqual([on.status, on.body.entry, on.body.ready, on.body.needs], [200, 'yes', false, 'consent'])
  assert.equal((await rowOf('codex')).lastSeen, null)
  await post('/api/agents/hello', { client: 'codex-mcp-client' })
  assert.ok((await rowOf('codex')).lastSeen)
  assert.equal((await post('/api/agents/claude-desktop/connect')).status, 404)
  assert.equal((await post('/api/agents/somebody/connect')).status, 404)
  assert.equal((await fetch(`${base}/api/agents/codex/connect`)).status, 404, 'never by a GET')
  assert.equal((await fetch(`${base}/api/agents/codex/connect`, { method: 'POST', headers: { origin: 'https://elsewhere.example' } })).status, 403)
})

test('opened for a part that waits for an agent, for no other; the part says who is at it; left at the person\'s word', async () => {
  const mine = (await post('/api/jobs', { name: 'a.stl', agent: 'external' })).body.id
  assert.equal((await post('/api/agents/codex/open', { job: mine })).status, 409, 'a draft waits for nobody')
  assert.equal((await post('/api/agents/codex/open', { job: '../x' })).status, 404)
  const dir = path.join(tmp, 'jobs', mine)
  const run = runExternalAgent({ engine: { tools: new Map(), hasTool: () => false }, job: { id: mine, name: 'a', dir }, brief: 'B' })
  assert.equal((await post('/api/agents/codex/open', { job: mine })).status, 200)
  assert.match(opened[0].at(-1), new RegExp(`Take up the job ${mine} `))
  assert.equal((await post('/api/agents/claude-code/open', { job: mine })).body.code, 'not-opened')
  await post(`/api/jobs/${mine}/agent`, { name: 'banana_tools', args: {}, by: 'claude-code' })
  const { sessions: [a], openers } = await get('/api/agent')
  assert.deepEqual(openers, [{ id: 'codex', name: 'Codex' }])
  assert.deepEqual([a.by, a.calls, a.doing], ['Claude Code', 1, 'banana_tools'])
  assert.ok(new Date(a.until) - Date.now() > 29 * 60000)
  assert.match(a.request, /scan2cad_join/)
  assert.equal((await post(`/api/jobs/${mine}/agent/leave`)).status, 200)
  assert.match((await run).error, /as you asked/)
  assert.equal((await post(`/api/jobs/${mine}/agent/leave`)).status, 409)
})

test('a part whose run had no key to use given to their agent; one there is nothing to model in is not', async () => {
  const id = (await post('/api/jobs', { name: 'b.stl' })).body.id
  assert.equal((await post(`/api/jobs/${id}/agent/take`)).status, 409, 'no files yet')
  assert.equal((await get(`/api/jobs/${id}`)).job.llm, null, 'refused, it is as it was')
  const clean = (await post('/api/jobs', { name: 'c.stl', purpose: 'clean' })).body.id
  assert.match((await post(`/api/jobs/${clean}/agent/take`)).body.error, /nothing to model/)
  const input = path.join(tmp, 'jobs', id, 'input')
  fs.mkdirSync(input, { recursive: true })
  fs.writeFileSync(path.join(input, 'b.stl'), 'solid x\nendsolid x\n')
  const start = svc.jobs.start
  let how = null
  svc.jobs.start = (x, opts) => ((how = opts), svc.jobs.get(x))
  svc.jobs.get(id).interrupted = { kind: 'run', keyMissing: true }
  const r = await post(`/api/jobs/${id}/agent/take`)
  svc.jobs.start = start
  assert.deepEqual([r.status, r.body.llm, how.resume], [200, { provider: 'external' }, true])
})
