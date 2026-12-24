// SPDX-License-Identifier: AGPL-3.0-only
// A measuring plan's parts side by side (plancharts.js, CAPTURE.md Y92): each dimension across them, a drift told before
// a part fails and a steady scatter not taken for one, Cp and Cpk only from thirty parts and never surer than they are.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tempDir, removeMade } from './revoproject.js'
import { seeded } from './madeupcheck.js'
import { CAPABLE, ENOUGH, capabilityOf, chartsOf, driftOf, laidBy, lotCsv, partsIn } from '../src/plancharts.js'
import { Plans, historyCsv } from '../src/plans.js'
import { planSummary } from '../src/planroutes.js'
import { capabilityWords, driftWords, partName, placesIn } from '../public/app/plancharts.js'
after(removeMade)

const LIMITS = { lower: 9.9, upper: 10.1, u: 0.01 }
const plan = (more = {}) => ({ id: 'p', name: 'Plate', rev: 1, tolerance: 0.2, fields: { project: '=Pumps' }, part: { file: 'plate.step', sha256: 'ab' }, alignment: { how: 'best-fit', datums: null }, measure: { points: [{ id: 'a', name: 'P1', tolMm: null }], faces: [{ id: 'f', name: 'Side', tolMm: 0.05 }], sizes: [{ id: 's', name: 'Bore', kind: 'diameter', nominal: 10, lower: 9.9, upper: 10.1 }] }, ...more })
const verdictOf = (v, u) => (v + u <= 10.1 && v - u >= 9.9 ? 'in' : v - u > 10.1 || v + u < 9.9 ? 'out' : 'untold')
/** A run's line in the history, its bore this large. */
const line = (n, value, more = {}) => ({ at: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(), job: `j${n}`, scan: `scan-${n}.stl`, rev: 1, pass: true, withinT: 99, laid: laidBy('ab'), items: [{ kind: 'points', id: 'a', name: 'P1', value: 0.01, u: 0.004, tolMm: 0.2, verdict: 'in' }, { kind: 'faces', id: 'f', name: 'Side', value: 99.1, u: 0.004, tolMm: 0.05, verdict: 'in' }, { kind: 'sizes', id: 's', of: 'diameter', name: 'Bore', value, u: 0.01, lower: 9.9, upper: 10.1, verdict: value === null ? 'none' : verdictOf(value, 0.01) }], ...more })
const bore = (charts) => charts.dimensions.find((d) => d.name === 'Bore')

test('a part is known by its number, or counted; measured again it counts as it came out last', () => {
  const history = [line(3, 10.03, { serial: 'A1' }), line(2, 10.02), line(1, 10.01, { serial: 'a1' })]
  const { parts, again } = partsIn(history)
  assert.deepEqual([parts.map((p) => [p.no, p.number, p.line.scan]), again], [[[1, null, 'scan-2.stl'], [2, 'A1', 'scan-3.stl']], 1])
  assert.deepEqual([{ no: 1, number: null }, { no: 2, number: 'A1' }].map(partName), ['Part 1', 'No. A1'])
  // Measured in the same millisecond: in the order they came, the first first.
  const at = history[0].at
  const together = [line(3, 10.03, { at }), line(2, 10.02, { at }), line(1, 10.01, { at })]
  assert.deepEqual(partsIn(together).parts.map((p) => p.line.scan), ['scan-1.stl', 'scan-2.stl', 'scan-3.stl'])
  assert.deepEqual(historyCsv(together).split('\r\n').slice(1, 4).map((r) => r.split(',')[1]), ['scan-1.stl', 'scan-2.stl', 'scan-3.stl'])
})

test('each dimension with its limits; only what was measured alike is one row, and the others are counted', () => {
  const old = line(1, 10.5)
  delete old.laid
  const history = [line(6, null), line(5, 10.02, { laid: laidBy('cd') }), line(4, 10.02, { laid: laidBy('ab', [{ letter: 'A' }]) }), { ...line(3, 10.095), items: line(3, 10.095).items.map((x) => (x.kind === 'sizes' ? { ...x, upper: 10.2 } : x)) }, { ...line(2, 0), items: undefined, error: 'not read', pass: null }, old]
  const c = chartsOf(plan(), history)
  assert.deepEqual(c.dimensions.map((d) => [d.name, d.lower, d.upper]), [['P1', -0.2, 0.2], ['Bore', 9.9, 10.1]], 'a face’s share within is no dimension')
  assert.deepEqual([bore(c).values, bore(c).others, bore(c).unread], [[{ no: 1, value: 10.5, u: 0.01, verdict: 'out' }], 3, 1])
  assert.deepEqual([bore(c).tooFew, bore(c).drift, bore(c).capability], [true, null, null])
  assert.equal(c.parts[1].error, 'not read')
  // A line from before how it was laid was written down: by best fit, so it is no plan's with datums.
  assert.equal(bore(chartsOf(plan({ alignment: { how: 'datums', datums: [{ letter: 'A' }] } }), history)).values.length, 1)
})

