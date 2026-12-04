// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Points from the scanner's pictures (CAPTURE.md Y106, Y28, Y29): line centres
// found on drawn ridges of known place, and whole laser frames drawn by the
// made-up scanner (revorig.js) of lines lighting a known surface, then worked
// back into points. Each point must land on that surface and on the plane of
// the line it was named as; a surface out of range must give no points at all,
// not wrong ones.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { lineCentres, nearestOnRow, centreAt } from '../src/capture/centres.js'
import { readCalibration } from '../src/capture/brands/revopoint/calibration.js'
import { pointsOfFrame, laserPictures } from '../src/capture/brands/revopoint/lines.js'
import { removeMade } from './revoproject.js'
import { makeParam, metroExtra, lineSection, section, renderFrame, planeLine, sheetLine, surface, step, offPlane, sheetX, CROSS17, PARALLEL15, SHEET, CORNERS, B } from './revorig.js'

after(removeMade)

const rig = () => readCalibration(makeParam({
  extra: metroExtra({ sections: [lineSection(0, 1, CROSS17), lineSection(1, 1, CROSS17.map(([s, x0, t]) => [s, x0, -t])), lineSection(2, 2, PARALLEL15), section(3, 3, [[...SHEET, ...CORNERS], [...SHEET.slice(0, 5), SHEET[5] - B, ...CORNERS]])] }),
}))
const median = (xs) => { const s = Float64Array.from(xs).sort(); return s[s.length >> 1] }
const each = (r, fn) => { for (let i = 0; i < r.points.length / 3; i++) fn([r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]], r.lines[i]) }

// ---------------------------------------------------------------- centres

test('a ridge is found to a fiftieth of a pixel, clipped white or not; dim and faint ones are left', () => {
  const W = 200
  const truth = [30.27, 61.5, 92.83, 140.1]
  const row = new Uint8Array(W).fill(12)
  const draw = (x0, peak, sigma = 1.3) => { for (let i = 0; i < W; i++) row[i] = Math.min(255, row[i] + Math.round(peak * Math.exp(-((i - x0) ** 2) / (2 * sigma * sigma)))) }
  draw(truth[0], 190)
  draw(truth[1], 600) // clipped white over three pixels
  draw(truth[2], 120, 2)
  draw(truth[3], 190)
  draw(175, 25) // too faint to be a line
  const pic = new Uint8Array(W * 3)
  pic.set(row, W)
  const rows = lineCentres(pic, W, 3, { rowFrom: 1, rowTo: 2 })
  assert.equal(rows[0], null, 'rows not asked for are not looked at')
  assert.equal(rows[1].length, 4, `found ${Array.from(rows[1])}`)
  rows[1].forEach((x, i) => assert.ok(Math.abs(x - truth[i]) < (i === 1 ? 0.05 : 0.02), `ridge ${i} at ${x}, truly ${truth[i]}`))
  // A line bloomed white over 16 pixels is still one centre, in its middle; a lit patch of 40 is none.
  const wide = new Uint8Array(W).fill(12)
  for (let i = 40; i < 56; i++) wide[i] = 255
  for (let i = 100; i < 140; i++) wide[i] = 200
  const wr = lineCentres(wide, W, 1)[0]
  assert.equal(wr.length, 1, `found ${Array.from(wr)}`)
  assert.ok(Math.abs(wr[0] - 47.5) < 0.01, `bloom centre ${wr[0]}`)
  assert.equal(nearestOnRow(rows, 1, 62.4, 1.5), rows[1][1])
  assert.equal(nearestOnRow(rows, 1, 64, 1.5), null)
  assert.equal(nearestOnRow(rows, 0, 62, 1.5), null)
})

test('between two rows, a line is placed where it crosses', () => {
  const rows = [Float64Array.from([10, 50]), Float64Array.from([11, 51])]
  assert.equal(centreAt(rows, 50.4, 0.25, 1.5), 50.25)
  assert.equal(centreAt([Float64Array.from([50]), Float64Array.from([53])], 50, 0.25, 1.5), 50, "a line that leaves: the nearer row")
  assert.equal(centreAt([Float64Array.from([50]), Float64Array.from([53])], 50, 0.75, 1.5), null)
  assert.equal(centreAt(rows, 10.2, 0, 1.5), 10)
  assert.equal(centreAt(rows, 30, 0.5, 1.5), null)
})

// ---------------------------------------------------------------- frames

