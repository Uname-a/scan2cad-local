// SPDX-License-Identifier: AGPL-3.0-only
// The scans of a cleanup as a list that grows (CLEANUP.md K82): one added later
// is placed on those there, what was done before leaves it alone, and undo,
// taking out and renaming give back what there was.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyTo, compose } from '../src/cloud/register.js'
import { readState, scanFile } from '../src/cloud/clean.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { packState, unpackState } from '../src/cloud/cleanfile.js'
import { heldTo, playStep } from '../src/cloud/scanlist.js'
import { poseOf, rawCloud, rawViews, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff, union } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-scans-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const PART = diff(union(box([0, 0, 0], [60, 40, 12]), cyl('z', [45, 28, 0], 6, 11, 20)), cyl('z', [15, 15, 0], 4, -1, 13), box([30, -1, 6], [40, 10, 13]))
const CORNERS = [[0, 0, 0], [60, 40, 12], [60, 0, 0], [0, 40, 20]]
const missBy = (T, truth) => Math.max(...CORNERS.map((p) => Math.hypot(...applyTo(compose(T, truth), ...p).map((v, a) => v - p[a]))))
const quiet = { log: () => {}, stage: () => {} }

/** A cleanup of these clouds, run once: { dir, clean, send(name, cloud) }. */
async function cleanup(name, clouds) {
  const dir = path.join(tmp, name)
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  const send = (n, c) => writeCloudPly(path.join(dir, 'input', n), c)
  for (const [n, c] of Object.entries(clouds)) send(n, c)
  await runClean({ dir, name: 'part' }, quiet)
  const logged = []
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: (_id, l) => logged.push(l) })
  return { dir, clean, send, logged }
}

test('a step made before a scan was added is held to the scans it was made for', () => {
  const cloud = { count: 6, positions: Float32Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0]), scan: Uint8Array.from([0, 0, 0, 3, 3, 3]) }
  const params = { selection: { kind: 'box', min: [-1, -1, -1], max: [1.5, 1, 1] } }
  const steps = heldTo([{ op: 'delete', params }, { op: 'place', params: {} }, { op: 'scale', params: {}, scans: [0] }], [0], [3])
  assert.deepEqual(steps.map((s) => s.scans), [[0], undefined, [0, 3]])
  const r = playStep(cloud, steps[0], {})
  assert.deepEqual([...r.cloud.scan].sort(), [0, 3, 3, 3])
  assert.equal(r.did.removed, 2)
  assert.equal(playStep(cloud, { op: 'delete', params }, {}).cloud.count, 2)
  // None of its scans there any more: nothing to do, and nothing wrong.
  assert.equal(playStep(cloud, { op: 'delete', params, scans: [7] }, {}).cloud.count, 6)
})

