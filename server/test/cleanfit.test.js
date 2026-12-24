// SPDX-License-Identifier: AGPL-3.0-only
// The mesh made to fit (CLEANUP.md K90, SCANRULER-0.15.md SR9 and SR14): each
// step's numbers and the engine's call; a copy at another scale beside the
// mesh, never in its place, known for one by its name and its header; a body's
// file made a STEP in its place.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MESH_OPS, checkMeshStep } from '../src/cloud/meshops.js'
import { buildMesh } from '../src/cloud/meshing.js'
import { bodyFile, scaledCopies } from '../src/cloud/meshfit.js'
import { bodyStep } from '../src/cloud/bodystep.js'
import { dropFoldsStl } from '../src/cloud/folds.js'
import { stlMeasures } from '../src/cloud/files.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { markScaled, scaleOf, scaledName } from '../src/scaledcopy.js'
import { JobStore } from '../src/jobs.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanfit-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A binary STL of a box from the origin; open: its top left off. */
function boxStl(file, [x, y, z] = [10, 10, 10], { open = false } = {}) {
  const v = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0], [0, 0, z], [x, 0, z], [x, y, z], [0, y, z]]
  const f = [[0, 2, 1], [0, 3, 2], ...(open ? [] : [[4, 5, 6], [4, 6, 7]]), [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
  const buf = Buffer.alloc(84 + f.length * 50)
  buf.writeUInt32LE(f.length, 80)
  f.forEach((t, i) => t.forEach((k, c) => v[k].forEach((n, a) => buf.writeFloatLE(n, 84 + i * 50 + 12 + c * 12 + a * 4))))
  fs.writeFileSync(file, buf)
  return file
}

/** A stand-in engine: Smart scale answers as Banana Scan does and scales the STL opened; the rest is kept as called. */
function fakeEngine({ triangles = 12 } = {}) {
  const calls = []
  let opened = null
  let factor = 1
  return {
    calls,
    ensurePage: async () => {},
    hasTool: () => true,
    async call(tool, args) {
      calls.push([tool, args])
      if (tool === 'scan_open') [opened, factor] = [args.path, 1]
      if (tool === 'mesh_smart_scale') {
        factor = args.factor
        return { json: { edit: {}, report: { triangles: 12, thickened: 8, keptThin: 0, short: 2, thinnest: 0.55, thinnestScaled: 0.4, maxMove: 0.2 } } }
      }
      if (tool === 'mesh_inspect') return { json: { triangles, vertices: 8, open: 0 } }
      if (tool === 'mesh_reduce') return { json: { reduced: { fromTriangles: triangles, triangles: 900, p999: 0.018 } } }
      if (tool === 'mesh_fill_holes_preview') return { json: { rims: 0, list: [] } }
      if (tool === 'mesh_doctor') return { json: { faults: 0 } }
      if (tool === 'mesh_find_bores') return { json: { bores: [{ kind: 'hole', at: [1, 2, 3.00049], axis: [0, 0, 1], diameter: 8.0123456, length: 12, sweep: 360, rms: 0.01, triangles: 90 }] } }
      if (tool === 'mesh_export' || tool === 'export_stl') {
        const buf = fs.readFileSync(opened)
        for (let i = 0; i < buf.readUInt32LE(80); i++) for (let k = 0; k < 9; k++) buf.writeFloatLE(buf.readFloatLE(84 + 50 * i + 12 + 4 * k) * factor, 84 + 50 * i + 12 + 4 * k)
        fs.writeFileSync(args.path, buf)
      }
      return { json: { report: {} } }
    },
  }
}

test('each step: its numbers checked, and given to the engine', async () => {
  const calls = []
  const ctx = { call: async (tool, args) => (calls.push([tool, args]), { json: {} }) }
  const did = async (op, p) => {
    await MESH_OPS[op].apply(ctx, checkMeshStep(op, p))
    return calls.at(-1)
  }
  assert.deepEqual(await did('clearance', {}), ['mesh_offset', { direction: 'shrink', distance: 0.2 }])
  assert.deepEqual(await did('hollow', { thickness: 1.2 }), ['mesh_shell', { thickness: 1.2, mode: 'hollow' }])
  assert.deepEqual(await did('hollow', { thickness: 2, mode: 'thicken', side: 'both' }), ['mesh_shell', { thickness: 2, mode: 'thicken', side: 'both' }])
  assert.deepEqual(await did('stretch', { along: 'Y', amount: -3 }), ['mesh_stretch', { along: 'Y', amount: -3 }])
  assert.deepEqual(await did('stretch', { amount: 3, at: 0 }), ['mesh_stretch', { along: 'X', amount: 3, at: 0 }])
  assert.deepEqual(await did('repeat', { count: 2 }), ['mesh_magic_extend', { count: 2 }])
  assert.deepEqual(await did('bore', { at: [1, 2, 3], current: 8, diameter: 8.4 }), ['mesh_resize_bore', { at: [1, 2, 3], diameter: 8.4, mode: 'move', current: 8 }])
  for (const [op, p, why] of [['stretch', {}, /By, mm/], ['stretch', { amount: 0 }, /more or less than 0/], ['stretch', { amount: 1, along: 'Q' }, /Along/], ['repeat', { count: 1.5 }, /whole number/], ['bore', { diameter: 3 }, /a point/], ['bore', { at: [0, 0, 0] }, /New diameter/], ['hollow', { thickness: 0 }, /Wall/], ['scaled', { factor: 1 }, /another than 100/], ['body', { file: 'a.png' }, /STEP or an STL/]]) assert.throws(() => checkMeshStep(op, p), why, op)
  // A body's file is a name with the cleanup, never a path to another.
  assert.equal(bodyFile('../../secret\\pin.STEP'), 'pin.STEP')
  // Only the bodies its own file brought are cut away, not those there before.
  let solids = [{ key: 'old' }]
  const engine = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_import_step') solids = [...solids, { key: 'new' }]
    return { json: tool === 'mesh_parts' ? { solids } : {} }
  }
  await MESH_OPS.body.apply({ call: engine, body: async (p) => `${p.file}@${p.shift}` }, checkMeshStep('body', { file: 'pin.step', shift: [0, 0, 2] }))
  assert.deepEqual(calls.at(-1), ['mesh_boolean', { op: 'subtract', solids: ['new'] }])
  assert.deepEqual(calls.at(-3), ['reverse_import_step', { path: 'pin.step@0,0,2' }])
})

