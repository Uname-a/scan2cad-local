// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner's own calibration (CAPTURE.md Y111): a made-up rig written in the
// layout of docs/capture-frames-file.md, read back. Two cameras turned in
// towards each other with lenses of their own, laser lines that are known
// planes, and a single line that is a known sheet: a point seen through the
// files must land on the plane or sheet it came from. The serial in the file's
// head must never come out, and what is not the layout must be refused.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readCalibration, sectionFor, toStraight, toRaw, partnerOf, pointOfPair, pointOnSheet } from '../src/capture/brands/revopoint/calibration.js'
import { removeMade } from './revoproject.js'
import { F, CY, CXL, B, CXR, LENS_L, LENS_R, SERIAL, PLANES, PARALLEL, SHEET, sheetX, metroExtra, makeParam, lineSection } from './revorig.js'

after(removeMade)

// ---------------------------------------------------------------- tests

test('the calibration is read whole: the pair, both lenses, every section, the single sheet and its date', () => {
  const cal = readCalibration(makeParam())
  assert.equal(cal.calibratedAt, '2026-11-18T17:31:59')
  assert.ok(Math.abs(cal.pair.f - F) < 1e-3 && Math.abs(cal.pair.cy - CY) < 1e-3)
  assert.ok(Math.abs(cal.pair.baseline - B) < 1e-3, `baseline ${cal.pair.baseline}`)
  assert.ok(Math.abs(cal.pair.cxRight - CXR) < 1e-2, `right centre ${cal.pair.cxRight}`)
  assert.ok(Math.abs(cal.left.fx - LENS_L.fx) < 1e-2 && Math.abs(cal.right.k[0] - LENS_R.k[0]) < 1e-6)
  assert.deepEqual(cal.sections.map((s) => [s.lines, s.family, s.forward.length, s.backward.length]), [['cross', 0, 3, 3], ['cross', 1, 3, 3], ['parallel', 4, 2, 2], ['single', 2, 1, 1]])
  assert.equal(cal.sections[0].forward[1].bands.length, 5)
  assert.deepEqual(cal.sections[0].forward[1].bands[2].lo, 480)
  assert.deepEqual(cal.sections[2].forward[0].corners, [[647.8, 30.9], [661.7, 1183.1], [877.9, 1750.5], [850.8, -522.1]])
  assert.deepEqual(cal.single.left, SHEET)
  assert.ok(Math.abs(cal.single.right[5] - (SHEET[5] - B)) < 1e-9)
  assert.equal(sectionFor(cal, 4), cal.sections[2])
  assert.equal(sectionFor(cal, 2), null, 'the single line has a sheet, not partners')
  // The family comes from each section's own kind, not its place: parallel first still serves family 4.
  const reordered = readCalibration(makeParam({ extra: metroExtra({ sections: [lineSection(0, 2, PARALLEL), lineSection(1, 1, PLANES), lineSection(2, 1, PLANES)] }) }))
  assert.deepEqual(reordered.sections.map((s) => [s.lines, s.family]), [['parallel', 4], ['cross', 0], ['cross', 1]])
  assert.equal(reordered.single, null)
  assert.ok(!JSON.stringify(cal).includes(SERIAL) && !JSON.stringify(cal).includes('MADEUP'), 'the serial never comes out')
})

test('a pixel goes to the straightened picture and back, on both cameras, anywhere on the picture', () => {
  const cal = readCalibration(makeParam())
  for (const lens of [cal.left, cal.right]) for (let x = 0; x <= 1600; x += 200) for (let y = 0; y <= 1200; y += 200) {
    const [u, v] = toStraight(lens, x, y)
    const [x2, y2] = toRaw(lens, u, v)
    assert.ok(Math.hypot(x2 - x, y2 - y) < 1e-6, `(${x}, ${y}) came back at (${x2}, ${y2})`)
  }
  // A point in space seen through both lenses lands on one row of the straightened pair, at its depth.
  const P = [20, -35, 280]
  const see = (lens, X) => toRaw(lens, (F * X) / P[2] + (lens === cal.left ? CXL : cal.pair.cxRight), (F * P[1]) / P[2] + CY)
  const [xl, yl] = see(cal.left, P[0]), [xr, yr] = see(cal.right, P[0] - B)
  const [ul, vl] = toStraight(cal.left, xl, yl), [ur, vr] = toStraight(cal.right, xr, yr)
  assert.ok(Math.abs(vl - vr) < 1e-6, 'one row for both')
  const back = pointOfPair(cal.pair, ul, ur, vl)
  assert.ok(Math.hypot(back[0] - P[0], back[1] - P[1], back[2] - P[2]) < 1e-3, `came back at ${back}`)
})

