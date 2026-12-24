// SPDX-License-Identifier: AGPL-3.0-only
// A part's versions (ROADMAP C5): kept before a change or a build, unchanged files once, gone back to whole, compared;
// what is not kept twice, how many are kept, a full disk, and the service's side.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore, cleanJobs } from '../src/jobs.js'
import { RUN_FILES } from '../src/pipeline.js'
import { writePng } from '../src/thumbnail.js'
import { MAX_VERSIONS, howMade, keepVersion, listVersions, restoreVersion, stateOf, versionFacts, versionFile, versionSide } from '../src/versions.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-versions-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'svc')
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})
const GB = 1024 ** 3
const free = () => 100 * GB

/** A part as a run leaves it: its files, its result; withinT tells one state from another. */
function build(dir, k, { edits = [], extra = {} } = {}) {
  const out = path.join(dir, 'out')
  fs.mkdirSync(out, { recursive: true })
  if (!fs.existsSync(path.join(out, 'p_prep.bananascan'))) fs.writeFileSync(path.join(out, 'p_prep.bananascan'), 'the prepared scan')
  if (!fs.existsSync(path.join(dir, 'scan-points.ply'))) fs.writeFileSync(path.join(dir, 'scan-points.ply'), 'points')
  for (const f of ['p.step', 'p_model.png']) fs.writeFileSync(path.join(out, f), `${f} of state ${k}`)
  for (const [f, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, f), text)
  // Runs are seconds apart, not within a millisecond: the same length and the same time would be the same file.
  const at = new Date(Date.UTC(2026, 10, 23, 10, 10 + k, 30))
  for (const f of ['out/p.step', 'out/p_model.png', ...Object.keys(extra)]) fs.utimesSync(path.join(dir, f), at, at)
  const result = { started: `2026-11-23T10:0${k % 10}:00Z`, finished: `2026-11-23T10:${String(10 + k)}:30Z`, route: 'profile', tolerance: { T: 0.1 }, review: { withinT: 90 + k / 10, rms: 0.1 }, warnings: [], edits, frame: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [k, 0, 0], mmPerUnit: 1 } }
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result))
  return { id: 'j', status: 'done', result: { withinT: result.review.withinT, T: 0.1 }, outputs: fs.readdirSync(out), frame: result.frame }
}
const folder = () => fs.mkdtempSync(path.join(tmp, 'part-'))
const step = (dir) => fs.readFileSync(path.join(dir, 'out', 'p.step'), 'utf8')

test('kept before a change, gone back to whole, and the part as it stood kept first by the caller', () => {
  const dir = folder()
  let job = build(dir, 1, { extra: { 'model.json': 'tree 1', 'mark-points.bin': 'marks 1' } })
  const v1 = keepVersion(dir, job, { runFiles: RUN_FILES, free })
  assert.deepEqual([v1.n, v1.withinT, v1.how.kind], [1, 90.1, 'built'])
  assert.equal(keepVersion(dir, job, { runFiles: RUN_FILES, free }), null, 'kept already')
  // Changed: another STEP, a file the first did not have, one of its own gone.
  job = build(dir, 2, { edits: [{ at: 'x', changes: ['Ø 6.6 → 7'] }], extra: { 'out/p_flat.dxf': 'dxf', 'angles.json': 'angles 2' } })
  fs.rmSync(path.join(dir, 'model.json'))
  const v2 = keepVersion(dir, job, { runFiles: RUN_FILES, free })
  assert.deepEqual(v2.how, { kind: 'changed', changes: ['Ø 6.6 → 7'] })
  const was = restoreVersion(dir, 1, { runFiles: RUN_FILES })
  assert.equal(step(dir), 'p.step of state 1')
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['p.step', 'p_model.png', 'p_prep.bananascan'])
  assert.equal(fs.readFileSync(path.join(dir, 'model.json'), 'utf8'), 'tree 1')
  assert.equal(fs.existsSync(path.join(dir, 'angles.json')), false, 'what version 1 did not have is gone')
  assert.equal(was.frame.translation[0], 1)
  assert.equal(stateOf(dir, job).finished, v1.finished)
  assert.equal(keepVersion(dir, job, { runFiles: RUN_FILES, free }), null, 'gone back to: the state is version 1 again')
  restoreVersion(dir, 2, { runFiles: RUN_FILES })
  assert.equal(step(dir), 'p.step of state 2')
  assert.equal(fs.existsSync(path.join(dir, 'model.json')), false)
  assert.equal(fs.existsSync(path.join(dir, 'out.next')), false)
  // The version itself is as it was kept.
  assert.equal(fs.readFileSync(path.join(dir, 'versions', '1', 'out', 'p.step'), 'utf8'), 'p.step of state 1')
})

