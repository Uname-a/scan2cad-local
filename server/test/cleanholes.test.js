// SPDX-License-Identifier: AGPL-3.0-only
// The holes of a cleanup's mesh walked one by one (CLEANUP.md K83): each known
// by its place, filled with its own patch, left open on purpose, opened again —
// against a stand-in engine that numbers the rims afresh after each change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { holesOf, lessHoles, matchHoles, wayToHole } from '../public/clean/holes.js'
import { addStep, meshSettings, readState, writeState } from '../src/cloud/clean.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'
import { buildMesh } from '../src/cloud/meshing.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box } from '../bench/shapes.js'

const quiet = { log: () => {}, stage: () => {} }
const rim = (x, across) => ({ across, perimeter: +(Math.PI * across).toFixed(3), centre: [x, 7, 6] })

/** An engine whose mesh has these rims; those filled are gone from it, and the rest numbered from 1 again. */
function engineWith(all) {
  const calls = []
  let opened = null
  let rims = []
  const list = () => rims.map((r, i) => ({ number: i + 1, ...r, fill: r.across <= 8 }))
  const take = (gone) => {
    rims = rims.filter((r) => !gone.includes(r))
  }
  return {
    calls,
    ensurePage: async () => {},
    async call(tool, args) {
      calls.push([tool, args])
      if (tool === 'scan_open') [opened, rims] = [args.path, [...all]]
      if (tool === 'mesh_inspect') return { json: { triangles: 1000, vertices: 500, open: rims.length } }
      if (tool === 'mesh_fill_holes_preview') return { json: { list: list() } }
      if (tool === 'mesh_doctor') return { json: { faults: 0 } }
      if (tool === 'mesh_repair' && (args.kinds ?? ['smallHoles']).includes('smallHoles')) take(rims.filter((r) => r.perimeter <= args.holePerimeter))
      if (tool === 'mesh_fill_holes') {
        const gone = rims.filter((_, i) => args.holes.includes(i + 1))
        take(gone)
        return { json: { report: { filled: gone.length } } }
      }
      if (tool === 'mesh_export' || tool === 'export_stl') fs.copyFileSync(opened, args.path)
      return { json: { report: {} } }
    },
  }
}

test('a hole is known by its place and how long round, whatever its number', () => {
  const list = [rim(2, 3), rim(10, 5), rim(18, 3)]
  assert.deepEqual(matchHoles([{ ...rim(18.1, 3.1) }, rim(10, 12)], list), [list[2], null], 'the one near it, a little moved; not one far longer round')
  // Two that could be one: each takes its own.
  const near = [rim(2, 6), rim(2.3, 6)]
  assert.deepEqual(matchHoles([rim(2.25, 6), rim(2.05, 6)], near), [near[1], near[0]])
  assert.deepEqual(lessHoles(list, [rim(10, 5)]), [list[0], list[2]])
})

test('a hole is looked at from the side with less before it', () => {
  const h = { ...rim(0, 10), centre: [0, 0, 0], normal: [0, 0, 1] }
  const deep = []
  for (let z = 1; z < 20; z++) for (let a = 0; a < 6; a++) deep.push(Math.cos(a) * 4, Math.sin(a) * 4, -z)
  assert.deepEqual(wayToHole(h, Float32Array.from(deep)).map((v) => v + 0), [0, 0, 1])
  assert.deepEqual(wayToHole(h, Float32Array.from(deep.map((v, i) => (i % 3 === 2 ? -v : v)))).map((v) => v + 0), [0, 0, -1])
})

