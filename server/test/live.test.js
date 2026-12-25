// SPDX-License-Identifier: AGPL-3.0-only
// Numbers tried live (ROADMAP C3): the session (live.js) — opened once, each
// try from the part as saved, the latest winning, refused with the reason,
// ended when a job takes the engine — and the measure (livemeasure.js): a
// point's signed distance to the part, by the surface that faces its way.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LiveTry } from '../src/live.js'
import { measureLive, measureScan, signedDistance, triangleTree } from '../src/livemeasure.js'
import { brokenBy, brokenWords } from '../src/model.js'
import { JobStore } from '../src/jobs.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-live-'))

/** A box's twelve triangles, wound outward, as a soup. */
function box([x0, y0, z0], [x1, y1, z1]) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
  const f = [[0, 3, 2], [0, 2, 1], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
  return Float32Array.from(f.flatMap((t) => t.flatMap((i) => v[i])))
}

const TREE = { features: [{ id: 1, name: 'Plate', kind: 'extrude', status: 'ok', value: 5, label: 'height', editable: true }, { id: 2, name: 'Gear', kind: 'gear', status: 'ok' }], parameters: [{ id: 7, name: 'z', expression: '20' }] }
const SOLID = { bodies: [{ closed: true, solids: 1 }] }
const EDIT = [{ type: 'parameter', id: 7, expression: '21' }]

/** A session on a made job, its engine and steps standing in; calls kept in order. */
function rig({ status = 'done', busy = () => null, steps = {}, broken = false, result = { tolerance: { T: 0.1 } } } = {}) {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'out'))
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), 'x')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result))
  const calls = []
  const engine = {
    ensurePage: async () => {},
    call: async (tool, args, { signal } = {}) => {
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
      calls.push(tool)
      if (tool === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
      if (tool === 'reverse_body_compare') return { json: { within: 980, read: 1000, rms: 0.04 } }
      if (tool === 'reverse_feature_list') return { json: { features: TREE.features.map((f) => (broken && f.name === 'Gear' ? { ...f, status: 'failed', message: 'It comes to a point.' } : f)) } }
      if (tool === 'reverse_export_stl') fs.writeFileSync(args.path, 'stl')
      return { json: {} }
    },
  }
  const jobs = { get: (id) => (id === 'j1' ? { id, name: 'Part', status } : null), dirOf: () => dir }
  const made = []
  const live = new LiveTry({
    engine,
    jobs,
    busy,
    steps: {
      waitForBodies: async () => SOLID,
      readModel: async () => TREE,
      applyEdits: async (call, plan) => (made.push(plan.params[0]?.expression), [`parameter z = ${plan.params[0]?.expression}`]),
      measure: async ({ dir: d }) => (fs.writeFileSync(path.join(d, 'live-scan.bin'), 's'), fs.writeFileSync(path.join(d, 'live-reference.bin'), 'r'), { measured: 5 }),
      ...steps,
    },
  })
  return { live, calls, made, dir }
}

test('a try shown by its faces gives each the feature that made it, as the part stands in the engine', async () => {
  let given
  const { live, calls } = rig({ steps: { readFaces: async (o) => ((given = o), { faces: 1 }) } })
  const answer = live.engine.call
  live.engine.call = async (tool, args, o) => (await answer(tool, args, o), tool === 'reverse_body_describe' ? { json: { bodies: [{ faceList: [{ index: 0, kind: 'plane', centroid: [0, 0, 1], area: 4, normal: [0, 0, 1], madeBy: { id: 2, name: 'Gear' } }] }] } } : answer(tool, args, o))
  await live.start('j1')
  assert.equal((await live.try('j1', EDIT, 1, { faces: true })).faces, true)
  assert.deepEqual(given.made, [{ index: 0, kind: 'plane', centroid: [0, 0, 1], area: 4, normal: [0, 0, 1], by: 2 }])
  calls.length = 0
  await live.try('j1', EDIT, 2)
  assert.ok(!calls.includes('reverse_body_describe'), 'not asked where the faces are not shown')
})

