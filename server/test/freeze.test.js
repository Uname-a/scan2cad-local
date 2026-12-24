// SPDX-License-Identifier: AGPL-3.0-only
// The engine's page frozen under a call (pagewatch.js) and under a run
// (afresh.js), with a stand-in for the engine whose call never settles and
// whose page says nothing: the call given up in time, the page closed once, the
// run gone on with from its checkpoint, a second freeze its end; and a slow page
// that is at work, waited for.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-freeze-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_CONFIG_DIR = path.join(tmp, 'config')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { Engine, FrozenPageError } = await import('../src/engine.js')
const { PageWatch, SILENT_MS, SILENT_STOPPED_MS, toolLimit } = await import('../src/pagewatch.js')
const { firstThreadSeconds, procSeconds } = await import('../src/threadtime.js')
const { throughFreeze } = await import('../src/afresh.js')
const { addedUsage, readCheckpoint, runPipeline } = await import('../src/pipeline.js')
const { runExternalAgent, agentSession } = await import('../src/external.js')
const { Settings } = await import('../src/settings.js')

const never = () => new Promise(() => {})
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** The page asked something: answered once it is awake. */
const pulse = async (page) => {
  while (!page.awake) await new Promise((r) => setTimeout(r, 5).unref())
}
const reply = (json) => ({ content: [{ type: 'text', text: JSON.stringify(json) }] })
const pageLost = (e) => e.code === 'page_lost' && e.frozen === true

/**
 * An engine with a stand-in server and page. page: { awake, works }, whether it answers, and whether its thread is at
 * work where it does not (null: that cannot be read); answer(name, args): the server's.
 */
function engineWith(answer, page = { awake: true, works: false }) {
  const lines = []
  const sent = []
  const host = { stops: 0, asks: 0, stop: async () => void host.stops++, pulse: () => (host.asks++, pulse(page)) }
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: host, outDir: path.join(tmp, 'out'), log: (l) => lines.push(l) })
  let worked = 1
  Object.assign(engine.watch, { lookMs: 10, workMs: 20, work: async () => (page.works === null ? null : page.works ? (worked += 0.1) : worked) })
  engine.silentMs = { idle: 60, held: 800 }
  engine.silentStoppedMs = { idle: 30, held: 200 }
  const client = {
    callTool: ({ name, arguments: args }, _schema, { signal } = {}) => (sent.push(name), Promise.race([Promise.resolve(answer(name, args)), new Promise((_, no) => signal?.addEventListener('abort', () => no(new Error('AbortError')), { once: true }))])),
    close: async () => {},
  }
  engine.client = client
  engine.start = async () => void (engine.client = client)
  engine.tools = new Map([['reverse_build_stop', {}]])
  return { engine, host, sent, lines, page }
}

test('a call whose page says nothing and does nothing is given up in time, the page closed once, and nothing sent to the next until a session is opened', async () => {
  const { engine, host, sent, lines, page } = engineWith((name) => (name === 'reverse_sketch_edit' && !page.awake ? never() : reply({ ok: true })))
  await engine.call('project_load', {})
  page.awake = false
  const at = Date.now()
  // Two calls out at once: one page, closed once, both told.
  const both = await Promise.allSettled([engine.call('reverse_sketch_edit', {}), engine.call('reverse_sketch_edit', {})])
  assert.ok(Date.now() - at < 2000)
  for (const r of both) assert.ok(r.reason instanceof FrozenPageError && r.reason.code === 'page_lost', String(r.reason))
  assert.match(both[0].reason.message, /^The engine stopped answering during reverse_sketch_edit and was closed\.$/)
  assert.equal(host.stops, 1)
  assert.ok(lines.some((l) => /has said nothing for .* s during reverse_sketch_edit, and does no work: it is frozen, and is closed/.test(l)), lines.join('\n'))
  const n = sent.length
  await assert.rejects(engine.call('reverse_feature_list', {}), pageLost)
  assert.equal(sent.length, n, 'nothing sent to the page that holds nothing')
  page.awake = true
  await engine.call('project_load', {})
  assert.equal((await engine.call('reverse_feature_list', {})).json.ok, true)
})

