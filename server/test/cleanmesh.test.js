// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan", phase 2 (CLEANUP.md K15–K23): the mesh's steps and their
// calls to the engine, the list kept with the cloud's under one undo, the
// files written in each format and read back, and a whole run — scans, steps,
// mesh, its steps, its read-back — against a stand-in engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MESH_OPS, checkMeshStep } from '../src/cloud/meshops.js'
import { addStep, meshSettings, readState, redo, saveList, undo, useList, writeState } from '../src/cloud/clean.js'
import { writeCloudAs, writeMeshAs, indexedMesh, stlMeasures } from '../src/cloud/files.js'
import { buildMesh, lostWords, madeUpFile, notASurface, startEngine } from '../src/cloud/meshing.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { readPointCloud } from '../src/pointcloud.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, sampleSurface } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanmesh-'))

/** A binary STL of a cube, 10 mm. */
function cubeStl(file) {
  const v = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]]
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
  const buf = Buffer.alloc(84 + f.length * 50)
  buf.writeUInt32LE(f.length, 80)
  f.forEach((t, i) => t.forEach((k, c) => v[k].forEach((x, a) => buf.writeFloatLE(x, 84 + i * 50 + 12 + c * 12 + a * 4))))
  fs.writeFileSync(file, buf)
}

/** A stand-in engine: answers as Banana Scan does, writes the files asked, and keeps every call. */
function fakeEngine({ triangles = 1000, rims = [], doctor = null } = {}) {
  const calls = []
  let opened = null
  return {
    calls,
    ensurePage: async () => {},
    async call(tool, args) {
      calls.push([tool, args])
      if (tool === 'scan_open') opened = args.path
      if (tool === 'mesh_inspect') return { json: { triangles, vertices: triangles / 2, open: rims.length ? 2 : 0 } }
      if (tool === 'mesh_fill_holes_preview') return { json: { rims: rims.length, list: rims } }
      if (tool === 'mesh_doctor') return { json: doctor ?? { faults: 0 } }
      if (tool === 'mesh_repair') return { json: { report: { before: { nonManifoldEdges: 4, smallPieces: 1 }, after: { nonManifoldEdges: 1 }, unfilled: 0 } } }
      if (tool === 'mesh_export' || tool === 'export_stl') fs.copyFileSync(opened, args.path)
      return { json: { report: {} } }
    },
  }
}

