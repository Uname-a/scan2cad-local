// SPDX-License-Identifier: AGPL-3.0-only
// The engine's port and its cancel (AUDIT R3, R8): the engine takes a free
// port when its own is held, as the service does; a cancel answers at once,
// stops the build the engine is running and lets the next call wait for it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

// Never the user's config: the engine's token and MCP folder go to a scratch folder.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-engine-'))
process.env.SCANLOCAL_CONFIG_DIR = path.join(scratch, 'config')
const { Engine, emptyOut, freeEnginePort } = await import('../src/engine.js')
const { CONFIG_DIR, ENGINE_DIST, ENGINE_OUT_DIR, JOBS_DIR, MCP_BIN } = await import('../src/config.js')

const settings = { get: () => ({ engine: { token: 'engine-test-token', consent: false } }) }

/** A program holding a port on the loopback. */
function hold(port = 0) {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(port, '127.0.0.1', () => resolve(s))
  })
}
const close = (s) => new Promise((r) => s.close(r))

test('freeEnginePort: the port asked for when free, another free one when it is held', async () => {
  const probe = await hold()
  const free = probe.address().port
  await close(probe)
  assert.equal(await freeEnginePort(free), free)

  const held = await hold()
  const port = held.address().port
  try {
    const other = await freeEnginePort(port)
    assert.notEqual(other, port)
    // The one given is free: it can be listened on.
    const s = await hold(other)
    await close(s)
  } finally {
    await close(held)
  }
})

// PLAN BUG-4: a file with no path goes into a folder of the engine's own, never loose among the parts.
test("the engine's output folder is its own, in the config folder, and what is old in it goes", () => {
  const engine = new Engine({ settings, pageHost: {} })
  assert.equal(engine.outDir, ENGINE_OUT_DIR)
  assert.equal(path.dirname(engine.outDir), CONFIG_DIR)
  assert.ok(!(engine.outDir + path.sep).startsWith(JOBS_DIR + path.sep), 'not in the jobs folder')
  assert.equal(emptyOut(path.join(scratch, 'none')), 0, 'no folder yet')
  const dir = path.join(scratch, 'out')
  fs.mkdirSync(path.join(dir, 'old-folder'), { recursive: true })
  for (const f of ['old.step', 'new.step']) fs.writeFileSync(path.join(dir, f), 'x')
  const old = new Date(Date.now() - 25 * 3600 * 1000)
  for (const f of ['old.step', 'old-folder']) fs.utimesSync(path.join(dir, f), old, old)
  assert.equal(emptyOut(dir), 2)
  assert.deepEqual(fs.readdirSync(dir), ['new.step'])
  // A link in its place is not followed.
  const link = path.join(scratch, 'link')
  fs.symlinkSync(dir, link, 'junction')
  assert.equal(emptyOut(link, { keptMs: -1 }), 0)
  assert.deepEqual(fs.readdirSync(dir), ['new.step'])
})

test('the engine moves off a held port, and its pairing link names the port taken', { skip: !fs.existsSync(MCP_BIN) || !fs.existsSync(path.join(ENGINE_DIST, 'index.html')) ? 'engine not built here' : false, timeout: 60000 }, async () => {
  const held = await hold()
  const want = held.address().port
  const lines = []
  const engine = new Engine({ settings, port: want, outDir: path.join(scratch, 'jobs'), log: (l) => lines.push(l), pageHost: { stop: async () => {} } })
  try {
    await engine.start()
    assert.notEqual(engine.port, want)
    assert.equal(engine.wantPort, want)
    assert.match(engine.pairingLink(), new RegExp(`^http://127\\.0\\.0\\.1:${engine.port}/#agent=${engine.port}:`))
    assert.ok(lines.some((l) => l.includes(`Engine port ${want} is taken`)), lines.join('\n'))
    const st = await engine.status()
    assert.equal(st.server.role, 'holder')
    assert.equal(st.server.port, engine.port)
    // The page it serves is there, on the port taken.
    const r = await fetch(`http://127.0.0.1:${engine.port}/`)
    assert.equal(r.status, 200)
  } finally {
    await engine.stop()
    await close(held)
  }
})

/**
 * A stand-in MCP client: `reverse_build` (or a job wait) runs until aborted,
 * as a long build does; reverse_build_stop and the idle wait answer after `stopMs`.
 */
function fakeClient({ stopMs = 0, queued = false } = {}) {
  const calls = []
  const text = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o) }] })
  const forever = (signal) =>
    new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('AbortError'), { name: 'AbortError' })), { once: true })
    })
  return {
    calls,
    async callTool({ name, arguments: args }, _schema, opts = {}) {
      calls.push({ name, args })
      if (name === 'reverse_build') return queued ? text({ queued: true, job: 'j7' }) : forever(opts.signal)
      if (name === 'bananascan_wait' && args.for === 'job') return forever(opts.signal)
      if (name === 'reverse_build_stop') {
        await new Promise((r) => setTimeout(r, stopMs))
        calls.push({ name: 'stop answered' })
        return text({ stopped: { feature: 'Boss 2', step: 3, seconds: 41 }, message: 'stopped' })
      }
      if (name === 'bananascan_wait' && args.for === 'idle') return text({ connected: true, state: 'idle', finished: [] })
      if (name === 'scan_query') return text({ ok: true })
      throw new Error(`unexpected ${name}`)
    },
    async close() {},
  }
}

