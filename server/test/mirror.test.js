// SPDX-License-Identifier: AGPL-3.0-only
// A symmetric part as half and its mirror (mirror.js): the planes tried, the
// best side kept where it fits as well, and a side the scan never saw left out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splineCurve } from '../src/splinecut.js'
import { brokenPlanes, brokenSlices, matchedReach, middlePlane, mirrorPart, sideWords, throughRoundAxis, wholeByMirror, halveSketch, halveSketches, intoHalf } from '../src/mirror.js'

const seen = (lo, hi) => ({ lo, hi, from: ['face', 'face'] })

test('the middle plane of an axis whose two ends the scan shows; none where one was not seen', () => {
  const ends = [seen(-40, 40), seen(10, 60), { lo: 0, hi: 6, from: ['bounds', 'face'] }]
  assert.deepEqual(middlePlane(ends, 0), { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] })
  assert.deepEqual(middlePlane(ends, 1), { kind: 'oriented', point: [0, 35, 0], normal: [0, 1, 0] })
  assert.equal(middlePlane(ends, 2), null, 'the underside it stood on: not seen')
  assert.equal(middlePlane([{ lo: 5, hi: 5 }], 0), null)
  assert.equal(sideWords('y', -1), '−Y')
})

// An engine that scores each plane and side as the table says, and records what was added and restored.
function engine(scores) {
  const calls = []
  let last = null
  let n = 0
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'history_checkpoint') return { json: { checkpoint: `c${++n}` } }
    if (name === 'reverse_feature_add') {
      if (args.feature.kind === 'cutPlane') last = `${args.feature.plane.normal.indexOf(1)}${args.feature.keep}`
      return { json: { status: 'ok' } }
    }
    return { json: {} }
  }
  const score = async () => scores[last] ?? 50
  return { calls, tryCall, score }
}

test('each axis and side tried; the best one built where it fits as well, said in the log', async () => {
  const e = engine({ '01': 92.4, '0-1': 92.5, '11': 80, '1-1': 81 })
  const logs = []
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'Body z', ends: [seen(-40, 40), seen(-25, 25), { lo: 0, hi: 6, from: ['bounds', 'face'] }], T: 0.1, withinT: 92.5, score: e.score, log: (s) => logs.push(s) })
  assert.deepEqual({ axis: m.axis, keep: m.keep, at: m.at, withinT: m.withinT }, { axis: 'x', keep: -1, at: 0, withinT: 92.5 })
  assert.equal(m.tried.length, 4, 'X and Y, both sides; not Z')
  const adds = e.calls.filter(([c]) => c === 'reverse_feature_add').map(([, a]) => a.feature)
  // Four tries of two features each, then the one kept.
  assert.equal(adds.length, 10)
  assert.deepEqual(adds.slice(-2), [
    { kind: 'cutPlane', name: 'Half', body: 'Body z', plane: { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }, keep: -1 },
    { kind: 'mirror', name: 'Mirror', body: 'Body z', plane: { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }, join: true },
  ])
  assert.equal(e.calls.filter(([c]) => c === 'history_restore').length, 4, 'every try taken back')
  assert.match(logs[0], /^Mirrored about the X middle plane: the −X half kept and mirrored/)
})

test('not symmetric: no side fits as well, the part left whole', async () => {
  const e = engine({ '01': 90, '0-1': 88 })
  const logs = []
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'B', ends: [seen(0, 10)], T: 0.1, withinT: 95, score: e.score, log: (s) => logs.push(s) })
  assert.equal(m, null)
  assert.equal(e.calls.filter(([c]) => c === 'reverse_feature_add').length, 4, 'tried, nothing built after')
  assert.match(logs[0], /^Not mirrored: .*90% at best, about X, against 95%/)
})

test('a hole on one side of a plane only: that plane is not tried, though the part fits as well with it mirrored', async () => {
  // A 24 mm block, a hole right through at x = -10 with its like at +10, and one 10 mm deep from the top.
  const both = [-10, 10].map((x) => ({ start: [x, 0, 0.2], end: [x, 0, 23.8], radius: 2.5 }))
  const blind = { start: [0, 10, 14.2], end: [0, 10, 23.8], radius: 2 }
  const solid = ([x, y]) => (y > 5 ? [[0, 14]] : Math.abs(Math.abs(x) - 10) < 3 ? [] : [[0, 24]])
  const run = async (holes) => {
    const e = engine({ '01': 96, '0-1': 96, '21': 97, '2-1': 97 })
    const tryCall = async (name, args) => (name !== 'reverse_body_probe' ? e.tryCall(name, args) : { json: { rays: args.rays.map((r) => ({ hits: solid(r.from).flatMap(([a, b]) => (r.dir[2] > 0 ? [a - r.from[2], b - r.from[2]] : [r.from[2] - b, r.from[2] - a]).map((t, k) => ({ t, way: k ? 'leave' : 'enter' }))) })) } })
    const logs = []
    return { m: await mirrorPart({ tryCall, body: 'B', ends: [seen(-30, 30), null, seen(0, 24)], T: 0.1, withinT: 96, score: e.score, holes, log: (s) => logs.push(s) }), logs }
  }
  assert.equal((await run(both)).m.axis, 'z')
  const { m, logs } = await run([...both, blind])
  assert.equal(m.axis, 'x')
  assert.deepEqual(logs.slice(0, 1), ['Not mirrored about the Z middle plane: a hole is on one side of it only'])
})