test('mesh steps: their numbers checked, every size given to the engine', async () => {
  assert.deepEqual(checkMeshStep('fillHoles', {}), { size: 8, perimeter: null, patch: 'tangent', holes: null, at: null, kind: null, bores: false, note: null })
  assert.equal(checkMeshStep('fillHoles', { perimeter: 30 }).size, null)
  assert.throws(() => checkMeshStep('fillHoles', { perimeter: 30, holes: [1] }), /one of them/)
  assert.throws(() => checkMeshStep('fillHoles', { holes: [1], at: [0, 0, 0] }), /not both/)
  assert.throws(() => checkMeshStep('fillHoles', { patch: 'wavy' }), /tangent/)
  assert.throws(() => checkMeshStep('repair', { kinds: ['everything'] }), /Kinds/)
  assert.throws(() => checkMeshStep('cut', { plane: 'AB' }), /Plane/)
  assert.throws(() => checkMeshStep('bridge', { from: [0, 0] }), /From/)
  assert.throws(() => checkMeshStep('melt', {}), /Not an operation/)
  assert.equal(checkMeshStep('simplify', {}).ratio, 0.5)
  assert.equal(checkMeshStep('simplify', { triangles: 1000 }).ratio, null)
  // What each calls, on a stand-in engine.
  const e = fakeEngine()
  const ctx = { call: (t, a) => e.call(t, a), mesh: { spacing: 0.3, triangles: 10000 } }
  await MESH_OPS.fillHoles.apply(ctx, checkMeshStep('fillHoles', { holes: [3, 4] }))
  await MESH_OPS.smooth.apply(ctx, checkMeshStep('smooth', { spheres: [{ centre: [1, 2, 3], radius: 2 }] }))
  await MESH_OPS.simplify.apply(ctx, checkMeshStep('simplify', { ratio: 0.4 }))
  const r = await MESH_OPS.repair.apply(ctx, checkMeshStep('repair', {}))
  await MESH_OPS.cut.apply(ctx, checkMeshStep('cut', { plane: 'XY', offset: 2 }))
  assert.deepEqual(e.calls[0], ['mesh_fill_holes', { patch: 'tangent', holes: [3, 4] }])
  assert.deepEqual(e.calls[1], ['mesh_smooth', { size: 1.8, limit: 0.05, keepEdges: true, region: { sphere: { center: [1, 2, 3], radius: 2 } } }])
  assert.deepEqual(e.calls[2], ['mesh_reduce', { tolerance: 0.05, maxTriangles: 6000 }])
  assert.equal(e.calls[3][0], 'mesh_apply_reduced')
  assert.deepEqual(e.calls[4], ['mesh_repair', { holePerimeter: 10, pieceSize: 3, patch: 'tangent' }])
  assert.deepEqual(r, { before: 5, after: 1, unfilled: 0 })
  assert.deepEqual(e.calls[5], ['mesh_cut', { plane: 'XY', offset: 2, keep: 'plus', cap: true }])
  // A fill with nothing to fill is no failure.
  const none = { call: async () => Promise.reject(new Error('failed: No hole in the scan is smaller than that.')), mesh: {} }
  assert.deepEqual(await MESH_OPS.fillHoles.apply(none, checkMeshStep('fillHoles', {})), { filled: 0, keptOpen: [] })
})

test('the mesh list beside the cloud list: one undo for either, settings checked, kept lists hold both', () => {
  const dir = path.join(tmp, 'state')
  let s = readState(dir)
  assert.equal(s.mesh.method, 'closed')
  s = addStep(s, { op: 'strays', params: {} }).state
  s = addStep(s, { op: 'repair', params: {}, list: 'mesh' }).state
  assert.equal(s.steps.length, 1)
  assert.equal(s.mesh.steps.length, 1)
  s = undo(s)
  assert.equal(s.mesh.steps.length, 0, 'the mesh step undone')
  assert.equal(s.steps.length, 1, 'the cloud step left')
  s = redo(s)
  assert.equal(s.mesh.steps.length, 1)
  // An undo kept before phase 2 held the cloud's list alone: read still.
  const old = undo({ ...s, undo: [[]] })
  assert.equal(old.steps.length, 0)
  assert.equal(old.mesh.steps.length, 1)
  assert.throws(() => meshSettings(s, { method: 'spiky' }), /closed, open, or as scanned/)
  assert.throws(() => meshSettings(s, { formats: ['dwg'] }), /Mesh formats/)
  const m = meshSettings(s, { formats: ['obj'], cloudFormats: ['pcd'], wanted: true })
  assert.deepEqual(m.mesh.formats, ['stl', 'obj'])
  assert.deepEqual(m.mesh.cloudFormats, ['ply', 'pcd'])
  const kept = saveList(m, 'both')
  const back = useList({ ...kept, steps: [], mesh: { ...kept.mesh, steps: [] } }, 'both')
  assert.equal(back.steps.length, 1)
  assert.equal(back.mesh.steps.length, 1)
  writeState(dir, back)
  assert.equal(readState(dir).mesh.wanted, true)
})

