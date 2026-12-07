// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The watched folder (watched.js, CLEANUP.md K77): each scan that lands is cleaned with a preset, once, its files only
// read; a file still being written waited for; what was there at start-up taken as the inbox takes it; switched off.
// Made-up files in temporary folders only.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-watched-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { WatchedFolder, overlaps, scansWaiting, watchedPreset } = await import('../src/watched.js')
const { JobStore } = await import('../src/jobs.js')
const { DEFAULTS, checkValues } = await import('../src/settings.js')
const { exportSettings, importSettings } = await import('../src/settingsio.js')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

let n = 0
const fresh = (name) => {
  const d = path.join(tmp, `${name}-${n++}`)
  fs.mkdirSync(d, { recursive: true })
  return d
}

/** A stand-in for the job store: the jobs made, their files, those started and removed. */
function fakeJobs(dir) {
  return {
    created: [],
    started: [],
    removed: [],
    create(spec) {
      const id = `j${this.created.length}`
      fs.mkdirSync(path.join(dir, id, 'input'), { recursive: true })
      this.created.push({ id, ...spec })
      return { id }
    },
    inputPath: (id, name) => path.join(dir, id, 'input', name),
    inputs: (id) => fs.readdirSync(path.join(dir, id, 'input')).sort(),
    remove(id) {
      this.removed.push(id)
    },
    start(id) {
      this.started.push(id)
    },
  }
}

/** A made-up point cloud: points on a ball's surface, as ASCII PLY. */
function cloudPly(count = 2000, r = 20) {
  const lines = []
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * (i + 0.5)) / count
    const a = i * 2.399963
    const s = Math.sqrt(1 - z * z)
    lines.push(`${(r * s * Math.cos(a)).toFixed(4)} ${(r * s * Math.sin(a)).toFixed(4)} ${(r * z).toFixed(4)}`)
  }
  return `ply\nformat ascii 1.0\nelement vertex ${count}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${lines.join('\n')}\n`
}

const settingsOf = (watched, cleaning = {}) => () => ({ watched: { enabled: true, preset: '', results: '', ...watched }, cleaning: { preset: '', presets: [], ...cleaning } })

/** The folder looked at n times, 5 s apart from t0 (a scan holds still after 4 s): the jobs made. */
function looks(w, t0, count = 4) {
  const made = []
  for (let i = 0; i < count; i++) made.push(...w.scan(t0 + i * 5000))
  return made
}

const stampOf = (f) => {
  const st = fs.statSync(f)
  return [st.size, st.mtimeMs, fs.readFileSync(f, 'utf8')]
}

test('a file copied in is cleaned once with the preset chosen, and left as it was', () => {
  const folder = fresh('once')
  const jobs = fakeJobs(fresh('jobs'))
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder, preset: 'Fine detail' }) })
  w.setFolder(folder)
  assert.deepEqual(looks(w, 0), [], 'an empty folder makes nothing')
  const scan = path.join(folder, 'part.ply')
  fs.writeFileSync(scan, cloudPly(50))
  const before = stampOf(scan)
  const made = looks(w, 100_000)
  assert.equal(made.length, 1)
  assert.equal(jobs.created.length, 1)
  const j = jobs.created[0]
  assert.equal(j.purpose, 'clean')
  assert.equal(j.source, 'watched')
  assert.equal(j.name, 'part.ply')
  assert.equal(j.cleanPreset.name, 'Fine detail')
  assert.deepEqual(jobs.started, [j.id], 'started without a press')
  assert.deepEqual(jobs.inputs(j.id), ['part.ply'])
  // More looks, and a look a long time after: taken once.
  assert.deepEqual(looks(w, 200_000, 6), [])
  assert.equal(jobs.created.length, 1)
  // Never moved, renamed or changed, nothing written beside it.
  assert.deepEqual(stampOf(scan), before)
  assert.deepEqual(fs.readdirSync(folder), ['part.ply'])
})

