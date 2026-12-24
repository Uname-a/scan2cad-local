// SPDX-License-Identifier: AGPL-3.0-only
// What is asked before a run is cancelled or a part built again, and what a try is said to have found
// (public/beforeit.js, tried.js): asked only where something is lost.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { againWords, cancelWords, letGoWords } from '../public/beforeit.js'
import { triedWords } from '../public/tried.js'

test('Cancel on a change to a finished part never speaks of the build’s turns or its checkpoint', () => {
  const change = { status: 'running', stage: 'instruction', result: { withinT: 90 }, usage: { turns: 45 } }
  const said = cancelWords(change)
  assert.equal(said.text, 'Cancel this change? The part stays as it was.')
  assert.deepEqual([said.ok, said.cancel], ['Cancel the change', 'Go on'])
  assert.equal(cancelWords({ ...change, stage: 'edit' }), null, 'numbers changed cost nothing: at once')
  assert.equal(cancelWords({ ...change, stage: 'review' }, true)?.text, said.text, 'a change in words, at a later step')
})

test('Cancel on a run asks where an AI model has worked, and not else', () => {
  assert.match(cancelWords({ status: 'running', usage: { turns: 1 } }).text, /after 1 turn of modelling\?.*pick up from there/)
  assert.match(cancelWords({ status: 'running', usage: { turns: 12 } }).text, /after 12 turns of modelling\?/)
  assert.equal(cancelWords({ status: 'running' }), null, 'the built-in route')
  assert.equal(cancelWords({ status: 'queued', usage: { turns: 3 } }), null)
})

test('Build again says what it replaces, what is paid for and which changes are let go', () => {
  const job = { outputs: ['a.step'] }
  const lost = letGoWords({ edits: 2 })
  assert.match(lost, /not made yet, and are let go/)
  assert.equal(letGoWords({ kept: 1 }), lost, 'those kept from before, and offered')
  assert.equal(letGoWords({ edits: 0, kept: 0 }), '')
  assert.equal(againWords(job, null), 'Build this part again? Its STEP, STL and report are replaced.')
  assert.equal(againWords(job, { paid: false, label: 'x' }, lost), `Build this part again? Its STEP, STL and report are replaced. ${lost}`)
  assert.match(againWords(job, { paid: true, label: 'Some model' }, lost), /with Some model\?.*paid for again\. Your changes/)
  assert.equal(againWords({ outputs: [] }, null, lost), null, 'nothing made yet, nothing to ask')
})

test('a try is said with what it changes, and offered to be made only where the part stays a solid', () => {
  const p = { solid: true, before: { withinT: 80.5 }, after: { withinT: 78.3 }, T: 0.1, changes: ['rows 1 → 2'] }
  assert.deepEqual(triedWords(p), { text: 'Tried: 80.5 % → 78.3 % of the scan within ±0.1 mm (rows 1 → 2). Nothing was kept yet.', make: true })
  assert.deepEqual(triedWords({ ...p, solid: false }), { text: 'Tried: after this change the part is no closed solid. Nothing was kept.', make: false })
  const broken = triedWords({ broken: [{ name: 'Row', message: 'too thin' }] })
  assert.deepEqual(broken, { text: 'This change cannot be made: Row (too thin)', make: false })
})

test('what a try found stands in the head of Features, which stays in sight as the list is scrolled', () => {
  const page = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const head = page.indexOf('class="tree-head')
  assert.ok(head > 0 && page.indexOf('id="t-tried"') > head && page.indexOf('id="t-tried"') < page.indexOf('id="t-params"'))
})