test('a plane through a boss’s axis is not tried: a shaft’s steps; through a centred bore it is', async () => {
  const x = { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }
  const shaft = [{ kind: 'cylinder', axis: [0, 0, 2], center: [0.03, 5, 10], radius: 6 }]
  assert.equal(throughRoundAxis(shaft, x), true)
  assert.equal(throughRoundAxis([{ ...shaft[0], side: 'boss' }], x), true)
  assert.equal(throughRoundAxis([{ ...shaft[0], side: 'bore' }], x), false, 'a bore is drawn as half its circle')
  assert.equal(throughRoundAxis([{ ...shaft[0], center: [20, 0, 10] }], x), false, 'a hole off the plane')
  assert.equal(throughRoundAxis([{ ...shaft[0], axis: [1, 0, 0] }], x), false, 'an axis across the plane')
  assert.equal(throughRoundAxis([{ kind: 'plane', normal: [1, 0, 0], centroid: [0, 0, 0] }], x), false)
  // The engine's faces read once; off the Y plane, only it is tried.
  const e = engine({ '11': 70, '1-1': 70 })
  const describe = e.tryCall
  e.tryCall = async (name, args) => (name === 'reverse_body_describe' ? { json: { bodies: [{ faceList: shaft }] } } : describe(name, args))
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'B', ends: [seen(-6, 6), seen(-6, 6)], T: 0.1, withinT: 93, score: e.score })
  assert.equal(m, null)
  assert.deepEqual(e.calls.filter(([c]) => c === 'reverse_feature_add').map(([, a]) => a.feature.plane.normal.join()), ['0,1,0', '0,1,0', '0,1,0', '0,1,0'])
})

test('a broken part’s mirror planes: through each round face’s axis along X, Y or Z, and the scan’s symmetry plane square to one', () => {
  const faces = [
    { kind: 'cylinder', center: [-10.46, 0.01, 2.4], axis: [0, 0, 1], radius: 6 },
    { kind: 'cylinder', center: [11.54, 0.0098, 2.5], axis: [0, 0, -1], radius: 12 },
    { kind: 'cylinder', center: [11.54, 0.01, 2.5], axis: [0, 0, 1], radius: 2.75 },
    { kind: 'cylinder', center: [0, 0, 0], axis: [1, 1, 0], radius: 3 },
  ]
  const planes = brokenPlanes(faces, { point: [1.9, 0.012, 1.35], normal: [-0.0006, 1, -0.0002] })
  assert.deepEqual(planes.map((p) => [p.i, p.point[p.i]]), [[0, -10.46], [1, 0.01], [0, 11.54]], 'one plane per place; a slanted axis gives none')
  assert.deepEqual(planes[0], { i: 0, kind: 'oriented', point: [-10.46, 0, 0], normal: [1, 0, 0] })
  assert.deepEqual(brokenPlanes([], { point: [0, 0, 4], normal: [0, 0.2, 1] }), [], 'a symmetry plane 11° off an axis is no plane to cut at')
})

test('the broken side in slices from the plane out, and how far out the mirror matches the scan of it', () => {
  const scan = { min: [-23.6, -12, 0], max: [23.6, 12, 5] }
  const slices = brokenSlices(scan, 0, -10.4, -1)
  assert.equal(slices.length, 12)
  assert.deepEqual([slices[0].from, slices[0].max[0], slices[11].min[0]], [-10.4, -10.4, -23.6])
  assert.deepEqual(slices[0].min.slice(1), [-12, 0])
  assert.deepEqual(brokenSlices(scan, 0, -21, -1), [], 'under 3 mm of it: nothing to tell the mirror by')
  assert.equal(brokenSlices(scan, 0, 18, 1).length, 5, 'a millimetre a slice at least')
  // The mirror as good as the part as scanned out to the break, where neither fits the scan's rough face.
  const before = [100, 100, 100, 99.5, 100, 100, 100, 100, 95, 67, 66, 60]
  const after = [100, 100, 100, 99, 100, 100, 100, 100, 87, 47, 28, 21]
  assert.equal(Math.round(matchedReach(slices, before, after) * 10) / 10, 8.8)
  // An empty slice matches; the first that does not stops it.
  assert.equal(Math.round(matchedReach(slices, [-1, 100, 100, ...before.slice(3)], [-1, 70, 100, ...after.slice(3)]) * 10) / 10, 1.1)
})