test('a part is opened once, and each try starts from it as saved', async () => {
  const { live, calls, made, dir } = rig()
  assert.equal(live.state(), null)
  const opened = await live.start('j1')
  assert.deepEqual(opened, { T: 0.1, before: { withinT: 98, rms: 0.04 } })
  assert.deepEqual(live.state(), { job: 'j1', ready: true })
  const a = await live.try('j1', EDIT, 1)
  assert.deepEqual([a.solid, a.after.withinT, a.colours, a.changes], [true, 98, true, ['parameter z = 21']])
  const b = await live.try('j1', [{ type: 'parameter', id: 7, expression: '22' }], 2)
  assert.equal(b.solid, true)
  assert.deepEqual(made, ['21', '22'])
  assert.equal(calls.filter((c) => c === 'project_load').length, 1)
  assert.equal(calls.filter((c) => c === 'history_restore').length, 2)
  assert.ok(!calls.includes('project_save'), 'nothing is kept')
  // Its files, this try's and the one before's, and no others'.
  assert.ok(live.file('j1', 2, 'stl') && live.file('j1', 2, 'scan') && live.file('j1', 2, 'reference') && live.file('j1', 1, 'stl'))
  await live.try('j1', EDIT, 3)
  assert.equal(live.file('j1', 1, 'stl'), null)
  assert.equal(live.file('j2', 3, 'stl'), null)
  assert.equal(live.file('j1', 3, '../../result'), null)
  // Opened again (the page reloaded): the same session, its tries counted from one.
  await live.start('j1')
  assert.equal((await live.try('j1', EDIT, 1)).solid, true)
  assert.equal(calls.filter((c) => c === 'project_load').length, 1)
  assert.equal(await live.stop('other'), false)
  assert.equal(await live.stop('j1'), true)
  assert.equal(live.state(), null)
  assert.ok(!fs.existsSync(path.join(dir, 'live')))
})

test('the latest try wins: one asked for meanwhile makes the earlier fall away', async () => {
  let open
  const gate = new Promise((r) => (open = r))
  let n = 0
  const { live, made, calls } = rig({ steps: { waitForBodies: async () => (++n === 2 ? (await gate, SOLID) : SOLID) } })
  await live.start('j1')
  const first = live.try('j1', EDIT, 1)
  await new Promise((r) => setTimeout(r, 20))
  const second = live.try('j1', [{ type: 'parameter', id: 7, expression: '22' }], 2)
  const third = live.try('j1', [{ type: 'parameter', id: 7, expression: '23' }], 3)
  open()
  assert.deepEqual(await first, { seq: 1, superseded: true })
  assert.deepEqual(await second, { seq: 2, superseded: true })
  assert.equal((await third).solid, true)
  assert.deepEqual(made, ['21', '23'], 'the one in between is never made')
  assert.equal(calls.filter((c) => c === 'reverse_export_stl').length, 1)
})

test('a change refused, breaking a feature or leaving no solid says so, and the session goes on', async () => {
  const refuses = rig({ steps: { applyEdits: async () => { throw new Error('z: there is no parameter “abc”.') } } })
  await refuses.live.start('j1')
  assert.deepEqual(await refuses.live.try('j1', EDIT, 1), { seq: 1, error: 'z: there is no parameter “abc”.' })
  assert.deepEqual((await refuses.live.try('j1', [], 2)).error, 'No changes to make.')
  assert.deepEqual(refuses.live.state(), { job: 'j1', ready: true })
  const breaks = rig({ broken: true })
  await breaks.live.start('j1')
  assert.deepEqual(await breaks.live.try('j1', EDIT, 1), { seq: 1, error: 'Gear (It comes to a point.)' })
  assert.ok(!breaks.calls.includes('reverse_export_stl'), 'a part without its gear is not shown')
  let n = 0
  const none = rig({ steps: { waitForBodies: async () => { if (++n > 1) throw Object.assign(new Error('none'), { code: 'no_solid' }); return SOLID } } })
  await none.live.start('j1')
  const r = await none.live.try('j1', EDIT, 1)
  assert.deepEqual([r.solid, r.after], [false, null])
  // The measure failing costs the colours alone.
  const plain = rig({ steps: { measure: async () => { throw new Error('no readings') } } })
  await plain.live.start('j1')
  const p = await plain.live.try('j1', EDIT, 1)
  assert.deepEqual([p.solid, p.colours], [true, false])
})

