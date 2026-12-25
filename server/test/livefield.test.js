// SPDX-License-Identifier: AGPL-3.0-only
// The scan against a shape still being dragged (PARITY.md X29, public/studio/livefield.js): against shapes whose distances
// are known.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BARS, coloursOf, fieldOf, outlineField, readings, tellOf, worstPlaces } from '../public/studio/livefield.js'
import { SCALE } from '../public/deviation.js'

const near = (a, b, what = '', by = 1e-3) => assert.ok(Math.abs(a - b) < by, `${what}: ${a}, not ${b}`)
const points = (...p) => Float32Array.from(p.flat())
const square = (h, z = 0) => [[-h, -h, z], [h, -h, z], [h, h, z], [-h, h, z], [-h, -h, z]]

test('an outline with a hole: within it negative, in the hole not', () => {
  const flat = (r) => r.map(([x, y]) => [x, y])
  const d = outlineField(Float64Array.from([0, 0, 3, 0, 7, 0, 5, 5]), [flat(square(5)), flat(square(2))])
  near(d[0], 2, 'in the hole')
  near(d[1], -1, 'between')
  near(d[2], 2, 'outside')
  near(d[3], 0, 'on its corner')
})

test('an extrude dragged: joined to the part, cut from it, and where there is no part yet', () => {
  // A block 10 × 10 pulled up from z 0; the part is all below z 0.
  const P = points([0, 0, 3], [0, 0, 5.5], [5.5, 0, 2], [6, 6, 2], [20, 0, 0], [0, 0, 0])
  const at = fieldOf(P, { shape: 'prism', at: [-5, -5, 0], dir: [0, 0, 1], rim: [square(5)] })
  const d0 = Float32Array.from([NaN, NaN, 2, 2, 0, 0])
  const up = readings(d0, at({ from: 0, to: 3 }), 'join')
  near(up.d[0], 0, 'on its top')
  assert.ok(Number.isNaN(up.d[1]), 'too far over it to be read')
  near(up.d[2], 0.5, 'beside it')
  near(up.d[3], Math.SQRT2, 'off its upright edge')
  near(up.d[4], 0, 'the part’s own, far from it')
  assert.ok(Number.isNaN(up.d[5]), 'under its foot, where the part has no face any more')
  assert.deepEqual([...up.mask], [1, 0, 1, 1, 0, 0])
  // Nearer its side than the reach: how far in it lies.
  near(readings(new Float32Array(1), fieldOf(points([4, 0, 0]), { shape: 'prism', at: [-5, -5, 0], dir: [0, 0, 1], rim: [square(5)] })({ from: 0, to: 3 }), 'join').d[0], -1)
  near(readings(new Float32Array(1), fieldOf(points([4, 0, 0]), { shape: 'prism', at: [-5, -5, 0], dir: [0, 0, 1], rim: [square(5)] })({ from: -3, to: 0 }), 'cut').d[0], 1, 'over a pocket’s mouth')
  const down = readings(Float32Array.from([-2, NaN, NaN, NaN, 0, 0]), at({ from: -3, to: 0 }), 'cut')
  near(down.d[4], 0, 'beside the pocket')
  near(readings(new Float32Array(6).fill(NaN), at({ from: 0, to: 5 }), 'new').d[1], 0.5, 'with no part')
})

test('a revolve dragged: its outline all the way round, and the ends of a part turn', () => {
  const rim = [[[4, 0, 0], [6, 0, 0], [6, 0, 2], [4, 0, 2], [4, 0, 0]]]
  const P = points([0, 6, 1], [0, 7, 1], [-5, -0.5, 1], [-5, 0.5, 1])
  const at = fieldOf(P, { shape: 'turned', centre: [0, 0, 0], axis: [0, 0, 1], start: [6, 0, 0], rim })
  const all = at({ deg: 360 })
  near(all(0), 0)
  near(all(1), 1)
  const half = at({ deg: 180 })
  near(half(0), 0, 'a quarter round')
  assert.ok(half(3) < 0, 'just within its end')
  near(half(2), 0.5, 'just past it')
})

/** The edge along Y where the top (z 0) and the side (x 0) of a body meet; out: the body lies in x < 0, z < 0; else it is a corner, the body all but x < 0, z > 0. */
const strip = (out, y0 = -10, y1 = 10) => (out ? { a: [0, y0, 0], b: [0, y1, 0], sides: [[-1, 0, 0], [0, 0, -1]], normals: [[0, 0, 1], [1, 0, 0]] } : { a: [0, y0, 0], b: [0, y1, 0], sides: [[-1, 0, 0], [0, 0, 1]], normals: [[0, 0, 1], [-1, 0, 0]] })

