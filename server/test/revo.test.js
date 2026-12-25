// SPDX-License-Identifier: AGPL-3.0-only
// The Revopoint scanner add-on (CAPTURE.md Y11, Y13): Revo Scan's projects read
// (paths that lead out refused), watched (a new scan offered only once its file
// holds still), and a scan taken into a job by the service, the project left as
// it was. The add-on off until switched on; what a scan was made with carried
// into the job and the reports, and its scanner's calibration. And the core
// every brand shares (capture/addons.js): a brand checked at start, and a
// made-up second brand served by it with no Revopoint code.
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

const { defaultProjectsFolder, listProjects, markerSizeIn, readProject, spacingInName } = await import('../src/capture/brands/revopoint/project.js')
const { inside, keptCapture, scannerKey } = await import('../src/capture/capture.js')
const { BRANDS, brandOf, checkBrand } = await import('../src/capture/addons.js')
const { makeScannerBridge } = await import('../src/capture/bridge.js')
const { ProjectWatch } = await import('../src/capture/watch.js')
const revopoint = brandOf('revopoint')
const { captureWords } = await import('../src/capture/words.js')
const { writeMarkerFile } = await import('../src/cloud/markerfile.js')
const { piecePairsByMarkers } = await import('../src/capture/pieces.js')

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
  // A file named the Windows way (Revo Scan writes its projects there) is put where the reader looks for it.
  const write = (rel, text, t) => {
    const f = path.join(dir, rel.replace(/\\/g, '/'))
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
  const w = new ProjectWatch({ brand: revopoint, folder, onScan: (s) => landed.push(s), stableMs: 4000 })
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
  assert.deepEqual(p.settings, { mode: 'laser', modeCode: 2, halfDepth: false, own: { accuracy: 1, surface: 2 }, globalMarkers: false })
  assert.equal(p.scanner, scannerKey('revopoint', 'SN-TEST-0001'))
  assert.match(p.scanner, /^[0-9a-f]{16}$/)
  assert.notEqual(scannerKey('revopoint', 'SN-TEST-0002'), p.scanner)
  assert.notEqual(scannerKey('acme', 'SN-TEST-0001'), p.scanner, "another maker's scanner of the same serial is another")
  assert.equal(scannerKey('revopoint', ''), null)
  assert.equal(scannerKey('Not An Id', 'SN-TEST-0001'), null)
  assert.equal(JSON.stringify(p).includes('SN-TEST-0001'), false, 'the serial is not kept')
  assert.equal(markerSizeIn(p.markers), 6)
  assert.equal(markerSizeIn(path.join(dir, 'preview.png')), null)

  const c = keptCapture({ from: 'revopoint', software: 'Revo Scan', version: '6.1', kind: 'cloud', spacing: 0.3, ...p.settings, markers: true, markerMm: 6, calibration: 'learnt', serial: 'SN-TEST-0001', extra: 1 })
  assert.deepEqual(Object.keys(c).sort(), ['calibration', 'edge', 'from', 'fused', 'globalMarkers', 'halfDepth', 'kind', 'layout', 'markerMm', 'markers', 'mended', 'mode', 'modeCode', 'own', 'software', 'spacing', 'temperature', 'version'])
  assert.deepEqual(c.own, { accuracy: 1, surface: 2 })
  assert.equal(keptCapture({ from: 'Not An Id' }), null)
  assert.equal(keptCapture(null), null)
  const odd = keptCapture({ from: 'revopoint', mode: 'x', spacing: -1, version: '../..', software: '<b>x</b>', own: { a: 'fine', b: { deep: 1 }, '../c': 1, d: -1, e: 'x'.repeat(40) } })
  assert.deepEqual([odd.mode, odd.spacing, odd.version, odd.software, odd.own], [null, null, null, null, { a: 'fine' }])

  const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))
  assert.equal(captureWords(c, en), 'Revo Scan 6.1; laser lines (line type 2); on markers of 6 mm; fused at 0.3 mm; Revo Scan’s own settings: accuracy 1, surface 2; the calibration chosen kept for its scanner from now on')
  assert.equal(captureWords(null, en), null)
  // A capture of an older job, or one with less in it: what there is, said.
  assert.equal(captureWords(keptCapture({ from: 'revopoint', kind: 'mesh', edge: 0.5 }), en), 'Revo Scan; meshed at 0.5 mm')
  // Fused again here from its frames (Y19): said so.
  assert.equal(captureWords(keptCapture({ from: 'revopoint', kind: 'cloud', spacing: 0.1, fused: true }), en), 'Revo Scan; fused again here from Revo Scan’s saved frames at 0.1 mm')
  // Its frames mended first (Y71): said so; counts that are not, nothing.
  assert.equal(captureWords(keptCapture({ from: 'revopoint', kind: 'cloud', spacing: 0.1, fused: true, mended: { left: 3, placed: 1 } }), en), 'Revo Scan; fused again here from Revo Scan’s saved frames at 0.1 mm; its frames mended first: 3 left out, 1 placed again')
  assert.deepEqual(keptCapture({ from: 'revopoint', fused: true, mended: { left: -1, placed: 'x' } }).mended, { left: 0, placed: 0 })
  assert.equal(keptCapture({ from: 'revopoint', mended: { left: 3 } }).mended, null, 'only for a scan fused here')
  // Its marker layout checked first (K78): said so, only for a scan fused here.
  assert.equal(captureWords(keptCapture({ from: 'revopoint', kind: 'cloud', spacing: 0.1, fused: true, layout: { markers: 40, poor: 2, findings: 1 } }), en), 'Revo Scan; fused again here from Revo Scan’s saved frames at 0.1 mm; its marker layout checked: 40 markers, 2 read poorly, 1 places it could be better')
  assert.equal(keptCapture({ from: 'revopoint', layout: { markers: 40 } }).layout, null)
})

