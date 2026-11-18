// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Uploads (AUDIT A17): the size limit counted as the bytes arrive, nothing half-written left in input/, and bad
// requests answered 400, not 500.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-up-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const LIMIT = 64 * 1024
const svc = await startService({ port: 0, log: () => {}, openInbox: false, maxUpload: LIMIT })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')
const u = new URL(base)

async function newJob() {
  return (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'p.stl' }) })).json()
}
const jobDir = (id) => svc.jobs.dirOf(id)
/** Everything in the job's folder that an upload could have left: input/ and the temporary files beside it. */
const leftovers = (id) => [...fs.readdirSync(path.join(jobDir(id), 'input')).map((f) => `input/${f}`), ...fs.readdirSync(jobDir(id)).filter((f) => f.endsWith('.part'))]

/** A PUT sent in chunks (no Content-Length): chunks of `size` bytes, `count` of them, then the end unless `breakAfter`. */
function chunked(p, { size, count, breakAfter = null }) {
  return new Promise((resolve) => {
    const req = http.request({ host: u.hostname, port: u.port, path: p, method: 'PUT', headers: { 'Transfer-Encoding': 'chunked' } }, (res) => {
      let d = ''
      res.on('data', (c) => (d += c))
      res.on('end', () => resolve({ status: res.statusCode, body: d }))
      res.on('error', () => resolve({ status: res.statusCode, body: d }))
    })
    req.on('error', (err) => resolve({ status: null, error: err.code }))
    let sent = 0
    const next = () => {
      if (breakAfter !== null && sent >= breakAfter) return req.destroy()
      if (sent >= count) return req.end()
      sent++
      req.write(Buffer.alloc(size, 0x61), () => setImmediate(next))
    }
    next()
  })
}

const settle = async (ms = 150) => new Promise((r) => setTimeout(r, ms))

test('a chunked upload under the limit is taken whole, and lands in input/ under its own name', async () => {
  const job = await newJob()
  const r = await chunked(`/api/jobs/${job.id}/files/p.stl`, { size: 4096, count: 8 })
  assert.equal(r.status, 200)
  assert.equal(JSON.parse(r.body).size, 4096 * 8)
  assert.deepEqual(leftovers(job.id), ['input/p.stl'])
})

test('a chunked upload past the limit is refused with 413 and leaves nothing', async () => {
  const job = await newJob()
  const r = await chunked(`/api/jobs/${job.id}/files/p.stl`, { size: 16 * 1024, count: 64 })
  // The 413 is heard by a sender still writing: what it still sends is dropped, not answered with a reset.
  assert.equal(r.status, 413, JSON.stringify(r))
  assert.match(r.body, /too large/)
  await settle()
  assert.deepEqual(leftovers(job.id), [])
})

test('a declared Content-Length past the limit is refused before a byte is read', async () => {
  const job = await newJob()
  const r = await new Promise((resolve) => {
    const req = http.request({ host: u.hostname, port: u.port, path: `/api/jobs/${job.id}/files/p.stl`, method: 'PUT', headers: { 'Content-Length': String(LIMIT + 1) } }, (res) => {
      resolve({ status: res.statusCode })
      res.resume()
    })
    req.on('error', () => {})
    req.flushHeaders()
  })
  assert.equal(r.status, 413)
  assert.deepEqual(leftovers(job.id), [])
})

test('an upload that breaks off leaves nothing in input/, and no temporary file', async () => {
  const job = await newJob()
  const r = await chunked(`/api/jobs/${job.id}/files/p.stl`, { size: 4096, count: 8, breakAfter: 3 })
  assert.equal(r.status, null)
  await settle(300)
  assert.deepEqual(leftovers(job.id), [])
  // The job has no file: it cannot start on half a scan.
  const st = await fetch(`${base}/api/jobs/${job.id}/start`, { method: 'POST' })
  assert.notEqual(st.status, 200)
})

test('a broken upload over an earlier whole one keeps the whole one', async () => {
  const job = await newJob()
  const ok = await fetch(`${base}/api/jobs/${job.id}/files/p.stl`, { method: 'PUT', body: Buffer.from('solid x\nendsolid x\n') })
  assert.equal(ok.status, 200)
  await chunked(`/api/jobs/${job.id}/files/p.stl`, { size: 4096, count: 8, breakAfter: 2 })
  await settle(300)
  assert.deepEqual(leftovers(job.id), ['input/p.stl'])
  assert.equal(fs.readFileSync(path.join(jobDir(job.id), 'input', 'p.stl'), 'utf8'), 'solid x\nendsolid x\n')
})

test('a bad %-escape in a file name, or bad JSON in a body, is answered 400', async () => {
  const job = await newJob()
  const bad = await fetch(`${base}/api/jobs/${job.id}/files/p%E0%A4%A.stl`, { method: 'PUT', body: 'solid' })
  assert.equal(bad.status, 400)
  const out = await fetch(`${base}/api/jobs/${job.id}/out/%E0%A4%A`)
  assert.equal(out.status, 400)
  const json = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name": ' })
  assert.equal(json.status, 400)
  assert.match((await json.json()).error, /not valid JSON/)
})
