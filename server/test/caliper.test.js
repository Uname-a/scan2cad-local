// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCaliper, calipersInRun, caliperReferences, describeScale, WHATS } from '../src/caliper.js'
import { frameOf } from '../src/hints.js'

// A run that turned the part 90° about Z and moved it, the file in inches.
const turned = frameOf({ appliedAlignment: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [5, -3, 2] } }, 25.4)
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`)

test('a reading is kept in the file’s coordinates and comes back where it was placed', () => {
  const c = makeCaliper({ a: [10, 0, 0], b: [50, 0, 0], true: 40.1 }, turned)
  assert.equal(c.what, 'distance')
  assert.equal(c.true, 40.1)
  const [back] = calipersInRun([c], turned)
  assert.deepEqual(back.a, [10, 0, 0])
  assert.deepEqual(back.b, [50, 0, 0])
  near(back.measured, 40)
})

test('across an axis: the second point is taken square across from the first', () => {
  const c = makeCaliper({ a: [0, 0, 0], b: [30, 1.5, -0.8], true: 30, what: 'x' }, frameOf(null))
  const [back] = calipersInRun([c], frameOf(null))
  assert.deepEqual(back.b, [30, 0, 0])
  near(back.measured, 30)
})

test('a run at another scale reads the same spots: the measured length follows the scale', () => {
  const c = makeCaliper({ a: [0, 0, 0], b: [20, 0, 0], true: 20.06 }, frameOf(null, 1))
  const [back] = calipersInRun([c], frameOf(null, 1.003))
  near(back.measured, 20.06, 1e-3)
})

test('scan_scale is given the points in the file’s frame in mm', () => {
  const c = makeCaliper({ a: [0, 0, 0], b: [25.4, 0, 0], true: 25.5 }, frameOf(null, 25.4))
  const [ref] = caliperReferences([c], 25.4)
  near(Math.hypot(...ref.points[1].map((v, i) => v - ref.points[0][i])), 25.4)
  assert.equal(ref.true, 25.5)
})

test('readings that cannot be right are refused, said plainly', () => {
  const f = frameOf(null)
  assert.throws(() => makeCaliper({ a: [0, 0, 0], b: [40, 0, 0], true: 400 }, f), /calipers read 400 mm/)
  assert.throws(() => makeCaliper({ a: [0, 0, 0], b: [0.1, 0, 0], true: 0.1 }, f), /too close/)
  assert.throws(() => makeCaliper({ a: [0, 0, 0], b: [40, 0, 0], true: 0 }, f), /Type what the calipers read/)
  assert.throws(() => makeCaliper({ a: [0, 0], b: [40, 0, 0], true: 40 }, f), /two ends/)
  assert.equal(makeCaliper({ a: [0, 0, 0], b: [40, 0, 0], true: 40, what: 'sideways' }, f).what, 'distance')
  assert.ok(WHATS.includes('diameter'))
})

test('the scaling said: the factor, each reading, a disagreement or a large factor warned', () => {
  const list = [{ what: 'x' }, { what: 'diameter' }]
  const ok = describeScale({ factor: 1.003, references: [{ measured: 39.88, true: 40, offPct: 0.01 }, { measured: 9.97, true: 10, offPct: -0.02 }], spreadPct: 0.05, size: { before: 80, after: 80.24 } }, list)
  assert.match(ok.step.step, /×1\.00300 \(\+0\.30 %\) from 2 caliper readings/)
  assert.match(ok.step.note, /across X 39\.88 → 40 mm; a diameter 9\.97 → 10 mm/)
  assert.equal(ok.warning, null)
  const off = describeScale({ factor: 1.01, references: [{ measured: 39.6, true: 40, offPct: 0.1 }, { measured: 9.6, true: 10, offPct: -2.8 }], spreadPct: 2.9 }, list)
  assert.match(off.warning, /disagree by 2\.90 %: the one of 10 mm is -2\.80 %/)
  const big = describeScale({ factor: 1.4, references: [{ measured: 50, true: 70 }] }, [{ what: 'distance' }])
  assert.match(big.warning, /scaled by 40\.0 %/)
  assert.equal(describeScale({}, list), null)
})
