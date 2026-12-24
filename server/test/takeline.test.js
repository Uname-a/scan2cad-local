// SPDX-License-Identifier: AGPL-3.0-only
// Several scans of a scanner's program taken one after another (CAPTURE.md
// Y83, capture/takeline.js): the wait kept for every next scan, scans ticked
// taken each as a part of its own, one behind the other; the mesh of a cloud
// taken already passed over. On a made-up brand; nothing of a scanner is used.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { Busy, TakeLine } from '../src/capture/takeline.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)
const tick = () => new Promise((r) => setImmediate(r))

test('a line: one at a time, in order, a failure not in the way of the next; those not begun dropped', async () => {
  const told = []
  const line = new TakeLine({ onChange: (id) => told.push(id) })
  const did = []
  const gate = []
  const run = (name, fails = false) => () => new Promise((ok, no) => gate.push(() => (did.push(name), fails ? no(new Error('x')) : ok())))
  assert.equal(line.of('a'), null)
  const all = [line.add('a', 'one', run('one', true)), line.add('a', 'two', run('two')), line.add('a', 'three', run('three'))]
  assert.deepEqual([line.of('a'), line.of('b')], [{ now: 'one', next: ['two', 'three'] }, null])
  assert.equal(gate.length, 1, 'the next not begun')
  gate[0]()
  await all[0]
  await tick()
  assert.deepEqual([did, line.of('a')], [['one'], { now: 'two', next: ['three'] }])
  assert.equal(line.drop('a'), 1)
  await all[2]
  gate[1]()
  await all[1]
  await tick()
  assert.deepEqual([did, line.of('a'), gate.length], [['one', 'two'], null, 2])
  assert.ok(told.length && told.every((id) => id === 'a'))

  const busy = new Busy()
  await busy.free('a')
  busy.add('a')
  let free = false
  const waiting = busy.free('a').then(() => (free = true))
  await tick()
  assert.equal(free, false)
  busy.delete('a')
  await waiting
})

/** A bridge over a made-up brand: { bridge, brand, made, said, add(id, scans), land(id, rel), asked: bodies and hows }. */
function madeBridge({ go = 'offer', model = 'the model' } = {}) {
  const folder = tempDir('s2c-line-')
  const jobsDir = tempDir('s2c-line-jobs-')
  const read = (dir) => {
    if (!fs.existsSync(path.join(dir, 'made.json'))) return null
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'made.json'), 'utf8'))
    const scans = j.scans.map((rel) => ({ kind: rel.startsWith('mesh') ? 'mesh' : 'cloud', name: rel, rel, file: path.join(dir, rel), count: 1, faces: null, spacing: 0.2, bytes: 1, mtime: 1 }))
    return { id: path.basename(dir), dir, name: j.name, version: '1', known: true, preview: null, markers: null, scanner: null, settings: { mode: null }, scans }
  }
  const brand = { id: 'made', name: 'Made', software: 'Made Scan', about: '', defaultFolder: () => null, projectStamp: (dir) => (fs.existsSync(path.join(dir, 'made.json')) ? 'made.json' : null), readProject: read, companions: () => [], markerSize: () => null, program: { name: 'Made Scan', file: 'made.exe' } }
  const made = []
  const said = []
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    wouldPay: () => [model],
    start: (id, how) => Object.assign(made.find((j) => j.id === id), { status: 'queued', how }),
    summary: (j) => ({ id: j.id, name: j.name }),
  }
  const makeJob = (body, extra) => {
    if (body.name.startsWith('Bad')) throw Object.assign(new Error('not this one'), { status: 400 })
    made.push({ id: `job-${made.length + 1}`, name: body.name, purpose: body.purpose, serial: body.serial, plan: body.plan, cleanFirst: extra.cleanFirst })
    return made.at(-1)
  }
  const settings = { get: () => ({ addons: { made: true }, scanners: { made: { watch: true, go } } }), update: () => {} }
  const bridge = makeScannerBridge({ settings, jobs, makeJob, broadcast: (m) => said.push(m), brands: [brand], folders: { made: folder }, intervalMs: 60_000, devices: false, program: { find: async () => ({ exe: 'made.exe' }), running: async () => true, open: () => {} } })
  bridge.apply()
  after(() => bridge.stop())
  const watch = bridge.watches.get('made')
  const add = (id, scans, name = id) => {
    fs.mkdirSync(path.join(folder, id), { recursive: true })
    for (const rel of scans) fs.writeFileSync(path.join(folder, id, rel), 'ply')
    fs.writeFileSync(path.join(folder, id, 'made.json'), JSON.stringify({ name, scans }))
    watch.look()
    const project = watch.project(id)
    for (const s of project.scans) watch.known.add(s.file)
    return project
  }
  const land = async (id, rel) => {
    const { project, scan } = watch.find(id, rel)
    const at = said.length
    await bridge.landed(brand, project, scan)
    return said.slice(at).find((m) => m.type === 'scan-landed')
  }
  const waiting = () => bridge.status()[0].waiting
  return { bridge, made, said, add, land, waiting }
}