test('a file still being written is waited for until it holds still', () => {
  const folder = fresh('half')
  const jobs = fakeJobs(fresh('jobs'))
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder }) })
  w.setFolder(folder)
  const scan = path.join(folder, 'slow.ply')
  const whole = cloudPly(400)
  // Written a piece at each look, 5 s apart: still growing, never taken.
  let t = 0
  for (let k = 1; k <= 5; k++) {
    fs.writeFileSync(scan, whole.slice(0, Math.round((whole.length * k) / 6)))
    assert.deepEqual(w.scan(t), [], `not taken while written (piece ${k})`)
    t += 5000
  }
  fs.writeFileSync(scan, whole)
  assert.deepEqual(w.scan(t), [], 'the last piece: seen, not yet still')
  assert.deepEqual(w.scan(t + 2000), [], 'held still 2 s: not yet')
  assert.equal(w.scan(t + 4500).length, 1, 'held still 4.5 s: taken')
  assert.equal(jobs.created.length, 1)
  assert.equal(fs.readFileSync(jobs.inputPath(jobs.created[0].id, 'slow.ply'), 'utf8'), whole, 'the whole file copied')
})

test('at start-up the files there are taken, as the inbox takes them; after a restart, not again', () => {
  const folder = fresh('startup')
  const stateFile = path.join(fresh('config'), 'watched-taken.json')
  fs.writeFileSync(path.join(folder, 'a.ply'), cloudPly(30))
  fs.writeFileSync(path.join(folder, 'b.xyz'), '0 0 0\n1 0 0\n0 1 0\n0 0 1\n')
  const jobs = fakeJobs(fresh('jobs'))
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder }), stateFile })
  w.setFolder(folder)
  assert.equal(w.waiting(), 2)
  assert.equal(looks(w, 0).length, 2, 'both there before the start: taken')
  assert.equal(w.waiting(), 0)
  // The app started again: the same folder, the same files.
  const jobs2 = fakeJobs(fresh('jobs'))
  const again = new WatchedFolder({ jobs: jobs2, settings: settingsOf({ folder }), stateFile })
  again.setFolder(folder)
  assert.equal(again.waiting(), 0)
  assert.deepEqual(looks(again, 0), [], 'taken before the restart: not again')
  // The folder typed otherwise (a trailing separator; on Windows, another case) is the same folder.
  const typed = new WatchedFolder({ jobs: jobs2, settings: settingsOf({ folder }), stateFile })
  typed.setFolder(`${process.platform === 'win32' ? folder.toUpperCase() : folder}${path.sep}`)
  assert.deepEqual(looks(typed, 0), [])
  // A file saved again under its name after it was taken is a new scan.
  fs.writeFileSync(path.join(folder, 'a.ply'), cloudPly(60))
  assert.equal(looks(again, 100_000).length, 1)
  assert.equal(jobs2.created[0].name, 'a.ply')
})

test('"only scans saved from now on": what the folder holds is left, past a restart; a new scan is taken', () => {
  const folder = fresh('fromnow')
  const stateFile = path.join(fresh('config'), 'watched-taken.json')
  fs.writeFileSync(path.join(folder, 'old.ply'), cloudPly(30))
  const jobs = fakeJobs(fresh('jobs'))
  const logs = []
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder }), stateFile, log: (m) => logs.push(m) })
  w.setFolder(folder)
  assert.equal(w.skipExisting(), 1)
  assert.ok(logs.some((m) => /1 scan already in/.test(m)))
  assert.deepEqual(looks(w, 0), [])
  const restarted = new WatchedFolder({ jobs, settings: settingsOf({ folder }), stateFile })
  restarted.setFolder(folder)
  assert.deepEqual(looks(restarted, 0), [], 'left past a restart too')
  fs.writeFileSync(path.join(folder, 'new.ply'), cloudPly(30))
  assert.deepEqual(looks(restarted, 50_000).length, 1)
  assert.equal(jobs.created.at(-1).name, 'new.ply')
})

