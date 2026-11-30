// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Small rules of a run (AUDIT-2026-11-30 M5, J10): a run picked up from its checkpoint under a monthly limit, and
// "Back to the part as built" judged as the build judged it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { builtMet, resumedCostLimit } from '../src/pipeline.js'

test('M5: a run picked up takes the earlier spend off its own limit once, never off the month’s again', () => {
  const before = { cost: 2, costKnown: true }
  // No monthly limit: as before, $5 − $2.
  assert.equal(resumedCostLimit({ maxCostUsd: 5 }, before), 3)
  // At least a fifth of the run's own limit is left.
  assert.equal(resumedCostLimit({ maxCostUsd: 5 }, { cost: 4.9, costKnown: true }), 1)
  // A monthly limit with $3 left (the $2 counted in it already) and $5 a run: $3, not $3 − $2.
  assert.equal(resumedCostLimit({ maxCostUsd: 3, runLimitUsd: 5, monthLeftUsd: 3 }, before), 3)
  // The run's own limit the tighter one: $4 − $2.
  assert.equal(resumedCostLimit({ maxCostUsd: 4, runLimitUsd: 4, monthLeftUsd: 10 }, before), 2)
  // No limit a run, only the month's: what the month has left.
  assert.equal(resumedCostLimit({ maxCostUsd: 3, runLimitUsd: 0, monthLeftUsd: 3 }, before), 3)
  // Nothing left of the month: the tiny limit jobs.js sets stays (never 0, which reads as no limit).
  assert.equal(resumedCostLimit({ maxCostUsd: 0.000001 }, { cost: 0, costKnown: true }), 0.000001)
  // The earlier spend unknown, or no limit at all: as set.
  assert.equal(resumedCostLimit({ maxCostUsd: 5 }, { cost: 2, costKnown: false }), 5)
  assert.equal(resumedCostLimit({ maxCostUsd: 0 }, before), 0)
  assert.equal(resumedCostLimit({ maxCostUsd: 5 }, null), 5)
})

test('J10: back to the part as built is judged by the build’s rule', () => {
  const met = { met: true }
  const agentMet = { route: 'agent', agent: { finish: { status: 'met' } } }
  assert.equal(builtMet(agentMet, met), true)
  assert.equal(builtMet(agentMet, { met: false }), false)
  assert.equal(builtMet(agentMet, null), false, 'no review, no verdict to claim (V3)')
  assert.equal(builtMet({ route: 'profile' }, met), false, 'the built-in route’s part never claims it')
  assert.equal(builtMet({ route: 'agent+profile', agent: { finish: { status: 'met' } } }, met), false)
  assert.equal(builtMet({ route: 'agent', agent: { finish: { status: 'partial' } } }, met), false)
})