test('a long tool on a page that answers is waited for, and one on a page held up by its own work, as long as the engine lets a tool run', async () => {
  let done
  const { engine, host, page, lines } = engineWith((name) => (name === 'mesh_smooth' ? new Promise((r) => (done = () => r(reply({ smoothed: true })))) : reply({})))
  const slow = engine.call('mesh_smooth', {})
  await wait(300)
  assert.ok(host.asks > 2, 'the page was asked')
  // Silent well past the first limit, its thread at work, or its work not to be read.
  Object.assign(page, { awake: false, works: true })
  await wait(250)
  page.works = null
  await wait(150)
  page.awake = true
  await wait(50)
  done()
  assert.equal((await slow).json.smoothed, true)
  assert.equal(host.stops, 0)
  // One that counts without an end is closed at the last.
  Object.assign(page, { awake: false, works: true })
  await assert.rejects(engine.call('mesh_smooth', {}), pageLost)
  assert.equal(host.stops, 1)
  assert.ok(lines.some((l) => /though it may be at work: it is closed/.test(l)), lines.join('\n'))
})

test('a page that is gone, or a host that cannot ask, is not taken for frozen; a quick call asks nothing', async () => {
  const { engine, host } = engineWith((name) => (name === 'scan_qa' ? wait(300).then(() => reply({ ok: true })) : reply({ ok: true })))
  for (let i = 0; i < 20; i++) await engine.call('scan_query', {})
  assert.equal(host.asks, 0)
  host.pulse = () => Promise.reject(new Error('the browser is not running'))
  assert.equal((await engine.call('scan_qa', {})).json.ok, true)
  assert.equal(await engine.frozen(), false)
  const plain = new PageWatch({ ask: null })
  assert.equal(await plain.over('x', async (cut) => cut), null)
})

test('a question that went with a page opened again since is asked anew, not taken for silence', async () => {
  let asked = 0
  const found = []
  const w = new PageWatch({ ask: () => (++asked === 1 ? never() : Promise.resolve()), work: async () => 1, onFrozen: async (how) => (found.push(how), new Error('frozen')), lookMs: 10, workMs: 20 })
  assert.equal(await w.over('x', () => wait(400).then(() => 'made'), { idle: 50, held: 200 }), 'made')
  assert.deepEqual(found, [])
  assert.ok(asked > 2)
})

test('a stop that a frozen page does not hear: the call ends at once, the page is closed after seconds', async () => {
  const { engine, host, page, lines } = engineWith(() => never())
  page.awake = false
  engine.silentMs = { idle: 60000, held: 60000 }
  const abort = new AbortController()
  const call = engine.call('reverse_network_auto', {}, { signal: abort.signal })
  await wait(20)
  abort.abort()
  await assert.rejects(call, { code: 'cancelled' })
  assert.equal(host.stops, 0)
  // What is asked next waits for the stop, and is told of the page, not that it was cancelled.
  await assert.rejects(engine.call('history_checkpoint', {}, { signal: new AbortController().signal }), pageLost)
  await engine.settling
  assert.equal(host.stops, 1)
  assert.equal(engine.lost.frozen, true)
  assert.ok(lines.some((l) => /during a stop, and does no work: it is frozen/.test(l)), lines.join('\n'))
})

test('asked whether it is frozen, a page that answers says no at once, one at work once it is done, a frozen one is closed', async () => {
  const { engine, host, page } = engineWith(() => reply({}))
  assert.equal(await engine.frozen(), false)
  Object.assign(page, { awake: false, works: true })
  setTimeout(() => (page.awake = true), 100)
  assert.equal(await engine.frozen(), false)
  assert.equal(host.stops, 0)
  Object.assign(page, { awake: false, works: false })
  assert.equal(await engine.frozen(), true)
  assert.equal(host.stops, 1)
})

