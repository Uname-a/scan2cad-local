// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part modelled by the person's own AI agent (external.js): the session a job
// holds at its modelling step — the agent's calls run on the engine, its files
// kept to the job's folder, finish handing the part back; an agent gone quiet
// left; a cancel ending it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ANSWER_CHARS, agentSession, agentSessions, mcpSetup, runExternalAgent } from '../src/external.js'

function fakeEngine(answers = {}) {
  const calls = []
  const tools = new Map(['guide_read', 'reverse_body_review', 'view_render', 'scan_open', 'bananascan_batch', 'bananascan_read'].map((n) => [n, { name: n, description: `${n}. More.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    call: async (name, args) => {
      calls.push([name, args])
      const a = answers[name]
      return typeof a === 'function' ? a(args) : (a ?? { text: `${name} done`, json: null, images: [] })
    },
  }
}

const jobOf = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-ext-'))
  fs.mkdirSync(path.join(dir, 'input'))
  return { id: `job-${path.basename(dir)}`, name: 'bracket', dir }
}
const tick = () => new Promise((r) => setImmediate(r))

test('the agent works the job through the session: engine calls, the path guard, a batch, the catalogue, then finish', async () => {
  const engine = fakeEngine({ view_render: { text: 'rendered', images: [{ mime: 'image/png', data: 'AAAA' }] } })
  const job = jobOf()
  const events = []
  const done = runExternalAgent({ engine, job, brief: 'THE BRIEF', onEvent: (e) => events.push(e) })
  await tick()
  const s = agentSession(job.id)
  assert.equal(s.brief, 'THE BRIEF')
  assert.deepEqual(agentSessions().find((x) => x.job === job.id)?.name, 'bracket')
  const g = await s.call('banana', { tool: 'guide_read', arguments: { topic: 'model' } })
  assert.equal(g.content, 'guide_read done')
  assert.deepEqual(engine.calls.at(-1), ['guide_read', { topic: 'model' }])
  // Pictures come back as they are.
  assert.deepEqual((await s.call('banana', { tool: 'view_render', arguments: {} })).images, [{ mime: 'image/png', data: 'AAAA' }])
  // The pipeline owns the scan, and files stay in the job's folder.
  assert.equal((await s.call('banana', { tool: 'scan_open', arguments: { path: 'x.stl' } })).isError, true)
  const out = await s.call('banana', { tool: 'reverse_body_review', arguments: { saveTo: path.join(path.parse(job.dir).root, 'elsewhere', 'r.json') } })
  assert.equal(out.isError, true)
  assert.match(out.content, /only inside the job's input folder/)
  await s.call('banana_batch', { calls: [{ tool: 'guide_read', arguments: {} }] })
  assert.equal(engine.calls.at(-1)[0], 'bananascan_batch')
  assert.match((await s.call('banana_tools', {})).content, /guide_read — guide_read\./)
  assert.equal((await s.call('banana', { tool: 'finish' })).isError, true)
  assert.equal((await s.call('nope', {})).isError, true)
  // finish needs its verdict and a summary.
  assert.equal((await s.call('finish', { status: 'done' })).isError, true)
  const fin = await s.call('finish', { status: 'met', summary: 'A bracket, two holes.' })
  assert.equal(fin.finished, true)
  const r = await done
  assert.equal(r.finish.status, 'met')
  assert.equal(r.calls, 10)
  assert.equal(agentSession(job.id), null)
  assert.ok(events.some((e) => e.type === 'tool' && e.name === 'guide_read'))
  // A call after the end is told so.
  assert.equal((await s.call('banana', { tool: 'guide_read' })).isError, true)
})

test('a long answer cut, the whole of it in a file read on with bananascan_read', async () => {
  const engine = fakeEngine({ guide_read: { text: 'x'.repeat(ANSWER_CHARS + 500) } })
  const job = jobOf()
  const done = runExternalAgent({ engine, job, brief: 'b' })
  await tick()
  const r = await agentSession(job.id).call('banana', { tool: 'guide_read', arguments: {} })
  assert.match(r.content, /cut at 40000 of 40500 characters/)
  const rel = r.content.match(/banana-scan-work\/answers\/[\w-]+\.json/)[0]
  assert.equal(fs.readFileSync(path.join(job.dir, 'input', rel), 'utf8').length, ANSWER_CHARS + 500)
  await agentSession(job.id).call('finish', { status: 'not_done', summary: 's' })
  await done
})

test('an agent that makes no call is left, the run carrying on; a cancel ends the session', async () => {
  const job = jobOf()
  const r = await runExternalAgent({ engine: fakeEngine(), job, brief: 'b', idleMs: 30 })
  assert.equal(r.finish, null)
  assert.match(r.error, /no call/)
  assert.equal(agentSession(job.id), null)

  const stop = new AbortController()
  const job2 = jobOf()
  const p = runExternalAgent({ engine: fakeEngine(), job: job2, brief: 'b', signal: stop.signal })
  await tick()
  stop.abort()
  await assert.rejects(p, (e) => e.code === 'cancelled')
  assert.equal(agentSession(job2.id), null)
})

test('Settings\' setup command: the launcher beside the installed app, its path written out; else Node and the script', () => {
  const win = mcpSetup({ execPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\Scan2CAD Local\\Scan2CAD Local.exe', electron: true, platform: 'win32', exists: () => true })
  assert.equal(win.command, 'C:\\Users\\me\\AppData\\Local\\Programs\\Scan2CAD Local\\scan2cad-mcp.cmd')
  assert.equal(win.claudeCode, 'claude mcp add --scope user scan2cad -- "C:\\Users\\me\\AppData\\Local\\Programs\\Scan2CAD Local\\scan2cad-mcp.cmd"')
  assert.doesNotMatch(win.claudeCode, /%LOCALAPPDATA%/)
  assert.deepEqual(JSON.parse(win.desktop), { mcpServers: { scan2cad: { command: win.command } } })
  const linux = mcpSetup({ execPath: '/opt/Scan2CAD Local/scan2cad-local', electron: true, platform: 'linux', exists: () => true })
  assert.equal(linux.command, '/opt/Scan2CAD Local/scan2cad-mcp')
  // Run from source (or a launcher missing): Node and bin/scan2cad-mcp.mjs.
  const src = mcpSetup({ execPath: 'C:\\node\\node.exe', electron: false, platform: 'win32', binFile: 'C:\\code\\scan2cad local\\server\\bin\\scan2cad-mcp.mjs' })
  assert.equal(src.claudeCode, 'claude mcp add --scope user scan2cad -- node "C:\\code\\scan2cad local\\server\\bin\\scan2cad-mcp.mjs"')
  assert.deepEqual(JSON.parse(src.desktop).mcpServers.scan2cad, { command: 'node', args: ['C:\\code\\scan2cad local\\server\\bin\\scan2cad-mcp.mjs'] })
  assert.equal(mcpSetup({ execPath: 'C:\\dev\\electron.exe', electron: true, platform: 'win32', exists: () => false, binFile: 'b.mjs' }).command, 'node')
})

test('the pause point runs before each engine call, and a pause there stops the call', async () => {
  const job = jobOf()
  const seen = []
  const engine = fakeEngine()
  const done = runExternalAgent({
    engine,
    job,
    brief: 'b',
    onCall: async (n) => {
      seen.push(n)
      if (n === 2) throw Object.assign(new Error('Paused'), { code: 'cancelled' })
    },
  })
  await tick()
  const s = agentSession(job.id)
  await s.call('banana', { tool: 'guide_read' })
  await assert.rejects(s.call('banana', { tool: 'guide_read' }), (e) => e.code === 'cancelled')
  assert.deepEqual(seen, [1, 2])
  assert.equal(engine.calls.length, 1)
  await s.call('finish', { status: 'not_done', summary: 's' })
  await done
})

test('a malformed batch from the agent is answered, not thrown: calls as JSON text, or holding a null (AUDIT-2026-11-30 L4)', async () => {
  const engine = fakeEngine()
  const job = jobOf()
  const events = []
  const done = runExternalAgent({ engine, job, brief: 'b', onEvent: (e) => events.push(e) })
  await tick()
  const s = agentSession(job.id)
  const asText = await s.call('banana_batch', { calls: JSON.stringify([{ tool: 'guide_read', arguments: {} }]) })
  assert.equal(asText.isError, undefined)
  assert.deepEqual(engine.calls.at(-1), ['bananascan_batch', { calls: [{ tool: 'guide_read', arguments: {} }] }])
  const withNull = await s.call('banana_batch', { calls: [null, { tool: 'guide_read' }] })
  assert.equal(withNull.isError, true)
  assert.equal((await s.call('banana_batch', { calls: 'guide_read' })).isError, true)
  assert.equal((await s.call('banana_batch', {})).isError, true)
  assert.equal(engine.calls.length, 1, 'only the batch given as JSON text reached the engine')
  assert.ok(events.some((e) => e.name === 'batch(guide_read)'))
  assert.ok(events.some((e) => e.name === 'batch(?, guide_read)'))
  await s.call('finish', { status: 'not_done', summary: 's' })
  await done
})

test('"Keep names out of what the AI model reads" covers an outside agent: the brief and answers hidden, its paths put back (AUDIT-2026-11-30 S13)', async () => {
  const job = jobOf()
  fs.writeFileSync(path.join(job.dir, 'input', 'bracket.stl'), 'solid x')
  const real = path.join(job.dir, 'input', 'bracket.stl')
  const engine = fakeEngine({ guide_read: { text: `The scan ${real} is open (bracket).` } })
  engine.tools.set('project_save', { name: 'project_save', description: 'project_save', inputSchema: { type: 'object' } })
  const done = runExternalAgent({ engine, job: { ...job, hideNames: true }, brief: `Model bracket, from ${real}.`, idleMs: 5000 })
  await tick()
  const s = agentSession(job.id)
  assert.doesNotMatch(s.brief, /bracket/)
  assert.ok(!s.brief.includes(job.dir), s.brief)
  assert.match(s.brief.replaceAll(path.sep, '/'), /Model part, from <job>\/input\/part\.stl\./)
  // The person's own list in the app keeps the part's name.
  assert.equal(agentSessions().find((x) => x.job === job.id)?.name, 'bracket')
  const g = await s.call('banana', { tool: 'guide_read', arguments: {} })
  assert.equal(g.content.replaceAll(path.sep, '/'), 'The scan <job>/input/part.stl is open (part).')
  // A file the agent names by the names it was given goes to the engine as it really is, arguments as JSON text too.
  await s.call('banana', { tool: 'project_save', arguments: { path: '<job>/input/part.bananascan' } })
  assert.deepEqual(engine.calls.at(-1), ['project_save', { path: path.join(job.dir, 'input', 'bracket.bananascan') }])
  await s.call('banana', { tool: 'project_save', arguments: JSON.stringify({ path: 'part.closed.bananascan' }) })
  assert.deepEqual(engine.calls.at(-1), ['project_save', { path: path.join(job.dir, 'input', 'bracket.closed.bananascan') }])
  await s.call('finish', { status: 'not_done', summary: 's' })
  await done
  // Not asked for: as it was.
  const job2 = jobOf()
  const done2 = runExternalAgent({ engine: fakeEngine(), job: job2, brief: `Model bracket in ${job2.dir}.`, idleMs: 5000 })
  await tick()
  assert.equal(agentSession(job2.id).brief, `Model bracket in ${job2.dir}.`)
  await agentSession(job2.id).call('finish', { status: 'not_done', summary: 's' })
  await done2
})
