// SPDX-License-Identifier: AGPL-3.0-only
// clean.json as written (cloud/cleanfile.js, AUDIT-2026-11-30 C2): each step
// once, the undone, redone and kept lists by their steps' numbers; a file of
// the form before it still opened, its undo working, and written anew at the
// next change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MAX_UNDO, addStep, changeStep, moveStep, readState, redo, removeStep, saveList, setPoses, undo, useList, writeState } from '../src/cloud/clean.js'
import { packState } from '../src/cloud/cleanfile.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-cleanfile-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const MATRIX = IDENTITY.map((v, i) => v + 0.123456789012 * i)
const MOVED = IDENTITY.map((v, i) => (i === 12 ? 5.5 : v))
const jsonOf = (dir) => path.join(dir, 'clean', 'clean.json')
const start = (name) => {
  const dir = path.join(tmp, name)
  writeState(dir, { ...readState(dir), scans: [0, 1].map((k) => ({ k, name: `s${k}.ply`, count: 10, pose: [...IDENTITY], visible: true, locked: false })) })
  return dir
}
/** A lasso of n corners, as the page sends one. */
const lasso = (n, seed) => ({ op: 'delete', params: { selection: { kind: 'screen', shape: 'polygon', points: Array.from({ length: n }, (_, i) => [0.6 * Math.cos((2 * Math.PI * i) / n + seed), 0.5 * Math.sin((2 * Math.PI * i) / n + seed / 7)]), matrix: MATRIX, through: true } } })
/** A change made as the app makes one: read, changed, written, read again as it was. */
const made = (dir, change) => {
  const next = change(readState(dir))
  writeState(dir, next)
  assert.deepEqual(readState(dir), next)
  return next
}
const ids = (s) => s.steps.map((x) => `${x.id}${x.enabled ? '' : ' off'}`)

test('sixty lassos: the file grows with the steps, not with their square; undone and redone to the ends', () => {
  const dir = start('lassos')
  const lists = [ids(readState(dir))]
  const sizes = []
  for (let k = 0; k < 60; k++) {
    writeState(dir, addStep(readState(dir), lasso(600, k)).state)
    lists.push(ids(readState(dir)))
    sizes.push(fs.statSync(jsonOf(dir)).size)
  }
  assert.ok(sizes[59] < 2e6, `${sizes[59]} bytes at 60 steps`)
  assert.ok(sizes[59] < 2.2 * sizes[29], `${sizes[29]} bytes at 30 steps, ${sizes[59]} at 60`)
  for (let k = 0; k < MAX_UNDO; k++) {
    writeState(dir, undo(readState(dir)))
    assert.deepEqual(ids(readState(dir)), lists[59 - k])
  }
  assert.throws(() => undo(readState(dir)), /Nothing to undo/)
  for (let k = 0; k < MAX_UNDO; k++) writeState(dir, redo(readState(dir)))
  assert.deepEqual(ids(readState(dir)), lists[60])
})

test('steps changed, switched off, moved and taken out, poses, the mesh’s steps and kept lists: read back as written, each once', () => {
  const dir = start('all')
  made(dir, (s) => addStep(s, lasso(500, 1)).state)
  made(dir, (s) => addStep(s, { op: 'simplify', params: { spacing: 0.3 } }).state)
  const [a, b] = readState(dir).steps
  made(dir, (s) => changeStep(s, a.id, { enabled: false }))
  made(dir, (s) => changeStep(s, b.id, { params: { spacing: 0.5 } }))
  made(dir, (s) => saveList(s, 'one'))
  made(dir, (s) => moveStep(s, b.id, a.id))
  made(dir, (s) => setPoses(s, { 1: MOVED }))
  made(dir, (s) => addStep(s, { op: 'repair', params: {}, list: 'mesh' }).state)
  made(dir, (s) => removeStep(s, a.id))
  let s = made(dir, (x) => useList(x, 'one'))
  assert.deepEqual(ids(s), [`${a.id} off`, b.id])
  assert.equal(s.steps[1].params.spacing, 0.5)
  assert.deepEqual(s.scans[1].pose, IDENTITY, 'the poses the list was kept with')
  const raw = JSON.parse(fs.readFileSync(jsonOf(dir), 'utf8'))
  assert.equal(raw.table.length, 5, 'the lasso on and off, the simplify twice, the repair')
  assert.equal(raw.poses.length, 5, 'two scans by number, one of them moved too, and both by name: each once')
  for (let k = 0; k < 7; k++) s = made(dir, undo)
  assert.deepEqual([ids(s), s.steps[1].params.spacing, s.mesh.steps.length], [[a.id, b.id], 0.3, 0])
  for (let k = 0; k < 7; k++) s = made(dir, redo)
  assert.deepEqual(ids(s), [`${a.id} off`, b.id])
})

test('a file of the form before opens, its undo entries of a list alone too, and is written in the new one at the next change', () => {
  const dir = start('old')
  let s = readState(dir)
  for (let k = 0; k < 3; k++) s = addStep(s, lasso(300, k)).state
  s = undo(saveList(s, 'kept'))
  const names = s.undo.map((e) => e.steps.map((x) => x.id))
  // The first undo of all as phase 1 kept it: the cloud's list, bare.
  s.undo[0] = s.undo[0].steps
  s.undo[1] = s.undo[1].steps
  const old = JSON.stringify(s, null, 1)
  fs.writeFileSync(jsonOf(dir), old)
  assert.deepEqual(readState(dir), JSON.parse(old))
  const was = readState(dir).steps
  made(dir, (x) => addStep(x, lasso(300, 9)).state)
  const raw = JSON.parse(fs.readFileSync(jsonOf(dir), 'utf8'))
  assert.ok(Array.isArray(raw.table) && raw.steps.every(Number.isInteger))
  assert.ok(fs.statSync(jsonOf(dir)).size < old.length / 2)
  s = made(dir, undo)
  assert.deepEqual(s.steps, was)
  s = made(dir, undo)
  assert.deepEqual(s.steps.map((x) => x.id), names[1])
  s = made(dir, undo)
  assert.deepEqual(s.steps, [])
  s = made(dir, (x) => useList(x, 'kept'))
  assert.equal(s.steps.length, 3)
})

test('a corner drawn on screen is kept to a thousandth of a pixel', () => {
  const dir = start('round')
  const s = addStep(readState(dir), { op: 'delete', params: { selection: { kind: 'screen', shape: 'rect', points: [[-0.123456789, 0.1], [0.98765432109, 1 / 3]], matrix: MATRIX, through: true } } }).state
  assert.deepEqual(s.steps[0].params.selection.points, [[-0.123457, 0.1], [0.987654, 0.333333]])
  assert.deepEqual(s.steps[0].params.selection.matrix, MATRIX, 'the camera is not rounded')
  assert.equal(packState(s).table.length, 1)
})
