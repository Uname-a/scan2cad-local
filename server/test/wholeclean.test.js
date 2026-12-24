// SPDX-License-Identifier: AGPL-3.0-only
// One press from a raw capture to its STEP (CLEANUP.md K80,
// cloud/wholeclean.js): which scans get the whole one click, the cleanup kept
// and taken as it is by a run again, the part that waits where it is unsure,
// and the cleanup opened, changed and sent back to the same part. The engine
// is a stand-in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { CleanJobs } from '../src/cloud/cleanjobs.js'
import { readState } from '../src/cloud/clean.js'
import { WHOLE_DIR, changedByHand, cleanWhole, describeWhole, rawWhy, readWhole, scannersCloud, wholeDir } from '../src/cloud/wholeclean.js'
import { JobStore, cleanableFiles } from '../src/jobs.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-wholeclean-'))
const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
const settings = { get: () => ({ cleaning: { beforeRuns: true } }) }

/** A stand-in engine: answers as Banana Scan does for a cleanup's mesh, and writes the files asked. */
function fakeEngine() {
  let opened = null
  const e = {
    opens: 0,
    ensurePage: async () => {},
    async call(tool, args) {
      if (tool === 'scan_open') {
        opened = args.path
        e.opens++
      }
      if (tool === 'mesh_inspect') return { json: { triangles: 1000, vertices: 500, open: 2 } }
      if (tool === 'mesh_fill_holes_preview') return { json: { rims: 0, list: [] } }
      if (tool === 'mesh_doctor') return { json: { faults: 0 } }
      if (tool === 'mesh_export' || tool === 'export_stl') fs.copyFileSync(opened, args.path)
      return { json: { report: {} } }
    },
  }
  return e
}

/** A job's folder with one cloud in it. */
function folder(name, cloud) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  const file = path.join(dir, 'input', 'plate.ply')
  writeCloudPly(file, cloud, { withNormals: true })
  return { dir, file }
}

const onTable = (seed) => rawCloud(plate, { spacing: 0.6, seed, table: 'table' })

/** The plate on its table with a block a quarter its size beside it: kept, and said unsure. */
function unsureScene() {
  const a = onTable(32)
  const b = rawCloud(box([63, 5, 0], [75, 35, 10]), { spacing: 0.6, seed: 33, table: null })
  const cat = (k) => Float32Array.from([...a[k].subarray(0, a.count * 3), ...b[k].subarray(0, b.count * 3)])
  return { positions: cat('positions'), normals: cat('normals'), count: a.count + b.count }
}

async function settle(s) {
  for (let i = 0; i < 4000 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 25))
}

test('which scans are raw captures: a table, marker blocks, a clamp, pieces apart; not a mesh’s own loose pieces, nor dots', () => {
  const on = (steps, more = {}) => ({ steps, ...more })
  assert.match(rawWhy(on([{ op: 'base', params: {} }])), /table/)
  assert.match(rawWhy(on([], { markerPieces: 3 })), /marker blocks/)
  assert.match(rawWhy(on([{ op: 'delete', params: { fixture: true } }])), /clamp/)
  assert.match(rawWhy(on([{ op: 'isolate', params: { remove: [[0, 0, 0]] } }])), /apart/)
  assert.equal(rawWhy(on([{ op: 'isolate', params: { remove: [[0, 0, 0]] } }]), { mesh: true }), null)
  assert.equal(rawWhy(on([], { markerPieces: 3 }), { mesh: true }), null)
  assert.equal(rawWhy(on([{ op: 'isolate', params: {} }, { op: 'markers', params: {} }, { op: 'strays', params: {} }, { op: 'overlap', params: {} }])), null)
  assert.equal(rawWhy(null), null)
})

test('a cloud on its table is cleaned whole, once; a clean one is left to the light cleaning, and is not asked again', async () => {
  const { dir, file } = folder('table', onTable(5))
  const engine = fakeEngine()
  const lines = []
  const ctx = { engine, settings, log: (l) => lines.push(l) }
  const r = await cleanWhole({ job: { id: 'a', dir, name: 'plate' }, files: [file] }, ctx)
  assert.equal(r.whole, true, r.why ?? lines.join('\n'))
  assert.equal(r.by, 'app')
  assert.ok(fs.existsSync(r.file) && /\.stl$/i.test(r.file))
  assert.ok(fs.existsSync(r.cloud), 'the points it left, for how sure they are')
  assert.ok(r.summary.steps.some((s) => s.op === 'base' && s.removed > 0))
  assert.ok(r.summary.kept < r.summary.points)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'input')), ['plate.ply'], 'the scan as given')
  assert.equal(readState(wholeDir(dir)).mesh.method, 'open', 'nothing drawn across what was not scanned')
  const told = describeWhole(r.summary, r.by)
  assert.match(told.step, /^cleaned the scan whole first \(the table it stood on is in it\): .* points taken away/)
  // A run again takes it as it stands.
  const opens = engine.opens
  const again = await cleanWhole({ job: { id: 'a', dir, name: 'plate' }, files: [file] }, ctx)
  assert.equal(again.whole, true)
  assert.equal(again.at, r.at)
  assert.equal(engine.opens, opens)
  // Another scan in its place: cleaned afresh.
  writeCloudPly(file, rawCloud(plate, { spacing: 0.6, seed: 6, table: null }), { withNormals: true })
  const clean = await cleanWhole({ job: { id: 'a', dir, name: 'plate' }, files: [file] }, ctx)
  assert.equal(clean.whole, false)
  assert.equal(clean.why, 'not a raw capture')
  assert.deepEqual(fs.readdirSync(wholeDir(dir)).sort(), ['job.json', 'whole.json'], 'no copy of the scan left')
  assert.equal((await cleanWhole({ job: { id: 'a', dir, name: 'plate' }, files: [file] }, ctx)).why, 'not a raw capture')
})

