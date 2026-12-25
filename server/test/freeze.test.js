// SPDX-License-Identifier: AGPL-3.0-only
// The engine's page frozen under a call (pagewatch.js) and under a run
// (afresh.js), with a stand-in for the engine whose call never settles and
// whose page says nothing: the call given up in time, the page closed once, the
// run gone on with from its checkpoint three times, a fourth freeze its end; and a slow page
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
const { HOLDS_PAGE, PageWatch, SILENT_HOLDING_MS, SILENT_MS, SILENT_STOPPED_MS, toolLimit } = await import('../src/pagewatch.js')
const { procStat, stoodStill, threadLook, windowsLook } = await import('../src/threadtime.js')
const { stallsIn, throughFreeze } = await import('../src/afresh.js')
const { EDIT_SAVE, addedUsage, deviationReadings, projectFiles, readCheckpoint, runEdit, runPipeline } = await import('../src/pipeline.js')
const { runExternalAgent, agentSession } = await import('../src/external.js')
const { Settings } = await import('../src/settings.js')
const { banana, call: made, madeUpModel } = await import('./madeupmodel.js')

const never = () => new Promise(() => {})
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** The page asked something: answered once it is awake. */
const pulse = async (page) => {
  while (!page.awake) await new Promise((r) => setTimeout(r, 5).unref())
}
const reply = (json) => ({ content: [{ type: 'text', text: JSON.stringify(json) }] })
const pageLost = (e) => e.code === 'page_lost' && e.frozen === true

/** A look at a page's program that does nothing (threadtime.js threadLook). */
const STILL = { pid: 1, worked: 1, all: 5, turn: false, wanting: false, beside: 0 }

/**
 * An engine with a stand-in server and page. page: { awake, works, look }, whether it answers, whether its thread is at
 * work where it does not (null: that cannot be read), and what else a look at it finds; answer(name, args): the server's.
 */
function engineWith(answer, page = { awake: true, works: false }) {
  const lines = []
  const sent = []
  const host = { plain: false, get withoutTurbofan() { return this.plain }, stops: 0, asks: 0, stop: async () => void host.stops++, pulse: () => (host.asks++, pulse(page)) }
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: host, outDir: path.join(tmp, 'out'), log: (l) => lines.push(l) })
  let worked = 1
  Object.assign(engine.watch, { lookMs: 10, workMs: 20, look: async () => (page.works === null ? null : { ...STILL, worked: page.works ? (worked += 0.1) : worked, ...page.look }) })
  engine.silentMs = { idle: 60, held: 800 }
  engine.silentStoppedMs = { idle: 30, held: 200 }
  engine.silentHoldingMs = { idle: 30, held: 30, sure: true }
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
  for (const r of both) assert.ok(r.reason instanceof FrozenPageError && r.reason.code === 'page_lost' && !r.reason.atWork, String(r.reason))
  assert.match(both[0].reason.message, /^The engine stopped answering during reverse_sketch_edit and was closed\.$/)
  assert.equal(host.stops, 1)
  assert.ok(lines.some((l) => /has said nothing for .* s during reverse_sketch_edit, and does no work: it is frozen, and is closed/.test(l)), lines.join('\n'))
  assert.equal(host.plain, true, 'the next page without the compiler’s top tier')
  assert.equal(lines.filter((l) => /TurboFan/.test(l)).length, 1)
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
  await assert.rejects(engine.call('mesh_smooth', {}), (e) => pageLost(e) && e.atWork)
  // Whoever asks next is told the same of it.
  await assert.rejects(engine.call('scan_query', {}), (e) => pageLost(e) && e.atWork)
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
  const w = new PageWatch({ ask: () => (++asked === 1 ? never() : Promise.resolve()), look: async () => STILL, onFrozen: async (how) => (found.push(how), new Error('frozen')), lookMs: 10, workMs: 20 })
  assert.equal(await w.over('x', () => wait(400).then(() => 'made'), { idle: 50, held: 200 }), 'made')
  assert.deepEqual(found, [])
  assert.ok(asked > 2)
})