test('the add-on: off by default, nothing shown or taken; on, scans taken with their settings and their scanner\'s calibration', async () => {
  // Revo Scan's own folder on Windows, where its installer puts it; elsewhere there is none, and the add-on is
  // pointed at a folder as a person would point it.
  const own = defaultProjectsFolder()
  assert.equal(own, process.platform === 'win32' ? path.join(root, 'appdata', 'Revopoint', 'RevoScan6', 'Projects') : null)
  const folder = own ?? path.join(root, 'revo-projects')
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
  let r = await call('GET', '/api/scanners')
  assert.deepEqual(
    r.body.addons.map((a) => [a.id, a.software, a.enabled, a.watching]),
    [['revopoint', 'Revo Scan', false, false]],
  )
  assert.deepEqual(r.body.scans, [])
  const state = (await call('GET', '/api/state')).body
  assert.equal(state.scanners[0].enabled, false)
  assert.deepEqual(state.settings.addons, { revopoint: false })
  assert.deepEqual(state.settings.scanners, { revopoint: { watch: true, folder: '', go: 'offer' } })
  assert.equal((await call('GET', '/api/scanners/revopoint/preview/20261203120000')).status, 403)
  r = await call('POST', '/api/scanners/revopoint/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean' })
  assert.equal(r.status, 403)
  assert.match(r.body.error, /Revopoint scanner add-on is off.*Settings → Add-ons/)
  assert.equal((await call('GET', '/api/scanners/nobody/preview/x')).status, 404)

  // Switched on, with a calibration new scans take and Fine detail last used with it.
  const cal = { id: 'cal-0a0b0c0d0e', name: 'Metro', created: '2026-12-01T00:00:00.000Z', uniform: { factor: 1.001, u: 0.01 } }
  r = await call('POST', '/api/settings', { addons: { revopoint: true }, ...(own ? {} : { scanners: { revopoint: { folder } } }), calibration: { use: cal.id, list: [cal] }, cleaning: { lastFor: [{ scanner: 'Metro', preset: 'fine' }] } })
  assert.equal(r.status, 200)
  r = await call('GET', '/api/scanners')
  assert.deepEqual(
    r.body.addons.map((a) => [a.enabled, a.watching, a.found]),
    [[true, true, true]],
  )
  assert.deepEqual(
    r.body.scans.filter((s) => s.project.name === 'Cap').map((s) => [s.addon, s.software, s.kind, s.rel, s.count]),
    [
      ['revopoint', 'Revo Scan', 'cloud', 'pointclouds/f.ply', 11],
      ['revopoint', 'Revo Scan', 'mesh', 'meshs/m.ply', 3],
    ],
  )
  assert.equal(JSON.stringify(r.body).includes(dir), false, 'no paths sent to the window')
  assert.equal(JSON.stringify(r.body).includes('SN-TEST'), false, 'no serial sent to the window')
  r = await call('GET', '/api/scanners/revopoint/preview/20261203120000')
  assert.equal(r.status, 200)
  assert.equal(r.body, 'not really a png')
  assert.equal((await call('GET', '/api/scanners/revopoint/preview/..')).status, 404)
  assert.equal((await call('GET', '/api/scanners/revopoint/preview/nope')).status, 404)

  // Taken to clean: the cloud, and the marker list under the scan's own name; what it was made with kept; the
  // calibration new scans take kept for its scanner, and its last preset played.
  r = await call('POST', '/api/scanners/revopoint/take', { project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', start: false })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.name, 'Cap · Fused (0.30mm)')
  const jobDir = path.join(root, 'jobs', r.body.id)
  assert.deepEqual(fs.readdirSync(path.join(jobDir, 'input')).sort(), ['f.mkf', 'f.ply'])
  const jobText = fs.readFileSync(path.join(jobDir, 'job.json'), 'utf8')
  assert.equal(jobText.includes('SN-TEST'), false, 'no serial in the job')
  let job = JSON.parse(jobText)
  assert.equal(job.source, 'scanner')
  assert.equal(job.calibration, cal.id)
  assert.equal(job.cleanPreset?.id, 'fine')
  assert.deepEqual(
    { from: job.capture.from, software: job.capture.software, mode: job.capture.mode, modeCode: job.capture.modeCode, spacing: job.capture.spacing, markers: job.capture.markers, markerMm: job.capture.markerMm, own: job.capture.own, calibration: job.capture.calibration },
    { from: 'revopoint', software: 'Revo Scan', mode: 'laser', modeCode: 2, spacing: 0.3, markers: true, markerMm: 6, own: { accuracy: 1, surface: 2 }, calibration: 'learnt' },
  )
  let kept = (await call('GET', '/api/state')).body.settings.calibration.list
  assert.equal(kept[0].scanner, scannerKey('revopoint', 'SN-TEST-0001'))

  // Again, with no calibration chosen: the scanner's own is taken.
  r = await call('POST', '/api/scanners/revopoint/take', { project: '20261203120000', rel: 'meshs/m.ply', purpose: 'cad', calibration: 'none' })
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'queued')
  job = JSON.parse(fs.readFileSync(path.join(root, 'jobs', r.body.id, 'job.json'), 'utf8'))
  assert.equal(job.calibration, cal.id)
  assert.equal(job.capture.calibration, 'kept')
  assert.equal(job.capture.edge, 0.5)
  assert.deepEqual(fs.readdirSync(path.join(root, 'jobs', r.body.id, 'input')), ['m.ply'])

  // Another scanner's scan: that calibration is not its own, so none.
  r = await call('POST', '/api/scanners/revopoint/take', { project: '20261203130000', rel: 'pointclouds/o.ply', purpose: 'cad' })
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
  const take = (body) => call('POST', '/api/scanners/revopoint/take', body)
  assert.equal((await take({ project: '20261203120000', rel: 'pointclouds/none.ply' })).status, 404)
  assert.equal((await take({ project: '..', rel: 'Projects/20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await take({ project: '20261203120000', rel: '../20261203120000/pointclouds/f.ply' })).status, 404)
  assert.equal((await take({ project: '20261203120000', rel: 'pointclouds/f.ply', purpose: 'clean', cleanPreset: 'No such', calibration: 'none' })).status, 400)
  // A job made by hand cannot pass itself off as one from a scanner.
  r = await call('POST', '/api/jobs', { name: 'x', source: 'scanner', capture: { from: 'revopoint', mode: 'laser' } })
  job = JSON.parse(fs.readFileSync(path.join(root, 'jobs', r.body.id, 'job.json'), 'utf8'))
  assert.equal(job.source, 'upload')
  assert.equal(job.capture, undefined)

  // Watching switched off, then the add-on: nothing listed.
  assert.equal((await call('POST', '/api/settings', { scanners: { revopoint: { watch: false } } })).status, 200)
  r = await call('GET', '/api/scanners')
  assert.equal(r.body.addons[0].watching, false)
  assert.deepEqual(r.body.scans, [])
  assert.equal((await call('POST', '/api/settings', { addons: { revopoint: false }, scanners: { revopoint: { watch: true } } })).status, 200)
  r = await call('GET', '/api/scanners')
  assert.deepEqual([r.body.addons[0].enabled, r.body.addons[0].watching], [false, false])

  // "Scan with …"'s choice: one of its words, else its default, as every such setting.
  assert.equal((await call('POST', '/api/settings', { scanners: { revopoint: { go: 'always' } } })).status, 200)
  assert.equal((await call('GET', '/api/state')).body.settings.scanners.revopoint.go, 'always')
  await call('POST', '/api/settings', { scanners: { revopoint: { go: 'whenever' } } })
  assert.equal((await call('GET', '/api/state')).body.settings.scanners.revopoint.go, 'offer')
  r = await call('GET', '/api/scanners')
  assert.equal(r.body.addons[0].waiting, null)
  assert.deepEqual(snapshot(dir), before, 'the project as it was')
  assert.ok(fs.existsSync(other))
})

test('a brand is checked when the app starts: what it lacks said plainly', () => {
  assert.deepEqual(
    BRANDS.map((b) => b.id),
    ['revopoint'],
  )
  assert.equal(checkBrand(revopoint), revopoint)
  const good = { ...revopoint, id: 'acme' }
  assert.throws(() => checkBrand({ ...good, id: 'Acme Corp' }), /lower-case letters/)
  assert.throws(() => checkBrand({ ...good, software: '' }), /"acme" has no software/)
  assert.throws(() => checkBrand({ ...good, readProject: undefined }), /"acme" has no readProject\(\)/)
  assert.throws(() => checkBrand({ ...good, openFrames: 'no' }), /openFrames must be a function/)
  assert.equal(checkBrand({ ...good, openFrames: undefined }).id, 'acme', 'fusion from frames is optional')
})

/**
 * A made-up second maker, "Acme", whose program keeps each project as a folder with acme.json naming its scans:
 * everything else (watching, the list, the routes, the take, the calibration tie, the capture) is the core's.
 */
const acme = checkBrand({
  id: 'acme',
  name: 'Acme scanner',
  software: 'Acme Studio',
  about: 'Acme Studio scans taken straight into the app',
  knownVersions: ['2'],
  defaultFolder: () => null,
  projectStamp: (dir) => (fs.existsSync(path.join(dir, 'acme.json')) ? 'acme.json' : null),
  readProject(dir) {
    let j
    try {
      j = JSON.parse(fs.readFileSync(path.join(dir, 'acme.json'), 'utf8'))
    } catch {
      return null
    }
    const scans = (j.scans ?? [])
      .map((s) => ({ s, file: inside(dir, s.file) }))
      .filter(({ file }) => file && fs.existsSync(file))
      .map(({ s, file }) => ({ kind: s.kind, name: s.name, rel: s.file, file, count: s.points ?? null, faces: null, spacing: s.spacing ?? null, bytes: fs.statSync(file).size, mtime: fs.statSync(file).mtimeMs }))
    return {
      id: path.basename(dir),
      dir,
      name: j.name,
      version: String(j.version),
      known: this.knownVersions.includes(String(j.version)),
      preview: null,
      markers: null,
      scanner: scannerKey('acme', j.serial),
      settings: { mode: j.mode === 'blue' ? 'laser' : null, modeCode: null, halfDepth: false, own: { exposure: j.exposure }, globalMarkers: false },
      scans,
    }
  },
  markerSize: () => null,
  companions: () => [],
  modeWords: () => null,
  ownWords: (c) => (c.own?.exposure ? [`exposure ${c.own.exposure}`] : []),
})

test('a second brand served by the same core, with none of the first one\'s code', async () => {
  const folder = tempDir('s2c-acme-')
  const dir = path.join(folder, 'part-1')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'cloud.ply'), ply(4))
  fs.writeFileSync(path.join(dir, 'acme.json'), JSON.stringify({ name: 'Hinge', version: 2, serial: 'ACME-TEST-1', mode: 'blue', exposure: 'auto', scans: [{ kind: 'cloud', name: 'Fused', file: 'cloud.ply', points: 4, spacing: 0.1 }] }))
  const before = snapshot(dir)

  const cal = { id: 'cal-acme', name: 'Bench', created: '2026-12-01T00:00:00.000Z' }
  let data = { addons: { revopoint: false, acme: false }, scanners: { acme: { watch: true, folder: '' } }, calibration: { use: cal.id, list: [cal] }, cleaning: {} }
  const settings = { get: () => data, update: (p) => (data = { ...data, ...p, calibration: { ...data.calibration, ...p.calibration } }) }
  const jobsDir = tempDir('s2c-acme-jobs-')
  const made = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, calibration: body.calibration, source: extra.source, capture: keptCapture(extra.capture) }
    made.push(job)
    return job
  }
  const said = []
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), brands: [revopoint, acme], folders: { revopoint: null, acme: folder }, devices: false })
  after(() => bridge.stop())

  // Off: neither watched, nothing listed, the take refused.
  bridge.apply()
  assert.deepEqual(
    bridge.status().map((a) => [a.id, a.software, a.enabled, a.watching]),
    [
      ['revopoint', 'Revo Scan', false, false],
      ['acme', 'Acme Studio', false, false],
    ],
  )
  await assert.rejects(bridge.take('acme', { project: 'part-1', rel: 'cloud.ply' }), (e) => e.status === 403 && /Acme scanner add-on is off/.test(e.message))

  // Acme switched on alone: its scans listed under its name, Revopoint's still off.
  data = { ...data, addons: { revopoint: false, acme: true } }
  bridge.apply()
  assert.deepEqual(
    bridge.status().map((a) => [a.id, a.enabled, a.watching, a.found]),
    [
      ['revopoint', false, false, false],
      ['acme', true, true, true],
    ],
  )
  assert.deepEqual(
    bridge.view().scans.map((s) => [s.addon, s.software, s.project.name, s.name, s.spacing]),
    [['acme', 'Acme Studio', 'Hinge', 'Fused', 0.1]],
  )

  // Taken: the file copied, the capture kept in the core's shape, the calibration tied to Acme's scanner key.
  const job = await bridge.take('acme', { project: 'part-1', rel: 'cloud.ply', purpose: 'cad' })
  assert.equal(job.status, 'queued')
  assert.equal(job.name, 'Hinge · Fused')
  assert.deepEqual(fs.readdirSync(path.join(jobsDir, job.id, 'input')), ['cloud.ply'])
  assert.equal(job.source, 'scanner')
  assert.deepEqual(
    [job.capture.from, job.capture.software, job.capture.version, job.capture.mode, job.capture.spacing, job.capture.own, job.capture.calibration],
    ['acme', 'Acme Studio', '2', 'laser', 0.1, { exposure: 'auto' }, 'learnt'],
  )
  assert.equal(data.calibration.list[0].scanner, scannerKey('acme', 'ACME-TEST-1'))
  assert.equal(JSON.stringify(made).includes('ACME-TEST'), false, 'no serial kept')

  // Its routes: the same as every brand's.
  const res = () => {
    const r = { status: 0, body: null }
    return r
  }
  const send = (r, status, body) => Object.assign(r, { status, body })
  let r = res()
  assert.equal(await bridge.route({ method: 'GET' }, r, new URL('http://x/api/scanners'), { send }), true)
  assert.deepEqual(
    r.body.addons.map((a) => a.id),
    ['revopoint', 'acme'],
  )
  r = res()
  await bridge.route({ method: 'GET' }, r, new URL('http://x/api/scanners/revopoint/preview/x'), { send })
  assert.equal(r.status, 403, 'Revopoint still off')
  r = res()
  await bridge.route({ method: 'GET' }, r, new URL('http://x/api/scanners/acme/preview/part-1'), { send })
  assert.equal(r.status, 404, 'a project with no picture')
  assert.equal(await bridge.route({ method: 'GET' }, res(), new URL('http://x/api/other'), { send }), false)

  assert.deepEqual(snapshot(dir), before, "Acme's project as it was")
  assert.deepEqual(said, [], 'nothing landed while watched')
})