test('a point cloud as its scanner’s program wrote it is a raw capture, whatever stands round it; another program’s is not told so', async () => {
  const { dir, file } = folder('revo', rawCloud(plate, { spacing: 0.6, seed: 6, table: null }))
  assert.equal(scannersCloud(file), false)
  const b = fs.readFileSync(file)
  const at = b.indexOf('element vertex')
  fs.writeFileSync(file, Buffer.concat([b.subarray(0, at), Buffer.from('comment created by revopoint 3D\n'), b.subarray(at)]))
  assert.equal(scannersCloud(file), true)
  const r = await cleanWhole({ job: { id: 'r', dir, name: 'plate' }, files: [file] }, { engine: fakeEngine(), settings, log: () => {} })
  assert.equal(r.whole, true, r.why)
  assert.match(r.summary.why, /as its scanner’s program wrote them/)
  // Its mesh, which that program made after the person had cleaned it, is not.
  const mesh = path.join(tmp, 'mesh.ply')
  fs.writeFileSync(mesh, 'ply\nformat ascii 1.0\ncomment created by revopoint 3D\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n')
  assert.equal(scannersCloud(mesh), false)
})

/** A queue whose runs clean as pipeline.js runJob does, with a part in it whose cleanup is unsure of a block; used: what each run was handed. */
function waiting(folderName, engine, used) {
  const s = new JobStore({
    dir: path.join(tmp, folderName),
    engine,
    settings,
    runners: {
      // As pipeline.js runJob does with what it is handed.
      run: async (spec, ctx) => {
        const input = path.join(spec.dir, 'input')
        const w = await cleanWhole({ job: spec, files: fs.readdirSync(input).map((f) => path.join(input, f)) }, ctx)
        used.push(w)
        const result = { whole: { ...w.summary, by: w.by, at: w.at }, warnings: [] }
        const waits = w.by === 'app' && w.summary.unsure.length > 0 && spec.cleanConfirmed !== w.at
        Object.assign(result, waits ? { status: 'waiting', waitFor: 'cleaned' } : { status: 'not_done', finished: new Date().toISOString(), review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'profile' })
        fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(result))
        return result
      },
      edit: async () => ({}),
    },
  })
  const part = s.create({ name: 'plate.ply' })
  writeCloudPly(s.inputPath(part.id, 'plate.ply'), unsureScene(), { withNormals: true })
  s.start(part.id)
  return { s, part, cleaning: new CleanJobs(s) }
}