test('a scan added to a cleanup is placed on the ones there and merged, the steps before it leaving it alone; undone, taken out, renamed', async () => {
  const truth = poseOf([-20, 15, 120], [-10, 4, 6])
  const { scans } = rawViews(PART, [[1, 0, 1], [0, 1, 1]], [poseOf([0, 0, 0], [0, 0, 0]), truth], { spacing: 0.6, seed: 4 })
  const { dir, clean, send, logged } = await cleanup('added', { 'a_top.ply': scans[0] })
  // A lasso's worth taken off the first: a corner the second sees too.
  const corner = { kind: 'box', min: [-5, 30, -5], max: [8, 45, 15] }
  let v = await clean.addStep('j', { op: 'delete', params: { selection: corner } })
  const one = v.current.count
  await assert.rejects(clean.addScans('j'), /No scan to add/)
  send('b_under.ply', scans[1])
  v = await clean.addScans('j')
  assert.deepEqual(v.added.placed, [1], JSON.stringify(v.added))
  assert.ok(missBy(v.scans[1].pose, truth) < 0.1, `missed by ${missBy(v.scans[1].pose, truth)} mm`)
  assert.deepEqual(v.steps.map((s) => [s.op, s.scans]), [['delete', [0]], ['merge', undefined]])
  // The corner is the second's to give.
  assert.ok((await clean.select('j', corner)).count > 20)
  assert.ok(v.ready && v.current.count > one)
  assert.ok(logged.some((l) => /1 of 1 placed/.test(l)), logged.join('\n'))
  const both = v.current.count

  // One undo for all of it; the file is not read as a new scan by the next run, and redo needs none.
  v = await clean.undo('j')
  assert.deepEqual([v.scans.length, v.current.count, v.steps.length], [1, one, 1])
  assert.deepEqual(v.files.map((f) => [f.name, f.out]), [['a_top.ply', false], ['b_under.ply', true]])
  await runClean({ dir, name: 'part' }, quiet)
  assert.equal(readState(dir).scans.length, 1)
  v = await clean.redo('j')
  assert.deepEqual([v.scans.length, v.current.count], [2, both])

  // The first taken out: what is left is the second's alone.
  v = await clean.takeOutScan('j', 0)
  assert.deepEqual(v.scans.map((s) => s.k), [1])
  assert.equal((await clean.select('j', { kind: 'scan', scan: 0 })).count, 0)
  assert.equal(v.current.count, scans[1].count)
  await assert.rejects(clean.takeOutScan('j', 1), /only scan/)
  v = await clean.putBackScan('j', 0)
  assert.equal(v.current.count, both)
  await clean.undo('j')
  v = await clean.undo('j')
  assert.deepEqual(v.scans.map((s) => s.k), [0, 1])

  // A name of its own, and its file's again; kept as clean.json is written.
  v = await clean.changeScan('j', 1, { name: '  The   underside ' })
  assert.deepEqual([v.scans[1].name, v.scans[1].file], ['The underside', 'b_under.ply'])
  assert.equal(clean.report('j').json.scans[1].name, 'The underside')
  assert.deepEqual(unpackState(JSON.parse(JSON.stringify(packState(readState(dir))))).undo.at(-1).scans, [{ k: 0 }, { k: 1 }])
  v = await clean.undo('j')
  assert.equal(v.scans[1].name, 'b_under.ply')
  // The scans fitted on one another still, by their numbers.
  const g = await clean.gaps('j', { first: 5000 })
  assert.ok(g.scans.every((x) => x.overlap > 0.2), JSON.stringify(g.scans))
})

test('a file that is no scan is not kept, and the cleanup is as it was', async () => {
  const { scans } = rawViews(PART, [[1, 0, 1]], [poseOf([0, 0, 0], [0, 0, 0])], { spacing: 1.2, seed: 4 })
  const { dir, clean } = await cleanup('bad', { 'a.ply': scans[0] })
  fs.writeFileSync(path.join(dir, 'input', 'b.ply'), 'ply\nnot one')
  await assert.rejects(clean.addScans('j'))
  assert.ok(!fs.existsSync(path.join(dir, 'input', 'b.ply')) && !fs.existsSync(scanFile(dir, 1)))
  assert.ok(clean.view('j').ready)
})

test('added to a tidied cleanup: its own table is taken first, by steps of its own; the same all round, it is left out and asked about', async () => {
  const top = rawCloud(PART, { spacing: 0.7, seed: 3 })
  const { dir, clean, send } = await cleanup('tidied', { 'a.ply': top })
  let v = await clean.tidy('j')
  assert.ok(v.steps.some((s) => s.op === 'base'))
  const had = v.current.count
  // A plain disc: nothing tells how far round it is turned.
  send('c_disc.ply', rawCloud(cyl('z', [0, 0, 0], 20, 0, 10), { spacing: 0.7, seed: 5 }))
  v = await clean.addScans('j')
  assert.deepEqual(v.added.placed, [])
  const own = v.steps.filter((s) => s.scans?.includes(1))
  assert.ok(own.some((s) => s.op === 'base'), JSON.stringify(v.steps.map((s) => [s.op, s.scans])))
  assert.equal(v.current.count, had)
  const f = v.findings.find((x) => x.scan === 1)
  assert.deepEqual([f.why, f.answered, f.tool.name], ['unplaced', null, 'align'])
  v = await clean.answer('j', f.id, 'take')
  assert.equal(v.findings.find((x) => x.scan === 1).answered, 'take')
  // Taken out, it is asked no more.
  v = await clean.takeOutScan('j', 1)
  assert.equal(v.findings.length, 0)
  assert.equal(readState(dir).aside.length, 1)
})