test("a maker's program found where its installer registered it, else its own folder; only on Windows", async () => {
  const { findProgram, isRunning, readReg, registeredFolders } = await import('../src/capture/program.js')
  const listing = [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{A}',
    '    DisplayName    REG_SZ    Revo Scan 6',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{B}',
    '    DisplayName    REG_SZ    Revo Scan 60 Pro',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{C}',
    '    DisplayName    REG_SZ    Something Else',
    '',
    'End of search: 3 match(es) found.',
  ].join('\r\n')
  assert.deepEqual(readReg(listing)['HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{C}'], { DisplayName: 'Something Else' })
  const asked = []
  const run = async (cmd, args) => {
    asked.push(args.join(' '))
    if (args.includes('/s')) return args[1].startsWith('HKLM\\SOFTWARE\\Microsoft') ? listing : ''
    return args[1].endsWith('{A}') ? `\r\n${args[1].replace('HKLM', 'HKEY_LOCAL_MACHINE')}\r\n    InstallLocation    REG_SZ    D:\\Apps\\Revo Scan 6\\\r\n` : ''
  }
  const program = revopoint.program
  // The {A} key as reg prints it, with its root spelled out.
  const run2 = async (cmd, args) => (args.includes('/s') ? run(cmd, args) : run(cmd, [args[0], args[1].replace('HKEY_LOCAL_MACHINE', 'HKLM'), ...args.slice(2)]))
  assert.deepEqual(await registeredFolders(program.registered, { run: run2 }), ['D:\\Apps\\Revo Scan 6'])
  assert.ok(asked.every((a) => a.startsWith('query ')), 'only read')

  const env = { ProgramFiles: 'C:\\Program Files' }
  const at = (...files) => (f) => files.includes(f)
  assert.deepEqual(await findProgram(program, { platform: 'win32', env, run: run2, exists: at('D:\\Apps\\Revo Scan 6\\RevoScan6.exe') }), { exe: 'D:\\Apps\\Revo Scan 6\\RevoScan6.exe', dir: 'D:\\Apps\\Revo Scan 6' })
  assert.deepEqual(await findProgram(program, { platform: 'win32', env, run: async () => '', exists: at('C:\\Program Files\\Revo Scan 6\\RevoScan6.exe') }), { exe: 'C:\\Program Files\\Revo Scan 6\\RevoScan6.exe', dir: 'C:\\Program Files\\Revo Scan 6' })
  assert.equal(await findProgram(program, { platform: 'win32', env, run: async () => '', exists: () => false }), null)
  assert.equal(await findProgram(program, { platform: 'linux', env, run: async () => listing, exists: () => true }), null, 'Revo Scan has no Linux build')

  assert.equal(await isRunning('RevoScan6.exe', { platform: 'win32', run: async () => '"RevoScan6.exe","4242","Console","1","300,000 K"\r\n' }), true)
  assert.equal(await isRunning('RevoScan6.exe', { platform: 'win32', run: async () => 'INFO: No tasks are running which match the specified criteria.\r\n' }), false)
  assert.throws(() => checkBrand({ ...revopoint, id: 'acme', program: { name: 'X', file: '../x.bat', registered: /x/, folders: () => [] } }), /program needs/)
})

