// SPDX-License-Identifier: AGPL-3.0-only
// The Align box's rows as the engine's align_datum takes them (PARITY.md X7),
// and what is said of its answer; the pose a job's scan points lie in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WAYS, datumArgs, notesOf, waysLeft } from '../public/studio/alignmaths.js'
import { poseIn } from '../src/studioscan.js'

test('three rows are a primary, a secondary and an origin; a row half filled is left out', () => {
  const face = { way: 'z-', points: [[0, 0, 0], [9, 0, 0], [0, 9, 0]] }
  const line = { way: 'x+', element: 4 }
  const zero = { points: [[1, 2, 3]] }
  assert.deepEqual(datumArgs({ face, line, zero }), { primary: { points: face.points }, primaryAxis: 'z-', secondary: { element: 4 }, secondaryAxis: 'x+', origin: { point: [1, 2, 3] } })
  assert.deepEqual(datumArgs({ face: { way: 'z-', points: [[0, 0, 0]] }, line, zero }), { origin: { point: [1, 2, 3] } }, 'a line turns nothing without a face')
  assert.equal(datumArgs({ face: { way: 'z-' }, line, zero: {} }), null)
  const plane = { origin: [0, 0, 1], normal: [0, 0, -1] }
  assert.deepEqual(datumArgs({ face: { way: 'y+', plane }, line: { way: 'x+' }, zero: { element: 7 } }), { primary: { plane }, primaryAxis: 'y+', origin: { element: 7 } })
  assert.equal(waysLeft('z-').length, WAYS.length - 2)
  assert.ok(waysLeft('x+').every((w) => w[0] !== 'x'))
})

test('what the answer says: coordinates the datums hold, those nothing sets, a larger face beside', () => {
  assert.deepEqual(notesOf({ origin: { set: ['y'], at: [3, 0, 0] } }), [])
  assert.deepEqual(notesOf({ origin: { set: ['y'], at: [3, 0, 0], note: 'The datums own x' }, parallelFace: { offset: -2, times: 4, note: '' } }), [{ kind: 'held', set: 'Y', at: [3, 0, 0] }, { kind: 'larger', offset: -2, times: 4 }])
  assert.deepEqual(notesOf({ centred: ['x', 'y'] }), [{ kind: 'middle', axes: 'X, Y' }])
  assert.deepEqual(notesOf(null), [])
})

test('the points of a run lie in its frame; a frame that moves nothing is none', () => {
  assert.equal(poseIn({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }), null)
  assert.deepEqual(poseIn({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 5] }), { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 5] })
  assert.equal(poseIn(undefined), null)
})