test('a selection split off is a scan of its own where it lies, the points the same; undone, renamed, saved; a cleanup of its own', async () => {
  const two = rawCloud(union(PART, box([90, 0, 0], [110, 20, 10])), { spacing: 0.7, seed: 3, table: null })
  const { dir, clean, logged } = await cleanup('split', { 'two.ply': two })
  const over = { selection: { kind: 'box', min: [80, -20, -20], max: [130, 60, 40] } }
  await clean.addStep('j', { op: 'delete', params: { selection: { kind: 'box', min: [-5, 30, -5], max: [8, 45, 15] } } })
  let v = await clean.view('j')
  const n = v.current.count
  const piece = (await clean.select('j', over.selection)).count
  v = await clean.splitOff('j', { ...over, name: 'The block' })
  assert.deepEqual(v.scans.map((s) => [s.k, s.name, s.file, s.count === piece]), [[0, 'two.ply', 'two.ply', false], [1, 'The block', null, true]])
  assert.deepEqual([v.current.count, v.steps.at(-1).op, v.steps.map((s) => s.scans)], [n, 'delete', [[0], [0]]])
  assert.equal((await clean.select('j', { kind: 'scan', scan: 1 })).count, piece)
  assert.equal(clean.report('j').json.scans.length, 2)
  assert.ok(logged.some((l) => l.startsWith('Split off: ')))
  // Played from the scans again: the same points, each the same scan's.
  const first = v.steps[0].id
  await clean.changeStep('j', first, { enabled: false })
  v = await clean.changeStep('j', first, { enabled: true })
  assert.equal(v.current.count, n)
  assert.equal((await clean.select('j', { kind: 'scan', scan: 1 })).count, piece)
  // Its step off, its points are the first scan's again, once; taken out, the scan goes with it.
  const split = v.steps[1].id
  v = await clean.changeStep('j', split, { enabled: false })
  assert.deepEqual([v.current.count, (await clean.select('j', { kind: 'scan', scan: 1 })).count], [n, 0])
  v = await clean.removeStep('j', split)
  assert.deepEqual([v.current.count, v.scans.length], [n, 1])
  await clean.undo('j')
  v = await clean.undo('j')
  assert.deepEqual([v.current.count, v.scans.length, (await clean.select('j', { kind: 'scan', scan: 1 })).count], [n, 2, piece])
  // The next run of the queue reads no file for it.
  await runClean({ dir, name: 'part' }, quiet)
  assert.deepEqual(readState(dir).scans.map((s) => s.k), [0, 1])
  // Saved by itself, as a PLY of its points.
  const { name, file } = await clean.scanPly('j', 1)
  assert.equal(name, 'part The block_clean.ply')
  const { readPointCloud } = await import('../src/pointcloud.js')
  const saved = readPointCloud(file)
  assert.equal(saved.count, piece)
  let min = Infinity
  for (let i = 0; i < saved.count; i++) min = Math.min(min, saved.positions[3 * i])
  assert.ok(min > 85, `it lies at x ${min}`)
  await assert.rejects(clean.splitOff('j', { selection: { kind: 'box', min: [900, 900, 900], max: [901, 901, 901] } }), /Nothing is selected/)
  await assert.rejects(clean.splitOff('j', { selection: { kind: 'box', min: [-900, -900, -900], max: [901, 901, 901] } }), /all of the scan/)
  await clean.undo('j')
  await clean.undo('j')
  v = await clean.undo('j')
  assert.deepEqual([v.scans.length, v.steps.length, v.current.count], [1, 1, n])
})
