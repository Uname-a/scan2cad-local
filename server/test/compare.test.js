// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Two runs compared (compare.js): the review's volumes read as the engine gives them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareRuns, runFacts } from '../src/compare.js'

const job = (id) => ({ id, name: 'Bracket', status: 'done' })
const result = (missing, excess) => ({ route: 'agent', tolerance: { T: 0.1 }, review: { withinT: 90, rms: 0.05, p95: 0.1, missing, excess } })

test('"Volume missing / extra" read from the engine\'s { volume, share } (AUDIT-2026-11-30 V11)', () => {
  const a = runFacts(job('a'), result({ volume: 12.5, share: 0.4 }, { volume: 3.25, share: 0.1 }))
  const b = runFacts(job('b'), result({ volume: 40, share: 1.3 }, { volume: 1, share: 0.03 }))
  assert.equal(a.missing, 12.5)
  assert.equal(a.excess, 3.25)
  const rows = Object.fromEntries(compareRuns(a, b).rows.map((r) => [r.key, r]))
  assert.deepEqual(rows.missing, { key: 'missing', a: 12.5, b: 40, better: 'a' })
  assert.deepEqual(rows.excess, { key: 'excess', a: 3.25, b: 1, better: 'b' })
  // A bare number is taken as it is; none, or no review, is unknown.
  assert.equal(runFacts(job('c'), result(7, null)).missing, 7)
  assert.equal(runFacts(job('c'), result(7, null)).excess, null)
  assert.equal(runFacts(job('d'), { review: { missing: { share: 1 } } }).missing, null)
  assert.equal(runFacts(job('e'), null).missing, null)
})