test('the cloud written as XYZ, ASC, PTS and PCD, each read back the same by the app’s own readers', () => {
  const n = 500
  const c = { count: n, positions: Float32Array.from({ length: n * 3 }, (_, i) => (i % 97) * 0.25), colors: Uint8Array.from({ length: n * 3 }, (_, i) => (i * 7) % 256), intensity: Float32Array.from({ length: n }, (_, i) => i / 10) }
  for (const format of ['xyz', 'asc', 'pts', 'pcd']) {
    const f = path.join(tmp, `c.${format}`)
    writeCloudAs(f, c, format)
    const r = readPointCloud(f)
    assert.equal(r.count, n, format)
    assert.ok(Math.abs(r.positions[3 * 77 + 1] - c.positions[3 * 77 + 1]) < 1e-5, format)
    assert.deepEqual([...r.colors.subarray(30, 36)], [...c.colors.subarray(30, 36)], format)
    if (format === 'pts') assert.ok(Math.abs(r.intensity[40] - 4) < 1e-6)
  }
  // OBJ as Revo Scan writes a cloud (CLEANUP.md K55): vertices only, each with its colour as 0–1.
  const obj = path.join(tmp, 'c.obj')
  writeCloudAs(obj, c, 'obj')
  const v = fs.readFileSync(obj, 'utf8').split('\n').filter((l) => l.startsWith('v '))
  assert.equal(v.length, n)
  assert.ok(!/^f /m.test(fs.readFileSync(obj, 'utf8')), 'no faces')
  const w = v[77].split(' ').slice(1).map(Number)
  assert.ok(Math.abs(w[1] - c.positions[3 * 77 + 1]) < 1e-5)
  assert.deepEqual(w.slice(3).map((x) => Math.round(x * 255)), [...c.colors.subarray(3 * 77, 3 * 77 + 3)])
})

test('a mesh’s area, the volume it closes and its box, from its STL (CLEANUP.md K73)', () => {
  const f = path.join(tmp, 'cube-measures.stl')
  cubeStl(f)
  const m = stlMeasures(f)
  assert.ok(Math.abs(m.area - 600) < 1e-6, `${m.area}`)
  assert.ok(Math.abs(m.volume - 1000) < 1e-6, `${m.volume}`)
  assert.deepEqual(m.box, { min: [0, 0, 0], max: [10, 10, 10], size: [10, 10, 10] })
})

test('the mesh written as OBJ, PLY and GLB from its STL: corners joined, the same triangles', () => {
  const stl = path.join(tmp, 'cube.stl')
  cubeStl(stl)
  const m = indexedMesh(stl)
  assert.equal(m.count, 8)
  assert.equal(m.triangles.length, 36)
  const obj = path.join(tmp, 'cube.obj')
  assert.deepEqual(writeMeshAs(stl, obj, 'obj'), { vertices: 8, triangles: 12 })
  const text = fs.readFileSync(obj, 'utf8')
  assert.equal(text.match(/^v /gm).length, 8)
  assert.equal(text.match(/^f /gm).length, 12)
  const ply = path.join(tmp, 'cube-mesh.ply')
  writeMeshAs(stl, ply, 'ply')
  assert.match(fs.readFileSync(ply).subarray(0, 200).toString('latin1'), /element face 12/)
  const glb = path.join(tmp, 'cube.glb')
  writeMeshAs(stl, glb, 'glb')
  const g = fs.readFileSync(glb)
  assert.equal(g.readUInt32LE(0), 0x46546c67, 'glTF magic')
  assert.equal(g.readUInt32LE(8), g.length)
  const json = JSON.parse(g.subarray(20, 20 + g.readUInt32LE(12)).toString('utf8'))
  assert.equal(json.accessors[0].count, 8)
  assert.deepEqual(json.accessors[0].max, [10, 10, 10])
})

