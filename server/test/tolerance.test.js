// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tolerance a run holds to (AUDIT Q3): the engineer's ideal ±0.1 mm by
// default, wider only where the scan's own scatter needs it, and scan_qa's
// two skins taken for sheet metal only when they are.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IDEAL_T, TOLERABLE_T, chooseTolerance, sheetMetal } from '../src/pipeline.js'
import { renderReport } from '../src/report.js'

test('the bands are the engineer’s', () => {
  assert.equal(IDEAL_T, 0.1)
  assert.equal(TOLERABLE_T, 0.25)
})

test('given by the job or the settings: as given', () => {
  assert.deepEqual(chooseTolerance({ jobTolerance: 0.05, defaultTolerance: 0.2, qa: {} }), { T: 0.05, why: 'given' })
  assert.deepEqual(chooseTolerance({ defaultTolerance: 0.2, qa: {} }), { T: 0.2, why: 'given' })
})

test('nothing given: the ideal ±0.1 mm, for a clean scan or none read', () => {
  assert.equal(chooseTolerance({ qa: null }).T, 0.1)
  const t = chooseTolerance({ qa: { noise: { median: 0.02 } } })
  assert.equal(t.T, 0.1)
  assert.equal(t.widened, undefined)
  assert.match(t.why, /the ideal ±0\.1 mm; the scan's scatter \(3 σ = 0\.06 mm\) needs no more/)
})

test('a scan scattered wider than the ideal widens T to 3 σ, rounded up, and says so', () => {
  const t = chooseTolerance({ qa: { noise: { median: 0.05 } } })
  assert.equal(t.T, 0.15)
  assert.equal(t.widened, true)
  assert.match(t.why, /wider than the ideal ±0\.1 mm: the scan's own scatter is 0\.05 mm \(3 σ = 0\.15 mm\)/)
  // Rounded up, never down: 3 × 0.034 = 0.102 holds at 0.11, not 0.10.
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.034 } } }).T, 0.11)
  // Just at the ideal: not widened.
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.0333 } } }).T, 0.1)
})

// What scan_qa said of the M12 charger adapter (testdata/m12-charger): a CAD tessellation of a printed part, its thin walls two skins.
const M12 = { noise: { median: 0, p90: 0 }, tessellation: { cad: true, sparse: false }, sheet: { gauge: { p5: 1.6, p50: 2.0, p95: 2.1 }, twoSkins: 0.62 } }

test('the M12 adapter, a printed part: its two skins are thin walls, not sheet metal, and T stays at the ideal', () => {
  assert.equal(sheetMetal(M12), null, 'a CAD export is no scanned sheet')
  const t = chooseTolerance({ qa: M12 })
  assert.equal(t.T, 0.1, 'the 0.5.0 run took 0.2 from the sheet-metal guess')
  assert.match(t.why, /2 mm apart are thin walls, not sheet metal \(a CAD export\)/)
})

test('sheet metal: an even gauge, no thicker than 3 mm, on a scan — and it widens nothing by itself', () => {
  const sheet = { noise: { median: 0.02 }, sheet: { gauge: { p5: 1.45, p50: 1.5, p95: 1.6 }, twoSkins: 0.8 } }
  assert.equal(sheetMetal(sheet), 1.5)
  const t = chooseTolerance({ qa: sheet })
  assert.equal(t.T, 0.1)
  assert.match(t.why, /sheet metal, 1\.5 mm gauge/)
  // Noisy as well: the scatter widens it, the sheet is said beside.
  const noisy = chooseTolerance({ qa: { ...sheet, noise: { median: 0.06 } } })
  assert.equal(noisy.T, 0.18)
  assert.match(noisy.why, /3 σ = 0\.18 mm.*; sheet metal/)
  // Uneven walls, or thick ones: not sheet metal.
  assert.equal(sheetMetal({ noise: { median: 0.02 }, sheet: { gauge: { p5: 1.2, p50: 2.4, p95: 3.9 } } }), null)
  assert.equal(sheetMetal({ noise: { median: 0.02 }, sheet: { gauge: { p5: 3.8, p50: 4, p95: 4.2 } } }), null)
  assert.equal(sheetMetal({ noise: { median: 0.02 } }), null)
})