test('a broken link made whole: across its centre bore, not its eye nor its length', async () => {
  // A fake engine: the planes come from the bores; the mirror across X = −10 matches the stub, across the eye it does not.
  const calls = []
  let state = null
  let built = null
  const bounds = { min: [-23.6, -12, 0], max: [23.6, 12, 5] }
  const tryCall = async (tool, a) => {
    calls.push(tool)
    if (tool === 'reverse_body_describe' && a.where) return { json: { bodies: [{ faceList: [{ kind: 'cylinder', center: [-10, 0, 2.5], axis: [0, 0, 1], radius: 6 }, { kind: 'cylinder', center: [11.5, 0, 2.5], axis: [0, 0, 1], radius: 2.75 }] }] } }
    if (tool === 'reverse_body_describe') return { json: { bodies: [{ bounds: built ? built.bounds : bounds }] } }
    if (tool === 'element_construct') return { json: { element: { id: 7, fit: { center: [0, 0, 2.5], normal: [0, 1, 0] } } } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'c' } }
    if (tool === 'history_restore') return (built = null), { json: {} }
    if (tool === 'reverse_feature_add' && a.feature.kind === 'cutPlane') state = a.feature
    if (tool === 'reverse_feature_add' && a.feature.kind === 'mirror') {
      const at = state.plane.point[state.plane.normal.indexOf(1)]
      const i = state.plane.normal.indexOf(1)
      const min = [...bounds.min]
      const max = [...bounds.max]
      if (state.keep > 0) min[i] = 2 * at - bounds.max[i]
      else max[i] = 2 * at - bounds.min[i]
      built = { at, i, bounds: { min, max } }
    }
    return { json: { status: 'ok' } }
  }
  const score = async (within) => {
    if (!built) return within ? 100 : 95.7
    if (!within) return built.at === -10 ? 92.1 : 80
    // Across the centre bore the stub matches up to 4 mm short of where the scan stops; across the eye nothing does.
    return built.at === -10 && within.min[0] > -19.6 ? 100 : 40
  }
  const said = []
  const m = await wholeByMirror({ tryCall, body: 'Body', scan: bounds, T: 0.1, withinT: 95.7, score, log: (s) => said.push(s) })
  assert.deepEqual(m, { axis: 'x', keep: 1, at: -10, withinT: 92.1, gain: 20, matched: 9.1 })
  assert.match(said[0], /^Made whole: the \+X side kept and mirrored across X = -10: 20 mm past the scan/)
  assert.ok(calls.includes('element_set_visible'), 'the symmetry plane put out of sight')
  // Where no plane matches the broken side, the part is left as it was.
  built = null
  const none = await wholeByMirror({ tryCall, body: 'Body', scan: bounds, T: 0.1, withinT: 95.7, score: async (w) => (built && w ? 30 : 95), log: (s) => said.push(s) })
  assert.equal(none, null)
  assert.match(said.at(-1), /^Not made whole: .*X = -10: 20 mm past the scan, the scan of that side matched 0 of 13\.6 mm out/)
})