test('"Scan with …": the program started once, its next scan of the kind wanted brought forward, or taken straight in', async () => {
  const folder = tempDir('s2c-acme-scan-')
  const dir = path.join(folder, 'part-2')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'cloud.ply'), ply(4))
  fs.writeFileSync(path.join(dir, 'mesh.ply'), ply(3))
  fs.writeFileSync(path.join(dir, 'acme.json'), JSON.stringify({ name: 'Clip', version: 2, scans: [{ kind: 'cloud', name: 'Fused', file: 'cloud.ply', points: 4, spacing: 0.1 }, { kind: 'mesh', name: 'Mesh', file: 'mesh.ply', spacing: 0.2 }] }))
  const brand = checkBrand({ ...acme, program: { name: 'Acme Studio 2', file: 'AcmeStudio.exe', registered: /^Acme Studio 2\b/, folders: () => [] } })

  let data = { addons: { acme: true }, scanners: { acme: { watch: true, folder: '', go: 'offer' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: (p) => (data = { ...data, ...p }) }
  const jobsDir = tempDir('s2c-acme-scan-jobs-')
  const made = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => ({ id: j.id, name: j.name, purpose: j.purpose, status: j.status }),
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, source: extra.source, cleanFirst: extra.cleanFirst }
    made.push(job)
    return job
  }
  const said = []
  let installed = null
  let running = false
  const opened = []
  const program = { find: async () => installed, running: async () => running, open: (p) => opened.push(p.exe) }
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), brands: [brand], folders: { acme: folder }, intervalMs: 60_000, program })
  after(() => bridge.stop())
  bridge.apply()
  const watch = bridge.watches.get('acme')
  watch.look()
  const scan = (rel) => watch.find('part-2', rel)
  const landed = async (rel) => {
    const f = scan(rel)
    await bridge.landed(brand, f.project, f.scan)
    return said.findLast((m) => m.type === 'scan-landed')
  }

  // Not installed: said plainly, nothing started.
  await assert.rejects(bridge.scan('acme', { details: { purpose: 'cad' } }), (e) => e.status === 404 && /Acme Studio 2 is not installed/.test(e.message))
  assert.equal(bridge.status()[0].program.found, false)

  // Installed: started once, the waiting told to the window.
  installed = { exe: 'C:\\Acme\\AcmeStudio.exe', dir: 'C:\\Acme' }
  let r = await bridge.scan('acme', { details: { purpose: 'cad' } })
  assert.equal(r.opened, true)
  assert.deepEqual(opened, ['C:\\Acme\\AcmeStudio.exe'])
  assert.deepEqual(r.waiting && [r.waiting.purpose, r.waiting.go], ['cad', false])
  assert.equal(said.at(-1).type, 'scanner-waiting')
  assert.equal(bridge.status()[0].program.found, true)

  // To model: the cloud fused first is only listed; the mesh made after is the one waited for, brought forward.
  assert.equal((await landed('cloud.ply')).wanted, undefined)
  assert.ok(bridge.status()[0].waiting, 'still waiting for the mesh')
  let m = await landed('mesh.ply')
  assert.deepEqual([m.type, m.wanted, m.job, m.scan.kind], ['scan-landed', true, undefined, 'mesh'])
  assert.equal(bridge.status()[0].waiting, null, 'one scan a press')
  assert.equal((await landed('mesh.ply')).wanted, undefined, 'not waited for any more')

  // Set to "always", the program already open: not started again; to clean, the next scan of any kind taken straight in.
  data = { ...data, scanners: { acme: { watch: true, folder: '', go: 'always' } } }
  running = true
  r = await bridge.scan('acme', { details: { purpose: 'clean', name: 'ignored' } })
  assert.equal(r.opened, false)
  assert.equal(opened.length, 1)
  assert.equal(r.waiting.go, true)
  m = await landed('cloud.ply')
  assert.equal(m.wanted, true)
  assert.deepEqual([m.job.name, m.job.purpose, m.job.status], ['Clip · Fused', 'clean', 'queued'])
  assert.deepEqual(fs.readdirSync(path.join(jobsDir, m.job.id, 'input')), ['cloud.ply'])

  // To check against a part: only brought forward, since its STEP is picked in the window.
  await bridge.scan('acme', { details: { purpose: 'inspect' } })
  assert.equal(bridge.status()[0].waiting.go, false)
  m = await landed('mesh.ply')
  assert.deepEqual([m.wanted, m.job], [true, undefined])
  assert.equal(made.length, 1)

  // Pressed whole (Simple, Y41), set to "offer": the next scan of any kind taken straight in to model, cleaned first.
  data = { ...data, scanners: { acme: { watch: true, folder: '', go: 'offer' } } }
  r = await bridge.scan('acme', { details: { purpose: 'cad' }, whole: true })
  assert.deepEqual([r.waiting.purpose, r.waiting.go, r.waiting.whole], ['cad', true, true])
  m = await landed('cloud.ply')
  assert.deepEqual([m.wanted, m.job?.purpose, made.at(-1).cleanFirst], [true, 'cad', true])
  assert.equal(made.at(-1).name, 'Clip · Fused')
  // Not pressed whole: never cleaned first by the press.
  assert.equal(made[0].cleanFirst, false)
  // Whole, to check against a part: brought forward, marked whole, for the window to send with the STEP it holds.
  await bridge.scan('acme', { details: { purpose: 'inspect' }, whole: true })
  assert.equal(bridge.status()[0].waiting.go, false)
  m = await landed('cloud.ply')
  assert.deepEqual([m.wanted, m.whole, m.job], [true, true, undefined])
  assert.equal(made.length, 2)

  // Asked for by a part, of the places its scan is thin at (Y91): the next scan of any kind goes to that part, no job made.
  fs.mkdirSync(path.join(jobsDir, 'part-9'), { recursive: true })
  let ready = true
  jobs.takesScan = (id) => {
    if (id !== 'part-9' || !ready) throw Object.assign(new Error('Only a finished part takes another scan.'), { status: 409 })
    return { id, name: 'Clip' }
  }
  jobs.wouldPay = (job) => [job ? 'the model for changes' : 'the model']
  const added = []
  jobs.addScan = (id, b, how) => (added.push([id, b.file, how.agreed, fs.existsSync(path.join(jobsDir, id, 'added', b.id, b.file))]), { id, name: 'Clip', status: 'queued' })
  await assert.rejects(bridge.scan('acme', { addTo: 'gone' }), (e) => e.status === 409)
  r = await bridge.scan('acme', { addTo: 'part-9' })
  assert.deepEqual([r.waiting.addTo, r.waiting.part], ['part-9', 'Clip'])
  m = await landed('cloud.ply')
  assert.deepEqual([m.wanted, m.job.id, m.error], [true, 'part-9', undefined])
  assert.deepEqual(added, [['part-9', 'cloud.ply', ['the model for changes'], true]])
  // The part being built again meanwhile: said, and nothing of the scan left beside it.
  await bridge.scan('acme', { addTo: 'part-9' })
  ready = false
  m = await landed('mesh.ply')
  assert.match(m.error, /finished part/)
  assert.equal(fs.readdirSync(path.join(jobsDir, 'part-9', 'added')).length, 1)
  assert.equal(made.length, 2)

  // Stopped by hand; refused while the projects are not watched, or the add-on is off.
  const send = (res, status, body) => Object.assign(res, { status, body })
  await bridge.scan('acme', {})
  const res = {}
  await bridge.route({ method: 'POST' }, res, new URL('http://x/api/scanners/acme/scan/stop'), { send })
  assert.deepEqual([res.status, bridge.status()[0].waiting], [200, null])
  data = { ...data, scanners: { acme: { watch: false, folder: '', go: 'always' } } }
  bridge.apply()
  await assert.rejects(bridge.scan('acme', {}), (e) => e.status === 409 && /Show Acme Studio's new scans/.test(e.message))
  data = { ...data, addons: { acme: false } }
  await assert.rejects(bridge.scan('acme', {}), (e) => e.status === 403)
  assert.equal(opened.length, 1, 'started once in all')
})