test('the report: T and why, the tolerable band beside it, the ideal where T was widened, and the angles', () => {
  const base = { name: 'part', status: 'not_done', route: 'profile', review: { withinT: 88 }, warnings: [] }
  const ideal = renderReport({ ...base, tolerance: { T: 0.1, why: 'the ideal ±0.1 mm' }, bands: { measured: 5000, ideal: { mm: 0.1, pct: 88 }, tolerable: { mm: 0.25, pct: 99 }, T: { mm: 0.1, pct: 88 } } }, { brand: null })
  assert.match(ideal, /\| Tolerance T \| ±0\.1 mm \(the ideal ±0\.1 mm\) \|/)
  assert.match(ideal, /\| Bands \| ±0\.25 mm \(tolerable\): 99 % of the scan's 5000 readings \|/)
  const wide = renderReport({ ...base, tolerance: { T: 0.15, why: 'wider' }, bands: { measured: 10, ideal: { mm: 0.1, pct: 70 }, tolerable: { mm: 0.25, pct: 97 }, T: { mm: 0.15, pct: 85 } } }, { brand: null })
  assert.match(wide, /\| Bands \| ±0\.1 mm \(ideal\): 70 % · ±0\.25 mm \(tolerable\): 97 %/)
  const angles = { limitDeg: 0.5, windowDeg: 2, met: false, off: 1, faces: { checked: 3, read: 2, ok: 1, off: 1, unread: 1 }, pairs: { checked: 4, exact: 3, ok: 4, off: 0, asScanned: 0, look: 0 }, elements: [{ id: 'P2', kind: 'plane', features: ['Extrude 2'], at: [27.9, 0, 5], tiltDeg: 0.612, seDeg: 0.01, readings: 80, verdict: 'off' }], pairList: [{ a: { id: 'P2', kind: 'plane', features: ['Extrude 2'] }, b: { id: 'Z', kind: 'datum' }, relation: 'square', offDeg: 0.098, scanOffDeg: 0.002, verdict: 'ok' }] }
  const withAngles = renderReport({ ...base, tolerance: { T: 0.1, why: 'x' }, angles }, { brand: null })
  assert.match(withAngles, /\| Angles \| \*\*1 off by more than ±0\.5°\*\*/)
  assert.match(withAngles, /## Angles/)
  assert.match(withAngles, /\| plane P2 \(Extrude 2\) \| 27\.9, 0, 5 \| 0\.612° \| 0\.01° \| 80 \| \*\*off\*\* \|/)
  assert.match(withAngles, /\| plane P2 \(Extrude 2\) square to the Z axis \| 0\.098° \| 0\.002° \| ok \|/)
})

test('the inspection report: the tolerable band and the angles as tiles, the angles as tables, in another language too', async () => {
  const { renderInspection } = await import('../src/inspection.js')
  const angles = { limitDeg: 0.5, windowDeg: 2, met: true, off: 0, faces: { checked: 2, read: 1, ok: 1, off: 0, unread: 1 }, pairs: { checked: 3, exact: 2, ok: 3, off: 0, asScanned: 0, look: 0 }, elements: [{ id: 'P1', kind: 'plane', features: ['Extrude 1'], at: [1, 2, 3], tiltDeg: 0.098, seDeg: 0.004, readings: 300, verdict: 'ok' }], pairList: [{ a: { id: 'P1', kind: 'plane', features: ['Extrude 1'] }, b: { id: 'X', kind: 'datum' }, relation: '45°', offDeg: 0.15, scanOffDeg: null, verdict: 'ok' }] }
  const r = { name: 'part', status: 'done', tolerance: { T: 0.15, why: 'wider' }, review: { withinT: 97 }, bands: { measured: 9, ideal: { mm: 0.1, pct: 80 }, tolerable: { mm: 0.25, pct: 99 }, T: { mm: 0.15, pct: 90 } }, angles }
  const en = renderInspection(r, { outDir: '.', base: 'part', lang: 'en' })
  assert.match(en, /Within ±0\.25 mm, tolerable<\/div><div class="v">99 %<\/div><div class="s">±0\.1 mm, the ideal: 80 %/)
  assert.match(en, /Angles, ±0\.5°<\/div><div class="v">All within/)
  assert.match(en, /plane P1 \(Extrude 1\) at 45° to the X axis<\/td><td class="n">0\.15°/)
  assert.match(en, /<td class="n">0\.098°<\/td>/)
  const de = renderInspection(r, { outDir: '.', base: 'part', lang: 'de' })
  assert.match(de, /Ebene P1 \(Extrude 1\) unter 45° zu der X-Achse/)
})

test('a sheet read from the wall thickness scan_qa now gives: a bent 3 mm bracket is sheet, a block is not', () => {
  const noise = { median: 0.014 }
  assert.equal(sheetMetal({ noise, thickness: { p5: 2.971, p50: 3.002, p95: 39.997, over: 30.3 } }), 3.002)
  assert.equal(sheetMetal({ noise, thickness: { p5: 8, p50: 14, p95: 20, over: 60 } }), null)
  assert.equal(sheetMetal({ noise, thickness: { p5: 2.2, p50: 3, p95: 3.1, over: 20 } }), null)
})
