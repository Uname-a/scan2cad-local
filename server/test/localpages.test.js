// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Pages on other local ports (PLAN SEC-1): another port is another origin but the same site, so the browser sends
// it the token cookie; its changing requests, its /api requests marked cross-origin and its text/plain bodies are
// refused, while the app's own page, the command line and curl still work. And downloads under their own names
// (PLAN BUG-1): a name outside Latin-1 no longer breaks the answer.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-pages-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { startService, attachment, crossOriginRefusal } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')
const own = base
const json = { 'Content-Type': 'application/json' }
const level = (v) => JSON.stringify({ ui: { level: v } })

test('a changing request from another local port is refused; from the service itself it is taken', async () => {
  for (const origin of ['http://127.0.0.1:9999', 'http://localhost:3000', 'http://[::1]:7417', 'null']) {
    const r = await fetch(`${base}/api/settings`, { method: 'POST', headers: { ...json, Origin: origin }, body: level('engineer') })
    assert.equal(r.status, 403, origin)
  }
  assert.equal(svc.settings.get().ui.level, 'simple', 'nothing was saved')
  const ok = await fetch(`${base}/api/settings`, { method: 'POST', headers: { ...json, Origin: own }, body: level('engineer') })
  assert.equal(ok.status, 200)
  assert.equal(svc.settings.get().ui.level, 'engineer')
  // The command line and curl send no Origin.
  assert.equal((await fetch(`${base}/api/settings`, { method: 'POST', headers: json, body: level('simple') })).status, 200)
})

test('an /api request the browser marks as from another origin is refused, a read too', async () => {
  for (const site of ['same-site', 'cross-site']) {
    assert.equal((await fetch(`${base}/api/state`, { headers: { 'Sec-Fetch-Site': site } })).status, 403, site)
  }
  for (const site of ['same-origin', 'none']) assert.equal((await fetch(`${base}/api/state`, { headers: { 'Sec-Fetch-Site': site } })).status, 200, site)
  // The page itself is not /api: a link to it from anywhere still opens it.
  assert.equal((await fetch(`${base}/`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200)
})

test('a body not sent as JSON is refused (415): a page elsewhere can post text without asking first', async () => {
  const r = await fetch(`${base}/api/settings`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: level('engineer') })
  assert.equal(r.status, 415)
  assert.equal(svc.settings.get().ui.level, 'simple')
  assert.equal((await fetch(`${base}/api/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: level('simple') })).status, 200)
  // A request with no body still works (start, cancel …).
  assert.equal((await fetch(`${base}/api/settings`, { method: 'POST' })).status, 200)
})

test('the decision on its own: Origin by scheme, host and port; Sec-Fetch-Site for /api', () => {
  const req = (method, headers, url = '/api/x') => ({ method, url, headers: { host: '127.0.0.1:8470', ...headers } })
  assert.equal(crossOriginRefusal(req('POST', { origin: 'http://127.0.0.1:8470' })), null)
  assert.equal(crossOriginRefusal(req('POST', { origin: 'HTTP://127.0.0.1:8470' })), null)
  assert.ok(crossOriginRefusal(req('POST', { origin: 'http://127.0.0.1:8471' })))
  assert.ok(crossOriginRefusal(req('POST', { origin: 'https://127.0.0.1:8470' })))
  assert.ok(crossOriginRefusal(req('POST', { origin: 'http://localhost:8470' })), 'another host name is another origin')
  assert.equal(crossOriginRefusal(req('GET', { origin: 'http://evil.example' })), null, 'a read: the browser keeps its answer from that page')
  assert.ok(crossOriginRefusal(req('GET', { 'sec-fetch-site': 'same-site' })))
  assert.equal(crossOriginRefusal(req('GET', { 'sec-fetch-site': 'same-site' }, '/app.js')), null)
})

test('a file named outside Latin-1 downloads under its own name', async () => {
  const job = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: json, body: JSON.stringify({ name: '部品 Gehäuse.stl' }) })).json()
  const out = path.join(svc.jobs.dirOf(job.id), 'out')
  for (const name of ['部品.step', 'Gehäuse.step', "it's (v2).step"]) {
    fs.writeFileSync(path.join(out, name), 'ISO-10303-21;')
    const r = await fetch(`${base}/api/jobs/${job.id}/out/${encodeURIComponent(name)}?download`)
    assert.equal(r.status, 200, name)
    const cd = r.headers.get('content-disposition')
    assert.match(cd, /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/)
    assert.equal(decodeURIComponent(cd.split("filename*=UTF-8''")[1]), name)
  }
  const zip = await fetch(`${base}/api/jobs/${job.id}/zip`)
  assert.equal(zip.status, 200)
  assert.equal(decodeURIComponent(zip.headers.get('content-disposition').split("filename*=UTF-8''")[1]), '部品_Gehäuse.zip')
  await zip.arrayBuffer()
})

test('attachment(): the plain form has printable ASCII only, the UTF-8 form every character', () => {
  assert.equal(attachment('part.step'), `attachment; filename="part.step"; filename*=UTF-8''part.step`)
  assert.equal(attachment("it's (v2)*.stl"), `attachment; filename="it's (v2)*.stl"; filename*=UTF-8''it%27s%20%28v2%29%2A.stl`)
  assert.match(attachment('a\r\nb"\\.stl'), /^attachment; filename="a__b__\.stl"; /)
  assert.doesNotThrow(() => attachment('broken\uD800.stl'), 'a lone surrogate')
})
