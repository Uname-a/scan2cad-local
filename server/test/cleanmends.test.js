// SPDX-License-Identifier: AGPL-3.0-only
// The scan check's findings, each with the step that mends it (CLEANUP.md K89):
// all the one click would add is on one of them, and each is a step the
// cleanup takes as it is.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, union } from '../bench/shapes.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'

test('each finding has its step, its numbers filled in, and that step does it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mends-'))
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d))
  // A block on a table, a small one apart from it, and noise worth smoothing.
  writeCloudPly(path.join(dir, 'input', 'scan.ply'), rawCloud(union(box([0, 0, 0], [40, 30, 12]), box([52, 8, 5], [58, 14, 11])), { spacing: 0.8, seed: 5, noise: 0.04 }))
  await runClean({ dir, name: 'part' }, { log() {}, stage() {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log() {} })
  const c = await clean.analyse('j', 'check')
  const ops = c.mends.map((m) => m.steps[0].op)
  assert.ok(ops.includes('base') && ops.includes('isolate') && ops.includes('strays') && ops.includes('smooth'), `${ops}: ${c.words}, ${c.noise}`)
  // Nothing the one click adds is left without its finding; smoothing, which moves points, is by hand alone.
  for (const s of c.steps) assert.ok(c.mends.some((m) => m.steps.includes(s) || m.steps.some((x) => JSON.stringify(x) === JSON.stringify(s))), s.op)
  assert.ok(!c.steps.some((s) => s.op === 'smooth'))
  assert.equal(new Set(ops.filter((o) => o !== 'delete')).size, ops.filter((o) => o !== 'delete').length)
  // One of them alone.
  const m = c.mends.find((x) => x.steps[0].op === 'base')
  assert.match(m.words[0], /base|table/)
  const v = await clean.addStep('j', m.steps[0])
  assert.deepEqual(v.steps.map((s) => s.op), ['base'])
  assert.ok(v.current.count < c.points)
  fs.rmSync(dir, { recursive: true, force: true })
})