test('a file as it was in the version before is kept once, and a version is not written through', () => {
  const dir = folder()
  keepVersion(dir, build(dir, 1), { runFiles: RUN_FILES, free })
  keepVersion(dir, build(dir, 2), { runFiles: RUN_FILES, free })
  const at = (n, f) => path.join(dir, 'versions', String(n), f)
  for (const f of ['out/p_prep.bananascan', 'scan-points.ply']) assert.equal(fs.statSync(at(1, f)).ino, fs.statSync(at(2, f)).ino, f)
  assert.notEqual(fs.statSync(at(1, 'out/p.step')).ino, fs.statSync(at(2, 'out/p.step')).ino)
  // The part's own files are never the versions': the next run writing over them changes no version.
  fs.writeFileSync(path.join(dir, 'scan-points.ply'), 'written in place')
  assert.equal(fs.readFileSync(at(2, 'scan-points.ply'), 'utf8'), 'points')
  // Gone back to and kept again: still the same files.
  restoreVersion(dir, 1, { runFiles: RUN_FILES })
  fs.writeFileSync(path.join(dir, 'scan-points.ply'), 'written over again')
  assert.equal(fs.readFileSync(at(1, 'scan-points.ply'), 'utf8'), 'points')
  restoreVersion(dir, 2, { runFiles: RUN_FILES })
  keepVersion(dir, build(dir, 3), { runFiles: RUN_FILES, free })
  assert.equal(fs.statSync(at(3, 'scan-points.ply')).ino, fs.statSync(at(2, 'scan-points.ply')).ino, 'put back with its date, so known again')
})

test('the first and the last ones are kept; nothing without a finished run; a full disk keeps none and leaves no half', () => {
  const dir = folder()
  for (let k = 1; k <= MAX_VERSIONS + 3; k++) keepVersion(dir, build(dir, k), { runFiles: RUN_FILES, free })
  const ns = listVersions(dir).map((v) => v.n)
  assert.equal(ns.length, MAX_VERSIONS)
  assert.deepEqual([ns[0], ns[1], ns.at(-1)], [1, 5, MAX_VERSIONS + 3])
  assert.throws(() => restoreVersion(dir, 2, { runFiles: RUN_FILES }), /not kept any more/)
  const full = folder()
  const job = build(full, 1)
  assert.throws(() => keepVersion(full, job, { runFiles: RUN_FILES, free: () => 1000 }), /Not enough disk space/)
  assert.deepEqual(listVersions(full), [])
  assert.equal(keepVersion(folder(), { status: 'done', outputs: [] }, { runFiles: RUN_FILES, free }), null)
  // A version with a file missing is not gone back to, and the part stays.
  keepVersion(full, job, { runFiles: RUN_FILES, free })
  build(full, 2)
  fs.rmSync(path.join(full, 'versions', '1', 'out', 'p.step'))
  assert.throws(() => restoreVersion(full, 1, { runFiles: RUN_FILES }), /p\.step is not there/)
  assert.equal(step(full), 'p.step of state 2')
  // A record that names a path elsewhere takes nothing from there.
  const meta = path.join(full, 'versions', '1', 'version.json')
  const v = JSON.parse(fs.readFileSync(meta, 'utf8'))
  fs.writeFileSync(meta, JSON.stringify({ ...v, files: { '../../x': '1:1', 'out/../../y': '1:1' } }))
  restoreVersion(full, 1, { runFiles: RUN_FILES })
  assert.deepEqual(fs.readdirSync(path.join(full, 'out')), [])
})

