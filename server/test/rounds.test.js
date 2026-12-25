// SPDX-License-Identifier: AGPL-3.0-only
// Rounds read off the scan (ROADMAP A7, rounds.js): one radius along an edge,
// or one that runs from end to end where the places read along it bear that
// out; a profile's corner arcs taken out for it; and those rounds in the
// parameters, the report and the CAD scripts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freecadMacro, readTree, scriptPlan } from '../src/cadscript.js'
import { parameterPlan } from '../src/dimensions.js'
import { addEdgeFeature, buildRounds, cornerArcs, EDGE_LIMIT_S, outlineCorners, radiusLine, readRounds, roundSize, roundWords, roundsRead, runsAlong, sharpen, unsure } from '../src/rounds.js'

const TS = Array.from({ length: 9 }, (_, i) => 0.2 + (0.6 * i) / 8)
const stations = TS.map((t) => ({ t, at: [0, 0, 0] }))
const radii = (a, b, noise = [0.01, -0.02, 0, 0.02, -0.01, 0.01, 0, -0.01, 0.02]) => TS.map((t, i) => a + (b - a) * t + noise[i])

test('a radius runs along an edge where the places lie on a line, and is one number where they do not', () => {
  const run = runsAlong(radiusLine(stations, radii(2, 6)))
  assert.deepEqual(run.map((r) => roundSize(r)), [2, 6])
  // One radius with the scan's scatter; a little taper; an end at nothing.
  assert.equal(runsAlong(radiusLine(stations, radii(2, 2))), null)
  assert.equal(runsAlong(radiusLine(stations, radii(4, 4.5))), null)
  assert.equal(runsAlong(radiusLine(stations, radii(0, 3))), null)
  // Bowed, not running: no line says it.
  assert.equal(runsAlong(radiusLine(stations, TS.map((t) => 2 + 8 * (t - 0.5) ** 2 * 4))), null)
  // Too few places, or all at one end of the edge.
  assert.equal(runsAlong(radiusLine(stations, radii(2, 6).map((r, i) => (i < 4 ? r : null)))), null)
  assert.equal(runsAlong(radiusLine(stations.map((s) => ({ ...s, t: 0.4 + 0.2 * s.t })), radii(2, 6))), null)
  assert.equal(radiusLine(stations.slice(0, 2), [1, 2]), null)
})

test('one place off the line — a chip, a blob — does not decide it', () => {
  const r = radii(1, 4)
  r[4] = 0.4
  const line = radiusLine(stations, r)
  assert.deepEqual(runsAlong(line).map((x) => roundSize(x)), [1, 4])
})

test('a radius as built: the half millimetre it lies by, else to 0.05', () => {
  assert.deepEqual([1.97, 2.08, 2.23, 0.07, 0.01].map((r) => roundSize(r)), [2, 2, 2.25, 0.05, 0.05])
})

test('what is worth a closer look: places that spread', () => {
  const e = (r) => ({ radii: r })
  assert.deepEqual(unsure([e([2, 2.02, 1.99]), e([1.6, 2.5, 3.4]), e([null, 0.3, null]), e([null, 2, 3]), e(undefined)]).map((x) => x.radii.length), [3, 3])
})

const edge = (mid, r, extra = {}) => ({ mid, round: true, radius: r, nominal: Math.round(r * 2) / 2, radii: [r, r, r], ...extra })

test('read: the running ones apart, their ends of one radius where they meet, the rest as before', () => {
  const first = [edge([0, 0, 0], 3, { radii: [2, 3, 4] }), edge([50, 0, 0], 4.02, { radii: [3.5, 4, 4.5] }), edge([0, 9, 0], 2.01), { mid: [1, 1, 1], round: false, radii: [null, 0.3, null] }, edge([7, 7, 7], 1)]
  const more = [
    { ...first[0], stations, radii: radii(1.5, 4.1), radius: 2.8 },
    { ...first[1], stations, radii: radii(3.9, 6), radius: 5 },
  ]
  const ends = { '0,0,0': [[-25, 0, 0], [25, 0, 0]], '50,0,0': [[25, 0, 0], [75, 0, 0]] }
  const r = roundsRead(first, more, { skip: (m) => m[0] === 7, endsOf: (m) => ends[m.join()] ?? null })
  assert.deepEqual(r.running.map((x) => [x.radius, x.plain]), [[[1.5, 4], 3], [[4, 6], 4]])
  assert.deepEqual(r.one, [{ mid: [0, 9, 0], radius: 2 }])
})

