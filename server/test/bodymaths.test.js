// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape on its triangles (public/studio/bodymaths.js): thickness, how it leaves a mould, and the places
// at fault, on bodies made here whose answers are known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COLOURS, bendColour, bodyOf, draft, draftAt, draftColour, draftShares, painted, pieces, placesOf, strongest, thickness, usualRadius, wallAt, wallColour } from '../public/studio/bodymaths.js'

/** A ring of points [across, up] pushed along Y from 0 to deep, closed at both ends: its triangles as { positions, normals, of }. */
function pushed(ring, deep, ends) {
  const [positions, normals, of] = [[], [], []]
  const add = (face, a, b, c) => {
    const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n)
    positions.push(...a, ...b, ...c)
    for (let k = 0; k < 3; k++) normals.push(...n.map((x) => x / l))
    of.push(face)
  }
  ring.forEach(([x, z], i) => {
    const [p, q] = ring[(i + 1) % ring.length]
    add(i, [x, 0, z], [p, 0, q], [p, deep, q])
    add(i, [x, 0, z], [p, deep, q], [x, deep, z])
  })
  for (const [a, b, c] of ends) {
    const at = (i, y) => [ring[i][0], y, ring[i][1]]
    add(ring.length, at(a, 0), at(c, 0), at(b, 0))
    add(ring.length + 1, at(a, deep), at(b, deep), at(c, deep))
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), of }
}
/** A cover seen from its end: a roof 2 mm thick, two walls 1.5 mm, and inside at the right a rib that sticks 3 mm out of the wall, 4 mm over its foot. */
const COVER = [[0, 0], [0, 20], [40, 20], [40, 0], [38.5, 0], [38.5, 4], [35.5, 4], [35.5, 5], [38.5, 5], [38.5, 18], [1.5, 18], [1.5, 0]]
/** Its end in triangles. */
const ENDS = [[0, 1, 10], [0, 10, 11], [1, 2, 9], [1, 9, 10], [2, 8, 9], [2, 5, 8], [2, 3, 5], [3, 4, 5], [5, 6, 7], [5, 7, 8]]
// Wound so that the normals look out: the ring goes round clockwise seen from -Y.
const cover = () => pushed(COVER.map((p) => p), 30, ENDS)

const outward = (soup) => {
  let v = 0
  for (let o = 0; o < soup.positions.length; o += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => soup.positions.slice(o + k, o + k + 3))
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  return v
}

test('the made-up cover is closed, its normals looking out', () => {
  // Its section's area by the 30 mm.
  assert.ok(Math.abs(outward(cover()) - 30 * (40 * 2 + 2 * 18 * 1.5 + 3)) < 0.05, `${outward(cover())}`)
})

test('split, the skin keeps its area, its faces and its size of piece', () => {
  const soup = cover()
  const skin = pieces(soup, 4000)
  const sum = (a) => a.reduce((s, x) => s + x, 0)
  assert.ok(Math.abs(sum(skin.area) - sum(pieces(soup, 1).area)) < 0.1)
  assert.ok(skin.count > 2000 && skin.count < 8000, `${skin.count}`)
  assert.equal(new Set(skin.of).size, 14)
})

test('slender triangles are not split on where they are small already, and the large faces after them still are', () => {
  // Holes' walls: thousands of triangles as high as the part and hardly wide; then one flat face of the same area in all.
  const [slender, W, H] = [4000, 0.05, 20]
  const at = []
  for (let i = 0; i < slender; i++) at.push(i * W, 0, 0, (i + 1) * W, 0, 0, i * W, 0, H)
  const side = Math.sqrt(slender * W * H)
  at.push(0, 50, 0, side, 50, 0, 0, 50, side)
  const normals = new Float32Array(at.length).map((_, i) => (i % 3 === 1 ? -1 : 0))
  const skin = pieces({ positions: Float32Array.from(at), normals, of: Array.from({ length: slender + 1 }, (_, i) => +(i === slender)) }, 2000)
  assert.ok(skin.count < slender + 2 * 2000, `${skin.count}`)
  const flat = skin.area.filter((_, i) => skin.of[i] === 1)
  assert.ok(flat.length > 500 && Math.max(...flat) < 8, `${flat.length} pieces, the largest ${Math.max(...flat)} mm²`)
})

