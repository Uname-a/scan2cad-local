// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The marker layout checked (CAPTURE.md Y66) on made-up layouts: look-alike groups, rows, dots too close, stretches
// with too few, and each marker by how well the frames saw it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkLayout } from '../src/capture/layout.js'
import { madeUpScan, seeded } from '../src/capture/trackbench.js'

const rnd = seeded(11)
const DOTS = []
while (DOTS.length < 140) {
  const p = [rnd() * 260 - 130, rnd() * 260 - 130, rnd() * 20]
  if (DOTS.every((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) > 9)) DOTS.push(p)
}
const kinds = (r) => r.findings.map((f) => f.kind)
const near = (a, b, mm) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < mm

test('dots laid out at random, closely enough: nothing to say', () => {
  const r = checkLayout(DOTS)
  assert.deepEqual(kinds(r), [])
  assert.equal(r.markers.length, DOTS.length)
})

test('a group laid out as another 300 mm away: named, with where the other is and where one more dot settles it', () => {
  const five = [[0, 0, 0], [30, 5, 0], [10, 40, 0], [-25, 20, 0], [5, -30, 0]]
  const layout = [...five, ...five.map((p) => [p[0] + 300, p[1], p[2]]), [60, -60, 0], [-60, -55, 0], [70, 60, 0], [360, -60, 0], [240, 65, 0]]
  const r = checkLayout(layout)
  const f = r.findings.find((x) => x.kind === 'look-alike')
  assert.ok(f, JSON.stringify(kinds(r)))
  const mine = f.at[0] < 150 ? [0, 0] : [300, 0]
  assert.ok(near(f.rivalAt, [300 - mine[0], 0, 0].map((x, k) => x + (k === 1 ? 7 : 0)), 40), JSON.stringify(f.rivalAt))
  assert.equal(Math.round(f.apartMm / 100), 3)
  // One more dot where the group has none: not on a dot.
  assert.ok(layout.every((p) => !near(p, f.add, 5)))
})

test('dots in a row: named, with a place off the line for one more', () => {
  const row = Array.from({ length: 6 }, (_, k) => ({ p: [k * 15, 0, 0], n: [0, 0, 1] }))
  const r = checkLayout(row)
  const f = r.findings.find((x) => x.kind === 'row')
  assert.ok(f, JSON.stringify(kinds(r)))
  assert.equal(f.dots.length, 6)
  assert.ok(Math.abs(f.add[1]) >= 10 && Math.abs(f.add[2]) < 1e-6, JSON.stringify(f.add))
})

test('two dots nearer than a marker is wide: named, as one marker twice when no frame saw both', () => {
  const r = checkLayout([...DOTS, [DOTS[0][0] + 3, DOTS[0][1], DOTS[0][2]]])
  const f = r.findings.find((x) => x.kind === 'too-close')
  assert.ok(f)
  assert.deepEqual(f.dots, [0, DOTS.length])
  assert.equal(f.apartMm, 3)
  assert.equal(f.together, null)
})

test('a stretch with too few dots: named where it is', () => {
  const r = checkLayout([...DOTS, [600, 0, 0], [615, 10, 0], [605, 25, 0]])
  const f = r.findings.find((x) => x.kind === 'too-few')
  assert.ok(f && near(f.at, [606, 12, 0], 30), JSON.stringify(r.findings))
  assert.equal(f.fewest, 3)
})

test('with the frames: each marker seen in the frames it faced, one never seen named poor', () => {
  const scan = madeUpScan({ dots: DOTS, frames: 200 })
  // The dot nearest the middle, seen by most frames, taken out of every frame, as a dirty sticker.
  const h = DOTS.reduce((b, d, i) => (Math.hypot(d[0], d[1]) < Math.hypot(DOTS[b][0], DOTS[b][1]) ? i : b), 0)
  const hidden = DOTS[h]
  const frames = scan.map((f) => ({ pose: f.truth, seen: f.markers }))
  for (const f of frames) {
    f.seen = f.seen.filter((m) => {
      const w = [0, 1, 2].map((i) => f.pose[4 * i] * m.position[0] + f.pose[4 * i + 1] * m.position[1] + f.pose[4 * i + 2] * m.position[2] + f.pose[4 * i + 3])
      return !near(w, hidden, 1)
    })
  }
  const r = checkLayout(DOTS, { frames })
  const seen = r.markers.filter((m) => m.seen > 0)
  assert.ok(seen.length > 100)
  assert.ok(seen.every((m) => m.scatter < 0.1), 'sightings within their noise')
  const good = r.markers.filter((m) => m.quality === 'good').length
  assert.ok(good > 0.8 * seen.length, `${good} good of ${seen.length}`)
  assert.equal(r.markers[h].seen, 0)
  assert.ok(r.markers[h].faced > 50, String(r.markers[h].faced))
  assert.equal(r.markers[h].quality, 'poor')
  assert.equal(r.markers.filter((m) => m.quality === 'poor').length, 1)
  assert.ok(r.reach > 50 && r.reach < 200, String(r.reach))
})