test('a running round meeting a plain one takes its radius at that end', () => {
  const first = [edge([0, 0, 0], 3, { radii: [2, 3, 4] }), edge([50, 0, 0], 4.02)]
  const ends = { '0,0,0': [[-25, 0, 0], [25, 0, 0]], '50,0,0': [[25, 0, 0], [75, 0, 0]] }
  const r = roundsRead(first, [{ ...first[0], stations, radii: radii(1.5, 4.22), radius: 2.8 }], { endsOf: (m) => ends[m.join()] ?? null })
  assert.deepEqual(r.running[0].radius, [1.5, 4])
})

/** The engine standing in: which edges it reads, which features it will not build. */
function engine({ first = [], more = [], bad = () => false } = {}) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_body_fillet_read') return { json: { edges: args.stations ? more : first } }
    if (tool === 'reverse_body_describe') return { json: { bodies: [{ edgeList: [{ mid: [0, 0, 0], ends: [[-25, 0, 0], [25, 0, 0]] }] }] } }
    if (tool === 'reverse_feature_add') return { json: { status: bad(args.feature) ? 'failed' : 'ok' } }
    return { json: {} }
  }
  return { tryCall, calls, added: () => calls.filter(([t]) => t === 'reverse_feature_add').map(([, a]) => a.feature) }
}

/** Read and built, as the route does. */
const addRounds = async ({ tryCall, body }) => buildRounds({ tryCall, body, ...(await readRounds({ tryCall, body })) })

test('built: a feature a running round, then the rest by their radius, by a point on the edge', async () => {
  const first = [edge([0, 0, 0], 3, { radii: [2, 3, 4] }), edge([0, 9, 0], 2), edge([0, 12, 0], 2)]
  const e = engine({ first, more: [{ ...first[0], stations, radii: radii(1, 5), radius: 3 }] })
  const made = await addRounds({ tryCall: e.tryCall, body: 'B' })
  assert.deepEqual(made, [{ variable: [1, 5], edges: 1, feature: 'Round R1–R5' }, { radius: 2, edges: 2, feature: 'Round R2.00' }])
  assert.deepEqual(e.added()[0], { kind: 'fillet', name: 'Round R1–R5', body: 'B', edges: [{ edge: { through: { at: [0, 0, 0] } }, radius: [1, 5] }] })
  assert.deepEqual(e.added()[1].edges, [{ through: { at: [0, 9, 0] } }, { through: { at: [0, 12, 0] } }])
  // Nothing spreads: no second reading.
  const plain = engine({ first: [edge([0, 9, 0], 2)] })
  await addRounds({ tryCall: plain.tryCall, body: 'B' })
  assert.equal(plain.calls.filter(([t]) => t === 'reverse_body_fillet_read').length, 1)
})

test('one the kernel will not build is taken off, its edge given the one radius; names the tree has are not used again', async () => {
  const said = []
  const e = engine({ bad: (f) => f.edges[0].radius !== undefined })
  const made = await buildRounds({ tryCall: e.tryCall, body: 'B', running: [{ mid: [0, 0, 0], radius: [1, 5], plain: 3 }, { mid: [0, 4, 0], radius: [1, 2], plain: null }], one: [{ mid: [0, 9, 0], radius: 3 }], taken: new Set(['Round R3.00']), log: (m) => said.push(m) })
  assert.deepEqual(made, [{ radius: 3, edges: 2, feature: 'Round R3.00 (2)' }])
  assert.ok(e.calls.some(([t, a]) => t === 'reverse_feature_remove' && a.feature === 'Round R1–R5'))
  assert.match(said[0], /one radius along that edge instead/)
  // Read as no round along the edge at first: none in its place.
  assert.equal(said[1], 'Round R1–R2 would not build on the part: left off')
})

test('a round the kernel refuses is left off whole, and its feature taken off', async () => {
  const said = []
  const at = (x) => ({ mid: [x, 0, 0], radius: 2.5 })
  const e = engine({ bad: (f) => f.edges.some((x) => x.through.at[0] === 20) })
  assert.deepEqual(await buildRounds({ tryCall: e.tryCall, body: 'B', running: [], one: [at(10), at(20), at(30)], log: (m) => said.push(m) }), [])
  assert.equal(e.added().length, 1)
  assert.ok(e.calls.some(([t, a]) => t === 'reverse_feature_remove' && a.feature === 'Round R2.50'))
  assert.deepEqual(said, ['Round R2.50 would not build on the part: left off'])
})

