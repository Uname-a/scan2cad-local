// SPDX-License-Identifier: AGPL-3.0-only
// The wizards over every region without the page (PARITY.md X16;
// studio/everymaths.js): what is tried first and next on the bench's made-up
// parts, which regions a part already goes over, and what a try must gain.

import assert from 'node:assert/strict'
import test from 'node:test'
import { PARTS, makeScan } from '../bench/parts.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { edgeFeature, edgeTries } from '../public/studio/edgemaths.js'
import { firstTries, isMade, leftTo, madeOf, nextTries, offPart, shareIn, worthIt } from '../public/studio/everymaths.js'
import { RegionWork } from '../public/studio/regionwork.js'

const cuts = new Map()
function cut(name) {
  if (!cuts.has(name)) {
    const s = makeScan(PARTS[name])
    const P = new Float32Array(3 * s.triangles.length)
    for (let i = 0; i < s.triangles.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = s.positions[3 * s.triangles[i] + k]
    const work = new RegionWork(pickMesh(P))
    cuts.set(name, { P, work, ...work.segment({ fine: 0.5, T: 0.1 }) })
  }
  return cuts.get(name)
}
const of = (c, id) => c.regions.find((r) => r.id === id)

test('a first shape: a turned part by its outer rounds, a plate by its top, a housing by its drafted walls', () => {
  const shaft = cut('shaft')
  const [turn] = firstTries(shaft.regions, shaft.runs)
  assert.equal(turn.which, 'revolve')
  assert.ok(turn.ids.every((id) => of(shaft, id).out !== false))
  const plate = cut('plate')
  const flats = firstTries(plate.regions, plate.runs).filter((x) => x.which === 'extrude' && x.ids.length === 1)
  assert.equal(flats[0].ids[0], plate.regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0].id)
  // One a way: the ends of a long part among them.
  assert.ok(flats.length >= 3 && flats.length <= 6)
  const housing = cut('housing')
  assert.ok(firstTries(housing.regions, housing.runs).some((x) => x.which === 'extrude' && x.ids.length >= 4))
})

test('what is left over: holes of one size are one try, the largest come first', () => {
  const flange = cut('flange')
  const holes = flange.regions.filter((r) => r.kind === 'round' && !r.out && r.r < 5)
  assert.equal(holes.length, 6)
  const [next] = nextTries(holes, flange.runs).filter((x) => x.which === 'extrude')
  assert.deepEqual([...next.ids].sort(), holes.map((r) => r.id).sort())
  const all = nextTries(flange.regions, flange.runs)
  assert.equal(new Set(all.map((x) => x.key)).size, all.length)
  assert.deepEqual(nextTries([], flange.runs), [])
})

test('a cover’s inner walls go together by the way its outer ones are pulled', () => {
  const housing = cut('housing')
  const outer = new Set(housing.runs.find((r) => r.kind === 'pulled').regions)
  const left = housing.regions.filter((r) => !outer.has(r.id))
  const [first] = nextTries(left, housing.runs)
  assert.equal(first.which, 'extrude')
  const walls = first.ids.map((id) => of(housing, id))
  assert.equal(walls.length, 4)
  assert.ok(walls.every((r) => r.area > 500))
})

test('what stands along an edge, and what has no shape, is not tried', () => {
  const near = (...angles) => angles.map((angleDeg, i) => ({ id: 10 + i, length: 20, angleDeg }))
  assert.equal(leftTo({ kind: 'round', near: near(2, -3) }), 'round')
  assert.equal(leftTo({ kind: 'round', near: near(90, 88) }), null)
  // A small round's faces, a corner where three meet, and a ball at the end of a bar.
  assert.equal(leftTo({ kind: 'round', r: 3, area: 45, triangles: 1000, near: near(16, 17) }, true), 'round')
  assert.equal(leftTo({ kind: 'round', r: 30, area: 45, triangles: 1000, near: near(16, 17) }, true), null)
  assert.equal(leftTo({ kind: 'round', r: 3, area: 45, triangles: 1000, near: near(16, 17) }), null)
  assert.equal(leftTo({ kind: 'ball', near: near(3, 4, 6) }, true), 'round')
  assert.equal(leftTo({ kind: 'ball', near: near(3) }, true), null)
  assert.equal(leftTo({ kind: 'flat', near: near(45, 44) }), 'chamfer')
  assert.equal(leftTo({ kind: 'flat', near: near(90, 90, 90, 90) }), null)
  assert.equal(leftTo({ kind: 'free', near: [] }), 'free')
  assert.deepEqual(nextTries([{ id: 1, kind: 'free', area: 100, near: [] }], []), [])
})

test('a region is made where the part goes over it', () => {
  const plate = cut('plate')
  const off = offPart({ positions: plate.P, index: null }, 1)
  const top = plate.regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0]
  const { P } = plate.work.places([top.id], 150)
  assert.ok(isMade(madeOf(P, off, 0.1)))
  const lifted = P.map((v, i) => v + 0.5 * top.normal[i % 3])
  assert.equal(isMade(madeOf(lifted, off, 0.1)), false)
  // The same surface by its corners and an index.
  const index = Uint32Array.from({ length: plate.P.length / 3 }, (_, i) => i)
  assert.ok(Math.abs(offPart({ positions: plate.P, index }, 1)([P[0], P[1], P[2]]) - off([P[0], P[1], P[2]])) < 1e-9)
})

test('a try is kept only where the scan fits better by a fair part of what it is about', () => {
  assert.equal(worthIt(0.9, 0.95, 0.06), true)
  assert.equal(worthIt(0.9, 0.905, 0.06), false)
  assert.equal(worthIt(0.9, 0.9, 0), false)
  assert.equal(worthIt(0.9, 0.85, 0.001), false)
  assert.equal(shareIn({ within: 80, read: 90, far: { count: 10 } }), 0.8)
  assert.equal(shareIn({ within: 80, read: 90, far: { inside: 4, outside: { count: 6 } } }), 0.8)
  assert.equal(shareIn(null), 0)
})

test('rounds and bevels go on the edges a region stands along, those of one size as one', () => {
  const strip = (x, z) => Float32Array.from({ length: 30 }, (_, i) => [x, Math.floor(i / 3), z][i % 3])
  const left = [
    { id: 1, area: 40, why: 'round', P: strip(0.8, 9.2) },
    { id: 2, area: 30, why: 'round', P: strip(19.2, 9.2) },
    { id: 3, area: 20, why: 'chamfer', P: strip(40.5, 9.5) },
  ]
  const at = (x) => [x, 5, 10]
  const rounds = [{ mid: at(0), round: true, radius: 2.98, sigma: 0.02 }, { mid: at(20), round: true, radius: 3.04 }, { mid: at(41), round: true, radius: 1.1 }, { mid: at(80), round: true, radius: 3 }, { mid: at(0), radius: 3 }]
  const bevels = [{ mid: at(0), chamfer: true, distance: 2 }, { mid: at(41), chamfer: true, distance: 1.02 }]
  const got = edgeTries([{ body: 'b1', which: 'fillet', edges: rounds }, { body: 'b1', which: 'chamfer', edges: bevels }], left)
  assert.deepEqual(got.map((g) => [g.which, g.size, g.ids, g.mids.length, g.area]), [['fillet', 3, [1, 2], 2, 70], ['chamfer', 1, [3], 1, 20]])
  assert.deepEqual(edgeFeature(got[1]), { kind: 'chamfer', body: 'b1', edges: [{ through: { at: at(41) } }], distance: 1, skipFailing: true })
  assert.equal(edgeFeature(got[0]).radius, 3)
  assert.deepEqual(edgeTries([], left), [])
})
