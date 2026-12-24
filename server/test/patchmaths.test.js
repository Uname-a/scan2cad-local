// SPDX-License-Identifier: AGPL-3.0-only
// One fitted surface worked out in the page (public/studio/patchmaths.js, PARITY.md X23).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitPatch, heightAt, knotsOf, layOf, netFor, netLines, reachFor, weigh } from '../public/studio/patchmaths.js'

/** A wavy sheet of 60 × 30 mm, leaned over, with a scatter that is the same every run. */
function sheet(wave = (x, y) => 2 * Math.cos(x / 9) + 0.01 * y * y, scatter = 0) {
  const P = []
  let seed = 7
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const [c, s] = [Math.cos(0.4), Math.sin(0.4)]
  for (let x = -30; x <= 30; x++) for (let y = -15; y <= 15; y++) {
    const h = wave(x, y) + scatter * random()
    P.push(x + 100, y * c - h * s, y * s + h * c)
  }
  return Float32Array.from(P)
}

test('a B-spline’s weights at a place are none below nothing and make one together, at its ends the end height’s alone', () => {
  const K = knotsOf(7, [0, 10])
  const W = new Float64Array(4)
  for (const x of [0, 0.1, 2.5, 5, 9.99, 10]) {
    const first = weigh(K, 7, x, W)
    assert.ok(first >= 0 && first <= 3 && W.every((w) => w >= -1e-12))
    assert.ok(Math.abs(W.reduce((a, b) => a + b) - 1) < 1e-12, String(x))
  }
  assert.equal(weigh(K, 7, 10, W), 3)
  assert.deepEqual([...W], [0, 0, 0, 1])
})

test('a leaned sheet is laid along its long way, facing out, and a finer net lies nearer', () => {
  const P = sheet()
  const lay = layOf(P, { out: [0, -Math.sin(0.4), Math.cos(0.4)] })
  assert.ok(Math.abs(lay.u[0]) > 0.99 && lay.n[2] > 0.8)
  const [coarse, fine] = [{ u: 4, v: 4 }, { u: 14, v: 5 }].map((net) => fitPatch(P, { net, lay, smooth: 1e-6 }))
  assert.deepEqual([fine.net, coarse.net], [{ u: 14, v: 5 }, { u: 4, v: 4 }])
  assert.ok(coarse.rms > 0.3 && fine.rms < 0.02, `${coarse.rms} ${fine.rms}`)
  assert.ok(fine.worst >= fine.rms && fine.misses.length === P.length / 3)
})

test('scatter is not followed, and what is read of a flat sheet is flat past its edge too', () => {
  const flat = fitPatch(sheet(() => 0, 0.05), { net: { u: 6, v: 6 }, reach: 40 })
  assert.ok(flat.rms > 0.02 && flat.rms < 0.035, String(flat.rms))
  const [[u0, u1], [v0, v1]] = flat.ranges
  for (const [x, y] of [[u0, v0], [u1, v1], [0, 0]]) assert.ok(Math.abs(heightAt(flat, x, y)) < 0.15)
  assert.ok(Math.abs(u1 - u0 - 60 * 1.4) < 0.5)
})

test('the net it draws: a line a knot between the ends each way, and its border; too few places, no surface', () => {
  const got = fitPatch(sheet(), { net: { u: 8, v: 5 } })
  const { border, lines } = netLines(got, 10)
  assert.deepEqual([border.length, lines.length, lines[0].length], [4, 8 - 4 + 5 - 4, 11])
  assert.equal(fitPatch(new Float32Array(30), { net: { u: 4, v: 4 } }), null)
  // A flat sheet needs no more than the least; a wavy one more along its waves than its short way.
  assert.deepEqual(netFor(sheet(() => 0, 0.05)), { u: 4, v: 4 })
  const wavy = netFor(sheet())
  assert.ok(wavy.u >= 8 && wavy.u > wavy.v, JSON.stringify(wavy))
})

test('its edge dragged says how far it goes past the region, never less than to it', () => {
  // 100 mm of region with 10 %: 5 mm either side.
  assert.equal(reachFor([-55, 55], 10, 60), 20)
  assert.equal(reachFor([-55, 55], 10, 30), 0)
})