test('a stop that a frozen page does not hear: the call ends at once, the page is closed after seconds', async () => {
  const { engine, host, page, lines } = engineWith(() => never())
  page.awake = false
  engine.silentMs = { idle: 60000, held: 60000 }
  const abort = new AbortController()
  const call = engine.call('reverse_build', {}, { signal: abort.signal })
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

test('a stop of what is known to hold the page: the page is given up while it is at work still, not looked into', async () => {
  const { engine, host, page, lines } = engineWith(() => never(), { awake: false, works: true })
  engine.silentMs = { idle: 60000, held: 60000 }
  engine.silentStoppedMs = { idle: 60000, held: 60000 }
  let looks = 0
  engine.watch.look = async () => (looks++, { ...STILL, worked: looks })
  const abort = new AbortController()
  const call = engine.call('reverse_network_auto', {}, { signal: abort.signal })
  await wait(20)
  abort.abort()
  await assert.rejects(call, { code: 'cancelled' })
  await assert.rejects(engine.call('history_checkpoint', {}), pageLost)
  assert.deepEqual([host.stops, looks, page.awake], [1, 0, false])
  assert.ok(lines.some((l) => /during a stop, though it may be at work: it is closed/.test(l)), lines.join('\n'))
})

test('the part after one cancelled on a frozen page: its session opened on a fresh page, no freeze of its own', async () => {
  const { engine, host, page } = engineWith((name) => (name === 'reverse_network_auto' ? never() : name === 'reverse_build_stop' && !page.awake ? never() : reply({ ok: true })))
  let pages = 0
  engine.ensurePage = async () => (pages++, (page.awake = true))
  page.awake = false
  const abort = new AbortController()
  const call = engine.call('reverse_network_auto', {}, { signal: abort.signal })
  await wait(20)
  abort.abort()
  await assert.rejects(call, { code: 'cancelled' })
  assert.equal((await engine.call('session_reset', {})).json.ok, true)
  assert.deepEqual([host.stops, pages, engine.lost], [1, 1, null])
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
  assert.ok(SILENT_HOLDING_MS.held < SILENT_STOPPED_MS.held && [...HOLDS_PAGE].every((name) => toolLimit(name) > 600e3))
  assert.ok(toolLimit('reverse_feature_add') > 600e3 && SILENT_MS.held > 600e3)
  assert.ok(toolLimit('reverse_body_fillet_try') > 360e3 && toolLimit('reverse_body_fillet_try') < toolLimit('scan_open'))
  assert.equal(toolLimit('bananascan_batch'), 30 * 60e3)
})

test('a page given no turn by a busy computer is waited for, up to the last; one that stands still is closed', async () => {
  const { engine, host, page } = engineWith((name) => (name === 'mesh_smooth' ? wait(400).then(() => reply({ smoothed: true })) : never()))
  // Its thread does no work at all, but is ready to: the same, but for that, as the frozen one below.
  Object.assign(page, { awake: false, works: false, look: { turn: true } })
  assert.equal((await engine.call('mesh_smooth', {})).json.smoothed, true)
  assert.equal(host.stops, 0)
  page.look = {}
  await assert.rejects(engine.call('mesh_other', {}), pageLost)
  assert.equal(host.stops, 1)
})

test('the computer asleep under a call: the page has its whole time anew once it is awake', async () => {
  // A clock of its own: each look a second, the computer asleep for eight hours after the tenth.
  let clock = 0
  let looks = 0
  let answered = false
  const found = []
  const w = new PageWatch({
    ask: () => (answered ? Promise.resolve() : never()),
    look: async () => STILL,
    onFrozen: async (how) => (found.push(how), new Error('frozen')),
    now: () => clock,
    sleep: async (ms) => {
      looks++
      clock += ms + (looks === 10 ? 8 * 3600e3 : 0)
      // Slow for another twelve seconds, less than the fifteen, but more with the nine before.
      if (looks === 22) answered = true
      await new Promise((r) => setImmediate(r))
    },
  })
  assert.equal(await w.over('x', () => wait(300).then(() => 'made')), 'made')
  assert.deepEqual(found, [])
  assert.ok(looks > 30)
})

test("Linux's stat of a thread, as the kernel writes it: the name may hold spaces, brackets and a new line", () => {
  // Read in Ubuntu, kernel 6.6: cat /proc/1/task/1/stat. utime 16, stime 38 (the 14th and 15th).
  const line = (name, state = 'S') => `1 (${name}) ${state} 0 1 1 0 -1 4194560 4065 45350 114 685 16 38 69 99 20 0 1 0 126 22077440 3028 18446744073709551615 1 1 0 0 0 0 671173123 4096 1260 0 0 0 17 10 0 0 0 0 0 0 0 0 0 0 0 0 0\n`
  for (const name of ['systemd', 'Web Content', 'chrome (x) y', ':-) S 9 9', '((', '))', 'a\nb', '']) assert.deepEqual(procStat(line(name)), { state: 'S', seconds: 0.54 }, name)
  assert.equal(procStat(line('x', 'R')).state, 'R')
  for (const bad of ['', '1 (x', '1 (x) S 0 1', null]) assert.equal(procStat(bad), null)
})

test("a look by Linux's own list: the first thread's time and state, and who else wants a turn", async () => {
  const proc = fs.mkdtempSync(path.join(tmp, 'proc-'))
  const put = (pid, tid, state, ticks) => {
    const dir = path.join(proc, String(pid), ...(tid ? ['task', String(tid)] : []))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'stat'), `${tid ?? pid} (Chrome (x) IO) ${state} 0 1 1 0 -1 4194560 4065 45350 114 685 ${ticks} 0 69 99 20 0 1 0 126 22077440 3028\n`)
  }
  const look = (beside = null) => threadLook(40, { beside, platform: 'linux', proc })
  put(40, null, 'S', 300)
  put(40, 40, 'S', 200)
  put(40, 41, 'S', 100)
  assert.deepEqual(await look(), { pid: 40, worked: 2, all: 3, turn: false, wanting: false, beside: 0 })
  put(40, 41, 'R', 100)
  assert.equal((await look()).wanting, true)
  // Waiting for the disk (D) is not for good.
  put(40, 40, 'D', 200)
  assert.deepEqual([(await look()).turn, (await look(50)).beside], [true, 0])
  put(50, null, 'S', 700)
  put(50, 50, 'S', 700)
  assert.equal((await look(50)).beside, 7)
  assert.equal(await threadLook(99, { platform: 'linux', proc }), null)
})

