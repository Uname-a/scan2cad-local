// SPDX-License-Identifier: AGPL-3.0-only
// Where the markers go (capture/planmarkers.js, CAPTURE.md Y95): on the part, a
// mat or a frame by its size; a layout that passes the check of Y66.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxSoup, carrierFor, planMarkers, planSay } from '../src/capture/planmarkers.js'
import { checkLayout } from '../src/capture/layout.js'
import { translatorFor } from '../src/locale.js'
import { pictureOf, sidesOf } from '../public/app/markerpicture.js'

const checked = (r) => checkLayout(r.dots.map((d) => ({ p: d.p, n: d.n })), { markerSize: 6 }).findings.map((f) => f.kind)

test('on what the dots go, by the part’s size', () => {
  assert.equal(carrierFor([300, 200, 100]), 'part')
  assert.equal(carrierFor([60, 40, 30]), 'mat')
  assert.equal(carrierFor([200, 120, 4]), 'frame')
  assert.equal(carrierFor([4, 60, 40]), 'frame')
})

test('a box’s skin faces out', () => {
  const s = boxSoup([0, 0, 0], [2, 3, 4])
  let volume = 0
  for (let i = 0; i < s.length; i += 9) {
    const [a, b, c] = [s.slice(i, i + 3), s.slice(i + 3, i + 6), s.slice(i + 6, i + 9)]
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  assert.equal(volume, 24)
})

test('a large part: dots on itself, flat and off the edges, every view with five, and nothing for the check to find', () => {
  const r = planMarkers({ size: [260, 180, 120] })
  assert.equal(r.on, 'part')
  assert.deepEqual([checked(r), r.findings, r.short], [[], 0, 0])
  assert.ok(r.dots.length >= 15 && r.dots.length < 90, `${r.dots.length} dots`)
  for (const d of r.dots) {
    // On one face, 4.5 mm or more from its edges.
    const off = d.p.map((v, a) => Math.min(v, r.size[a] - v)).sort((x, y) => x - y)
    assert.ok(off[0] <= 0.05 && off[1] >= 4, JSON.stringify(d))
  }
  assert.ok(new Set(r.dots.map((d) => d.n.join())).size === 6, 'on every side')
  assert.match(translatorFor('en').t(planSay(r)[0].key, planSay(r)[0].vars), /^On the part itself: \d+ dots, about \d+ mm/)
})

test('a small part: a mat round it, some dots standing up beside a tall one; a thin one: a frame with standing sides', () => {
  const low = planMarkers({ size: [50, 40, 30] })
  assert.equal(low.on, 'mat')
  assert.deepEqual([checked(low), low.short, low.dots.some((d) => d.up)], [[], 0, false])
  assert.ok(low.dots.every((d) => d.p[2] === 0 && (d.p[0] < -8 || d.p[0] > 58 || d.p[1] < -8 || d.p[1] > 48)), 'none under the part')
  const tall = planMarkers({ size: [40, 40, 75] })
  assert.ok(tall.dots.some((d) => d.up) && planSay(tall).length === 3)
  assert.deepEqual(checked(tall), [])
  const thin = planMarkers({ size: [120, 80, 4] })
  assert.equal(thin.on, 'frame')
  assert.deepEqual([checked(thin), thin.short], [[], 0])
  // Enough on its standing sides for either face's scan to be placed by them.
  assert.ok(thin.dots.filter((d) => d.up).length >= 5, `${thin.dots.filter((d) => d.up).length} standing`)
  const large = planMarkers({ size: [1500, 900, 600] })
  assert.ok(large.many >= 500 && !large.dots.length && planSay(large).length === 1)
  assert.throws(() => planMarkers({ size: [10, 0, 5] }), /length, width and height/)
})

test('the picture: each dot once, on the side it faces, all sides at one scale', () => {
  const r = planMarkers({ size: [120, 90, 100] })
  const sides = sidesOf(r)
  assert.deepEqual(sides.flatMap((s) => s.dots.map((d) => d.n)).sort((a, b) => a - b), r.dots.map((_, i) => i + 1))
  // From the back the part's right is on the left.
  const back = sides.find((s) => s.look.id === 'back')
  assert.ok(back.dots.every((d) => d.x === -r.dots[d.n - 1].p[0] && r.dots[d.n - 1].n[1] === 1))
  const svg = pictureOf(r)
  assert.equal(svg.match(/<circle/g).length, r.dots.length)
  assert.ok(!/NaN|Infinity/.test(svg) && svg.includes('From above'))
})
