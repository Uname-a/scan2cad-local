// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shattered } from '../src/pipeline.js'
import { SNAP_DEG, axisLevels, leanBins, overhangWords, overhangs, profileCombos, slabCuts, snapPicks, snapSummary } from '../src/profile.js'
import { snapEdits, snapSketch, snapLog, squareShort } from '../src/snap.js'

const cand = (kind, pieces, off, extra = {}) => ({ kind, pieces, off, unit: 'deg', sigma: null, sigmas: null, constraints: [{ kind, ...(pieces.length === 1 ? { entity: pieces[0] } : { a: pieces[0], b: pieces[1] }) }], ...extra })

test('the snaps a designer would have drawn: on the axes first, then square and parallel, then 30, 45 and 60°, within ±0.5°', () => {
  const picks = snapPicks([
    cand('angle', [3, 4], 0.15, { nominal: 45 }),
    cand('vertical', [2], 0.098),
    cand('parallel', [5, 6], 0.3),
    cand('horizontal', [1], 0.01),
    cand('angle', [7, 8], 0.2, { nominal: 15 }), // not a standard angle here
    cand('vertical', [9], 0.7), // past ±0.5°
    { kind: 'collinear', pieces: [1, 2], off: 0.01, unit: 'mm', constraints: [{ kind: 'collinear' }] }, // a place, not an angle
    cand('perpendicular', [10, 11], 0.2),
  ])
  assert.deepEqual(picks.map((c) => `${c.kind}:${c.pieces}`), ['horizontal:1', 'vertical:2', 'perpendicular:10,11', 'parallel:5,6', 'angle:3,4'])
  assert.equal(SNAP_DEG, 0.5)
  assert.deepEqual(snapPicks(undefined), [])
})

test('a relation the snaps before it already say is left out: two lines each on the axes, a ring of parallels', () => {
  const picks = snapPicks([cand('horizontal', [1], 0.1), cand('horizontal', [2], 0.2), cand('parallel', [1, 2], 0.1), cand('parallel', [3, 4], 0.1), cand('parallel', [4, 5], 0.1), cand('parallel', [3, 5], 0.2), cand('perpendicular', [5, 1], 0.3)])
  // 1 ∥ 2 is said by both being level; 3 ∥ 5 by 3 ∥ 4 ∥ 5; 5 ⊥ 1 ties the ring to the axes.
  assert.deepEqual(picks.map((c) => `${c.kind}:${c.pieces}`), ['horizontal:1', 'horizontal:2', 'parallel:3,4', 'parallel:4,5', 'perpendicular:5,1'])
})

test('a short side a degree off is snapped where its end hardly moves; a long one, a standard angle, or one further off is not', () => {
  const lengths = new Map([[1, 3], [2, 50], [3, 2], [4, 3], [5, 3]])
  const of = (c) => snapPicks([c], { lengths }).length
  assert.equal(of(cand('vertical', [1], 1.337)), 1, '3 mm at 1.337°: 0.07 mm')
  assert.equal(of(cand('vertical', [2], 1.337)), 0, '50 mm: 1.17 mm')
  assert.equal(of(cand('vertical', [4], 1.95)), 0, '0.102 mm')
  assert.equal(of(cand('parallel', [1, 2], 1.2)), 1, 'the shorter of the two turns')
  assert.equal(of(cand('angle', [3, 4], 1, { nominal: 45 })), 0)
  assert.equal(of(cand('vertical', [3], 2.1)), 0)
  assert.equal(of(cand('vertical', [9], 1)), 0, 'a piece that is no line')
  assert.equal(snapPicks([cand('vertical', [1], 1)], { lengths: new Map([[1, 1.3]]) }).length, 0, 'a thin sheet’s edge')
  assert.equal(snapPicks([cand('vertical', [1], 0.7)], { lengths: new Map([[1, 8]]) }).length, 0, 'no short side')
  assert.equal(snapPicks([cand('vertical', [1], 1.337)]).length, 0, 'no lengths given: ±0.5°')
})

test('the snaps said: how many, of what, by how much', () => {
  const s = snapSummary([
    { words: 'on the part’s axes', offDeg: 0.098, movedMm: 0.012 },
    { words: 'at 45°', offDeg: 0.153, movedMm: 0.02 },
    { words: 'at 45°', offDeg: 0.147, movedMm: 0.004 },
  ])
  assert.equal(s, '3 faces snapped (1 on the part’s axes, 2 at 45°), by 0.153° at most, moving the outline 0.02 mm at most')
  assert.equal(snapSummary([]), '')
})

/** An engine stand-in for the sketch edits: each edit moves the pieces it names by `moves[kind]`, undo takes the last back. */
function engine({ candidates, moves, refuse = [], held0 = [], entities = [] }) {
  const calls = []
  const held = []
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_sketch_candidates') return { json: { candidates, pieces: [{ id: 1, residual: { max: 0.02 } }] } }
    if (name === 'reverse_feature_list') return { json: { sketch: { constraints: held0, entities } } }
    if (name === 'history_undo') {
      held.pop()
      return { json: {} }
    }
    if (name === 'reverse_sketch_edit') {
      const cs = args.add.constraints
      if (cs.some((c) => refuse.includes(c.kind))) return null
      held.push(cs)
      const pieces = cs.map((c) => ({ id: c.entity ?? c.a, mm: moves[c.kind] ?? 0 }))
      return { json: { solve: { ok: true, fit: { max: 0.03 } }, moved: { count: pieces.length, pieces } } }
    }
    return null
  }
  return { tryCall, calls, held }
}

test('a sketch snapped in one edit when the outline stays within T', async () => {
  const e = engine({ candidates: [cand('vertical', [2], 0.098), cand('angle', [3, 4], 0.15, { nominal: 45 })], moves: { vertical: 0.01, angle: 0.02 } })
  const r = await snapSketch({ sketch: 'Sketch y', T: 0.1, tryCall: e.tryCall })
  assert.equal(r.snaps.length, 2)
  assert.deepEqual(r.refused, [])
  assert.deepEqual(r.snaps[1], { sketch: 'Sketch y', kind: 'angle', words: 'at 45°', pieces: [3, 4], offDeg: 0.15, nominal: 45, movedMm: 0.02 })
  assert.equal(e.calls.filter(([n]) => n === 'reverse_sketch_edit').length, 1)
  assert.match(snapLog('Sketch y', r, 0.1, snapSummary)[0], /^Sketch y: 2 faces snapped/)
})

