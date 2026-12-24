// SPDX-License-Identifier: AGPL-3.0-only
// A change to a cleanup's mesh plays only what is new (src/cloud/meshplayed.js, STUDIO.md W76), on a stand-in engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addStep, meshSettings, readState, redo, undo, writeState } from '../src/cloud/clean.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { buildMesh } from '../src/cloud/meshing.js'
import { keepPlayed, playedKeys, playedMesh } from '../src/cloud/meshplayed.js'
import { stlPositions } from '../src/cloud/triangles.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { cleanableFiles } from '../src/jobs.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-played-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** Every edit moves the mesh's first corner by a hundredth and is told in calls: what was played can be read off the file. */
function fakeEngine({ refuse = null, apart = 0 } = {}) {
  const calls = []
  let mesh = null
  return {
    calls,
    started: 0,
    async ensurePage() {
      this.started++
    },
    async call(tool, args) {
      calls.push(tool)
      if (tool === refuse) throw new Error('invalid_state: not now')
      if (tool === 'scan_open') mesh = fs.readFileSync(args.path)
      if (['mesh_repair', 'mesh_reduce', 'mesh_flip_normals', 'mesh_offset'].includes(tool)) mesh.writeFloatLE(mesh.readFloatLE(96) + 0.01, 96)
      if (tool === 'mesh_export' || tool === 'export_stl') fs.writeFileSync(args.path, mesh)
      // apart: corners at one place it holds apart, which its file joins.
      if (tool === 'mesh_inspect') return { json: { triangles: mesh.readUInt32LE(80), vertices: pickMesh(stlPositions(mesh)).corners.count + apart, open: 2 } }
      if (tool === 'mesh_fill_holes_preview') return { json: { list: [{ number: 1, across: 22, perimeter: 70, centre: [10, 7, 0], fill: false }] } }
      if (tool === 'mesh_doctor') return { json: { faults: 0 } }
      return { json: { report: {} } }
    },
  }
}
const EDITS = ['mesh_repair', 'mesh_flip_normals', 'mesh_offset']
const edits = (e) => e.calls.filter((c) => EDITS.includes(c))

async function cleanup(name) {
  const dir = path.join(tmp, name)
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.8, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = meshSettings(readState(dir), { method: 'open', wanted: true })
  const add = (op, params = {}) => (s = addStep(s, { op, params, list: 'mesh' }).state)
  const make = async (engine = fakeEngine(), opts = {}) => {
    const log = []
    const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.8 }, log: (l) => log.push(l), ...opts })
    s = { ...s, mesh: { ...s.mesh, raw: r.raw, current: r.current } }
    writeState(dir, s)
    return { engine, log, current: r.current, stl: fs.readFileSync(path.join(dir, 'out', 'block_clean_mesh.stl')) }
  }
  return { dir, add, make, change: (fn) => (s = fn(s)), state: () => s }
}

test('a step more plays that step alone; Undo and Redo play none and ask the engine nothing', async () => {
  const c = await cleanup('strokes')
  c.add('repair')
  c.add('leave', { centre: [10, 7, 0], across: 22, perimeter: 70 })
  const first = await c.make()
  assert.deepEqual(edits(first.engine), ['mesh_repair'])
  c.add('flip')
  const second = await c.make()
  assert.deepEqual(edits(second.engine), ['mesh_flip_normals'])
  assert.match(second.log.join('\n'), /The mesh as its first 1 step left it before: not played again/)
  assert.deepEqual(second.current.steps.map((x) => x.id), c.state().mesh.steps.map((x) => x.id), 'each step has what it did')
  assert.ok(Math.abs(second.stl.readFloatLE(96) - first.stl.readFloatLE(96) - 0.01) < 1e-4, 'made on the mesh as it stood')

  c.change(undo)
  const back = await c.make()
  assert.deepEqual([back.engine.started, back.engine.calls], [0, []])
  assert.deepEqual(back.stl, first.stl)
  const same = ({ at: _at, ms: _ms, ...x }) => x
  assert.deepEqual(same(back.current), same(first.current), 'all that is said of it as before')
  assert.ok(fs.existsSync(path.join(c.dir, 'clean', 'mesh-madeup.bin')))
  c.change(redo)
  const again = await c.make()
  assert.deepEqual([again.engine.calls, again.stl.equals(second.stl)], [[], true])
})

test('what the mesh is made from changed, or a step before the last: played from there on', async () => {
  const c = await cleanup('changed')
  c.add('repair')
  c.add('flip')
  await c.make()
  // The first step's numbers changed: nothing kept has it.
  c.change((s) => ({ ...s, mesh: { ...s.mesh, steps: s.mesh.steps.map((x, i) => (i ? x : { ...x, params: { ...x.params, pieceSize: 5 } })) } }))
  assert.deepEqual(edits((await c.make()).engine), ['mesh_repair', 'mesh_flip_normals'])
  // How the mesh is made changed.
  c.change((s) => meshSettings(s, { quality: 'fine' }))
  assert.deepEqual(edits((await c.make()).engine), ['mesh_repair', 'mesh_flip_normals'])
  // The app updated: what a step does may be another.
  assert.notDeepEqual(playedKeys(['a'], [1]), playedKeys(['b'], [1]))
})