test('each hole filled with its own patch, left open on purpose, opened again; a leave that changes nothing makes no mesh again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-holes-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [30, 15, 6]), { spacing: 0.6, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, quiet)
  const all = [rim(3, 2), rim(8, 5), rim(15, 6), rim(24, 12)]
  let engine = null
  let runs = 0
  const jobs = { get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'block' }), dirOf: () => dir, log: () => {}, start: () => runs++ }
  const clean = new CleanJobs(jobs)
  /** The mesh made as asked, as the queue does. */
  const make = async () => {
    engine = engineWith(all)
    const s = readState(dir)
    const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.6, holeSize: 8 }, log: () => {} })
    writeState(dir, { ...s, mesh: { ...s.mesh, raw: r.raw, current: r.current, stale: false } })
    runs = 0
    return holesOf(readState(dir).mesh).map((h) => [h.across, h.state])
  }
  let s = meshSettings(readState(dir), { method: 'open', wanted: true })
  s = addStep(s, { op: 'fillHoles', params: { size: 5.5, bores: true }, list: 'mesh' }).state
  writeState(dir, s)
  assert.deepEqual(await make(), [[12, 'open'], [6, 'open'], [5, 'filled'], [2, 'filled']])
  const at = (across) => holesOf(readState(dir).mesh).find((h) => h.across === across)

  // The wide one is the part's own opening: said so, and the mesh is as it should be.
  let v = await clean.addStep('j', { op: 'leave', params: at(12), list: 'mesh' })
  assert.deepEqual([v.queued, runs, at(12).state], [false, 0, 'left'])
  // One filled with the rest, opened again: the mesh is made again, without it filled.
  v = await clean.addStep('j', { op: 'leave', params: at(5), list: 'mesh' })
  assert.equal(v.queued, true)
  assert.deepEqual(await make(), [[12, 'left'], [6, 'open'], [5, 'left'], [2, 'filled']])
  // One by itself, with a flat patch: found by its place, whatever number it has by then.
  v = await clean.addStep('j', { op: 'fillHoles', params: { of: [at(6)], patch: 'flat' }, list: 'mesh' })
  assert.equal(v.queued, true)
  assert.deepEqual(await make(), [[12, 'left'], [6, 'filled'], [5, 'left'], [2, 'filled']])
  assert.deepEqual(engine.calls.filter((c) => c[0] === 'mesh_fill_holes').map((c) => c[1]), [{ patch: 'tangent', holes: [1] }, { patch: 'flat', holes: [2] }])
  assert.deepEqual([at(6).one, at(2).one], [true, false])
  // The leave that held one back taken out: it is filled again. The one that held nothing: no mesh made again.
  const leaves = readState(dir).mesh.steps.filter((x) => x.op === 'leave')
  assert.equal((await clean.removeStep('j', leaves[0].id, 'mesh')).queued, false)
  await clean.undo('j')
  assert.equal(runs, 0)
  assert.equal((await clean.changeStep('j', leaves[1].id, { enabled: false }, 'mesh')).queued, true)
  await clean.undo('j')

  // Mesh Doctor's repair fills small holes too: all but the one left open.
  await clean.addStep('j', { op: 'repair', params: { holePerimeter: 20 }, list: 'mesh', before: readState(dir).mesh.steps[0].id })
  assert.deepEqual((await make()).map((h) => h[1]), ['left', 'filled', 'left', 'filled'])
  assert.ok(!engine.calls.find((c) => c[0] === 'mesh_repair')[1].kinds.includes('smallHoles'))

  const r = reportOf(readState(dir), { name: 'block' })
  assert.deepEqual(r.mesh.leftOnPurpose.map((h) => h.across), [12, 5])
  assert.match(reportHtml(r), /Left open:.*2 of them on purpose/)
})

test('a hole that is gone is said, not failed; a hole with no size is refused', async () => {
  const { MESH_OPS, checkMeshStep } = await import('../src/cloud/meshops.js')
  const engine = engineWith([rim(3, 2)])
  await engine.call('scan_open', { path: 'x' })
  const p = checkMeshStep('fillHoles', { of: [rim(20, 9)] })
  assert.deepEqual(await MESH_OPS.fillHoles.apply({ call: engine.call }, p), { filled: 0, missing: 1 })
  assert.throws(() => checkMeshStep('leave', { centre: [0, 0, 0] }), /how wide/)
  assert.throws(() => checkMeshStep('fillHoles', { of: [rim(3, 2)], kind: 'gap' }), /one of them/)
})