// Marker positions of a made-up mat: irregular, so no two distances among them match by chance.
const mat = (() => {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  return Array.from({ length: 12 }, () => [rnd() * 90, rnd() * 60, rnd() * 4])
})()
/** A pose turning about z by a and moving by t, and a point through it. */
const turn = (a, t) => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]
const through = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]
const near = (a, b, tol = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) < tol)

test('a part scanned in pieces: each placed on the first by shared markers, or a frame both fit, else left to shape', () => {
  // The first sees the mat as it stands; the second, turned over and moved, sees the same markers in its own frame.
  const T = turn(1.1, [40, -12, 5])
  const inv = turn(-1.1, [0, 0, 0])
  const back = (p) => through(inv, [p[0] - 40, p[1] + 12, p[2] - 5])
  const first = { name: 'top.ply', project: 'a', markers: mat.slice(0, 8) }
  const second = { name: 'under.ply', project: 'b', markers: mat.slice(2, 10).map(back) }
  let r = piecePairsByMarkers([first, second])
  assert.deepEqual(r.placed.map((p) => p.by), ['first', 'markers'])
  assert.equal(r.placed[1].matched, 6)
  const pairs = r.pairs['under.ply']
  assert.ok(pairs.length >= 3)
  for (const { other, mesh } of pairs) assert.ok(near(through(T, other), mesh), 'each pair: the same place on both')

  // Two markers in common only, but both fit the frame measured once: placed through it.
  const frame = mat.map((p) => through(turn(0.4, [3, 4, 0]), p))
  const left = { name: 'left.ply', project: 'a', markers: mat.slice(0, 7) }
  const right = { name: 'right.ply', project: 'c', markers: mat.slice(5, 12).map(back) }
  r = piecePairsByMarkers([left, right], frame)
  assert.deepEqual(r.placed.map((p) => p.by), ['first', 'frame'])
  for (const { other, mesh } of r.pairs['right.ply']) assert.ok(near(through(T, other), mesh, 1e-2))
  // Without the frame: left to shape. Of one project: placed as its file stands. No markers: shape.
  assert.deepEqual(piecePairsByMarkers([left, right]).placed.map((p) => p.by), ['first', 'shape'])
  assert.equal(piecePairsByMarkers([left, right]).pairs, null)
  assert.deepEqual(piecePairsByMarkers([left, { name: 'b.ply', project: 'a', markers: null }, { name: 'c.ply', project: 'x', markers: null }]).placed.map((p) => p.by), ['first', 'project', 'shape'])
})