test('a mesh built on the engine: made open by the normals, its steps played in order, read back, written', async () => {
  const dir = path.join(tmp, 'build')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = readState(dir)
  s = meshSettings(s, { method: 'open', formats: ['obj', '3mf'], wanted: true })
  s = addStep(s, { op: 'repair', params: {}, list: 'mesh' }).state
  s = addStep(s, { op: 'fillHoles', params: { size: 8 }, list: 'mesh' }).state
  writeState(dir, s)
  const engine = fakeEngine({ triangles: 4000, rims: [{ number: 1, across: 22, perimeter: 70, centre: [10, 7, 0], fill: false }], doctor: { faults: 3, nonManifoldEdges: { count: 3 } } })
  const stages = []
  const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.6, holeSize: 8 }, log: () => {}, stage: (x) => stages.push(x) })
  assert.deepEqual(stages, ['mesh', 'mend', 'meshread'])
  assert.equal(r.raw.made, true)
  assert.match(r.raw.how, /open where it was not scanned/)
  const tools = engine.calls.map((c) => c[0])
  // The fill by size looks at the holes first (CLEANUP.md K16): the only one, 22 mm across, is past 8 mm, so none is filled.
  assert.deepEqual(tools.filter((t) => t.startsWith('mesh_') && !['mesh_inspect'].includes(t)), ['mesh_fill_holes_preview', 'mesh_repair', 'mesh_fill_holes_preview', 'mesh_fill_holes_preview', 'mesh_doctor', 'mesh_export'])
  assert.equal(r.current.holes.count, 1)
  assert.equal(r.current.holes.list[0].fill, false, 'a large opening listed, not filled')
  assert.deepEqual(r.current.doctor, { faults: 3, kinds: { nonManifoldEdges: 3 } })
  assert.deepEqual(r.current.files, ['block_clean_mesh.stl', 'block_clean_mesh.obj', 'block_clean_mesh.3mf'])
  for (const f of r.current.files) assert.ok(fs.existsSync(path.join(dir, 'out', f)), f)
  // Its area and box, and no volume: it is open (CLEANUP.md K73).
  assert.ok(r.current.area > 0 && r.current.box.size.every((v) => v > 0), JSON.stringify(r.current.box))
  assert.equal(r.current.volume, null)
  // Asked again with only its steps changed: the mesh from the cloud kept, not made again.
  const again = await buildMesh({ dir, name: 'block', mesh: { ...s.mesh, raw: r.raw, steps: [] }, engine: fakeEngine(), settings: { spacing: 0.6 } })
  assert.equal(again.raw.made, false)
})

test('a closed mesh of a part seen all round: the surface its normals close, mended; the wrap where faults stay', async () => {
  const dir = path.join(tmp, 'closed')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  // Every side scanned, its underside too, with normals out.
  const all = sampleSurface(box([0, 0, 0], [20, 15, 6]), 0.6, 5)
  const count = all.points.length
  writeCloudPly(path.join(dir, 'input', 'block.ply'), { positions: Float32Array.from(all.points.flat()), normals: Float32Array.from(all.normals.flat()), count }, { withNormals: true })
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  const s = meshSettings(readState(dir), { method: 'closed', wanted: true })
  writeState(dir, s)
  // Mesh Doctor finds faults, and none after the repair: kept, the wrap never tried.
  let doctors = 0
  const clean = fakeEngine()
  const call = clean.call
  clean.call = async (tool, args) => (tool === 'mesh_doctor' && doctors++ === 0 ? (clean.calls.push([tool, args]), { json: { faults: 4, nonManifoldEdges: { count: 4 } } }) : call(tool, args))
  const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine: clean, settings: { spacing: 0.6 }, log: () => {} })
  assert.match(r.raw.how, /^closed by its normals, \d+ mm² \([\d.]+ %\) drawn across where it was not scanned, 4 fault\(s\) mended$/)
  // The area drawn across kept as a number, the same as its words, for the report (CLEANUP.md K41).
  assert.equal(typeof r.current.drawnAcross, 'number')
  assert.equal(r.current.drawnAcross, Number(/(\d+) mm²/.exec(r.raw.how)[1]))
  assert.equal(r.raw.drawnAcross, r.current.drawnAcross)
  // Closed: its area, volume and box, near the block's 1,020 mm², 1,800 mm³ and 20 × 15 × 6 (its edges rounded).
  assert.ok(Math.abs(r.current.area - 1020) < 60, `area ${r.current.area}`)
  assert.ok(Math.abs(r.current.volume - 1800) < 120, `volume ${r.current.volume}`)
  assert.ok(r.current.box.size.every((v, a) => Math.abs(v - [20, 15, 6][a]) < 1), JSON.stringify(r.current.box))
  // The made-up triangles marked, a byte each, beside the mesh (CLEANUP.md K48).
  assert.ok(r.current.madeUp && r.current.madeUp.share >= 0 && r.current.madeUp.share <= 1)
  assert.ok(fs.statSync(madeUpFile(dir)).size > 0)
  const tools = clean.calls.map((c) => c[0])
  assert.ok(tools.includes('mesh_repair') && tools.includes('mesh_use_edited'))
  assert.ok(!tools.includes('mesh_wrap'), 'the wrap not tried')
  // Faults left after the repair: the wrap instead.
  const stuck = fakeEngine({ doctor: { faults: 3 } })
  const lines = []
  await buildMesh({ dir, name: 'block', mesh: { ...s.mesh, quality: 'fine' }, engine: stuck, settings: { spacing: 0.6 }, log: (l) => lines.push(l) })
  assert.ok(lines.some((l) => /3 fault\(s\) .* left after mending: wrapped instead/.test(l)), lines.join(String.fromCharCode(10)))
  assert.ok(stuck.calls.some((c) => c[0] === 'mesh_wrap'))
})

