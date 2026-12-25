// SPDX-License-Identifier: AGPL-3.0-only
// Strips of one extruded outline combined into one smooth face (facecurve.js): the pieces of the sketch the faces
// stand on, the run they make, the line, arc or curve that follows it, and the part put back where it does not build.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combineByCurve, endsOf, pieceUnder, planCurve, runOf, smoothOver } from '../src/facecurve.js'

const FRAME = { origin: [0, 0, 2], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
const line = (id, a, b) => ({ id, kind: 'line', a, b })
/** Strips of lines through places, numbered from `id`. */
const strips = (pts, id = 1) => pts.slice(1).map((p, i) => line(id + i, pts[i], p))
/** Places on a circle about [0, 0], angles in degrees. */
const round = (r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => ((from + (i / n) * (to - from)) * Math.PI) / 180).map((t) => [r * Math.cos(t), r * Math.sin(t)])
/** The wall of an extrusion standing on a line. */
const wall = ({ a, b }, way = null) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1])
  const normal = way ?? [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0]
  return { kind: 'plane', centroid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 5], normal, way: normal }
}
const near = (p, q, by = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < by

/** A sector: strips along a circle of 20 mm, and two straight sides to its centre. */
function sector() {
  const on = round(20, 0, 60, 8)
  const entities = [...strips(on), line(20, on.at(-1), [0, 0]), line(21, [0, 0], on[0])]
  return { id: 7, name: 'Outline', kind: 'sketch', status: 'ok', frame: FRAME, sketch: { entities, constraints: [], nextId: 40 } }
}

test('a face is found on the piece it was extruded from: a wall on a line, a round one on an arc', () => {
  const { sketch } = sector()
  assert.equal(pieceUnder(sketch, FRAME, wall(sketch.entities[2])), 3)
  // Beside it, turned another way, or lying flat: on none.
  const w = wall(sketch.entities[2])
  assert.equal(pieceUnder(sketch, FRAME, { ...w, centroid: [w.centroid[0] + 0.5, w.centroid[1], 5] }), null)
  assert.equal(pieceUnder(sketch, FRAME, wall(sketch.entities[2], [0, 1, 0])), null)
  assert.equal(pieceUnder(sketch, FRAME, { ...w, way: [0, 0, 1] }), null)
  const arc = { id: 5, kind: 'arc', c: [0, 0], r: 10, start: -0.5, sweep: 1 }
  const face = { kind: 'cylinder', radius: 10, center: [0, 0, 9], centroid: [9.6, 0, 4], way: [1, 0, 0] }
  assert.equal(pieceUnder({ entities: [arc] }, FRAME, face), 5)
  assert.equal(pieceUnder({ entities: [arc] }, FRAME, { ...face, centroid: [-9.6, 0, 4] }), null)
  assert.equal(pieceUnder({ entities: [{ ...arc, r: 11 }] }, FRAME, face), null)
})

test('the pieces in any order and either way round make one run; a gap or a closed ring makes none', () => {
  const on = strips(round(20, 0, 60, 4))
  const mixed = [on[2], line(9, on[0].b, on[0].a), on[3], on[1]]
  const run = runOf(mixed)
  assert.equal(run.length, 4)
  for (let i = 1; i < 4; i++) assert.ok(near(run[i - 1].to, run[i].from))
  assert.equal(runOf([on[0], on[2]]), null)
  assert.equal(runOf(strips([[0, 0], [1, 0], [0, 1], [0, 0]])), null)
})

test('the simplest piece that follows them: a line, an arc either way it bows, a curve through the rest', () => {
  const flat = smoothOver(runOf(strips([[0, 0], [5, 0.005], [10, 0]])))
  assert.deepEqual([flat.piece.kind, flat.word], ['line', 'flat'])
  for (const pts of [round(20, 10, 80, 12), round(20, 80, 10, 12), round(20, 200, 120, 12)]) {
    const { piece } = smoothOver(runOf(strips(pts)))
    assert.equal(piece.kind, 'arc')
    assert.ok(near(piece.c, [0, 0], 0.3) && Math.abs(piece.r - 20) < 0.3, JSON.stringify(piece))
    const ends = endsOf(piece)
    assert.ok([pts[0], pts.at(-1)].every((p) => ends.some((q) => near(p, q))))
  }
  const wave = Array.from({ length: 13 }, (_, i) => [i * 2, 1.5 * Math.sin(i / 3)])
  const curve = smoothOver(runOf(strips(wave))).piece
  assert.equal(curve.kind, 'spline')
  assert.deepEqual([curve.pts[0], curve.pts.at(-1)], [wave[0], wave.at(-1)])
  // A sliver between two strips gives the curve no point of its own to wave through.
  const sliver = [...wave.slice(0, 6), [wave[5][0] + 0.03, wave[5][1] + 0.01], ...wave.slice(6)]
  assert.equal(smoothOver(runOf(strips(sliver))).piece.pts.length, curve.pts.length)
})

test('a corner is not rounded off, and an arc is not put where the outline ran on straight', () => {
  assert.equal(smoothOver(runOf(strips([[0, 0], [10, 0], [10, 10]]))), null)
  // A turn that is no corner, between strips too long for it.
  assert.equal(smoothOver(runOf(strips([[0, 0], [40, 0], [75, 18]]))), null)
  const pts = round(20, 0, 60, 8)
  assert.equal(smoothOver(runOf(strips(pts)), [[0, 1], null]).piece.kind, 'arc')
  assert.equal(smoothOver(runOf(strips(pts)), [[0.2, 1], null]).piece.kind, 'spline')
})

test('planned on the sketch: the strips out, one arc in, its ends on the neighbours; a face of no piece leaves it alone', () => {
  const f = sector()
  const plan = planCurve(f, f.sketch.entities.slice(0, 8).map((e) => wall(e)))
  assert.deepEqual(plan.gone.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(plan.word, 'round')
  assert.deepEqual(plan.joins.map(({ entity, at }) => [entity, at]).sort(), [[20, 'a'], [21, 'b']])
  assert.equal(planCurve(f, [wall(f.sketch.entities[0]), { ...wall(f.sketch.entities[1]), centroid: [90, 0, 0] }]), null)
  assert.equal(planCurve(f, [wall(f.sketch.entities[0])]), null)
})

/** The engine with the sector extruded: the rows after the change, and which features then fail. */
function engine({ after = 5, broken = false, refuse = false } = {}) {
  const calls = []
  let changed = false
  const extrude = { id: 8, name: 'Blank', kind: 'extrude', sketchId: 7, status: 'ok' }
  const call = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_feature_list') return { json: { features: [sector(), { ...extrude, ...(changed && broken ? { status: 'failed', message: 'no' } : {}) }] } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'c' } }
    // The steps, in one go (sketchedit.js playOps).
    if (tool === 'bananascan_batch') {
      if (refuse) return { json: { results: [{ ok: false, error: { message: 'refused' } }] } }
      changed = true
    }
    return { json: {} }
  }
  const faces = sector().sketch.entities.slice(0, 8).map((e) => wall(e))
  const run = () => combineByCurve(call, { faces, body: 'Body', before: 12, describe: async () => ({ faceList: Array.from({ length: after }, () => ({})) }) })
  return { run, calls, names: () => calls.map(([t]) => t) }
}

test('made in the engine: the strips taken out, the arc drawn and joined, the part built again', async () => {
  const e = engine()
  assert.deepEqual(await e.run(), { word: 'round' })
  const [out, drawn, held] = e.calls.find(([t]) => t === 'bananascan_batch')[1].calls.map((c) => c.arguments)
  assert.equal(out.remove.pieces.length, 8)
  assert.deepEqual([drawn.add.entities[0].kind, drawn.add.entities[0].id], ['arc', 40])
  assert.deepEqual(held.add.constraints.map((c) => [c.kind, c.p.entity, c.p.at, c.q.entity, c.q.at]).sort((a, b) => a[3] - b[3]), [['coincident', 40, 'b', 20, 'a'], ['coincident', 40, 'a', 21, 'b']])
  assert.ok(!e.names().includes('history_restore'))
})

test('a part that does not build on it, or loses no face by it, is put back', async () => {
  for (const o of [{ broken: true }, { after: 12 }, { refuse: true }]) {
    const e = engine(o)
    assert.equal(await e.run(), null)
    assert.equal(e.names().at(-1), 'history_restore', JSON.stringify(o))
  }
})
