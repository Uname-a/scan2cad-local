// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readCheckpoint, writeCheckpoint, dropCheckpoint, addedUsage, resumeNote } from '../src/pipeline.js'

test('a checkpoint written, read back whole, and dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-cp-'))
  assert.equal(readCheckpoint(dir), null)
  const prep = path.join(dir, 'prep.bananascan')
  fs.writeFileSync(prep, 'project')
  writeCheckpoint(dir, { result: { id: 'j' }, tol: { T: 0.1 }, turns: 0, usage: null }, prep)
  const c = readCheckpoint(dir)
  assert.equal(c.tol.T, 0.1)
  assert.equal(c.project, path.join(dir, 'checkpoint.bananascan'))
  assert.equal(fs.readFileSync(c.project, 'utf8'), 'project')
  assert.ok(c.savedAt)
  // Without its project the checkpoint is not whole: nothing to pick up from.
  fs.rmSync(c.project)
  assert.equal(readCheckpoint(dir), null)
  writeCheckpoint(dir, { result: {}, tol: { T: 0.1 } }, prep)
  dropCheckpoint(dir)
  assert.ok(!fs.existsSync(path.join(dir, 'checkpoint.json')) && !fs.existsSync(path.join(dir, 'checkpoint.bananascan')))
  fs.rmSync(dir, { recursive: true, force: true })
})

test('model use added across a run cut short and its pick-up; what the resumed model is told', () => {
  const a = { input: 100, output: 10, cost: 0.2, costKnown: true, turns: 12 }
  const b = { input: 50, output: 5, cost: 0.1, costKnown: true, turns: 3 }
  const sum = addedUsage(a, b)
  assert.deepEqual({ ...sum, cost: Number(sum.cost.toFixed(4)) }, { input: 150, output: 15, cost: 0.3, costKnown: true, turns: 15 })
  assert.equal(addedUsage(null, b), b)
  assert.equal(addedUsage(a, { ...b, costKnown: false }).costKnown, false)
  assert.match(resumeNote({ turns: 12 }), /RESUMED.*after 12 turns.*do not start over/s)
  assert.match(resumeNote({ turns: 0 }), /before modelling began.*from the start/s)
})