test('a snap that would move the outline past T is taken back and said; the rest kept one by one', async () => {
  const e = engine({ candidates: [cand('horizontal', [1], 0.05), cand('vertical', [2], 0.4)], moves: { horizontal: 0.01, vertical: 0.3 } })
  const r = await snapSketch({ sketch: 'Sketch z', T: 0.1, tryCall: e.tryCall })
  assert.deepEqual(r.snaps.map((s) => s.kind), ['horizontal'])
  assert.equal(r.refused.length, 1)
  assert.match(r.refused[0].why, /move the outline 0\.3 mm/)
  // The batch, its undo, then each alone: the second undone.
  assert.deepEqual(e.calls.map(([n]) => n).filter((n) => n !== 'reverse_sketch_candidates' && n !== 'reverse_feature_list'), ['reverse_sketch_edit', 'history_undo', 'reverse_sketch_edit', 'reverse_sketch_edit', 'history_undo'])
  assert.equal(e.held.length, 1)
  assert.match(snapLog('Sketch z', r, 0.1, snapSummary)[1], /a face 0\.4° off on the part’s axes left as fitted: it would move the outline 0\.3 mm, past ±0\.1 mm/)
})

test('a snap the sketch already implies is not added: a line held level by the fit, its square neighbour already upright', async () => {
  const e = engine({ candidates: [cand('perpendicular', [1, 2], 0.1), cand('vertical', [3], 0.2)], moves: {}, held0: [{ id: 7, kind: 'horizontal', entity: 1 }, { id: 8, kind: 'vertical', entity: 2 }] })
  const r = await snapSketch({ sketch: 'Sketch x', T: 0.1, tryCall: e.tryCall })
  assert.deepEqual(r.snaps.map((x) => x.kind), ['vertical'])
})

test('nothing to snap: no edit at all', async () => {
  const e = engine({ candidates: [cand('vertical', [2], 2)], moves: {} })
  assert.deepEqual(await snapSketch({ sketch: 'Sketch x', T: 0.1, tryCall: e.tryCall }), { snaps: [], refused: [], untried: 0 })
  assert.equal(e.calls.length, 1)
})

test('a scanned free-form section of many pieces gets two edits for its snaps, not one each: the rest left as fitted and counted', async () => {
  assert.equal(snapEdits(20), 12)
  assert.equal(snapEdits(0), 12)
  assert.equal(snapEdits(80), 6)
  assert.equal(snapEdits(168), 2)
  assert.equal(snapEdits(1000), 2)
  // 168 pieces, five snaps that each move the outline too far: the batch and one half tried, none of them alone.
  const entities = Array.from({ length: 168 }, (_, i) => ({ id: i + 1, kind: 'line' }))
  const cands = [1, 2, 3, 4, 5].map((k) => cand('parallel', [k, k + 80], 0.2))
  const e = engine({ candidates: cands, moves: { parallel: 0.5 }, entities })
  const r = await snapSketch({ sketch: 'Sketch z level 6', T: 0.1, tryCall: e.tryCall })
  assert.equal(e.calls.filter(([n]) => n === 'reverse_sketch_edit').length, 2)
  assert.deepEqual(r.snaps, [])
  assert.equal(r.untried, 5)
  assert.match(snapLog('Sketch z level 6', r, 0.1, snapSummary).at(-1), /5 faces within ±0.5° .* left as fitted, not tried/)
})

/** A cloud from [[x, y, z, nx, ny, nz], …]. */
const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))), count: pts.length })

test('the levels of a stacked part: a plinth to 2.15, the plate to 10.25, pegs to 15.35 — one slab between each', () => {
  const pts = []
  const face = (z, n, x0, x1, step = 0.5) => {
    for (let x = x0; x <= x1; x += step) for (let y = -4; y <= 4; y += step) pts.push([x, y, z, 0, 0, n])
  }
  face(0, -1, 28, 35) // the plinth's underside
  face(2.15, 1, 25, 27) // the plinth's top where the plate is not over it (a little)
  face(4.25, -1, -40, 40) // the plate's underside
  face(10.25, 1, -40, 40) // the plate's top
  face(15.35, 1, -2, 2, 0.25) // the pegs' tops
  face(15.38, 1, -1, 1, 0.5) // the same face, a hair higher: one level
  for (let z = 0; z < 15; z += 0.25) pts.push([40, 0, z, 1, 0, 0]) // the sides, not facing up
  const { levels, slabs } = axisLevels(cloudOf(pts), 2, 0, 15.35)
  assert.deepEqual(levels.map((h) => Math.round(h * 100) / 100), [0, 2.15, 4.25, 10.25, 15.35])
  assert.equal(slabs.length, 4)
  assert.deepEqual([slabs[0].lo, slabs[0].hi, slabs[0].mid].map((h) => Math.round(h * 1000) / 1000), [0, 2.15, 1.075])
  // A plain block: no level between its ends.
  const block = []
  for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) block.push([x, y, 0, 0, 0, -1], [x, y, 5, 0, 0, 1])
  assert.equal(axisLevels(cloudOf(block), 2, 0, 5).slabs.length, 1)
  assert.equal(axisLevels(null, 2, 0, 5).slabs.length, 1)
  // At most maxSlabs slabs, the strongest levels kept.
  assert.equal(axisLevels(cloudOf(pts), 2, 0, 15.35, { maxSlabs: 2 }).levels.length, 3)
})

test('a thin floor is a level: a face near the part’s end that looks away from it, and no scatter of the end’s own', () => {
  // A 10 mm block, a pocket down to 0.4 mm of its underside; the same upside down; and the underside's own points 0.4 mm off it.
  const block = (z, n) => {
    const pts = []
    for (let x = 0; x <= 40; x += 0.5) for (let y = 0; y <= 20; y += 0.5) pts.push([x, y, 0, 0, 0, -1], [x, y, 10, 0, 0, 1], ...(x > 5 && x < 15 && y > 5 && y < 15 ? [[x, y, z, 0, 0, n]] : []))
    return axisLevels(cloudOf(pts), 2, 0, 10).levels.map((h) => Math.round(h * 100) / 100)
  }
  assert.deepEqual(block(0.4, 1), [0, 0.4, 10])
  assert.deepEqual(block(9.6, -1), [0, 9.6, 10])
  assert.deepEqual(block(0.4, -1), [0, 10])
  // Nearer than any floor is made, whichever way it looks: the end's.
  assert.deepEqual(block(0.25, 1), [0, 10])
})

test('given the tolerance, faces of a small part further apart than it are levels of their own', () => {
  // A 10.4 mm plate: a tab's underside at 3.71 beside a step at 3.95, a counterbore's floor at 8.25 below a face at 8.39.
  const pts = []
  const face = (z, n, x0, x1) => {
    for (let x = x0; x <= x1; x += 0.25) for (let y = 0; y <= 6; y += 0.25) pts.push([x, y, z, 0, 0, n])
  }
  face(0, -1, 0, 20)
  face(10.4, 1, 0, 14)
  face(3.95, -1, 0, 8)
  face(3.71, -1, 10, 14)
  face(8.39, 1, 15, 20)
  face(8.25, 1, 10, 11)
  const round = (l) => l.map((h) => Math.round(h * 100) / 100)
  assert.deepEqual(round(axisLevels(cloudOf(pts), 2, 0, 10.4, { tol: 0.1 }).levels), [0, 3.71, 3.95, 8.25, 8.39, 10.4])
  // Without it, as before: faces within 0.5 mm are one level, the stronger kept.
  assert.deepEqual(round(axisLevels(cloudOf(pts), 2, 0, 10.4).levels), [0, 3.95, 8.39, 10.4])
  // A wider tolerance takes faces within it as one, as it would a noisy face.
  assert.deepEqual(round(axisLevels(cloudOf(pts), 2, 0, 10.4, { tol: 0.3 }).levels), [0, 3.95, 8.39, 10.4])
})

