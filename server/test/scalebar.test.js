// SPDX-License-Identifier: AGPL-3.0-only
// The scale bar's length and the box's words (public/scalebar.js, STUDIO.md W47).
import test from 'node:test'
import assert from 'node:assert/strict'
import { barFor, boxText, plainLength, sidesOf } from '../public/scalebar.js'

test('a plain length: 1, 2 or 5, at any size, never more than asked', () => {
  for (const [most, is] of [[1, 1], [1.99, 1], [2, 2], [4.9, 2], [5, 5], [9.99, 5], [10, 10], [37, 20], [64, 50], [120, 100], [999, 500], [1000, 1000], [0.3, 0.2], [0.05, 0.05], [0.0123, 0.01], [2540, 2000]]) assert.equal(plainLength(most), is, `${most}`)
  for (const none of [0, -1, NaN, Infinity, undefined]) assert.equal(plainLength(none), 0)
})

test('the bar follows the zoom: as long on the screen as its length is, never too short to see nor too long', () => {
  let was = Infinity
  for (let mm = 10; mm > 1e-4; mm *= 0.93) {
    const bar = barFor(mm, 120)
    assert.ok(Math.abs(bar.px * mm - bar.mm) < 1e-9)
    assert.ok(bar.px <= 120 + 1e-6 && bar.px >= 47, `${bar.px} px`)
    assert.ok(bar.mm <= was)
    was = bar.mm
  }
  assert.equal(barFor(0), null)
  assert.equal(barFor(NaN), null)
})

test('a part read in the wrong units has another bar altogether', () => {
  // The same view of a part 100 long, read as mm and as inches.
  assert.equal(barFor(100 / 400).mm, 20)
  assert.equal(barFor((100 * 25.4) / 400).mm, 500)
})

test('the box beside the name', () => {
  assert.equal(boxText([110.7, 42, 30]), '110.7 × 42 × 30 mm')
  assert.equal(boxText([110.6832, 42.04, 29.96]), '110.7 × 42 × 30 mm')
  assert.equal(boxText([4.3579, 0.25, 12]), '4.36 × 0.25 × 12 mm')
  assert.equal(boxText(sidesOf({ min: [-1, 0, 2], max: [9, 5, 2.5] })), '10 × 5 × 0.5 mm')
  for (const none of [null, undefined, [], [1, NaN, 2], sidesOf(null)]) assert.equal(boxText(none), '')
})
