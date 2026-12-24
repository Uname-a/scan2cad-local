// SPDX-License-Identifier: AGPL-3.0-only
// What a tool of Studio's put on the part (public/studio/another.js), with
// answers as the engine gave them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterTool, anotherOf } from '../public/studio/another.js'

const before = new Set([61, 62])

test('a feature the part did not have: the box is done with it, or holds why it does not build', () => {
  assert.deepEqual(anotherOf({ id: 93, status: 'ok', closed: true, feature: { id: 93, name: 'Patch network 3', status: 'ok' }, result: { status: 'ok' } }, before), { id: 93, failed: null })
  const why = 'No cell could be filled: not closed — open at (7.4, 2.4, 8.0).'
  assert.deepEqual(anotherOf({ line: '0 patches · 1 refused', feature: { id: 95, status: 'failed' }, result: { status: 'failed', message: why }, failed: [{ id: 95, message: 'No cell could be filled:' }] }, before), { id: 95, failed: why })
  assert.deepEqual(anotherOf({ dimension: { id: 4, name: 'Length 1' } }, before, 'dimension_add'), { id: 4, failed: null })
  assert.deepEqual(anotherOf({ dimension: { id: 5, name: 'Caliper 1' } }, before, 'dimension_caliper'), { id: 5, failed: null })
})

test('a feature fitted or edited again, or an answer about no feature, is nothing new', () => {
  assert.equal(anotherOf({ feature: { id: 62, status: 'ok' } }, before), null)
  assert.equal(anotherOf({ feature: { id: 62, status: 'failed' }, result: { status: 'failed', message: 'x' } }, before), null)
  assert.equal(anotherOf({ id: 7, name: 'a note' }, before), null)
  assert.equal(anotherOf({ dimension: { id: 4 } }, before, 'dimension_set_limit'), null)
  assert.equal(anotherOf(null, before), null)
  assert.equal(anotherOf({ line: 'done' }, before), null)
})

test('a tool’s step taken back: only one of the engine’s reverse tools that put something on the part and did not work', () => {
  const tool = 'reverse_network_create'
  const why = 'No cell could be filled.'
  const after = (r, more) => afterTool(r, { tool, before, count: 3, mark: 'cp1', ...more })
  const made = { ok: true, json: { feature: { id: 95, status: 'ok' }, result: { status: 'ok' } } }
  const broken = { ok: true, json: { feature: { id: 95, status: 'failed' }, result: { status: 'failed', message: why } } }
  const refused = { ok: false, json: null, error: 'There is no such edge.' }

  assert.deepEqual(after(made), { another: { id: 95, failed: null }, back: null, held: false }, 'it worked: it stays')
  assert.deepEqual(after(refused, { count: 2 }), { another: null, back: null, held: false }, 'refused, nothing made: nothing to take back')
  assert.deepEqual(after(refused), { another: null, back: 'There is no such edge.', held: false }, 'refused after the first of several was made')
  assert.deepEqual(after(broken, { failure: why }), { another: null, back: why, held: false }, 'made, and does not build')
  // By the answer alone, where the feature that failed is no new one by its id but another came with it.
  assert.deepEqual(after({ ok: true, json: { result: { status: 'failed', message: why } } }, { failure: why }), { another: null, back: why, held: false })
  assert.deepEqual(after({ ok: true, json: { feature: { id: 62, status: 'failed' }, result: { status: 'failed', message: why } } }, { count: 2, failure: why }), { another: null, back: null, held: false }, 'an old one edited: its change stays')

  // Stopped by the person: what was made is theirs to see, and undo.
  assert.deepEqual(after({ ...refused, stopped: true, error: 'Stopped.' }), { another: null, back: null, held: false })
  // Not one of the reverse tools, or no mark to go back to: it stays, and the box holds what does not build.
  assert.deepEqual(after(broken, { tool: 'mesh_import' }), { another: { id: 95, failed: why }, back: null, held: true })
  assert.deepEqual(after(broken, { mark: null, failure: why }), { another: { id: 95, failed: why }, back: null, held: true })
  assert.deepEqual(after({ ok: true, json: { dimension: { id: 4 } } }, { tool: 'dimension_add', count: 2 }), { another: { id: 4, failed: null }, back: null, held: false })
})