test('a drift is told before a part fails; a steady scatter, too few parts or one far from its limit is none', () => {
  const { gauss } = seeded(4)
  let said = 0
  let lots = 0
  for (let lot = 0; lot < 40; lot++) {
    const v = []
    let at = null
    for (let i = 0; i < 200 && at === null; i++) {
      v.push(10 + 0.003 * Math.max(0, i - 10) + 0.01 * gauss())
      if (v.at(-1) > LIMITS.upper) break
      const d = driftOf(v, LIMITS)
      if (d) at = d
    }
    lots++
    if (at?.towards === 'upper' && at.to >= at.from) said++
  }
  assert.ok(said >= 0.9 * lots, `${said} of ${lots} drifts told in time`)
  let alarms = 0
  for (let lot = 0; lot < 60; lot++) {
    const v = []
    let any = false
    for (let i = 0; i < 100; i++) {
      v.push(10 + 0.02 * gauss())
      any ||= driftOf(v, LIMITS) !== null
    }
    alarms += any
  }
  assert.ok(alarms <= 6, `${alarms} of 60 steady lots of a hundred warned of`)
  const steps = (n, by, from = 10) => Array.from({ length: n }, (_, i) => from + by * i + 0.0005 * (i % 2))
  assert.equal(driftOf(steps(7, 0.01), LIMITS), null, 'seven are too few')
  assert.equal(driftOf(steps(12, 0.001), LIMITS), null, 'far from it yet')
  const d = driftOf(steps(12, -0.006), LIMITS)
  assert.deepEqual([d.towards, d.limit, d.over], ['lower', 9.9, 8])
  assert.ok(d.from <= 4 && d.to >= 4 && d.to < 6, 'from where its own ± reaches the limit')
  assert.equal(driftOf(steps(12, -0.006), { lower: null, upper: 10.1, u: 0.01 }), null, 'no limit that way')
})

test('Cp and Cpk from thirty parts on, each with its own ±, and capable only where all of that is', () => {
  const { gauss } = seeded(11)
  const lot = (n, sd, off = 0) => Array.from({ length: n }, () => 10 + off + sd * gauss())
  assert.equal(capabilityOf(lot(ENOUGH - 1, 0.01), LIMITS), null)
  assert.equal(capabilityOf(Array(40).fill(10), LIMITS), null, 'no scatter says nothing')
  let held = 0
  let wrong = 0
  const T = 0.09 / 0.06
  for (let i = 0; i < 300; i++) {
    // The measuring’s own error, the same way on every part, and its ± told.
    const shared = (LIMITS.u / 1.96) * gauss()
    const k = capabilityOf(lot(40, 0.02, 0.01 + shared), LIMITS)
    held += Math.abs(k.cpk - T) <= k.cpkU
    wrong += k.verdict === 'out'
  }
  assert.ok(held >= 270, `${held} of 300 within their own ±`)
  assert.ok(wrong <= 3, `${wrong} of 300 capable ones said not to be`)
  assert.deepEqual([capabilityOf(lot(60, 0.006), LIMITS).verdict, capabilityOf(lot(60, 0.05), LIMITS).verdict], ['in', 'out'])
  // Near what is asked: not told, and a larger ± of the measuring turns a sure one unsure.
  const near = lot(40, 0.1 / 3 / 1.4)
  assert.equal(capabilityOf(near, LIMITS).verdict, 'untold')
  const good = lot(60, 0.012)
  assert.deepEqual([capabilityOf(good, LIMITS).verdict, capabilityOf(good, { ...LIMITS, u: 0.09 }).verdict], ['in', 'untold'])
  // A slow drift: each part close to the next, all of them not.
  const slow = capabilityOf(lot(40, 0.006).map((v, i) => v + 0.0025 * (i - 20)), LIMITS)
  assert.ok(slow.cpk > 2.5 && slow.verdict !== 'in', JSON.stringify(slow))
  const one = capabilityOf(good, { lower: null, upper: 10.1, u: 0.01 })
  assert.deepEqual([one.cp, one.cpk > CAPABLE], [null, true], 'one limit: no Cp')
  // A value with no ± of its own: nothing is worked out from it.
  const history = lot(40, 0.01).map((v, i) => line(i, v)).reverse()
  assert.ok(bore(chartsOf(plan(), history)).capability)
  history[5].items[2].u = null
  assert.deepEqual([bore(chartsOf(plan(), history)).capability, bore(chartsOf(plan(), history)).u], [null, null])
})

