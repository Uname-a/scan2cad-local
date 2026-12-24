// SPDX-License-Identifier: AGPL-3.0-only
// Undo for each thing done by hand (STUDIO.md W50; public/undostack.js): a tool's own steps, which tool's a key
// reaches, and a list the service keeps made as it stood.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchKept, reachOf, undoStack } from '../public/undostack.js'

test('a step taken back and put back; a new one after an undo ends what was ahead; no change is no step', () => {
  const s = undoStack()
  s.reset([])
  assert.deepEqual([s.canUndo, s.canRedo, s.undo(), s.redo()], [false, false, null, null])
  s.note(['a'])
  s.note(['a'])
  s.note(['a', 'b'])
  assert.deepEqual(s.undo(), ['a'])
  assert.deepEqual(s.undo(), [])
  assert.equal(s.undo(), null)
  assert.deepEqual(s.redo(), ['a'])
  s.note(['a', 'c'])
  assert.equal(s.canRedo, false)
  assert.deepEqual(s.undo(), ['a'])
  s.reset(['x'])
  assert.deepEqual([s.canUndo, s.canRedo], [false, false])
})

test('points on the way to a measurement go with it; one alone is taken back alone', () => {
  const s = undoStack()
  const half = (x) => x.pts > 0
  s.reset({ m: 0, pts: 0 })
  s.note({ m: 0, pts: 1 })
  s.note({ m: 0, pts: 2 })
  assert.deepEqual(s.undo(), { m: 0, pts: 1 })
  s.note({ m: 0, pts: 2 })
  s.note({ m: 1, pts: 0 }, half)
  assert.deepEqual(s.undo(), { m: 0, pts: 0 }, 'the whole measurement')
  assert.equal(s.canUndo, false)
  assert.deepEqual(s.redo(), { m: 1, pts: 0 })
  // Begun and let go with Esc: as if it had not been.
  s.note({ m: 1, pts: 1 })
  s.note({ m: 1, pts: 0 }, half)
  assert.deepEqual(s.undo(), { m: 0, pts: 0 })
})

test('no more steps are kept than asked', () => {
  const s = undoStack({ max: 3 })
  s.reset(0)
  for (let i = 1; i <= 9; i++) s.note(i)
  let n = 0
  while (s.undo() !== null) n++
  assert.equal(n, 3)
})

test('a key reaches the open tool, then Features where its tab is open, else the part’s versions', () => {
  const has = (...names) => (name) => names.includes(name)
  assert.equal(reachOf({}, has()), 'part')
  assert.equal(reachOf({ tool: 'measure' }, has('measure', 'features')), 'measure')
  assert.equal(reachOf({ tool: 'measure', features: true }, has('features')), 'none', 'never past the open tool')
  assert.equal(reachOf({ tool: 'hints' }, has()), 'none')
  assert.equal(reachOf({ features: true }, has('features')), 'features')
  assert.equal(reachOf({ features: true }, has()), 'part')
  assert.equal(reachOf({ features: false }, has('features')), 'part', 'its tab is not open')
  assert.equal(reachOf({ tool: 'deviation', features: true }, has('features')), 'features', 'a tool with nothing to undo is not in the way')
})

test('a list the service keeps: only what differs is sent', async () => {
  const sent = []
  const api = async (url, o) => (sent.push([url, o.method, o.body ?? null]), { n: sent.length })
  const bare = ({ text }) => ({ text })
  const have = [{ id: 1, text: 'a' }, { id: 2, text: 'b' }]
  assert.equal(await matchKept(api, '/hints', have, [{ text: 'b' }, { text: 'a' }], bare), null)
  assert.deepEqual(sent, [])
  assert.deepEqual(await matchKept(api, '/hints', have, [{ text: 'b' }, { text: 'c' }], bare), { n: 2 })
  assert.deepEqual(sent, [['/hints/1', 'DELETE', null], ['/hints', 'POST', '{"text":"c"}']])
  // Two alike: one of them asked for leaves one.
  sent.length = 0
  await matchKept(api, '/hints', [{ id: 1, text: 'a' }, { id: 2, text: 'a' }], [{ text: 'a' }], bare)
  assert.deepEqual(sent, [['/hints/2', 'DELETE', null]])
})
