// SPDX-License-Identifier: AGPL-3.0-only
// A hole as one thing (studio/holemaths.js): its sizes by its screw, a
// counterbore, a countersink and a blind hole read off made-up regions, and
// the engine's features each is made of.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCREWS, featuresOf, holesOf, kindsOf, onAxis, screwsFor, sinkDepth, sinkVolume, sizesFor, specOf, wrongIn } from '../public/studio/holemaths.js'

const near = (a, b, off = 0.02) => assert.ok(Math.abs(a - b) <= off, `${a}, not ${b}`)
/** A round or coned wall as the regions have it: about an axis, between two heights along it. */
const wall = (id, { at = [0, 0, 0], axis = [0, 0, 1], lo, hi, r, r2 = r, openLo = false, openHi = false, share = 1 }) => ({
  id, kind: r2 === r ? 'round' : 'cone', r: (r + r2) / 2, at, axis, lo, hi, rLo: r, rHi: r2, openLo, openHi,
  ...(r2 === r ? {} : { halfAngle: (Math.atan(Math.abs(r2 - r) / (hi - lo)) * 180) / Math.PI }),
  area: share * Math.PI * (r + r2) * Math.hypot(hi - lo, r2 - r),
})

test('the sizes a screw gives, by the report’s own tables', () => {
  assert.deepEqual(sizesFor({ form: 'bored', screw: 'M6' }), { form: 'bored', screw: 'M6', fit: 'medium', depth: null, d: 6.6, D: 11, deep: 6 })
  assert.deepEqual(sizesFor({ form: 'sunk', screw: 'M4', fit: 'fine', depth: 9 }), { form: 'sunk', screw: 'M4', fit: 'fine', depth: 9, d: 4.3, D: 8.96, angle: 90 })
  assert.equal(sizesFor({ form: 'tapped', screw: 'M8' }).d, 6.8)
  assert.ok(screwsFor('plain').includes('M2.5') && !screwsFor('bored').includes('M2.5'))
  assert.equal(SCREWS.M12.bore, 20)
})

test('a round wall’s ends and radius along its axis, off places on it', () => {
  const P = []
  for (let i = 0; i < 600; i++) P.push(5 + 3 * Math.cos(i), 2 + 3 * Math.sin(i), 4 + (i % 60) / 10)
  const got = onAxis(P, [5, 2, 0], [0, 0, 1])
  near(got.lo, 4)
  near(got.hi, 9.9)
  near(got.r, 3)
  near(got.h, 6.95)
  const cone = onAxis(P.map((x, i) => (i % 3 === 0 ? 5 + (x - 5) * P[i + 2] : i % 3 === 1 ? 2 + (x - 2) * P[i + 1] : x)), [5, 2, 0], [0, 0, 1])
  assert.equal(cone.opens, 1)
})

test('a bore with its counterbore is one hole, begun at the face, and its screw is known by both', () => {
  const holes = holesOf([
    wall(1, { at: [10, 5, 0], lo: 0, hi: 8, r: 3.303, openLo: true }),
    // Read the other way up, as a region may be.
    wall(2, { at: [10.02, 5, 0], axis: [0, 0, -1], lo: -14.01, hi: -8, r: 5.49, openLo: true }),
    // A pocket's corner goes a quarter round: no hole.
    wall(3, { at: [30, 5, 0], lo: 10, hi: 14, r: 3, openHi: true, share: 0.25 }),
  ])
  assert.equal(holes.length, 1)
  const [h] = holes
  assert.deepEqual([h.ids, h.form, h.depth, h.dir], [[1, 2], 'bored', null, [0, 0, -1]])
  near(h.at[2], 14.01)
  assert.deepEqual(specOf(h, 0.1), { form: 'bored', screw: 'M6', fit: 'medium', d: 6.6, D: 11, deep: 6, depth: null })
})

test('a countersink by its angle and width, a blind hole by its depth, one no screw takes by its own size', () => {
  const holes = holesOf([
    wall(1, { at: [0, 0, 0], lo: 0, hi: 7.7, r: 2.25, openLo: true }),
    wall(2, { at: [0, 0, 0], lo: 7.7, hi: 10, r: 2.25, r2: 4.55, openHi: true }),
    wall(3, { at: [20, 0, 0], lo: 4.02, hi: 10, r: 1.25, openHi: true }),
    wall(4, { at: [40, 0, 0], lo: 0, hi: 10, r: 20.7 / 2, openHi: true, openLo: true }),
  ])
  const by = Object.fromEntries(holes.map((h) => [h.ids[0], h]))
  assert.equal(by[1].form, 'sunk')
  assert.deepEqual(specOf(by[1], 0.1), { form: 'sunk', screw: 'M4', fit: 'medium', d: 4.5, D: 9.1, angle: 90, depth: null })
  near(by[3].depth, 5.98)
  assert.deepEqual(by[3].dir, [0, 0, -1])
  assert.equal(specOf(by[3], 0.1).depth, 6)
  assert.deepEqual(specOf(by[4], 0.05), { form: 'plain', screw: null, fit: 'medium', d: 20.7, depth: null })
})

