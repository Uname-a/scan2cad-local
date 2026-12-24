// SPDX-License-Identifier: AGPL-3.0-only
// Features suppressed, deleted and rolled back from the Features tab (STUDIO.md W48): the edits checked against the
// tree (treestate.js), made in the engine in an order that works, and what they break told from what they leave out;
// and the page's own list of them (public/app/featurestate.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdits, brokenBy, planEdits } from '../src/model.js'
import { needsWords, reason } from '../src/treestate.js'
import { asEdits, bringAllBack, canRollTo, deleteOne, rollTo, stateOf, suppressOne, undoOne } from '../public/app/featurestate.js'

const f = (id, name, status = 'ok') => ({ id, name, kind: 'extrude', status })
const TREE = { features: [f(1, 'Sketch'), f(2, 'Block'), f(3, 'Bore'), f(4, 'Round', 'suppressed')], parameters: [] }
const plan = (...edits) => planEdits(TREE, edits)
const engine = (rows, refuse = {}) => {
  const calls = []
  const call = async (tool, args) => {
    calls.push([tool.replace('reverse_feature_', ''), args.feature ?? args.features ?? args.after ?? args.to ?? null, ...(args.on === undefined ? [] : [args.on])])
    if (refuse[tool]) throw new Error(refuse[tool])
    return { json: { features: rows } }
  }
  return { calls, call }
}

test('made in an order that works: back, suppressed, deleted from the last, then rolled back', async () => {
  const e = engine()
  const done = await applyEdits(e.call, plan({ type: 'rollback', after: 3 }, { type: 'remove', id: 1 }, { type: 'remove', id: 2 }, { type: 'suppress', id: 3, on: true }, { type: 'suppress', id: 4, on: false }))
  assert.deepEqual(e.calls, [['suppress', [4], false], ['suppress', [3], true], ['remove', 2], ['remove', 1], ['rollback', 3]])
  assert.deepEqual(done, ['brought back Round', 'suppressed Bore', 'deleted Block', 'deleted Sketch', 'rolled back to Bore'])
  const all = engine()
  assert.deepEqual(await applyEdits(all.call, plan({ type: 'rollback', after: null })), ['brought back the features rolled back'])
  assert.deepEqual(all.calls, [['rollback', null]])
})

test('refused before anything is sent: no such feature, twice, rolled back to one deleted', () => {
  assert.throws(() => plan({ type: 'suppress', id: 9 }), /No feature 9/)
  assert.throws(() => plan({ type: 'suppress', id: 2 }, { type: 'remove', id: 2 }), /Block: suppressed or deleted twice/)
  assert.throws(() => plan({ type: 'rollback', after: 2 }, { type: 'rollback', after: null }), /Rolled back twice/)
  assert.throws(() => plan({ type: 'rollback', after: 2 }, { type: 'remove', id: 2 }), /Block: it is deleted/)
})

test('the engine’s refusal is said with the feature it was of', async () => {
  const e = engine([], { reverse_feature_remove: 'reverse_feature_remove: Sketch is used by Block — remove that first.' })
  await assert.rejects(applyEdits(e.call, plan({ type: 'remove', id: 1 })), { message: 'Sketch cannot be deleted: Block is made on it. Delete that too, or put Sketch back' })
  const other = engine([], { reverse_feature_suppress: 'reverse_feature_suppress: The page is busy.' })
  await assert.rejects(applyEdits(other.call, plan({ type: 'suppress', id: 2 })), { message: 'Block cannot be suppressed: The page is busy.' })
})