test('several scans taken as the pieces of one part: one job, the largest first, placed by their markers', async () => {
  const folder = tempDir('s2c-acme-pieces-')
  const T = turn(1.1, [40, -12, 5])
  const inv = turn(-1.1, [0, 0, 0])
  const back = (p) => through(inv, [p[0] - 40, p[1] + 12, p[2] - 5])
  const project = (id, name, scans, markers) => {
    const dir = path.join(folder, id)
    fs.mkdirSync(dir)
    for (const s of scans) fs.writeFileSync(path.join(dir, s.file), ply(s.points))
    fs.writeFileSync(path.join(dir, 'acme.json'), JSON.stringify({ name, version: 2, markers, scans: scans.map((s) => ({ kind: s.kind, name: s.name, file: s.file, points: s.points })) }))
  }
  project('top', 'Top', [{ kind: 'mesh', name: 'Mesh', file: 'mesh.ply', points: 30 }], mat.slice(0, 8))
  project('under', 'Under', [{ kind: 'cloud', name: 'Fused', file: 'cloud.ply', points: 9 }, { kind: 'mesh', name: 'Mesh', file: 'mesh.ply', points: 20 }], mat.slice(2, 10).map(back))
  project('side', 'Side', [{ kind: 'cloud', name: 'Fused', file: 'cloud.ply', points: 9 }], null)
  const brand = checkBrand({ ...acme, markersOf: (p) => JSON.parse(fs.readFileSync(path.join(p.dir, 'acme.json'), 'utf8')).markers ?? null, frameOf: () => null })

  const data = { addons: { acme: true }, scanners: { acme: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const jobsDir = tempDir('s2c-acme-pieces-jobs-')
  const made = []
  const pairsOf = new Map()
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
    setPiecePairs: (id, pairs) => pairsOf.set(id, pairs),
  }
  const makeJob = (body) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, pieces: body.pieces }
    made.push(job)
    return job
  }
  const bridge = makeScannerBridge({ settings, jobs, makeJob, brands: [brand], folders: { acme: folder }, intervalMs: 60_000 })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('acme').look()
  const input = (id) => fs.readdirSync(path.join(jobsDir, id, 'input')).sort()

  // To model: the cloud picked stands for its project's mesh; both mesh.ply, the second named after its project.
  const job = await bridge.take('acme', { purpose: 'cad', pieces: [{ project: 'under', rel: 'cloud.ply' }, { project: 'top', rel: 'mesh.ply' }] })
  assert.deepEqual([job.name, job.pieces, job.status], ['Top + Under · 2 pieces', true, 'queued'])
  assert.deepEqual(input(job.id), ['Under mesh.ply', 'mesh.ply'])
  const pairs = pairsOf.get(job.id)['Under mesh.ply']
  for (const { other, mesh } of pairs) assert.ok(near(through(T, other), mesh))

  // To clean: the scans as picked, in one cleanup; nothing placed here, the cleanup aligns them.
  const c = await bridge.take('acme', { purpose: 'clean', pieces: [{ project: 'under', rel: 'cloud.ply' }, { project: 'side', rel: 'cloud.ply' }] })
  assert.equal(c.pieces, false)
  assert.deepEqual(input(c.id), ['Side cloud.ply', 'cloud.ply'])
  assert.equal(pairsOf.has(c.id), false)

  // Refused: a cloud with no mesh to model from, one scan, the same scan twice, a scan gone.
  await assert.rejects(bridge.take('acme', { purpose: 'cad', pieces: [{ project: 'side', rel: 'cloud.ply' }, { project: 'top', rel: 'mesh.ply' }] }), (e) => e.status === 400 && /Side has no mesh yet/.test(e.message))
  await assert.rejects(bridge.take('acme', { purpose: 'cad', pieces: [{ project: 'top', rel: 'mesh.ply' }] }), (e) => e.status === 400)
  await assert.rejects(bridge.take('acme', { purpose: 'clean', pieces: [{ project: 'top', rel: 'mesh.ply' }, { project: 'top', rel: 'mesh.ply' }] }), (e) => e.status === 400 && /twice/.test(e.message))
  await assert.rejects(bridge.take('acme', { purpose: 'clean', pieces: [{ project: 'top', rel: 'mesh.ply' }, { project: 'gone', rel: 'x.ply' }] }), (e) => e.status === 404)
  assert.equal(made.length, 2)
})

test("a scan fused again from its project's saved frames, at the distance asked, keeping how sure each point is", async () => {
  const { makeProject, pointsBlob, poseOf } = await import('./revoproject.js')
  const { readPointCloud } = await import('../src/pointcloud.js')
  const { Cells } = await import('../src/capture/fuse.js')
  const folder = tempDir('s2c-revo-fuse-')
  // A Revo project that kept its frames, and one that did not.
  const dir = path.join(folder, '20261203140000')
  fs.cpSync(makeProject({ kind: 'points', frames: [poseOf(0), poseOf(6, [2, -1, 1])].map((pose) => ({ pose, blob: pointsBlob(pose, 3000) })), lineType: 2 }), dir, { recursive: true })
  const revox = path.join(dir, '20261203120000.revox')
  fs.mkdirSync(path.join(dir, 'pointclouds'))
  fs.writeFileSync(path.join(dir, 'pointclouds', 'f.ply'), ply(5))
  fs.writeFileSync(revox, JSON.stringify({ ...JSON.parse(fs.readFileSync(revox, 'utf8')), point_clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.14mm)', point_count: 5 }] }))
  project(folder, '20261203150000', { name: 'No frames', clouds: [{ file: 'pointclouds/o.ply', name: 'Fused' }] })
  const before = snapshot(folder)

  const data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const jobsDir = tempDir('s2c-revo-fuse-jobs-')
  const made = []
  const removed = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: (id) => removed.push(id),
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, fuse: body.fuse, ...extra }
    made.push(job)
    return job
  }
  const said = []
  // The processor's binning; or, told so, one with room for ten points only, as on a computer short of memory.
  let tooFine = false
  const cells = async () => ({ where: 'cpu', makeCells: tooFine ? (spacing) => new Cells(spacing, { maxCells: 10 }) : undefined })
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), brands: [revopoint], folders: { revopoint: folder }, intervalMs: 60_000, cells, devices: false })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('revopoint').look()
  const listed = bridge.view().scans
  assert.deepEqual(listed.map((s) => [s.project.name, s.fusable]).sort(), [['20261203120000', true], ['No frames', false]])

  const job = await bridge.take('revopoint', { purpose: 'clean', project: '20261203140000', rel: 'pointclouds/f.ply', fuse: { spacing: 0.5 } })
  assert.deepEqual([job.name, job.status, job.fuse, job.capture.fused, job.capture.spacing, job.capture.kind], ['20261203120000 · fused at 0.5 mm', 'queued', undefined, true, 0.5, 'cloud'])
  assert.deepEqual(fs.readdirSync(path.join(jobsDir, job.id)), ['capture-source.json', 'input'], 'the copy of the frames gone')
  const input = fs.readdirSync(path.join(jobsDir, job.id, 'input'))
  assert.deepEqual(input, ['f again (0.5mm).ply'])
  // Where it came from, for a texture from the project's colour pictures (K63).
  const source = JSON.parse(fs.readFileSync(path.join(jobsDir, job.id, 'capture-source.json'), 'utf8'))
  assert.deepEqual([source.brand, source.project, source.file, source.skip, source.poses], ['revopoint', '20261203120000', 'f again (0.5mm).ply', [], []])
  assert.match(source.stamp, /^\d+\/\d+$/)
  const cloud = readPointCloud(path.join(jobsDir, job.id, 'input', input[0]))
  assert.ok(cloud.count > 50)
  assert.ok(cloud.frames && cloud.scatter && cloud.angle, 'how sure each point is')
  assert.ok(cloud.frames.every((f) => f >= 1 && f <= 2))
  assert.ok(said.some((m) => m.type === 'scan-fusing' && m.end), 'the progress ended')

  // Refused: a distance out of range, a project with no frames; the draft taken away where fusing fails.
  await assert.rejects(bridge.take('revopoint', { purpose: 'clean', project: '20261203140000', rel: 'pointclouds/f.ply', fuse: { spacing: 0.01 } }), (e) => e.status === 400 && /0.05 to 10 mm/.test(e.message))
  await assert.rejects(bridge.take('revopoint', { purpose: 'clean', project: '20261203150000', rel: 'pointclouds/o.ply', fuse: { spacing: 0.5 } }), (e) => e.status === 400 && /kept no frames/.test(e.message))
  assert.equal(made.length, 1)
  tooFine = true
  await assert.rejects(bridge.take('revopoint', { purpose: 'clean', project: '20261203140000', rel: 'pointclouds/f.ply', fuse: { spacing: 0.05 } }), (e) => e.status === 400 && /larger point distance/.test(e.message))
  assert.deepEqual(removed, ['job-2'])
  // The project as it was.
  assert.deepEqual(snapshot(folder), before)
})