test('a hollow without the triangles that lie on each other: the rest as it was', () => {
  const [from, folded, to] = ['box.stl', 'folded.stl', 'unfolded.stl'].map((f) => path.join(tmp, f))
  boxStl(from)
  const whole = fs.readFileSync(from)
  // Two sheets inside it, each of two triangles on the same corners that face opposite ways, one before the box's own.
  const tri = (a, b, c) => {
    const t = Buffer.alloc(50)
    ;[a, b, c].flat().forEach((v, k) => t.writeFloatLE(v, 12 + 4 * k))
    return t
  }
  const [p, q, r, s] = [[2, 2, 2], [5, 2, 2], [2, 5, 2], [5, 5, 3]]
  const buf = Buffer.concat([whole.subarray(0, 84), tri(p, q, r), whole.subarray(84), tri(q, p, r), tri(q, s, r), tri(r, s, q)])
  buf.writeUInt32LE(16, 80)
  fs.writeFileSync(folded, buf)
  assert.deepEqual(dropFoldsStl(folded, to), { changed: 4 })
  assert.ok(fs.readFileSync(to).equals(whole))
  fs.rmSync(to)
  assert.deepEqual(dropFoldsStl(from, to), { changed: 0 })
  assert.equal(fs.existsSync(to), false)
})

test('a copy at another scale: a file of its own, told for one by its name and by its header', async () => {
  const out = fs.mkdtempSync(path.join(tmp, 'out-'))
  const stl = boxStl(path.join(out, 'part_clean_mesh.stl'), [60, 40, 20])
  const whole = fs.readFileSync(stl)
  fs.writeFileSync(path.join(out, 'part_clean_mesh_scaled_25pct.stl'), 'of a run before')
  const e = fakeEngine()
  const { made, files } = await scaledCopies({ steps: [{ id: 'a', params: checkMeshStep('scaled', { factor: 0.5 }) }], stl, out, base: 'part_clean_mesh', formats: ['stl', '3mf'], call: (t, a) => e.call(t, a) })
  assert.deepEqual(files, ['part_clean_mesh_scaled_50pct.stl', 'part_clean_mesh_scaled_50pct.3mf'])
  assert.ok(!fs.existsSync(path.join(out, 'part_clean_mesh_scaled_25pct.stl')), 'the copy of a step taken out is gone')
  // Every size is given: the engine keeps the ones before.
  assert.deepEqual(e.calls.find((c) => c[0] === 'mesh_smart_scale')[1], { factor: 0.5, minWall: 0.8, minTopBottom: 0.6, grow: 'hidden' })
  assert.deepEqual(made[0].did.size, [30, 20, 10])
  assert.deepEqual([made[0].did.thickened, made[0].did.thinnestScaled, made[0].did.short, made[0].did.thinnest], [8, 0.4, 2, 0.55])
  assert.ok(fs.readFileSync(stl).equals(whole), 'the mesh itself is not touched')
  assert.equal(made[0].did.lighter, null)
  // A dense mesh is made lighter first, within 0.01 mm on the copy; one scaled up has no wall to thicken, and is not.
  for (const [factor, tools] of [[0.5, ['scan_open', 'mesh_inspect', 'mesh_reduce', 'mesh_apply_reduced', 'mesh_smart_scale']], [2, ['scan_open', 'mesh_inspect', 'mesh_smart_scale']]]) {
    const dense = fakeEngine({ triangles: 20000 })
    const to = fs.mkdtempSync(path.join(tmp, 'dense-'))
    const r = await scaledCopies({ steps: [{ id: 'a', params: checkMeshStep('scaled', { factor }) }], stl, out: to, base: 'part', call: (t, a) => dense.call(t, a) })
    assert.deepEqual(dense.calls.map((c) => c[0]).slice(0, tools.length), tools)
    if (factor < 1) assert.deepEqual([dense.calls[2][1], r.made[0].did.lighter], [{ tolerance: 0.02, maxTriangles: 20000 }, { from: 20000, to: 900, strays: 0.009 }])
  }
  // Known for a copy by its name; by its header under another; the part itself for none.
  const copy = path.join(out, files[0])
  assert.equal(scaleOf(copy), 0.5)
  fs.copyFileSync(copy, path.join(out, 'bracket.stl'))
  assert.equal(scaleOf(path.join(out, 'bracket.stl')), 0.5)
  assert.deepEqual(stlMeasures(path.join(out, 'bracket.stl')).box.max, [30, 20, 10])
  assert.equal(scaleOf(stl), null)
  assert.equal(scaleOf(path.join(out, 'nothing_here.stl')), null)
  assert.equal(scaledName('x', 1 / 3), 'x_scaled_33.33pct')
  assert.equal(scaleOf('x_scaled_33.33pct.3mf'), 0.3333)
  // An STL in text keeps its first line.
  const text = path.join(out, 'text.stl')
  fs.writeFileSync(text, 'solid a\nendsolid a\n')
  assert.equal(markScaled(text, 0.5), false)
})