test('the engine frozen under a mesh: made again on a fresh one up to three times, the raw mesh kept; a fourth said plainly', async () => {
  const dir = path.join(tmp, 'frozen')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 7, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = meshSettings(readState(dir), { method: 'open', wanted: true })
  s = addStep(s, { op: 'repair', params: {}, list: 'mesh' }).state
  writeState(dir, s)
  // In a call whose refusal costs nothing, in a step of the list, and in the last call of all.
  for (const [tool, times, formats] of [['mesh_doctor', 1, []], ['mesh_repair', 1, []], ['mesh_export', 1, ['3mf']], ['mesh_repair', 3, []], ['mesh_repair', 4, []]]) {
    // Nothing kept of the time before (meshplayed.js): every step is played.
    fs.rmSync(path.join(dir, 'clean', 'mesh-played.json'), { force: true })
    const engine = fakeEngine()
    const { call } = engine
    let left = times
    engine.call = async (name, args) => {
      if (name === tool && (!formats.length || args.format === 'stl') && left-- > 0) throw Object.assign(new Error('gone'), { code: 'page_lost', frozen: true, tool })
      return call(name, args)
    }
    const lines = []
    const made = await buildMesh({ dir, name: 'block', mesh: { ...s.mesh, formats: ['stl', ...formats] }, engine, settings: { spacing: 0.6 }, log: (l) => lines.push(l) }).catch((e) => e)
    assert.ok(lines.includes(`The engine stopped answering during ${tool}. It was closed and is started afresh. The mesh is made again.`), lines.join('\n'))
    assert.equal(lines.filter((l) => /is started afresh\. The mesh is made again/.test(l)).length, Math.min(times, 3))
    if (times > 3) {
      assert.equal(made.message, 'The engine stopped answering a fourth time while the mesh was made, during mesh_repair: it is not made. The cleaned points are kept.')
      continue
    }
    assert.equal(made.raw.made, false, 'the points are not meshed twice')
    assert.ok(made.current.steps.every((x) => !x.error), JSON.stringify(made.current.steps))
    assert.ok(made.current.doctor)
  }
})

