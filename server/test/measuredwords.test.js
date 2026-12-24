// SPDX-License-Identifier: AGPL-3.0-only
// What was measured on a checked scan, in the window's words (public/app/measuredwords.js, CAPTURE.md Y48): each value
// with its own ± and what it is held to, and the part's sentence where it is these that decide it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { datumsLine, itemValue, itemVerdict, measuredVerdict } from '../public/app/measuredwords.js'

const whole = { pass: true, untold: false, withinT: 99.6, T: 0.1 }
const result = (verdict, more) => ({ inspect: { reference: 'plate.step', whole, verdict: { ...whole, ...verdict }, ...more } })
const list = (...v) => ({ list: v.map((verdict, i) => ({ name: `S${i + 1}`, verdict })) })

test('a value with its own ± and what it is held to', () => {
  assert.deepEqual(itemValue('points', { deviationMm: -0.031, u: 0.004, tolMm: 0.05 }), { value: '−0.031 ± 0.004 mm', limits: '±0.050 mm' })
  assert.equal(itemValue('points', { tolMm: 0.05, verdict: 'none' }).value, '—')
  assert.deepEqual(itemValue('sizes', { kind: 'diameter', value: 10.06, u: 0.002, lower: 9.95, upper: 10.05 }), { value: 'Ø10.060 ± 0.002 mm', limits: '9.950 to 10.050' })
  assert.deepEqual(itemValue('sizes', { kind: 'angle', value: 90.004, u: 0.0106, lower: 89, upper: null }), { value: '90.00° ± 0.01°', limits: 'at least 89.00°' })
  assert.deepEqual(itemValue('faces', { withinPct: 99.24, tolMm: 0.1 }), { value: '99.2 % within', limits: '±0.100 mm' })
  assert.equal(itemVerdict({ verdict: 'none', gone: 1 }).text, 'not on this CAD part')
})

test('set by its datums: the sentence goes by them, and says why where it could not be', () => {
  const own = { pass: true, withinT: 99.4, T: 0.1, passPct: 99 }
  const datums = { set: true, withinT: 99.4, u: 0.0123, movedMm: 0.1204, turnedDeg: 0.0512, verdict: own }
  assert.equal(measuredVerdict(result({}, { datums })).text, 'Pass: set by its datums A, B and C, 99.4 % of the scan is within ±0.1 mm of plate.step.')
  // The best fit passes, the datums do not.
  const bad = measuredVerdict(result({ pass: false }, { datums: { ...datums, withinT: 91, verdict: { ...own, pass: false, withinT: 91 } } }))
  assert.deepEqual([bad.cls, bad.text], ['look', 'Fail: set by its datums A, B and C, 91.0 % of the scan is within ±0.1 mm of plate.step, under the 99 % it takes to pass.'])
  assert.match(measuredVerdict(result({ pass: false }, { datums, sizes: list('out') })).text, /^Fail: 1 size outside its limits \(S1\)\. The scan as a whole, set by its datums: 99\.4 % within/)
  assert.match(measuredVerdict(result({ pass: null }, { datums: { set: false, missing: ['B', 'C'] } })).text, /could not be set by its datums \(no scan on B, C\)/)
  assert.deepEqual(datumsLine(datums), { value: '0.120 mm and 0.051° from the best fit', limits: 'own ± up to 0.012 mm', text: 'set', cls: 'ok' })
})

test('the part’s sentence: named where they decide it, left to the whole part’s own share where they do not', () => {
  assert.equal(measuredVerdict(result({}, { sizes: list('in') })), null)
  assert.equal(measuredVerdict({ inspect: { reference: 'x', verdict: whole } }), null, 'a check made before there were any')
  const fail = measuredVerdict(result({ pass: false }, { sizes: list('in', 'out'), points: { points: [{ name: 'P1', verdict: 'out' }] } }))
  assert.deepEqual([fail.cls, fail.text], ['look', 'Fail: 1 named point outside its tolerance; 1 size outside its limits (P1, S2). The scan as a whole: 99.6 % within ±0.1 mm of plate.step.'])
  assert.match(measuredVerdict(result({ pass: null }, { sizes: list('untold') })).text, /^Cannot be told: S1 lie within their own ± of a limit\./)
  assert.match(measuredVerdict(result({ pass: null }, { sizes: list('none') })).text, /could not be read off the scan/)
})
