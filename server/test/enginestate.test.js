// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// /api/state answers at once while the engine is busy (AUDIT O7): the engine's
// status is the one last known, asked again in the background at most every
// 2 s; it is waited for only when none is known — first, and after the engine
// connects or closes — and then for 1.5 s at most.
//
// Told by events, not by how long an answer took (AUDIT R16): the engine's
// status is a promise the test settles, so "at once" is an answer given while
// the engine's is still outstanding; the service's clock (Date and setTimeout)
// is the test's to move, so "within 2 s", "past 2 s" and "1.5 s at most" hold
// however loaded the machine is.
import { test, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-engstate-'))
process.env.SCANLOCAL_DATA_DIR = tmp
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
const base = svc.url.replace(/\/$/, '')

// The engine: each status ask an outstanding promise, settled by the test.
const asks = []
const STATUS = { connected: true, page: { version: '1.2.3' } }
svc.engine.client = {}
svc.engine.status = () => {
  let settle
  const p = new Promise((r) => (settle = r)).then(() => {
    svc.engine.lastStatus = STATUS
    return STATUS
  })
  const ask = { settled: false, p }
  ask.settle = () => {
    ask.settled = true
    settle()
    return p
  }
  asks.push(ask)
  return p
}
after(async () => {
  for (const a of asks) a.settle()
  mock.timers.reset()
  svc.engine.client = null
  await svc.close()
})

// The service's clock, moved by the test alone. (setInterval and setImmediate stay real: the test waits with them.)
mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })

/** /api/state asked; the promise of its engine part, and whether it has answered yet. */
const ask = () => {
  const r = { answered: false }
  // No keep-alive: its socket is closed by a timer on the mocked clock, which would keep the run from ending.
  r.done = fetch(`${base}/api/state`, { headers: { connection: 'close' } })
    .then((res) => res.json())
    .then((st) => ((r.answered = true), st.engine))
  return r
}
const state = () => ask().done
/** Resolves once the engine has been asked n times in all. */
const asked = (n) =>
  new Promise((resolve) => {
    const t = setInterval(() => asks.length >= n && (clearInterval(t), resolve()), 2)
  })
/** A few turns of the event loop: whatever was ready to settle, has. */
const turns = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r))
}

test('the first ask waits for the engine; the next answer at once from what is known', async () => {
  // Nothing known: the answer waits for the engine's.
  const first = ask()
  await asked(1)
  await turns()
  assert.equal(first.answered, false, 'answered before the engine did')
  asks[0].settle()
  const engine = await first.done
  assert.equal(engine.connected, true)
  assert.equal(engine.version, '1.2.3')
  assert.equal(engine.busy, undefined)
  assert.equal(asks.length, 1)

  // Within 2 s of the last ask: answered from what is known, nothing asked.
  mock.timers.tick(1900)
  const quick = await state()
  assert.equal(quick.connected, true)
  assert.equal(quick.version, '1.2.3')
  assert.equal(quick.busy, undefined)
  assert.equal(asks.length, 1)

  // Past 2 s: asked again in the background; the answer given while that ask is outstanding.
  mock.timers.tick(200)
  const meanwhile = await state()
  assert.equal(asks.length, 2)
  assert.equal(asks[1].settled, false)
  assert.equal(meanwhile.connected, true)
  assert.equal(meanwhile.busy, undefined)

  // The ask has waited longer than an answer would have (1.5 s): said busy, and not asked again within 2 s.
  mock.timers.tick(1600)
  const late = await state()
  assert.equal(late.busy, true)
  assert.equal(late.connected, true)
  assert.equal(asks.length, 2)
})

test('after the engine connects or closes, the status is waited for again, 1.5 s at most', async () => {
  // The last test's background ask settled first: a new one is what is waited for.
  await asks[1].settle()
  await turns()
  svc.engine.log('Page closed')
  const r = ask()
  await asked(3)
  await turns()
  // Waited for: no answer while the engine's is outstanding, up to 1.5 s.
  mock.timers.tick(1499)
  await turns()
  assert.equal(r.answered, false, 'answered before 1.5 s')
  // At 1.5 s: answered, busy, the engine's ask still outstanding.
  mock.timers.tick(1)
  const engine = await r.done
  assert.equal(asks.length, 3)
  assert.equal(asks[2].settled, false)
  assert.equal(engine.busy, true)
})

test('no engine running: said so, without asking it', async () => {
  const before = asks.length
  const client = svc.engine.client
  svc.engine.client = null
  assert.deepEqual(await state(), { running: false, connected: false })
  assert.equal(asks.length, before)
  svc.engine.client = client
})