test("a project's marker layout checked: a marker listed twice named, each marker graded, asked again the same", async () => {
  const { makeProject, pointsBlob, poseOf, inverse, apply } = await import('./revoproject.js')
  const folder = tempDir('s2c-revo-layout-')
  const id = '20261206160000'
  const dir = path.join(folder, id)
  // Ten dots on a plate 300 mm in front of the camera, facing it; Revo Scan's list holds the first twice, 3 mm apart.
  const r2 = (k) => [((k * 37) % 120) - 60, ((k * 53) % 110) - 55, 300]
  const dots = Array.from({ length: 10 }, (_, k) => r2(k))
  const frames = Array.from({ length: 24 }, (_, i) => {
    const pose = poseOf(3 * i, [i, -i / 2, 0])
    const inv = inverse(pose)
    return { pose, blob: pointsBlob(pose, 50), markers: dots.map((d) => ({ position: apply(inv, d), normal: [0, 0, -1], quality: 0.9, radius: 3 })) }
  })
  fs.cpSync(makeProject({ kind: 'points', frames, lineType: 2 }), dir, { recursive: true })
  const listed = [...dots, [dots[0][0] + 3, dots[0][1], 300]]
  const mkf = Buffer.alloc(8 + 104 * listed.length)
  mkf.writeInt32LE(3, 0)
  mkf.writeInt32LE(listed.length, 4)
  listed.forEach((p, i) => [...p, 0, 0, -1].forEach((v, k) => mkf.writeDoubleLE(v, 8 + 104 * i + 8 * k)))
  fs.writeFileSync(path.join(dir, 'marker_framework.mkf'), mkf)
  const revox = path.join(dir, '20261203120000.revox')
  fs.mkdirSync(path.join(dir, 'pointclouds'))
  fs.writeFileSync(path.join(dir, 'pointclouds', 'f.ply'), ply(150))
  fs.writeFileSync(revox, JSON.stringify({ ...JSON.parse(fs.readFileSync(revox, 'utf8')), point_clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.14mm)', point_count: 150 }] }))
  const before = snapshot(folder)

  const data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const said = []
  const bridge = makeScannerBridge({ settings, jobs: {}, makeJob: () => null, broadcast: (m) => said.push(m), brands: [revopoint], folders: { revopoint: folder }, intervalMs: 60_000, devices: false })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('revopoint').look()

  const r = await bridge.layout('revopoint', { project: id })
  assert.equal(r.frames, 24)
  assert.equal(r.markers.count, 11)
  assert.equal(r.markers.good + r.markers.fair + r.markers.poor + r.markers.unseen, 11)
  const twice = r.findings.find((f) => f.kind === 'too-close')
  assert.ok(twice, JSON.stringify(r.findings))
  assert.equal(twice.apartMm, 3)
  assert.equal(twice.together, 0)
  assert.match(twice.say.key, /one marker listed twice/)
  // Each marker where it is, graded, for showing on the part; the finding's dots by their places in that list.
  assert.equal(r.dots.length, 11)
  assert.deepEqual(r.dots[10].slice(0, 3), listed[10])
  assert.ok(r.dots.every((d) => [0, 1, 2, 3].includes(d[3])))
  assert.deepEqual(twice.ids, [0, 10])
  assert.equal(r.markerMm, 6)
  // The scan's points to show it on: x, y, z then normals, as float32.
  const pts = bridge.points('revopoint', id, 'pointclouds/f.ply')
  assert.equal(pts.count, 150)
  const xyz = new Float32Array(pts.body.buffer, pts.body.byteOffset, 6 * pts.count)
  assert.deepEqual([...xyz.subarray(3 * 7, 3 * 7 + 3)], [7, 0, 0])
  assert.equal(bridge.points('revopoint', id, 'pointclouds/f.ply'), pts, 'read once while unchanged')
  assert.throws(() => bridge.points('revopoint', id, '../f.ply'), (e) => e.status === 404)
  assert.ok(said.some((m) => m.type === 'scan-fusing' && m.checking && m.end), 'the progress ended')
  // Asked again of the project unchanged: the same, not checked again.
  const told = said.length
  assert.deepEqual(await bridge.layout('revopoint', { project: id }), r)
  assert.equal(said.length, told)
  await assert.rejects(bridge.layout('revopoint', { project: '../x' }), (e) => e.status === 404)
  assert.deepEqual(snapshot(folder), before, 'the project only read')
})

test("a project's frames checked before it is fused again; the steps chosen mend it, and only while it stands as checked", async () => {
  const { makeProject, pointsBlob, poseOf } = await import('./revoproject.js')
  const folder = tempDir('s2c-revo-mend-')
  // Eight frames of one part; frame 6 stored 30 mm off where it was taken, so it lands on nothing the others saw.
  const id = '20261203160000'
  const dir = path.join(folder, id)
  const frames = Array.from({ length: 8 }, (_, i) => {
    const pose = poseOf(4 * i, [i, -i / 2, 0])
    return { pose: i === 6 ? poseOf(4 * i, [i, -i / 2, 30]) : pose, blob: pointsBlob(pose, 3000) }
  })
  fs.cpSync(makeProject({ kind: 'points', frames, lineType: 2 }), dir, { recursive: true })
  const revox = path.join(dir, '20261203120000.revox')
  fs.mkdirSync(path.join(dir, 'pointclouds'))
  fs.writeFileSync(path.join(dir, 'pointclouds', 'f.ply'), ply(5))
  fs.writeFileSync(revox, JSON.stringify({ ...JSON.parse(fs.readFileSync(revox, 'utf8')), point_clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.14mm)', point_count: 5 }] }))
  const before = snapshot(folder)

  const data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const jobsDir = tempDir('s2c-revo-mend-jobs-')
  const made = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, ...extra }
    made.push(job)
    return job
  }
  const said = []
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), brands: [revopoint], folders: { revopoint: folder }, intervalMs: 60_000, cells: async () => ({ where: 'cpu' }), devices: false })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('revopoint').look()

  const r = await bridge.check('revopoint', { project: id })
  assert.equal(r.frames, 8)
  assert.deepEqual(
    r.steps.map((x) => [x.id, x.kind, x.count, x.first, x.last]),
    [['leave-out:6-6', 'leave-out', 1, 6, 6]],
  )
  assert.equal(r.steps[0].why, 'Frame 6 left out: it lands on nothing the other frames saw.')
  assert.equal(r.steps[0].poses, undefined, 'the window is not given the poses')
  assert.ok(said.some((m) => m.type === 'scan-fusing' && m.checking && m.end), 'the progress ended')
  // Asked again of the project unchanged: the same, not checked again.
  const told = said.length
  assert.deepEqual(await bridge.check('revopoint', { project: id }), r)
  assert.equal(said.length, told)

  // Taken with the step switched on: that frame left out, and the job says so.
  const job = await bridge.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', fuse: { spacing: 0.5, mend: ['leave-out:6-6'] } })
  assert.equal(job.name, `${'20261203120000'} · fused at 0.5 mm, mended`)
  assert.deepEqual(job.capture.mended, { left: 1, placed: 0 })
  // Switched off (none named): fused as it was.
  const plain = await bridge.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', fuse: { spacing: 0.5, mend: [] } })
  assert.equal(plain.capture.mended, undefined)
  // Refused: a step the check did not propose, a project not listed, or one changed since it was checked.
  await assert.rejects(bridge.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', fuse: { spacing: 0.5, mend: ['leave-out:1-1'] } }), (e) => e.status === 400 && /not one the check proposed/.test(e.message))
  await assert.rejects(bridge.check('revopoint', { project: '../x' }), (e) => e.status === 404)
  assert.equal(made.length, 2)
  assert.deepEqual(snapshot(folder), before, 'the project only read')
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(revox, later, later)
  bridge.watches.get('revopoint').look()
  await assert.rejects(bridge.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', fuse: { spacing: 0.5, mend: ['leave-out:6-6'] } }), (e) => e.status === 409 && /Check 20261203120000's frames again/.test(e.message))
})

