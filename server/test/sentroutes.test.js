// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The service's side of F9 and F13, without the engine: a job's record of what was sent, read and downloaded;
// a job's own choice to hide its names kept; the reports' logo uploaded, checked, served and removed.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-sentsvc-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})
const base = svc.url.replace(/\/$/, '')
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)])

test('a job keeps its own choice to hide its names; its record of what was sent is read in order and downloaded', async () => {
  const post = (body) => fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
  const hidden = await post({ name: 'p.stl', hideNames: true })
  const asSet = await post({ name: 'q.stl' })
  const saved = (j) => JSON.parse(fs.readFileSync(path.join(tmp, 'jobs', j.id, 'job.json'), 'utf8')).hideNames
  assert.equal(saved(hidden), true)
  assert.equal(saved(asSet), null, "not said: the settings' choice at run time")

  const none = await (await fetch(`${base}/api/jobs/${hidden.id}/transcript`)).json()
  assert.equal(none.found, false)
  const agentDir = path.join(tmp, 'jobs', hidden.id, 'agent')
  fs.mkdirSync(agentDir, { recursive: true })
  const lines = [
    { t: 'a', start: { model: 'm', hiddenNames: true, system: 'S'.repeat(50), context: 'Part: part.stl', tools: ['banana'], toolsChars: 10 } },
    { t: 'b', assistant: '', toolCalls: [{ id: '1', name: 'banana', args: { tool: 'scan_qa' } }], usage: { input: 9, output: 2 }, sent: { chars: 64, images: 0 } },
    { t: 'c', tool: 'banana', args: { tool: 'scan_qa' }, result: 'ok', chars: 2, isError: false, images: 0 },
  ]
  fs.writeFileSync(path.join(agentDir, 'transcript.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  const tr = await (await fetch(`${base}/api/jobs/${hidden.id}/transcript`)).json()
  assert.deepEqual(tr.runs[0].items.map((i) => i.kind), ['system', 'opening', 'request', 'reply', 'result'])
  assert.equal(tr.totals.sentChars, 50 + 14 + 2)
  assert.equal(tr.totals.hiddenNames, true)
  const dl = await fetch(`${base}/api/jobs/${hidden.id}/transcript?download`)
  assert.equal(dl.status, 200)
  assert.match(dl.headers.get('content-disposition'), /attachment; filename="[\w-]+-sent-to-the-model\.jsonl"/)
  assert.equal(await dl.text(), fs.readFileSync(path.join(agentDir, 'transcript.jsonl'), 'utf8'))
  assert.equal((await fetch(`${base}/api/jobs/nosuchjob/transcript`)).status, 404)
})

test('the reports logo: uploaded and checked, served back, refused when not a picture or too large, removed', async () => {
  const put = (body) => fetch(`${base}/api/settings/logo`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body })
  const ok = await put(PNG)
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).report.logo, 'report-logo.png')
  const got = await fetch(`${base}/api/settings/logo`)
  assert.equal(got.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG)
  const svg = await put('<svg xmlns="http://www.w3.org/2000/svg"/>')
  assert.equal(svg.status, 400)
  assert.match((await svg.json()).error, /PNG, JPEG or WebP/)
  const big = await put(Buffer.concat([PNG, Buffer.alloc(600 * 1024)]))
  assert.equal(big.status, 413)
  const st = await (await fetch(`${base}/api/state`)).json()
  assert.equal(st.settings.report.logo, 'report-logo.png', 'the refused ones left the logo as it was')
  // The company name goes with the other settings; the logo cannot be named there.
  await fetch(`${base}/api/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: { company: 'Northfield', logo: '../settings.json' } }) })
  const st2 = await (await fetch(`${base}/api/state`)).json()
  assert.deepEqual(st2.settings.report, { company: 'Northfield', logo: 'report-logo.png' })
  const del = await fetch(`${base}/api/settings/logo`, { method: 'DELETE' })
  assert.equal((await del.json()).report.logo, '')
  assert.equal((await fetch(`${base}/api/settings/logo`)).status, 404)
})
