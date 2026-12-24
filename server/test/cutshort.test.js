// SPDX-License-Identifier: AGPL-3.0-only
// What the page says of a run the app's stopping cut short (public/cutshort.js): each step a run has said as before,
// in or after the modelling.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { cancelledWords, cutAt, cutWords } from '../public/cutshort.js'

const plain = (html) => html.replace(/<\/?b>/g, '')

test('every step a run goes through is before, in or after the modelling', () => {
  const source = fs.readFileSync(new URL('../src/pipeline.js', import.meta.url), 'utf8')
  const steps = [...new Set([...source.matchAll(/\bstage\('(\w+)', \d+/g)].map((m) => m[1]))].filter((s) => s !== 'edit')
  const said = Object.fromEntries(steps.map((s) => [s, cutAt(s)]))
  assert.deepEqual(said, { engine: 'before', ingest: 'before', cleanfirst: 'before', open: 'before', merge: 'before', wrap: 'before', inspect: 'before', repair: 'before', align: 'before', model: 'model', review: 'after', export: 'after', verify: 'after', report: 'after' })
})

test('a run with no turns is not said to have stopped before modelling when it was modelling, or past it', () => {
  assert.match(plain(cutWords({ turns: 0, stage: 'align' })), /cut short when the app stopped, before modelling began\. Its last checkpoint is kept\./)
  assert.match(plain(cutWords({ turns: 0, stage: 'model' })), /while the part was being modelled\. The scan is kept as it was prepared/)
  assert.match(plain(cutWords({ turns: 0, stage: 'verify' })), /after the part was modelled and before it was finished/)
  // Cut short before the step was kept with it: the job's own, or nothing claimed.
  assert.match(plain(cutWords({ turns: 0 }, 'model')), /while the part was being modelled/)
  assert.equal(plain(cutWords({ turns: 0 })), 'This run was cut short when the app stopped. Its last checkpoint is kept.')
})

test('the turns an AI model had made are said, with what they cost where it is known', () => {
  assert.match(plain(cutWords({ turns: 1, stage: 'model' })), /after 1 turn of modelling\. Its last/)
  assert.match(plain(cutWords({ turns: 12, cost: 0.314, stage: 'export' })), /after 12 turns of modelling, \$0\.31 spent\./)
})

test('a run cancelled speaks of turns paid for only where there were any', () => {
  assert.equal(plain(cancelledWords({ turns: 4 })), 'This run was cancelled. Its last checkpoint is kept, so the turns paid for are not lost.')
  assert.equal(plain(cancelledWords({ turns: 0 })), 'This run was cancelled. Its last checkpoint is kept.')
  assert.equal(plain(cancelledWords({})), 'This run was cancelled. Its last checkpoint is kept.')
})
