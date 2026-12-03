// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The bridge to Revo Scan (CAPTURE.md Y11): its projects read (paths that lead
// out refused), watched (a new scan offered only once its file holds still),
// and a scan taken into a job by the service, the project left as it was.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tempDir, removeMade, snapshot } from './revoproject.js'

const root = tempDir('s2c-revo-')
after(removeMade)

// The service reads its folders from these; the default Revo Scan folder from APPDATA.
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: root,
  SCANLOCAL_JOBS_DIR: path.join(root, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(root, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(root, 'inbox'),
  SCANLOCAL_PORT: '0',
  APPDATA: path.join(root, 'appdata'),
})

const { defaultProjectsFolder, inside, listProjects, readProject, spacingInName } = await import('../src/capture/revoproject.js')
const { RevoWatch } = await import('../src/capture/watch.js')

const ply = (n) => `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${Array.from({ length: n }, (_, i) => `${i} 0 0`).join('\n')}\n`

/** A Revo Scan project in folder: name.revox, its clouds and meshes (files given relative to it), a picture. */
function project(folder, id, { name = 'Bracket', version = '6.1', clouds = [], meshes = [], preview = true, markers = false, at = Date.now() / 1000 } = {}) {
  const dir = path.join(folder, id)
  fs.mkdirSync(dir, { recursive: true })
  const write = (rel, text, t) => {
    const f = path.join(dir, rel)
    if (!f.startsWith(dir)) return
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, text)
    fs.utimesSync(f, t, t)
  }
  clouds.forEach((c, i) => c.make !== false && write(c.file, ply(c.n ?? 5), at - 100 + i))
  meshes.forEach((m, i) => write(m.file, ply(m.n ?? 3), at - 200 + i))
  if (preview) write('preview.png', 'not really a png', at)
  if (markers) write('marker_framework.mkf', 'markers', at)
  const revox = path.join(dir, `${name}.revox`)
  fs.writeFileSync(
    revox,
    JSON.stringify({
      version,
      create_time: String(Math.round(at - 1000)),
      edit_time: String(Math.round(at)),
      scan: { scan_mode: 1, used_line_type: 16 },
      param_template: { postProcessParam: { pointPitch: 0.14, meshEdgeLength: 0.5 } },
      point_clouds: clouds.map((c) => ({ file: c.file, name: c.name, point_count: c.n ?? 5 })),
      meshes: meshes.map((m) => ({ file: m.file, name: m.name, vertex_count: m.n ?? 3, face_count: 1 })),
    }),
  )
  fs.utimesSync(revox, at, at)
  return dir
}

test('a project read: its scans newest first, with their point distance; paths that lead out refused', () => {
  const folder = tempDir('s2c-revo-p-')
  const outside = path.join(folder, 'secret.ply')
  fs.writeFileSync(outside, ply(2))
  const dir = project(folder, '20261203100000', {
    clouds: [
      { file: 'pointclouds/a.ply', name: 'Fused 1203_1 (0.30mm)', n: 7 },
      { file: 'pointclouds\\b.ply', name: 'Fused 1203_2' },
      { file: '../secret.ply', name: 'out', make: false },
      { file: outside, name: 'absolute', make: false },
      { file: 'pointclouds/c.txt', name: 'not a ply' },
      { file: 'pointclouds/gone.ply', name: 'gone', make: false },
    ],
    meshes: [{ file: 'meshs/m.ply', name: 'Mesh 1' }],
    markers: true,
  })
  const p = readProject(dir)
  assert.equal(p.name, 'Bracket')
  assert.equal(p.known, true)
  assert.ok(p.preview && p.markers)
  assert.deepEqual(
    p.scans.map((s) => [s.kind, s.rel, s.spacing]),
    [
      ['cloud', 'pointclouds/b.ply', 0.14],
      ['cloud', 'pointclouds/a.ply', 0.3],
      ['mesh', 'meshs/m.ply', 0.5],
    ],
  )
  assert.equal(p.scans[1].count, 7)
  assert.equal(p.scans[2].faces, 1)

  // Another version is read, and marked; a .revox that is not JSON is counted, not read; a folder with none is passed by.
  project(folder, '20261203110000', { name: 'Later', version: '7.0', clouds: [{ file: 'pointclouds/x.ply', name: 'X' }], at: Date.now() / 1000 + 50 })
  fs.mkdirSync(path.join(folder, 'broken'))
  fs.writeFileSync(path.join(folder, 'broken', 'x.revox'), '{ not json')
  fs.mkdirSync(path.join(folder, 'empty'))
  const all = listProjects(folder)
  assert.deepEqual(
    all.projects.map((q) => [q.name, q.known]),
    [
      ['Later', false],
      ['Bracket', true],
    ],
  )
  assert.equal(all.unreadable, 1)

  assert.equal(inside(dir, '../x.ply'), null)
  assert.equal(inside(dir, 'C:/x.ply'), null)
  assert.equal(inside(dir, '/x.ply'), null)
  assert.equal(inside(dir, 'a/../../x.ply'), null)
  assert.equal(inside(dir, 'a/b.ply'), path.join(dir, 'a', 'b.ply'))
  assert.equal(spacingInName('Fused (0.05 mm)'), 0.05)
  assert.equal(spacingInName('Fused'), null)
  assert.equal(defaultProjectsFolder({ APPDATA: 'C:\\A' }, 'win32'), path.join('C:\\A', 'Revopoint', 'RevoScan6', 'Projects'))
  assert.equal(defaultProjectsFolder({ APPDATA: 'C:\\A' }, 'linux'), null)
})

