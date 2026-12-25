// SPDX-License-Identifier: AGPL-3.0-only
// How far the cleanup moved what was scanned (cloud/moved.js, CLEANUP.md K84),
// and its colours (public/clean/movedlook.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { readState, writeState } from '../src/cloud/clean.js'
import { meshColours, pointColours, RED } from '../public/clean/movedlook.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box } from '../bench/shapes.js'

/** An STL of a square of two triangles at height z, and one far off. */
function squareStl(file, z) {
  const tris = [[[5, 5, z], [6, 5, z], [6, 6, z]], [[5, 5, z], [6, 6, z], [5, 6, z]], [[50, 50, 50], [51, 50, 50], [50, 51, 50]]]
  const buf = Buffer.alloc(84 + tris.length * 50)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((v, c) => v.forEach((x, a) => buf.writeFloatLE(x, 84 + i * 50 + 12 + c * 12 + a * 4))))
  fs.writeFileSync(file, buf)
}

test('points taken away move nothing; smoothing moves them within its limit; a scan put in its axes is not moved', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-moved-'))
  // What the page is drawn from may still be on its way to the disk.
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.5, seed: 3, noise: 0.03, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'block' }), dirOf: () => dir, log: () => {} })
  await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'box', min: [-1, -1, -1], max: [3, 3, 9] } } })
  let r = await clean.moved('j')
  assert.equal(r.most, 0)
  await clean.addStep('j', { op: 'scale', params: { factor: 2, about: 'origin' } })
  assert.equal((await clean.moved('j')).most, 0, 'scaled on purpose: as read, scaled')
  await clean.undo('j')
  const v = await clean.addStep('j', { op: 'smooth', params: { limit: 0.05 } })
  r = await clean.moved('j')
  assert.equal(r.values.length, v.current.count)
  assert.ok(r.most > 0.005 && r.most <= 0.0501, `at most ${r.most}`)

  // The mesh off the points: a square 0.08 mm over the top face, and a triangle where there are none.
  await assert.rejects(clean.moved('j', { mesh: true }), /no mesh/)
  squareStl(path.join(dir, 'out', 'm.stl'), 6.08)
  const s = readState(dir)
  writeState(dir, { ...s, mesh: { ...s.mesh, current: { triangles: 3, files: ['m.stl'] } } })
  r = await clean.moved('j', { mesh: true })
  assert.equal(r.values.length, 3)
  for (const x of r.values.slice(0, 2)) assert.ok(Math.abs(x - 0.08) < 0.02, String(x))
  assert.ok(Number.isNaN(r.values[2]))
})

test('its colours: blue where not moved, red at the spec, amber or grey where there is nothing to say', () => {
  const ramp = (x, out, o) => [out[o], out[o + 1], out[o + 2]] = [Math.min(1, x), 0, 1 - Math.min(1, x)]
  const values = Float32Array.from([0, RED, NaN])
  assert.deepEqual([...pointColours({ values }, ramp, [0.5, 0.5, 0.5])], [0, 0, 1, 1, 0, 0, 0.5, 0.5, 0.5])
  const m = meshColours({ values }, ramp)
  assert.deepEqual([...m.slice(0, 6)], [0, 0, 255, 0, 0, 255])
  assert.deepEqual([...m.slice(9, 12)], [255, 0, 0])
  assert.deepEqual([...m.slice(18, 21)], [242, 158, 33])
})
