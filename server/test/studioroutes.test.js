// SPDX-License-Identifier: AGPL-3.0-only
// What the service refuses while a part is open in Studio (STUDIO.md W26):
// going back to an earlier version, which "Update the part" would replace.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-studio-svc-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const { Studio } = await import('../src/studio.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')

const post = async (p, body = {}) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

test('a file for Studio’s tools: a STEP only, and only for the part open there', async () => {
  const id = (await post('/api/jobs', { name: 'c.stl' })).body.id
  const put = async (name) => {
    const r = await fetch(`${base}/api/jobs/${id}/studio/files/${name}`, { method: 'PUT', body: 'ISO-10303-21;' })
    return { status: r.status, body: await r.json() }
  }
  assert.equal((await put('scan.stl')).status, 415)
  const no = await put('mate.step')
  assert.deepEqual([no.status, no.body.code], [409, 'ended'])
  // Nothing was written among the part's scans, where a STEP would be taken for the CAD part to check against.
  const input = path.join(tmp, 'jobs', id, 'input')
  assert.deepEqual(fs.existsSync(input) ? fs.readdirSync(input).filter((f) => /\.ste?p$/i.test(f)) : [], [])
  assert.equal((await fetch(`${base}/api/jobs/nope/studio/files/mate.step`, { method: 'PUT', body: 'x' })).status, 404)
})

test('"Model it by hand" asked for as a job is made: with no AI model, and not in Studio before its scan is prepared', async () => {
  const made = (await post('/api/jobs', { name: 'd.stl', route: 'hand' })).body
  assert.deepEqual(made.llm, { provider: 'hand' })
  assert.equal((await post('/api/jobs', { name: 'e.stl', route: 'other' })).body.llm, null)
  const view = await (await fetch(`${base}/api/jobs/${made.id}/studio`)).json()
  assert.equal(view.canOpen, false)
  assert.equal((await post(`/api/jobs/${made.id}/studio`, { action: 'open' })).body.code, 'gone')
})

test('back to an earlier version is refused while the part is open in Studio, and only then', async (t) => {
  const [open, other] = [(await post('/api/jobs', { name: 'a.stl' })).body.id, (await post('/api/jobs', { name: 'b.stl' })).body.id]
  // No engine here: the session is only said to be open.
  const state = t.mock.method(Studio.prototype, 'state', () => ({ job: open }))
  const no = await post(`/api/jobs/${open}/versions/1/back`)
  assert.equal(no.status, 409)
  assert.equal(no.body.code, 'busy')
  assert.match(no.body.error, /open in Studio/)
  // Another part, or this one once Studio let it go: past that refusal, to the one of a version that is not there.
  assert.equal((await post(`/api/jobs/${other}/versions/1/back`)).status, 400)
  state.mock.restore()
  const after = await post(`/api/jobs/${open}/versions/1/back`)
  assert.equal(after.status, 400)
  assert.doesNotMatch(after.body.error, /Studio/)
})

test('a part open in Studio is not built again nor changed from the main window, and only then', async (t) => {
  const [open, other] = [(await post('/api/jobs', { name: 'f.stl' })).body.id, (await post('/api/jobs', { name: 'g.stl' })).body.id]
  // Held, so that nothing runs here: what is let through only waits.
  await post('/api/queue', { paused: true })
  const finished = { status: 'done', stage: 'report', progress: 100, finished: '2026-12-23T10:00:00Z', result: { withinT: 99 } }
  for (const id of [open, other]) {
    fs.writeFileSync(svc.jobs.inputPath(id, 'a.stl'), 'solid x')
    fs.writeFileSync(path.join(svc.jobs.dirOf(id), 'result.json'), '{}')
    Object.assign(svc.jobs.get(id), structuredClone(finished))
  }
  // A change the app's stopping cut short, on offer to be made again.
  const cut = { kind: 'edit', request: { revert: true }, at: '2026-12-23T10:00:00Z' }
  svc.jobs.get(open).interrupted = cut
  const before = JSON.stringify(svc.jobs.get(open))
  const state = t.mock.method(Studio.prototype, 'state', () => ({ job: open }))
  const asks = [['start'], ['axes', { up: '+x', x: '+y' }], ['units', { units: 'in' }], ['prepare', { smooth: 1, preview: true }], ['model', { revert: true }], ['resume']]
  for (const [what, body] of asks) {
    const no = await post(`/api/jobs/${open}/${what}`, body)
    assert.deepEqual([what, no.status, no.body], [what, 409, { error: 'This part is open in Studio: update it or discard its changes there first.', code: 'busy' }])
  }
  assert.equal(JSON.stringify(svc.jobs.get(open)), before, 'left as it was')
  // Studio's own "Update the part" goes through, and another part may wait its turn.
  assert.equal((await post(`/api/jobs/${other}/start`)).body.status, 'queued')
  assert.equal(svc.jobs.edit(open, { fromEngine: true, studio: [] }).status, 'queued')
  svc.jobs.cancel(open)
  state.mock.restore()
  assert.equal((await post(`/api/jobs/${open}/start`)).body.status, 'queued')
})