test('a round stopped at its time limit is taken off the tree, where the engine leaves it suppressed (SR4)', async () => {
  const said = []
  const calls = []
  const tree = []
  // The engine as it answers a round past its limit: the call fails, the feature stays in the list, suppressed.
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_feature_add') {
      const slow = args.feature.edges.length > 1
      tree.push({ name: args.feature.name, status: slow ? 'suppressed' : 'ok' })
      return slow ? null : { json: { status: 'ok' } }
    }
    if (tool === 'reverse_feature_list') return { json: { features: tree } }
    if (tool === 'reverse_feature_remove') tree.splice(tree.findIndex((f) => f.name === args.feature), 1)
    return { json: {} }
  }
  const at = (x, radius) => ({ mid: [x, 0, 0], radius })
  const made = await buildRounds({ tryCall, body: 'B', running: [], one: [at(10, 2), at(20, 2), at(30, 1)], log: (m) => said.push(m) })
  assert.deepEqual(made, [{ radius: 1, edges: 1, feature: 'Round R1.00' }])
  assert.deepEqual(tree, [{ name: 'Round R1.00', status: 'ok' }])
  assert.deepEqual(said.slice(0, 1), ['Round R2.00 would not build on the part: left off'])
  assert.ok(calls.filter(([t]) => t === 'reverse_feature_add').every(([, a]) => a.limit === EDGE_LIMIT_S))
  // A call refused with nothing added is not looked for in the tree's other features.
  const refused = async (tool) => (tool === 'reverse_feature_list' ? { json: { features: [{ name: 'Round R2.00', status: 'ok' }] } } : null)
  assert.deepEqual(await addEdgeFeature(refused, { kind: 'fillet', name: 'Round R2.00' }), {})
})

test('an edge left out — a gear’s teeth — is not read again', async () => {
  const e = engine({ first: [edge([0, 0, 0], 3, { radii: [2, 3, 4] })] })
  assert.deepEqual(await readRounds({ tryCall: e.tryCall, body: 'B', skip: () => true }), { running: [], one: [] })
  assert.equal(e.calls.length, 1)
})

// ---- a profile's corners ------------------------------------------------------