test('steps that found nothing to do: the mesh as made is written, there being no edited copy', async () => {
  const dir = path.join(tmp, 'nothing')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 6, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = meshSettings(readState(dir), { method: 'open', wanted: true })
  s = addStep(s, { op: 'repair', params: {}, list: 'mesh' }).state
  writeState(dir, s)
  // As Banana Scan answers: a repair with nothing to mend refused, and so no edited copy to export.
  const engine = fakeEngine()
  const call = engine.call
  engine.call = async (tool, args) => {
    if (tool === 'mesh_repair') throw new Error('invalid_state: Nothing to repair of the kinds named.')
    if (tool === 'mesh_export' && args.part === 'edited') throw new Error('invalid_state: There is no edited copy — the first edit makes one.')
    return call(tool, args)
  }
  const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.6 }, log: () => {} })
  assert.deepEqual(r.current.steps.map((x) => x.did), [{ fixed: 0 }])
  assert.deepEqual(fs.readFileSync(path.join(dir, 'out', 'block_clean_mesh.stl')), fs.readFileSync(path.join(dir, 'clean', 'mesh-raw.stl')))
})

test('a job: the mesh asked for in one click gets the app’s steps and goes in the queue; the cloud changed makes it stale', async () => {
  const dir = path.join(tmp, 'job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.7, seed: 4, table: null, specks: 3 }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  const started = []
  // The queue refuses a cleanup while a change to it is under way, as jobs.js does (K49 C3): the run is started once
  // the change is kept, not from inside it.
  const jobs = {
    get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'block' }),
    dirOf: () => dir,
    log: () => {},
    start(id) {
      if (this.cleanBusy?.(id)) throw Object.assign(new Error('A change to its steps is being played: start it again when that is done.'), { status: 409 })
      started.push(id)
    },
  }
  const clean = new CleanJobs(jobs)
  let v = await clean.meshSettings('j', { wanted: true, defaults: true, fillHolesMm: 6 })
  assert.equal(v.queued, true)
  assert.deepEqual(started, ['j'])
  // Made again as asked, nothing changed: in the queue too.
  assert.equal((await clean.remesh('j')).queued, true)
  assert.deepEqual(started, ['j', 'j'])
  started.length = 1
  assert.deepEqual(v.mesh.steps.map((x) => [x.op, x.by]), [['repair', 'app'], ['fillHoles', 'app']])
  assert.equal(v.mesh.steps[1].params.size, 6)
  // A run's mesh, then a cloud step: stale, and not made again by itself.
  const s = readState(dir)
  writeState(dir, { ...s, mesh: { ...s.mesh, current: { triangles: 10 } } })
  v = await clean.addStep('j', { op: 'isolate', params: {} })
  assert.equal(v.mesh.stale, true)
  assert.deepEqual(started, ['j'])
  // One undo takes both app steps.
  await clean.undo('j')
  v = await clean.undo('j')
  assert.equal(v.mesh.steps.length, 0)
})

test('Send to Scan to CAD (K79): a new part from the mesh, started in the queue; none while the mesh is stale or not made', async () => {
  const dir = path.join(tmp, 'job')
  const made = path.join(tmp, 'made')
  const jobs = {
    get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'block', tolerance: 0.1 }),
    dirOf: () => dir,
    log: () => {},
    create: (spec) => {
      jobs.spec = spec
      fs.mkdirSync(path.join(made, 'input'), { recursive: true })
      return { id: 'n', ...spec }
    },
    inputPath: (id, f) => path.join(made, 'input', f),
    start: (id) => ({ id, status: 'queued' }),
    summary: (j) => j,
  }
  const clean = new CleanJobs(jobs)
  const s = readState(dir)
  const meshed = { triangles: 10, files: ['block_clean_mesh.stl', 'block_clean_mesh.ply'] }
  fs.writeFileSync(path.join(dir, 'out', 'block_clean_mesh.stl'), 'solid m endsolid m')
  // A mesh the points have changed since (a cloud step after it): refused, the cleaned points not sent in its place.
  writeState(dir, { ...s, mesh: { ...s.mesh, stale: true, current: meshed } })
  await assert.rejects(clean.modelIt('j'), (e) => e.status === 409 && /make it again/.test(e.message))
  assert.equal(jobs.spec, undefined)
  // No mesh made: refused too.
  writeState(dir, { ...s, mesh: { ...s.mesh, stale: false, current: null } })
  await assert.rejects(clean.modelIt('j'), (e) => e.status === 409 && /Make the mesh first/.test(e.message))
  // Made and of the points as they are: its STL goes, for what Scan to CAD had chosen; checking is not offered.
  writeState(dir, { ...s, mesh: { ...s.mesh, stale: false, current: meshed } })
  const v = await clean.modelIt('j', { purpose: 'print' })
  assert.deepEqual(v, { id: 'n', status: 'queued' })
  assert.equal(jobs.spec.purpose, 'print')
  assert.equal(jobs.spec.tolerance, 0.1)
  assert.equal(jobs.spec.source, 'cleanup')
  assert.deepEqual(fs.readdirSync(path.join(made, 'input')), ['block_clean_mesh.stl'])
  await clean.modelIt('j', { purpose: 'inspect' })
  assert.equal(jobs.spec.purpose, 'cad')
})

