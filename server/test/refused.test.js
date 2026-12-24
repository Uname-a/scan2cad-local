// SPDX-License-Identifier: AGPL-3.0-only
// Where the reason stands that a change to a part was not made (public/refused.js): beside what it was asked with, or
// once at the part's head.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nowSeen, refusalOf, whereSaid } from '../public/refused.js'

const FINISHED = ['done', 'changed']
const job = { id: 'a', status: 'changed', finished: '2026-12-23T10:00:00Z', error: 'The change was not made: invalid_input: rows: there is no parameter “rowz”.' }

test('a finished part with a reason has a refusal, said without the engine’s code', () => {
  assert.equal(refusalOf(job, FINISHED).text, 'The change was not made: rows: there is no parameter “rowz”.')
  assert.equal(refusalOf({ ...job, error: 'The change was not made: Hole Ø2: no flat face.' }, FINISHED).text, 'The change was not made: Hole Ø2: no flat face.')
  assert.equal(refusalOf({ ...job, error: null }, FINISHED), null)
  assert.equal(refusalOf({ ...job, status: 'failed' }, FINISHED), null, 'a run that failed has a page of its own')
  assert.equal(refusalOf({ ...job, interrupted: { kind: 'edit' } }, FINISHED), null, 'one cut short has a line of its own')
})

test('beside what it was asked with where that is in sight, else at the head', () => {
  const r = refusalOf(job, FINISHED)
  assert.equal(whereSaid(job, r, { sent: true, boxSeen: true }), 'box')
  assert.equal(whereSaid(job, r, { sent: true, boxSeen: false }), 'head')
  assert.equal(whereSaid(job, null, { sent: true, boxSeen: true }), null)
})

test('one that came with another part shown is said once, and the next one again', () => {
  const r = refusalOf(job, FINISHED)
  assert.equal(whereSaid(job, r, { seen: {} }), 'head')
  const seen = nowSeen({}, job, r)
  assert.equal(whereSaid(job, r, { seen }), null)
  const later = { ...job, finished: '2026-12-23T11:00:00Z' }
  assert.equal(whereSaid(later, refusalOf(later, FINISHED), { seen }), 'head', 'the same words of a later change')
  assert.equal(whereSaid({ ...job, id: 'b' }, r, { seen }), 'head', 'another part')
})

test('what was seen is kept of the last hundred parts', () => {
  let seen = {}
  for (let i = 0; i < 130; i++) seen = nowSeen(seen, { ...job, id: `p${i}` }, refusalOf(job, FINISHED))
  seen = nowSeen(seen, { ...job, id: 'p30' }, refusalOf(job, FINISHED))
  assert.equal(Object.keys(seen).length, 100)
  assert.equal(Object.keys(seen).at(-1), 'p30')
  assert.ok(!seen.p29 && seen.p129)
})