test('switched off, nothing is looked at; switched on again, it is', async () => {
  const folder = fresh('off')
  const jobs = fakeJobs(fresh('jobs'))
  let on = true
  const settings = () => ({ watched: { enabled: on, folder, preset: '', results: '' }, cleaning: { preset: '', presets: [] } })
  const w = new WatchedFolder({ jobs, settings, intervalMs: 20, stableMs: 60 })
  w.apply()
  assert.equal(w.running, true)
  on = false
  w.apply()
  assert.equal(w.running, false, 'switched off: stopped')
  fs.writeFileSync(path.join(folder, 'while-off.ply'), cloudPly(30))
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(jobs.created.length, 0, 'nothing taken while off')
  // No folder named: not watched, even switched on.
  const none = new WatchedFolder({ jobs, settings: () => ({ watched: { enabled: true, folder: '' }, cleaning: {} }) })
  none.apply()
  assert.equal(none.running, false)
  on = true
  w.apply()
  try {
    const t0 = Date.now()
    while (!jobs.created.length && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 25))
    assert.equal(jobs.created.length, 1, 'switched on again: the scan saved meanwhile is taken')
  } finally {
    w.stop()
  }
})

test('an OBJ goes in with its MTL and textures; a .txt of notes and a STEP are left alone', () => {
  const folder = fresh('group')
  const jobs = fakeJobs(fresh('jobs'))
  const logs = []
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder }), log: (m) => logs.push(m) })
  w.setFolder(folder)
  fs.writeFileSync(path.join(folder, 'cup.obj'), 'mtllib cup.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
  fs.writeFileSync(path.join(folder, 'cup.mtl'), 'newmtl m\nmap_Kd texture_0.jpg\n')
  fs.writeFileSync(path.join(folder, 'texture_0.jpg'), 'jpg')
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'Scanned on Monday with the turntable.\n')
  fs.writeFileSync(path.join(folder, 'drawing.step'), 'ISO-10303-21;\n')
  fs.mkdirSync(path.join(folder, 'inner'))
  fs.writeFileSync(path.join(folder, 'inner', 'deeper.ply'), cloudPly(20))
  assert.equal(looks(w, 0).length, 1)
  assert.deepEqual(jobs.inputs(jobs.created[0].id), ['cup.mtl', 'cup.obj', 'texture_0.jpg'])
  assert.ok(logs.some((m) => /notes\.txt is not a point cloud/.test(m)), 'said once')
  assert.deepEqual(looks(w, 100_000), [])
  assert.equal(logs.filter((m) => /notes\.txt/.test(m)).length, 1, 'not said at every look')
  assert.deepEqual(scansWaiting(folder).map((f) => path.basename(f)), ['cup.obj'], 'only the folder itself, not the ones in it')
})

test('the preset: the one named, else Settings’ own, else Standard; one gone is said once and Settings’ used', () => {
  assert.equal(watchedPreset({ preset: 'draft' }, {}).preset.name, 'Draft')
  assert.equal(watchedPreset({ preset: '' }, { preset: 'measuring' }).preset.name, 'Measuring')
  assert.equal(watchedPreset({ preset: '' }, {}).preset.name, 'Standard')
  assert.equal(watchedPreset({ preset: 'Mine' }, { presets: [{ name: 'Mine', strays: 'strong' }] }).preset.strays, 'strong')
  const gone = watchedPreset({ preset: 'Old one' }, { preset: 'draft' })
  assert.equal(gone.preset.name, 'Draft')
  assert.equal(gone.missing, 'Old one')
  const folder = fresh('gone')
  const jobs = fakeJobs(fresh('jobs'))
  const logs = []
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder, preset: 'Old one' }), log: (m) => logs.push(m) })
  w.setFolder(folder)
  fs.writeFileSync(path.join(folder, 'a.ply'), cloudPly(20))
  fs.writeFileSync(path.join(folder, 'b.ply'), cloudPly(20))
  looks(w, 0)
  assert.equal(jobs.created.length, 2)
  assert.ok(jobs.created.every((j) => j.cleanPreset.name === 'Standard'))
  assert.equal(logs.filter((m) => /"Old one" is not in Settings/.test(m)).length, 1)
})