test('a hole drilled across makes no level of its top and bottom; a flat face beside it still does', () => {
  // A block 40 high, a step at 15, and a Ø4 hole along y at z 30, its wall all round.
  const pts = []
  for (let x = -10; x <= 10; x += 0.5) for (let y = -10; y <= 10; y += 0.5) pts.push([x, y, 0, 0, 0, -1], [x, y, 40, 0, 0, 1], [x + 20, y, 15, 0, 0, 1])
  for (let y = -10; y <= 10; y += 0.2) for (let t = 0; t < 360; t += 3) {
    const a = (t * Math.PI) / 180
    pts.push([2 * Math.cos(a), y, 30 + 2 * Math.sin(a), -Math.cos(a), 0, -Math.sin(a)])
  }
  const hole = { dir: [0, 1, 0], start: [0, -10, 30], end: [0, 10, 30], radius: 2 }
  const of = (opts) => axisLevels(cloudOf(pts), 2, 0, 40, opts).levels.map((h) => Math.round(h))
  assert.deepEqual(of({}), [0, 15, 28, 32, 40], 'taken for faces')
  assert.deepEqual(of({ holes: [hole] }), [0, 15, 40])
  // Told the other way round along its axis: the same.
  assert.deepEqual(of({ holes: [{ ...hole, dir: [0, -1, 0] }] }), [0, 15, 40])
  // A hole down the axis, or one somewhere else, takes no level off; nor does a boss of the hole's size.
  assert.deepEqual(of({ holes: [{ ...hole, dir: [0, 0, 1], end: [0, -10, 40] }] }), [0, 15, 28, 32, 40])
  assert.deepEqual(of({ holes: [{ ...hole, start: [0, -10, 20], end: [0, 10, 20] }] }), [0, 15, 28, 32, 40])
  // A flat face level with the hole's top, as wide as it likes: a level.
  for (let x = 4; x <= 10; x += 0.25) for (let y = -10; y <= 10; y += 0.25) pts.push([x, y, 32, 0, 0, 1])
  assert.ok(of({ holes: [hole] }).includes(32))
})

test('a slab is cut clear of the holes drilled across it, and as ever where none is in the way', () => {
  const hole = (z, r = 2) => ({ dir: [0.28, 0.96, 0], start: [0, -6, z], end: [0, 6, z], radius: r })
  const at = (slab, holes) => slabCuts(slab, holes, 2).map((f) => Math.round((slab.lo + f * (slab.hi - slab.lo)) * 10) / 10)
  const slab = { lo: 15, hi: 40 }
  assert.deepEqual(slabCuts(slab, [], 2), [0.5, 0.3, 0.7, 0.5])
  assert.deepEqual(slabCuts(slab, [hole(36)], 2), [0.5, 0.3, 0.7, 0.5], 'the middle is clear of it')
  // Through the middle: the longer clear part's middle, then beside it.
  const cuts = at(slab, [hole(27)])
  assert.equal(cuts.length, 4)
  for (const z of cuts) assert.ok(z > 29.2 && z < 37.5, `${z}`)
  assert.equal(cuts[0], cuts[3])
  // Two holes, and one wider than the slab.
  for (const z of at(slab, [hole(28), hole(36)])) assert.ok(z > 17.5 && z < 25.8, `${z}`)
  assert.deepEqual(slabCuts({ lo: 26, hi: 30 }, [hole(28, 4)], 2), [0.5, 0.3, 0.7, 0.5])
  // One down the axis is cut through as ever.
  assert.deepEqual(slabCuts(slab, [{ dir: [0, 0, 1], start: [0, 0, 15], end: [0, 0, 40], radius: 2 }], 2), [0.5, 0.3, 0.7, 0.5])
})

test('a slab whose middle is on a slope is cut where its walls stand upright', () => {
  // A slab from 0 to 6: an upright wall to 4.5, a 45° chamfer from there to the top; the middle (3) is upright.
  const pts = []
  for (let z = 0; z < 6; z += 0.02) {
    for (let y = 0; y <= 5; y += 0.25) pts.push(z < 4.5 ? [10, y, z, 1, 0, 0] : [10 - (z - 4.5), y, z, 0.7071, 0, 0.7071])
  }
  const slab = { lo: 0, hi: 6 }
  const lean = leanBins(cloudOf(pts), 2, 0, 6)
  assert.equal(lean.counts.length, 20)
  assert.equal(lean.counts.slice(0, 15).reduce((a, b) => a + b, 0), 0)
  assert.ok(lean.counts.slice(15).every((c) => c > 0))
  assert.deepEqual(lean.up, lean.counts, 'a chamfer along the top edge faces up')
  assert.deepEqual(slabCuts(slab, [], 2, { lean }), [0.5, 0.3, 0.7, 0.5], 'upright at the middle: cut there')
  // A nose: sloped above 2.6 and below 1.2 of a 0–3 slab, upright between; its middle (1.5) is upright, as before.
  const nose = []
  for (let z = 0; z < 3; z += 0.01) for (let y = 0; y <= 5; y += 0.25) nose.push(z > 2.6 || z < 1.2 ? [10, y, z, 0.64, 0, z > 2.6 ? 0.77 : -0.77] : [10, y, z, 1, 0, 0])
  assert.deepEqual(slabCuts({ lo: 0, hi: 3 }, [], 2, { lean: leanBins(cloudOf(nose), 2, 0, 3) }), [0.5, 0.3, 0.7, 0.5])
  // The same with the slope over the middle: upright only from 0 to 0.3 of a 2 mm slab, the cut goes there, past the
  // tenth an unsloped cut keeps from the ends but no nearer the end than the margin (0.1 mm).
  const top = []
  for (let z = 0; z < 2; z += 0.01) for (let y = 0; y <= 5; y += 0.25) top.push(z > 0.3 ? [10, y, z, 0.64, 0, 0.77] : [10, y, z, 1, 0, 0])
  const cuts = slabCuts({ lo: 0, hi: 2 }, [], 2, { lean: leanBins(cloudOf(top), 2, 0, 2), margin: 0.1 })
  assert.equal(cuts[0], cuts[3])
  assert.ok(cuts[0] * 2 > 0.1 && cuts[0] * 2 < 0.3, `${cuts[0] * 2}`)
  assert.deepEqual(cuts.slice(1, 3), [0.3, 0.7])
  // A few leaning points at the middle, under LEAN_FROM, or a slope everywhere: the middle kept.
  const few = [...pts.filter((p) => p[2] < 4.5), ...Array.from({ length: 10 }, (_, k) => [10, k * 0.1, 3, 0.64, 0, 0.77])]
  assert.deepEqual(slabCuts(slab, [], 2, { lean: leanBins(cloudOf(few), 2, 0, 6) }), [0.5, 0.3, 0.7, 0.5])
  const cone = []
  for (let z = 0; z < 6; z += 0.02) for (let y = 0; y <= 5; y += 0.25) cone.push([10 - z, y, z, 0.7071, 0, 0.7071])
  assert.deepEqual(slabCuts(slab, [], 2, { lean: leanBins(cloudOf(cone), 2, 0, 6) }), [0.5, 0.3, 0.7, 0.5])
  // A ramp standing on the slab's upper part, flaring out as it rises (its faces lean down): cut below it, the slab
  // would lose it — the middle kept. The same slope facing up is a chamfer: cut below it.
  const ramp = top.map(([x, y, z, nx, ny, nz]) => [x, y, z, nx, ny, -nz])
  assert.deepEqual(slabCuts({ lo: 0, hi: 2 }, [], 2, { lean: leanBins(cloudOf(ramp), 2, 0, 2), margin: 0.1 }), [0.5, 0.3, 0.7, 0.5])
  // No lean given (a scan): as ever.
  assert.deepEqual(slabCuts({ lo: 0, hi: 2 }, [], 2), [0.5, 0.3, 0.7, 0.5])
})

