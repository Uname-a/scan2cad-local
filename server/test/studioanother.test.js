// SPDX-License-Identifier: AGPL-3.0-only
// What a tool of Studio's put on the part (public/studio/another.js), with
// answers as the engine gave them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anotherOf } from '../public/studio/another.js'

const before = new Set([61, 62])

test('a feature the part did not have: the box is done with it, or holds why it does not build', () => {
  assert.deepEqual(anotherOf({ id: 93, status: 'ok', closed: true, feature: { id: 93, name: 'Patch network 3', status: 'ok' }, result: { status: 'ok' } }, before), { id: 93, failed: null })
  const why = 'No cell could be filled: not closed — open at (7.4, 2.4, 8.0).'
  assert.deepEqual(anotherOf({ line: '0 patches · 1 refused', feature: { id: 95, status: 'failed' }, result: { status: 'failed', message: why }, failed: [{ id: 95, message: 'No cell could be filled:' }] }, before), { id: 95, failed: why })
  assert.deepEqual(anotherOf({ dimension: { id: 4, name: 'Length 1' } }, before, 'dimension_add'), { id: 4, failed: null })
})

test('a feature fitted or edited again, or an answer about no feature, is nothing new', () => {
  assert.equal(anotherOf({ feature: { id: 62, status: 'ok' } }, before), null)
  assert.equal(anotherOf({ feature: { id: 62, status: 'failed' }, result: { status: 'failed', message: 'x' } }, before), null)
  assert.equal(anotherOf({ id: 7, name: 'a note' }, before), null)
  assert.equal(anotherOf({ dimension: { id: 4 } }, before, 'dimension_set_limit'), null)
  assert.equal(anotherOf(null, before), null)
  assert.equal(anotherOf({ line: 'done' }, before), null)
})
