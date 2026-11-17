// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// /api/state answers at once while the engine is busy (AUDIT O7): the engine's
// status is the one last known, asked again in the background at most every
// 2 s; it is waited for only when none is known — first, and after the engine
// connects or closes — and then for 1.5 s at most.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-engstate-'))
process.env.SCANLOCAL_DATA_DIR = tmp
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
const base = svc.url.replace(/\/$/, '')
after(async () => {
  svc.engine.client = null
  await svc.close()
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// An engine whose status takes `delay` ms, as one busy with a long call.
let delay = 20
let asked = 0
svc.engine.client = {}
svc.engine.status = async () => {
  asked++
  await sleep(delay)
  svc.engine.lastStatus = { connected: true, page: { version: '1.2.3' } }
  return svc.engine.lastStatus
}

const state = async () => {
  const t0 = performance.now()
  const st = await (await fetch(`${base}/api/state`)).json()
  return { engine: st.engine, ms: performance.now() - t0 }
}

test('the first ask waits for the engine; the next answer at once from what is known', async () => {
  const first = await state()
  assert.equal(first.engine.connected, true)
  assert.equal(first.engine.version, '1.2.3')
  assert.equal(asked, 1)

  // Busy now: a status takes 3 s. Within 2 s of the last ask, nothing is asked.
  delay = 3000
  const quick = await state()
  assert.equal(quick.engine.connected, true)
  assert.ok(quick.ms < 500, `${quick.ms} ms`)
  assert.equal(asked, 1)

  // Past 2 s: asked again in the background, the answer still at once.
  await sleep(2100)
  const meanwhile = await state()
  assert.ok(meanwhile.ms < 500, `${meanwhile.ms} ms`)
  assert.equal(asked, 2)
  assert.equal(meanwhile.engine.busy, undefined)
  // The ask has waited longer than an answer would have: said busy.
  await sleep(1600)
  assert.equal((await state()).engine.busy, true)
})

test('after the engine connects or closes, the status is waited for again, 1.5 s at most', async () => {
  delay = 3000
  // The last test's background ask settled first: a new one is what is timed.
  await sleep(3200)
  svc.engine.log('Page closed')
  const r = await state()
  assert.ok(r.ms >= 1400 && r.ms < 2500, `${r.ms} ms`)
  assert.equal(r.engine.busy, true)
})

test('no engine running: said so, without asking it', async () => {
  const before = asked
  const client = svc.engine.client
  svc.engine.client = null
  assert.deepEqual((await state()).engine, { running: false, connected: false })
  assert.equal(asked, before)
  svc.engine.client = client
})
