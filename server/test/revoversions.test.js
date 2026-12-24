// SPDX-License-Identifier: AGPL-3.0-only
// When Revo Scan changes (CAPTURE.md Y17): a project file of each version seen,
// as that version writes it (its texts emptied and its files named anew), is
// read whole; a new version is read where it can be and, where what the reader
// needs is not there, said to be one the app does not know, not guessed at.
// And the points as scanned (Y15), taken to clean in place of the fused cloud.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { KNOWN_VERSIONS, lacksIn, readProject } from '../src/capture/brands/revopoint/project.js'
import { brandOf } from '../src/capture/addons.js'
import { keptCapture } from '../src/capture/capture.js'
import { captureWords } from '../src/capture/words.js'
import { ProjectWatch } from '../src/capture/watch.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { removeMade, snapshot, tempDir } from './revoproject.js'

after(removeMade)

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'revox')
const fixture = (v) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `${v}.json`), 'utf8'))
const ply = (n) => `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${Array.from({ length: n }, (_, i) => `${i} 0 0`).join('\n')}\n`

/** A project folder of that .revox content, the files it names there; raw: with the points as scanned. */
function project(folder, id, j, { raw = false } = {}) {
  const dir = path.join(folder, id)
  for (const e of [...(Array.isArray(j.point_clouds) ? j.point_clouds : []), ...(Array.isArray(j.meshes) ? j.meshes : [])]) {
    if (typeof e?.file !== 'string') continue
    fs.mkdirSync(path.dirname(path.join(dir, e.file)), { recursive: true })
    fs.writeFileSync(path.join(dir, e.file), ply(5))
  }
  fs.mkdirSync(dir, { recursive: true })
  if (raw) fs.writeFileSync(path.join(dir, 'raw_preview.ply'), ply(400))
  fs.writeFileSync(path.join(dir, `${id}.revox`), JSON.stringify(j))
  return dir
}

test('one saved project of each version the app says it knows, read whole', () => {
  assert.deepEqual(fs.readdirSync(FIXTURES).map((f) => path.basename(f, '.json')).sort(), [...KNOWN_VERSIONS].sort(), 'a version known has its project here')
  const folder = tempDir('s2c-revox-')
  for (const v of KNOWN_VERSIONS) {
    const j = fixture(v)
    const p = readProject(project(folder, `p-${v}`, j))
    assert.equal(p.version, v)
    assert.equal(p.known, true)
    assert.deepEqual(p.lacks, [], v)
    assert.equal(p.scans.length, j.point_clouds.length + j.meshes.length, `${v}: every scan it names`)
    assert.ok(p.scans.every((s) => s.name && s.bytes > 0), v)
    assert.equal(p.created, 1764000000000)
    assert.equal(p.raw, null)
    assert.equal(p.scanner, null, 'no serial in it')
  }
})

test('a version not seen yet: read where it can be; where not, passed over and counted, and gone once it reads', () => {
  const folder = tempDir('s2c-revox-')
  const watch = new ProjectWatch({ brand: brandOf('revopoint'), folder, log: () => {}, onScan: () => {} })
  project(folder, 'same', { ...fixture('6.1'), version: '6.2' })
  watch.look()
  assert.equal(watch.strange(), null, 'a new version with all the reader needs is no stranger')
  assert.equal(watch.list().every((s) => s.project.known === false), true)

  // Its clouds kept another way, and its files named otherwise.
  const { point_clouds: clouds, ...rest } = fixture('6.1')
  assert.deepEqual(lacksIn({ ...rest, version: '7.0', clouds }), ['point_clouds'])
  assert.deepEqual(lacksIn({ ...fixture('6.1'), meshes: [{ path: 'meshs/m.ply' }] }), ['meshes'])
  project(folder, 'later', { ...rest, version: '7.0', clouds })
  watch.look()
  assert.deepEqual(watch.strange(), { n: 1, versions: ['7.0'] })

  // One that is no JSON is counted while it is so.
  fs.mkdirSync(path.join(folder, 'half'))
  fs.writeFileSync(path.join(folder, 'half', 'half.revox'), '{ "version": "7')
  watch.look()
  assert.deepEqual(watch.strange(), { n: 2, versions: ['7.0', ''] })
  fs.writeFileSync(path.join(folder, 'half', 'half.revox'), JSON.stringify(fixture('6.1')))
  watch.look()
  assert.deepEqual(watch.strange(), { n: 1, versions: ['7.0'] })
  fs.rmSync(path.join(folder, 'later'), { recursive: true })
  watch.look()
  assert.equal(watch.strange(), null)
})

test('the points as scanned are taken to clean in place of the fused cloud, and never offered as a scan of their own', async () => {
  const folder = tempDir('s2c-revox-')
  const dir = project(folder, 'part', fixture('6.1'), { raw: true })
  const before = snapshot(dir)
  let data = { addons: { revopoint: true }, scanners: { revopoint: { watch: true, folder } }, calibration: { list: [] }, cleaning: {} }
  const jobsDir = tempDir('s2c-revox-jobs-')
  const made = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => made.find((j) => j.id === id),
    summary: (j) => j,
  }
  const makeJob = (body, extra) => {
    const job = { id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, capture: keptCapture(extra.capture) }
    made.push(job)
    return job
  }
  const bridge = makeScannerBridge({ settings: { get: () => data, update: (p) => (data = { ...data, ...p }) }, jobs, makeJob, broadcast: () => {}, brands: [brandOf('revopoint')], folders: { revopoint: folder }, devices: false })
  after(() => bridge.stop())
  bridge.apply()
  const { scans, addons } = bridge.view()
  assert.equal(addons[0].strange, null)
  assert.deepEqual([...new Set(scans.map((s) => s.raw))], ['raw_preview.ply'])
  assert.equal(scans.some((s) => s.rel === 'raw_preview.ply'), false)

  const job = await bridge.take('revopoint', { project: 'part', rel: 'raw_preview.ply', purpose: 'clean' })
  assert.equal(job.name, 'part · points as scanned')
  assert.ok(fs.readdirSync(path.join(jobsDir, job.id, 'input')).includes('raw_preview.ply'))
  assert.deepEqual([job.capture.raw, job.capture.fused, job.capture.spacing], [true, false, null])
  assert.match(captureWords(job.capture, (k, v = {}) => k.replace(/\{(\w+)\}/g, (_, x) => v[x])), /the points as scanned, before Revo Scan fused them/)
  await assert.rejects(bridge.take('revopoint', { project: 'part', rel: 'other.ply', purpose: 'clean' }), { status: 404 })
  assert.deepEqual(snapshot(dir), before)
})