const SKETCH = {
  entities: [
    { id: 1, kind: 'line', a: [0, 0], b: [8, 0] },
    { id: 2, kind: 'arc', c: [8, 2], r: 2, start: -Math.PI / 2, sweep: Math.PI / 2 },
    { id: 3, kind: 'line', a: [10, 2], b: [10, 9] },
    // Not tangent to the line it joins.
    { id: 4, kind: 'arc', c: [8, 9], r: 2, start: 0.4, sweep: 1.2 },
    { id: 5, kind: 'line', a: [8, 11], b: [0, 11] },
    { id: 6, kind: 'circle', c: [5, 5], r: 1 },
  ],
  constraints: [
    { id: 7, kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' } },
    { id: 8, kind: 'coincident', p: { entity: 3, at: 'a' }, q: { entity: 2, at: 'b' } },
    { id: 9, kind: 'coincident', p: { entity: 3, at: 'b' }, q: { entity: 4, at: 'a' } },
    { id: 10, kind: 'coincident', p: { entity: 4, at: 'b' }, q: { entity: 5, at: 'a' } },
  ],
}

test('a corner’s arc is told by the two lines running tangent into it', () => {
  assert.deepEqual(cornerArcs(SKETCH), [{ arc: 2, r: 2, ends: [{ entity: 1, at: 'b' }, { entity: 3, at: 'a' }] }])
  assert.deepEqual(cornerArcs(undefined), [])
  // Half round: a slot's end, no corner; a construction arc; one projected.
  const with2 = (o) => ({ ...SKETCH, entities: SKETCH.entities.map((e) => (e.id === 2 ? { ...e, ...o } : e)) })
  for (const o of [{ sweep: Math.PI }, { construction: true }, { projected: true }]) assert.deepEqual(cornerArcs(with2(o)), [])
})

/** A closed outline of pieces in a row: [x, y] a line to there, { c, r, start, sweep } an arc; each joined to the next. */
function outline(from, ...pieces) {
  let at = from
  const entities = pieces.map((p, k) => {
    const id = k + 1
    const e = Array.isArray(p) ? { id, kind: 'line', a: at, b: p } : { id, kind: 'arc', ...p }
    at = Array.isArray(p) ? p : [p.c[0] + p.r * Math.cos(p.start + p.sweep), p.c[1] + p.r * Math.sin(p.start + p.sweep)]
    return e
  })
  return { entities, constraints: entities.map((e, k) => ({ id: 100 + k, kind: 'coincident', p: { entity: e.id, at: 'b' }, q: { entity: entities[(k + 1) % entities.length].id, at: 'a' } })) }
}
const Q = Math.PI / 2

test('the corners of an outline a noisy scan left: an arc cut short by a sliver, one in two pieces, a bevel, a wall broken in two', async () => {
  // 40 × 20: a sliver after the first corner's arc, the second's in two pieces, a bevel for the third, the fourth sharp.
  const short = { c: [38, 2], r: 2, start: -Q, sweep: Q - 0.21 }
  const noisy = outline([0, 0], [20, 0], [38, 0], short, [40, 2], [40, 18], { c: [38, 18], r: 2, start: 0, sweep: 0.3 }, { c: [38, 18], r: 2, start: 0.3, sweep: Q - 0.3 }, [0.7, 20], [0, 19.3], [0, 0])
  const c = outlineCorners(noisy)
  assert.deepEqual(c.map((x) => [x.arc, x.rest ?? [], x.ends.map((e) => `${e.entity}${e.at}`)]), [[3, [2, 4], ['1b', '5a']], [7, [6], ['5b', '8a']], [9, [], ['8b', '10a']]])
  assert.equal(c[0].r, 2)
  assert.ok(c[2].r > 0.5 && c[2].r < 1.5, `${c[2].r}`)
  // An arc that is a fragment of its corner says too much: the corner is as large as it reaches.
  const fragment = outline([0, 0], [39.5, 0], { c: [39.5, 4], r: 4, start: -Q, sweep: 0.28 }, [40, 20], [0, 20], [0, 0])
  const [f] = outlineCorners({ ...fragment, entities: fragment.entities.map((e) => (e.id === 3 ? { ...e, a: [40, 0.6] } : e)) })
  assert.ok(f.arc === 2 && f.r < 1, `${f.r}`)
  const ops = []
  await sharpen(async (tool, args) => (ops.push(args), { json: {} }), 'S', c)
  assert.deepEqual(ops.map((o) => o.remove.pieces), [[3, 2, 4], [7, 6], [9]])
})

test('an outline as drawn keeps what is no corner: a slot’s ends, a curved wall, a long bevel, a relief in a corner', () => {
  assert.deepEqual(outlineCorners(outline([0, 0], [20, 0], { c: [20, 5], r: 5, start: -Q, sweep: Math.PI }, [0, 10], { c: [0, 5], r: 5, start: Q, sweep: Math.PI })), [])
  assert.deepEqual(outlineCorners(outline([0, 0], [20, 0], [20, 7], [17, 10], [0, 10], [0, 0])), [])
  assert.deepEqual(outlineCorners(outline([0, 0], [18, 0], { c: [20, 0], r: 2, start: Math.PI, sweep: -1.5 * Math.PI }, [20, 20], [0, 20], [0, 0])), [], 'three quarters of a circle')
  assert.deepEqual(outlineCorners(outline([0, 0], [20, 0], [20, 1.2], [40, 1.2], [40, 20], [0, 20], [0, 0])), [], 'a step of 1.2 mm in a wall')
  assert.deepEqual(outlineCorners(outline([0, 0], [20, 0], [20, -1.2], [21.4, -1.2], [21.4, 20], [0, 20], [0, 0])), [], 'a lip at a corner')
  // Round corners as they are, however large.
  const box = outline([5, 0], [35, 0], { c: [35, 5], r: 5, start: -Q, sweep: Q }, [40, 20], [0, 20], [0, 5], { c: [5, 5], r: 5, start: 2 * Q, sweep: Q })
  assert.deepEqual(outlineCorners(box).map((x) => [x.arc, x.r]), [[2, 5], [6, 5]])
  assert.deepEqual([outlineCorners(undefined), outlineCorners({ entities: [{ id: 1, kind: 'circle', c: [0, 0], r: 3 }] }), outlineCorners({ ...box, constraints: box.constraints.slice(1) })], [[], [], []])
})

test('sharpened each on its own: one the sketch refuses leaves the others', async () => {
  const ops = []
  const tryCall = async (tool, a) => (ops.push(a), a.remove.pieces[0] === 2 ? { json: {} } : null)
  assert.equal(await sharpen(tryCall, 'S', [...cornerArcs(SKETCH), { arc: 4, ends: [{ entity: 3, at: 'b' }, { entity: 5, at: 'a' }] }]), 1)
  assert.deepEqual(ops[0], { sketch: 'S', remove: { pieces: [2] }, add: { constraints: [{ kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 3, at: 'a' } }], infer: false }, detail: 'none' })
})

