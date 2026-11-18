// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The queue's routes on the service (AUDIT F7, F2, R5): held, its state in
// /api/state, jobs moved, a pause refused for a job not running, a time
// refused that is no time, the clean-up's dry run.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-queue-svc-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')

async function call(method, p, body) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

test('the queue held from the service: jobs wait, move, and are said in /api/state', async () => {
  let r = await call('POST', '/api/queue', { paused: true })
  assert.equal(r.status, 200)
  assert.equal(r.body.paused, true)
  const ids = []
  for (const name of ['a.stl', 'b.stl']) {
    const j = (await call('POST', '/api/jobs', { name })).body
    const put = await fetch(`${base}/api/jobs/${j.id}/files/part.stl`, { method: 'PUT', body: 'solid x\nendsolid x\n' })
    assert.equal(put.status, 200)
    assert.equal((await call('POST', `/api/jobs/${j.id}/start`)).body.status, 'queued')
    ids.push(j.id)
  }
  r = await call('GET', '/api/queue')
  assert.deepEqual(r.body.order, ids)
  r = await call('POST', '/api/queue/move', { id: ids[1], to: 'up' })
  assert.deepEqual(r.body.order, [ids[1], ids[0]])
  assert.equal((await call('POST', '/api/queue/move', { id: 'nope', to: 'up' })).status, 400)
  const state = (await call('GET', '/api/state')).body
  assert.deepEqual(state.queue.order, [ids[1], ids[0]])
  assert.equal(state.queue.paused, true)
  // Paused only when running; a time must be one.
  r = await call('POST', `/api/jobs/${ids[0]}/pause`)
  assert.equal(r.status, 400)
  assert.match(r.body.error, /has not started/)
  r = await call('POST', '/api/queue', { runAt: 'tonight' })
  assert.equal(r.status, 400)
  r = await call('POST', '/api/queue', { runAt: '23:59' })
  assert.equal(r.status, 200)
  assert.ok(r.body.runAt)
  // The clean-up's dry run: nothing old enough yet.
  r = await call('POST', '/api/cleanup', { days: 0, dryRun: true })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.kinds, ['transcripts', 'pictures', 'checkpoints'])
  assert.equal(r.body.dryRun, true)
  assert.equal((await call('POST', '/api/cleanup', { days: -1 })).status, 400)
  // Out of the queue again, so nothing starts as the service closes.
  for (const id of ids) await call('POST', `/api/jobs/${id}/cancel`)
  assert.deepEqual((await call('GET', '/api/queue')).body.order, [])
})
