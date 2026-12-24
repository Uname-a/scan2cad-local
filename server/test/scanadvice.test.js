// SPDX-License-Identifier: AGPL-3.0-only
// Scanning advice (scanadvice.js): faces that read noisy against the rest of
// the scan, the sides no scan showed, and the part's share with no scan near.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localScatter, noisyCandidates, noisySummary, scanAdvice, unseenSides } from '../src/scanadvice.js'

const face = (sigma, area, curved = false) => ({ sigma, area, curved, box: { min: [0, 0, 0], max: [1, 1, 1] }, normal: [0, 0, 1] })

test('faces scattered more than the rest are candidates; small faces and round ones are not', () => {
  const seg = { regions: [face(0.012, 3000), face(0.015, 1200), face(0.011, 900), face(0.06, 800), face(0.05, 10), face(0.2, 500, true)] }
  assert.deepEqual(noisyCandidates(seg), { rest: 0.012, faces: [{ area: 800, sigma: 0.06, box: { min: [0, 0, 0], max: [1, 1, 1] } }], others: [3000, 1200, 900].map((area) => ({ area, box: { min: [0, 0, 0], max: [1, 1, 1] } })) })
  // The noisy face the largest, as a shiny plate's top: judged against the others, not a median it sets itself.
  const top = noisyCandidates({ regions: [face(0.047, 2700), face(0.016, 460), face(0.017, 440), face(0.016, 290)] })
  assert.deepEqual([top.faces.map((x) => x.area), top.rest], [[2700], 0.016])
  assert.equal(noisyCandidates({ regions: [face(0.012, 3000), face(0.014, 1200), face(0.013, 900)] }), null)
  // A scan quiet all over: under 0.02 mm a face is not said, whatever the rest.
  assert.equal(noisyCandidates({ regions: [face(0.004, 3000), face(0.005, 1200), face(0.015, 900)] }), null)
  assert.equal(noisyCandidates(null), null)
})

// A patch of points 20 × 20 mm, 0.25 mm apart, its height z(x, y) and noise of a spread, normals up.
function patch(height, spread, seed = 1) {
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  const pts = []
  for (let x = 0; x <= 20; x += 0.25) for (let y = 0; y <= 20; y += 0.25) pts.push([x, y, height(x, y) + spread * rand() * 1.732])
  const positions = new Float32Array(pts.flat())
  const normals = new Float32Array(pts.length * 3)
  for (let i = 0; i < pts.length; i++) normals[3 * i + 2] = 1
  return { count: pts.length, positions, normals }
}

test('the scatter read on the points: a shallow dome reads as quiet as a flat face, a shiny one does not', () => {
  const box = { min: [2, 2, -5], max: [18, 18, 5] }
  const flat = localScatter(patch(() => 0, 0.012), box)
  // A dome rising 3 mm over 70 mm, as the bench cover's: its plane fit's sigma is its curve, its scatter is not.
  const dome = localScatter(patch((x, y) => 3 - ((x - 10) ** 2 + (y - 10) ** 2) / 400, 0.012), box)
  const shiny = localScatter(patch(() => 0, 0.06), box)
  assert.ok(Math.abs(flat - 0.012) < 0.004, `flat ${flat}`)
  assert.ok(Math.abs(dome - flat) < 0.003, `dome ${dome} against ${flat}`)
  assert.ok(shiny > 0.045, `shiny ${shiny}`)
  assert.equal(localScatter(patch(() => 0, 0.01), { min: [50, 50, 50], max: [60, 60, 60] }), null, 'no points there')
  // Said for the shiny face alone, against the scan's own scatter.
  const candidates = { rest: 0.012, faces: [{ area: 900, sigma: 0.05, box }, { area: 800, sigma: 0.07, box }], others: [{ area: 3000, box }] }
  const said = noisySummary(candidates, [dome, shiny, flat], 0.05)
  assert.deepEqual(said, { faces: 1, area: 800, sigma: Math.round(shiny * 1000) / 1000, rest: Math.round(flat * 1000) / 1000, boxes: [box] }, 'the others read the same way set the measure, not a scan noise the noisy face raised')
  assert.equal(noisySummary(candidates, [dome, null, flat], 0.012), null)
  // No other face read: the scan's noise is the measure.
  assert.equal(noisySummary({ ...candidates, others: [] }, [dome, shiny], 0.012).rest, 0.012)
})

test('the sides no scan showed as a face', () => {
  const ends = [{ from: ['face', 'face'] }, { from: ['face', 'bounds'] }, { from: ['bounds', 'face'] }]
  assert.deepEqual(unseenSides(ends), ['+y', '-z'])
  assert.deepEqual(unseenSides(undefined), [])
})

test('the advice as numbers for the page: noisy faces, sprayed or not; a missing share past 5 %', () => {
  const noisy = { faces: 2, area: 1500, sigma: 0.06, rest: 0.012, boxes: [] }
  assert.deepEqual(scanAdvice({ noisy, sprayMm: null }), [{ kind: 'noisy', faces: 2, area: 1500, sigma: 0.06, rest: 0.012, sprayed: false }])
  assert.equal(scanAdvice({ noisy, sprayMm: 0.02 })[0].sprayed, true)
  assert.deepEqual(scanAdvice({ noisy: { ...noisy, boxes: [{ min: [0, 0, 0], max: [1, 1, 1] }] } })[0].boxes.length, 1, 'where, for the places to scan again (Y91)')
  assert.deepEqual(scanAdvice({ inferredPct: 17.1, unseen: ['-z', 'down'] }), [{ kind: 'missing', pct: 17, unseen: ['-z'] }])
  assert.deepEqual(scanAdvice({ inferredPct: 3.2 }), [])
  assert.deepEqual(scanAdvice(), [])
})