test('a mirror that will not build again is taken back with its cut, not left half built (AUDIT-2026-11-30 V14)', async () => {
  // The broken link above, its engine refusing the mirror on the last build, the one meant to stay.
  const bounds = { min: [-23.6, -12, 0], max: [23.6, 12, 5] }
  const fake = (failMirror) => {
    const calls = []
    let state = null
    let built = null
    let mirrors = 0
    let n = 0
    const marks = new Map()
    const tryCall = async (tool, a) => {
      calls.push([tool, a])
      if (tool === 'reverse_body_describe' && a.where) return { json: { bodies: [{ faceList: [{ kind: 'cylinder', center: [-10, 0, 2.5], axis: [0, 0, 1], radius: 6 }, { kind: 'cylinder', center: [11.5, 0, 2.5], axis: [0, 0, 1], radius: 2.75 }] }] } }
      if (tool === 'reverse_body_describe') return { json: { bodies: [{ bounds: built ? built.bounds : bounds }] } }
      if (tool === 'element_construct') return { json: { element: { id: 7, fit: { center: [0, 0, 2.5], normal: [0, 1, 0] } } } }
      if (tool === 'history_checkpoint') {
        marks.set(`c${++n}`, { state, built })
        return { json: { checkpoint: `c${n}` } }
      }
      if (tool === 'history_restore') {
        ;({ state, built } = marks.get(a.checkpoint))
        return { json: {} }
      }
      if (tool === 'reverse_feature_add' && a.feature.kind === 'cutPlane') state = a.feature
      if (tool === 'reverse_feature_add' && a.feature.kind === 'mirror') {
        if (failMirror(++mirrors)) return { json: { status: 'failed' } }
        const i = state.plane.normal.indexOf(1)
        const at = state.plane.point[i]
        const min = [...bounds.min]
        const max = [...bounds.max]
        if (state.keep > 0) min[i] = 2 * at - bounds.max[i]
        else max[i] = 2 * at - bounds.min[i]
        built = { at, i, bounds: { min, max } }
      }
      return { json: { status: 'ok' } }
    }
    const score = async (within) => {
      if (!built) return within ? 100 : 95.7
      if (!within) return built.at === -10 ? 92.1 : 80
      return built.at === -10 && within.min[0] > -19.6 ? 100 : 40
    }
    return { calls, tryCall, score, cut: () => state, mirrors: () => mirrors }
  }
  // As tried: how many mirrors, the last the one kept.
  const once = fake(() => false)
  assert.ok(await wholeByMirror({ tryCall: once.tryCall, body: 'Body', scan: bounds, T: 0.1, withinT: 95.7, score: once.score }))
  const last = once.mirrors()
  const e = fake((k) => k === last)
  const said = []
  const m = await wholeByMirror({ tryCall: e.tryCall, body: 'Body', scan: bounds, T: 0.1, withinT: 95.7, score: e.score, log: (s) => said.push(s) })
  assert.equal(m, null)
  assert.equal(e.cut(), null, 'the cut taken back with the mirror that failed')
  const marks = e.calls.filter(([c]) => c === 'history_checkpoint').length
  assert.deepEqual(e.calls.at(-1), ['history_restore', { checkpoint: `c${marks}` }], 'back to the checkpoint taken just before it')
  assert.match(said.at(-1), /^Not made whole: the mirror across X = -10: .* would not build again; the part left as it was/)
})

test('a sketch cut to its kept half: lines across the plane cut there, pieces past it dropped, the open ends closed along it', () => {
  // A 50 × 30 outline round x = 0, a hole either side, a pocket across the middle; the plane x = 0, +X kept.
  const sketch = {
    entities: [
      { id: 1, kind: 'line', a: [-25, 15], b: [25, 15] },
      { id: 2, kind: 'line', a: [25, 15], b: [25, -15] },
      { id: 3, kind: 'line', a: [25, -15], b: [-25, -15] },
      { id: 4, kind: 'line', a: [-25, -15], b: [-25, 15] },
      { id: 5, kind: 'circle', c: [-14, 0], r: 3 },
      { id: 6, kind: 'circle', c: [14, 0], r: 3 },
      { id: 7, kind: 'line', a: [-6, -5], b: [6, -5] },
      { id: 8, kind: 'line', a: [6, -5], b: [6, 5] },
      { id: 9, kind: 'line', a: [6, 5], b: [-6, 5] },
      { id: 10, kind: 'line', a: [-6, 5], b: [-6, -5] },
      { id: 11, kind: 'line', a: [0, -20], b: [0, 20], construction: true },
    ],
    constraints: [
      { id: 12, kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } },
      { id: 13, kind: 'vertical', entity: 2 },
      { id: 14, kind: 'length', entity: 1, value: 50 },
      { id: 15, kind: 'diameter', entity: 5, value: 6 },
      { id: 16, kind: 'diameter', entity: 6, value: 6 },
    ],
    nextId: 17,
  }
  const h = halveSketch(sketch, { n: [1, 0], c: 0, keep: 1 })
  assert.equal(h.cut, 4)
  assert.equal(h.dropped, 3)
  const byId = new Map(h.sketch.entities.map((e) => [e.id, e]))
  assert.deepEqual(byId.get(1).a, [0, 15])
  assert.deepEqual(byId.get(3).b, [0, -15])
  assert.ok(!byId.has(4) && !byId.has(5) && !byId.has(10), 'the far side dropped')
  assert.ok(byId.has(6) && byId.has(11), 'the near hole and the construction line kept')
  // Closed along the plane: from the outline's bottom to the pocket's, and from the pocket's top to the outline's.
  const closing = h.sketch.entities.filter((e) => e.id >= 17 && !e.construction)
  assert.deepEqual(closing.map((e) => [e.a, e.b]), [
    [[0, -15], [0, -5]],
    [[0, 5], [0, 15]],
  ])
  // A fixed centreline on the plane, past both ends, the closing lines along it and joined to the ends they close.
  const guide = h.sketch.entities.find((e) => e.id >= 17 && e.construction)
  assert.deepEqual(guide, { id: 19, kind: 'line', a: [0, -20], b: [0, 20], construction: true, fixed: true })
  // The relations that hold on the half stay, a corner the cut line keeps among them; its length does not, nor what was on a dropped piece.
  assert.deepEqual(h.sketch.constraints.filter((c) => c.id < 17).map((c) => c.id), [12, 13, 16])
  assert.deepEqual(h.sketch.constraints.filter((c) => c.id >= 17).map(({ id: _, ...c }) => c), [
    { kind: 'collinear', line: 17, on: { line: 19 } },
    { kind: 'collinear', line: 18, on: { line: 19 } },
    { kind: 'coincident', p: { entity: 3, at: 'b' }, q: { entity: 17, at: 'a' } },
    { kind: 'coincident', p: { entity: 7, at: 'a' }, q: { entity: 17, at: 'b' } },
    { kind: 'coincident', p: { entity: 9, at: 'b' }, q: { entity: 18, at: 'a' } },
    { kind: 'coincident', p: { entity: 1, at: 'a' }, q: { entity: 18, at: 'b' } },
  ])
  const ids = [...h.sketch.entities, ...h.sketch.constraints].map((x) => x.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(h.sketch.nextId, 1 + Math.max(...ids))
  // The −X side kept instead: the mirror image.
  const other = halveSketch(sketch, { n: [1, 0], c: 0, keep: -1 })
  assert.ok(other.sketch.entities.some((e) => e.id === 5) && !other.sketch.entities.some((e) => e.id === 6))
  // A piece of a kind not known across the plane cannot be cut: left whole.
  assert.equal(halveSketch({ entities: [...sketch.entities, { id: 20, kind: 'ellipse', points: [[-2, 8], [0, 9], [2, 8]] }] }, { n: [1, 0], c: 0, keep: 1 }), null)
  // Nothing past the plane: nothing to do.
  assert.equal(halveSketch({ entities: [byId.get(6)] }, { n: [1, 0], c: 0, keep: 1 }), null)
})