test('cross lines on a tilted surface: nearly every centre placed, on the surface, each named as its own line', () => {
  const cal = rig()
  const on = surface(300, 0.1, -0.05)
  for (const [family, planes] of [[0, CROSS17], [1, CROSS17.map(([s, x0, t]) => [s, x0, -t])]]) {
    const r = pointsOfFrame(cal, laserPictures(renderFrame(cal, { family, lines: planes.map(planeLine), on })))
    assert.ok(r.counts.placed > 0.9 * r.counts.left, `family ${family}: placed ${r.counts.placed} of ${r.counts.left}`)
    const off = []
    each(r, (p, k) => {
      off.push(on.off(p))
      assert.ok(offPlane(planes[k], p) < 0.05, `family ${family}: a point named line ${k} is not on it`)
    })
    assert.ok(median(off) < 0.015, `family ${family}: median ${median(off)} mm off the surface`)
    assert.ok(Math.max(...off) < 0.1, `family ${family}: worst ${Math.max(...off)} mm`)
    assert.equal(new Set(r.lines).size, 17, 'all seventeen lines seen')
  }
})

test('parallel lines near and far in the range', () => {
  const cal = rig()
  for (const z0 of [220, 400]) {
    const on = surface(z0)
    const r = pointsOfFrame(cal, laserPictures(renderFrame(cal, { family: 4, lines: PARALLEL15.map(planeLine), on })))
    assert.ok(r.counts.placed > 0.9 * r.counts.left, `at ${z0}: placed ${r.counts.placed} of ${r.counts.left}`)
    const off = []
    each(r, (p, k) => { off.push(on.off(p)); assert.ok(offPlane(PARALLEL15[k], p) < 0.05) })
    assert.ok(median(off) < 0.015, `at ${z0}: median ${median(off)} mm`)
  }
})

test('lines a pixel or more off their curves, as from scan to scan, are still paired: the offset is read', () => {
  const cal = rig()
  const on = surface(300, 0.1, -0.05)
  // The laser moved 0.15 mm since calibrating: its lines sit about 1.6 pixels off the curves.
  const moved = CROSS17.map(([s, x0, t]) => [s, x0 + 0.15, t])
  const frame = renderFrame(cal, { family: 0, lines: moved.map(planeLine), on })
  const strict = pointsOfFrame(cal, laserPictures(frame), { search: 1.5 })
  assert.equal(strict.counts.placed, 0, 'held to 1.5 pixels of the curves, nothing pairs')
  const r = pointsOfFrame(cal, laserPictures(frame))
  assert.ok(r.counts.placed > 0.9 * r.counts.left, `placed ${r.counts.placed} of ${r.counts.left}`)
  assert.ok(Math.abs(r.shift.off + 1.64) < 0.1, `offset read as ${r.shift.off}`)
  const off = []
  each(r, (p, k) => { off.push(on.off(p)); assert.ok(offPlane(moved[k], p) < 0.05, 'named its own line') })
  assert.ok(median(off) < 0.015, `median ${median(off)} mm`)
  // Known from the frames before, the offset stands in for a frame that cannot read its own (here a sliver of one).
  const sliver = Buffer.from(frame)
  sliver.fill(12, 1600 * 40, 1600 * 1200)
  sliver.fill(12, 1600 * 1200 + 1600 * 40, 2 * 1600 * 1200)
  assert.equal(pointsOfFrame(cal, laserPictures(sliver)).counts.placed, 0, 'too few centres to read the offset')
  const helped = pointsOfFrame(cal, laserPictures(sliver), { shift: r.shift })
  // At the picture's top edge many lines' partners are out of the right picture: a hundred or so pair, all rightly.
  assert.ok(helped.counts.placed > 100, `placed ${helped.counts.placed} of ${helped.counts.left}`)
  each(helped, (p, k) => assert.ok(offPlane(moved[k], p) < 0.05, 'named its own line'))
  assert.deepEqual(helped.shift, r.shift)
})

test('a line with rows missing, as on a dark surface, is still placed', () => {
  const cal = rig()
  const on = surface(300)
  const frame = renderFrame(cal, { family: 4, lines: PARALLEL15.map(planeLine), on })
  // Every sixth row of the left picture dark: runs of five rows, under minRun, unless they carry on over the gaps.
  for (let y = 6; y < 1200; y += 6) frame.fill(12, y * 1600, (y + 1) * 1600)
  const r = pointsOfFrame(cal, laserPictures(frame))
  assert.ok(r.counts.placed > 0.9 * r.counts.left, `placed ${r.counts.placed} of ${r.counts.left}`)
  let worst = 0
  each(r, (p) => { worst = Math.max(worst, on.off(p)) })
  assert.ok(worst < 0.1, `worst ${worst} mm`)
})

