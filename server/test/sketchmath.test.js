// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor's geometry (public/sketchmath.js): distances to pieces,
// the scan's cut read against them, a piece brought onto it, what can hold
// what is picked, and a corner's round that leaves the outline its size.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { constructionStep, anchorsOf, arcThrough, boundsOf, curvePoints, cutRuns, cutShare, densified, dimensionStep, dist, distanceTo, drawnOn, fitCircle, fitLine, fitToCut, joined, labelAt, lastAnswer, liesAsDrawn, materialSide, measured, movedPiece, nearestAnchor, nearestPiece, pathOf, pieceReadings, readCut, rectangleOn, relationPieces, relationsFor, roundStep } from '../public/sketchmath.js'

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b} within ${tol}`)
const LINE = { id: 1, kind: 'line', a: [0, 0], b: [10, 0] }
const UP = { id: 2, kind: 'line', a: [10, 0], b: [10, 6] }
const ARC = { id: 3, kind: 'arc', c: [0, 0], r: 5, start: 0, sweep: Math.PI / 2 }
const CIRCLE = { id: 4, kind: 'circle', c: [20, 0], r: 2 }
const ALL = [LINE, UP, ARC, CIRCLE]

/** A little noise, the same each time. */
let seed = 1
const noise = (s) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * s

test('how far a point lies from a piece, its ends where it ends', () => {
  near(distanceTo(LINE, [5, 3]), 3)
  near(distanceTo(LINE, [13, 4]), 5)
  near(distanceTo(CIRCLE, [20, 5]), 3)
  near(distanceTo(CIRCLE, [20, 0]), 2)
  near(distanceTo(ARC, [3, 4]), 0)
  near(distanceTo(ARC, [0, -5]), Math.hypot(5, 5))
  near(distanceTo({ kind: 'point', p: [1, 1] }, [4, 5]), 5)
  const c = { id: 9, kind: 'spline', pts: [[0, 0], [5, 2], [10, 0]] }
  near(distanceTo(c, [5, 2]), 0)
  assert.ok(distanceTo(c, [5, 3]) < 1.01)
})

test('an arc through three points, either way round, and none through a line', () => {
  for (const [a, b] of [[[5, 0], [0, 5]], [[0, 5], [5, 0]]]) {
    const arc = arcThrough(a, b, [5 * Math.SQRT1_2, 5 * Math.SQRT1_2])
    near(arc.r, 5)
    near(arc.sweep, Math.PI / 2)
    near(arc.start, 0)
  }
  near(arcThrough([5, 0], [0, 5], [-5 * Math.SQRT1_2, -5 * Math.SQRT1_2]).sweep, 1.5 * Math.PI)
  assert.equal(arcThrough([0, 0], [2, 0], [1, 0]), null)
})

test('a piece drawn: its path, its box, its points to take hold of', () => {
  assert.equal(pathOf(LINE), 'M0 0L10 0')
  assert.match(pathOf(ARC), /^M5 0A5 5 0 0 0 /)
  assert.deepEqual(boundsOf([LINE, CIRCLE], [{ points: [[0, 9]] }]), { min: [0, -2], max: [22, 9] })
  assert.equal(boundsOf([]), null)
  assert.deepEqual(anchorsOf(ARC).map((a) => a.at), ['a', 'b', 'center'])
  assert.deepEqual(anchorsOf({ kind: 'spline', pts: [[0, 0], [1, 1], [2, 0]] }).map((a) => a.at), ['a', 'p1', 'b'])
  assert.equal(nearestAnchor(ALL, [10.2, 0.1], 1).at, 'b')
  assert.equal(nearestAnchor(ALL, [10.2, 0.1], 1, (id) => id === 1).piece, 2)
  assert.equal(nearestPiece(ALL, [7, 0.3], 1), 1)
  assert.equal(nearestPiece(ALL, [50, 0], 1), null)
  // A closed curve comes back to where it began.
  const ring = curvePoints([[1, 0], [0, 1], [-1, 0], [0, -1]], true)
  near(dist(ring[0], ring.at(-1)), 0)
  for (const p of ring) near(dist(p, [0, 0]), 1, 0.06)
})

test('the cut read against the sketch: within, off, and another wall; what it began on stays its own', () => {
  const pts = densified([{ closed: false, points: [[0, 0.02], [10, 0.02]] }, { closed: false, points: [[0, 40], [10, 40]] }], 0.5)
  assert.equal(pts[0].length, 21)
  const read = readCut(pts, [LINE])
  assert.equal(read[0][3].piece, 1)
  near(read[0][3].d, 0.02)
  assert.ok(read[1].every((r) => r === null))
  const mine = read
  assert.deepEqual(cutShare(read, mine, 0.1), { n: 21, within: 21 })
  // The line taken 5 mm off: still its cut, and off; the other wall is neither.
  const off = readCut(pts, [{ ...LINE, a: [0, 5], b: [10, 5] }])
  assert.deepEqual(cutShare(off, mine, 0.1), { n: 21, within: 0 })
  const runs = cutRuns(pts, off, 0.1, mine)
  assert.deepEqual([runs.within.length, runs.off.length, runs.far.length], [0, 1, 1])
  near(pieceReadings(read).get(1).rms, 0.02)
  // Construction is no part of the profile.
  assert.ok(readCut(pts, [{ ...LINE, construction: true }])[0].every((r) => r === null))
})

test('lines and circles of least squares, a piece brought onto the cut without its corners', () => {
  const l = fitLine(Array.from({ length: 50 }, (_, i) => [i, 3 + noise(0.01)]))
  near(Math.abs(l.dir[0]), 1, 1e-3)
  const c = fitCircle(Array.from({ length: 60 }, (_, i) => [4 + 2.5 * Math.cos(i / 9.5) + noise(0.005), -1 + 2.5 * Math.sin(i / 9.5) + noise(0.005)]))
  near(c.r, 2.5, 0.003)
  near(c.c[0], 4, 0.003)
  assert.equal(fitCircle(Array.from({ length: 20 }, (_, i) => [i, 0])), null)
  // A rectangle's cut with rounded corners: its side at 0.4 is put there, along it unmoved.
  const cut = [{ closed: false, points: [[0, 1], [0.2, 0.55], [0.6, 0.4], ...Array.from({ length: 90 }, (_, i) => [0.6 + i * 0.1, 0.4 + noise(0.01)]), [9.8, 0.55], [10, 1]] }]
  const pts = densified(cut, 0.1)
  const set = fitToCut(LINE, pts, readCut(pts, [LINE], 3))
  near(set.a[1], 0.4, 0.01)
  near(set.b[1], 0.4, 0.01)
  near(set.a[0], 0, 0.01)
  const ring = densified([{ closed: true, points: Array.from({ length: 80 }, (_, i) => [20.5 + 2.2 * Math.cos(i / 12.73), 0.3 + 2.2 * Math.sin(i / 12.73)]) }], 0.1)
  const on = fitToCut(CIRCLE, ring, readCut(ring, [CIRCLE], 3))
  near(on.r, 2.2, 0.005)
  near(on.c[0], 20.5, 0.005)
  assert.equal(fitToCut(LINE, ring, readCut(ring, [LINE], 1)), null)
})

test('what is picked says what can hold it', () => {
  const kinds = (picked) => relationsFor(picked, ALL).map((c) => c.kind)
  assert.deepEqual(kinds([{ piece: 1 }]), ['horizontal', 'vertical', 'length'])
  assert.deepEqual(kinds([{ piece: 1 }, { piece: 2 }]), ['horizontal', 'vertical', 'parallel', 'perpendicular', 'collinear', 'equal', 'angle'])
  assert.deepEqual(kinds([{ piece: 3 }, { piece: 4 }]), ['concentric', 'equal', 'tangent', 'distance'])
  assert.deepEqual(kinds([{ piece: 1 }, { piece: 4 }]), ['tangent'])
  assert.deepEqual(kinds([{ piece: 4 }]), ['diameter'])
  assert.deepEqual(kinds([{ piece: 1, at: 'a' }, { piece: 4, at: 'center' }]), ['coincident', 'distance', 'distanceX', 'distanceY'])
  assert.deepEqual(kinds([{ piece: 4, at: 'center' }, { piece: 1 }]), ['pointOn', 'distance'])
  assert.deepEqual(kinds([{ piece: 1, at: 'a' }, { piece: 1, at: 'b' }, { piece: 2 }]), ['symmetric'])
  assert.deepEqual(kinds([]), [])
  const both = relationsFor([{ piece: 1 }, { piece: 2 }], ALL).find((c) => c.kind === 'horizontal')
  assert.deepEqual(both.constraints, [{ kind: 'horizontal', entity: 1 }, { kind: 'horizontal', entity: 2 }])
  // What they have already is not offered, nor level to an upright line.
  const has = relationsFor([{ piece: 1 }], ALL, [{ id: 9, kind: 'vertical', entity: 1 }, { id: 10, kind: 'length', entity: 1, value: 10 }])
  assert.deepEqual(has, [])
  assert.deepEqual(relationsFor([{ piece: 1 }, { piece: 2 }], ALL, [{ id: 9, kind: 'horizontal', entity: 1 }, { id: 11, kind: 'parallel', a: 2, b: 1 }]).map((c) => c.kind), ['horizontal', 'vertical', 'perpendicular', 'collinear', 'equal', 'angle'])
  // Two level lines: how far apart, not at what angle.
  assert.ok(relationsFor([{ piece: 1 }, { piece: 7 }], [LINE, { ...LINE, id: 7, a: [0, 4], b: [10, 4] }]).some((c) => c.kind === 'distance'))
})

test('dimensions measured, written, given another number', () => {
  near(measured({ kind: 'length', entity: 1 }, ALL), 10)
  near(measured({ kind: 'diameter', entity: 4 }, ALL), 4)
  near(measured({ kind: 'angle', a: 1, b: 2 }, ALL), 90)
  near(measured({ kind: 'distance', p: { entity: 4, at: 'center' }, q: { line: 2 } }, ALL), 10)
  near(measured({ kind: 'distance', p: { entity: 1, at: 'a' }, q: { entity: 4, at: 'center' }, axis: 'x' }, ALL), 20)
  assert.equal(measured({ kind: 'length', entity: 99 }, ALL), null)
  assert.deepEqual(labelAt({ kind: 'length', entity: 1 }, ALL), [5, 0])
  assert.deepEqual(dimensionStep({ id: 8, kind: 'length', entity: 1, value: 10, expr: 'w', place: { off: 1, along: 0 } }, 12), { remove: { constraints: [8] }, add: { constraints: [{ id: 8, kind: 'length', entity: 1, value: 12, place: { off: 1, along: 0 } }], infer: false } })
  assert.deepEqual(relationPieces({ kind: 'distance', p: { entity: 4, at: 'center' }, q: { line: 2 } }), [4, 2])
})

test('an end dragged takes the ends joined to it', () => {
  const rel = [{ kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } }, { kind: 'coincident', p: { entity: 2, at: 'a' }, q: { entity: 3, at: 'a' } }]
  assert.deepEqual(joined(rel, 1, 'b').map((x) => x.entity).sort(), [1, 2, 3])
  assert.equal(joined(rel, 1, 'a').length, 1)
  assert.deepEqual(movedPiece(LINE, 'b', [9, 1]).b, [9, 1])
  // An arc's end moved keeps its sweep and its other end.
  const m = movedPiece(ARC, 'a', [6, 0])
  near(m.sweep, ARC.sweep)
  near(dist([m.c[0] + m.r * Math.cos(m.start + m.sweep), m.c[1] + m.r * Math.sin(m.start + m.sweep)], [0, 5]), 0, 1e-9)
})

test('a piece drawn on a point, or on a centre, is joined to it by name; ends on ends are left to the engine', () => {
  const POINT = { id: 9, kind: 'point', p: [3, 3] }
  const sheet = { pieces: [...ALL, POINT], relations: [{ id: 12, kind: 'horizontal', entity: 1 }] }
  const line = { kind: 'line', a: [3, 3], b: [10, 6] }
  const from = [{ p: [3, 3], on: { entity: 9, at: 'center' } }, { p: [10, 6], on: { entity: 2, at: 'b' } }]
  // Its id is past the pieces' and the relations', for the relation to name it.
  assert.deepEqual(drawnOn(line, from, sheet), { entities: [{ ...line, id: 13 }], constraints: [{ kind: 'coincident', p: { entity: 13, at: 'a' }, q: { entity: 9, at: 'center' } }] })
  assert.deepEqual(drawnOn(line, [from[0], { p: [10, 6] }].reverse(), sheet).constraints[0].p, { entity: 13, at: 'a' })
  // Nothing under it, or an end on an end: as before.
  assert.deepEqual(drawnOn(line, [{ p: [3, 3] }, from[1]], sheet), { entities: [line] })
  // A circle about a line's end, and one whose rim only was clicked there.
  const round = { kind: 'circle', c: [10, 6], r: 2 }
  assert.deepEqual(drawnOn(round, [from[1], { p: [12, 6] }], sheet).constraints, [{ kind: 'coincident', p: { entity: 13, at: 'center' }, q: { entity: 2, at: 'b' } }])
  assert.deepEqual(drawnOn({ ...round, c: [8, 6] }, [{ p: [8, 6] }, from[1]], sheet), { entities: [{ ...round, c: [8, 6] }] })
  // A curve that starts on it and one of whose places is a line's end; its last place on another line's end is the engine's.
  const curve = { kind: 'spline', pts: [[3, 3], [5, 9], [10, 6]] }
  assert.deepEqual(drawnOn(curve, [from[0], { p: [5, 9] }, from[1]], sheet).constraints, [{ kind: 'coincident', p: { entity: 13, at: 'a' }, q: { entity: 9, at: 'center' } }])
  // Steps given ids already, and steps whose ids are not known yet.
  assert.equal(drawnOn(line, from, sheet, [{ add: { entities: [{ id: 20 }] } }]).entities[0].id, 21)
  assert.ok(drawnOn(line, from, sheet, [], true).entities[0].id > 1000)
})

test('a rectangle’s corners put on a point or a centre are joined to it, whichever way it is drawn; nothing where nothing was', () => {
  const POINT = { id: 9, kind: 'point', p: [3, 3] }
  const sheet = { pieces: [...ALL, POINT], relations: [{ id: 12, kind: 'horizontal', entity: 1 }] }
  const on = { p: [3, 3], on: { entity: 9, at: 'center' } }
  // The engine's sides, bottom, right, top and left, each start at a corner: which one the point is at.
  for (const [to, side] of [[[8, 9], 0], [[1, 9], 1], [[1, 1], 2], [[8, 1], 3]]) {
    const r = rectangleOn([on, { p: to }], sheet)
    assert.deepEqual(r, { shapes: [{ kind: 'rectangle', from: [3, 3], to, id: 13 }], constraints: [{ kind: 'coincident', p: { entity: 13 + side, at: 'a' }, q: on.on }] })
    assert.deepEqual(rectangleOn([{ p: to }, on], sheet).constraints, r.constraints, 'the opposite corner')
  }
  const both = rectangleOn([on, { p: [20, 0], on: { entity: 4, at: 'center' } }], sheet)
  assert.deepEqual(both.constraints.map((c) => [c.p.entity, c.q.entity]), [[16, 9], [14, 4]])
  // On a line's end, the engine's own; on nothing, as before.
  const plain = { shapes: [{ kind: 'rectangle', from: [10, 6], to: [12, 9] }] }
  assert.deepEqual(rectangleOn([{ p: [10, 6], on: { entity: 2, at: 'b' } }, { p: [12, 9] }], sheet), plain)
  assert.deepEqual(rectangleOn([{ p: [10, 6] }, { p: [12, 9] }], sheet), plain)
  // The next piece is numbered past its four sides.
  assert.equal(drawnOn({ kind: 'line', a: [3, 3], b: [5, 5] }, [on, { p: [5, 5] }], sheet, [{ add: both }]).entities[0].id, 17)
})

test('the side of a fitted plane the material is on: what the scan says there, else where more of it lies', () => {
  const up = [0, 0, 1]
  assert.equal(materialSide(up, [0.1, 0, 0.99], -1, 9), -1)
  // The floor of a deep pocket, its plane looking into the material: the scan's own normal decides, not the bulk.
  assert.equal(materialSide(up, [0, 0, -1], -9, 1), 1)
  assert.equal(materialSide(up, null, -1, 9), 1)
  assert.equal(materialSide(up, [1, 0, 0.1], -9, 1), -1)
})

test('the last step passed over by an older one is asked for again; one no longer wanted is let go', async () => {
  let asked = 0
  const says = (...list) => {
    asked = 0
    return async () => list[Math.min(++asked, list.length) - 1]
  }
  const over = { superseded: true }
  assert.deepEqual(await lastAnswer(says({ sheet: 1 }), () => true, [0]), { sheet: 1 })
  assert.equal(asked, 1)
  assert.deepEqual(await lastAnswer(says(over, over, { sheet: 2 }), () => true, [0, 0]), { sheet: 2 })
  assert.equal(asked, 3)
  // Passed over each time: said, not waited for without end.
  assert.equal(await lastAnswer(says(over), () => true, [0, 0]), null)
  assert.equal(asked, 3)
  // A later step of this window's own has taken its place.
  assert.equal(await lastAnswer(says(over), () => false, [0]), over)
  assert.equal(asked, 1)
})

test("a corner's round leaves the outline its size: a side's length is held to the other side instead", () => {
  const relations = [{ id: 20, kind: 'length', entity: 1, value: 10 }, { id: 21, kind: 'length', entity: 2, value: 6, expr: 'h' }, { id: 22, kind: 'length', entity: 5, value: 3 }]
  const op = roundStep(1, 2, { pieces: ALL, relations, radius: 2 })
  assert.deepEqual(op.remove, { constraints: [20, 21] })
  assert.deepEqual(op.add.rounds, [{ a: 1, b: 2, radius: 2 }])
  assert.deepEqual(op.add.constraints, [
    { kind: 'distance', p: { entity: 1, at: 'a' }, q: { line: 2 }, value: 10 },
    { kind: 'distance', p: { entity: 2, at: 'b' }, q: { line: 1 }, value: 6, expr: 'h' },
  ])
  // No radius given: the scan's. Nothing held: nothing moved.
  assert.deepEqual(roundStep(1, 2, { pieces: ALL, relations: [] }), { add: { rounds: [{ a: 1, b: 2 }], infer: false } })
  assert.equal(roundStep(1, 3, { pieces: ALL, relations }).remove, undefined)
})

test('a sketch set whole lies as it was drawn, or not: each piece by its number, an arc by its ends too', () => {
  const was = { entities: ALL }
  const moved = (id, d) => ({ entities: ALL.map((e) => (e.id === id ? { ...e, ...d } : e)) })
  assert.ok(liesAsDrawn(was, { entities: [...ALL].reverse() }))
  assert.ok(liesAsDrawn(was, moved(1, { b: [10.004, 0] })))
  assert.equal(liesAsDrawn(was, moved(1, { b: [10, 0.3] })), false)
  assert.equal(liesAsDrawn(was, moved(4, { r: 2.1 })), false)
  assert.equal(liesAsDrawn(was, moved(3, { sweep: 1.5 })), false)
  assert.equal(liesAsDrawn(was, { entities: ALL.slice(1) }), false)
  assert.equal(liesAsDrawn(was, null), false)
})

test('pieces as construction, and as outline again: taken out and drawn again as the other', () => {
  const line = { id: 3, kind: 'line', a: [0, 0], b: [5, 0], fitted: true }
  const axis = { id: 4, kind: 'line', a: [0, -5], b: [0, 5], construction: true }
  assert.deepEqual(constructionStep([line, axis]), { remove: { pieces: [3] }, add: { entities: [{ kind: 'line', a: [0, 0], b: [5, 0], construction: true }] } })
  assert.deepEqual(constructionStep([axis]), { remove: { pieces: [4] }, add: { entities: [{ kind: 'line', a: [0, -5], b: [0, 5] }] } })
  assert.equal(constructionStep([{ id: 5, kind: 'line', projected: true }, { id: 6, kind: 'point', p: [0, 0] }]), null)
})