test('a part whose cleanup is unsure waits, goes on as it is, and is built again from the cleanup changed by hand', async () => {
  const engine = fakeEngine()
  const used = []
  const { s, part, cleaning } = waiting('jobs', engine, used)
  await settle(s)
  assert.equal(s.get(part.id).status, 'waiting', s.get(part.id).error ?? '')
  assert.equal(s.summary(s.get(part.id)).waitFor, 'cleaned')
  assert.ok(used[0].summary.unsure.some((u) => u.why === 'apart' && u.words))
  // Gone on with as it is: the same cleanup, not made again.
  s.setAxes(part.id, { up: '+z', x: '+x' })
  await settle(s)
  assert.equal(s.get(part.id).status, 'not_done')
  assert.equal(s.summary(s.get(part.id)).waitFor, null)
  assert.equal(used[1].at, used[0].at)
  // Opened: a cleanup of its own, as it stood; opened again, the same one.
  const open = cleaning.openFor(part.id)
  assert.equal(open.purpose, 'clean')
  assert.equal(open.cleanOf, part.id)
  await settle(s)
  assert.equal(s.get(open.id).status, 'done', s.get(open.id).error ?? '')
  assert.equal(cleaning.openFor(part.id).id, open.id)
  const before = cleaning.view(open.id)
  assert.ok(before.ready)
  assert.equal(before.current.count, used[0].summary.kept)
  // Changed: the block beside the part taken too. Until the mesh is made again it is not sent.
  await cleaning.addStep(open.id, { op: 'delete', params: { selection: { kind: 'box', min: [61, -50, -50], max: [200, 100, 100] } }, by: 'person' })
  await assert.rejects(cleaning.modelIt(open.id), (e) => e.status === 409 && /make it again/.test(e.message))
  await cleaning.remesh(open.id)
  await settle(s)
  assert.equal(s.get(open.id).status, 'done', s.get(open.id).error ?? '')
  const parts = s.list().length
  const sent = await cleaning.modelIt(open.id, { purpose: 'cad' })
  assert.equal(sent.id, part.id, 'the same part, not a new one')
  await settle(s)
  assert.equal(s.list().length, parts)
  assert.equal(s.get(part.id).status, 'not_done', 'a cleanup of the person’s own is not asked about')
  assert.equal(s.get(part.id).versions, 1, 'the part before kept')
  const last = used.at(-1)
  assert.equal(last.by, 'person')
  assert.ok(last.summary.kept < used[0].summary.kept)
  assert.equal(changedByHand(s.dirOf(part.id)), true)
  assert.equal(cleaning.openFor(part.id).id, open.id, 'its door leads back to the same cleanup')
  // Opened, its scan was not read again: a copied file's time differs in its last digits.
  assert.ok(!fs.readFileSync(path.join(s.dirOf(open.id), 'log.jsonl'), 'utf8').includes('▸ scans'))
  // Built with another model: the cleanup as the person left it goes along.
  const again = s.runAgain(part.id, { provider: 'none' })
  await settle(s)
  assert.equal(s.get(again.id).status, 'not_done')
  assert.equal(used.at(-1).by, 'person')
  assert.equal(used.at(-1).at, last.at)
  // Old parts’ clean-up: made again by a run, so it goes with the checkpoints; changed by hand, only with the scans.
  assert.ok(!cleanableFiles(s.dirOf(part.id), { checkpoints: true }).includes(WHOLE_DIR))
  assert.ok(cleanableFiles(s.dirOf(part.id), { inputs: true }).includes(WHOLE_DIR))
  // A part with none has nothing to open, and no empty cleanup is left behind.
  const plain = s.create({ name: 'x.stl' })
  const n = s.list().length
  assert.throws(() => cleaning.openFor(plain.id), (e) => e.status === 409 && /no cleanup to open/.test(e.message))
  assert.equal(s.list().length, n)
  assert.equal(readWhole(s.dirOf(plain.id)), null)
})

test('what a waiting part is unsure of is answered in its cleanup, and with the last answer the part goes on: its mesh made again only where the answer changed it', async () => {
  for (const [is, folderName] of [['take', 'answered'], ['keep', 'kept'], ['take', 'byhand']]) {
    const engine = fakeEngine()
    const used = []
    const { s, part, cleaning } = waiting(folderName, engine, used)
    await settle(s)
    assert.equal(s.get(part.id).status, 'waiting', s.get(part.id).error ?? '')
    const open = cleaning.openFor(part.id)
    await settle(s)
    const asked = cleaning.findings(open.id).filter((f) => !f.answered)
    assert.deepEqual(asked.map((f) => f.why), used[0].summary.unsure.map((u) => u.why), 'the same places, as questions')
    const opens = engine.opens
    let v
    for (const f of asked) {
      assert.equal(s.get(part.id).status, 'waiting', 'until every one is answered')
      // byhand: as where no answer does it, the block selected and deleted by the person.
      v = folderName === 'byhand' ? await cleaning.addStep(open.id, { op: 'delete', params: { selection: { kind: 'box', min: [61.5, 0, -20], max: [80, 40, 30] } } }) : await cleaning.answer(open.id, f.id, is)
      if (v.sentTo) break
    }
    assert.equal(v.sentTo, part.id)
    await settle(s)
    assert.equal(s.get(part.id).status, 'not_done', s.get(part.id).error ?? '')
    const last = used.at(-1)
    assert.equal(last.by, 'person')
    assert.deepEqual(last.summary.unsure, [])
    assert.deepEqual(last.summary.settled.map((u) => u.answered), asked.map(() => is))
    assert.equal(readState(wholeDir(s.dirOf(part.id))).mesh.stale, false)
    if (is === 'take') {
      assert.ok(last.summary.kept < used[0].summary.kept, 'the block is gone')
      assert.ok(engine.opens > opens, 'the mesh made again')
      assert.match(describeWhole(last.summary, last.by).note, /answered: .*: taken away/)
    } else {
      assert.equal(last.summary.kept, used[0].summary.kept)
      assert.equal(engine.opens, opens, 'the mesh as it was')
    }
    // The cleanup is the part's own still. Another answer now is a change like any other: the part, built, waits for nothing.
    assert.equal(cleaning.openFor(part.id).id, open.id)
    const again = await cleaning.answer(open.id, asked[0].id, is === 'take' ? 'keep' : 'take')
    assert.equal(again.sentTo, undefined)
    assert.equal(s.get(part.id).status, 'not_done')
  }
})