test('across a step in the surface, no point is placed wrong', () => {
  const cal = rig()
  for (const on of [step(250, 340, -20), step(200, 420, 10)]) {
    const r = pointsOfFrame(cal, laserPictures(renderFrame(cal, { family: 0, lines: CROSS17.map(planeLine), on })))
    assert.ok(r.counts.placed > 0.8 * r.counts.left, `placed ${r.counts.placed} of ${r.counts.left}`)
    let worst = 0, far = 0
    each(r, (p) => { const d = on.off(p); worst = Math.max(worst, d); if (d > 0.2) far++ })
    // Only where two lines fall on nearly the same pixels (a step can line them up) is a point a little off: the
    // wholly merged ridges are dropped by their width, the partly merged few remain.
    assert.ok(worst < 0.6, `a point ${worst} mm from either level`)
    assert.ok(far < 0.003 * r.counts.placed, `${far} of ${r.counts.placed} points more than 0.2 mm off`)
  }
})

test('the single line: from both pictures by default, or on its sheet as Revo Scan does', () => {
  const cal = rig()
  const on = surface(300, -0.08, 0.04)
  const frame = renderFrame(cal, { family: 2, lines: [sheetLine()], on })
  const run = (single) => {
    const r = pointsOfFrame(cal, laserPictures(frame), single ? { single } : {})
    assert.ok(r.counts.placed > 0.95 * r.counts.left, `${single}: placed ${r.counts.placed} of ${r.counts.left}`)
    const off = [], sheet = []
    each(r, (p) => { off.push(on.off(p)); sheet.push(Math.abs(p[0] - sheetX(SHEET, p[1], p[2]))) })
    return { off: median(off), sheet: Math.max(...sheet) }
  }
  const stereo = run(), onSheet = run('sheet'), both = run('both')
  assert.ok(stereo.off < 0.012, `stereo: median ${stereo.off} mm`)
  assert.ok(onSheet.sheet < 1e-3 && both.sheet < 1e-3, 'sheet and both keep to the sheet')
  // One camera and the laser are only some 48 mm apart: on the sheet alone, about twice the scatter of both.
  assert.ok(onSheet.off < 0.03 && both.off < 0.6 * onSheet.off, `sheet ${onSheet.off}, both ${both.off}`)
})

test('a laser drifted off its sheet: the single line from both pictures stays right, on the sheet it does not', () => {
  const cal = rig()
  const on = surface(300)
  const drifted = [...SHEET.slice(0, 5), SHEET[5] + 0.03]
  const frame = renderFrame(cal, { family: 2, lines: [sheetLine(drifted)], on })
  const off = (single) => {
    const r = pointsOfFrame(cal, laserPictures(frame), { single })
    const d = []
    each(r, (p) => d.push(on.off(p)))
    return median(d)
  }
  assert.ok(off('stereo') < 0.012, `stereo ${off('stereo')} mm`)
  assert.ok(off('sheet') > 0.1, `sheet ${off('sheet')} mm: 0.03 mm of drift becomes some tenths along the ray`)
})

test('a surface out of range gives no points, not wrong ones', () => {
  const cal = rig()
  for (const [family, lines] of [[0, CROSS17.map(planeLine)], [4, PARALLEL15.map(planeLine)], [2, [sheetLine()]]]) {
    const r = pointsOfFrame(cal, laserPictures(renderFrame(cal, { family, lines, on: surface(700) })))
    assert.ok(r.counts.left > 500, 'the lines are seen')
    assert.equal(r.counts.placed, 0, `family ${family}: ${r.counts.placed} points placed at 700 mm`)
  }
})

test("a frame of a family the calibration lacks is said so; a short frame is refused", () => {
  const cal = rig()
  const r = pointsOfFrame(cal, laserPictures(renderFrame(cal, { family: 7, lines: [planeLine(CROSS17[8])], on: surface(300) })))
  assert.equal(r.unknown, true)
  assert.equal(r.points.length, 0)
  assert.throws(() => laserPictures(Buffer.alloc(1000)), (e) => e.code === 'frame-short')
})
