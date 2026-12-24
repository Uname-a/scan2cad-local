// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor's further tools as steps (public/sketchtools.js, sketchtext.js; PARITY.md X13).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkOps } from '../src/sketchedit.js'
import { anchorAt, densified, dist } from '../public/sketchmath.js'
import { alongStroke, chamferStep, extendStep, mirrorStep, offsetStep, patternStep, runsOf, shapeAlong, shapeOf, shapePieces, splitStep, stretchStep } from '../public/sketchtools.js'
import { outlinesOf } from '../public/sketchtext.js'

const near = (p, q, by = 1e-6) => assert.ok(dist(p, q) < by, `${p} is not ${q}`)
const line = (id, a, b, more = {}) => ({ id, kind: 'line', a, b, ...more })
const join = (id, p, pa, q, qa) => ({ id, kind: 'coincident', p: { entity: p, at: pa }, q: { entity: q, at: qa } })
/** An L: along u, a round, up v; and a line to mirror about at u = -5. */
const sheet = {
  pieces: [line(1, [0, 0], [10, 0]), { id: 2, kind: 'arc', c: [10, 2], r: 2, start: -Math.PI / 2, sweep: Math.PI / 2 }, line(3, [12, 2], [12, 8]), line(4, [-5, -5], [-5, 20], { construction: true }), { id: 5, kind: 'circle', c: [4, 4], r: 1 }],
  relations: [join(10, 1, 'b', 2, 'a'), join(11, 2, 'b', 3, 'a'), { id: 12, kind: 'tangent', a: 1, b: 2 }, { id: 13, kind: 'tangent', a: 2, b: 3 }, { id: 14, kind: 'length', entity: 3, value: 6 }],
}

test('mirror: the copies lie across the line, held symmetric, their joined ends once', () => {
  const op = mirrorStep([1, 2, 3, 5], 4, sheet)
  checkOps([op])
  const [l, a, , c] = op.add.entities
  assert.deepEqual([l.a, l.b, l.id], [[-10, 0], [-20, 0], 15])
  // The arc’s ends change places: it still runs counter-clockwise.
  near(anchorAt(a, 'b'), [-20, 0])
  near(anchorAt(a, 'a'), [-22, 2])
  near(c.c, [-14, 4])
  const kinds = (k) => op.add.constraints.filter((x) => x.kind === k)
  assert.equal(kinds('coincident').length, 2)
  // Four ends of the chain and the circle’s centre.
  assert.equal(kinds('symmetric').length, 5)
  assert.equal(kinds('equal').length, 2)
  assert.ok(kinds('symmetric').every((x) => x.about.line === 4))
})

test('mirror: an end on the line is shared, about an axis of the sheet too, and nothing picked says so', () => {
  const op = mirrorStep([1], 'y', sheet)
  assert.deepEqual(op.add.constraints[0], { kind: 'coincident', p: { entity: 1, at: 'a' }, q: { entity: 15, at: 'a' } })
  assert.equal(op.add.constraints[1].about, 'y')
  assert.ok(mirrorStep([], 4, sheet).why)
  assert.ok(mirrorStep([1], 5, sheet).why)
})

test('offset: a run set off keeps its corners, its round grows about the same centre', () => {
  assert.equal(runsOf(sheet.pieces.slice(0, 3), sheet.relations)[0].links.length, 3)
  const op = offsetStep([1, 2, 3], 1, { near: 1, side: [5, -3] }, sheet)
  checkOps([op])
  const by = Object.fromEntries(op.add.entities.map((e) => [e.kind + (e.a?.[0] ?? ''), e]))
  near(by.line0.b, [10, -1])
  near([by.arc.r, 0], [3, 0])
  near(by.line13.a, [13, 2])
  assert.equal(op.add.constraints.filter((c) => c.kind === 'distance' && c.value === 1).length, 2)
  assert.equal(op.add.constraints.filter((c) => c.kind === 'radius').length, 0)
  // Inwards by more than the round has: nothing of it is left.
  assert.ok(offsetStep([1, 2, 3], 2.5, { near: 1, side: [5, 3] }, sheet).why)
})

test('offset: closed runs go inwards together, each into its own inside', () => {
  const p = [[0, 0], [10, 0], [10, 10], [0, 10]]
  const square = { pieces: [...p.map((a, i) => line(i + 1, a, p[(i + 1) % 4])), { id: 5, kind: 'circle', c: [5, 5], r: 1 }], relations: [] }
  const op = offsetStep([1, 2, 3, 4, 5], 0.5, { near: 1, side: [5, 1] }, square)
  const [a] = op.add.entities
  near(a.a, [0.5, 0.5])
  near(a.b, [9.5, 0.5])
  assert.equal(op.add.entities.at(-1).r, 0.5)
})

