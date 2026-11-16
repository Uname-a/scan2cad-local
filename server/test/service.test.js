// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