test('the limits: a stop is waited for less, and every tool longer than the engine itself gives it', () => {
  for (const k of ['idle', 'held']) assert.ok(SILENT_STOPPED_MS[k] < SILENT_MS[k])
  assert.ok(toolLimit('reverse_feature_add') > 600e3 && SILENT_MS.held > 600e3)
  assert.ok(toolLimit('reverse_body_fillet_try') > 360e3 && toolLimit('reverse_body_fillet_try') < toolLimit('scan_open'))
  assert.equal(toolLimit('bananascan_batch'), 30 * 60e3)
})

test("a program's first thread: its time grows with its work, and is read from Linux's own list", async (t) => {
  // "123 (a (b) c) S 1 …": the name may hold anything, brackets too.
  assert.equal(procSeconds(`123 (chrome (x) y) S ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 250, 50, 0].join(' ')}`), 3)
  assert.equal(await firstThreadSeconds(null), null)
  assert.equal(await firstThreadSeconds(process.pid, { platform: 'darwin' }), null)
  if (!['win32', 'linux'].includes(process.platform)) return t.skip('not read here')
  const a = await firstThreadSeconds(process.pid)
  if (a === null) return t.skip('PowerShell did not answer in time')
  for (const until = Date.now() + 300; Date.now() < until; );
  assert.ok((await firstThreadSeconds(process.pid)) - a > 0.03)
})

// ---- a run

const frozen = (tool) => new FrozenPageError(tool)
const usage = (turns, cost) => ({ input: 100 * turns, output: 10 * turns, cost, costKnown: true, turns })

test('a run goes on from its checkpoint once, what a model was paid kept in it and counted; the second freeze ends it', async () => {
  let kept = { turns: 8, usage: usage(12, 0.6), result: {}, project: 'p' }
  const steps = { read: () => kept && { ...kept }, write: (_dir, s) => (kept = { ...s, project: 'p' }), added: addedUsage }
  const lines = []
  const told = []
  const job = { dir: 'x', resume: true }
  const ctx = { log: (l) => lines.push(l), event: (e) => told.push(e) }
  const spent = []
  kept.usage = usage(4, 0.2)
  const attempt = async (c) => {
    spent.push(c.spent)
    c.event({ type: 'agent', usage: usage(6, 0.3) })
    if (spent.length === 1) kept = { ...kept, turns: 8, usage: usage(8, 0.4) }
    throw frozen('reverse_feature_add')
  }
  await assert.rejects(throughFreeze(job, ctx, attempt, steps), (e) => pageLost(e) && /stopped answering a second time in this run, during reverse_feature_add: the run stops here\. Its last save is kept/.test(e.message))
  assert.deepEqual(spent, [0, 0.3])
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^The engine stopped answering during reverse_feature_add\. It was closed and is started afresh\. The run goes on from its last save, after 8 turns of modelling\.$/)
  // The four turns before this run and all six of it, the two since the save too.
  assert.equal(kept.usage.turns, 10)
  assert.equal(Number(kept.usage.cost.toFixed(2)), 0.5)
  // The job counts a run's spend from its last word on it: the second attempt's goes on from the first's.
  assert.deepEqual(told.map((e) => e.usage.turns), [6, 12])
})

