// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The AI model started from the built-in route's part (pipeline.js
// seedFromRoute), and asked to improve one the built-in route made
// (improveInstruction).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SEED_MIN, improveInstruction, seedFromRoute } from '../src/pipeline.js'

test('improving a built-in part: what it was made of and its fit said, its numbers kept', () => {
  const said = improveInstruction({ route: 'profile', tolerance: { T: 0.1 }, review: { withinT: 84.7 }, profile: { kept: 'Z levels', holes: { kept: true, drilled: 2 }, fillets: [{ radius: 1 }] } })
  assert.match(said, /built-in route made it, with no AI model: profiles \(Z levels\), 2 holes read off the scan, 1 round, 84\.7 % of the scan within ±0\.1 mm\./)
  assert.match(said, /Keep what already fits, and its dimensions and parameters/)
  assert.ok(said.length < 2000)
  // Holes found but taken back are not said.
  assert.doesNotMatch(improveInstruction({ profile: { kept: 'X', holes: { kept: false, drilled: 3 } } }), /read off the scan/)
})

test('no part from the built-in route: the model starts from the scan, nothing said', async () => {
  const calls = []
  const tryCall = async (name) => (calls.push(name), name === 'history_checkpoint' ? { json: { checkpoint: 7 } } : null)
  const logs = []
  const result = {}
  assert.equal(await seedFromRoute({ tryCall, log: (m) => logs.push(m), result, T: 0.1, bounds: null }), '')
  assert.equal(result.seeded, undefined)
  assert.match(logs[0], /made no part to start the model from: No scan bounds/)
  // Nothing built, nothing to take back.
  assert.deepEqual(calls, ['history_checkpoint'])
  assert.equal(SEED_MIN, 50)
})

test('the scan readings as the model reads them: extent, turned axis, levels, holes with their depth', async () => {
  const { scanFactsNote } = await import('../src/pipeline.js')
  const said = scanFactsNote({
    ends: [{ lo: -10, hi: 10 }, { lo: -5, hi: 5 }, { lo: 0, hi: 12.345 }],
    turn: { axis: 2, center: [0.004, -0.01], share: 0.83 },
    levels: [{ axis: 'z', at: [4, 8.5] }],
    holes: [{ dir: [0, 0, 1], start: [3, 0, 0], end: [3, 0, 12], radius: 2.1, rms: 0.012 }],
  })
  assert.match(said, /X -10 to 10, Y -5 to 5, Z 0 to 12\.35 mm/)
  assert.match(said, /Turned: .* 83 % through one axis along Z, at X 0, Y -0\.01/)
  assert.match(said, /Stacked across Z: flat faces at 4, 8\.5 mm/)
  assert.match(said, /Ø4\.2 mm, axis \[0, 0, 1\], wall from \[3, 0, 0\] to \[3, 0, 12\] \(12 mm\)/)
  assert.equal(scanFactsNote(null), '')
})