test('how each came to be, its picture and STEP, and its figures for comparing', () => {
  assert.deepEqual(howMade({ edits: [{ changes: ['a'], instruction: 'make it wider' }] }), { kind: 'asked', changes: ['a'], instruction: 'make it wider' })
  const dir = folder()
  const job = build(dir, 1)
  keepVersion(dir, job, { runFiles: RUN_FILES, free })
  build(dir, 2)
  assert.equal(fs.readFileSync(versionFile(dir, 1, 'step'), 'utf8'), 'p.step of state 1')
  assert.equal(fs.readFileSync(versionFile(dir, 'now', 'picture'), 'utf8'), 'p_model.png of state 2')
  assert.equal(versionFile(dir, 9, 'step'), null)
  // A sheet with no part on it: the part over its scan in its place, where that was pictured.
  const sheet = (filled) => {
    const data = Buffer.alloc(300 * 200 * 4, 220)
    if (filled) for (let y = 10; y < 90; y++) data.fill(40, (y * 300 + 10) * 4, (y * 300 + 90) * 4)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
    return writePng({ width: 300, height: 200, data })
  }
  const pic = path.join(dir, 'out', 'p_model.png')
  fs.writeFileSync(pic, sheet(false))
  assert.equal(path.basename(versionFile(dir, 'now', 'picture')), 'p_model.png')
  fs.writeFileSync(path.join(dir, 'out', 'p_views.png'), 'over')
  assert.equal(path.basename(versionFile(dir, 'now', 'picture')), 'p_views.png')
  fs.writeFileSync(pic, sheet(true))
  assert.equal(path.basename(versionFile(dir, 'now', 'picture')), 'p_model.png')
  assert.deepEqual([versionFacts(dir, job, 1).withinT, versionFacts(dir, job, 'now').withinT, versionFacts(dir, job, 9)], [90.1, 90.2, null])
})

test('the store: kept when a part is changed or built again, not when it is tried; back; the clean-up', async () => {
  const dir = path.join(tmp, 'store')
  let k = 1
  const store = new JobStore({
    dir,
    engine: null,
    settings: { get: () => ({}) },
    free,
    runners: {
      run: async (spec) => (build(spec.dir, ++k), { status: 'done', warnings: [], review: { withinT: 90 + k / 10 }, tolerance: { T: 0.1 } }),
      edit: async (spec, request) => {
        if (request.preview) return { status: 'preview', preview: { after: null } }
        build(spec.dir, ++k, { edits: [{ changes: ['c'] }] })
        return { status: 'changed', warnings: [], review: { withinT: 90 + k / 10 }, tolerance: { T: 0.1 } }
      },
    },
  })
  const job = store.create({ name: 'p.stl' })
  fs.writeFileSync(store.inputPath(job.id, 'p.stl'), 'scan')
  const idle = async () => {
    for (let i = 0; i < 200 && (store.running || store.queue.length); i++) await new Promise((r) => setTimeout(r, 10))
  }
  store.start(job.id)
  await idle()
  assert.equal(store.summary(store.get(job.id)).versions, 0, 'the first build has nothing before it')
  const first = step(store.dirOf(job.id))
  store.edit(job.id, { edits: [{}], preview: true })
  await idle()
  assert.equal(store.versions(job.id).versions.length, 0, 'tried, not made')
  store.edit(job.id, { edits: [{}] })
  await idle()
  assert.deepEqual(store.versions(job.id).versions.map((v) => [v.n, v.how.kind]), [[1, 'built']])
  store.start(job.id)
  await idle()
  const now = step(store.dirOf(job.id))
  assert.deepEqual(store.versions(job.id).versions.map((v) => [v.n, v.how.kind]), [[2, 'changed'], [1, 'built']])
  assert.ok(!('files' in store.versions(job.id).versions[0]) && !('job' in store.versions(job.id).versions[0]))
  const before = store.get(job.id).finished
  await new Promise((r) => setTimeout(r, 5))
  store.toVersion(job.id, 1)
  assert.equal(step(store.dirOf(job.id)), first)
  const back = store.summary(store.get(job.id))
  assert.deepEqual([back.status, back.versions, back.result.withinT], ['done', 3, 90.2])
  assert.ok(back.finished > before, 'the page sees another part')
  assert.throws(() => store.toVersion(job.id, 9), /not kept any more/)
  store.toVersion(job.id, 3)
  assert.equal(step(store.dirOf(job.id)), now)
  assert.equal(store.versions(job.id).versions.length, 3, 'gone back and forth: nothing kept twice')
  // Read again from disk, the count is there.
  assert.equal(new JobStore({ dir, engine: null, settings: { get: () => ({}) }, free, runners: {} }).summary(store.get(job.id)).versions, 3)
  // The clean-up takes the versions only where asked, and the part stays.
  const rules = { days: 0, transcripts: false, pictures: false, checkpoints: false }
  const at = { now: Date.now() + 1000, jobs: [store.get(job.id)], save: () => {} }
  assert.equal(cleanJobs(dir, rules, at).files, 0)
  const r = cleanJobs(dir, { ...rules, versions: true }, at)
  assert.equal(r.jobs[0].files, 1)
  assert.equal(store.get(job.id).versions, 0)
  assert.deepEqual(listVersions(store.dirOf(job.id)), [])
  assert.equal(step(store.dirOf(job.id)), now)
})