test('a circle across the mirror plane halved to its arc on the kept side, an arc across it cut there', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9
  const sketch = {
    entities: [
      { id: 1, kind: 'line', a: [-20, -10], b: [20, -10] },
      { id: 2, kind: 'line', a: [20, -10], b: [20, 10] },
      { id: 3, kind: 'line', a: [20, 10], b: [-20, 10] },
      { id: 4, kind: 'line', a: [-20, 10], b: [-20, -10] },
      { id: 5, kind: 'circle', c: [1, 0], r: 2 },
    ],
    constraints: [{ id: 6, kind: 'diameter', entity: 5, value: 4 }],
    nextId: 7,
  }
  const h = halveSketch(sketch, { n: [1, 0], c: 0, keep: 1 })
  assert.equal(h.cut, 3)
  assert.equal(h.dropped, 1)
  const arc = h.sketch.entities.find((e) => e.id === 5)
  // The hole's centre 1 mm onto the kept side: its arc runs 120° either way of +X, its ends on the plane at y = ±√3.
  assert.equal(arc.kind, 'arc')
  assert.ok(near(arc.start, (-2 * Math.PI) / 3) && near(arc.sweep, (4 * Math.PI) / 3))
  // Closed along the plane round the notch: the outline's bottom to the arc's lower end, its upper end to the top.
  const closing = h.sketch.entities.filter((e) => e.id >= 7 && !e.construction).map((e) => [e.a[1], e.b[1]])
  assert.equal(closing.length, 2)
  assert.ok(near(closing[0][0], -10) && near(closing[0][1], -Math.sqrt(3)) && near(closing[1][0], Math.sqrt(3)) && near(closing[1][1], 10))
  // Its diameter is the arc's too; its centre, 1 mm off the plane, is not held on it.
  assert.deepEqual(h.sketch.constraints.filter((c) => c.id < 7), [{ id: 6, kind: 'diameter', entity: 5, value: 4 }])
  assert.ok(!h.sketch.constraints.some((c) => c.kind === 'pointOn'))
  // An arc from −X round through +Y to +X (a rounded end across the plane): the quarter on +X kept.
  const end = halveSketch({ entities: [{ id: 1, kind: 'arc', c: [0, 0], r: 5, start: 0, sweep: Math.PI }, { id: 2, kind: 'line', a: [-5, 0], b: [5, 0] }] }, { n: [1, 0], c: 0, keep: 1 })
  const quarter = end.sketch.entities.find((e) => e.id === 1)
  assert.ok(near(quarter.start, 0) && near(quarter.sweep, Math.PI / 2))
  // One crossing the plane twice with its middle past it is two of one centre and one radius, each closed along the plane.
  const slot = { entities: [{ id: 1, kind: 'arc', c: [3, 0], r: 5, start: Math.PI / 2, sweep: Math.PI }, { id: 2, kind: 'line', a: [3, -5], b: [3, 5] }], constraints: [{ id: 3, kind: 'coincident', p: { entity: 1, at: 'a' }, q: { entity: 2, at: 'b' } }, { id: 4, kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } }, { id: 5, kind: 'radius', entity: 1, value: 5 }, { id: 6, kind: 'pointOn', p: { entity: 1, at: 'center' }, on: { line: 2 } }] }
  const two = halveSketch(slot, { n: [1, 0], c: 0, keep: 1 })
  const [upper, lower] = two.sketch.entities.filter((e) => e.kind === 'arc')
  const off = Math.acos(3 / 5)
  assert.ok(near(upper.start, Math.PI / 2) && near(upper.sweep, Math.PI / 2 - off))
  assert.ok(near(lower.start, Math.PI + off) && near(lower.sweep, Math.PI / 2 - off))
  assert.deepEqual([two.cut, two.closed, upper.id, lower.id !== 1], [1, 1, 1, true])
  const rel = (kind) => two.sketch.constraints.filter((c) => c.kind === kind)
  assert.deepEqual(rel('coincident').slice(0, 2).map((c) => [c.p, c.q]), [[{ entity: 1, at: 'a' }, { entity: 2, at: 'b' }], [{ entity: lower.id, at: 'b' }, { entity: 2, at: 'a' }]], 'the far end met by the piece that has it now')
  assert.deepEqual([rel('concentric'), rel('equal')].map(([c]) => [c.a, c.b]), [[1, lower.id], [1, lower.id]])
  assert.deepEqual([rel('radius').length, rel('pointOn')[0].p], [1, { entity: 1, at: 'center' }])
  assert.equal(new Set(two.sketch.entities.concat(two.sketch.constraints).map((x) => x.id)).size, two.sketch.entities.length + two.sketch.constraints.length, 'no id twice')
  // A circle wholly on the kept side is left as it is, and one wholly past it dropped.
  const apart = halveSketch({ entities: [...sketch.entities.slice(0, 4), { id: 5, kind: 'circle', c: [8, 0], r: 2 }, { id: 8, kind: 'circle', c: [-8, 0], r: 2 }] }, { n: [1, 0], c: 0, keep: 1 })
  assert.equal(apart.sketch.entities.find((e) => e.id === 5).kind, 'circle')
  assert.ok(!apart.sketch.entities.some((e) => e.id === 8))
})