test('a change is asked for in Studio while the part is open there: refused in the main window, and "studio/ask" for that part alone', async (t) => {
  const id = (await post('/api/jobs', { name: 'f.stl' })).body.id
  const ask = async (p, body) => (body ? post(p, body) : fetch(base + p).then(async (r) => ({ status: r.status, body: await r.json() })))
  assert.equal((await ask('/api/jobs/nope/studio/ask')).status, 404)
  for (const r of [await ask(`/api/jobs/${id}/studio/ask`), await ask(`/api/jobs/${id}/studio/ask`, { text: 'Round it', agreed: true })]) assert.deepEqual([r.status, r.body.code], [409, 'ended'])
  const state = t.mock.method(Studio.prototype, 'state', () => ({ job: id }))
  for (const body of [{ instruction: 'Round it' }, { edits: [] }, { revert: true }]) {
    const no = await post(`/api/jobs/${id}/model`, body)
    assert.deepEqual([no.status, no.body.code], [409, 'busy'])
    assert.match(no.body.error, /open in Studio/)
  }
  state.mock.restore()
  assert.notEqual((await post(`/api/jobs/${id}/model`, { instruction: 'Round it' })).body.code, 'busy')
})

test('a change in Studio lent to the person’s own agent, over the routes its MCP server calls: listed, taken up by its brief, finished; then stopped, said in words', async () => {
  const { runExternalAgent } = await import('../src/external.js')
  const id = (await post('/api/jobs', { name: 'h.stl' })).body.id
  const get = async (p) => (await fetch(base + p)).json()
  let taken = 0
  const stop = new AbortController()
  const lend = () => runExternalAgent({ engine: { tools: new Map(), hasTool: () => false }, job: { id, name: 'h.stl', dir: svc.jobs.dirOf(id) }, brief: 'THE CHANGE', signal: stop.signal, studio: { change: 'Round it', done: 'Over.', farewell: (how) => `Ended: ${how}.`, onTaken: () => taken++ } }).catch((err) => err.code)
  const first = lend()
  const { sessions, held } = await get('/api/agent')
  assert.deepEqual([sessions[0].job, sessions[0].studio, sessions[0].change, held, taken], [id, true, 'Round it', null, 0])
  const joined = await get(`/api/jobs/${id}/agent`)
  assert.deepEqual([joined.open, joined.studio, joined.brief, taken], [true, true, 'THE CHANGE', 1])
  const call = (name, args = {}) => post(`/api/jobs/${id}/agent`, { name, args })
  assert.deepEqual((await call('finish', { status: 'met', summary: 's' })).body, { content: 'Over.', finished: true, studio: true })
  assert.equal((await first).finish.status, 'met')
  assert.deepEqual(await call('banana', { tool: 'x' }), { status: 409, body: { error: 'Ended: finished.' } })
  const second = lend()
  assert.equal((await get(`/api/jobs/${id}/agent`)).over, undefined)
  stop.abort('stopped')
  assert.equal(await second, 'cancelled')
  assert.equal((await get(`/api/jobs/${id}/agent`)).over, 'Ended: stopped.')
  assert.deepEqual(await call('banana', { tool: 'x' }), { status: 409, body: { error: 'Ended: stopped.' } })
})