test('extend: to the next piece on its way, held on it; a joined end is left', () => {
  const s = { pieces: [line(1, [0, 0], [4, 0]), line(2, [9, -3], [9, 3]), { id: 3, kind: 'circle', c: [7, 0], r: 1 }], relations: [{ id: 9, kind: 'length', entity: 1, value: 4 }] }
  const op = extendStep(1, [3.8, 0.1], s)
  checkOps([op])
  near(op.set[1].b, [6, 0])
  assert.deepEqual(op.add.constraints, [{ kind: 'pointOn', p: { entity: 1, at: 'b' }, on: { curve: 3 } }])
  assert.deepEqual(op.remove, { constraints: [9] })
  assert.ok(extendStep(1, [0, 0], s).why)
  assert.ok(extendStep(1, [10, 0], sheet).why)
  const arc = { pieces: [{ id: 1, kind: 'arc', c: [0, 0], r: 5, start: 0, sweep: 1 }, line(2, [0, 0], [0, 8])], relations: [] }
  const run = extendStep(1, anchorAt(arc.pieces[0], 'b'), arc)
  assert.ok(Math.abs(run.set[1].sweep - Math.PI / 2) < 1e-9)
})

test('split: what held the far end holds the second piece, the length from end to end', () => {
  const op = splitStep(1, [4, 0.2], sheet)
  checkOps([op])
  assert.deepEqual(op.set[1], { b: [4, 0] })
  assert.deepEqual(op.remove.constraints, [10, 12])
  assert.ok(op.add.constraints.some((c) => c.kind === 'tangent' && c.a === 15 && c.b === 2))
  assert.ok(op.add.constraints.some((c) => c.kind === 'coincident' && c.p.entity === 15 && c.p.at === 'b' && c.q.entity === 2))
  const up = splitStep(3, [12, 5], sheet)
  assert.ok(up.add.constraints.some((c) => c.kind === 'distance' && c.value === 6 && c.p.entity === 3 && c.q.entity === 15))
  assert.equal(splitStep(5, [5, 4], sheet).add.entities.length, 2)
  assert.ok(splitStep(1, [0, 0], sheet).why)
})

test('chamfer: the corner cut off by as much on either side', () => {
  const s = { pieces: [line(1, [0, 0], [10, 0]), line(2, [10, 0], [10, 6])], relations: [join(5, 1, 'b', 2, 'a'), { id: 6, kind: 'length', entity: 1, value: 10 }] }
  const op = chamferStep(1, 2, 1.5, s)
  checkOps([op])
  assert.deepEqual(op.remove.constraints, [5, 6])
  near(op.set[1].b, [8.5, 0])
  near(op.set[2].a, [10, 1.5])
  assert.equal(op.add.constraints.filter((c) => c.kind === 'distance' && c.value === 1.5).length, 2)
  // The length asked for stays the part’s.
  assert.ok(op.add.constraints.some((c) => c.kind === 'distance' && c.value === 10))
  assert.ok(chamferStep(1, 2, 7, s).why)
})

test('shapes and copies as the engine takes them', () => {
  assert.deepEqual(shapeOf('slot', [[0, 0], [10, 0], [3, 2]]), { kind: 'slot', from: [0, 0], to: [10, 0], width: 4 })
  assert.equal(shapeOf('polygon', [[0, 0], [2, 0]], { sides: 5 }).sides, 5)
  assert.equal(shapeOf('ellipse', [[0, 0], [2, 0]]), null)
  assert.deepEqual(patternStep('row', [1], [[0, 0], [5, 0]], 3).add.patterns, [{ kind: 'rectangular', pieces: [1], step: [5, 0], count: 3 }])
  assert.ok(patternStep('round', [], [[0, 0]], 3).why)
  checkOps([patternStep('round', [1], [[0, 0]], 3), { add: { shapes: [shapeOf('ellipse', [[0, 0], [2, 0], [0, 1]])] } }])
})