test('a spline across the mirror plane cut there, the curve kept as it lay', () => {
  const on = { n: [1, 0], c: 0, keep: 1 }
  /** How far a cut piece strays from the whole curve, mm. */
  const strays = (whole, piece) => {
    const [w, c] = [splineCurve(whole), splineCurve(piece)]
    const line = Array.from({ length: 4001 }, (_, i) => w.at((w.end * i) / 4000))
    return Math.max(...Array.from({ length: 101 }, (_, i) => c.at((c.end * i) / 100)).map((p) => Math.min(...line.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))))
  }
  // A lever's top edge, run into a side tangent at its right end, through a point a dimension names.
  const top = { id: 1, kind: 'spline', pts: [[-12, 3], [-10, 8], [-4, 11], [3, 12], [9, 9], [12, 3]], endDir: -Math.PI / 2, points: [[-4, 11], [3, 12]] }
  const sketch = {
    entities: [top, { id: 2, kind: 'line', a: [12, 3], b: [12, -4] }, { id: 3, kind: 'line', a: [12, -4], b: [-12, -4] }, { id: 4, kind: 'line', a: [-12, -4], b: [-12, 3] }],
    constraints: [
      { id: 10, kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } },
      { id: 11, kind: 'tangent', a: 1, b: 2 },
      { id: 12, kind: 'coincident', p: { entity: 1, at: 'a' }, q: { entity: 4, at: 'b' } },
      { id: 13, kind: 'distance', p: { entity: 1, at: 'p4' }, q: { line: 3 }, value: 13 },
      { id: 14, kind: 'distance', p: { entity: 1, at: 'p1' }, q: { line: 3 }, value: 12 },
    ],
  }
  const h = halveSketch(sketch, on)
  const half = h.sketch.entities.find((e) => e.kind === 'spline')
  assert.deepEqual([h.cut, h.dropped, h.closed], [2, 1, 1])
  assert.ok(Math.abs(half.pts[0][0]) < 1e-9 && half.pts.at(-1)[0] === 12 && half.endDir === top.endDir && half.startDir === undefined)
  assert.ok(half.pts.length <= 7, `${half.pts.length} points`)
  assert.ok(strays(top, half) < 0.012)
  assert.deepEqual(half.points, [[3, 12]], 'settled on its own side of the scan')
  const by = new Map(h.sketch.constraints.map((c) => [c.id, c]))
  assert.ok(by.has(10) && by.has(11) && !by.has(12) && !by.has(14), 'its joint and its way there kept, what named the side gone left out')
  const named = by.get(13).p
  assert.deepEqual(half.pts[Number(named.at.slice(1))].map((v) => Math.round(v * 1e6) / 1e6), [9, 9], 'the point the dimension names, by its new place')
  // The other side kept: the joint at its other end, the tangent gone with the end it stood at.
  const other = halveSketch(sketch, { ...on, keep: -1 }).sketch.constraints.map((c) => c.id)
  assert.ok(other.includes(12) && other.includes(14) && !other.includes(11))

  // A closed one is open once cut, whichever point it is drawn from; one across the plane twice is two.
  const oval = { id: 1, kind: 'spline', closed: true, pts: Array.from({ length: 10 }, (_, i) => [15 * Math.cos((i * Math.PI) / 5), 9 * Math.sin((i * Math.PI) / 5)]) }
  for (const keep of [1, -1]) {
    const o = halveSketch({ entities: [oval] }, { ...on, keep })
    const e = o.sketch.entities.find((x) => x.kind === 'spline')
    assert.ok(!e.closed && o.closed === 1 && strays(oval, e) < 0.012)
    assert.ok(e.pts.every((p) => p[0] * keep > -1e-6))
  }
  const wave = { id: 1, kind: 'spline', pts: [[10, 0], [-4, 3], [-4, 9], [10, 12]] }
  const w = halveSketch({ entities: [wave, { id: 2, kind: 'line', a: [10, 12], b: [10, 0] }], constraints: [{ id: 5, kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } }] }, on)
  const parts = w.sketch.entities.filter((e) => e.kind === 'spline')
  assert.deepEqual([parts.length, w.cut, w.closed], [2, 1, 1])
  assert.deepEqual(w.sketch.constraints.find((c) => c.id === 5).p, { entity: parts[1].id, at: 'b' })
  // Wholly to one side, or only touching the plane: as it is.
  assert.equal(halveSketch({ entities: [{ id: 1, kind: 'spline', pts: [[0, 0], [5, 4], [0, 8]] }] }, on), null)
})

