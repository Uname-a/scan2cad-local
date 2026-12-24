// SPDX-License-Identifier: AGPL-3.0-only
// A part measured warm (parttemp.js, CAPTURE.md Y88): what its material grows by the words typed, the scan brought back
// to 20 °C by it, said on the papers, and nothing guessed where the material is not known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expansionOf, toTwenty, twentyStep, twentyWords } from '../src/parttemp.js'
import { fieldsOf } from '../src/partfields.js'
import { inspectionData } from '../src/inspectiondata.js'
import { recordOf } from '../src/record.js'
import { translatorFor } from '../src/locale.js'

test('what a material grows, by the words people type', () => {
  const ppm = (s) => expansionOf(s)?.ppm ?? null
  for (const [list, want] of [
    [['Aluminium 6061', 'aluminum', 'Al 7075-T6', '6082', 'alu'], 23.4],
    [['Steel', 'S355J2', 'Material: mild steel', '4140', 'zinc-plated steel', 'Steel, zinc plated', 'steel coated with zinc', 'grade 5 steel', 'tool steel A2'], 11.8],
    [['stainless steel 304', '316L', '1.4301', 'Inox A2'], 16.5],
    [['aluminium bronze'], 18],
    [['Cast iron GG-25'], 11],
    [['nickel plated brass'], 19],
    [['Zamak 5'], 27],
    [['PLA', 'pla+ black'], 70],
    [['PA12 nylon'], 90],
    [['Something 24 ppm', '24 ppm', 'X, 24,0 µm/m K'], 24],
    [['wood', '', null, undefined, 'PA12 GF30', 'glass filled nylon', 'carbon fibre', 'plastic', 'opal', 'Spcific', 'A2', 'grade 5', 'zinc plated'], null],
  ]) for (const s of list) assert.equal(ppm(s), want, String(s))
})

test('brought back to 20 °C: smaller where it was warm, larger where it was cold, its ± said', () => {
  const warm = toTwenty({ temperature: '30', material: 'aluminium' }, 200)
  assert.ok(Math.abs(warm.factor * (1 + 23.4e-6 * 10) - 1) < 1e-12)
  // 200 mm of aluminium, 10 °C: 0.0468 mm; its spread 7 % and a degree: 0.0057 mm.
  assert.deepEqual([warm.mm, warm.uMm], [-0.0468, 0.0057])
  assert.ok(toTwenty({ temperature: '5', material: 'PLA' }, 100).mm > 0.1)
  assert.equal(toTwenty({ temperature: '20', material: 'steel' }, 100), null)
  assert.equal(toTwenty({ material: 'steel' }, 100), null)
  assert.equal(toTwenty({}, 100), null)
  assert.deepEqual(toTwenty({ temperature: '31' }, 100), { c: 31, material: null, unknown: true })
  assert.match(twentyStep(warm).step, /back to 20 °C from the part's 30 °C: ×0\.999766, -0\.0468 mm/)
  const t = translatorFor('en').t
  assert.equal(twentyWords(warm, t, (v) => v.toFixed(3)), 'Measured at 30 °C and brought back to 20 °C: aluminium grows 23.4 ppm a degree, 0.047 mm over this part (±0.006 mm).')
  assert.match(twentyWords({ c: 31, unknown: true }, t, String), /not at 20 °C/)
})

test('typed as a number, however written; kept in the inspection’s data and the record', () => {
  assert.deepEqual(['31,5 °C', 28, '31.0', 'warm', '900', ''].map((temperature) => fieldsOf({ temperature }).temperature), ['31.5', '28', '31', undefined, undefined, undefined])
  const twenty = toTwenty({ temperature: '30', material: 'steel' }, 100)
  assert.deepEqual(inspectionData({ name: 'x', inspect: {}, twenty }).temperature, { partC: 30, broughtTo20: true, ppm: 11.8, factor: twenty.factor, plusMinusMm: twenty.uMm })
  assert.equal(recordOf({ result: { inspect: {}, twenty } }).part.c, 30)
})
