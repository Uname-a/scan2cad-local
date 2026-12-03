// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The bridge to Revo Scan (CAPTURE.md Y11): its projects read (paths that lead
// out refused), watched (a new scan offered only once its file holds still),
// and a scan taken into a job by the service, the project left as it was. The
// Revopoint add-on off until switched on; what a scan was made with carried
// into the job and the reports, and its scanner's calibration (Y13).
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

const { defaultProjectsFolder, inside, keptCapture, listProjects, markerSizeIn, readProject, scannerKey, spacingInName } = await import('../src/capture/revoproject.js')
const { RevoWatch } = await import('../src/capture/watch.js')
const { captureWords } = await import('../src/capture/words.js')
const { writeMarkerFile } = await import('../src/cloud/markerfile.js')

/** A marker list as Revo Scan writes it, each marker's radius (mm) at byte 92 of its record. */
function markerFile(n = 4, radius = 3) {
  const buf = writeMarkerFile(Array.from({ length: n }, (_, i) => [i * 10, 0, 300]))
  for (let i = 0; i < n; i++) buf.writeFloatLE(radius, 8 + 104 * i + 92)
  return buf
}

const ply = (n) => `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${Array.from({ length: n }, (_, i) => `${i} 0 0`).join('\n')}\n`

/** A Revo Scan project in folder: name.revox, its clouds and meshes (files given relative to it), a picture. */
function project(folder, id, { name = 'Bracket', version = '6.1', clouds = [], meshes = [], preview = true, markers = false, at = Date.now() / 1000, sn = '', lineType = 16 } = {}) {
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
  if (markers) write('marker_framework.mkf', markerFile(), at)
  const revox = path.join(dir, `${name}.revox`)
  fs.writeFileSync(
    revox,
    JSON.stringify({
      version,
      create_time: String(Math.round(at - 1000)),
      edit_time: String(Math.round(at)),
      scan: { scan_mode: 1, used_line_type: lineType, depth_width: 1600, surface_type: 2, scanner_sn: sn },
      param_template: { scanAccuracy: 1, postProcessParam: { pointPitch: 0.14, meshEdgeLength: 0.5 } },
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

test('what a scan was made with: read, kept on a job without the serial, and said in the reports', () => {
  const folder = tempDir('s2c-revo-c-')
  const dir = project(folder, 'p', { clouds: [{ file: 'pointclouds/a.ply', name: 'Fused (0.30mm)' }], markers: true, sn: 'SN-TEST-0001', lineType: 2 })
  const p = readProject(dir)
  assert.deepEqual(p.settings, { mode: 'laser', lineType: 2, halfDepth: false, accuracy: 1, surface: 2, globalMarkers: false })
  assert.equal(p.scanner, scannerKey('SN-TEST-0001'))
  assert.match(p.scanner, /^[0-9a-f]{16}$/)
  assert.notEqual(scannerKey('SN-TEST-0002'), p.scanner)
  assert.equal(scannerKey(''), null)
  assert.equal(JSON.stringify(p).includes('SN-TEST-0001'), false, 'the serial is not kept')
  assert.equal(markerSizeIn(p.markers), 6)
  assert.equal(markerSizeIn(path.join(dir, 'preview.png')), null)

  const c = keptCapture({ from: 'revo', version: '6.1', kind: 'cloud', spacing: 0.3, ...p.settings, markers: true, markerMm: 6, calibration: 'learnt', serial: 'SN-TEST-0001', extra: 1 })
  assert.deepEqual(Object.keys(c).sort(), ['accuracy', 'calibration', 'edge', 'from', 'globalMarkers', 'halfDepth', 'kind', 'lineType', 'markerMm', 'markers', 'mode', 'spacing', 'surface', 'version'])
  assert.equal(keptCapture({ from: 'elsewhere' }), null)
  assert.equal(keptCapture({ from: 'revo', mode: 'x', spacing: -1, version: '../..' }).mode, null)

  const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))
  assert.equal(captureWords(c, en), "Revo Scan 6.1; laser lines (line type 2); on markers of 6 mm; fused at 0.3 mm; Revo Scan's own settings: accuracy 1, surface 2; the calibration chosen kept for its scanner from now on")
  assert.equal(captureWords(null, en), null)
})

test('the add-on: off by default, nothing shown or taken; on, scans taken with their settings and their scanner\'s calibration', async () => {
  const folder = defaultProjectsFolder()
  assert.equal(folder, path.join(root, 'appdata', 'Revopoint', 'RevoScan6', 'Projects'))
  const dir = project(folder, '20261203120000', { name: 'Cap', clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.30mm)', n: 11 }], meshes: [{ file: 'meshs/m.ply', name: 'Mesh' }], markers: true, sn: 'SN-TEST-0001', lineType: 2 })
  const other = project(folder, '20261203130000', { name: 'Other', clouds: [{ file: 'pointclouds/o.ply', name: 'Fused' }], sn: 'SN-TEST-0002' })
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

  // Off until switched on: nothing watched, listed, shown or taken.
  let r = await call('GET', '/api/revo')
  assert.equal(r.body.enabled, false)
  assert.equal(r.body.watching, false)
  assert.deepEqual(r.body.scans, [])
  assert.equal((await call('GET', '/api/state')).body.revo.enabled, false)
  assert.equal((await call('GET', '/api/revo/preview/20261203120000')).status, 403)
  r = await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean' })
  assert.equal(r.status, 403)
  assert.match(r.body.error, /Settings › Add-ons/)
  assert.equal((await call('GET', '/api/state')).body.settings.addons.revopoint, false)

  // Switched on, with a calibration new scans take and Fine detail last used with it.
  const cal = { id: 'cal-0a0b0c0d0e', name: 'Metro', created: '2026-12-01T00:00:00.000Z', uniform: { factor: 1.001, u: 0.01 } }
  r = await call('POST', '/api/settings', { addons: { revopoint: true }, calibration: { use: cal.id, list: [cal] }, cleaning: { lastFor: [{ scanner: 'Metro', preset: 'fine' }] } })
  assert.equal(r.status, 200)
  r = await call('GET', '/api/revo')
  assert.equal(r.body.enabled, true)
  assert.equal(r.body.watching, true)
  assert.equal(r.body.found, true)
  assert.deepEqual(
    r.body.scans.filter((s) => s.project.name === 'Cap').map((s) => [s.kind, s.rel, s.count]),
    [
      ['cloud', 'pointclouds/f.ply', 11],
      ['mesh', 'meshs/m.ply', 3],
    ],
  )
  assert.equal(JSON.stringify(r.body).includes(dir), false, 'no paths sent to the window')
  assert.equal(JSON.stringify(r.body).includes('SN-TEST'), false, 'no serial sent to the window')
  r = await call('GET', '/api/revo/preview/20261203120000')
  assert.equal(r.status, 200)
  assert.equal(r.body, 'not really a png')
  assert.equal((await call('GET', '/api/revo/preview/..')).status, 404)
  assert.equal((await call('GET', '/api/revo/preview/nope')).status, 404)

  // Taken to clean: the cloud, and the marker list under the scan's own name; what it was made with kept; the
  // calibration new scans take kept for its scanner, and its last preset played.
  r = await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', start: false })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.name, 'Cap · Fused (0.30mm)')
  const jobDir = path.join(root, 'jobs', r.body.id)
  assert.deepEqual(fs.readdirSync(path.join(jobDir, 'input')).sort(), ['f.mkf', 'f.ply'])
  const jobText = fs.readFileSync(path.join(jobDir, 'job.json'), 'utf8')
  assert.equal(jobText.includes('SN-TEST'), false, 'no serial in the job')
  let job = JSON.parse(jobText)
  assert.equal(job.source, 'revo')
  assert.equal(job.calibration, cal.id)
  assert.equal(job.cleanPreset?.id, 'fine')
  assert.deepEqual(
    { mode: job.capture.mode, lineType: job.capture.lineType, spacing: job.capture.spacing, markers: job.capture.markers, markerMm: job.capture.markerMm, accuracy: job.capture.accuracy, surface: job.capture.surface, calibration: job.capture.calibration },
    { mode: 'laser', lineType: 2, spacing: 0.3, markers: true, markerMm: 6, accuracy: 1, surface: 2, calibration: 'learnt' },
  )
  let kept = (await call('GET', '/api/state')).body.settings.calibration.list
  assert.equal(kept[0].scanner, scannerKey('SN-TEST-0001'))

  // Again, with no calibration chosen: the scanner's own is taken.
  r = await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'meshs/m.ply', purpose: 'cad', calibration: 'none' })
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'queued')
  job = JSON.parse(fs.readFileSync(path.join(root, 'jobs', r.body.id, 'job.json'), 'utf8'))
  assert.equal(job.calibration, cal.id)
  assert.equal(job.capture.calibration, 'kept')
  assert.equal(job.capture.edge, 0.5)
  assert.deepEqual(fs.readdirSync(path.join(root, 'jobs', r.body.id, 'input')), ['m.ply'])

  // Another scanner's scan: that calibration is not its own, so none.
  r = await call('POST', '/api/revo/take', { project: '20261203130000', rel: 'pointclouds/o.ply', purpose: 'cad' })
  assert.equal(r.status, 200)
  job = JSON.parse(fs.readFileSync(path.join(root, 'jobs', r.body.id, 'job.json'), 'utf8'))
  assert.equal(job.calibration, null)
  assert.equal(job.capture.calibration, 'another')

  // The scanner forgotten, the calibration kept as it was.
  r = await call('POST', `/api/calibration/${cal.id}`, { scanner: null })
  assert.equal(r.status, 200)
  kept = r.body.list
  assert.equal(kept[0].scanner, null)
  assert.equal(kept[0].apply, 'uniform')

  // Refused: a scan not there, a path that leads out, a preset that is not.
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/none.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '..', rel: 'Projects/20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: '../20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await call('POST', '/api/revo/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', cleanPreset: 'No such', calibration: 'none' })).status, 400)
  // A job made by hand cannot pass itself off as one from Revo Scan.
  r = await call('POST', '/api/jobs', { name: 'x', source: 'revo', capture: { from: 'revo', mode: 'laser' } })
  job = JSON.parse(fs.readFileSync(path.join(root, 'jobs', r.body.id, 'job.json'), 'utf8'))
  assert.equal(job.source, 'upload')
  assert.equal(job.capture, undefined)

  // Watching switched off, then the add-on: nothing listed.
  assert.equal((await call('POST', '/api/settings', { revo: { watch: false } })).status, 200)
  r = await call('GET', '/api/revo')
  assert.equal(r.body.watching, false)
  assert.deepEqual(r.body.scans, [])
  assert.equal((await call('POST', '/api/settings', { addons: { revopoint: false }, revo: { watch: true } })).status, 200)
  r = await call('GET', '/api/revo')
  assert.equal(r.body.enabled, false)
  assert.equal(r.body.watching, false)

  assert.deepEqual(snapshot(dir), before, 'the project as it was')
  assert.ok(fs.existsSync(other))
})