test('a round dragged on an outer edge: the arc between the faces, the faces past it, the part elsewhere', () => {
  const r = 3
  const c = Math.SQRT1_2
  // On the round's middle line; on the top past it; on the top where it was; the wall's other side; past the edge's end; the sharp edge.
  const P = points([-r + r * c, 0, -r + r * c], [-4, 0, 0], [-1, 0, 0], [-1, 0, -3], [-1, 12, 0], [0, 0, 0])
  const sharp = Float32Array.from([-r + r * c, 0, 0, 0, 0, 0])
  const at = fieldOf(P, { shape: 'rounds', strips: [strip(true)] })
  const { d, mask } = readings(sharp, at({ radius: r }), 'replace')
  near(d[0], 0, 'on the round')
  near(d[1], 0, 'on the face past it')
  near(d[2], Math.hypot(2, 3) - 3, 'over the round where the face was')
  near(d[3], 0, 'a thin wall’s other side stays its own')
  near(d[4], 0, 'past the end of the edge')
  near(d[5], 3 * Math.SQRT2 - 3, 'the corner that was')
  assert.deepEqual([...mask], [1, 0, 1, 0, 0, 1])
  // Smaller again, against the part with the larger round in it: the flat is back.
  const back = readings(d, at({ radius: 1, was: r }), 'replace').d
  near(back[2], 0, 'the face again')
  near(back[5], Math.SQRT2 - 1)
})

test('a round dragged in a corner, and one on an edge that is not square', () => {
  const at = fieldOf(points([0, 0, 0], [-2, 0, 0]), { shape: 'rounds', strips: [strip(false)] })
  near(readings(new Float32Array(2), at({ radius: 4 }), 'replace').d[0], 4 - 4 * Math.SQRT2, 'the corner is filled')
  // Two faces at 60°: the round's middle lies 2 r from the edge.
  const s = Math.sqrt(3) / 2
  const wedge = { a: [0, -1, 0], b: [0, 1, 0], sides: [[-1, 0, 0], [-0.5, 0, -s]], normals: [[0, 0, 1], [s, 0, -0.5]] }
  near(readings(new Float32Array(1), fieldOf(points([0, 0, 0]), { shape: 'rounds', strips: [wedge] })({ radius: 1.5 }), 'replace').d[0], 1.5)
})

test('what readings come to, and their colours', () => {
  const d = Float32Array.from([0, 0.05, -0.2, 0.9, NaN, -3])
  const told = tellOf(d, 0.1, 1)
  assert.equal(told.read, 5)
  near(told.within, 40)
  assert.equal(told.bars.length, BARS + 2)
  assert.equal(told.bars[0], 1, 'beyond the range below')
  assert.equal(told.bars.reduce((a, b) => a + b, 0), 5)
  const some = tellOf(d, 0.1, 1, Uint8Array.from([1, 0, 1, 0, 0, 0]))
  assert.deepEqual([some.read, some.within], [2, 50])
  assert.equal(tellOf(new Float32Array(2).fill(NaN), 0.1, 1).within, null)
  // The typical distance is the report's: over the points within ten tolerances of the part, those further off in the share alone.
  near(tellOf(Float32Array.from([0.1, -0.1, 1.9]), 0.1, 1).rms, 0.1)
  near(tellOf(Float32Array.from([0.1, -0.1, 1.9]), 0.3, 1).rms, Math.sqrt((0.01 + 0.01 + 1.9 ** 2) / 3), 'never past the 2 mm there are readings to')
  const c = coloursOf(d, 0.1, 1)
  const at = (i) => [...c.subarray(3 * i, 3 * i + 3)].map((v) => +v.toFixed(3))
  assert.deepEqual(at(0), SCALE.within)
  assert.deepEqual(at(4), SCALE.none)
  assert.deepEqual(at(5), SCALE.inFar)
})

test('the worst places off the readings alone: which way each lies off, how far, the largest first, a stray point none', () => {
  // A sheet 40 × 40 at z = 0, a point each mm: a bump 0.5 high, a dent 0.3 deep and wider, a boss with no reading there, one stray point.
  const P = []
  const d = []
  for (let x = 0; x < 40; x++) for (let y = 0; y < 40; y++) {
    P.push(x, y, 0)
    const at = (cx, cy, r) => Math.hypot(x - cx, y - cy) <= r
    d.push(at(8, 8, 2) ? 0.5 - 0.1 * Math.hypot(x - 8, y - 8) : at(30, 8, 5) ? -0.3 : at(20, 30, 3) ? NaN : x === 2 && y === 38 ? 0.9 : 0.02)
  }
  const got = worstPlaces(Float32Array.from(P), Float32Array.from(d), { T: 0.1, far: () => 6 })
  assert.deepEqual(got.map((p) => [p.n, p.kind, +p.maxDepth.toFixed(3)]), [[1, 'missing', 6], [2, 'excess', 0.3], [3, 'missing', 0.5]])
  assert.deepEqual(got[2].at, [8, 8, 0], 'where it is furthest off')
  assert.equal(got[1].points, 81)
  assert.equal(worstPlaces(Float32Array.from(P), Float32Array.from(d), { T: 0.1, far: () => 6, most: 1 }).length, 1)
  assert.deepEqual(worstPlaces(Float32Array.from(P), new Float32Array(1600), { T: 0.1, far: () => 6 }), [])
})
