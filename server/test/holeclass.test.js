// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan", the mesh's gaps (CLEANUP.md K15, K16, K19, K21): holes
// told apart — a bore's end kept open, a marker's hole, a gap, a side never
// scanned — and filled by kind; the detail level and triangle size given to
// the engine; what simplifying cost; the scan scaled.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { classifyHoles, holesToFill } from '../src/cloud/holeclass.js'
import { markersListed, writeMarkerFile } from '../src/cloud/markerfile.js'
import { MESH_OPS, checkMeshStep } from '../src/cloud/meshops.js'
import { OPS, checkStep } from '../src/cloud/ops.js'
import { addStep, meshSettings, readState, writeState } from '../src/cloud/clean.js'
import { buildMesh, edgeOf } from '../src/cloud/meshing.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-holeclass-'))
const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

test('holes told apart: the bore’s end, a marker’s hole, a small gap, a side not scanned', () => {
  const c = rawCloud(plate, { spacing: 0.3, seed: 5, table: null, markers: [{ d: 6, n: 2 }], markerHoles: true })
  const m = c.truth.markers
  const holes = [
    { number: 1, across: 8, perimeter: 8 * Math.PI, centre: [20, 20, 8] },
    { number: 2, across: m[0].outer, perimeter: m[0].outer * Math.PI, centre: m[0].centre },
    { number: 3, across: 3, perimeter: 3 * Math.PI * 1.6, centre: [50, 33, 8] },
    { number: 4, across: 30, perimeter: 110, centre: [30, 20, 0] },
  ]
  const k = classifyHoles(c, holes, { fillUnder: 8 })
  assert.deepEqual(k.map((h) => h.kind), ['bore', 'marker', 'gap', 'unscanned'], JSON.stringify(k.map((h) => [h.kind, h.round, h.wall])))
  assert.ok(Math.abs(k[0].normal[2]) > 0.95, 'the bore’s rim faces up')
  // A fill under 10 mm: the marker hole and the gap; the bore's end kept open unless asked for.
  assert.deepEqual(holesToFill(k, { size: 10 }), [2, 3])
  assert.deepEqual(holesToFill(k, { size: 10, bores: true }), [1, 2, 3])
  assert.deepEqual(holesToFill(k, { kind: 'unscanned' }), [4])
  // A bore ending where nothing was scanned (an open mesh): no face round its rim, its wall found along its own axis.
  const tube = []
  for (let z = 0; z <= 8; z += 0.3) for (let k = 0; k < 84; k++) tube.push(20 + 4 * Math.cos((k / 84) * 2 * Math.PI), 20 + 4 * Math.sin((k / 84) * 2 * Math.PI), z)
  const open = classifyHoles({ count: tube.length / 3, positions: Float32Array.from(tube) }, [{ number: 9, across: 8, perimeter: 8 * Math.PI, centre: [20, 20, 0] }])
  assert.equal(open[0].kind, 'bore', JSON.stringify(open[0]))
  assert.ok(Math.abs(open[0].normal[2]) > 0.95)
})

test('a marker’s hole told by the scans’ marker files, not by its shape (K52)', () => {
  const c = rawCloud(plate, { spacing: 0.3, seed: 5, table: null })
  const holes = [
    { number: 1, across: 8, perimeter: 8 * Math.PI, centre: [20, 20, 8] },
    // Round and a marker's size, at no listed marker.
    { number: 2, across: 11, perimeter: 11 * Math.PI, centre: [45, 25, 8] },
    { number: 3, across: 5, perimeter: 5 * Math.PI, centre: [50, 8, 8] },
    // As Revo Scan's own meshes have them: ragged, a little off its middle. Told by its shape it is no marker's.
    { number: 4, across: 17.9, perimeter: 53.8, centre: [35, 12.4, 8] },
    // An opening round several markers is no marker's hole.
    { number: 5, across: 40, perimeter: 140, centre: [35, 12, 8] },
  ]
  const kinds = (listed) => classifyHoles(c, holes, { fillUnder: 8, listed }).map((h) => h.kind)
  assert.deepEqual(kinds(null), ['bore', 'marker', 'marker', 'unscanned', 'unscanned'])
  const markers = [{ k: 0, centre: [35, 11, 8.1], normal: [0, 0, 1] }]
  assert.deepEqual(kinds({ markers, every: true }), ['bore', 'unscanned', 'gap', 'marker', 'unscanned'])
  // A scan without its marker file may have holes no file lists: those by their shape still.
  assert.deepEqual(kinds({ markers, every: false }), ['bore', 'marker', 'marker', 'marker', 'unscanned'])
  // Each scan's own file, where the scan stands.
  const dir = path.join(tmp, 'listed')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'a.mkf'), writeMarkerFile([[1, 2, 3]]))
  const scans = [{ k: 0, name: 'a.ply' }, { k: 1, name: 'b.ply' }]
  assert.deepEqual([markersListed(dir, scans).every, markersListed(dir, scans.slice(0, 1)).every, markersListed(dir, scans.slice(1))], [false, true, null])
})