/** Points of the scan's cut along a shape, with noise. */
function cutOf(shape, noise = 0.02) {
  let s = 5
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5
  const loop = shapePieces(shape).flatMap((e) => (e.kind === 'line' ? [e.a] : e.kind === 'arc' ? Array.from({ length: 40 }, (_, i) => anchorAt({ ...e, sweep: (e.sweep * i) / 40 }, 'b')) : Array.from({ length: 40 }, (_, i) => anchorAt({ ...e, kind: 'arc', start: 0, sweep: (i * Math.PI) / 20 }, 'b'))))
  // An arc of a slot is drawn the other way round than its sides.
  const c = loop.reduce((m, p) => [m[0] + p[0] / loop.length, m[1] + p[1] / loop.length], [0, 0])
  loop.sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]))
  return densified([{ closed: true, points: loop }], 0.2)[0].map((p) => [p[0] + rnd() * noise * 2, p[1] + rnd() * noise * 2])
}
const strokeOf = (pts) => pts.filter((_, i) => i % 9 === 0).map((p) => [p[0] + 0.15, p[1] - 0.1])

test('a stroke round the cut is the rectangle, the slot, the hexagon or the circle it is', () => {
  const T = 0.1
  const read = (shape) => {
    const pts = cutOf(shape)
    const far = [[40, 40], [41, 41], [42, 40]].flatMap((p) => Array.from({ length: 9 }, () => p))
    const a = alongStroke(strokeOf(pts), [far, pts], 0.6)
    assert.ok(a.closed && a.chain === 1)
    return shapeAlong(a.points, T)
  }
  const slot = read({ kind: 'slot', from: [2, 3], to: [14, 3], width: 6 })
  assert.equal(slot.kind, 'slot')
  assert.ok(Math.abs(slot.width - 6) < 0.05 && Math.abs(dist(slot.from, slot.to) - 12) < 0.05)
  assert.equal(slot.from[1], slot.to[1])
  const rect = read({ kind: 'rectangle', center: [1, 2], size: [8, 20] })
  assert.equal(rect.kind, 'rectangle')
  assert.ok(Math.abs(rect.size[0] - 8) < 0.05 && Math.abs(rect.size[1] - 20) < 0.05 && !rect.angleDeg && !rect.radius)
  const turned = read({ kind: 'rectangle', center: [1, 2], size: [8, 20], angleDeg: 20 })
  assert.ok(Math.abs(turned.angleDeg - 20) < 0.3)
  const hex = read({ kind: 'polygon', center: [0, 0], sides: 6, radius: 5, angleDeg: 0 })
  assert.deepEqual([hex.kind, hex.sides, Math.abs(hex.angleDeg % 60)], ['polygon', 6, 0])
  assert.equal(read({ kind: 'circle', center: [3, 3], radius: 4 }).kind, 'circle')
})

test('a stroke that is none of them is refused, and one along a stretch is a line or an arc of the engine’s own fit', () => {
  const l = densified([{ closed: false, points: [[0, 0], [9, 0], [9, 3], [3, 3], [3, 9], [0, 9], [0, 0]] }], 0.2)[0]
  assert.equal(shapeAlong(l, 0.1), null)
  const cut = densified([{ closed: true, points: [[0, 0], [20, 5], [20, 30], [0, 30]] }], 0.2)
  const a = alongStroke([[3, 0.6], [10, 2.4], [16, 4]], cut, 0.6)
  assert.ok(!a.closed)
  const op = stretchStep(a.points, 0.1)
  assert.equal(op.what.kind, 'line')
  checkOps([{ add: op.add }])
  assert.equal(op.add.fit.detail, 0)
  const round = Array.from({ length: 60 }, (_, i) => [8 * Math.cos(i / 40), 8 * Math.sin(i / 40)])
  assert.equal(stretchStep(round, 0.1).add.fit.arcs, 1)
})

test('lettering: the outline of ink is lines at its straight sides and curves at its round ones', () => {
  // A square ring's corner with a round hole: 200 px, the hole 60 in radius, edges softened over a pixel.
  const soft = (d) => Math.min(1, Math.max(0, 0.5 - d))
  const at = (x, y) => Math.min(soft(Math.max(Math.abs(x - 120), Math.abs(y - 120)) - 100), 1 - soft(Math.hypot(x - 120, y - 120) - 60))
  const pieces = outlinesOf(at, 240, 240, { scale: 0.05, from: [20, 220], to: [3, 4] })
  const lines = pieces.filter((e) => e.kind === 'line')
  assert.equal(lines.length, 4)
  assert.equal(pieces.length, 5)
  const corners = lines.flatMap((e) => [e.a, e.b])
  assert.ok(corners.some((p) => dist(p, [3, 4]) < 0.01) && corners.some((p) => dist(p, [13, 14]) < 0.01), JSON.stringify(corners))
  const hole = pieces.find((e) => e.kind === 'spline')
  assert.ok(hole.closed && hole.pts.every((p) => Math.abs(dist(p, [8, 9]) - 3) < 0.02))
})