test('stood still for good: no work, waiting, and nobody it waits for at work or kept from it', () => {
  const still = (after = {}, before = {}) => stoodStill({ ...STILL, ...before }, { ...STILL, ...after }, 5)
  assert.equal(still(), true)
  // One of its helpers counts on a core of its own while it waits: the freeze of STUDIO.md W68.
  assert.equal(still({ all: 9.9, wanting: true }), true)
  assert.equal(still({ worked: 1.1 }), false)
  assert.equal(still({ turn: true }), false)
  assert.equal(still({}, { turn: true }), false)
  // A helper wants its turn, and the whole program got next to none.
  assert.equal(still({ all: 5.1, wanting: true }), false)
  // The drawing process at work for it; not one that only keeps a spinner turning.
  assert.equal(still({ beside: 3 }), false)
  assert.equal(still({ beside: 1.4 }), true)
  // Another program by now, or none read.
  assert.equal(still({ pid: 2 }), false)
  assert.equal(stoodStill(null, STILL, 5), false)
})

test("a program's first thread on this computer: its time grows with its work", async (t) => {
  assert.equal(await threadLook(null), null)
  assert.equal(await threadLook(process.pid, { platform: 'darwin' }), null)
  assert.deepEqual(windowsLook(7, '20000000 Wait UserRequest 50000000 0 30000000 0\r\n'), { pid: 7, worked: 2, all: 5, turn: false, wanting: false, beside: 3 })
  assert.equal(windowsLook(7, '20000000 Ready - 50000000 0 0 0').turn, true)
  assert.equal(windowsLook(7, '20000000 Wait PageIn 50000000 2 0 0').turn, true)
  assert.equal(windowsLook(7, '20000000 Wait UserRequest 50000000 0 0 2').wanting, true)
  for (const bad of ['', '1 Wait', 'x Wait UserRequest 5 0 0 0', undefined]) assert.equal(windowsLook(7, bad), null)
  if (!['win32', 'linux'].includes(process.platform)) return t.skip('not read here')
  const a = await threadLook(process.pid)
  if (a === null) return t.skip('PowerShell did not answer in time')
  for (const until = Date.now() + 300; Date.now() < until; );
  const b = await threadLook(process.pid, { beside: process.pid })
  assert.ok(b.worked - a.worked > 0.03 && b.all >= b.worked && b.beside > 0, JSON.stringify([a, b]))
})