test('a plate with a centred bore drawn as half: its region picked by key taken by the point inside it, moved onto the kept side', async () => {
  const sketch = {
    entities: [
      { id: 1, kind: 'line', a: [-40, -25], b: [40, -25] },
      { id: 2, kind: 'line', a: [40, -25], b: [40, 25] },
      { id: 3, kind: 'line', a: [40, 25], b: [-40, 25] },
      { id: 4, kind: 'line', a: [-40, 25], b: [-40, -25] },
      { id: 5, kind: 'circle', c: [0, 0], r: 8 },
    ],
    constraints: [],
    nextId: 6,
  }
  const updates = []
  const tryCall = async (tool, args) => {
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
    if (tool === 'reverse_feature_list' && !args.feature) return { json: { features: [{ id: 64, kind: 'sketch' }, { id: 65, kind: 'extrude' }] } }
    if (tool === 'reverse_feature_list' && args.feature === 'Sketch z') return { json: { id: 64, plane: { kind: 'world', axis: 'z', offset: 0 }, sketch, regions: [{ key: '1.2.3.4@0.00,0.00', inside: [-25, 0.003], holes: 1 }] } }
    if (tool === 'reverse_feature_list' && args.feature === 65) return { json: { id: 65, sketchId: 64, regions: ['1.2.3.4@0.00,0.00'], regionPick: { given: [{ key: '1.2.3.4@0.00,0.00' }] } } }
    if (tool === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0] } }
    if (tool === 'reverse_feature_update') return (updates.push(args), { json: { status: 'ok' } })
    if (tool === 'reverse_body_check') return { json: { bodies: [{ closed: true, solids: 1 }] } }
    return { json: {} }
  }
  const logs = []
  const r = await halveSketches({ tryCall, body: 'Body z', sketches: ['Sketch z'], plane: { point: [0, 0, 0], normal: [1, 0, 0] }, keep: 1, withinT: 99.4, score: async () => 99.4, log: (m) => logs.push(m) })
  assert.deepEqual(r, { sketches: ['Sketch z'], left: [], withinT: 99.4 })
  const [set, regions] = updates
  // The bore halved to its arc on +X, the outline closed along the plane round it.
  const arc = set.set.sketch.entities.find((e) => e.id === 5)
  assert.deepEqual([arc.kind, Math.round((arc.sweep * 180) / Math.PI)], ['arc', 180])
  // Its centre held on the centreline, so the bore stays round whatever its radius; every relation given, none to be inferred.
  const guide = set.set.sketch.entities.find((e) => e.construction)
  assert.deepEqual(set.set.sketch.constraints.filter((c) => c.kind === 'pointOn').map(({ p, on }) => ({ p, on })), [{ p: { entity: 5, at: 'center' }, on: { line: guide.id } }])
  assert.equal(set.set.sketch.infer, false)
  // The region by the point inside it, mirrored onto +X.
  assert.deepEqual(regions, { feature: 65, set: { regions: [{ at: [25, 0.003] }] } })
  assert.match(logs[0], /^Drawn as half: Sketch z \(3 cut at the mirror plane, 1 past it left out\)/)
  // An extrude the engine was given all of its sketch for, or the largest of it, in a word: no list, and no run ended by it.
  for (const [given, sent] of [['all', 1], ['largest', 2]]) {
    updates.length = 0
    const inWords = async (tool, args) => (tool === 'reverse_feature_list' && args.feature === 65 ? { json: { id: 65, sketchId: 64, regions: ['1.2.3.4@0.00,0.00'], regionPick: { given } } } : tryCall(tool, args))
    assert.deepEqual((await halveSketches({ tryCall: inWords, body: 'Body z', sketches: ['Sketch z'], plane: { point: [0, 0, 0], normal: [1, 0, 0] }, keep: 1, withinT: 99.4, score: async () => 99.4 })).sketches, ['Sketch z'])
    assert.equal(updates.length, sent, given)
  }
})