test('the engine started a second time when the first start fails; not for consent or a cancel', async () => {
  // As in a trial: the browser never answered on its pipe, then started.
  const engineFailingOnce = (err) => {
    const e = { starts: 0, stopped: 0, browser: { stop: async () => e.stopped++ } }
    e.ensurePage = async () => {
      e.starts++
      if (e.starts === 1) throw err
      return { connected: true }
    }
    return e
  }
  const lines = []
  const e = engineFailingOnce(new Error('The browser started but never answered on its pipe.'))
  assert.deepEqual(await startEngine(e, { log: (l) => lines.push(l) }), { connected: true })
  assert.equal(e.starts, 2)
  assert.equal(e.stopped, 1, 'the browser that did not answer closed first')
  assert.match(lines[0], /did not start \(The browser started but never answered on its pipe\.\): trying once more/)
  // Failing twice: the second failure is what the run reports.
  const twice = { starts: 0, browser: null, ensurePage: async () => { twice.starts++; throw new Error(`start ${twice.starts}`) } }
  await assert.rejects(startEngine(twice), /start 2/)
  // Waiting for consent, or the run cancelled: not tried again.
  const consent = engineFailingOnce(Object.assign(new Error('consent first'), { code: 'consent' }))
  await assert.rejects(startEngine(consent), /consent first/)
  assert.equal(consent.starts, 1)
  const stop = new AbortController()
  stop.abort()
  const cancelled = engineFailingOnce(new Error('gone'))
  await assert.rejects(startEngine(cancelled, { signal: stop.signal }), /gone/)
  assert.equal(cancelled.starts, 1)
})

test('what a large part loses, said in the mesh note (K51)', () => {
  assert.equal(lostWords({ points: 300000, read: 300000 }, { cell: 0.3, spacing: 0.2 }), '')
  assert.equal(lostWords({ points: 2090512, read: 14627543 }, null), '; made from 2,090,512 of its 14,627,543 points')
  assert.equal(lostWords({ points: 2090512, read: 14627543 }, { cell: 0.3412, spacing: 0.15 }), '; made from 2,090,512 of its 14,627,543 points, on a 0.34 mm grid for points 0.15 mm apart')
})