// ---- a run

const frozen = (tool) => new FrozenPageError(tool)
const usage = (turns, cost) => ({ input: 100 * turns, output: 10 * turns, cost, costKnown: true, turns })

test('a run goes on from its checkpoint three times, what a model was paid kept in it and counted; the fourth freeze ends it', async () => {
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
  await assert.rejects(throughFreeze(job, ctx, attempt, steps), (e) => pageLost(e) && /stopped answering a fourth time in this run, during reverse_feature_add: the run stops here\. Its last save is kept/.test(e.message))
  assert.deepEqual(spent.map((x) => Number(x.toFixed(2))), [0, 0.3, 0.6, 0.9])
  assert.equal(lines.length, 3)
  assert.match(lines[0], /^The engine stopped answering during reverse_feature_add\. It was closed and is started afresh\. The run goes on from its last save, after 8 turns of modelling\.$/)
  // The four turns before this run and all it was paid since, each time's two turns after the save too: as it stood when last gone on with.
  assert.equal(kept.usage.turns, 22)
  assert.equal(Number(kept.usage.cost.toFixed(2)), 1.1)
  // The job counts a run's spend from its last word on it: the second attempt's goes on from the first's.
  assert.deepEqual(told.map((e) => e.usage.turns), [6, 12, 18, 24])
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
  assert.match(err.message, /a fourth time in this run, during reverse_body_check/)
  assert.equal(err.code, 'page_lost')
  assert.equal(asked, 1, 'the model was asked once')
  assert.equal(pages, 4)
  assert.ok(lines.some((l) => /goes on from its last save, the modelling done\.$/.test(l)), lines.join('\n'))
  assert.ok(lines.some((l) => /^The model had finished the part/.test(l)), lines.join('\n'))
  assert.ok(!seen.some((n) => n === 'reverse_feature_add'), 'the built-in route is not run in its place')
  const cp = readCheckpoint(dir)
  assert.equal(cp.modelled, true)
  assert.equal(cp.usage.turns, 1)
})

test('the pipeline: a freeze after the built-in route finished keeps its part', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: false } })
  const qa = { noise: { median: 0.01 } }
  fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
  fs.writeFileSync(
    path.join(dir, 'checkpoint.json'),
    JSON.stringify({ result: { id: 'j', name: 'part', prep: [], warnings: [], qa, scanFile: 'part.stl', profile: { kept: 'Surfaces' } }, qa, inspect: null, align: {}, bounds: { min: [0, 0, 0], max: [10, 10, 10] }, tol: { T: 0.1, why: 'the id' }, turns: 0, usage: null, modelled: true, route: 'profile' }),
  )
  const seen = []
  let pages = 0
  const engine = {
    tools: new Map(),
    hasTool: () => false,
    ensurePage: async () => void pages++,
    call: async (name) => {
      seen.push(name)
      if (name === 'reverse_body_check' && pages < 2) throw frozen(name)
      if (name === 'reverse_body_check') return { json: { bodies: [{ id: 1, name: 'Surfaces', closed: true, solids: 1, faults: 0 }] } }
      if (name === 'reverse_export_step') throw Object.assign(new Error('stop here'), { code: 'test_stop' })
      return { text: '{}', json: {}, images: [] }
    },
  }
  const lines = []
  await runPipeline({ id: 'j', name: 'part', dir, resume: true }, { engine, settings, log: (m) => lines.push(m), stage: () => {} }).catch((e) => e)
  assert.equal(pages, 2)
  assert.ok(seen.includes('reverse_export_step'), 'it comes to its export')
  assert.ok(lines.some((l) => /^The part was built already: it is checked/.test(l)), lines.join('\n'))
  assert.ok(!seen.some((n) => /^reverse_(sketch|section|feature_add|feature_clear)/.test(n)), `nothing of it is built again: ${seen.join(' ')}`)
})

