// SPDX-License-Identifier: AGPL-3.0-only
// The scan's wall read across a sketch's line (studio/acrossmaths.js): a rib
// with draft on a floor, looked at from its line down, and a wall pulled up
// from its line; both with a scanner's noise.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTree } from '../public/mesh/meshtree.js'
import { acrossAt, draftOffer, leaningWay, looksOf, placesAlong, wallAcross } from '../public/studio/acrossmaths.js'
import { runsOf } from '../public/studio/thinmaths.js'

let seed = 11
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const noise = (s) => s * Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random())
/** A sheet of triangles about a mm wide, from a corner along two sides, looking along u × v, each corner off by some noise. */
function sheet(out, at, u, v, s) {
  const [nu, nv] = [u, v].map((x) => Math.ceil(Math.hypot(...x)))
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const l = Math.hypot(...n)
  const grid = Array.from({ length: (nu + 1) * (nv + 1) }, (_, i) => {
    const d = noise(s) / l
    return at.map((x, k) => x + ((i % (nu + 1)) / nu) * u[k] + (Math.floor(i / (nu + 1)) / nv) * v[k] + d * n[k])
  })
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const [a, b, c, d] = [j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i].map((x) => grid[x])
      out.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
}
const scanOf = (list) => {
  const P = Float32Array.from(list)
  const count = P.length / 9
  const at = new Float32Array(3 * count)
  for (let i = 0; i < P.length; i++) at[3 * Math.floor(i / 9) + (i % 3)] += P[i] / 3
  return { P, tree: buildTree({ count, positions: P, middles: { at } }) }
}
/** A rib along Y, 20 mm high on a floor 3 mm thick, so thick at its top and wider by the lean of each side; x: its middle. */
function rib(top, deg, s, x = 0) {
  const out = []
  const foot = top / 2 + 20 * Math.tan((deg * Math.PI) / 180)
  sheet(out, [x + foot, 0, 0], [0, 40, 0], [top / 2 - foot, 0, 20], s)
  sheet(out, [x - foot, 0, 0], [foot - top / 2, 0, 20], [0, 40, 0], s)
  sheet(out, [x - top / 2, 0, 20], [top, 0, 0], [0, 40, 0], s)
  for (const [a, b] of [[-30, x - foot], [x + foot, 30]]) sheet(out, [a, 0, 0], [b - a, 0, 0], [0, 40, 0], s)
  sheet(out, [-30, 0, -3], [0, 40, 0], [60, 0, 0], s)
  return scanOf(out)
}
const line = (a, b) => ({ kind: 'line', id: 1, a, b })
/** The rib's own plane: along it, and up. */
const middlePlane = { origin: [0, 0, 0], basisU: [0, 1, 0], basisV: [0, 0, 1], normal: [1, 0, 0] }
const read = (scan, sketch, how, way) => {
  const looks = looksOf(sketch, { how, way, reach: 25 })
  return wallAcross(looks.d, acrossAt(scan, looks.from, looks.along), { under: 30 })
}

test('a rib: its thickness at the line and its draft, and nothing on the line’s other side', () => {
  const sketch = { frame: middlePlane, entities: [line([2, 20], [38, 20])] }
  const got = read(rib(2, 1.5, 0.015), sketch, 'rib', -1)
  assert.ok(Math.abs(got.mm - 2) < 0.02, JSON.stringify(got))
  assert.ok(Math.abs(got.draftDeg - 1.5) < 0.08, JSON.stringify(got))
  assert.ok(Math.abs(got.off) < 0.02 && got.spread < 0.05)
  assert.equal(draftOffer(got.draftDeg), 1.5)
  assert.equal(read(rib(2, 1.5, 0.015), sketch, 'rib', 1), null)
})
test('a straight one has no draft, and the line beside its middle is told', () => {
  const got = read(rib(3, 0, 0.02, 1), { frame: middlePlane, entities: [line([2, 20], [38, 20])] }, 'rib', -1)
  assert.equal(got.draftDeg, 0)
  assert.ok(Math.abs(got.mm - 3) < 0.02 && Math.abs(got.off - 1) < 0.02, JSON.stringify(got))
})
test('a wall that leans to one side as a whole is told, one side upright and the other not, and where it stands at the line', () => {
  // One side straight up, the other 1.4° off: half of that is each side's draft, half the lean of the whole.
  const out = []
  const foot = 1.6 - 20 * Math.tan((1.4 * Math.PI) / 180)
  sheet(out, [1.6, 0, 0], [0, 40, 0], [foot - 1.6, 0, 20], 0.015)
  sheet(out, [0, 0, 0], [0, 0, 20], [0, 40, 0], 0.015)
  const sketch = { frame: { origin: [0.8, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, entities: [line([0, 2], [0, 38])] }
  const got = read(scanOf(out), sketch, 'wall', 1)
  assert.ok(Math.abs(got.mm - 1.6) < 0.03 && Math.abs(got.draftDeg + 0.7) < 0.08, JSON.stringify(got))
  assert.ok(Math.abs(Math.abs(got.tiltDeg) - 0.7) < 0.08 && Math.abs(got.off) < 0.03, JSON.stringify(got))
  // Pulled that way the wall's middle goes as the scan's: 0.24 mm over in 20 up.
  const way = leaningWay(sketch, { ...got, way: 1 })
  assert.ok(Math.abs((20 * way[0]) / way[2] + 0.244) < 0.03 && way[1] === 0, JSON.stringify(way))
  assert.equal(leaningWay({ ...sketch, entities: [line([0, 2], [0, 20]), line([0, 20], [9, 20])] }, { ...got, way: 1 }), null)
  // One that leans alike to both sides does not.
  assert.equal(read(rib(2, 1.5, 0.015), { frame: middlePlane, entities: [line([2, 20], [38, 20])] }, 'rib', -1).tiltDeg, 0)
})
test('a wall pulled up from a line on the floor, thinner the higher', () => {
  const floor = { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
  const got = read(rib(2, 1, 0.015), { frame: floor, entities: [line([0, 38], [0, 2])] }, 'wall', 1)
  assert.ok(Math.abs(got.mm - (2 + 40 * Math.tan(Math.PI / 180))) < 0.03, JSON.stringify(got))
  assert.ok(Math.abs(got.draftDeg + 1) < 0.08, JSON.stringify(got))
})
test('places along a chain drawn in pieces, an arc and a curve among them', () => {
  const runs = runsOf([line([10, 0], [0, 0]), { kind: 'arc', id: 2, c: [10, 5], r: 5, start: -Math.PI / 2, sweep: Math.PI / 2 }, { kind: 'spline', id: 3, pts: [[50, 0], [60, 0], [70, 0]] }, { ...line([0, 9], [9, 9]), construction: true }])
  assert.equal(runs.length, 2)
  const places = placesAlong(runs, 40)
  assert.ok(Math.abs(places.length - 40) <= 1)
  for (const { at, dir } of places) {
    assert.ok(Math.abs(Math.hypot(...dir) - 1) < 1e-9)
    assert.ok(at[0] >= 50 ? Math.abs(at[1]) < 0.01 : at[0] <= 10 ? Math.abs(at[1]) < 1e-9 : Math.abs(Math.hypot(at[0] - 10, at[1] - 5) - 5) < 0.02, at.join())
  }
})
test('draft offered: the half degree where it lies that near', () => {
  assert.deepEqual([0.93, 1.1, 1.3, 0.21, 2.6].map(draftOffer), [1, 1, 1.3, 0.2, 2.5])
})
