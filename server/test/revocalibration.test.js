// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner's own calibration (CAPTURE.md Y111): a made-up rig written in the
// layout of docs/capture-frames-file.md, read back. Two cameras turned in
// towards each other with lenses of their own, laser lines that are known
// planes, and a single line that is a known sheet: a point seen through the
// files must land on the plane or sheet it came from. The serial in the file's
// head must never come out, and what is not the layout must be refused.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { readCalibration, sectionFor, toStraight, toRaw, partnerOf, pointOfPair, pointOnSheet } from '../src/capture/brands/revopoint/calibration.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)

const F = 1820.98, CY = 599.52, CXL = 384.6, B = 128.545, CXR = 1200.76
const SERIAL = 'MADEUPSERIAL12345' // 17 characters, as the scanner's
const STAMP = '20261118173159'

const f32 = (vals) => { const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeFloatLE(v, 4 * i)); return b }
const rotY = (deg) => { const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c] }
const mul = (a, b) => Array.from({ length: 9 }, (_, n) => { const r = Math.floor(n / 3), c = n % 3; return a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c] })
// M takes a straightened pixel to a ray of the camera as it is: a rotation times the straightened camera's inverse.
const kInv = (cx) => [1 / F, 0, -cx / F, 0, 1 / F, -CY / F, 0, 0, 1]
const LENS_L = { cx: 793.56, cy: 596.32, fx: 1824.94, fy: 1824.94, k: [-0.061, 0.094, 0.00007, -0.0005, -0.002], M: mul(rotY(10.5), kInv(CXL)) }
const LENS_R = { cx: 806.2, cy: 601.1, fx: 1822.1, fy: 1822.3, k: [-0.058, 0.088, -0.0001, 0.0003, -0.001], M: mul(rotY(-10.5), kInv(CXR)) }
function mapparam(l) {
  const b = Buffer.alloc(148)
  ;[1200, 1600, 5].forEach((v, i) => b.writeInt32LE(v, 4 * i))
  ;[1, 0, 0, 0, 1, 0, 0, 0, 1, l.cx, l.cy, l.fx, l.fy, ...l.k, 0, 0, 0, 0, 0, 0, 0, ...l.M].forEach((v, i) => b.writeFloatLE(v, 12 + 4 * i))
  return b
}

// A laser line as a plane X = slope·Z + x0 in the left straightened camera. Its partner, forward (left column to
// right) and backward, is then a straight line in the column: d·u + f, the curved terms zero.
const PLANES = [[-0.35, 60], [-0.3, 75], [-0.25, 90]]
function partnerCoefs([slope, x0], forward) {
  // forward: uR = uL - cxL + cxR - F·B·((uL - cxL)/F - slope)/x0
  const k = B / x0
  if (forward) return [0, 0, 0, 1 - k, 0, -CXL + CXR + k * CXL + F * k * slope]
  // backward, from the right picture: X - B = slope·Z + x0 - B, the same form with x0 - B and the centres swapped.
  const k2 = -B / (x0 - B)
  return [0, 0, 0, 1 - k2, 0, -CXR + CXL + k2 * CXR + F * k2 * slope]
}
const CORNERS = [647.8, 30.9, 661.7, 1183.1, 877.9, 1750.5, 850.8, -522.1]
function lineRecord(plane, forward) {
  const c = partnerCoefs(plane, forward)
  const out = []
  for (let k = 0; k < 5; k++) out.push(240 * k, 240 * (k + 1), ...c)
  return [...out, ...CORNERS]
}
// The single line: a sheet X = a·Y² + b·Y·Z + c·Z² + d·Y + e·Z + f, in mm.
const SHEET = [1.254e-6, 8.035e-7, -5.02e-7, 0.01176, 0.0303, 48.131]
const sheetX = (s, Y, Z) => s[0] * Y * Y + s[1] * Y * Z + s[2] * Z * Z + s[3] * Y + s[4] * Z + s[5]

function section(number, kind, records) {
  const doubles = records[0].length, lines = records.length / 2
  const head = Buffer.from([10, 0, 0, 0, kind, lines, doubles, number, 2, 4])
  head.writeUInt16LE(records.length * doubles * 8, 2)
  const body = Buffer.alloc(records.length * doubles * 8)
  records.flat().forEach((v, i) => body.writeDoubleLE(v, 8 * i))
  return Buffer.concat([head, body])
}
function metroExtra({ sections } = {}) {
  const head = Buffer.alloc(34)
  head.write(SERIAL, 0, 'latin1')
  head.write(STAMP, 18, 'latin1')
  const secs = sections ?? [
    section(0, 1, [...PLANES.map((p) => lineRecord(p, true)), ...PLANES.map((p) => lineRecord(p, false))]),
    section(1, 1, [...PLANES.map((p) => lineRecord(p, true)), ...PLANES.map((p) => lineRecord(p, false))]),
    section(2, 2, [lineRecord(PLANES[0], true), lineRecord(PLANES[1], true), lineRecord(PLANES[0], false), lineRecord(PLANES[1], false)]),
    section(3, 3, [[...SHEET, ...CORNERS], [...SHEET.slice(0, 5), SHEET[5] - B, ...CORNERS]]),
  ]
  head[32] = 8
  head[33] = secs.length
  return Buffer.concat([head, ...secs])
}
function makeParam({ extra = metroExtra(), skip = [] } = {}) {
  const dir = tempDir('s2c-calibration-')
  const p = path.join(dir, 'param')
  fs.mkdirSync(p)
  const files = {
    'Pl.bin': f32([0, F, 0, CXL, 0, F, CY, 0, 0, 1]),
    'Q.bin': f32([1, 0, 0, -CXL, 0, 1, 0, -CY, 0, 0, 0, F, 0, 0, 1 / B, (CXR - CXL) / B]),
    'mapparamL.bin': mapparam(LENS_L),
    'mapparamR.bin': mapparam(LENS_R),
    'metroExtra.bin': extra,
  }
  for (const [name, b] of Object.entries(files)) if (!skip.includes(name)) fs.writeFileSync(path.join(p, name), b)
  return dir
}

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
  PLANES.forEach(([slope, x0], k) => {
    for (const Z of [210, 300, 400]) for (const Y of [-80, 0, 90]) {
      const X = slope * Z + x0
      const ul = (F * X) / Z + CXL, ur = (F * (X - B)) / Z + cal.pair.cxRight, v = (F * Y) / Z + CY
      assert.ok(Math.abs(partnerOf(sec.forward[k], ul, v) - ur) < 1e-3, `line ${k} forward at Z ${Z}`)
      assert.ok(Math.abs(partnerOf(sec.backward[k], ur, v) - ul) < 1e-3, `line ${k} backward at Z ${Z}`)
      const p = pointOfPair(cal.pair, ul, partnerOf(sec.forward[k], ul, v), v)
      assert.ok(Math.abs(p[0] - (slope * p[2] + x0)) < 1e-3, `line ${k}: the point is off its plane`)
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
  const nan = metroExtra()
  nan.writeDoubleLE(NaN, 34 + 10 + 16)
  refused({ extra: nan }, /numbers that are not/)
})