const COMPARE = 'reverse_body_compare_in_deviation'

test('a call the page froze in is known for the rest of the run: at once where it was at work, the second time where it hung', async () => {
  assert.equal(stallsIn(undefined, COMPARE), false)
  assert.equal(stallsIn([{ tool: COMPARE, atWork: false }, { tool: 'reverse_build', atWork: true }], COMPARE), false)
  assert.equal(stallsIn([{ tool: COMPARE, atWork: true }], COMPARE), true)
  assert.equal(stallsIn([{ tool: COMPARE, atWork: false }, { tool: COMPARE, atWork: false }], COMPARE), true)
  const seen = []
  const errors = [new FrozenPageError(COMPARE), new FrozenPageError(COMPARE, { atWork: true })]
  await throughFreeze({ dir: 'x' }, {}, async (c) => {
    seen.push(c.froze)
    if (errors.length) throw errors.shift()
  }, { read: () => null })
  assert.deepEqual(seen, [[], [{ tool: COMPARE, atWork: false }], [{ tool: COMPARE, atWork: false }, { tool: COMPARE, atWork: true }]])
})

test('a comparison known to stall is not asked for, and the readings of a part before go', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'colours-'))
  for (const side of ['scan', 'reference']) fs.writeFileSync(path.join(dir, `deviation-${side}.ply`), 'of the part before')
  const lines = []
  assert.equal(await deviationReadings({ dir, T: 0.1, tryCall: async () => assert.fail('asked'), log: (l) => lines.push(l), stalled: true }), null)
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.match(lines.join(' | '), /earlier in this run; left out$/)
})

test('the pipeline: a comparison that holds the page past every limit costs the run its colours, not its part', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: false, exportStl: false, export3mf: false } })
  const qa = { noise: { median: 0.01 } }
  fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
  fs.writeFileSync(
    path.join(dir, 'checkpoint.json'),
    JSON.stringify({ result: { id: 'j', name: 'part', prep: [], warnings: [], qa, scanFile: 'part.stl', profile: { kept: 'Surfaces' } }, qa, inspect: null, align: {}, bounds: { min: [0, 0, 0], max: [10, 10, 10] }, tol: { T: 0.1, why: 'the id' }, turns: 0, usage: null, modelled: true, route: 'profile' }),
  )
  let pages = 0
  let asked = 0
  const engine = {
    tools: new Map(),
    hasTool: () => false,
    printPdf: async () => null,
    ensurePage: async () => void pages++,
    call: async (name, args) => {
      if (name === COMPARE) {
        asked++
        throw new FrozenPageError(name, { atWork: true })
      }
      if (name === 'reverse_body_check') return { json: { bodies: [{ id: 1, name: 'Surfaces', closed: true, solids: 1, faults: 0, volume: 5 }] } }
      if (/^reverse_export_step|^project_save/.test(name)) fs.writeFileSync(args.path, 'made')
      return { text: '{}', json: {}, images: [] }
    },
  }
  const lines = []
  const result = await runPipeline({ id: 'j', name: 'part', dir, resume: true }, { engine, settings, log: (m) => lines.push(m), stage: () => {} })
  assert.equal(asked, 1, 'not asked for again')
  assert.equal(pages, 2)
  assert.equal(result.deviationMap, null)
  assert.equal(result.warnings.filter((w) => /^The engine could not compare the scan with this part point by point/.test(w)).length, 1)
  assert.ok(fs.existsSync(path.join(dir, 'out', 'part.step')), fs.readdirSync(path.join(dir, 'out')).join(' '))
})

