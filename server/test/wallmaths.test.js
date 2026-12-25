// SPDX-License-Identifier: AGPL-3.0-only
// A scan's walls read off its triangles (studio/wallmaths.js): a hollow box
// with noise on it and thinner ribs, one side scanned from outside alone.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTree } from '../public/mesh/meshtree.js'
import { rangeOf, thicknesses, wallOffers, wallsOf } from '../public/studio/wallmaths.js'

let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const noise = (s) => s * Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random())

/** A sheet of triangles with sides about a mm: from a corner along two sides, looking along u × v; each corner off by some noise. */
function sheet(out, at, u, v, s) {
  const [lu, lv] = [Math.hypot(...u), Math.hypot(...v)]
  const [nu, nv] = [Math.ceil(lu), Math.ceil(lv)]
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((x) => x / lu / lv)
  const grid = Array.from({ length: (nu + 1) * (nv + 1) }, (_, i) => {
    const [a, b, d] = [(i % (nu + 1)) / nu, Math.floor(i / (nu + 1)) / nv, noise(s)]
    return at.map((x, k) => x + a * u[k] + b * v[k] + d * n[k])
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
/** Two walls of 2 mm and a roof of 2 mm between them, three ribs of 1.2 mm on the roof; the noise a good scanner has. */
function cover(s) {
  const out = []
  for (const x of [0, 58]) sheet(out, [x, 0, 0], [0, 0, 30], [0, 40, 0], s), sheet(out, [x + 2, 0, 0], [0, 40, 0], [0, 0, 30], s)
  sheet(out, [2, 0, 28], [0, 40, 0], [56, 0, 0], s)
  sheet(out, [2, 0, 30], [56, 0, 0], [0, 40, 0], s)
  for (const x of [15, 30, 45]) sheet(out, [x, 0, 10], [0, 0, 18], [0, 40, 0], s), sheet(out, [x + 1.2, 0, 10], [0, 40, 0], [0, 0, 18], s)
  return out
}

test('the wall most of the scan agrees on, its spread, and the ribs beside it', () => {
  const walls = wallsOf(thicknesses(scanOf(cover(0.015))), { under: 15 })
  assert.equal(walls.length, 2, JSON.stringify(walls))
  assert.ok(Math.abs(walls[0].mm - 2) < 0.01, `${walls[0].mm}`)
  assert.ok(walls[0].spread > 0.003 && walls[0].spread < 0.03, `${walls[0].spread}`)
  assert.ok(walls[0].share > walls[1].share && walls[0].share > 0.4)
  assert.ok(Math.abs(walls[1].mm - 1.2) < 0.01, `${walls[1].mm}`)
  assert.deepEqual(wallOffers(walls[0])[0], { v: 2, round: true })
  assert.deepEqual(wallOffers(walls[1])[0], { v: 1.2, round: true })
})
test('only beside a surface, only the wall there', () => {
  const P = []
  for (let y = 1; y < 40; y += 1) for (let z = 11; z < 28; z += 1) P.push(30, y, z)
  const walls = wallsOf(thicknesses(scanOf(cover(0.01)), { near: { P, within: 1.5 } }))
  // The roof the rib stands on is beside it too, by its foot.
  assert.ok(walls[0].share > 0.9, JSON.stringify(walls))
  assert.ok(Math.abs(walls[0].mm - 1.2) < 0.01)
})
test('one skin scanned is no wall, and a wall between two round values is offered as it was read', () => {
  const one = []
  sheet(one, [0, 0, 0], [40, 0, 0], [0, 40, 0], 0.01)
  assert.deepEqual(wallsOf(thicknesses(scanOf(one))), [])
  assert.deepEqual(wallsOf(new Float32Array(0)), [])
  // Thicker from one end to the other: no wall, but how thick it is.
  const wedge = Float32Array.from({ length: 1000 }, (_, i) => 2 + i / 100)
  assert.deepEqual(wallsOf(wedge), [])
  const { low, mid, high } = rangeOf(wedge)
  assert.deepEqual([low, mid, high].map((x) => Number(x.toFixed(2))), [3, 7, 11])
  assert.equal(rangeOf(new Float32Array(10).fill(NaN)), null)
  assert.deepEqual(wallOffers({ mm: 2.024, spread: 0.004 }), [{ v: 2.024, round: false }])
  assert.deepEqual(wallOffers({ mm: 2.03, spread: 0.02 }).map((o) => o.v), [2, 2.03])
})
