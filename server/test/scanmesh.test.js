// SPDX-License-Identifier: AGPL-3.0-only
// The scan's triangles for the sketch editor (scanmesh.js, STUDIO.md W67):
// written out by the engine once a session, thinned, and refused where the part
// is open nowhere; and what the editor shows kept as a setting.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-scanmesh-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')
const { LiveTry } = await import('../src/live.js')
const { Settings } = await import('../src/settings.js')
const { scanMeshApart } = await import('../src/scanwork.js')
const { sessionScanMesh, writeScanMesh } = await import('../src/scanmesh.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => svc.close())
const base = svc.url.replace(/\/$/, '')

/** An STL of n triangles side by side. */
function stl(n) {
  const b = Buffer.alloc(84 + 50 * n)
  b.writeUInt32LE(n, 80)
  for (let i = 0; i < n; i++) [i, 0, 0, i + 1, 0, 0, i, 1, 2].forEach((v, j) => b.writeFloatLE(v, 84 + 50 * i + 12 + 4 * j))
  return b
}

test('the triangles as they are where few, thinned where many', () => {
  const [from, to] = [path.join(tmp, 'a.stl'), path.join(tmp, 'a.bin')]
  fs.writeFileSync(from, stl(2))
  assert.deepEqual(writeScanMesh({ stl: from, file: to }), { triangles: 2 })
  const b = fs.readFileSync(to)
  assert.deepEqual([...new Float32Array(b.buffer, b.byteOffset, 9)], [0, 0, 0, 1, 0, 0, 0, 1, 2])
  fs.writeFileSync(from, stl(4000))
  assert.ok(writeScanMesh({ stl: from, file: to, max: 400 }).triangles <= 600)
})

test('written once a session, off the thread, the engine’s own file taken away', async () => {
  const dir = path.join(tmp, 'live')
  let asked = 0
  const o = { dir, then: (fn) => fn({ call: async (tool, args) => (assert.equal(tool, 'export_stl'), asked++, fs.writeFileSync(args.path, stl(3))) }), write: (a) => scanMeshApart(a) }
  const file = await sessionScanMesh(o)
  assert.equal(await sessionScanMesh(o), file)
  assert.equal(asked, 1)
  assert.equal(fs.statSync(file).size, 3 * 36)
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
})

test('from the session alone: refused where the part is open nowhere, nothing for a scan of points', async (t) => {
  const job = async (name, bytes) => {
    const { id } = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json()
    const input = path.join(tmp, 'jobs', id, 'input')
    fs.mkdirSync(input, { recursive: true })
    fs.writeFileSync(path.join(input, name), bytes)
    return id
  }
  const get = (id) => fetch(`${base}/api/jobs/${id}/scan-mesh`)
  assert.equal((await get('nope')).status, 404)
  assert.equal((await get(await job('cloud.xyz', '0 0 0\n1 0 0\n0 1 0\n'))).status, 204)
  const id = await job('scan.stl', stl(2))
  const no = await get(id)
  assert.deepEqual([no.status, (await no.json()).code], [409, 'ended'])
  const file = path.join(tmp, 'shown.bin')
  fs.writeFileSync(file, 'abc')
  t.mock.method(LiveTry.prototype, 'state', () => ({ job: id, ready: true }))
  t.mock.method(LiveTry.prototype, 'scanMesh', async () => file)
  const yes = await get(id)
  assert.deepEqual([yes.status, await yes.text()], [200, 'abc'])
})

test('what the editor shows is kept, and held to what there is', () => {
  const s = new Settings(path.join(tmp, 'settings.json'))
  const ui = (v) => {
    const { sketchShow, sketchWithin, sketchStrength } = s.update({ ui: v }).ui
    return [sketchShow, sketchWithin, sketchStrength]
  }
  assert.deepEqual(ui({}), ['cut', 0, 60])
  assert.deepEqual(ui({ sketchShow: 'scan', sketchWithin: 4.5, sketchStrength: 30 }), ['scan', 4.5, 30])
  assert.deepEqual(ui({ sketchShow: 'all', sketchWithin: -1, sketchStrength: 0 }), ['cut', 0, 60])
})
