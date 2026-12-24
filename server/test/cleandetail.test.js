// SPDX-License-Identifier: AGPL-3.0-only
// Which points the cleanup's view asks for (public/clean/detail.js, CLEANUP.md K3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxWanted } from '../public/clean/detail.js'

const bounds = { min: [0, 0, 0], max: [100, 50, 20], size: [100, 50, 20] }
const zoomed = { at: [50, 25, 10], half: 12, bounds, had: null, sampled: true, split: false }

test('zoomed in on a sampled cloud, the place looked at is asked for, once', () => {
  const box = boxWanted(zoomed)
  assert.deepEqual(box, { min: [38, 13, 0], max: [62, 37, 20] })
  assert.equal(boxWanted({ ...zoomed, had: box }), undefined)
  assert.equal(boxWanted({ ...zoomed, had: box, at: [51, 25, 10] }), undefined, 'moved a little')
  assert.deepEqual(boxWanted({ ...zoomed, had: box, at: [60, 25, 10] }).min, [48, 13, 0])
})

test('zoomed out again, or with every point there already, the whole cloud', () => {
  const had = boxWanted(zoomed)
  assert.equal(boxWanted({ ...zoomed, half: 40, had }), null)
  assert.equal(boxWanted({ ...zoomed, half: 40 }), undefined)
  assert.equal(boxWanted({ ...zoomed, sampled: false }), undefined)
})

test('two scans side by side are shown whole, whatever the one is zoomed in on', () => {
  assert.equal(boxWanted({ ...zoomed, split: true, had: boxWanted(zoomed) }), null)
  assert.equal(boxWanted({ ...zoomed, split: true }), undefined)
})
