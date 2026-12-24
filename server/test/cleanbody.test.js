// SPDX-License-Identifier: AGPL-3.0-only
// A body to cut away or join (CLEANUP.md K90), sent to the service: kept with
// the cleanup under its file's name, never among the part's scans; and a copy
// at another scale taken in is told for one by the service (SR9).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanbody-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const { markScaled } = await import('../src/scaledcopy.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')

const ask = async (method, p, body) => {
  const r = await fetch(base + p, { method, body })
  return { status: r.status, body: await r.json() }
}

test('a body’s file is kept with the cleanup, a STEP or an STL only', async () => {
  const { id } = svc.jobs.create({ name: 'part', purpose: 'clean' })
  const dir = path.join(tmp, 'jobs', id)
  assert.deepEqual(await ask('PUT', `/api/jobs/${id}/clean/bodies/${encodeURIComponent('my peg.step')}`, 'ISO-10303-21;'), { status: 200, body: { name: 'my peg.step' } })
  assert.equal(fs.readFileSync(path.join(dir, 'clean', 'bodies', 'my peg.step'), 'utf8'), 'ISO-10303-21;')
  const no = await ask('PUT', `/api/jobs/${id}/clean/bodies/peg.png`, 'x')
  assert.ok(no.status >= 400 && no.status < 500, String(no.status))
  assert.match(no.body.error, /STEP or an STL/)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'clean', 'bodies')), ['my peg.step'])
})

test('a copy at another scale sent as a part’s scan is said, whatever its name', async () => {
  const file = path.join(tmp, 'copy.stl')
  const buf = Buffer.alloc(84 + 50)
  buf.writeUInt32LE(1, 80)
  ;[0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((v, k) => buf.writeFloatLE(v, 96 + 4 * k))
  fs.writeFileSync(file, buf)
  for (const [scaled, want] of [[false, null], [true, 0.5]]) {
    if (scaled) markScaled(file, 0.5)
    const { id } = svc.jobs.create({ name: 'bracket' })
    assert.equal((await ask('PUT', `/api/jobs/${id}/files/bracket.stl`, fs.readFileSync(file))).status, 200)
    assert.equal((await ask('GET', `/api/jobs/${id}`)).body.job.copyScale, want)
  }
})