test('the wait kept for every next scan: each taken in behind the last, its cloud’s mesh passed over, until stopped', async () => {
  const { bridge, made, add, land, waiting } = madeBridge()
  add('p1', ['cloud1.ply', 'mesh1.ply'])
  add('p2', ['mesh2.ply'])
  add('p3', ['cloud3.ply'])
  assert.throws(() => bridge.keep('made'), (e) => e.status === 409)

  // To clean, set to "offer": one scan a press, till it is made one for every next; the serial number is one part's.
  await bridge.scan('made', { details: { purpose: 'clean', serial: '7' } })
  assert.deepEqual([waiting().keep, waiting().go], [false, false])
  bridge.keep('made')
  assert.deepEqual([waiting().keep, waiting().go], [{ taken: 0 }, true])
  const two = await Promise.all([land('p1', 'cloud1.ply'), land('p3', 'cloud3.ply')])
  assert.deepEqual(two.map((m) => [m.wanted, m.quiet, Boolean(m.job)]), [[true, true, true], [true, true, true]])
  assert.deepEqual(made.map((j) => [j.name, j.purpose, j.serial, j.how]), [['p1 · cloud1.ply', 'clean', '', { agreed: ['the model'] }], ['p3 · cloud3.ply', 'clean', '', { agreed: ['the model'] }]])
  assert.equal((await land('p1', 'mesh1.ply')).wanted, undefined, 'the mesh of a cloud taken: the same scan')
  assert.equal((await land('p2', 'mesh2.ply')).quiet, true, 'a mesh whose cloud was not taken')
  assert.deepEqual([made.length, waiting().keep], [3, { taken: 3 }])

  // One that cannot be taken: said, and the wait goes on.
  add('p4', ['cloud4.ply'], 'Bad')
  assert.match((await land('p4', 'cloud4.ply')).error, /not this one/)
  assert.ok(waiting().keep)

  // To check against a part, pressed whole: brought to the window, which holds its STEP, each time.
  await bridge.scan('made', { details: { purpose: 'inspect' }, whole: true, keep: true })
  for (const id of ['p1', 'p3']) {
    const m = await land(id, id === 'p1' ? 'cloud1.ply' : 'cloud3.ply')
    assert.deepEqual([m.wanted, m.whole, m.quiet, m.job], [true, true, true, undefined])
  }
  assert.deepEqual(waiting().keep, { taken: 2 })
  // In Engineer its STEP is picked for each: one scan a press.
  await bridge.scan('made', { details: { purpose: 'inspect' }, keep: true })
  assert.equal(waiting().keep, null)
  assert.throws(() => bridge.keep('made'), (e) => e.status === 409)
})

test('scans made before, each taken as a part of its own, one behind the other', async () => {
  const { bridge, made, said, add } = madeBridge()
  add('p1', ['cloud1.ply'])
  add('p2', ['cloud2.ply'], 'Bad')
  add('p3', ['cloud3.ply'])
  const each = ['1', '2', '3'].map((n) => ({ project: `p${n}`, rel: `cloud${n}.ply` }))
  assert.throws(() => bridge.takeEach('made', { each: [...each, { project: 'p9', rel: 'x' }], purpose: 'cad' }), (e) => e.status === 404)
  assert.throws(() => bridge.takeEach('made', { each: [], purpose: 'cad' }), (e) => e.status === 400)
  assert.throws(() => bridge.takeEach('made', { each, purpose: 'inspect' }), (e) => e.status === 400)
  assert.deepEqual(bridge.takeEach('made', { each, purpose: 'cad' }), { inLine: 3 })
  assert.deepEqual(bridge.status()[0].line, { now: 'p1', next: ['Bad', 'p3'] })
  while (bridge.status()[0].line) await tick()
  assert.deepEqual(made.map((j) => [j.name, j.purpose, j.status]), [['p1 · cloud1.ply', 'cad', 'queued'], ['p3 · cloud3.ply', 'cad', 'queued']])
  const landed = said.filter((m) => m.type === 'scan-landed')
  assert.deepEqual(landed.map((m) => [m.quiet, Boolean(m.job), Boolean(m.error)]), [[true, true, false], [true, false, true], [true, true, false]])
})