test('a run of the built-in route cut short before its part is built prepares its scan again, as one never cut short; any other goes on from its save (K80)', async () => {
  const { preparesAgain } = await import('../src/pipeline.js')
  const cp = { result: {}, tol: { T: 0.1 }, turns: 0, usage: null }
  assert.equal(preparesAgain(cp), true)
  assert.equal(preparesAgain(null), false)
  assert.equal(preparesAgain({ ...cp, modelled: true }), false)
  assert.equal(preparesAgain({ ...cp, turns: 4 }), false)
  assert.equal(preparesAgain({ ...cp, usage: { cost: 0.1 } }), false)
  assert.equal(preparesAgain(cp, { useLlm: true }), false)
  assert.equal(preparesAgain(cp, { job: { handed: {} } }), false)
  assert.equal(preparesAgain(cp, { job: { changedSince: ['hints'] } }), false)

  // Frozen in its first sketch: the scan is opened from its file again, not the project saved before modelling.
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  fs.writeFileSync(path.join(dir, 'input', 'part.stl'), 'solid part\nendsolid part\n')
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: false } })
  const lines = []
  const stages = []
  const save = () => {
    fs.writeFileSync(path.join(dir, 'checkpoint.bananascan'), 'project')
    fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ ...cp, result: { id: 'j', name: 'part', prep: [], warnings: [] }, bounds: { min: [0, 0, 0], max: [10, 10, 10] } }))
  }
  save()
  const seen = []
  const engine = { tools: new Map(), hasTool: () => false, ensurePage: async () => {}, call: async (name) => (seen.push(name), Promise.reject(Object.assign(new Error('stop here'), { code: 'test_stop' }))) }
  await runPipeline({ id: 'j', name: 'part', dir, resume: true }, { engine, settings, log: (m) => lines.push(m), stage: (n) => stages.push(n) }).catch((e) => e)
  assert.equal(stages[0], 'ingest', stages.join(' '))
  assert.ok(!seen.includes('project_load'), seen.join(' '))
  assert.ok(lines.some((l) => /its scan is prepared again/.test(l)), lines.join('\n'))
  assert.equal(fs.existsSync(path.join(dir, 'checkpoint.json')), false, 'the save it did not go on from is gone')
})

// ---- a change to a finished part (pipeline.js runEdit)

/** A finished part, a stand-in engine that freezes where freeze(name, args) says, and runEdit on it, stopped at its export. */
async function change(t, request, freeze, turns = []) {
  const model = await madeUpModel(turns)
  t.after(() => model.close())
  const dir = fs.mkdtempSync(path.join(tmp, 'edit-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  const { project } = projectFiles(dir, 'bracket')
  fs.writeFileSync(project, 'as made')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ status: 'done', tolerance: { T: 0.2 }, warnings: [] }))
  const settings = new Settings(path.join(dir, 'settings.json'))
  settings.update({ pipeline: { useLlm: true }, llm: { provider: 'custom', model: 'a' }, keys: { custom: { baseUrl: model.url } } })
  const tools = new Map(['guide_read', 'reverse_feature_add', 'reverse_feature_list'].map((n) => [n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } }]))
  const loads = []
  const adds = []
  let pages = 0
  let part = []
  const saves = {}
  const engine = {
    tools,
    hasTool: (n) => tools.has(n),
    ensurePage: async () => void pages++,
    call: async (name, args) => {
      if (freeze(name, args, pages)) throw frozen(name)
      const file = args?.path && path.basename(args.path)
      if (name === 'project_load') (loads.push(file), (part = [...(saves[file] ?? [])]))
      if (name === 'project_save') (fs.writeFileSync(args.path, 'project'), (saves[file] = [...part]))
      if (name === 'reverse_feature_add') (part.push(args.feature.name), adds.push(args.feature.name))
      if (name === 'reverse_parameter_set') part.push('width')
      if (name === 'reverse_parameter_list') return { json: { parameters: [{ id: 1, name: 'width', kind: 'length', expression: '17.9', value: 17.9, unit: 'mm' }] } }
      if (name === 'reverse_feature_list') return { json: { features: [], build: 'built' } }
      if (name === 'reverse_body_check') return { json: { bodies: [{ id: 1, closed: true, solids: 1, faults: 0 }] } }
      if (name === 'reverse_export_step') throw Object.assign(new Error('stop here'), { code: 'test_stop' })
      return { text: '{}', json: {}, images: [] }
    },
  }
  const lines = []
  const put = []
  const err = await runEdit({ id: 'j', dir, name: 'bracket', resume: false }, request, { engine, settings, log: (l) => lines.push(l), stage: () => {}, asItStood: () => put.push(part.length) }).catch((e) => e)
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f === EDIT_SAVE), [], 'its save goes with it')
  return { err, lines, loads, adds, put, model, part, pages, said: (re) => lines.some((l) => re.test(l)) }
}
const NUMBERS = { edits: [{ type: 'parameter', id: 1, expression: '18' }] }
const round = (name) => ({ calls: [banana('reverse_feature_add', { feature: { kind: 'fillet', name } })] })
const MET = { calls: [made('finish', { status: 'met', summary: 'Made.', changes: ['the rounds'] })] }