test("a line's curve finds its partner both ways, and the point lands on that line's plane", () => {
  const cal = readCalibration(makeParam())
  const sec = sectionFor(cal, 0)
  PLANES.forEach(([slope, x0, tilt], k) => {
    for (const Z of [210, 300, 400]) for (const Y of [-80, 0, 90]) {
      const X = slope * Z + x0 + tilt * Y
      const ul = (F * X) / Z + CXL, ur = (F * (X - B)) / Z + cal.pair.cxRight, v = (F * Y) / Z + CY
      assert.ok(Math.abs(partnerOf(sec.forward[k], ul, v) - ur) < 1e-3, `line ${k} forward at Z ${Z}`)
      assert.ok(Math.abs(partnerOf(sec.backward[k], ur, v) - ul) < 1e-3, `line ${k} backward at Z ${Z}`)
      const p = pointOfPair(cal.pair, ul, partnerOf(sec.forward[k], ul, v), v)
      assert.ok(Math.abs(p[0] - (slope * p[2] + x0 + tilt * p[1])) < 1e-3, `line ${k}: the point is off its plane`)
    }
  })
  // Rows above and below the bands take the nearest band.
  assert.ok(Number.isFinite(partnerOf(sec.forward[0], 500, -10)) && Number.isFinite(partnerOf(sec.forward[0], 500, 1300)))
  assert.equal(pointOfPair(cal.pair, 100, 1500, 600), null, 'a pair behind the cameras has no point')
})

test('the single line needs one camera: the ray meets the sheet', () => {
  const cal = readCalibration(makeParam())
  for (const Z of [200, 300, 410]) for (const Y of [-100, 0, 120]) {
    const X = sheetX(SHEET, Y, Z)
    const u = (cal.pair.f * X) / Z + cal.pair.cxLeft, v = (cal.pair.f * Y) / Z + cal.pair.cy
    const p = pointOnSheet(cal.pair, cal.single.left, u, v)
    assert.ok(Math.hypot(p[0] - X, p[1] - Y, p[2] - Z) < 1e-6, `(${X}, ${Y}, ${Z}) came back at ${p}`)
  }
  // A ray that runs beside the sheet and never meets it in front has no point.
  assert.equal(pointOnSheet(cal.pair, [0, 0, 0, 0, 0, 50], CXL, CY), null)
})

test('what is not the layout is refused in words, not guessed at', () => {
  const refused = (opts, re) => assert.throws(() => readCalibration(makeParam(opts)), (e) => e.code === 'calibration-unreadable' && re.test(e.message))
  refused({ skip: ['metroExtra.bin'] }, /no metroExtra\.bin/)
  refused({ skip: ['mapparamR.bin'] }, /no mapparamR\.bin/)
  refused({ extra: Buffer.concat([metroExtra(), Buffer.from([0])]) }, /longer than its sections/)
  const late = metroExtra()
  late.write('2026111817315X', 18, 'latin1')
  refused({ extra: late }, /no calibration time/)
  const renumbered = metroExtra()
  renumbered[34 + 7] = 5
  refused({ extra: renumbered }, /section 0 is laid out/)
  const cut = metroExtra().subarray(0, 600)
  refused({ extra: cut }, /section 0 is laid out|longer/)
  const factory = metroExtra()
  factory[32] = 7
  refused({ extra: factory }, /version 7 .* not seen/)
  const nine = metroExtra()
  nine[32] = 9
  refused({ extra: nine }, /version 9 .* not seen/)
  const swapped = metroExtra()
  swapped[34 + 4] = 3 // a cross section that calls itself the single line
  refused({ extra: swapped }, /section 0 is laid out/)
  const nan = metroExtra()
  nan.writeDoubleLE(NaN, 34 + 10 + 16)
  refused({ extra: nan }, /numbers that are not/)
})
