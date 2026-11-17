// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A broken part: the choice checked, what the model is told, and the report.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brokenOf, brokenBrief, WHOLE_BODY, PIECE_BODY } from '../src/broken.js'
import { renderReport } from '../src/report.js'

test('the broken-part choice is checked; the clearance only for a piece, 0 to 1 mm', () => {
  assert.equal(brokenOf(null), null)
  assert.equal(brokenOf({ mode: 'glue' }), null)
  assert.deepEqual(brokenOf({ mode: 'whole', clearanceMm: 0.3 }), { mode: 'whole', clearanceMm: null })
  assert.deepEqual(brokenOf({ mode: 'piece', clearanceMm: 0.15 }), { mode: 'piece', clearanceMm: 0.15 })
  assert.deepEqual(brokenOf({ mode: 'piece', clearanceMm: 5 }), { mode: 'piece', clearanceMm: 0.2 })
  assert.deepEqual(brokenOf({ mode: 'piece', clearanceMm: 'x' }), { mode: 'piece', clearanceMm: 0.2 })
})

test('the model is told to rebuild across the break, and in piece mode to make the piece and name both bodies', () => {
  assert.equal(brokenBrief(null), '')
  const whole = brokenBrief({ mode: 'whole' })
  assert.match(whole, /BROKEN/)
  assert.match(whole, /test symmetry FIRST/)
  assert.doesNotMatch(whole, /REPLACEMENT PIECE/)
  const piece = brokenBrief({ mode: 'piece', clearanceMm: 0.25 })
  assert.match(piece, /REPLACEMENT PIECE.*0\.25 mm fit clearance/)
  assert.ok(piece.includes(`reverse_body_review { bodies: ["${WHOLE_BODY}"] }`))
  assert.ok(piece.includes(`bodies: { whole: "${WHOLE_BODY}", piece: "${PIECE_BODY}" }`))
  assert.match(piece, /moveFace/)
})

test('the report says how a broken part was made', () => {
  const base = { name: 'p', status: 'done', route: 'agent', prep: [], warnings: [], tolerance: { T: 0.2 }, review: {} }
  const piece = renderReport({ ...base, step: { file: 'p.step' }, stl: { file: 'p.stl' }, broken: { mode: 'piece', clearanceMm: 0.2, whole: WHOLE_BODY, piece: PIECE_BODY, volume: 812.4, files: { step: 'p_whole.step', stl: 'p_whole.stl' } } })
  assert.match(piece, /## Broken part/)
  assert.match(piece, /replacement piece\*\*, to print and fit against the broken part with 0\.2 mm clearance at the break: `p\.step` and `p\.stl`, 812\.4 mm³/)
  assert.match(piece, /The whole part as rebuilt is beside it: `p_whole\.step` and `p_whole\.stl`/)
  assert.match(renderReport({ ...base, broken: { mode: 'piece', clearanceMm: 0.2 } }), /none was made/)
  assert.match(renderReport({ ...base, broken: { mode: 'whole', clearanceMm: null } }), /Rebuilt \*\*whole\*\*/)
})