test('a fill by size leaves the bores’ ends open; by kind, takes those alone', async () => {
  const calls = []
  const call = async (tool, args) => {
    calls.push([tool, args])
    return { json: { report: { filled: args.holes?.length ?? 0 } } }
  }
  const classed = async () => [
    { number: 1, across: 8, centre: [0, 0, 0], kind: 'bore' },
    { number: 2, across: 6, centre: [20, 0, 0], kind: 'marker' },
    { number: 5, across: 40, centre: [60, 0, 0], kind: 'unscanned' },
  ]
  let did = await MESH_OPS.fillHoles.apply({ call, holes: classed }, checkMeshStep('fillHoles', { size: 10 }))
  assert.deepEqual(calls.at(-1)[1].holes, [2])
  assert.deepEqual(did.keptOpen, [1])
  await MESH_OPS.fillHoles.apply({ call, holes: classed }, checkMeshStep('fillHoles', { kind: 'unscanned' }))
  assert.deepEqual(calls.at(-1)[1].holes, [5])
  // Bores too, when asked: by their numbers, so that one left open on purpose can be taken from them.
  await MESH_OPS.fillHoles.apply({ call, holes: classed }, checkMeshStep('fillHoles', { size: 10, bores: true }))
  assert.deepEqual(calls.at(-1)[1], { patch: 'tangent', holes: [1, 2] })
  assert.throws(() => checkMeshStep('fillHoles', { kind: 'crack' }), /Kind/)
  assert.throws(() => checkMeshStep('fillHoles', { kind: 'gap', holes: [1] }), /one of them/)
})

test('simplifying says what it cost: triangles before and after, and how far it strays', async () => {
  const call = async (tool) => (tool === 'mesh_reduce' ? { json: { reduced: { fromTriangles: 10000, triangles: 2000, max: 0.0412, p999: 0.0301, rms: 0.008, withinTolerance: 0.999 } } } : { json: {} })
  const did = await MESH_OPS.simplify.apply({ call, mesh: { triangles: 10000 } }, checkMeshStep('simplify', { ratio: 0.8 }))
  assert.deepEqual([did.from, did.to, did.deviation.max, did.deviation.p999], [10000, 2000, 0.041, 0.03])
})

test('the scan scaled about its middle or the origin, by one factor or one an axis', () => {
  const c = { count: 2, positions: Float32Array.from([0, 0, 0, 10, 20, 30]), normals: Float32Array.from([1, 0, 0, 0, 0, 1]) }
  let r = OPS.scale.apply(c, checkStep('scale', { factor: 2 }))
  assert.deepEqual([...r.cloud.positions], [-5, -10, -15, 15, 30, 45])
  assert.equal(r.cloud.normals, c.normals, 'one factor: the normals as they were')
  // How far the furthest point went, said (CAPTURE.md Y89): each corner of the box half its size again away.
  assert.equal(r.did.shifted, +Math.hypot(5, 10, 15).toFixed(3))
  r = OPS.scale.apply(c, checkStep('scale', { factors: [1, 1, 2], about: 'origin' }))
  assert.deepEqual([...r.cloud.positions], [0, 0, 0, 10, 20, 60])
  assert.equal(r.did.shifted, 30)
  assert.throws(() => checkStep('scale', { factor: 0 }), /0.001 to 1000/)
  assert.throws(() => checkStep('scale', { factors: [1, 2] }), /three/)
})

test('the detail level and triangle size: checked, and given to the engine as the mesh is made', async () => {
  let s = readState(path.join(tmp, 'none'))
  assert.throws(() => meshSettings(s, { detail: 'ultra' }), /high, medium or low/)
  assert.throws(() => meshSettings(s, { size: 0.01 }), /0.05 to 100/)
  s = meshSettings(s, { detail: 'low', size: 2 })
  assert.deepEqual([s.mesh.detail, s.mesh.size], ['low', 2])
  assert.equal(meshSettings(s, { size: '' }).mesh.size, null)
  assert.ok(Math.abs(edgeOf(Math.sqrt(3) / 4, 1) - 1) < 1e-9, 'one equilateral triangle, edge 1')
  // A run: smoothed for the detail asked, reduced to triangles about 2 mm.
  const dir = path.join(tmp, 'run')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.6, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let st = meshSettings(readState(dir), { method: 'open', wanted: true, detail: 'low', size: 2 })
  st = addStep(st, { op: 'repair', params: {}, list: 'mesh' }).state
  writeState(dir, st)
  const calls = []
  let opened = null
  const engine = {
    ensurePage: async () => {},
    async call(tool, args) {
      calls.push([tool, args])
      if (tool === 'scan_open') opened = args.path
      if (tool === 'mesh_inspect') return { json: { triangles: 20000, open: 0 } }
      if (tool === 'mesh_fill_holes_preview') return { json: { list: [] } }
      if (tool === 'mesh_export' || tool === 'export_stl') fs.copyFileSync(opened, args.path)
      return { json: { report: {} } }
    },
  }
  const lines = []
  const r = await buildMesh({ dir, name: 'block', mesh: st.mesh, engine, settings: { spacing: 0.6, holeSize: 8 }, log: (l) => lines.push(l) })
  const tools = calls.map((c) => c[0])
  assert.ok(tools.indexOf('mesh_smooth') >= 0 && tools.indexOf('mesh_smooth') < tools.indexOf('mesh_reduce'), tools.join())
  const smooth = calls.find((c) => c[0] === 'mesh_smooth')[1]
  assert.deepEqual([smooth.size, smooth.limit], [1.8, 0.05])
  const reduce = calls.find((c) => c[0] === 'mesh_reduce')[1]
  // The block's area, 1,020 mm², less what the open mesh leaves: triangles about 2 mm make some hundreds.
  assert.ok(reduce.maxTriangles > 150 && reduce.maxTriangles < 700, `${reduce.maxTriangles}`)
  assert.equal(r.current.shaped.detail, 'low')
  assert.ok(r.current.edge > 0)
  assert.ok(lines.some((l) => /^Detail low: the mesh smoothed over 1.80 mm/.test(l)), lines.join('\n'))
})
