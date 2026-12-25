// SPDX-License-Identifier: AGPL-3.0-only
// The handle in Studio's view for a tool's main number (public/studio/handlemath.js, STUDIO.md W62): where it stands, and
// the number a drag gives.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alongLine, angleAt, edgeOfRound, ghostOf, handleOf, hasHandle, numberFor, onStep, piecePoints, regionsOf, stepAt, turned } from '../public/studio/handlemath.js'

const near = (a, b, by = 1e-6) => [a].flat().forEach((x, i) => assert.ok(Math.abs(x - [b].flat()[i]) < by, `${a} is not ${b}`))

/** A plate 10 × 4 on a plane 2 mm up Y, as the engine gives a sketch: u is Z, v is X; and a small square beside it. */
const line = (id, a, b) => ({ id, kind: 'line', a, b })
const box = (from, [u, v], [w, h]) => [line(from, [u, v], [u + w, v]), line(from + 1, [u + w, v], [u + w, v + h]), line(from + 2, [u + w, v + h], [u, v + h]), line(from + 3, [u, v + h], [u, v])]
const sketch = {
  frame: { origin: [0, 2, 0], normal: [0, 1, 0], basisU: [0, 0, 1], basisV: [1, 0, 0] },
  sketch: { entities: [...box(1, [0, 0], [10, 4]), ...box(5, [20, 0], [1, 1]), { ...line(9, [0, -3], [10, -3]), construction: true }] },
  regions: [
    { key: '1.2.3.4@5,2', area: 40, inside: [5, 2], min: [0, 0], max: [10, 4] },
    { key: '5.6.7.8@20.5,0.5', area: 1, inside: [20.5, 0.5], min: [20, 0], max: [21, 1] },
  ],
}
const extrude = (extent, more = {}) => handleOf('extrude', { value: { sketchId: 1, extent, ...more }, sketch, ...more })

test('an extrude’s arrow stands on its end, over the largest region, and at its start while no distance is typed', () => {
  const h = extrude({ kind: 'distance', from: -1, to: 12 })
  assert.deepEqual([h.shape, h.path, h.value, h.along, h.base, h.whole], ['arrow', 'extent.to', 12, 12, -1, true])
  near(h.at, [2, 2, 5])
  near(h.dir, [0, 1, 0])
  const none = extrude({ kind: 'distance', from: 3 })
  assert.deepEqual([none.value, none.along, none.whole], [undefined, 3, false])
  // Along a direction of its own the offsets count on it.
  near(extrude({ kind: 'distance', from: 0, to: 5 }, { direction: [0, 3, 4] }).dir, [0, 0.6, 0.8])
})

test('both ways from the sketch, a mm along is two of the whole length, and it is never nothing', () => {
  const h = extrude({ kind: 'symmetric', total: 8 })
  assert.deepEqual([h.path, h.along, h.scale], ['extent.total', 4, 2])
  assert.equal(numberFor(h, 6, 0.5), 12)
  assert.equal(numberFor(h, -3, 0.5), 0.5)
  assert.equal(numberFor(extrude({ kind: 'distance', from: 0, to: 1 }), -3.26, 0.5), -3.5, 'a distance may go behind the plane')
})

test('no handle where there is no number to drag: up to a face or a plane not known, no sketch, a formula nobody has worked out', () => {
  assert.equal(extrude({ kind: 'toPlane', from: 0 }), null)
  for (const kind of ['toFace', 'toBody', 'toNext', 'toLast', 'toScan', 'betweenPlanes']) assert.equal(extrude({ kind, from: 0 }), null, kind)
  for (const plane of ['XY', { kind: 'points', points: [] }, { kind: 'plane', id: 99 }, { kind: 'bodyFace', body: 64, face: 3 }]) assert.equal(extrude({ kind: 'toPlane', from: 0, plane }), null)
  assert.equal(handleOf('extrude', { value: { extent: { kind: 'distance', from: 0, to: 1 } }, sketch: null }), null)
  assert.equal(handleOf('hole', { value: {} }), null)
  assert.deepEqual(['extrude', 'revolve', 'fillet', 'hole', 'toString'].map(hasHandle), [true, true, true, false, false])
  const value = { extent: { kind: 'distance', from: 0, to: 9 }, exprs: { 'extent.to': 'width - 1' } }
  assert.equal(handleOf('extrude', { value, sketch }), null, 'typed here')
  assert.equal(handleOf('extrude', { value, sketch, given: value }).along, 9, 'the feature’s own, worked out by the engine')
  assert.equal(handleOf('extrude', { value: { ...value, exprs: { 'extent.to': 'width - 2' } }, sketch, given: value }), null, 'changed since')
})