test('the one click from the frames (K78): checked, every step taken, fused at the preset’s distance, else as it was', async () => {
  const { makeProject, pointsBlob, poseOf, PLANE } = await import('./revoproject.js')
  const { readPointCloud } = await import('../src/pointcloud.js')
  const { Cells } = await import('../src/capture/fuse.js')
  const folder = tempDir('s2c-revo-oneclick-')
  // Eight frames of one part, frame 6 stored 30 mm off (as the check test); the scan fused by Revo Scan at 0.14 mm.
  const id = '20261206170000'
  const dir = path.join(folder, id)
  const frames = Array.from({ length: 8 }, (_, i) => {
    const pose = poseOf(4 * i, [i, -i / 2, 0])
    return { pose: i === 6 ? poseOf(4 * i, [i, -i / 2, 30]) : pose, blob: pointsBlob(pose, 3000) }
  })
  fs.cpSync(makeProject({ kind: 'points', frames, lineType: 2 }), dir, { recursive: true })
  const revox = path.join(dir, '20261203120000.revox')
  fs.mkdirSync(path.join(dir, 'pointclouds'))
  // Revo Scan's own scan cut down by its owner to the half of the surface left of x = 0.
  const half = []
  for (let x = -40; x <= 0; x += 0.5) for (let y = -10; y <= 10; y += 0.5) half.push(`${x} ${y} ${PLANE(x, y)}`)
  fs.writeFileSync(path.join(dir, 'pointclouds', 'f.ply'), ['ply', 'format ascii 1.0', `element vertex ${half.length}`, 'property float x', 'property float y', 'property float z', 'end_header', ...half, ''].join(String.fromCharCode(10)))
  fs.writeFileSync(revox, JSON.stringify({ ...JSON.parse(fs.readFileSync(revox, 'utf8')), point_clouds: [{ file: 'pointclouds/f.ply', name: 'Fused (0.14mm)', point_count: 5 }] }))
  const before = snapshot(folder)

  const data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder: '' } }, calibration: { list: [] }, cleaning: { presets: [{ name: 'Coarse', fuseMm: 0.5 }, { name: 'As fused', fuseMm: 0 }] } }
  const settings = { get: () => data, update: () => {} }
  const jobsDir = tempDir('s2c-revo-oneclick-jobs-')
  const made = []
  const removed = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: (id) => removed.push(id),
    start: (id) => ({ ...made.find((j) => j.id === id), status: 'queued' }),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, cleanPreset: body.cleanPreset, ...extra }
    made.push(job)
    return job
  }
  const lines = []
  let tooFine = false
  const cells = async () => ({ where: 'cpu', makeCells: tooFine ? (spacing) => new Cells(spacing, { maxCells: 10 }) : undefined })
  const bridge = makeScannerBridge({ settings, jobs, makeJob, log: (l) => lines.push(l), brands: [revopoint], folders: { revopoint: folder }, intervalMs: 60_000, cells, devices: false })
  after(() => bridge.stop())
  bridge.apply()
  bridge.watches.get('revopoint').look()
  const take = (more) => bridge.take('revopoint', { purpose: 'clean', project: id, rel: 'pointclouds/f.ply', ...more })
  const inputOf = (job) => fs.readdirSync(path.join(jobsDir, job.id, 'input'))

  // Cleaned with a preset that names no distance: checked, frame 6 left out, fused at the scan's own 0.14 mm.
  let job = await take({ cleanPreset: 'Standard' })
  assert.equal(job.name, '20261203120000 · fused at 0.14 mm, mended')
  assert.deepEqual([job.capture.fused, job.capture.spacing, job.capture.mended, job.cleanPreset], [true, 0.14, { left: 1, placed: 0 }, 'Standard'])
  assert.deepEqual(inputOf(job), ['f again (0.14mm).ply'])
  // Kept where Revo Scan's scan has points: the half its owner cut away left out (within 1 mm of the cut).
  const fused = readPointCloud(path.join(jobsDir, job.id, 'input', 'f again (0.14mm).ply'))
  let right = 0
  for (let i = 0; i < fused.count; i++) right = Math.max(right, fused.positions[3 * i])
  assert.ok(fused.count > 100 && right < 1.05, `${fused.count} points, to x = ${right}`)
  assert.ok(lines.some((l) => l.includes('points fused again lie off Fused (0.14mm) as Revo Scan kept it (over 1 mm): left out')), lines.join(' | '))
  assert.ok(lines.some((l) => /20261203120000: 8 frames checked/.test(l)), lines.join('\n'))
  // The preset's own distance.
  job = await take({ cleanPreset: 'Coarse' })
  assert.deepEqual([job.capture.spacing, job.capture.mended], [0.5, { left: 1, placed: 0 }])
  // Taken as it is: a preset that says 0, { frames: false }, a take that is not the one click (no preset).
  for (const more of [{ cleanPreset: 'As fused' }, { cleanPreset: 'Standard', frames: false }, {}]) {
    job = await take(more)
    assert.ok(!job.capture.fused, JSON.stringify(more))
    assert.deepEqual(inputOf(job), ['f.ply'])
  }
  // The fusion failing: the draft taken away, the scan taken as Revo Scan fused it, and said.
  tooFine = true
  job = await take({ cleanPreset: 'Standard' })
  assert.ok(!job.capture.fused)
  assert.deepEqual(inputOf(job), ['f.ply'])
  assert.equal(removed.length, 1)
  assert.ok(lines.some((l) => /could not be fused again from its frames .*: the scan taken as Revo Scan fused it/.test(l)), lines.join('\n'))
  assert.deepEqual(snapshot(folder), before, 'the project only read')
})