test('a scan that cannot be copied in leaves no job and is not tried at every look', () => {
  const folder = fresh('nocopy')
  const jobs = fakeJobs(fresh('jobs'))
  jobs.inputPath = () => path.join(folder, 'no-such-folder', 'x.ply')
  const logs = []
  const w = new WatchedFolder({ jobs, settings: settingsOf({ folder }), log: (m) => logs.push(m) })
  w.setFolder(folder)
  fs.writeFileSync(path.join(folder, 'a.ply'), cloudPly(20))
  assert.deepEqual(looks(w, 0, 8), [])
  assert.deepEqual(jobs.removed, ['j0'])
  assert.equal(jobs.started.length, 0)
  assert.equal(logs.filter((m) => /could not be copied/.test(m)).length, 1)
})

test('a folder that is the inbox, in it or holding it, overlaps', () => {
  const a = path.join(tmp, 'x')
  assert.equal(overlaps(a, a), true)
  assert.equal(overlaps(path.join(a, 'in'), a), true)
  assert.equal(overlaps(a, path.join(a, 'in')), true)
  assert.equal(overlaps(a, path.join(tmp, 'y')), false)
  assert.equal(overlaps(path.join(tmp, 'xy'), a), false)
  assert.equal(overlaps('', a), false)
})

test('the setting: off by default, held to its kinds, and it stays on its own computer', () => {
  assert.deepEqual(DEFAULTS.watched, { enabled: false, folder: '', preset: '', results: '' })
  const held = checkValues({ ...structuredClone(DEFAULTS), watched: { enabled: 'yes', folder: 5, preset: 'x'.repeat(100), results: '' } })
  assert.equal(held.watched.enabled, false)
  assert.equal(held.watched.folder, '')
  assert.equal(held.watched.preset.length, 60)
  // Saved to a file: left out. Read from a file: what is set here stays.
  let data = { ...structuredClone(DEFAULTS), watched: { enabled: true, folder: 'C:/scans', preset: 'draft', results: '' } }
  const settings = {
    get: () => data,
    logo: () => null,
    update(patch) {
      data = checkValues({ ...structuredClone(data), ...patch, watched: patch.watched ? { ...data.watched, ...patch.watched } : data.watched })
    },
    publicView: () => data,
    setLogo() {},
  }
  const file = exportSettings(settings)
  assert.equal(file.settings.watched, undefined)
  importSettings(settings, { ...file, settings: { ...file.settings, watched: { enabled: false, folder: 'D:/elsewhere', preset: 'fine' } } })
  assert.deepEqual(data.watched, { enabled: true, folder: 'C:/scans', preset: 'draft', results: '' })
})

test('end to end: a made-up cloud copied in becomes a cleaned result, with no press', async () => {
  const folder = fresh('e2e')
  const jobsDir = fresh('jobs-real')
  const settings = { get: () => ({ ...structuredClone(DEFAULTS), watched: { enabled: true, folder, preset: 'measuring', results: '' } }) }
  // The real job store and the real cleanup run (cloud/cleanjobs.js runClean). Measuring makes no mesh: the mesh is
  // made on the engine, which a test has not.
  const store = new JobStore({ dir: jobsDir, engine: null, settings, runners: { run: async () => ({}), edit: async () => ({}) } })
  const finished = new Promise((resolve) => store.on((m) => m.type === 'finished' && resolve(m)))
  const w = new WatchedFolder({ jobs: store, settings: settings.get })
  w.setFolder(folder)
  const src = path.join(fresh('elsewhere'), 'ball.ply')
  fs.writeFileSync(src, cloudPly(3000))
  fs.copyFileSync(src, path.join(folder, 'ball.ply'))
  const [id] = looks(w, 0)
  assert.ok(id)
  const done = await Promise.race([finished, new Promise((_, no) => setTimeout(() => no(new Error('not finished in 60 s')), 60_000).unref())])
  assert.equal(done.outcome, 'made', done.job?.error ?? '')
  const job = store.get(id)
  assert.equal(job.source, 'watched')
  assert.equal(job.result.clean.kept > 0, true)
  assert.ok(fs.existsSync(path.join(jobsDir, id, 'out', 'ball.ply_clean.ply')))
  assert.deepEqual(fs.readdirSync(folder), ['ball.ply'], 'the folder as it was')
})