test('a face pulled: from where it was picked, along the way it looks; opened again, from its middle', () => {
  const rim = [[[0, 6, 0], [4, 6, 0]], [[4, 6, 0], [0, 6, 0]]]
  const value = { face: { body: 64, face: 3 }, extent: { kind: 'distance', from: 0, to: -2 } }
  const h = handleOf('extrude', { value, sketch: null, faces: { face: { at: [1, 6, 1], normal: [0, 2, 0], rim } } })
  assert.deepEqual([h.path, h.at, h.dir, h.along, h.whole], ['extent.to', [1, 6, 1], [0, 1, 0], -2, true])
  assert.deepEqual(h.moves.map((m) => m([4, 6, 0])), [[4, 6, 0], [4, 4, 0]])
  const again = handleOf('extrude', { value: { ...value, face: { body: 64, face: { kind: 'plane', centroid: [2, 6, 2], dir: [0, 1, 0] } }, extent: { kind: 'symmetric', total: 3 } }, sketch: null })
  assert.deepEqual([again.at, again.along, again.scale, again.rim], [[2, 6, 2], 1.5, 2, []])
  assert.equal(handleOf('extrude', { value, sketch }), null, 'not known where: its sketch is not what is pulled')
})

test('up to a plane, its offset is dragged: the way the plane counts it, square to the extrude, facing it, or slanted', () => {
  // The sketch lies 2 mm up Y, and goes up it.
  const up = (plane, more) => extrude({ kind: 'toPlane', from: 1, plane }, more)
  const h = up({ kind: 'world', axis: 'y', offset: 9 })
  assert.deepEqual([h.what, h.path, h.value, h.at, h.along, h.base, h.scale], ['offset', 'extent.plane.offset', 9, [2, 0, 5], 9, 3, 1])
  assert.deepEqual(h.moves.map((m) => m([0, 2, 0])), [[0, 3, 0], [0, 9, 0]])
  assert.equal(up({ kind: 'world', axis: 'x', offset: 9 }), null, 'never reached')
  assert.equal(up({ kind: 'world', axis: 'y' }).value, undefined, 'none typed is none')
  // A face that looks back at the sketch: further off is less.
  const facing = up({ kind: 'bodyFace', body: 64, face: 3, offset: 2 }, { faces: { 'extent.plane': { at: [7, 12, 7], normal: [0, -1, 0] } } })
  near(facing.moves[1]([0, 2, 0]), [0, 10, 0])
  near([facing.scale, ...facing.at.map((x, i) => x + facing.dir[i] * facing.along)], [-1, 2, 10, 5])
  assert.equal(numberFor(facing, facing.along + 1, 0.5), 1)
  const slanted = up({ kind: 'plane', name: 'Ramp', offset: 1 }, { elements: [{ id: 5, name: 'Ramp', fit: { center: [0, 10, 0], normal: [0.6, 0.8, 0] } }] })
  near(slanted.scale, 0.8)
  for (const p of [[2, 2, 5], [0, 2, 0], [4, 2, 1]]) {
    const [x, y] = slanted.moves[1](p)
    near(x * 0.6 + (y - 10) * 0.8, 1)
  }
  near(slanted.at[1] + slanted.along, slanted.moves[1]([2, 2, 5])[1])
})

test('from a body’s skin, the end alone is dragged', () => {
  const h = extrude({ kind: 'fromBody', body: 64, to: 6 })
  assert.deepEqual([h.path, h.along, h.whole, h.moves.length], ['extent.to', 6, true, 1])
  assert.equal(extrude({ kind: 'fromBody', body: 64 }).whole, false)
})