test('a wall the noise cut into pieces is one wall; two lugs on one axis are two holes', () => {
  const holes = holesOf([
    wall(1, { lo: 0, hi: 8, r: 3.29, openLo: true, share: 0.5 }),
    wall(2, { axis: [0, 0, -1], lo: -8, hi: 0, r: 3.32, openHi: true, share: 0.4 }),
    wall(3, { lo: 8, hi: 10, r: 3.3, r2: 5.3, openHi: true, share: 0.45 }),
    wall(4, { lo: 8, hi: 10, r: 3.32, r2: 5.32, openHi: true, share: 0.45 }),
    { ...wall(5, { lo: 30, hi: 36, r: 3.3, openLo: true, openHi: true }), capLo: true },
  ])
  assert.deepEqual(holes.map((h) => [[...h.ids].sort(), h.form, h.depth]), [[[5], 'plain', null], [[1, 2, 3, 4], 'sunk', null]])
  // A deep bore seen from both ends, its middle not.
  assert.deepEqual(holesOf([wall(1, { lo: 0, hi: 4, r: 8, openLo: true }), wall(2, { lo: 12, hi: 20, r: 8, openHi: true })]).map((h) => [h.ids.length, h.depth]), [[2, null]])
})

test('holes of one size are one row', () => {
  const at = [[0, 0, 0], [20, 0, 0], [0, 20, 0]]
  const kinds = kindsOf(holesOf([...at.map((p, i) => wall(i + 1, { at: p, lo: 0, hi: 8, r: 3.3 + i / 200, openLo: true, openHi: true })), wall(9, { at: [40, 0, 0], lo: 0, hi: 8, r: 2, openLo: true, openHi: true })]), 0.1)
  assert.deepEqual(kinds.map((k) => [k.places.length, k.spec.d]), [[3, 6.6], [1, 4]])
})

test('what each form is made of', () => {
  const place = { at: [1, 2, 10], dir: [0, 0, -1], face: 5 }
  const words = { head: 'Head', bore: 'Bore', thread: 'Thread' }
  const bored = featuresOf(sizesFor({ form: 'bored', screw: 'M6', depth: 20 }), place, { body: 1, words })
  assert.deepEqual(bored.map((f) => [f.kind, f.name, f.radius, f.depth, f.axis.at]), [['hole', 'Head', 5.5, 6, [1, 2, 10]], ['hole', 'Bore', 3.3, 14, [1, 2, 4]]])
  assert.equal(bored[0].axis.face, 5)
  const sunk = featuresOf(sizesFor({ form: 'sunk', screw: 'M6' }), place, { body: 1, words })
  assert.deepEqual(sunk.map((f) => f.kind), ['hole', 'chamfer'])
  assert.deepEqual([sunk[0].depth, sunk[1].distance], [null, 3.42])
  const flat = { ...sizesFor({ form: 'sunk', screw: 'M6' }), angle: 82 }
  const [, c] = featuresOf(flat, place, { body: 1, words, turned: true })
  assert.deepEqual([c.mode, c.distance, c.distance2], ['twoDistances', Number(sinkDepth(flat).toFixed(3)), 3.42])
  const tapped = featuresOf(sizesFor({ form: 'tapped', screw: 'M6', depth: 12 }), place, { body: 1, words, thread: true })
  assert.deepEqual([tapped[0].radius, tapped[1].kind, tapped[1].size], [2.5, 'thread', 'M6'])
  // A cone's ring: a cone from r + a down to r, less the cylinder in it.
  const [r, a, b] = [3.3, 3.42, 3.42]
  near(sinkVolume({ d: 6.6, D: 13.44, angle: 90 }), (Math.PI * b * ((r + a) ** 2 + (r + a) * r + r * r)) / 3 - Math.PI * r * r * b, 1e-3)
  assert.deepEqual([wrongIn({ form: 'bored', d: 6, D: 5, deep: 3, depth: null }), wrongIn({ form: 'bored', d: 6, D: 10, deep: 3, depth: 2 }), wrongIn({ form: 'plain', d: 6, depth: null })], ['D', 'depth', null])
})