test('the makers’ choices (K71): half-closed shuts the small holes and leaves the large; spikes off first; a most triangles', async () => {
  const dir = path.join(tmp, 'half')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = readState(dir)
  assert.throws(() => meshSettings(s, { triangles: 10 }), /Most triangles/)
  assert.throws(() => meshSettings(s, { holes: 0 }), /round under/)
  assert.throws(() => meshSettings(s, { spikes: 'yes' }), /Spikes/)
  s = meshSettings(s, { method: 'half', holes: 40, triangles: 2000, spikes: true, wanted: true })
  writeState(dir, s)
  // Two holes on the top face: one 20 mm round (shut), one 70 mm (left).
  const rims = [{ number: 1, across: 6, perimeter: 20, centre: [5, 5, 6], fill: true }, { number: 2, across: 22, perimeter: 70, centre: [14, 9, 6], fill: false }]
  const engine = fakeEngine({ triangles: 4000, rims })
  const lines = []
  const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.6, holeSize: 8 }, log: (l) => lines.push(l) })
  assert.match(r.raw.how, /open where it was not scanned/, 'made as open')
  // The engine opened the mesh with its spikes off.
  assert.match(engine.calls.find((c) => c[0] === 'scan_open')[1].path, /mesh-despiked.stl$/)
  assert.equal(typeof r.current.spikes.moved, 'number')
  const fills = engine.calls.filter((c) => c[0] === 'mesh_fill_holes')
  assert.deepEqual(fills.map((c) => c[1].holes), [[1]], lines.join(String.fromCharCode(10)))
  const { holes: shut, ...half } = r.current.half
  assert.deepEqual(half, { perimeter: 40, filled: null, keptOpen: 0 })
  assert.deepEqual(shut.map((h) => [h.across, h.centre]), [[6, [5, 5, 6]]], 'which they were is kept, to be opened again')
  // At most 2,000 triangles of the 4,000 made: reduced to that.
  assert.equal(engine.calls.find((c) => c[0] === 'mesh_reduce')[1].maxTriangles, 2000)
  assert.equal(r.current.shaped.most, 2000)
  // Half-closed made from the open mesh kept: asked again open, not made again.
  const open = await buildMesh({ dir, name: 'block', mesh: { ...s.mesh, method: 'open', spikes: false, triangles: null, raw: r.raw }, engine: fakeEngine(), settings: { spacing: 0.6 } })
  assert.equal(open.raw.made, false)
})

test('even triangles (K72): the mesh as made made again before the engine opens it, the size asked not reduced to again', async () => {
  const dir = path.join(tmp, 'even')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let s = readState(dir)
  assert.throws(() => meshSettings(s, { even: 'yes' }), /Even triangles/)
  s = meshSettings(s, { even: true, size: 1.5, wanted: true })
  assert.equal(s.mesh.even, true)
  const engine = fakeEngine({ triangles: 4000 })
  const lines = []
  const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.6, holeSize: 8 }, log: (l) => lines.push(l) })
  // The last opened: the mesh made even (the first, the closed mesh as made, read for its faults and mended).
  assert.match(engine.calls.findLast((c) => c[0] === 'scan_open')[1].path, /mesh-even.stl$/)
  assert.equal(r.current.even.size, 1.5)
  assert.equal(r.current.even.adaptive, true)
  assert.ok(r.current.even.to > 0 && r.current.even.deviation.max >= 0)
  assert.ok(lines.some((l) => /^Even triangles about 1.5 mm/.test(l)), lines.join(String.fromCharCode(10)))
  // The size made the triangles: not reduced to it again.
  assert.equal(engine.calls.find((c) => c[0] === 'mesh_reduce'), undefined)
})

test('a cloud with no surface is refused before it is meshed, in words (K77)', () => {
  const size = (x, y, z) => ({ size: [x, y, z] })
  assert.equal(notASurface({ points: 32952, bounds: size(40, 30, 20) }), null)
  // A flat sheet is a surface.
  assert.equal(notASurface({ points: 5000, bounds: size(40, 30, 0) }), null)
  assert.match(notASurface({ points: 3000, bounds: size(59.98, 0, 0) }), /lie along a line 60\.0 mm long/)
  assert.match(notASurface({ points: 3000, bounds: size(0, 0.01, 50) }), /along a line/)
  assert.match(notASurface({ points: 2, bounds: size(1, 1, 1) }), /2 points left after cleaning, too few/)
  assert.match(notASurface({ points: 0, bounds: size(-Infinity, -Infinity, -Infinity) }), /0 points/)
  assert.match(notASurface({ points: 10, bounds: size(0, 0, 0) }), /all at one place/)
})