test('a cover’s walls: the roof 2 mm, the sides 1.5, the rib 1, each listed once though both its skins are thin', () => {
  const body = bodyOf(cover(), 8000)
  assert.ok(Math.abs(wallAt(body, [20, 15, 20], [0, 0, 1]).mm - 2) < 1e-4)
  assert.ok(Math.abs(wallAt(body, [0, 15, 10], [-1, 0, 0]).mm - 1.5) < 1e-4)
  const { mm, opposite, to } = thickness(body)
  const thin = (limit) => placesOf(body.skin, (i) => opposite[i] && mm[i] < limit, (i) => mm[i], { to })
  assert.equal(thin(0.9).places.length, 0)
  const rib = thin(1.2)
  assert.equal(rib.places.length, 1)
  assert.ok(Math.abs(rib.places[0].value - 1) < 1e-3)
  // Both skins of a rib 3 mm out and 30 long.
  assert.ok(Math.abs(rib.places[0].area - 180) < 12, `${rib.places[0].area}`)
})

test('pulled upwards the rib shuts in its own top, the wall over it and the roof there, one place; pulled along it nothing is', () => {
  const body = bodyOf(cover(), 8000)
  const up = [0, 0, 1]
  // The rib's top: up is the roof; its foot looks down, and is free that way.
  assert.equal(draftAt(body, [37, 15, 5], [0, 0, 1], up).under, true)
  assert.equal(draftAt(body, [37, 15, 4], [0, 0, -1], up).under, false)
  // The roof's inside over the rib; and beside it.
  assert.equal(draftAt(body, [37, 15, 18], [0, 0, -1], up).under, true)
  assert.equal(draftAt(body, [20, 15, 18], [0, 0, -1], up).under, false)
  // The wall over the rib is shut in; the one under it, and the outside, are upright and free.
  assert.equal(draftAt(body, [38.5, 15, 10], [-1, 0, 0], up).under, true)
  assert.deepEqual(draftAt(body, [38.5, 15, 2], [-1, 0, 0], up), { deg: 0, under: false })
  assert.equal(draftAt(body, [40, 15, 10], [1, 0, 0], up).under, false)
  const got = draft(body, up)
  const shares = draftShares(body.skin, got, 1)
  assert.ok(Math.abs(shares.enough + shares.away + shares.less + shares.under - 1) < 1e-6)
  assert.ok(shares.under > 0.05 && shares.under < 0.15, `${shares.under}`)
  assert.equal(placesOf(body.skin, (i) => got.under[i] === 1, () => 0).places.length, 1)
  const along = draft(body, [0, 1, 0])
  assert.equal(along.under.reduce((a, b) => a + b, 0), 0)
})

test('the radius the colours end at, and the colours', () => {
  assert.equal(strongest(-0.2, 0.1), -0.2)
  assert.equal(strongest(null, 0.1), null)
  const tri = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1]), indices: Uint32Array.from([0, 1, 2, 3, 4, 5]) }
  assert.equal(usualRadius(tri, [0, 0.2, 0, 0.2, 0, 0.2, 0, 0, 0, 0, 0, 0]), 5)
  assert.equal(usualRadius(tri, new Array(12).fill(0)), 0)
  assert.deepEqual(bendColour(0.2, 5), COLOURS.out)
  assert.deepEqual(bendColour(-1, 5), COLOURS.in)
  assert.deepEqual(bendColour(0, 5), COLOURS.flat)
  assert.deepEqual(bendColour(null, 5), COLOURS.none)
  assert.deepEqual(wallColour(0.9, 1), COLOURS.thin)
  assert.deepEqual(wallColour(3, 1), COLOURS.thick)
  assert.deepEqual(wallColour(NaN, 1), COLOURS.none)
  assert.deepEqual(draftColour(0, false, 1), COLOURS.less)
  assert.deepEqual(draftColour(-3, false, 1), COLOURS.enoughAway)
  assert.deepEqual(draftColour(30, true, 1), COLOURS.under)
  assert.deepEqual([...painted(1, () => [1, 0, 0])], [255, 0, 0, 255, 0, 0, 255, 0, 0])
})