test('watched: what is there is listed, not new; a scan added is offered once its file holds still', () => {
  const folder = tempDir('s2c-revo-w-')
  const at = Date.now() / 1000 - 600
  const clouds = [{ file: 'pointclouds/a.ply', name: 'First' }]
  const dir = project(folder, 'p1', { clouds, at })
  const landed = []
  const w = new RevoWatch({ folder, onScan: (s) => landed.push(s), stableMs: 4000 })
  let t = 1_000_000
  assert.deepEqual(w.look(t), [])
  assert.equal(w.found, true)
  assert.deepEqual(
    w.list().map((s) => [s.name, s.fresh]),
    [['First', false]],
  )

  // Revo Scan fuses another: the file written, the .revox saved again.
  clouds.push({ file: 'pointclouds/b.ply', name: 'Second (0.20mm)', n: 9 })
  project(folder, 'p1', { clouds, at: at + 60 })
  assert.deepEqual(w.look((t += 3000)), [])
  assert.deepEqual(
    w.list().map((s) => s.name),
    ['First'],
    'not listed while still being written',
  )
  // Still growing: the wait starts again.
  fs.appendFileSync(path.join(dir, 'pointclouds', 'b.ply'), '9 0 0\n')
  assert.deepEqual(w.look((t += 3000)), [])
  assert.deepEqual(w.look((t += 3000)), [])
  const got = w.look((t += 3000))
  assert.equal(got.length, 1)
  assert.equal(got[0].scan.name, 'Second (0.20mm)')
  assert.equal(landed.length, 1)
  assert.deepEqual(
    w.list().map((s) => [s.name, s.fresh, s.spacing]),
    [
      ['Second (0.20mm)', true, 0.2],
      ['First', false, 0.14],
    ],
  )
  assert.deepEqual(w.look((t += 3000)), [], 'offered once')

  // find: only a listed scan of a project in the folder.
  assert.equal(w.find('p1', 'pointclouds/b.ply').scan.count, 9)
  assert.equal(w.find('p1', 'pointclouds/none.ply'), null)
  assert.equal(w.find('..', 'p1/pointclouds/a.ply'), null)
  assert.equal(w.find('p1/../p1', 'pointclouds/a.ply'), null)
  assert.equal(w.find('p1', '../p1/pointclouds/a.ply'), null)

  // Another folder: forgotten, and its first look again lists without offering.
  w.setFolder(path.join(folder, 'none'))
  assert.deepEqual(w.look(t + 3000), [])
  assert.equal(w.found, false)
  assert.deepEqual(w.list(), [])
})

test('the service: the scans listed, the picture served, a scan taken into a job and the project untouched', async () => {
  const folder = defaultProjectsFolder()
  assert.equal(folder, path.join(root, 'appdata', 'Revopoint', 'RevoScan6', 'Projects'))
  const dir = project(folder, '20261203120000', { name: 'Cap', clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.30mm)', n: 11 }], meshes: [{ file: 'meshs/m.ply', name: 'Mesh' }], markers: true })
  const before = snapshot(dir)

  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: true })
  after(() => svc.close())
  const base = svc.url.replace(/\/$/, '')
  const call = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }
  }
  // Nothing taken runs: the queue held.
  assert.equal((await call('POST', '/api/queue', { paused: true })).status, 200)

  let r = await call('GET', '/api/revo')
  assert.equal(r.body.watching, true)
  assert.equal(r.body.found, true)
  assert.deepEqual(
    r.body.scans.map((s) => [s.project.name, s.kind, s.rel, s.count]),
    [
      ['Cap', 'cloud', 'pointclouds/f.ply', 11],
      ['Cap', 'mesh', 'meshs/m.ply', 3],
    ],
  )
  assert.equal(JSON.stringify(r.body).includes(dir), false, 'no paths sent to the window')
  assert.equal((await call('GET', '/api/state')).body.revo.watching, true)

  r = await call('GET', '/api/revo/preview/20261203120000')
  assert.equal(r.status, 200)
  assert.equal(r.body, 'not really a png')
  assert.equal((await call('GET', '/api/revo/preview/..')).status, 404)
  assert.equal((await call('GET', '/api/revo/preview/nope')).status, 404)

  // Taken to clean: the cloud and the marker list copied in, the job held back as asked.
  r = await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', start: false })
  assert.equal(r.status, 200)
  assert.equal(r.body.name, 'Cap · Fused (0.30mm)')
  const jobDir = path.join(root, 'jobs', r.body.id)
  const copied = fs.readdirSync(jobDir, { recursive: true }).map(String)
  assert.ok(copied.some((f) => f.endsWith('f.ply')))
  assert.ok(copied.some((f) => f.endsWith('marker_framework.mkf')))

  // Taken to model, and started (queued, the queue held): the mesh alone.
  r = await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'meshs/m.ply', purpose: 'cad' })
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'queued')
  const copied2 = fs.readdirSync(path.join(root, 'jobs', r.body.id), { recursive: true }).map(String)
  assert.ok(copied2.some((f) => f.endsWith('m.ply')))
  assert.ok(!copied2.some((f) => f.endsWith('.mkf')))

  // Refused: a scan not there, a path that leads out, a preset that is not.
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/none.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '..', rel: 'Projects/20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: '../20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', cleanPreset: 'No such' })).status, 400)

  // Switched off in Settings: nothing listed.
  assert.equal((await call('POST', '/api/settings', { revo: { watch: false } })).status, 200)
  r = await call('GET', '/api/revo')
  assert.equal(r.body.watching, false)
  assert.deepEqual(r.body.scans, [])

  assert.deepEqual(snapshot(dir), before, 'the project as it was')
})
