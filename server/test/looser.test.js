// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The model's own looser T counts a little, and only for a part that comes out watertight (looser.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOOSER_FACTOR, looserCap, looserTolerance } from '../src/looser.js'
import { renderReport } from '../src/report.js'

const closed = { manifold: true }
const open = { manifold: false }

test('the cap is 1.5× the run’s T', () => {
  assert.equal(LOOSER_FACTOR, 1.5)
  assert.equal(looserCap(0.1), 0.15)
  assert.equal(looserCap(0.12), 0.18)
})

test('the cap is rounded down, never past 1.5× T (AUDIT-2026-11-30 V12)', () => {
  // Rounded to the nearest these were 0.08 (1.6×) and 0.38 (1.52×).
  assert.equal(looserCap(0.05), 0.07)
  assert.equal(looserCap(0.25), 0.37)
  assert.equal(looserCap(0.33), 0.49)
  assert.equal(looserCap(0.2), 0.3)
  // A T too fine for two places to loosen it at all: three.
  assert.equal(looserCap(0.01), 0.015)
  for (let k = 1; k <= 300; k++) {
    const T = k / 100
    const cap = looserCap(T)
    assert.ok(cap <= T * LOOSER_FACTOR + 1e-9 && cap > T, `±${T} mm capped at ±${cap} mm`)
  }
  assert.deepEqual(looserTolerance({ T: 0.05, modelT: 0.1, stl: closed }), { T: 0.07, cut: true })
})

test('a model T no looser than the run’s says nothing', () => {
  assert.equal(looserTolerance({ T: 0.1, modelT: 0.1, stl: closed }), null)
  assert.equal(looserTolerance({ T: 0.1, modelT: 0.05, stl: open }), null)
  assert.equal(looserTolerance({ T: 0.1, modelT: undefined, stl: closed }), null)
})

test('a looser T counts on a watertight STL, held to the cap (Mesh 1129_1 chose ±0.25 mm)', () => {
  assert.deepEqual(looserTolerance({ T: 0.1, modelT: 0.12, stl: closed }), { T: 0.12, cut: false })
  assert.deepEqual(looserTolerance({ T: 0.1, modelT: 0.25, stl: closed }), { T: 0.15, cut: true })
})

test('an open STL, none checked, or a T the person gave leaves the run’s T, and says why', () => {
  assert.match(looserTolerance({ T: 0.1, modelT: 0.25, stl: open }).refused, /STL is not watertight/)
  assert.match(looserTolerance({ T: 0.1, modelT: 0.25, stl: null }).refused, /no STL was checked/)
  assert.match(looserTolerance({ T: 0.1, given: true, modelT: 0.25, stl: closed }).refused, /±0.1 mm was given/)
})

test('the report says the part was judged at the model’s T, and what it chose past the cap', () => {
  const r = {
    name: 'grip.stl',
    status: 'done',
    route: 'agent',
    tolerance: { T: 0.1, why: 'the ideal ±0.1 mm' },
    review: { withinT: 69.6, target: { got: 69.6, target: 75 } },
    judgedAt: { T: 0.15, withinT: 82.4, modelT: 0.25, cut: true, target: { got: 82.4, target: 75, met: true } },
    agent: { model: 'm', finish: { tolerance: 0.25, withinT: 94.6 } },
    warnings: [],
    prep: [],
  }
  const text = renderReport(r)
  assert.match(text, /\| Judged at \| ±0\.15 mm, the model's own tolerance \(counted up to 1\.5× T, the STL being watertight\): 82\.4 % of the scan \(it chose ±0\.25 mm\) \|/)
  assert.doesNotMatch(renderReport({ ...r, judgedAt: null }), /Judged at/)
})