// ---- where they show ----------------------------------------------------------

test('a running round has a parameter for each end', () => {
  const p = parameterPlan({ fillets: [{ variable: [2, 6], edges: 1, feature: 'Round R2–R6' }, { radius: 2, edges: 3, feature: 'Round R2.00' }] })
  assert.deepEqual(p.parameters.map((x) => [x.name, x.expression]), [['r_run_start', '2'], ['r_run_end', '6'], ['r_round', '2']])
  assert.deepEqual(p.updates[0], { feature: 'Round R2–R6', set: { exprs: { 'variable.0.start': 'r_run_start', 'variable.0.end': 'r_run_end' } } })
  assert.deepEqual(parameterPlan({ fillets: [{ variable: [1, 2], feature: 'a' }, { variable: [3, 4], feature: 'b' }] }).parameters.map((x) => x.name), ['r_run1_start', 'r_run1_end', 'r_run2_start', 'r_run2_end'])
  assert.deepEqual([{ variable: [2, 6], edges: 1 }, { radius: 2, edges: 4 }].map(roundWords), ['R2 to R6 along its edge', 'R2 ×4'])
})

const FILLET = { id: 9, kind: 'fillet', name: 'Round R2–R6', body: 3, edges: [], radius: 1, variable: [{ edge: { mid: [0, 0, 10] }, radius: [2, 6] }], exprs: { 'variable.0.start': 'r_run_start' } }

test('the scripts are told which end is which, off the part as it stood before', async () => {
  const asked = []
  const call = async (tool, a) => {
    asked.push([tool, a])
    if (tool === 'reverse_feature_list') return { json: { features: [structuredClone(FILLET)] } }
    if (tool === 'reverse_body_describe') return { json: { bodies: [{ edgeList: [{ mid: [0, 30, 10], ends: [[1, 1, 1], [2, 2, 2]] }, { mid: [0.0009, 0.001, 10], ends: [[-35, 0, 10], [35, 0, 10]] }] }] } }
    return { json: {} }
  }
  const tree = await readTree(call)
  assert.deepEqual(asked.find(([t]) => t === 'reverse_body_describe')[1], { before: 9 })
  const plan = scriptPlan(tree)
  assert.deepEqual(plan.missed, [])
  assert.deepEqual(plan.steps[0].runs, [{ at: [0, 0, 10], from: [-35, 0, 10], to: [35, 0, 10], r: [2, 6], exprs: ['r_run_start', undefined] }])
  const macro = freecadMacro({ name: 'Part', ...plan })
  assert.match(macro, /run_edge\(base, \*r\) for r in \[\[\[0,0,10\],\[-35,0,10\],2,6\]\]/)
  // An edge that is not found is said, and no round made of it.
  const lost = scriptPlan({ features: [FILLET], parameters: [], elements: [] })
  assert.equal(lost.steps.length, 0)
  assert.match(lost.missed[0], /1 of the edges its radius runs along/)
})

test('a chamfer of two distances is named as left out, not made of one', () => {
  const plan = scriptPlan({ features: [{ id: 4, kind: 'chamfer', name: 'Chamfer C3 × 1.5', body: 3, mode: 'twoDistances', distance: 3, distance2: 1.5, edges: [{ mid: [0, 0, 0] }] }], parameters: [], elements: [] })
  assert.deepEqual([plan.steps.length, plan.missed], [0, ['Chamfer C3 × 1.5: a chamfer of two distances']])
})
