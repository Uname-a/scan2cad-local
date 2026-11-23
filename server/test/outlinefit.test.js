// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FIT_LIMIT_S, fitLimitOf, fitOutline, isLate, limited } from '../src/outlinefit.js'

const FIT = { chains: 'all', closeGaps: 0.5, accept: { sigmas: 2 } }
const FEATURE = { kind: 'sketch', name: 'Sketch z', plane: { kind: 'section', id: 1 } }

/** A tryCall that answers as told, call by call: an answer, or an error's code. */
function engine(...answers) {
  const calls = []
  const tryCall = async (tool, args, opts) => {
    calls.push({ tool, args, opts })
    const a = answers[calls.length - 1]
    if (typeof a !== 'string') return a
    opts?.refused?.(Object.assign(new Error(a), { code: a }))
    return null
  }
  return { calls, tryCall, fits: () => calls.map((c) => c.args.feature.sketch.fit) }
}

test('the limit is passed to an engine whose fit takes one, and to no other', async () => {
  const asked = async (answer) => fitLimitOf(engine(answer).tryCall)
  assert.equal(await asked({ json: { fields: { accept: {}, timeLimit: { type: 'number' } } } }), FIT_LIMIT_S)
  for (const none of [{ json: { fields: { accept: {} } } }, { json: null }, 'failed', null]) assert.equal(await asked(none), null)
  assert.deepEqual(limited(FIT, null), FIT)
  assert.deepEqual(limited(FIT, 60), { ...FIT, timeLimit: 60 })
})

test('a refusal for time is told by its code, or by the code its message begins with', () => {
  for (const e of [{ code: 'timeout', message: 'x' }, { code: 'error', message: 'timeout: The fit did not finish in 5 s and was stopped' }]) assert.equal(isLate(e), true)
  for (const e of [{ code: 'error', message: 'failed: accept is refused' }, { code: 'failed', message: 'a timeout' }, {}, null]) assert.equal(isLate(e), false)
})

test('a fit that comes out is one call', async () => {
  const e = engine({ json: { id: 3 } })
  assert.deepEqual(await fitOutline({ tryCall: e.tryCall, feature: FEATURE, fit: FIT, limitS: 120 }), { made: { json: { id: 3 } }, late: false })
  assert.deepEqual(e.fits(), [{ ...FIT, timeLimit: 120 }])
  assert.equal(e.calls[0].args.feature.name, 'Sketch z')
})

test('a fit that ran out of time is tried once more without its relations, strict or not', async () => {
  for (const strict of [false, true]) {
    const e = engine('timeout', { json: { id: 4 } })
    assert.deepEqual(await fitOutline({ tryCall: e.tryCall, feature: FEATURE, fit: FIT, limitS: 120, strict }), { made: { json: { id: 4 } }, late: false })
    assert.deepEqual(e.fits()[1], { chains: 'all', closeGaps: 0.5, timeLimit: 120 })
  }
})

test('one that runs out again is given up, in two calls', async () => {
  for (const strict of [false, true]) {
    const e = engine('timeout', 'timeout')
    assert.deepEqual(await fitOutline({ tryCall: e.tryCall, feature: FEATURE, fit: FIT, limitS: 120, strict }), { made: null, late: true })
    assert.equal(e.calls.length, 2)
  }
})

test('a refusal that is not for time is as before: fitted plain, or left to another cut where strict', async () => {
  const crossed = engine('failed', { json: { id: 5 } })
  assert.equal((await fitOutline({ tryCall: crossed.tryCall, feature: FEATURE, fit: FIT })).made.json.id, 5)
  assert.deepEqual(crossed.fits(), [FIT, { chains: 'all', closeGaps: 0.5 }])
  const strict = engine('failed')
  assert.deepEqual(await fitOutline({ tryCall: strict.tryCall, feature: FEATURE, fit: FIT, strict: true }), { made: null, late: false })
  assert.equal(strict.calls.length, 1)
  const both = engine('timeout', 'failed')
  assert.deepEqual(await fitOutline({ tryCall: both.tryCall, feature: FEATURE, fit: FIT }), { made: null, late: false })
})
