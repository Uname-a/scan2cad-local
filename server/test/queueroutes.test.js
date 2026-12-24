// SPDX-License-Identifier: AGPL-3.0-only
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

test('a part that waits for the OK to a paid model: said by the service, let go only with the model named, or by the built-in route', async () => {
  await call('POST', '/api/queue', { paused: true })
  // A made-up model at an address that does not exist, never called: the queue is held throughout.
  svc.settings.update({ keys: { custom: { baseUrl: 'https://models.invalid/v1', apiKey: 'made-up' } }, llm: { provider: 'custom', model: 'made-up' }, pipeline: { useLlm: true } })
  const make = async (name) => {
    const j = (await call('POST', '/api/jobs', { name })).body
    await fetch(`${base}/api/jobs/${j.id}/files/part.stl`, { method: 'PUT', body: 'solid x\nendsolid x\n' })
    return j.id
  }
  const [a, b, pressed] = [await make('a.stl'), await make('b.stl'), await make('c.stl')]
  // As the inbox starts them, and as a press does.
  svc.jobs.start(a)
  svc.jobs.start(b)
  const started = (await call('POST', `/api/jobs/${pressed}/start`)).body
  assert.equal(started.pays.length, 1)
  assert.match(started.pays[0], /made-up$/)
  assert.equal(started.asks, null)
  let q = (await call('GET', '/api/queue')).body
  assert.deepEqual([q.order, q.asks], [[a, b, pressed], [a, b]])
  const model = started.pays[0]
  const seen = (await call('GET', `/api/jobs/${a}`)).body.job
  assert.deepEqual([seen.status, seen.asks], ['queued', [model]])
  assert.equal((await call('POST', '/api/queue/allow', { ids: [a] })).status, 409, 'no model named')
  assert.equal((await call('POST', '/api/queue/allow', { ids: [a], models: ['Another · one'] })).status, 409)
  assert.equal((await call('POST', '/api/queue/allow', { ids: a, models: [model] })).status, 400, 'ids that is no list is not "all of them"')
  assert.equal((await call('POST', '/api/queue/allow', { ids: [a], route: 'cheap' })).status, 400)
  assert.equal((await call('POST', '/api/queue/allow', { ids: [pressed], models: [model] })).status, 409, 'it does not wait')
  let r = await call('POST', '/api/queue/allow', { ids: [a], models: [model] })
  assert.equal(r.status, 200)
  assert.deepEqual([r.body.jobs[0].pays, r.body.queue.asks], [[model], [b]])
  r = await call('POST', '/api/queue/allow', { route: 'builtin' })
  assert.deepEqual([r.body.jobs.map((j) => [j.id, j.pays, j.asks]), r.body.queue.asks], [[[b, null, null]], []])
  for (const id of [a, b, pressed]) await call('POST', `/api/jobs/${id}/cancel`)
  svc.settings.update({ pipeline: { useLlm: false } })
})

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