test('a region picked past the plane mirrored onto the kept side, one on the plane moved half a millimetre in', () => {
  assert.deepEqual(intoHalf([-22, 3], { n: [1, 0], c: -0.2, keep: 1 }), [21.6, 3])
  assert.deepEqual(intoHalf([-0.1, 3], { n: [1, 0], c: -0.2, keep: 1 }), [0.3, 3])
  assert.deepEqual(intoHalf([5, 3], { n: [1, 0], c: -0.2, keep: 1 }), [5, 3])
  assert.deepEqual(intoHalf([0, 4], { n: [0, 1], c: 1, keep: -1 }), [0, -2])
  assert.deepEqual(intoHalf([0, 0.8], { n: [0, 1], c: 1, keep: -1 }), [0, 0.5])
})

test('a sketch cut in half keeps the relations that still hold on a piece cut, and no other', () => {
  const kept = (constraints, more = []) => {
    const sketch = {
      entities: [
        { id: 1, kind: 'line', a: [-20, -10], b: [20, -10] },
        { id: 2, kind: 'line', a: [20, -10], b: [20, 10] },
        { id: 3, kind: 'line', a: [20, 10], b: [-20, 10] },
        { id: 4, kind: 'line', a: [-20, 10], b: [-20, -10] },
        { id: 5, kind: 'circle', c: [0.01, 0], r: 6 },
        ...more,
      ],
      constraints: constraints.map((c, i) => ({ id: 50 + i, ...c })),
      nextId: 80,
    }
    return halveSketch(sketch, { n: [1, 0], c: 0, keep: 1 }).sketch.constraints
  }
  const holds = (c, more) => kept([c], more).some((x) => x.id === 50)
  const end = (entity, at) => ({ entity, at })
  // A cut line's direction, the corner it keeps, and a point on the line it runs along.
  assert.ok(holds({ kind: 'horizontal', entity: 1 }))
  assert.ok(holds({ kind: 'parallel', a: 1, b: 3 }))
  assert.ok(holds({ kind: 'perpendicular', a: 1, b: 2 }))
  assert.ok(holds({ kind: 'coincident', p: end(1, 'b'), q: end(2, 'a') }))
  assert.ok(holds({ kind: 'distance', p: end(5, 'center'), q: { line: 1 }, value: 10 }))
  // Not its length, its middle, the corner cut off, or a point held between its ends.
  assert.ok(!holds({ kind: 'length', entity: 1, value: 40 }))
  assert.ok(!holds({ kind: 'equal', a: 1, b: 3 }))
  assert.ok(!holds({ kind: 'pointOn', p: end(1, 'center'), on: { datum: 'yz' } }))
  assert.ok(!holds({ kind: 'coincident', p: end(3, 'b'), q: end(4, 'a') }))
  assert.ok(!holds({ kind: 'pointOn', p: end(5, 'center'), on: { line: 1 }, bounded: true }))
  // A cut circle's radius and centre, not a quarter point of its rim; nothing on a piece dropped, by its curve either.
  assert.ok(holds({ kind: 'radius', entity: 5, value: 6 }))
  assert.ok(!holds({ kind: 'coincident', p: end(5, 'q0'), q: end(2, 'a') }))
  assert.ok(!holds({ kind: 'parallel', a: 2, b: 4 }))
  assert.ok(!holds({ kind: 'pointOn', p: end(2, 'a'), on: { curve: 6 } }, [{ id: 6, kind: 'circle', c: [-14, 0], r: 2 }]))
  // Two circles round one centre: one of them held on the centreline says it for both.
  const ring = { id: 7, kind: 'circle', c: [0.01, 0], r: 3 }
  const centres = (cs) => kept(cs, [ring]).filter((c) => c.kind === 'pointOn').map((c) => c.p.entity)
  assert.deepEqual(centres([{ kind: 'concentric', a: 5, b: 7 }]), [5])
  assert.deepEqual(centres([]), [5, 7])
})