test('a mesh its file does not give back the same is gone on from only by a step that opens the file', async () => {
  const c = await cleanup('apart')
  const engine = () => fakeEngine({ apart: 2 })
  c.add('repair')
  await c.make(engine())
  c.add('delete', { selection: { kind: 'sphere', centre: [0, 0, 0], radius: 2 } })
  const cut = await c.make(engine())
  assert.deepEqual(edits(cut.engine), [])
  assert.ok(cut.current.steps[1].did.removed > 0)
  // What was taken off left a file, and that is the mesh the engine has: any step goes on from it.
  c.add('flip')
  assert.deepEqual(edits((await c.make(engine())).engine), ['mesh_flip_normals'])
  // The flip's own is not.
  c.add('clearance', { distance: 0.1 })
  assert.deepEqual(edits((await c.make(engine())).engine), ['mesh_flip_normals', 'mesh_offset'])
  c.change(undo)
  assert.deepEqual((await c.make(engine())).engine.calls, [], 'but Undo goes back to it as it was')
})

test('a step the engine refused is asked of it again; a copy at another scale still has the engine', async () => {
  const c = await cleanup('refused')
  c.add('repair')
  c.add('flip')
  const no = await c.make(fakeEngine({ refuse: 'mesh_flip_normals' }))
  assert.match(no.current.steps[1].error, /not now/)
  const yes = await c.make()
  assert.deepEqual(edits(yes.engine), ['mesh_repair', 'mesh_flip_normals'])
  assert.ok(!yes.current.steps[1].error)
  c.add('scaled', { factor: 0.5 })
  const scaled = await c.make()
  assert.equal(scaled.engine.started, 1)
  assert.deepEqual(edits(scaled.engine), [])
  assert.ok(scaled.engine.calls.includes('mesh_smart_scale'))
})

test('the mesh written over by hand in out/ is not gone on from, and the file kept is not written over by the next', async () => {
  const c = await cleanup('hands')
  c.add('repair')
  const first = await c.make()
  const kept = () => fs.readdirSync(path.join(c.dir, 'clean')).filter((f) => /^mesh-played-.*stl$/.test(f))
  assert.equal(kept().length, 1)
  c.add('flip')
  await c.make()
  assert.equal(kept().length, 2)
  c.change(undo)
  assert.deepEqual((await c.make()).stl, first.stl, 'the first is as it was, the second written since')
  fs.writeFileSync(path.join(c.dir, 'out', 'block_clean_mesh.stl'), 'mine')
  const after = await c.make()
  assert.deepEqual(after.stl, first.stl)
  assert.equal(cleanableFiles(c.dir, { checkpoints: true }).filter((f) => /^clean\/mesh-played/.test(f)).length, 5, 'taken with a part\'s old working files')
})

test('the oldest are let go: four at most, those before the latest while they take little room', () => {
  const dir = path.join(tmp, 'room')
  fs.mkdirSync(dir)
  const keys = playedKeys('mesh', [1, 2, 3, 4, 5])
  const stl = path.join(dir, 'x.stl')
  for (const [i, key] of keys.entries()) {
    fs.rmSync(stl, { force: true })
    fs.writeFileSync(stl, `mesh ${i}`)
    keepPlayed(dir, { key, stl, marks: Buffer.from([i]), record: { n: i } })
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /^mesh-played-/.test(f)).length, 8)
  const last = playedMesh(dir, keys)
  assert.deepEqual([last.at, last.record.n, [...last.marks], fs.readFileSync(last.file, 'utf8')], [5, 5, [5], 'mesh 5'])
  assert.equal(playedMesh(dir, keys.slice(0, 3)).at, 2)
  assert.equal(playedMesh(dir, keys.slice(0, 2)), null, 'let go')
})

test('a face laid flat (CLEANUP.md K92): on the mesh as the steps before left it, how far it moved said; refused, the rest stands', async () => {
  const c = await cleanup('onto')
  await c.make()
  c.add('flip')
  c.add('onto', { shape: 'plane', selection: { kind: 'box', min: [3, 3, 5], max: [17, 12, 7] } })
  const { current, engine } = await c.make()
  const [, did] = current.steps
  assert.equal(did.error, undefined)
  assert.equal(did.did.shape, 'plane')
  assert.ok(did.did.triangles > 50 && did.did.max > 0 && did.did.max < 0.3, JSON.stringify(did.did))
  assert.ok(engine.calls.lastIndexOf('scan_open') > engine.calls.lastIndexOf('mesh_flip_normals'), 'the mesh laid flat opened as the mesh')
  // A box about a whole end of the block has faces that look every way.
  c.add('onto', { shape: 'plane', selection: { kind: 'box', min: [-1, -1, -1], max: [21, 16, 7] } })
  const next = await c.make()
  assert.match(next.current.steps[2].error, /no one flat face/)
  assert.deepEqual(next.current.steps[1].did, did.did)
})