test('the service: the list, a picture and a STEP, side by side, back — and what it refuses', async () => {
  const base = svc.url.replace(/\/$/, '')
  const job = svc.jobs.create({ name: 'p.stl' })
  const dir = svc.jobs.dirOf(job.id)
  const at = `${base}/api/jobs/${job.id}/versions`
  assert.deepEqual(await (await fetch(at)).json(), { now: null, max: MAX_VERSIONS, versions: [] })
  Object.assign(svc.jobs.get(job.id), build(dir, 1), { id: job.id, finished: '2026-11-23T10:11:30Z' })
  keepVersion(dir, svc.jobs.get(job.id), { runFiles: RUN_FILES, free })
  Object.assign(svc.jobs.get(job.id), build(dir, 2), { id: job.id })
  const list = await (await fetch(at)).json()
  assert.deepEqual([list.now.withinT, list.versions[0].withinT], [90.2, 90.1])
  const s = await fetch(`${at}/1/step`)
  assert.match(s.headers.get('content-disposition'), /p_v1\.step/)
  assert.equal(await s.text(), 'p.step of state 1')
  assert.equal((await fetch(`${at}/now/picture`)).headers.get('content-type'), 'image/png')
  const c = await (await fetch(`${at}/compare?a=1&b=now`)).json()
  assert.equal(c.rows.find((r) => r.key === 'withinT').better, 'b')
  for (const bad of [`${at}/9/step`, `${at}/compare?a=1&b=9`, `${at}/compare?a=..&b=now`, `${at}/1/job.json`, `${at}/..%2f..%2fx/step`, `${base}/api/jobs/nope/versions`]) assert.equal((await fetch(bad)).status, 404, bad)
  assert.equal((await fetch(`${at}/now/back`, { method: 'POST' })).status, 400)
  assert.equal((await fetch(`${at}/9/back`, { method: 'POST' })).status, 400)
  assert.equal((await fetch(`${at}/1/back`, { method: 'POST' })).status, 200)
  assert.equal(step(dir), 'p.step of state 1')
})

test('what the two live views draw of a version: its facts, its STL and the readings on it, each of its own state', async () => {
  const base = svc.url.replace(/\/$/, '')
  const job = svc.jobs.create({ name: 'p.stl' })
  const dir = svc.jobs.dirOf(job.id)
  const at = `${base}/api/jobs/${job.id}/versions`
  // One reading, as the engine writes them: on the part, 0.25 mm outside the scan.
  const head = Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n')
  const body = Buffer.alloc(17)
  ;[1, 2, 3, 0.25].forEach((v, i) => body.writeFloatLE(v, 4 * i))
  body[16] = 1
  const state = (k, more) => {
    const j = build(dir, k, { extra: { 'out/p.stl': `stl ${k}`, 'out/p_inches.stl': 'inches', 'deviation-reference.ply': Buffer.concat([head, body]) } })
    const file = path.join(dir, 'result.json')
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), stl: { file: 'p.stl' }, scanPrint: 'print', ...more }))
    Object.assign(svc.jobs.get(job.id), j, { id: job.id })
  }
  state(1, { deviationMap: { reference: { file: 'deviation-reference.ply' } } })
  keepVersion(dir, svc.jobs.get(job.id), { runFiles: RUN_FILES, free })
  state(2, { exportFrame: 'scan', deviationMap: null })
  const one = await (await fetch(`${at}/1/side`)).json()
  assert.deepEqual([one.job, one.n, one.withinT, one.T, one.scan, one.readings, one.toRun, one.frame.translation[0]], [job.id, 1, 90.1, 0.1, 'print', true, null, 1])
  const now = await (await fetch(`${at}/now/side`)).json()
  assert.deepEqual([now.n, now.readings, now.toRun[3]], ['now', false, 2])
  assert.equal(await (await fetch(`${at}/1/stl`)).text(), 'stl 1')
  assert.equal(await (await fetch(`${at}/now/stl`)).text(), 'stl 2')
  // Positive where the scan stands outside, as the 3D view has them.
  assert.deepEqual([...new Float32Array(await (await fetch(`${at}/1/reference`)).arrayBuffer())], [1, 2, 3, -0.25])
  for (const bad of ['now/reference', '9/side', '9/stl', 'compare/side']) assert.equal((await fetch(`${at}/${bad}`)).status, 404, bad)
  // A record that names a file elsewhere: only one in the version's own folder is given.
  state(3, { stl: { file: '../job.json' } })
  assert.equal(versionSide(dir, job, 'now').files.stl, null)
  assert.equal((await fetch(`${at}/now/side`)).status, 404)
})
