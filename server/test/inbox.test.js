// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The inbox when its folder does not let it work as usual (AUDIT-2026-11-30 J5): processed/ cannot be made, a scan
// cannot be moved away, two scans share a name in the results folder.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-inbox-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { Inbox } = await import('../src/inbox.js')
const { resultsFolder } = await import('../src/service.js')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A stand-in for the job store: the jobs made, and those removed again. */
function fakeJobs(dir) {
  return {
    created: [],
    removed: [],
    started: [],
    create(spec) {
      const id = `j${this.created.length}`
      fs.mkdirSync(path.join(dir, id, 'input'), { recursive: true })
      this.created.push({ id, ...spec })
      return { id }
    },
    inputPath: (id, n) => path.join(dir, id, 'input', n),
    remove(id) {
      this.removed.push(id)
    },
    start(id) {
      this.started.push(id)
    },
  }
}

/** The inbox looked at until a scan held still long enough, and some looks after. */
async function looks(inbox, n = 6) {
  const t0 = Date.now()
  const made = []
  for (let i = 0; i < n; i++) made.push(...(await inbox.scan(t0 + i * 5000)))
  return made
}

test('processed/ cannot be made: no job, once; the scan is left where it is until it changes', async () => {
  const folder = path.join(tmp, 'readonly')
  fs.mkdirSync(folder, { recursive: true })
  // A file where the folder would go: mkdir fails, as on a share that is read-only for folders.
  fs.writeFileSync(path.join(folder, 'processed'), 'not a folder')
  fs.writeFileSync(path.join(folder, 'part.stl'), 'solid x\nendsolid x\n')
  const jobs = fakeJobs(path.join(tmp, 'j1'))
  const logs = []
  const inbox = new Inbox({ jobs, folder, log: (m) => logs.push(m) })
  assert.deepEqual(await looks(inbox), [])
  assert.equal(jobs.created.length, 0, 'not a draft job at every look')
  assert.equal(logs.filter((m) => /could not be made/.test(m)).length, 1, 'said once')
  assert.ok(fs.existsSync(path.join(folder, 'part.stl')))
})

test('a scan that could not be moved away is not built again after a restart; once changed, it is', async () => {
  const folder = path.join(tmp, 'held')
  fs.mkdirSync(folder, { recursive: true })
  const scan = path.join(folder, 'held.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const stateFile = path.join(tmp, 'config', 'inbox-taken.json')
  const jobs = fakeJobs(path.join(tmp, 'j2'))
  // The move refused, as for a file held open by the scanner's software.
  const rename = fs.renameSync
  fs.renameSync = () => {
    throw Object.assign(new Error('busy'), { code: 'EBUSY' })
  }
  try {
    assert.equal((await looks(new Inbox({ jobs, folder, stateFile }))).length, 1)
    assert.equal((await looks(new Inbox({ jobs, folder, stateFile }))).length, 0, 'the next start leaves it')
  } finally {
    fs.renameSync = rename
  }
  assert.equal(jobs.created.length, 1)
  assert.ok(fs.existsSync(scan))
  // Saved again: a new scan.
  fs.writeFileSync(scan, 'solid yy\nendsolid yy\n')
  assert.equal((await looks(new Inbox({ jobs, folder, stateFile }))).length, 1)
  assert.equal(jobs.created.length, 2)
  assert.ok(!fs.existsSync(scan), 'moved away this time')
})

test('two parts of one name get a results folder each; a part keeps its own for later copies', () => {
  const to = path.join(tmp, 'results')
  const rec = (id) => {
    fs.mkdirSync(path.join(tmp, 'jobs', id), { recursive: true })
    return path.join(tmp, 'jobs', id, 'results-folder.txt')
  }
  const a = resultsFolder(to, 'bracket', rec('a'))
  assert.equal(a, path.join(to, 'bracket'))
  fs.mkdirSync(a, { recursive: true })
  const b = resultsFolder(to, 'bracket', rec('b'))
  assert.equal(b, path.join(to, 'bracket (2)'))
  fs.mkdirSync(b, { recursive: true })
  assert.equal(resultsFolder(to, 'bracket', rec('a')), a, 'the first part, changed: its own folder again')
  assert.equal(resultsFolder(to, 'bracket', rec('b')), b)
  // Another results folder set in Settings: a folder there.
  assert.equal(resultsFolder(path.join(tmp, 'elsewhere'), 'bracket', rec('a')), path.join(tmp, 'elsewhere', 'bracket'))
})

test('scans to clean (CLEANUP.md K39): Clean takes Settings’ cleanup preset, Clean/<preset> that one, a details file its own', async () => {
  const folder = path.join(tmp, 'cleaning')
  const put = (rel, text = 'solid x\nendsolid x\n') => {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true })
    fs.writeFileSync(path.join(folder, rel), text)
  }
  put('Clean/a.stl')
  put('Clean/Fine detail/b.stl')
  put('Clean/MetroY rough/c.stl')
  put('Clean/Nobody/d.stl')
  put('e.stl')
  put('e.json', JSON.stringify({ clean: 'draft', description: 'a bracket' }))
  put('f.stl')
  put('f.json', JSON.stringify({ clean: 'No such' }))
  const cleaning = { preset: 'MetroY rough', presets: [{ name: 'MetroY rough', strays: 'strong' }], lastFor: [] }
  const { scansWaiting } = await import('../src/inbox.js')
  assert.equal(scansWaiting(folder, [], cleaning), 5, 'Clean/Nobody is no preset’s: not watched')
  const jobs = fakeJobs(path.join(tmp, 'j-clean'))
  const logs = []
  const made = await looks(new Inbox({ jobs, folder, log: (m) => logs.push(m), cleaning: () => cleaning }))
  assert.equal(made.length, 5)
  const by = Object.fromEntries(jobs.created.map((j) => [j.name, j]))
  assert.equal(by['a.stl'].purpose, 'clean')
  assert.equal(by['a.stl'].cleanPreset.name, 'MetroY rough', 'Settings’ cleanup preset')
  assert.equal(by['a.stl'].cleanPreset.strays, 'strong')
  assert.equal(by['b.stl'].cleanPreset.name, 'Fine detail')
  assert.equal(by['c.stl'].cleanPreset.name, 'MetroY rough')
  assert.equal(by['e.stl'].cleanPreset.name, 'Draft')
  assert.equal(by['e.stl'].description, 'a bracket')
  assert.equal(by['f.stl'].cleanPreset.name, 'MetroY rough', 'a cleanup preset not there: cleaned with Settings’ own, not modelled (K49 C7)')
  assert.ok(logs.some((m) => /names the cleanup preset "No such"/.test(m)))
  assert.ok(fs.existsSync(path.join(folder, 'Clean', 'Fine detail', 'processed', 'b.stl')), 'moved to its own processed/')
  assert.ok(fs.existsSync(path.join(folder, 'Clean', 'Nobody', 'd.stl')), 'left where it is')
  // With no cleanup preset set in Settings, Clean takes Standard.
  put('Clean/g.stl')
  const jobs2 = fakeJobs(path.join(tmp, 'j-clean2'))
  await looks(new Inbox({ jobs: jobs2, folder, cleaning: () => ({ preset: '', presets: [] }) }))
  assert.equal(jobs2.created.find((j) => j.name === 'g.stl').cleanPreset.name, 'Standard')
})