test('a coil’s length: its turns follow at the pitch it has, down the axis for one below nothing', () => {
  const of = (more) => handleOf('revolve', { value: { sketchId: 1, axis: { kind: 'sketchLine', entity: 9 }, pitch: 4, ...more }, sketch })
  const h = of({ angleDeg: 900 })
  assert.deepEqual([h.shape, h.what, h.path, h.value, h.shown, h.turns, h.slow], ['arrow', 'length', 'angleDeg', 900, 10, 2.5, true])
  // Round Z at X = -3, Y = 2: half a turn on from the outermost place, and 10 mm along.
  near(h.moves.at(-1)([4, 2, 0]), [-10, 2, 10])
  near(h.moves[Math.round((h.moves.length - 1) / 10)]([4, 2, 0]), [-3, 9, 1], 1e-6)
  assert.deepEqual([numberFor(h, 13, 0.5), numberFor(h, -5, 0.5), numberFor(of({ angleDeg: 900, pitch: 7 }), 5, 0.5)], [1170, 45, 257.14])
  assert.deepEqual([of().turns, of().value], [3, undefined], 'three where none is typed, as the engine has it')
  const down = of({ angleDeg: 90, pitch: -4 })
  near(down.dir, [0, 0, -1])
  near(down.moves.at(-1)([4, 2, 0]), [-3, -5, -1])
  near(of({ angleDeg: 90, leftHanded: true }).moves.at(-1)([4, 2, 0]), [-3, -5, 1])
  assert.ok(of({ angleDeg: 360000 }).moves.length < 1000)
  for (const exprs of [{ turns: 'n' }, { height: 'h' }, { pitch: 'p' }]) assert.equal(of({ exprs }), null, 'by a formula')
})

test('the regions a feature takes: all, the largest, by key and by a place inside', () => {
  const [plate, square] = sketch.regions
  const of = (want) => regionsOf(sketch, want)
  assert.deepEqual([of(undefined), of('all'), of('largest')], [[plate, square], [plate, square], [plate]])
  assert.deepEqual([of([square.key]), of([{ at: [1, 1] }]), of([[20.2, 0.2]]), of(['gone'])], [[square], [plate], [square], []])
  assert.equal(extrude({ kind: 'distance', from: 0, to: 1 }, { regions: [square.key] }).rim.length, 4)
  assert.equal(extrude({ kind: 'distance', from: 0, to: 1 }).rim.length, 8, 'a construction line is no side')
})

test('a pointer’s ray read along the arrow, square to it and slanted; none looking along it', () => {
  near(alongLine({ from: [100, 7, 0], dir: [-1, 0, 0] }, [0, 0, 0], [0, 1, 0]), 7)
  // From above and to the side, passing the line 3 mm behind it.
  const to = [0, -4, 3]
  const from = [50, 40, 3]
  near(alongLine({ from, dir: to.map((x, i) => (x - from[i]) * 2) }, [0, 0, 0], [0, 1, 0]), -4)
  assert.equal(alongLine({ from: [1, 90, 0], dir: [0, -1, 0] }, [0, 0, 0], [0, 1, 0]), null)
})

test('a drag goes by round steps of three pixels or more, and its number has no tail', () => {
  assert.deepEqual([0.001, 0.02, 0.05, 0.1, 0.3, 1, 5].map(stepAt), [0.01, 0.1, 0.2, 0.5, 1, 5, 20])
  assert.equal(onStep(0.1 + 0.2, 0.1), 0.3)
  assert.equal(Object.is(onStep(-0.01, 0.5), 0), true, 'no minus nothing')
})

test('a revolve’s dot stands on the outermost place of its outline, turned right-handed about the axis', () => {
  const at = (angleDeg, axis = { kind: 'sketchLine', entity: 9 }) => handleOf('revolve', { value: { sketchId: 1, axis, angleDeg }, sketch, elements: [{ id: 4, name: 'Bore', fit: { center: [0, 0, 0], axis: [0, 0, 2] } }] })
  const h = at(90)
  // The line runs along Z at X = -3; the outline's far side is at X = 4.
  near(h.turn.axis, [0, 0, 1])
  near([h.turn.centre[0], h.turn.centre[1], h.turn.start[0]], [-3, 2, 4])
  near(turned(h.turn.start, h.turn, 90).slice(0, 2), [-3, 9])
  assert.equal(at(undefined).deg, 360, 'a whole turn where none is typed')
  near(at(10, { kind: 'world', axis: 'x' }).turn.axis, [1, 0, 0])
  // One of the axes the part had before it was aligned again.
  near(at(10, { kind: 'world', axis: 'x', pose: [0, 0, 1, 5, 1, 0, 0, 0, 0, 1, 0, 0] }).turn.axis, [0, 1, 0])
  near(at(10, { kind: 'element', name: 'Bore' }).turn.axis, [0, 0, 1])
  assert.equal(at(10, { kind: 'element', id: 7 }), null)
  assert.equal(at(720), null)
  assert.deepEqual([numberFor(h, 412, 1), numberFor(h, 0, 1), numberFor(h, 44.6, 1)], [360, 1, 45])
})

