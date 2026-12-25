// SPDX-License-Identifier: AGPL-3.0-only
// The places over tolerance (public/places.js; STUDIO.md W45): one list of them, their words, and where each is looked at from.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placesOf, placeSentence, sightOf, skinsOf, whereWords, wrongAt } from '../public/places.js'

const t = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m)
const num = (v, d = 3) => String(Number(Number(v).toFixed(d)))

/** A box's twelve triangles, looking outward (or inward: a hollow). */
function box([x0, y0, z0], [x1, y1, z1], { inward = false } = {}) {
  const quads = [
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
    [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
  ]
  return quads.flatMap(([a, b, c, d]) => (inward ? [a, c, b, a, d, c] : [a, b, c, a, c, d])).flat()
}
const surface = (...boxes) => ({ positions: new Float32Array(boxes.flat()), index: null })

test('the walls too thin to be made, of what the fin check found: each with its place, for the page and the report', () => {
  const skin = { hair: true, at: [1, 2, 8.05], sizeMm: [6.6, 6.6], thickMm: [0.001, 0.002] }
  assert.deepEqual(skinsOf({ list: [skin, { at: [0, 0, 0], thickMm: [0.1, 0.1], sizeMm: [8, 2] }] }), [{ n: 1, at: [1, 2, 8.05], mm: 0.002, size: [6.6, 6.6] }])
  assert.deepEqual([skinsOf(null), skinsOf({ list: [] })], [[], []])
})

test('the list keeps the review’s order and numbers, and says on which side a face off the scan stands', () => {
  const list = placesOf({ places: [
    { n: 1, kind: 'missing', mm3: 2, maxDepth: 0.27, area: 18, at: [1, 2, 3], face: { madeBy: 'Chamfer' }, region: 'Edge' },
    { n: 2, kind: 'excess', mm3: 1, maxDepth: 0.12, at: [4, 5, 6], face: null },
    { n: 3, kind: 'off', mean: 0.2, maxDepth: 0.3, at: [0, 0, 0] },
    { n: 4, kind: 'off', mean: -0.2, maxDepth: 0.3, at: [0, null, 0] },
  ] })
  assert.deepEqual(list[0], { n: 1, kind: 'missing', mm: 0.27, mm3: 2, area: 18, at: [1, 2, 3], region: 'Edge', madeBy: 'Chamfer' })
  assert.deepEqual(list.map((p) => p.kind), ['missing', 'excess', 'missing', 'excess'])
  assert.equal(list[3].at, null, 'a place without a point is listed, not pointed at')
  assert.deepEqual(placesOf(null), [])
  assert.deepEqual(placesOf({ withinT: null }), [])
})

test('a place is said in one plain sentence', () => {
  const p = { kind: 'missing', mm: 0.4 }
  assert.equal(placeSentence(p, { side: 'top', outer: true }, { t, num }), 'Material missing, 0.4 mm deep, on the top face.')
  assert.equal(placeSentence({ kind: 'excess', mm: 0.75 }, { inside: true, side: 'top' }, { t, num }), 'Material extra, 0.75 mm deep, in a hole or a pocket.')
  assert.equal(placeSentence(p, null, { t, num }), 'Material missing, 0.4 mm deep.')
  assert.equal(placeSentence({ kind: 'missing', mm: null }, null, { t, num }), 'Material missing.')
  assert.equal(whereWords({ side: 'left', outer: false }, t), 'on a face that looks to the left')
  assert.equal(whereWords({ side: '' }, t), 'on a slanted or round face')
  assert.equal(wrongAt({ kind: 'excess' }, t, { inspect: true }), 'Short of the CAD part')
})

test('the side is the face’s the place is on, by the names on the cube', () => {
  const s = surface(box([0, 0, 0], [40, 30, 20]))
  for (const [at, side] of [[[20, 15, 20.3], 'top'], [[20, 15, -0.2], 'bottom'], [[20, -0.4, 10], 'front'], [[20, 30, 10], 'back'], [[0.1, 15, 10], 'left'], [[40, 15, 10], 'right']]) {
    const got = sightOf(at, s)
    assert.deepEqual([got.side, got.outer, got.inside], [side, true, false], `${at}`)
  }
  assert.deepEqual(sightOf([20, 15, 20.3], s).at.map((v) => +v.toFixed(3)), [20, 15, 20], 'the point is on the part')
})

test('an indexed surface reads the same as one of loose triangles', () => {
  const loose = surface(box([0, 0, 0], [40, 30, 20]))
  const index = Uint32Array.from({ length: loose.positions.length / 3 }, (_, i) => i)
  assert.deepEqual(sightOf([20, 15, 20.3], { positions: loose.positions, index }), sightOf([20, 15, 20.3], loose))
})

test('a face lower down is not the top, and what stands in the way is looked past', () => {
  // A plate with a tall wall along its front right: the usual way of looking runs into it.
  const s = surface(box([0, 0, 0], [40, 30, 5]), box([0, -5, 0], [40, 0, 60]), box([40, -5, 0], [45, 30, 60]))
  const got = sightOf([36, 4, 5], s)
  assert.equal(got.side, 'top')
  assert.equal(got.outer, false)
  assert.equal(got.inside, false)
  assert.ok(got.dir[2] > 0.5, 'from above')
  assert.ok(!(got.dir[0] > 0.3 && got.dir[1] < -0.3), 'not through the walls')
})

test('the wall of a hollow is inside, and is looked at through its opening', () => {
  // A box hollowed out, open at the top: its walls look at each other.
  const open = box([10, 10, 2], [20, 20, 30], { inward: true }).slice(18)
  const s = surface(box([0, 0, 0], [30, 30, 30]).slice(18), open)
  const got = sightOf([10, 15, 20], s)
  assert.equal(got.inside, true)
  assert.ok(got.dir[2] > 0.5, `up and out: ${got.dir}`)
})

test('on a rim two faces share, the one that is seen straight on is meant, whichever comes first', () => {
  // A square well in a floor: the point over its middle is nearest its rim, where the floor and the well's walls meet.
  const ring = [[0, 0, 40, 18], [0, 22, 40, 40], [0, 18, 18, 22], [22, 18, 40, 22]].flatMap(([x0, y0, x1, y1]) => [x0, y0, 10, x1, y0, 10, x1, y1, 10, x0, y0, 10, x1, y1, 10, x0, y1, 10])
  const well = box([18, 18, 0], [22, 22, 10], { inward: true }).slice(18)
  for (const s of [surface(ring, well), surface(well, ring)]) {
    const got = sightOf([19.5, 20, 10], s)
    assert.deepEqual([got.side, got.inside], ['top', false])
  }
})

test('no surface, or no point: no sight', () => {
  assert.equal(sightOf([0, 0, 0], null), null)
  assert.equal(sightOf(null, surface(box([0, 0, 0], [1, 1, 1]))), null)
  assert.equal(sightOf([0, 0, 0], { positions: new Float32Array(0) }), null)
})