test('what was left out on purpose is not broken; what needed it is, with what to do', async () => {
  const after = (status) => TREE.features.map((x) => ({ ...x, ...(status[x.id] ? { status: status[x.id], message: 'The face is gone.' } : {}) }))
  const broken = async (rows, p) => (await brokenBy(engine(rows).call, TREE, p)).map((x) => x.name)
  assert.deepEqual(await broken(after({ 2: 'suppressed' }), plan({ type: 'suppress', id: 2 })), [])
  assert.deepEqual(await broken(after({ 2: 'suppressed', 3: 'failed' }), plan({ type: 'suppress', id: 2 })), ['Bore'])
  assert.deepEqual(await broken(after({ 3: 'rolled back', 4: 'rolled back' }), plan({ type: 'rollback', after: 2 })), [])
  assert.deepEqual(await broken(after({ 3: 'rolled back' }), plan({ type: 'suppress', id: 2 })), ['Bore'], 'rolled back unasked')
  assert.deepEqual(await broken(after({ 4: 'failed' }), plan({ type: 'suppress', id: 4, on: false })), ['Round'], 'one brought back must build')
  assert.deepEqual(await broken(after({ 2: 'suppressed' }), null), ['Block'], 'as before where no plan is given')
  assert.equal(needsWords([{ name: 'Bore', message: 'gone' }], plan({ type: 'remove', id: 2 }).states), 'Bore cannot be built without Block (gone). Suppress or delete it too, or bring Block back')
  assert.equal(reason('Sketch 69 is suppressed — build it again (reverse.feature.update { set: {} }), or take it out.'), 'Sketch 69 is suppressed')
  assert.equal(reason('Too large — try a smaller one'), 'Too large — try a smaller one')
  assert.equal(needsWords([{ name: 'Bore' }], plan({ type: 'rollback', after: 2 }).states), '')
  assert.equal(needsWords([{ name: 'Bore' }], undefined), '')
})

test('the page’s list: each asked once, asked back is no change, a deleted one says no more', () => {
  const rows = TREE.features
  let s = suppressOne({}, rows[2], true)
  assert.deepEqual(asEdits(s, rows), [{ type: 'suppress', id: 3, on: true }])
  assert.equal(stateOf(s, rows, rows[2]), 'suppressed')
  assert.deepEqual(asEdits(suppressOne(s, rows[2], false), rows), [], 'brought back again: nothing to make')
  assert.deepEqual(asEdits(suppressOne({}, rows[3], false), rows), [{ type: 'suppress', id: 4, on: false }])
  s = deleteOne(s, rows[2])
  assert.deepEqual(asEdits(s, rows), [{ type: 'remove', id: 3 }])
  assert.equal(stateOf(s, rows, rows[2]), 'deleted')
  assert.deepEqual(asEdits(undoOne(s, rows[2]), rows), [])
})

test('the page’s rollback: to a feature, none past the last, back to where it was saved', () => {
  const rows = TREE.features
  const s = rollTo({}, rows, rows[1])
  assert.deepEqual(asEdits(s, rows), [{ type: 'rollback', after: 2 }])
  assert.deepEqual(rows.map((x) => stateOf(s, rows, x)), ['ok', 'ok', 'rolled back', 'rolled back'])
  assert.deepEqual(asEdits(bringAllBack(s, rows), rows), [])
  assert.equal(canRollTo({}, rows, rows[3]), false)
  assert.equal(canRollTo(s, rows, rows[1]), false, 'there already')
  assert.equal(canRollTo(s, rows, rows[3]), true, 'down again to the last')
  assert.deepEqual(asEdits(rollTo(s, rows, rows[3]), rows), [], 'the last is all of them')
  // Saved rolled back.
  const saved = rows.map((x, i) => (i > 1 ? { ...x, status: 'rolled back' } : x))
  assert.deepEqual(asEdits({}, saved), [])
  assert.deepEqual(asEdits(bringAllBack({}, saved), saved), [{ type: 'rollback', after: null }])
  assert.equal(stateOf(bringAllBack({}, saved), saved, saved[3]), 'ok')
  assert.deepEqual(asEdits(rollTo({}, saved, saved[1]), saved), [], 'where it is')
  // The feature rolled back to is deleted: to the one before it.
  assert.deepEqual(asEdits(deleteOne(rollTo({}, rows, rows[2]), rows[2]), rows), [{ type: 'remove', id: 3 }, { type: 'rollback', after: 2 }])
})