test('the angle under the pointer: followed round past half a turn, stopped at a whole one, and read edge on', () => {
  const turn = { centre: [0, 0, 0], axis: [0, 0, 1], start: [10, 0, 0] }
  const above = ([x, y]) => [x, -y]
  const at = (deg, r = 10) => above([r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)])
  let was = 90
  for (const deg of [130, 200, 290, 350]) near((was = angleAt(turn, was, at(deg, 14), above)), deg, 0.2)
  near(angleAt(turn, was, at(20), above), 360, 0.2)
  const edgeOn = ([x, , z]) => [x, z]
  near(angleAt(turn, 60, [-5, 0], edgeOn), 120, 0.2)
  near(angleAt(turn, 300, [-5, 0], edgeOn), 240, 0.2)
})

test('a round’s dot stands where the round begins on the face, at any angle between the faces', () => {
  const of = (deg, radius) => handleOf('fillet', { value: { edges: [3], radius }, edge: { at: [1, 1, 0], sides: [[1, 0, 0], [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0]] } })
  near(of(90, 2).along, 2)
  near(of(60, 2).along, 2 * Math.sqrt(3))
  for (const deg of [60, 90, 135]) {
    const h = of(deg, 2)
    near(numberFor(h, h.along, 0.01), 2)
    // Every place of the round lies its radius from one middle, and it ends on both faces.
    const [arc] = h.rim
    near(arc[0], [1 + h.along, 1, 0])
    near(arc.at(-1), h.at.map((x, i) => x + [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0][i] * h.along))
    const half = (deg * Math.PI) / 360
    const middle = [1 + (2 / Math.sin(half)) * Math.cos(half), 1 + 2, 0]
    for (const p of arc) near(Math.hypot(...p.map((x, i) => x - middle[i])), 2)
  }
  assert.deepEqual([of(90).along, of(90).whole], [0, false], 'on the edge while no radius is typed')
  assert.equal(of(179.9, 2), null, 'faces that run on into each other')
  assert.equal(handleOf('fillet', { value: { edges: [], radius: 1 }, edge: { at: [0, 0, 0], sides: [[1, 0, 0], [0, 1, 0]] } }), null)
  assert.equal(handleOf('fillet', { value: { edges: [1], radius: 1 }, edge: null }), null, 'no edge picked in the view')
})

test('the ghost: the outline at both ends and the sides between', () => {
  const g = ghostOf(extrude({ kind: 'distance', from: 0, to: 6 }, { regions: 'largest' }))
  assert.equal(g.triangles.length, 4 * 2 * 9)
  assert.equal(g.lines.length, 2 * 4 * 6)
  const y = g.triangles.filter((_, i) => i % 3 === 1)
  near([Math.min(...y), Math.max(...y)], [2, 8])
  assert.equal(piecePoints({ kind: 'circle', c: [0, 0], r: 1 }).length, 49)
})

test('the edge a round stands on, read off the round itself: outside, in a corner, and none for one that is not straight', () => {
  const turn = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0]
  // Round the edge x = 10, y = 6 of a block, 2 mm, from z = 0 to 8; places in no order.
  const on = (c, out, from) => [40, 90, 0, 65, 20].flatMap((d) => [8, 0].map((z) => ({ p: turn(from + d).map((x, i) => c[i] + 2 * x + (i === 2 ? z : 0)), n: turn(from + d).map((x) => out * x + 0) })))
  const outer = edgeOfRound(on([8, 4, 0], 1, 0), 2)
  near(outer.at, [10, 6, 4])
  assert.equal(outer.sides.length, 2)
  near(outer.sides.map((s) => s[0]).sort((a, b) => a - b), [-1, 0])
  // A corner, the walls x = 0 and y = 0 and the part beyond them.
  near(edgeOfRound(on([2, 2, 0], -1, 180), 2).at, [0, 0, 4])
  const h = handleOf('fillet', { value: { edges: [1], radius: 3 }, edge: outer })
  near([h.along, h.scale], [3, 1])
  assert.equal(edgeOfRound(on([8, 4, 0], 1, 0), 3), null, 'of another radius')
  assert.equal(edgeOfRound([...on([8, 4, 0], 1, 0), { p: [0, 0, 0], n: [0, 0.6, 0.8] }], 2), null)
})