test('refused where the engine is wanted, the part is not finished, or is a replacement piece', async () => {
  const code = (c) => (e) => e.code === c
  await assert.rejects(rig({ busy: () => 'A part is being built.' }).live.start('j1'), code('busy'))
  await assert.rejects(rig({ status: 'running' }).live.start('j1'), code('busy'))
  await assert.rejects(rig({ result: { tolerance: { T: 0.1 }, broken: { files: {} } } }).live.start('j1'), code('gone'))
  await assert.rejects(rig().live.start('nope'), code('gone'))
  await assert.rejects(rig().live.try('j1', EDIT, 1), code('ended'))
  // An opening that fails leaves no session.
  const r = rig({ steps: { readModel: async () => { throw new Error('no tree') } } })
  await assert.rejects(r.live.start('j1'), /no tree/)
  assert.equal(r.live.state(), null)
})

test('a job that starts takes the engine: the session ends, its try with it', async () => {
  const dir = tmp()
  let go
  const gate = new Promise((r) => (go = r))
  let n = 0
  const { live } = rig({ steps: { waitForBodies: async (call, { signal }) => {
    if (++n === 1) return SOLID
    await gate
    if (signal.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    return SOLID
  } } })
  await live.start('j1')
  const trying = live.try('j1', EDIT, 1)
  let seen = null
  const store = new JobStore({ dir, engine: {}, settings: { get: () => ({}) }, runners: { run: async () => { seen = live.state(); return { status: 'done', warnings: [], tolerance: {} } }, edit: async () => ({}) } })
  store.yieldEngine = () => live.stop()
  const job = store.create({ name: 'x.stl' })
  fs.writeFileSync(store.inputPath(job.id, 'x.stl'), 'solid x')
  store.start(job.id)
  setTimeout(go, 20)
  await assert.rejects(trying, (e) => e.code === 'ended')
  for (let i = 0; i < 100 && store.running; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(seen, null, 'the engine was free when the run began')
  await assert.rejects(live.try('j1', EDIT, 2), (e) => e.code === 'ended')
})

test('the features a change breaks, with the reason', async () => {
  const now = [{ id: 1, name: 'Plate', status: 'ok' }, { id: 2, name: 'Gear', status: 'failed', message: 'It comes to a point.' }, { id: 3, name: 'New', status: 'failed', message: 'x' }]
  const broken = await brokenBy(async () => ({ json: { features: now } }), TREE)
  assert.deepEqual(broken, [{ name: 'Gear', message: 'It comes to a point.' }])
  assert.equal(brokenWords(broken), 'Gear (It comes to a point.)')
  // One that had failed before is not the change's doing.
  assert.deepEqual(await brokenBy(async () => ({ json: { features: now } }), { features: [{ id: 2, status: 'failed' }] }), [])
})

test('the measure: a signed distance, at faces, edges and corners, outside and in; nothing past its reach', () => {
  const tree = triangleTree(box([0, 0, 0], [20, 10, 4]))
  const d = (...p) => signedDistance(tree, ...p)
  assert.ok(Math.abs(d(10, 5, 4.5) - 0.5) < 1e-6)
  assert.ok(Math.abs(d(10, 5, 3.6) + 0.4) < 1e-6)
  assert.ok(Math.abs(d(20.3, 10.4, 2) - 0.5) < 1e-6, 'off an edge')
  assert.ok(Math.abs(d(-0.3, -0.4, -1.2) - 1.3) < 1e-6, 'off a corner')
  assert.ok(Math.abs(d(19.9, 9.8, 2) + 0.1) < 1e-6, 'inside, near an edge')
  assert.ok(Number.isNaN(d(10, 5, 7)))
  assert.ok(Number.isNaN(signedDistance(triangleTree(new Float32Array(0)), 0, 0, 0)))
  // An inner corner: outside the part, in front of both walls.
  const L = triangleTree(Float32Array.from([...box([0, 0, 0], [10, 10, 2]), ...box([0, 0, 2], [2, 10, 10])]))
  assert.ok(Math.abs(signedDistance(L, 2.3, 5, 2.6) - 0.3) < 1e-6)
})

test('the measure: a wall’s front is not read against its back', () => {
  // A wall 0.6 mm thick, the scan of its front 0.5 mm behind it: nearer its back, which faces the other way.
  const wall = box([0, 0, 0], [20, 20, 0.6])
  const { values, feet } = measureScan(Float32Array.from([10, 10, 0.1]), Float32Array.from([0, 0, 1]), wall)
  assert.ok(Math.abs(values[0] + 0.5) < 1e-6, `${values[0]}`)
  assert.deepEqual([...feet].map((v) => Math.round(v * 1000) / 1000), [10, 10, 0.6])
  assert.ok(Math.abs(measureScan(Float32Array.from([10, 10, 0.1]), null, wall).values[0] + 0.1) < 1e-6, 'without normals, the nearest')
  // At an edge either face will do.
  assert.ok(Math.abs(measureScan(Float32Array.from([20.3, 10, 1]), Float32Array.from([0, 0, 1]), wall).values[0] - 0.5) < 1e-6)
})

test('a try’s readings for the 3D view: on the scan’s points, and at their feet on the part', () => {
  const dir = tmp()
  const pts = [[5, 5, 4.2], [10, 5, 3.9], [10, 5, 9]]
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const body = Buffer.alloc(17 * pts.length)
  pts.forEach((p, i) => p.forEach((v, k) => body.writeFloatLE(v, 17 * i + 4 * k)))
  fs.writeFileSync(path.join(dir, 'deviation-scan.ply'), Buffer.concat([Buffer.from(head), body]))
  const soup = box([0, 0, 0], [20, 10, 4])
  const stl = Buffer.alloc(84 + 50 * 12)
  stl.writeUInt32LE(12, 80)
  for (let t = 0; t < 12; t++) for (let k = 0; k < 9; k++) stl.writeFloatLE(soup[9 * t + k], 84 + 50 * t + 12 + 4 * k)
  fs.writeFileSync(path.join(dir, 'part.stl'), stl)
  assert.deepEqual(measureLive({ stl: path.join(dir, 'part.stl'), jobDir: dir, dir }), { readings: 3, measured: 2 })
  const read = (f) => [...new Float32Array(new Uint8Array(fs.readFileSync(path.join(dir, f))).buffer)].map((v) => Math.round(v * 1000) / 1000)
  assert.deepEqual(read('live-scan.bin'), [5, 5, 4.2, 0.2, 10, 5, 3.9, -0.1, 10, 5, 9, NaN])
  assert.deepEqual(read('live-reference.bin'), [5, 5, 4, 0.2, 10, 5, 4, -0.1])
})

test('a try’s faces are read where the page shows the part by them, and a try without them stands', async () => {
  let fail = false
  const readFaces = async ({ file }) => {
    if (fail) throw new Error('no faces')
    fs.writeFileSync(file, 'faces')
    return { faces: 6 }
  }
  const { live, calls } = rig({ steps: { readFaces } })
  await live.start('j1')
  const plain = await live.try('j1', EDIT, 1)
  assert.equal(plain.faces, undefined)
  assert.ok(!calls.includes('reverse_export_step'))
  const with1 = await live.try('j1', EDIT, 2, { faces: true })
  assert.equal(with1.faces, true)
  assert.ok(calls.includes('reverse_export_step'))
  assert.equal(fs.readFileSync(live.file('j1', 2, 'faces'), 'utf8'), 'faces')
  fail = true
  const without = await live.try('j1', EDIT, 3, { faces: true })
  assert.deepEqual([without.solid, without.faces], [true, false])
  await live.stop()
})

test('how near the scan lies as a figure, as the engine has it: a boss’s side the part has none of is read by the nearest, no further than the report goes', () => {
  const dir = tmp()
  // On a plate 4 mm high: a point on it, one 0.8 up the side of a boss that is not modelled, one 1.5 up it, one far off.
  const pts = [[5, 5, 4.05, 0, 0, 1], [10, 5, 4.8, 1, 0, 0], [10, 5, 5.5, 1, 0, 0], [10, 5, 9, 0, 0, 1]]
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((k) => `property float ${k}\n`).join('')}end_header\n`
  fs.writeFileSync(path.join(dir, 'cloud.ply'), Buffer.concat([Buffer.from(head), Buffer.from(Float32Array.from(pts.flat()).buffer)]))
  const soup = box([0, 0, 0], [40, 10, 4])
  const stl = Buffer.alloc(84 + 50 * 12)
  stl.writeUInt32LE(12, 80)
  for (let t = 0; t < 12; t++) for (let k = 0; k < 9; k++) stl.writeFloatLE(soup[9 * t + k], 84 + 50 * t + 12 + 4 * k)
  fs.writeFileSync(path.join(dir, 'part.stl'), stl)
  const { fit } = measureLive({ stl: path.join(dir, 'part.stl'), jobDir: dir, dir, points: path.join(dir, 'cloud.ply'), T: 0.1 })
  assert.equal(fit.withinT, 25)
  assert.ok(Math.abs(fit.rms - Math.sqrt((0.05 ** 2 + 0.8 ** 2) / 2)) < 1e-4, `${fit.rms}`)
})
