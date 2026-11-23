// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings → Storage (AUDIT F12): each part by size, split into its outputs and the working files the clean-up rules
// can take; the trash; the route on the service.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-storage-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { storageReport, sizeOf } = await import('../src/storage.js')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

function put(dir, rel, bytes) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), Buffer.alloc(bytes))
}

test('each part by size, its outputs and the working files of each kind; the trash; the space left', () => {
  const dir = path.join(tmp, 'by-size')
  const small = { id: 'small', name: 'Small', status: 'done', finished: '2026-10-01T00:00:00Z' }
  const big = { id: 'big', name: 'Big', status: 'failed', created: '2026-09-01T00:00:00Z' }
  for (const j of [small, big]) {
    fs.mkdirSync(path.join(dir, j.id), { recursive: true })
    fs.writeFileSync(path.join(dir, j.id, 'job.json'), JSON.stringify(j))
  }
  put(dir, 'small/out/part.step', 1000)
  put(dir, 'big/out/part.step', 2000)
  put(dir, 'big/agent/transcript.jsonl', 300)
  put(dir, 'big/agent/view-1.png', 400)
  put(dir, 'big/checkpoint.json', 50)
  put(dir, 'big/scan-points.ply', 600)
  put(dir, 'big/input/scan.stl', 5000)
  put(dir, '.trash/old/x.bin', 70)
  const r = storageReport(dir, { free: () => 123 })
  assert.deepEqual(r.jobs.map((j) => j.id), ['big', 'small'], 'largest first')
  const b = r.jobs[0]
  assert.equal(b.outputs, 2000)
  assert.deepEqual(b.kinds, { transcripts: 300, pictures: 400, checkpoints: 50, readings: 600, versions: 0, inputs: 5000 })
  assert.equal(b.bytes, 2000 + 300 + 400 + 50 + 600 + 5000 + fs.statSync(path.join(dir, 'big/job.json')).size)
  assert.equal(b.ended, '2026-09-01T00:00:00Z', 'never finished: when it was made')
  assert.equal(r.jobs[1].ended, '2026-10-01T00:00:00Z')
  assert.equal(r.trash, 70)
  assert.equal(r.free, 123)
  assert.equal(r.total, r.jobs[0].bytes + r.jobs[1].bytes, 'the trash is not a part')
  assert.equal(sizeOf(path.join(dir, 'missing')), 0)
})

test("the service's /api/storage: the store's own jobs, by size", async () => {
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  try {
    const base = svc.url.replace(/\/$/, '')
    const j = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'a.stl' }) })).json()
    assert.equal((await fetch(`${base}/api/jobs/${j.id}/files/part.stl`, { method: 'PUT', body: 'solid x\nendsolid x\n' })).status, 200)
    const r = await fetch(`${base}/api/storage`)
    assert.equal(r.status, 200)
    const s = await r.json()
    const row = s.jobs.find((x) => x.id === j.id)
    assert.ok(row, 'the new job is listed')
    assert.ok(row.kinds.inputs > 0, 'its scan counted with the inputs')
    assert.equal(s.folder, process.env.SCANLOCAL_JOBS_DIR)
  } finally {
    await svc.close()
  }
})