test('a mesh with a copy asked for stays the part’s size, and is the STL that is sent on', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  writeCloudPly(path.join(dir, 'input', 'scan.ply'), rawCloud(box([0, 0, 0], [40, 30, 12]), { spacing: 1, seed: 2 }))
  await runClean({ dir, name: 'part' }, { log() {}, stage() {} })
  const engine = fakeEngine()
  // The copy stands first in the list, and is made last all the same.
  const steps = [['s', 'scaled', { factor: 0.5 }], ['c', 'clearance', {}]].map(([id, op, p]) => ({ id, op, enabled: true, params: checkMeshStep(op, p) }))
  const r = await buildMesh({ dir, name: 'part', mesh: { method: 'open', quality: 'quick', formats: ['stl'], steps }, engine, settings: { holeSize: 8, spacing: 1 } })
  assert.deepEqual(r.current.files, ['part_clean_mesh.stl', 'part_clean_mesh_scaled_50pct.stl'])
  const size = (f) => stlMeasures(path.join(dir, 'out', f)).box
  const [whole, copy] = r.current.files.map(size)
  assert.ok(Math.abs((copy.max[0] - copy.min[0]) / (whole.max[0] - whole.min[0]) - 0.5) < 1e-6)
  const at = (tool) => engine.calls.findIndex((c) => c[0] === tool)
  assert.ok(at('mesh_offset') < at('mesh_smart_scale'))
  assert.equal(r.current.steps.find((s) => s.id === 's').did.factor, 0.5)
  assert.deepEqual(r.current.bores, [{ kind: 'hole', at: [1, 2, 3], axis: [0, 0, 1], diameter: 8.012, length: 12, sweep: 360 }])
})

test('a copy taken in as a scan is known for one by its part', () => {
  const jobs = new JobStore({ dir: path.join(tmp, 'jobs'), engine: null, settings: { get: () => ({}) } })
  const j = jobs.create({ name: 'bracket' })
  boxStl(jobs.inputPath(j.id, 'bracket.stl'))
  jobs.noteCopy(j.id)
  assert.equal(jobs.summary(jobs.get(j.id)).copyScale, null)
  markScaled(jobs.inputPath(j.id, 'bracket.stl'), 0.5)
  jobs.noteCopy(j.id)
  assert.equal(jobs.summary(jobs.get(j.id)).copyScale, 0.5)
})

test('a body as the engine takes one: an STL sewn, a STEP moved to its place; what is no body refused', async () => {
  const stl = boxStl(path.join(tmp, 'peg.stl'), [10, 20, 30])
  const step = path.join(tmp, 'peg.step')
  const r = await bodyStep(stl, step, [5, 0, 0])
  assert.equal(r.solids, 1)
  assert.ok(Math.abs(r.volume - 6000) < 1e-3, String(r.volume))
  const again = await bodyStep(step, path.join(tmp, 'peg2.step'), [0, 0, 1])
  assert.ok(Math.abs(again.volume - 6000) < 1e-3)
  assert.match(fs.readFileSync(path.join(tmp, 'peg2.step'), 'latin1'), /^ISO-10303-21/)
  await assert.rejects(bodyStep(boxStl(path.join(tmp, 'open.stl'), [10, 10, 10], { open: true }), step), /not closed/)
  const heavy = path.join(tmp, 'heavy.stl')
  const buf = Buffer.alloc(84 + 50 * 4001)
  buf.writeUInt32LE(4001, 80)
  fs.writeFileSync(heavy, buf)
  await assert.rejects(bodyStep(heavy, step), /too heavy/)
})