test('the lot as a CSV: a line a dimension, a line a part, and what was typed runs in none', () => {
  const rows = lotCsv(plan(), [line(2, 10.095, { pass: null, serial: '-7' }), line(1, 10.02)]).split('\r\n')
  assert.ok(rows.includes("project,'=Pumps"))
  assert.ok(rows.some((r) => r.startsWith('Bore,diameter,10,9.9,10.1,2,0,0,10.0575,0.01,') && r.endsWith(',,,,,,,cannot be told,cannot be told')), rows.join('\n'))
  assert.ok(rows.some((r) => /^2,'-7,2026-12-01T00:02:00.000Z,scan-2\.stl,1,cannot be told,99,0\.01,0\.004,pass,10\.095,0\.01,cannot be told,99\.1,0\.004,pass$/.test(r)), rows.join('\n'))
})

test('from the plan: a drift said once, by the part that brought it; a number typed after its run is its number', async () => {
  const dir = tempDir('s2c-charts-')
  const step = path.join(dir, 'plate.step')
  fs.writeFileSync(step, 'ISO-10303-21;')
  const said = []
  const plans = new Plans({ dir: path.join(dir, 'plans'), log: (m) => said.push(m) })
  const p = await plans.create({ name: 'Plate', step, tolerance: 0.2, measure: { points: [{ id: 'aaaa1111', name: 'P1', at: [0, 0, 1], normal: [0, 0, 1], tolMm: 0.1 }], faces: [], sizes: [] } })
  const run = (n, v) => plans.finished({ id: `j${n}`, name: `${n}.stl`, plan: { id: p.id, rev: 1, sha256: p.part.sha256, alignment: p.alignment }, fields: n === 1 ? { serial: '1' } : {} }, { dir, result: { inspect: { verdict: { pass: true, withinT: 99, T: 0.2 }, points: { points: [{ id: 'aaaa1111', name: 'P1', deviationMm: v, u: 0.005, tolMm: 0.1, verdict: 'in' }] } } } })
  const got = Array.from({ length: 14 }, (_, i) => run(i + 1, 0.005 * i + 0.0004 * (i % 3)).drifts.length)
  assert.equal(got.reduce((a, b) => a + b, 0), 1, got.join(' '))
  assert.ok(said.some((m) => /P1 drifts towards its upper limit/.test(m)))
  // The second scan is of part 1 too, its number typed later: one part fewer, and the last typed counts.
  const history = () => plans.history(p.id, Infinity)
  const parts = () => chartsOf(p, history()).parts
  assert.equal(parts().length, 14)
  plans.numbered({ id: 'j2', plan: { id: p.id }, fields: { serial: '1' } })
  assert.deepEqual([parts().length, parts()[0].scan, history().length], [13, '2.stl', 14])
  plans.numbered({ id: 'j2', plan: { id: p.id }, fields: { serial: '2' } })
  plans.numbered({ id: 'j3', plan: { id: 'gone' }, fields: { serial: '9' } })
  assert.deepEqual(parts().slice(0, 3).map((x) => x.number), ['1', '2', null])
  assert.match(historyCsv(history()).split('\r\n')[2], /,2$/)
  plans.numbered({ id: 'j2', plan: { id: p.id }, fields: {} })
  assert.equal(parts()[1].number, null)
  assert.equal(planSummary(p, { runs: { of: () => null }, plans }).tally.pass, 14)
})

test('in the window: a drift and the figures in words, and where a part’s mark is', () => {
  const d = { name: 'Bore', kind: 'sizes', of: 'diameter', lower: 9.9, upper: 10.1, drift: { towards: 'upper', perPart: 0.004, over: 12, from: 5, to: 9 }, values: [{ no: 1, value: 10, u: 0.01, verdict: 'in' }, { no: 2, value: 10.1, u: 0.01, verdict: 'untold' }] }
  assert.equal(driftWords(d), 'Bore is drifting towards its upper limit: 0.0040 mm a part over the last 12; at that rate a part can no longer be told to pass in 5 to 9 parts.')
  assert.match(driftWords({ ...d, drift: { ...d.drift, from: 0, to: 1 } }), /the next part may no longer pass/)
  assert.equal(capabilityWords(d, 30), 'Cp and Cpk from 30 parts on: 2 so far.')
  const k = { cp: 1.5, cpU: 0.3, cpk: 1.4, cpkU: 0.3, ppk: 1.35, ppkU: 0.2, asked: 1.33 }
  const many = { ...d, values: Array(30).fill(d.values[0]) }
  assert.equal(capabilityWords({ ...many, capability: { ...k, verdict: 'untold' } }, 30), 'Cp 1.50 ± 0.30, Cpk 1.40 ± 0.30, Ppk 1.35 ± 0.20; whether both are 1.33 or more cannot be told from 30 parts.')
  assert.match(capabilityWords({ ...many, capability: null }, 30), /cannot be told/)
  const { y, xs } = placesIn(d)
  assert.ok(y(10.1) < y(10) && y(10) < y(9.9) && xs[0] < xs[1])
})