test('numbers changed under a freeze: the change is made again on the part as it stood, once', async (t) => {
  const once = await change(t, NUMBERS, (name, _a, page) => name === 'reverse_parameter_set' && page === 1)
  assert.match(once.err.message, /stop here/)
  assert.deepEqual([once.pages, once.put.length, once.part, once.loads], [2, 1, ['width'], ['bracket.bananascan', 'bracket.bananascan']])
  assert.ok(once.said(/^The engine stopped answering during reverse_parameter_set\. It was closed and is started afresh\. The change is made again\.$/), once.lines.join('\n'))
  const twice = await change(t, NUMBERS, (name) => name === 'reverse_parameter_set')
  assert.equal(twice.err.message, 'The engine stopped answering a second time in this change, during reverse_parameter_set: the change stops here. The part is as it was.')
  assert.equal(twice.pages, 2)
})

test('a change in words under a freeze: gone on with from what its model had done, the model told, and paid for once', async (t) => {
  let ice = true
  const r = await change(t, { instruction: 'Round the edges' }, (name, a) => ice && a?.feature?.name === 'R6' && !(ice = false), [round('R1'), round('R2'), round('R3'), round('R4'), round('R5'), round('R6'), round('R5'), round('R6'), MET])
  assert.match(r.err.message, /stop here/, r.lines.join('\n'))
  assert.ok(r.said(/goes on from its last save, after 4 turns of the model’s\.$/), r.lines.join('\n'))
  assert.deepEqual(r.loads, ['bracket.bananascan', EDIT_SAVE])
  // The four saved are not made again; the fifth, after the save, is.
  assert.deepEqual([r.adds, r.part], [['R1', 'R2', 'R3', 'R4', 'R5', 'R5', 'R6'], ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']])
  assert.match(JSON.stringify(r.model.seen[6].messages), /RESUMED: this change was cut short after 4 turns/)
  assert.doesNotMatch(JSON.stringify(r.model.seen[0].messages), /RESUMED/)
})

test('a change in words frozen after its model had finished: the model is not asked again; before its first save, it is', async (t) => {
  let ice = true
  const after = await change(t, { instruction: 'Round it' }, (name, a) => name === 'reverse_body_review' && ice && !(ice = false), [round('R1'), MET])
  assert.match(after.err.message, /stop here/, after.lines.join('\n'))
  assert.deepEqual([after.model.seen.length, after.adds, after.part, after.loads.at(-1)], [2, ['R1'], ['R1'], EDIT_SAVE])
  assert.ok(after.said(/goes on from its last save, the model’s work done\.$/), after.lines.join('\n'))
  ice = true
  const early = await change(t, { instruction: 'Round it' }, (name, a) => ice && a?.feature?.name === 'R1' && !(ice = false), [round('R1'), round('R1'), MET])
  assert.ok(early.said(/had come to no save yet: it is asked again\.$/), early.lines.join('\n'))
  assert.deepEqual([early.model.seen.length, early.part], [3, ['R1']])
  const twice = await change(t, { instruction: 'Round it' }, (name) => name === 'reverse_feature_add', [round('R1')])
  assert.match(twice.err.message, /^The engine stopped answering a second time in this change, during reverse_feature_add: the change stops here\. The part is as it was\.$/)
  assert.equal(twice.model.seen.length, 2)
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
