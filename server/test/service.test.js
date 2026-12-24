// SPDX-License-Identifier: AGPL-3.0-only
// The HTTP service without the engine: guards, settings, jobs, uploads, and the inbox.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-svc-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const { Inbox } = await import('../src/inbox.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')

function raw(method, p, headers = {}, body) {
  const u = new URL(base + p)
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers }, (res) => {
      let d = ''
      res.on('data', (c) => (d += c))
      res.on('end', () => resolve({ status: res.statusCode, body: d }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('a foreign Host header is refused (DNS rebinding)', async () => {
  const r = await raw('GET', '/api/state', { Host: 'evil.example:8470' })
  assert.equal(r.status, 421)
})

test('a cross-origin change is refused', async () => {
  const r = await raw('POST', '/api/settings', { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, '{}')
  assert.equal(r.status, 403)
})

test('state hides keys; settings save', async () => {
  await fetch(`${base}/api/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: { openai: { apiKey: 'sk-test-abcd' } }, llm: { provider: 'openai', model: 'm' } }) })
  const st = await (await fetch(`${base}/api/state`)).json()
  assert.equal(st.settings.keys.openai.last4, 'abcd')
  assert.ok(!JSON.stringify(st).includes('sk-test'))
  assert.equal(st.engine.running, false)
})

test('jobs: create, upload, refuse a non-scan file, list, download guard, delete', async () => {
  const job = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'p.stl', tolerance: 0.1 }) })).json()
  assert.equal(job.status, 'draft')
  const up = await fetch(`${base}/api/jobs/${job.id}/files/p.stl`, { method: 'PUT', body: Buffer.from('solid x\nendsolid x\n') })
  assert.equal(up.status, 200)
  const bad = await fetch(`${base}/api/jobs/${job.id}/files/run.exe`, { method: 'PUT', body: 'MZ' })
  assert.equal(bad.status, 415)
  const trav = await raw('GET', `/api/jobs/${job.id}/out/..%2F..%2Fjob.json`, { Host: new URL(base).host })
  assert.equal(trav.status, 404)
  const d = await (await fetch(`${base}/api/jobs/${job.id}`)).json()
  assert.equal(d.job.tolerance, 0.1)
  assert.equal((await fetch(`${base}/api/jobs/${job.id}`, { method: 'DELETE' })).status, 200)
  assert.equal((await fetch(`${base}/api/jobs/${job.id}`)).status, 404)
})

test('inbox: a file that holds still becomes a job; its sidecars go with it', async () => {
  const folder = path.join(tmp, 'inbox-test')
  fs.mkdirSync(folder, { recursive: true })
  const started = []
  const fakeJobs = {
    created: [],
    create({ name, source }) {
      const id = `j${this.created.length}`
      fs.mkdirSync(path.join(tmp, 'ij', id, 'input'), { recursive: true })
      this.created.push({ id, name, source })
      return { id }
    },
    inputPath: (id, n) => path.join(tmp, 'ij', id, 'input', n),
    start: (id) => started.push(id),
  }
  const inbox = new Inbox({ jobs: fakeJobs, folder })
  fs.writeFileSync(path.join(folder, 'part.obj'), 'v 0 0 0\n')
  fs.writeFileSync(path.join(folder, 'part.mtl'), 'map_Kd tex_0.jpg\n')
  fs.writeFileSync(path.join(folder, 'tex_0.jpg'), 'jpg')
  fs.writeFileSync(path.join(folder, 'notes.docx'), 'ignored')
  const t0 = Date.now()
  assert.deepEqual(await inbox.scan(t0), [], 'first sight only records sizes')
  assert.deepEqual(await inbox.scan(t0 + 1000), [], 'not yet still for long enough')
  const made = await inbox.scan(t0 + 5000)
  assert.equal(made.length, 1)
  assert.deepEqual(started, ['j0'])
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'ij', 'j0', 'input')).sort(), ['part.mtl', 'part.obj', 'tex_0.jpg'])
  assert.ok(fs.existsSync(path.join(folder, 'processed', 'part.obj')))
  assert.ok(fs.existsSync(path.join(folder, 'notes.docx')))
})

test('with a token the API needs it: the header, or the cookie a page gets from ?t=', async () => {
  const token = 'test-token-123'
  const guarded = await startService({ port: 0, log: () => {}, openInbox: false, apiToken: token })
  try {
    const b = guarded.url.replace(/\/$/, '')
    const port = new URL(b).port
    assert.equal((await fetch(`${b}/api/state`)).status, 401)
    assert.equal((await fetch(`${b}/api/state`, { headers: { 'x-scan2cad-token': 'wrong-token-123' } })).status, 401)
    assert.equal((await fetch(`${b}/api/state`, { headers: { 'x-scan2cad-token': token } })).status, 200)
    // The pages themselves hold nothing: they open without it.
    assert.equal((await fetch(`${b}/`)).status, 200)
    const r = await fetch(`${b}/setup.html?installer&t=${token}`, { redirect: 'manual' })
    assert.equal(r.status, 303)
    assert.equal(r.headers.get('location'), '/setup.html?installer')
    const set = r.headers.get('set-cookie')
    assert.match(set, new RegExp(`^s2c_token_${port}=${token}; HttpOnly; SameSite=Strict; Path=/$`))
    assert.equal((await fetch(`${b}/api/state`, { headers: { cookie: `other=1; s2c_token_${port}=${token}` } })).status, 200)
    // A wrong ?t= sets nothing.
    const w = await fetch(`${b}/?t=nope`, { redirect: 'manual' })
    assert.equal(w.status, 303)
    assert.equal(w.headers.get('set-cookie'), null)
  } finally {
    await guarded.close()
  }
})

test('a key is checked with the provider before it is kept: a refused one never replaces a working one', async () => {
  const provider = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer sk-good-1234') return res.writeHead(401).end('{"error":"bad key"}')
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'm-1' }] }))
  })
  await new Promise((r) => provider.listen(0, '127.0.0.1', r))
  const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  try {
    await post('/api/settings', { keys: { mistral: { baseUrl: `http://127.0.0.1:${provider.address().port}/v1` } } })
    const good = await post('/api/check-key', { provider: 'mistral', apiKey: 'sk-good-1234' })
    assert.equal(good.status, 200)
    const g = await good.json()
    assert.deepEqual(g.models.map((m) => m.id), ['m-1'])
    assert.equal(g.settings.keys.mistral.last4, '1234')
    assert.ok(!JSON.stringify(g).includes('sk-good'))
    const bad = await post('/api/check-key', { provider: 'mistral', apiKey: 'sk-typo-0000' })
    assert.equal(bad.status, 400)
    assert.match((await bad.json()).error, /Mistral refused this key \(401\)/)
    const st = await (await fetch(`${base}/api/state`)).json()
    assert.equal(st.settings.keys.mistral.last4, '1234', 'the working key kept')
    // No key given: the saved one is checked.
    assert.equal((await post('/api/check-key', { provider: 'mistral' })).status, 200)
    assert.equal((await post('/api/check-key', { provider: 'nope' })).status, 400)
  } finally {
    provider.close()
  }
})

test('the report is written in the unit set now, whatever it was made in; none without a result (STUDIO.md W92)', async () => {
  const json = { 'Content-Type': 'application/json' }
  const job = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: json, body: JSON.stringify({ name: 'r.stl' }) })).json()
  const report = () => fetch(`${base}/api/jobs/${job.id}/report`)
  assert.equal((await report()).status, 404)
  const why = 'the ideal ±0.1 mm; the two skins scan_qa found 2 mm apart are thin walls, not sheet metal (a CAD export)'
  fs.writeFileSync(path.join(svc.jobs.dirOf(job.id), 'result.json'), JSON.stringify({ name: 'r', status: 'done', route: 'profile', prep: [], warnings: [], scanFile: 'r.stl', scan: { triangles: 12, size: 50.8 }, tolerance: { T: 0.1, why } }))
  const mm = await (await report()).text()
  assert.match(mm, /50\.8 mm across/)
  assert.match(mm, /the scan's two skins 2 mm apart are thin walls/)
  assert.doesNotMatch(mm, /scan_qa/)
  const sizes = (v) => fetch(`${base}/api/settings`, { method: 'POST', headers: json, body: JSON.stringify({ ui: { sizes: v } }) })
  assert.equal((await sizes('in')).status, 200)
  const inch = await (await report()).text()
  await sizes('mm')
  assert.match(inch, /in inches; the STEP, STL and 3MF are in millimetres/)
  assert.match(inch, /2(\.0+)? in across/)
})

test('a choice is switched by its index, from the part’s own result; an unknown one is refused', async () => {
  const job = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'c.stl' }) })).json()
  const post = (body) => fetch(`${base}/api/jobs/${job.id}/model`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.match((await (await post({ choice: 0 })).json()).error, /No such choice/)
  fs.writeFileSync(path.join(svc.jobs.dirOf(job.id), 'result.json'), JSON.stringify({ agent: { finish: { choices: [{ built: 'the bore runs through', other: 'blind, 12 mm', instruction: 'Make the bore blind, 12 mm deep.' }] } } }))
  assert.match((await (await post({ choice: 3 })).json()).error, /No such choice/)
  assert.match((await (await post({ choice: 0 })).json()).error, /Only a finished part can be changed|No AI model is set up/, 'found: on to the next checks')
})