function engineWith(client) {
  const lines = []
  const engine = new Engine({ settings, outDir: path.join(scratch, 'jobs'), log: (l) => lines.push(l), pageHost: { stop: async () => {} } })
  engine.client = client
  engine.tools = new Map([['reverse_build', {}], ['reverse_build_stop', {}], ['scan_query', {}]])
  return { engine, lines }
}

for (const queued of [false, true]) {
  test(`cancel during ${queued ? 'a queued build (waiting for its job)' : 'a build call'} answers at once and stops the build`, async () => {
    const client = fakeClient({ stopMs: 300, queued })
    const { engine, lines } = engineWith(client)
    const abort = new AbortController()
    const t0 = Date.now()
    setTimeout(() => abort.abort(), 100)
    await assert.rejects(engine.call('reverse_build', {}, { signal: abort.signal }), (e) => e.code === 'cancelled')
    const took = Date.now() - t0
    assert.ok(took < 1000, `the cancel took ${took} ms`)
    // The build is being stopped: the next call waits for that and for the engine to be idle.
    assert.ok(engine.settling, 'settling after the cancel')
    const r = await engine.call('scan_query', {})
    assert.deepEqual(r.json, { ok: true })
    const names = client.calls.map((c) => (c.name === 'bananascan_wait' ? `wait:${c.args.for}` : c.name))
    const stopAt = names.indexOf('reverse_build_stop')
    assert.ok(stopAt > 0, names.join(' '))
    assert.ok(names.indexOf('wait:idle') > stopAt, names.join(' '))
    assert.equal(names.at(-1), 'scan_query', 'the next call went after the stop')
    // By order, not by the clock: a 300 ms timer and Date.now disagree by a millisecond.
    const answered = names.indexOf('stop answered')
    assert.ok(answered > stopAt && answered < names.indexOf('scan_query'), `the next call waited for the stop to answer: ${names.join(' ')}`)
    assert.ok(lines.some((l) => l.includes('the build was stopped at Boss 2')), lines.join('\n'))
    assert.equal(engine.settling, null)
  })
}

test('cancel before a call does not touch the engine; a build stop is not tried without the tool', async () => {
  const client = fakeClient()
  const { engine } = engineWith(client)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(engine.call('reverse_build', {}, { signal: abort.signal }), (e) => e.code === 'cancelled')
  assert.equal(client.calls.length, 0)
  assert.equal(engine.settling, null)

  engine.tools.delete('reverse_build_stop')
  const later = new AbortController()
  setTimeout(() => later.abort(), 50)
  await assert.rejects(engine.call('reverse_build', {}, { signal: later.signal }), (e) => e.code === 'cancelled')
  await engine.settling
  assert.deepEqual(
    client.calls.map((c) => c.name),
    ['reverse_build', 'bananascan_wait'],
  )
})

test('a call given up while the engine settles ends at once, and starts no engine stopped meanwhile', async () => {
  const { engine } = engineWith(fakeClient())
  let started = 0
  engine.start = async () => void started++
  let settled
  engine.settling = new Promise((r) => (settled = r))
  const abort = new AbortController()
  setTimeout(() => abort.abort(), 20)
  await assert.rejects(engine.call('scan_query', {}, { signal: abort.signal }), (e) => e.code === 'cancelled')
  engine.client = null
  settled()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(started, 0)
})

test('calls answered leave nothing on the signal they were given: its end tells the engine of the one still out alone', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const [here, there] = InMemoryTransport.createLinkedPair()
  const cancelled = []
  there.onmessage = (m) => {
    if (m.method === 'notifications/cancelled') cancelled.push(m.params.requestId)
    if (m.method === 'initialize') there.send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'x', version: '1' } } })
    // reverse_build is never answered.
    if (m.method === 'tools/call' && m.params.name !== 'reverse_build') there.send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: '{"ok":true}' }] } })
  }
  await there.start()
  const client = new Client({ name: 't', version: '1' })
  await client.connect(here)
  const { engine } = engineWith(client)
  engine.tools.delete('reverse_build_stop')
  // One signal for a whole session, as Studio's.
  const session = new AbortController()
  let listening = 0
  const { addEventListener: add, removeEventListener: remove } = session.signal
  session.signal.addEventListener = (...a) => (listening++, add.apply(session.signal, a))
  session.signal.removeEventListener = (...a) => (listening--, remove.apply(session.signal, a))
  for (let i = 0; i < 40; i++) await engine.call('scan_query', {}, { signal: session.signal })
  assert.equal(listening, 0, 'listeners left by answered calls')
  const out = engine.call('reverse_build', {}, { signal: session.signal })
  await new Promise((r) => setTimeout(r, 20))
  session.abort()
  await assert.rejects(out, (e) => e.code === 'cancelled')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(cancelled.length, 1, `${cancelled.length} cancellations sent`)
  await client.close()
})

test('a failing call without a cancel still throws its own error', async () => {
  const { engine } = engineWith({
    async callTool() {
      throw new Error('boom')
    },
  })
  await assert.rejects(engine.call('scan_query', {}, { signal: new AbortController().signal }), /boom/)
  assert.equal(engine.settling, null)
})