test('a run frozen before its first save starts over once, but no model is asked from the start again, and a cancelled one is left', async () => {
  const steps = { read: () => null, write: () => assert.fail('nothing to write'), added: addedUsage }
  const lines = []
  const job = { dir: 'x' }
  let n = 0
  assert.equal(await throughFreeze(job, { log: (l) => lines.push(l) }, async () => (++n === 1 ? Promise.reject(frozen('scan_open')) : 'made'), steps), 'made')
  assert.equal(job.resume, false)
  assert.match(lines[0], /starts over\.$/)
  n = 0
  await assert.rejects(throughFreeze({ dir: 'x' }, {}, async (c) => (n++, c.event({ type: 'agent' }), Promise.reject(frozen('scan_qa'))), steps), /no save to go on from/)
  assert.equal(n, 1)
  const abort = new AbortController()
  n = 0
  await assert.rejects(throughFreeze({ dir: 'x' }, { signal: abort.signal }, async () => (n++, abort.abort(), Promise.reject(frozen('scan_qa'))), steps), pageLost)
  assert.equal(n, 1)
  // Any other error is the run's own.
  await assert.rejects(throughFreeze({ dir: 'x' }, {}, async () => Promise.reject(new Error('No closed solid')), steps), /No closed solid/)
})

test('the pipeline: a freeze after the model finished asks it nothing again', async (t) => {
  let asked = 0
  const server = http.createServer((req, res) => {
    asked++
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ status: 'met', summary: 'ok', withinT: 95 }) } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: true }, llm: { provider: 'custom', model: 'a' }, keys: { custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` } } })
  fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
  const qa = { noise: { median: 0.01 } }
  fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ result: { id: 'j', name: 'part', prep: [], warnings: [], qa, scanFile: 'part.stl' }, qa, inspect: null, align: {}, bounds: { min: [0, 0, 0], max: [10, 10, 10] }, tol: { T: 0.1, why: 'the ideal' }, turns: 0, usage: null }))
  const tools = new Map(['guide_read', 'scan_qa', 'reverse_body_review'].map((n) => [n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } }]))
  let pages = 0
  let saved = false
  const seen = []
  const engine = {
    tools,
    hasTool: (n) => tools.has(n),
    ensurePage: async () => void pages++,
    call: async (name, args) => {
      seen.push(name)
      if (name === 'project_save') (fs.writeFileSync(args.path, 'project'), (saved = path.basename(args.path) === 'checkpoint.bananascan'))
      // Frozen in the first check after the model's part was saved, whichever attempt it is.
      if (saved && name === 'reverse_body_check') throw frozen(name)
      return { text: '{}', json: {}, images: [] }
    },
  }
  const lines = []
  const err = await runPipeline({ id: 'j', name: 'part', dir, resume: true }, { engine, settings, log: (m) => lines.push(m), stage: () => {} }).catch((e) => e)
  assert.match(err.message, /a second time in this run, during reverse_body_check/)
  assert.equal(err.code, 'page_lost')
  assert.equal(asked, 1, 'the model was asked once')
  assert.equal(pages, 2)
  assert.ok(lines.some((l) => /goes on from its last save, the modelling done\.$/.test(l)), lines.join('\n'))
  assert.ok(lines.some((l) => /^The model had finished the part/.test(l)), lines.join('\n'))
  assert.ok(!seen.some((n) => n === 'reverse_feature_add'), 'the built-in route is not run in its place')
  const cp = readCheckpoint(dir)
  assert.equal(cp.modelled, true)
  assert.equal(cp.usage.turns, 1)
})

test("the person's own agent is told of a freeze, and the run takes the part back from it at once", async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'agent-'))
  const tools = new Map([['scan_qa', { name: 'scan_qa', description: 'x', inputSchema: { type: 'object' } }]])
  const engine = { tools, hasTool: (n) => tools.has(n), call: async () => Promise.reject(frozen('scan_qa')) }
  const run = runExternalAgent({ engine, job: { id: 'ext', name: 'part', dir }, brief: 'b' })
  const said = await Promise.all([assert.rejects(run, pageLost), agentSession('ext').call('banana', { tool: 'scan_qa' })])
  assert.equal(said[1].isError, true)
  assert.match(said[1].content, /scan2cad_join with job "ext"/)
  assert.equal(agentSession('ext'), null)
})
