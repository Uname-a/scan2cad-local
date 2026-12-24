// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkedWords, referenceOf, datumsFor, offIdentity, inspectVerdict, boundsOf, bandsFor, errorWith, scannerCheck, PASS_PCT } from '../src/inspect.js'
import { toTwenty } from '../src/parttemp.js'
import { renderReport } from '../src/report.js'

test('a STEP beside a scan is the CAD part to check against; a STEP alone is the scan', () => {
  const r = referenceOf(['/j/part.stl', '/j/part.step'])
  assert.equal(r.reference, '/j/part.step')
  assert.deepEqual(r.rest, ['/j/part.stl'])
  assert.equal(referenceOf(['/j/part.step']), null)
  assert.equal(referenceOf(['/j/a.stl', '/j/b.ply']), null)
  assert.ok(referenceOf(['/j/cloud.xyz', '/j/part.STP']))
  const sizes = { '/j/small.step': 10, '/j/big.stp': 900 }
  const two = referenceOf(['/j/scan.ply', '/j/small.step', '/j/big.stp'], (f) => sizes[f])
  assert.equal(two.reference, '/j/big.stp')
  assert.deepEqual(two.others, ['small.step'])
})

const apply = (R, t, p) => [0, 1, 2].map((i) => R[3 * i] * p[0] + R[3 * i + 1] * p[1] + R[3 * i + 2] * p[2] + t[i])
const applyR = (R, v) => apply(R, [0, 0, 0], v)
const near = (a, b, e = 1e-5) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} ≉ ${b}`))

test('the datums put the fit’s origin at zero, its −Z down and its +X along', () => {
  // A turn of 30° about Z and 10° about X, and a move.
  const c = Math.cos(Math.PI / 6)
  const s = Math.sin(Math.PI / 6)
  const Rz = [c, -s, 0, s, c, 0, 0, 0, 1]
  const a = Math.PI / 18
  const Rx = [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)]
  const R = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => Rz[3 * i] * Rx[j] + Rz[3 * i + 1] * Rx[3 + j] + Rz[3 * i + 2] * Rx[6 + j]))
  const t = [12, -40, 7.5]
  const d = datumsFor({ rotation: R, translation: t })
  near(apply(R, t, d.origin.point), [0, 0, 0])
  near(applyR(R, d.primary.plane.normal), [0, 0, -1])
  const [p, q] = d.secondary.points
  near(applyR(R, q.map((v, i) => (v - p[i]) / 50)), [1, 0, 0])
  assert.equal(d.primaryAxis, 'z-')
  assert.equal(d.secondaryAxis, 'x+')
  assert.equal(d.keepFree, true)
  assert.equal(datumsFor({ rotation: [1, 0, 0], translation: [0, 0, 0] }), null)
})

test('how far a fit is from none', () => {
  assert.deepEqual(offIdentity({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] }), { deg: 0, mm: 0 })
  const r = offIdentity({ rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [3, 4, 0] })
  assert.equal(r.deg, 90)
  assert.equal(r.mm, 5)
  assert.equal(offIdentity(null), null)
})

test('pass or fail at the mark, the places over tolerance named', () => {
  const pass = inspectVerdict({ review: { withinT: 99.4, places: [] }, T: 0.1 })
  assert.equal(pass.pass, true)
  assert.match(pass.words, /^Pass: 99\.4 % of the scan within ±0\.1 mm/)
  const fail = inspectVerdict({ review: { withinT: 91.2, places: [{ kind: 'missing' }, { kind: 'excess' }] }, T: 0.1 })
  assert.equal(fail.pass, false)
  assert.match(fail.words, /under the mark of 99 %; 2 places over tolerance/)
  assert.equal(PASS_PCT, 99)
  assert.equal(inspectVerdict({ review: null, T: 0.1 }), null)
  // The run's last log line says what the page does.
  assert.deepEqual([pass, fail, { pass: null, untold: true }, null].map(checkedWords), ['pass', 'fail', 'cannot be told', 'not judged'])
})

test("the scanner's error by its last check: a verdict it could turn either way cannot be told", () => {
  // Its calibration: 0.02 mm off its balls, ±0.05 % of a length; over a 200 mm part, half of that is 100 mm.
  const check = scannerCheck({ name: 'MetroY', date: '2026-11-23', uPct: 0.05, rmsMm: 0.02 }, 200)
  assert.deepEqual([check.from, check.name, check.date], ['calibration', 'MetroY', '2026-11-23'])
  assert.equal(check.errorMm, Math.ceil(Math.hypot(0.02, 0.05) * 1000) / 1000)
  assert.equal(scannerCheck(null, 200), null)
  assert.deepEqual(bandsFor(0.1, 0.054), [0.046, 0.154])
  assert.deepEqual(bandsFor(0.05, 0.08), [0.13])
  // Passing at T − e: a pass. Failing at T + e: a fail. Between: cannot be told.
  const v = (low, high, within = 99.2) => inspectVerdict({ review: { withinT: within, places: [] }, T: 0.1, check, shares: { low, high } })
  assert.equal(v(99.1, 99.9).pass, true)
  assert.match(v(99.1, 99.9).words, /does not change it/)
  assert.equal(v(80, 98.5, 95).pass, false)
  const told = v(97, 99.8)
  assert.deepEqual([told.pass, told.untold, told.lowPct, told.highPct], [null, true, 97, 99.8])
  assert.match(told.words, /^Cannot be told: 99\.2 % of the scan within ±0\.1 mm/)
  // An error past T: nothing passes for sure.
  assert.equal(inspectVerdict({ review: { withinT: 99.9 }, T: 0.05, check: { errorMm: 0.08 }, shares: { high: 100 } }).untold, true)
  // No check on record, or the shares not read: judged at T as before, and said.
  assert.equal(inspectVerdict({ review: { withinT: 99.4 }, T: 0.1 }).untold, false)
  assert.match(inspectVerdict({ review: { withinT: 99.4 }, T: 0.1, check }).words, /could not be read/)
})

test("the ± of a part brought back to 20 °C: in the error a verdict is judged with, by length, with the scanner's or alone", () => {
  const twenty = toTwenty({ temperature: '40', material: 'PLA' }, 200)
  // PLA, 70 ppm give or take 15 %, 20 °C warm, its thermometer a degree: 0.0221 % of a length.
  assert.ok(Math.abs(twenty.uPct - 100 * 70e-6 * Math.hypot(3, 1)) < 1e-6)
  const check = scannerCheck({ name: 'MetroY', uPct: 0.05, rmsMm: 0.02 }, 200)
  assert.equal(errorWith(check, null, 200), check)
  assert.equal(errorWith(check, { c: 40, unknown: true }, 200), check, 'not brought back: nothing of it is known')
  assert.equal(errorWith(null, null, 200), null)
  const both = errorWith(check, twenty, 200)
  assert.deepEqual([both.errorMm, both.tempMm, both.scanner], [Math.ceil(1000 * Math.hypot(0.02, 0.05, 0.02214)) / 1000, 0.023, true])
  const alone = errorWith(null, twenty, 200)
  assert.deepEqual([alone.errorMm, alone.tempMm, alone.scanner], [0.023, 0.023, false])
  const v = (error) => inspectVerdict({ review: { withinT: 99.2, places: [] }, T: 0.1, check: error, shares: { low: 97, high: 99.8 } })
  assert.match(v(alone).words, /^Cannot be told: .* but the ± of the part's temperature, ±0\.023 mm, could take it either way/)
  assert.match(v(both).words, /but the scanner's error by its last check and the part's temperature together, ±/)
  assert.deepEqual([v(alone).untold, v(alone).tempMm, v(alone).scannerIn], [true, 0.023, false])
})

test('the report of a check says pass or fail, the CAD part, and how the scan sat on it', () => {
  const md = renderReport({
    name: 'bracket',
    status: 'not_done',
    route: 'inspect',
    scanFile: 'bracket.stl',
    tolerance: { T: 0.1, why: 'as asked' },
    review: { withinT: 91.2 },
    prep: [],
    warnings: [],
    inspect: { reference: 'bracket.step', fit: { rms: 0.042, matched: 50211 }, verdict: inspectVerdict({ review: { withinT: 91.2, places: [] }, T: 0.1 }) },
  })
  assert.match(md, /# bracket — scan checked against its CAD part/)
  assert.match(md, /\*\*Verdict: fail\*\* · checked against a CAD part · /)
  assert.doesNotMatch(md, /route: |How it was built|\b[Tt]he part\b/)
  assert.match(md, /the scan against the CAD part/)
  assert.match(md, /No check of the scanner is on record/)
  assert.match(md, /Against bracket\.step, the CAD part dropped with the scan: the scan best-fitted onto it \(RMS 0\.042 mm over 50211 points\)/)
})

test('the box round the CAD part’s bodies, to start the fit near it', () => {
  assert.deepEqual(boundsOf([{ bounds: { min: [0, 0, 0], max: [10, 5, 2] } }, { bounds: { min: [-3, 1, 1], max: [4, 9, 3] } }]), { min: [-3, 0, 0], max: [10, 9, 3] })
  assert.equal(boundsOf([{ name: 'no box' }]), null)
})