test('a slab cut off its slope: at the upright height nearest its middle', () => {
  // The fulcrum's slab from 3.95 to 8.25 (its axis turned over): upright in the first eight twentieths, sloped after.
  const lean = [0, 0, 0, 0, 0, 0, 0, 0, 17, 32, 45, 372, 157, 34, 37, 40, 45, 45, 46, 65]
  assert.deepEqual(slabCuts({ lo: 0, hi: 20 }, [], 2, { lean }).map((f) => f * 20), [7.5, 6, 14, 7.5])
  // Upright only in one twentieth, past the tenth kept from each end but not the margin: there.
  const one = [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 40, 9, 9, 9, 9, 9, 9, 9, 0, 9]
  assert.equal(slabCuts({ lo: 0, hi: 20 }, [], 2, { lean: one })[0] * 20, 18.5)
  // Nothing far less sloped than the middle: the middle kept.
  const even = [30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 40, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  assert.deepEqual(slabCuts({ lo: 0, hi: 20 }, [], 2, { lean: even }), [0.5, 0.3, 0.7, 0.5])
})

test('a cut that falls into hundreds of outlines is not fitted; a plate with many holes is', () => {
  assert.equal(shattered({ chains: 473 }), true)
  for (const ok of [{ chains: 161 }, { chains: 1 }, {}, null, undefined]) assert.equal(shattered(ok), false)
})

test('the tail of a noisy end is no level: its slab would be a cut along the noise', () => {
  // An underside closed across a cloud's unseen side: heights from −0.14 to 0.6 about 0.06, no gap between them.
  const pts = []
  let k = 0
  for (let x = -40; x <= 40; x += 0.5) {
    for (let y = -25; y <= 25; y += 0.5) {
      const u = ((k++ * 0.618034) % 1) * 2 - 1
      pts.push([x, y, 0.06 + 0.55 * u * Math.abs(u), 0, 0, -1], [x, y, 6.3, 0, 0, 1])
    }
  }
  for (let x = -8; x <= 8; x += 0.5) pts.push([x, 0, 14.2, 0, 0, 1])
  const of = (lo, hi) => axisLevels(cloudOf(pts), 2, lo, hi).levels.map((h) => Math.round(h * 10) / 10)
  assert.deepEqual(of(-0.14, 14.2), [-0.1, 6.3, 14.2])
  // Turned over, the same at the other end.
  const over = pts.map(([x, y, z, a, b, n]) => [x, y, -z, a, b, -n])
  assert.deepEqual(axisLevels(cloudOf(over), 2, -14.2, 0.14).levels.map((h) => Math.round(h * 10) / 10), [-14.2, -6.3, 0.1])
})

test('levels trimmed by the mid-section profiles across the other axes are among the combinations', () => {
  const tried = [{ axis: 'z levels', withinT: 93 }, { axis: 'y', withinT: 73 }, { axis: 'y levels', withinT: 84 }, { axis: 'x', withinT: 55 }]
  const { combos } = profileCombos(tried)
  assert.deepEqual(combos.filter((c) => c.axes.some((a) => a.length > 1)), [
    { op: 'intersect', axes: ['z levels', 'y'] },
    { op: 'intersect', axes: ['z levels', 'x'] },
    { op: 'intersect', axes: ['y levels', 'x'] },
  ])
  // The mid-sections' own pairs as before: y and x, joined and intersected.
  assert.equal(combos.filter((c) => c.axes.every((a) => a.length === 1)).length, 2)
})

test('the report says what was snapped, what was left as fitted and why', async () => {
  const { renderReport } = await import('../src/report.js')
  const base = { name: 'm12', status: 'done', route: 'profile', scanFile: 'm12.stl', tolerance: { T: 0.1, why: 'given' }, review: { withinT: 90 }, prep: [], warnings: [], finished: '2026-11-18T10:00:00Z' }
  const md = renderReport({
    ...base,
    snapped: {
      snaps: [{ sketch: 'Sketch y', kind: 'vertical', words: 'on the part’s axes', offDeg: 0.098, movedMm: 0.01 }, { sketch: 'Sketch y', kind: 'angle', nominal: 45, words: 'at 45°', offDeg: 0.153, movedMm: 0.02 }],
      refused: [{ sketch: 'Sketch z', kind: 'parallel', words: 'parallel', offDeg: 0.4, movedMm: 0.3, why: 'it would move the outline 0.3 mm' }],
    },
  })
  assert.match(md, /Faces snapped square, parallel or to a standard angle \(30, 45, 60°\), each within ±0\.5° of it: 2 faces snapped \(1 on the part’s axes, 1 at 45°\), by 0\.153° at most/)
  assert.match(md, /Left as fitted, though within ±0\.5°: a face 0\.4° off parallel in Sketch z \(it would move the outline 0\.3 mm\)/)
  assert.doesNotMatch(renderReport(base), /snapped/)
  // Walls the app leaned to the scan after the model (pipeline.js mendAngles): which, by how much, and what is left.
  const mended = [{ id: 'P28', feature: 'Scale joined', at: [23.69, 15.43, 0.82], wasDeg: 1.108, angleDeg: -1.25, way: 'end' }, { id: 'P15', feature: 'Scale blank', at: [40.33, -12.18, 1.09], wasDeg: 0.606, angleDeg: -0.64, way: 'after' }]
  const all = renderReport({ ...base, route: 'agent', anglesMended: { mended, left: 0, before: 2, seconds: 110 } })
  assert.match(all, /Walls leaned to the scan by the app, a draft each at the scan's own angle: Scale joined's wall at 23\.7, 15\.4, 0\.8 by 1\.25° \(it stood 1\.11° off\); Scale blank's wall at 40\.3, -12\.2, 1\.1 by 0\.64° \(it stood 0\.61° off\)\. All 2 angles that were off are within ±0\.5° now\./)
  assert.match(renderReport({ ...base, route: 'agent', anglesMended: { mended: mended.slice(0, 1), left: 3, before: 4, seconds: 60 } }), /3 angles off left of 4\./)
  assert.doesNotMatch(renderReport({ ...base, anglesMended: { mended: [], left: 2, before: 2 } }), /leaned to the scan/)
  // A face turned by its line in the sketch is said as that, beside the walls leaned or alone.
  const turned = { id: 'P33', feature: 'Upper broad bevel', at: [-59.36, 13.08, 3.48], wasDeg: 1.098, angleDeg: -3.47, way: 'line', sketch: 'Upper bevel cutter profile', piece: 1 }
  assert.match(renderReport({ ...base, route: 'agent', anglesMended: { mended: [mended[0], turned], left: 2, before: 4, seconds: 40 } }), /by 1\.25° \(it stood 1\.11° off\)\. Faces turned to the scan by the app, each by its line in the sketch turned about the face's middle: Upper broad bevel's face at -59\.4, 13\.1, 3\.5 by 3\.47° in Upper bevel cutter profile \(it stood 1\.1° off\)\. 2 angles off left of 4\./)
  const alone = renderReport({ ...base, route: 'agent', anglesMended: { mended: [turned], left: 0, before: 1, seconds: 22 } })
  assert.match(alone, /\nFaces turned to the scan by the app/)
  assert.doesNotMatch(alone, /Walls leaned/)
  // Angles off that are flats of a curve the sketch draws as lines: said for what they are.
  const row = { sketch: 'Scale plan', pieces: [16, 17, 18, 19, 20, 21, 22, 23], lines: 8, radius: 75.26 }
  const el = (id, verdict, more = {}) => ({ id, kind: 'plane', features: ['Scale blank'], at: [50, -9, 1.4], tiltDeg: 0.4, seDeg: 0.03, readings: 200, verdict, ...more })
  const angles = {
    limitDeg: 0.5, windowDeg: 2, met: false, off: 2,
    faces: { checked: 3, read: 3, ok: 2, off: 1, unread: 0 },
    pairs: { checked: 3, exact: 0, ok: 2, off: 1, asScanned: 0, look: 0 },
    elements: [el('P43', 'off', { tiltDeg: 0.701, row: { ...row, pieces: [24, 25, 26], lines: 3, radius: 19.9 } }), el('P30', 'ok', { row }), el('P46', 'ok', { row })],
    pairList: [{ a: { id: 'P30', kind: 'plane', features: ['Scale blank'] }, b: { id: 'P46', kind: 'plane', features: ['Scale blank'] }, relation: 'parallel', nominal: 0, offDeg: 1.984, scanOffDeg: 2.829, verdict: 'off' }],
  }
  const flats = renderReport({ ...base, route: 'agent', angles })
  assert.match(flats, /Of those off, 1 face and 1 pair are flats of a curve drawn as a row of short lines \(Scale plan: 3 lines, pieces 24–26, about R 19\.9 mm; Scale plan: 8 lines, pieces 16–23, about R 75\.3 mm\)\. A flat wall laid along a curved edge reads tilted/)
  assert.doesNotMatch(renderReport({ ...base, route: 'agent', angles: { ...angles, elements: angles.elements.map(({ row: _r, ...e }) => e) } }), /flats of a curve/)
  // A face off that is flat and true to the scan but for a strip along one edge (angles.js stripOf): said as that.
  const strip = { toward: '−Z', dir: [-0.016, 0, -1], at: [-54.17, -10.52, 2.28], widthMm: 0.4, flatMm: 1.09, offMm: 0.177, flatTiltDeg: 0.05 }
  const edged = renderReport({ ...base, route: 'agent', angles: { ...angles, off: 1, pairs: { ...angles.pairs, off: 0 }, pairList: [], elements: [el('P25', 'off', { tiltDeg: 4.14, at: [-54.16, -10.52, 2.73], strip }), el('P30', 'ok')] } })
  assert.match(edged, /Of those off, 1 face is flat and true to the scan but for a strip along one edge \(P25: 0\.05° over 1\.1 mm of it, the 0\.4 mm toward −Z from -54\.2, -10\.5, 2\.3 up to 0\.18 mm outside the scan\)\. The scan turns there — a round, a bevel or a step the face runs over or stops short of — and the check, which reads each face to its edges, counts the strip as a lean\. The face's edge moved to that line ends it; a draft does not\./)
  assert.doesNotMatch(flats, /but for a strip along one edge/)
  // Faces off by so much that the scan has another surface there (angles.js OTHER_SURFACE_DEG): said as that, no leans.
  const other = (underShare, insideMm, outsideMm) => ({ underShare, reachMm: 1, insideMm, outsideMm })
  const apart = renderReport({ ...base, route: 'agent', angles: { ...angles, off: 1, pairs: { ...angles.pairs, off: 0 }, pairList: [], elements: [el('P19', 'off', { tiltDeg: 43.491, at: [25.39, -12.27, 2], other: other(0.25, 0.95, 0) }), el('P30', 'ok')] } })
  assert.match(apart, /Of those off, 1 flat face is too far off to be leaning \(P19: 43\.49°, scan within 1 mm of 25 % of it, the face up to 0\.95 mm inside the scan there\)\. The scan has another surface there — a bevel, a round or a step where the part's face is flat, or no face where the part has one — and the angle is that of a plane laid through what scan lies near the face, not a lean of it\. A draft does not set it right; the face is to be rebuilt as the scan runs there\. It stays counted, with the pairs it is in\.\n/)
  const aparts = renderReport({ ...base, route: 'agent', angles: { ...angles, elements: [...Array.from({ length: 9 }, (_, i) => el(`P${i + 1}`, 'off', { tiltDeg: 40 - i, other: other(0.9, 0.2, 0.3) })), el('P30', 'ok')] } })
  assert.match(aparts, /Of those off, 9 flat faces are too far off to be leaning \(P1: 40°, scan within 1 mm of 90 % of it, the face from 0\.2 mm inside the scan to 0\.3 mm outside it there; .*P8: 33°, [^;]*; and 1 more\)\..* They stay counted, with the pairs they are in\.\n/)
  assert.doesNotMatch(flats, /too far off to be leaning/)
  assert.doesNotMatch(edged, /too far off to be leaning/)
  // A round wall left unread for the scan's own facets under it (angles.js facetsUnder): said, with its figures.
  const facets = renderReport({ ...base, route: 'agent', angles: { ...angles, off: 0, faces: { checked: 3, read: 2, ok: 2, off: 0, unread: 1 }, pairs: { ...angles.pairs, off: 0 }, pairList: [], elements: [el('P30', 'ok'), el('P46', 'ok')], coarse: [{ id: 'A1', features: ['Plate blank'], diameter: 595.77, at: [42.17, 14.9, 1.2], facets: 12, sagMm: 0.037, riseMm: 0.021, tallMm: 2.42 }] } })
  assert.match(facets, /Of those not read, 1 round wall stands on flat facets of the scan too coarse to show its angle \(A1 Ø595\.77: 12 facets lying 0\.037 mm off its round, over half of what ±0\.5° is across its 2\.4 mm \(0\.021 mm\)\)\. The scan there is a mesh of long flat triangles, as a CAD export is: each leans by its own distance off the round, and a lean read there would be the triangles', not the part's\./)
  assert.doesNotMatch(flats, /flat facets of the scan/)
  // Flat faces read by the corners of the scan's facets under them (angles.js cornersUnder): said, with what the readings gave.
  const by = (id, tiltDeg, readTiltDeg) => ({ id, features: ['Plate blank'], area: 63.5, at: [32.74, -12.81, 1.07], corners: 8, facets: 6, tiltDeg, readTiltDeg, verdict: tiltDeg > 0.5 ? 'off' : 'ok' })
  const cornered = renderReport({ ...base, route: 'agent', angles: { ...angles, off: 0, pairs: { ...angles.pairs, off: 0 }, pairList: [], elements: [el('P30', 'ok')], byCorners: [by('P9', 0.04, 0.709)] } })
  assert.match(cornered, /Of those read, 1 flat face stands on a few flat facets of the scan that reach right across it, and is read by those facets' corners, not by the readings between them \(P9: 0\.04° by 8 corners, 0\.709° by the readings\)\. The scan there is a mesh of long flat triangles, as a CAD export is: its corners lie on the part, the triangles between them on chords of it, each leaning its own way, and a lean read from them would be the triangles', not the part's\./)
  const many = renderReport({ ...base, route: 'agent', angles: { ...angles, byCorners: Array.from({ length: 10 }, (_, i) => by(`P${i + 1}`, 0.01 * i, 0.6)) } })
  assert.match(many, /Of those read, 10 flat faces stand on a few flat facets of the scan that reach right across them, and are read by those facets' corners, not by the readings between them \(P1: 0° by 8 corners, 0\.6° by the readings; .*P8: 0\.07° by 8 corners, 0\.6° by the readings; and 2 more\)\./)
  assert.doesNotMatch(flats, /read by those facets' corners/)
  // Round walls read so (angles.js facetsUnder): said apart from the flat faces, with their diameters.
  const wall = (id, diameter, tiltDeg, readTiltDeg) => ({ id, kind: 'axis', features: ['Plate blank'], area: 80.1, at: [-71.2, -14.6, 1.3], diameter, corners: 40, facets: 38, tiltDeg, readTiltDeg, verdict: 'ok' })
  const rounds = renderReport({ ...base, route: 'agent', angles: { ...angles, off: 0, pairs: { ...angles.pairs, off: 0 }, pairList: [], elements: [el('P30', 'ok')], byCorners: [wall('A2', 146.117, 0, 1.64), by('P9', 0.04, 0.709)] } })
  assert.match(rounds, /Of those read, 1 round wall stands on flat facets of the scan coarse enough to lean it, and is read by those facets' corners, not by the readings between them \(A2 Ø146\.12: 0° by 40 corners, 1\.64° by the readings\)\. The scan there is a mesh of long flat triangles, as a CAD export is: its corners lie on the round, the triangles between them on chords of it, each leaning by its own distance off the round, and a lean read from them would be the triangles', not the part's\./)
  assert.match(rounds, /Of those read, 1 flat face stands on a few flat facets of the scan that reach right across it, and is read by those facets' corners, not by the readings between them \(P9: 0\.04° by 8 corners, 0\.709° by the readings\)\./)
  const two = renderReport({ ...base, route: 'agent', angles: { ...angles, byCorners: [wall('A2', 146.117, 0, 1.64), wall('A1', 595.77, 0, 0.617)] } })
  assert.match(two, /Of those read, 2 round walls stand on flat facets of the scan coarse enough to lean them, and are read by those facets' corners, not by the readings between them \(A2 Ø146\.12: 0° by 40 corners, 1\.64° by the readings; A1 Ø595\.77: 0° by 40 corners, 0\.617° by the readings\)\./)
  assert.doesNotMatch(two, /flat faces? stands? on a few flat facets/)
  assert.doesNotMatch(cornered, /round walls? stands? on flat facets of the scan coarse enough/)
})

/** What an AI model built, as the engine lists it, and the part's score before and after the snaps. */
function partEngine({ scores, statusAfter = 'ok' }) {
  const calls = []
  let compares = 0
  let snapped = false
  const tryCall = async (name, args) => {
    calls.push(name)
    if (name === 'reverse_feature_list' && !args.feature) return { json: { features: [{ name: 'Sketch 1', kind: 'sketch', status: 'ok' }, { name: 'Boss', kind: 'extrude', status: snapped ? statusAfter : 'ok' }, { name: 'Old', kind: 'fillet', status: 'failed' }] } }
    if (name === 'reverse_feature_list') return { json: { sketch: { constraints: [] } } }
    if (name === 'history_checkpoint') return { json: { checkpoint: 'cp1' } }
    if (name === 'history_restore') return { json: {} }
    if (name === 'reverse_body_compare') return { json: { read: 100, within: scores[compares++], rms: 0.05 } }
    if (name === 'reverse_sketch_candidates') return { json: { candidates: [cand('vertical', [2], 0.1)] } }
    if (name === 'reverse_sketch_edit') {
      snapped = true
      return { json: { solve: { ok: true }, moved: { pieces: [{ id: 2, mm: 0.01 }] } } }
    }
    return null
  }
  return { tryCall, calls }
}

test('what the model built is snapped, and kept while it fits the scan as well; a feature failed before is not the snaps’ doing', async () => {
  const { snapPart } = await import('../src/snap.js')
  const kept = partEngine({ scores: [90, 90.2] })
  const r = await snapPart({ T: 0.1, tryCall: kept.tryCall })
  assert.equal(r.snaps.length, 1)
  assert.equal(r.undone, false)
  assert.ok(!kept.calls.includes('history_restore'))
  // Worse by more than half a point: all taken back.
  const worse = partEngine({ scores: [90, 88] })
  const w = await snapPart({ T: 0.1, tryCall: worse.tryCall })
  assert.deepEqual(w.snaps, [])
  assert.match(w.undone.why, /fit the scan less well: 88 % within ±0\.1 mm against 90 %/)
  assert.ok(worse.calls.includes('history_restore'))
  // A feature the snaps broke: taken back.
  const broke = partEngine({ scores: [90, 90], statusAfter: 'failed' })
  assert.match((await snapPart({ T: 0.1, tryCall: broke.tryCall })).undone.why, /Boss would not build on them/)
})

test('a snap that leaves a fin on the part is taken back by itself and said; the others are kept', async () => {
  // Three snaps that all hold within T; the part has a fin while the parallel one is in.
  const e = engine({ candidates: [cand('horizontal', [1], 0.05), cand('vertical', [2], 0.1), cand('parallel', [5, 6], 0.15)], moves: { horizontal: 0.01, vertical: 0.01, parallel: 0.008 } })
  const asked = []
  const keeps = {
    before: async () => asked.push('before'),
    after: async () => (asked.push('after'), e.held.flat().some((c) => c.kind === 'parallel') ? 'it would leave a fin on the part (5.7 × 2.1 mm, 0 mm thick, at -27.52, 0, 0.87)' : null),
  }
  const r = await snapSketch({ sketch: 'Upper walls profile', T: 0.1, tryCall: e.tryCall, keeps })
  assert.deepEqual(r.snaps.map((s) => s.kind), ['horizontal', 'vertical'])
  assert.deepEqual(r.refused, [{ sketch: 'Upper walls profile', kind: 'parallel', words: 'parallel', pieces: [5, 6], offDeg: 0.15, movedMm: 0.008, why: 'it would leave a fin on the part (5.7 × 2.1 mm, 0 mm thick, at -27.52, 0, 0.87)', fin: true }])
  // All three, taken back; the first two, kept; the third alone, taken back.
  assert.deepEqual(e.calls.map(([n]) => n).filter((n) => n !== 'reverse_sketch_candidates' && n !== 'reverse_feature_list'), ['reverse_sketch_edit', 'history_undo', 'reverse_sketch_edit', 'reverse_sketch_edit', 'history_undo'])
  assert.deepEqual(asked, ['before', 'after', 'before', 'after', 'before', 'after'])
  assert.equal(e.held.length, 1)
  // Said without the outline's "past ±T".
  assert.equal(snapLog('Upper walls profile', r, 0.1, snapSummary)[1], 'Upper walls profile: a face 0.15° off parallel left as fitted: it would leave a fin on the part (5.7 × 2.1 mm, 0 mm thick, at -27.52, 0, 0.87)')
  // A snap past T is not asked about: taken back as before.
  const far = engine({ candidates: [cand('vertical', [2], 0.4)], moves: { vertical: 0.3 } })
  const calls = []
  const f = await snapSketch({ sketch: 'Sketch z', T: 0.1, tryCall: far.tryCall, keeps: { before: async () => calls.push('before'), after: async () => (calls.push('after'), 'a fin') } })
  assert.deepEqual([f.snaps, f.refused.map((x) => [x.why, x.fin]), calls], [[], [['it would move the outline 0.3 mm', undefined]], ['before']])
})

test("what the model built: the part's fins read before the first snap and after each that holds; a fin known before is not the snaps' doing", async () => {
  const { snapPart } = await import('../src/snap.js')
  const fin = (at, thickMm = [0, 0]) => ({ at, sizeMm: [5.7, 2.1], thickMm })
  // No fin before, one after the snap: taken back alone, and said — the part as it was, nothing restored wholesale.
  const made = partEngine({ scores: [90, 90] })
  const seen = []
  let reads = 0
  const r = await snapPart({ T: 0.1, tryCall: made.tryCall, fins: async (known) => (seen.push(known), reads++ ? [fin([-27.52, 0, 0.87])] : []) })
  assert.deepEqual(r.snaps, [])
  assert.deepEqual(r.refused.map((x) => [x.why, x.fin]), [['it would leave a fin on the part (5.7 × 2.1 mm, 0 mm thick, at -27.52, 0, 0.87)', true]])
  assert.equal(r.undone, false)
  assert.deepEqual(seen, [[], []])
  assert.deepEqual(made.calls.filter((n) => /^history_|sketch_edit$/.test(n)), ['history_checkpoint', 'reverse_sketch_edit', 'history_undo'])
  // The same fin there before (read a little apart): the snap is kept, and the fin passed on as known.
  const had = partEngine({ scores: [90, 90] })
  const before = [fin([-27.5, 0.01, 0.9], [0.01, 0.02])]
  const passed = []
  const k = await snapPart({ T: 0.1, tryCall: had.tryCall, fins: async (known) => (passed.push(known), passed.length === 1 ? before : [fin([-27.52, 0, 0.87], [0.011, 0.02])]) })
  assert.equal(k.snaps.length, 1)
  assert.deepEqual(k.refused, [])
  assert.equal(passed[1], before)
  // A second fin elsewhere after: the snap's doing.
  const more = partEngine({ scores: [90, 90] })
  let n = 0
  const m = await snapPart({ T: 0.1, tryCall: more.tryCall, fins: async () => (n++ ? [...before, fin([21.3, 0.6, 3.3], [0.02, 0.03])] : before) })
  assert.match(m.refused[0].why, /^it would leave a fin on the part \(5\.7 × 2\.1 mm, 0\.02–0\.03 mm thick, at 21\.3, 0\.6, 3\.3\)$/)
  // The fins cannot be read (no mesh from the engine): the snaps go on as they did, and it is asked once only.
  const blind = partEngine({ scores: [90, 90.2] })
  let tries = 0
  const b = await snapPart({ T: 0.1, tryCall: blind.tryCall, fins: async () => (tries++, null) })
  assert.deepEqual([b.snaps.length, tries], [1, 1])
  // Nothing to snap: the part is not meshed for it.
  const none = partEngine({ scores: [90, 90] })
  let asked = 0
  const quiet = async (name, args) => (name === 'reverse_sketch_candidates' ? { json: { candidates: [] } } : none.tryCall(name, args))
  assert.deepEqual([(await snapPart({ T: 0.1, tryCall: quiet, fins: async () => (asked++, []) })).snaps, asked], [[], 0])
})

test('a slab’s slivers, under 2 mm², are left out of its solid regions', async () => {
  const { solidRegions } = await import('../src/profile.js')
  const r = (key, area, min, max) => ({ key, area, holes: 0, min, max })
  const regions = [r('d', 61, [27, -5], [35, 5]), r('neck', 25, [-48, -3], [-41, 3]), r('sliver', 1, [-48, 2], [-47, 3]), r('speck', 0.01, [-47, 2], [-46.9, 2.1])]
  assert.deepEqual(solidRegions(regions), ['d', 'neck', 'sliver'])
  assert.deepEqual(solidRegions(regions, { minArea: 2 }), ['d', 'neck'])
})

test('short sides squared on the part as kept: taken back where it fits less well, or its mesh opens', async () => {
  const go = async ({ fits = [99.7, 99.7], closes = true, len = 3 } = {}) => {
    const e = engine({ candidates: [cand('vertical', [1], 1.3)], moves: { vertical: 0.07 }, entities: [{ id: 1, kind: 'line', a: [0, 0], b: [0, len] }] })
    const calls = []
    const tryCall = async (name, args, opts) => {
      if (name === 'history_checkpoint') return { json: { checkpoint: 5 } }
      if (name === 'history_restore') return (calls.push(args.checkpoint), { json: {} })
      return e.tryCall(name, args, opts)
    }
    const said = []
    let k = 0
    const r = await squareShort({ sketches: ['Sketch z'], T: 0.1, tryCall, score: async () => fits[Math.min(k++, fits.length - 1)], closed: async () => closes, log: (m) => said.push(m) })
    return { r, back: calls, said }
  }
  const a = await go()
  assert.equal(a.r.snaps.length, 1)
  assert.deepEqual(a.back, [])
  const b = await go({ closes: false })
  assert.deepEqual([b.r, b.back], [null, [5]])
  assert.match(b.said[0], /1 short side left as fitted: squared, the part’s mesh would not close/)
  const c = await go({ fits: [99.7, 99.2] })
  assert.deepEqual([c.r, c.back], [null, [5]])
  assert.match(c.said[0], /fit the scan less well \(99\.2% against 99\.7%\)/)
  assert.deepEqual([(await go({ len: 30 })).r, (await go({ len: 30 })).back], [null, []])
})

/**
 * A plate 5 mm thick on Z, 40 × 20, its points on a 0.25 mm grid with their normals: along its -Y side a lip from Z 2
 * to 5 juts 2 mm out over a quarter-round cove (R 2) from the floor; a slot through it at X 10 to 14, 2 mm wide above
 * Z 2 and 3 mm below, its ledge at Z 2 facing down. The lock-side scale of 11 Dec, cut down.
 */
function lipPlate() {
  const pts = []
  const g = 0.25
  for (let x = 0; x <= 40; x += g) {
    // Floor and top (the slot left out).
    for (let y = -10; y <= 10; y += g) {
      const inSlotTop = x > 10 && x < 14 && y > -1 && y < 1
      const inSlotFloor = x > 10 && x < 14 && y > -1.5 && y < 1.5
      if (y >= -8 && !inSlotFloor) pts.push([x, y, 0, 0, 0, -1])
      if (!inSlotTop) pts.push([x, y, 5, 0, 0, 1])
    }
    // The -Y side: the cove from the floor's edge (y -8, z 0) curving up and out to (y -10, z 2) about (y -10, z 0),
    // facing out at its foot and down at its top; the lip's wall above.
    for (let a = 0; a <= Math.PI / 2; a += 0.05) pts.push([x, -10 + 2 * Math.cos(a), 2 * Math.sin(a), 0, -Math.cos(a), -Math.sin(a)])
    for (let z = 2; z <= 5; z += g) pts.push([x, -10, z, 0, -1, 0])
    for (let z = 0; z <= 5; z += g) pts.push([x, 10, z, 0, 1, 0])
  }
  // The slot's ledge at Z 2: 0.5 mm wide each side, facing down.
  for (let x = 10.125; x < 14; x += g) for (const y of [-1.375, -1.125, 1.125, 1.375]) pts.push([x, y, 2, 0, 0, -1])
  // The slot's walls.
  for (let x = 10.125; x < 14; x += g) {
    for (let z = 0; z < 2; z += g) pts.push([x, -1.5, z, 0, 1, 0], [x, 1.5, z, 0, -1, 0])
    for (let z = 2; z <= 5; z += g) pts.push([x, -1, z, 0, 1, 0], [x, 1, z, 0, -1, 0])
  }
  return pts
}

test('overhangs: a lip over a cove and a ledge a slot widens under, each its kind, place and way; a plain plate has none', () => {
  const found = overhangs(cloudOf(lipPlate()), 2, 0)
  assert.equal(found.length, 3)
  const cove = found.find((o) => o.kind === 'curved')
  assert.ok(cove, 'the cove')
  assert.ok(cove.box.min[1] < -9.9 && cove.box.max[1] <= -8 && cove.to <= 2 && cove.to > 1.9 && cove.box.max[0] - cove.box.min[0] > 39)
  assert.deepEqual(cove.toward.map(Math.round), [0, -1, 0])
  const ledges = found.filter((o) => o.kind === 'ledge')
  assert.equal(ledges.length, 2, 'one either side of the slot')
  for (const l of ledges) {
    assert.ok(Math.abs(l.at - 2) < 1e-6 && l.box.min[0] >= 10 && l.box.max[0] <= 14)
    assert.equal(l.toward, null)
  }
  assert.match(overhangWords(cove), /^a curved face facing down toward -Y, Z 0\.\d+ to 2, X 0 to 40, Y -9\.9\d to -8\.\d+: a cove or round undercut/)
  assert.match(overhangWords(ledges[0]), /^a flat face facing down at Z 2, X 10\.13 to 13\.88/)
  assert.match(overhangWords({ ...cove, wide: true }), /over most of the part/)
  // A plain block: its floor is no overhang, nor are its walls.
  const block = []
  for (let x = 0; x <= 10; x += 0.25) for (let y = 0; y <= 10; y += 0.25) block.push([x, y, 0, 0, 0, -1], [x, y, 5, 0, 0, 1])
  for (let x = 0; x <= 10; x += 0.25) for (let z = 0; z <= 5; z += 0.25) block.push([x, 0, z, 0, -1, 0], [x, 10, z, 0, 1, 0])
  assert.deepEqual(overhangs(cloudOf(block), 2, 0), [])
  assert.deepEqual(overhangs(null, 2, 0), [])
})

test('overhangs: a sloped underside bevel read as a slope with its lean; a wall scatter leaning past facing is none', () => {
  const pts = []
  // A fixed sequence (an LCG), the same every run.
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  for (let x = 0; x <= 30; x += 0.25) {
    for (let y = 2; y <= 10; y += 0.25) pts.push([x, y, 0, 0, 0, -1], [x, y, 5, 0, 0, 1])
    // A 45° bevel along the -Y foot: from (y 2, z 0) out to (y 0, z 2).
    for (let t = 0; t <= 2; t += 0.2) pts.push([x, 2 - t, t, 0, -Math.SQRT1_2, -Math.SQRT1_2])
    // The wall above, its normals scattered: one point in eight, at random, leans 20° down, the rest level.
    for (let z = 2.25; z <= 5; z += 0.25) pts.push([x, 0, z, 0, -1, 0].map((v, k) => (k === 5 && random() < 1 / 8 ? -0.34 : v)))
  }
  const found = overhangs(cloudOf(pts), 2, 0)
  assert.equal(found.length, 1)
  assert.equal(found[0].kind, 'slope')
  assert.equal(found[0].deg, 45)
  assert.match(overhangWords(found[0]), /sloping down toward -Y, 45° off level/)
})
