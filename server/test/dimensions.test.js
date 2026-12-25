// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's part dimensioned: a sketch's pieces as measured, the
// main sizes as parameters, and whatever would over-define or not build put
// back as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sketchDimensions, parameterPlan, dimensionPart, dimensionGuarded, impliedLengths, depthUpdates } from '../src/dimensions.js'
import { halveSketch } from '../src/mirror.js'
import { renderReport } from '../src/report.js'

const sketch = {
  nextId: 20,
  entities: [
    { id: 1, kind: 'line', a: [0, 0], b: [30.004, 0] },
    { id: 2, kind: 'arc', c: [30, 3], r: 2.9962, start: 0, sweep: 1.5 },
    { id: 3, kind: 'line', a: [1, 1], b: [1, 1.01] }, // a stub: too short to dimension
    { id: 4, kind: 'circle', c: [10, 10], r: 3.3 },
    { id: 5, kind: 'line', a: [0, 0], b: [0, 12] },
  ],
  constraints: [{ id: 9, kind: 'length', entity: 5, value: 12 }],
}

test('a sketch gets a dimension per piece, as measured to 0.01 mm, from its next free id', () => {
  assert.deepEqual(sketchDimensions(sketch), [
    { id: 20, kind: 'length', entity: 1, value: 30 },
    { id: 21, kind: 'radius', entity: 2, value: 3 },
    { id: 22, kind: 'diameter', entity: 4, value: 6.6 },
  ])
  assert.deepEqual(sketchDimensions(null), [])
})

test('the main sizes become parameters the features follow', () => {
  const p = parameterPlan({
    extrudes: [{ feature: 'Body y', axis: 'y', value: 28.5976 }],
    fillets: [{ feature: 'Round R1.50', radius: 1.5, edges: 4 }, { feature: 'Round R0.70', radius: 0.7, edges: 1 }],
  })
  assert.deepEqual(p.parameters.map((x) => [x.name, x.expression]), [['len_y', '28.6'], ['r_round1', '0.7'], ['r_round2', '1.5']])
  assert.match(p.parameters[1].comment, /Round R0\.70: 1 edge, the radius read off the scan/)
  assert.deepEqual(p.updates, [
    { feature: 'Body y', set: { exprs: { 'extent.total': 'len_y' } } },
    { feature: 'Round R0.70', set: { exprs: { radius: 'r_round1' } } },
    { feature: 'Round R1.50', set: { exprs: { radius: 'r_round2' } } },
  ])
  assert.equal(parameterPlan({ fillets: [{ feature: 'Round R2.00', radius: 2, edges: 3 }] }).parameters[0].name, 'r_round')
})

test('a snapped sketch the full set would over-define keeps every dimension but the ones that do', async () => {
  // Over-defined whenever the length of piece 5 is among the dimensions added.
  const { calls, tryCall } = engine({
    reverse_feature_list: { sketch: { ...sketch, constraints: [] } },
    reverse_sketch_edit: (a) => ({ feature: { status: 'ok' }, solve: { ok: true, redundant: a.add.constraints.some((c) => c.entity === 5) ? 1 : 0 } }),
    history_undo: { ok: true },
  })
  const out = await dimensionPart({ tryCall, sketches: ['Sketch z level 2'] })
  assert.deepEqual(out.sketches, [{ sketch: 'Sketch z level 2', dimensions: 3, over: 1 }])
  assert.equal(calls.filter((c) => c.tool === 'history_undo').length, 3)
})

/** An engine stand-in: answers per tool, records the calls. */
function engine(answers) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    const a = answers[tool]
    const json = typeof a === 'function' ? a(args) : a
    return json === undefined || json === null ? null : { json }
  }
  return { calls, tryCall }
}

test('the part dimensioned: sketches, then parameters, then the features on them', async () => {
  const { calls, tryCall } = engine({
    reverse_feature_list: { sketch },
    reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 0 } },
    reverse_parameter_add: { parameters: [] },
    reverse_feature_update: { updated: [{ status: 'ok' }] },
  })
  const out = await dimensionPart({ tryCall, sketches: ['Sketch y'], extrudes: [{ feature: 'Body y', axis: 'y', value: 28.6 }] })
  assert.deepEqual(out, { sketches: [{ sketch: 'Sketch y', dimensions: 3 }], parameters: ['len_y'] })
  // This engine takes no copy to try them on (reverse_feature_add): tried on the sketch itself.
  assert.deepEqual(calls.map((c) => c.tool).filter((t) => t !== 'reverse_feature_add'), ['reverse_feature_list', 'reverse_feature_list', 'reverse_sketch_edit', 'reverse_parameter_add', 'reverse_feature_update'])
  assert.equal(calls.find((c) => c.tool === 'reverse_sketch_edit').args.add.constraints.length, 3)
})

test('a sketch whose walls go on in another is left as it is, and said so: each to its own hundredth, they would come apart', async () => {
  const { calls, tryCall } = engine({ reverse_feature_list: { sketch }, reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 0 } } })
  const out = await dimensionPart({ tryCall, sketches: ['Sketch base', 'Sketch hollow'], laid: ['Sketch hollow'] })
  assert.deepEqual(out.sketches, [{ sketch: 'Sketch hollow', left: 'its walls go on in the sketch over it' }, { sketch: 'Sketch base', dimensions: 3 }])
  assert.ok(calls.every((c) => c.args.sketch !== 'Sketch hollow'))
})

test('each sketch’s dimensions tried on a copy nothing stands on, then all of them and the parameters in one edit, the part built once (GPU.md GP19)', async () => {
  // Over-defined with its piece 1 dimensioned; the part builds on all else.
  const own = { ...sketch, entities: sketch.entities.map((e) => ({ ...e, rib: true })) }
  const run = async (sketches, more = {}) => {
    const { calls, tryCall } = engine({
      reverse_feature_list: (a) => (a.feature ? { sketch: a.feature === 'Sketch rib' ? own : sketch } : { features: [] }),
      reverse_feature_add: (a) => ({ status: 'ok', solve: { ok: true, redundant: a.feature.sketch.entities[0].rib && a.feature.sketch.constraints.some((c) => c.kind !== 'coincident' && c.entity === 1) ? 1 : 0 } }),
      reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 0 } },
      reverse_parameter_add: { parameters: [] },
      // As the engine answers: a row for each edit, nothing of a sketch's solve in it.
      reverse_feature_update: (a) => ({ updated: a.features.map(() => ({ status: 'ok' })) }),
      history_undo: { ok: true },
      ...more,
    })
    const out = await dimensionPart({ tryCall, sketches, extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }] })
    return { out, tools: calls.map((c) => c.tool).filter((t) => t !== 'reverse_feature_list'), calls }
  }
  const aside = ['reverse_feature_add', 'history_undo']
  const all = await run(['Sketch z', 'Sketch boss'])
  assert.deepEqual(all.out, { sketches: [{ sketch: 'Sketch z', dimensions: 3 }, { sketch: 'Sketch boss', dimensions: 3 }], parameters: ['len_z'] })
  assert.deepEqual(all.tools, [...aside, ...aside, 'reverse_parameter_add', 'reverse_feature_update'], 'each copy taken off again, the part built once')
  const { features } = all.calls.at(-1).args
  assert.deepEqual(features.map((f) => f.feature), ['Sketch z', 'Sketch boss', 'Body z'])
  assert.equal(features[0].set.sketch.constraints.length, (sketch.constraints ?? []).length + 3)
  assert.equal(features[0].set.sketch.infer, false, 'no relation the sketch had not')
  // One that would be over-defined: found in halves on its copy, the part still built once.
  const some = await run(['Sketch z', 'Sketch rib', 'Sketch boss'])
  assert.deepEqual(some.out.sketches[1], { sketch: 'Sketch rib', dimensions: 2, over: 1 })
  assert.deepEqual(some.out.parameters, ['len_z'])
  assert.equal(some.tools.filter((t) => t === 'reverse_feature_update').length, 1)
  assert.ok(!some.tools.includes('reverse_sketch_edit'))
  // A part that would not build on them all: put back, and each tried by itself.
  const broke = await run(['Sketch z', 'Sketch boss'], { reverse_feature_update: (a) => ({ updated: a.features.map(() => ({ status: 'ok' })), ...(a.features.length > 1 ? { failed: [{ id: 6 }] } : {}) }) })
  assert.deepEqual(broke.out, all.out)
  assert.deepEqual(broke.tools.slice(4), ['reverse_parameter_add', 'reverse_feature_update', 'history_undo', 'history_undo', 'reverse_sketch_edit', 'reverse_sketch_edit', 'reverse_parameter_add', 'reverse_feature_update'])
  // None it takes: said, and nothing built for it.
  const none = await run(['Sketch z'], { reverse_feature_add: { status: 'ok', solve: { ok: true, redundant: 1 } } })
  assert.deepEqual(none.out, { sketches: [{ sketch: 'Sketch z', left: 'the dimensions would over-define it' }], parameters: ['len_z'] })
  assert.ok(!none.tools.includes('reverse_sketch_edit'))
})

test('dimensions that would over-define a sketch, or features that will not build on their parameters, are undone', async () => {
  const { calls, tryCall } = engine({
    reverse_feature_list: { sketch },
    reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 2 } },
    reverse_parameter_add: { parameters: [] },
    reverse_feature_update: { updated: [{ status: 'failed' }] },
    history_undo: { ok: true },
  })
  const logs = []
  const out = await dimensionPart({ tryCall, log: (m) => logs.push(m), sketches: ['Sketch x'], extrudes: [{ feature: 'Body x', axis: 'x', value: 10 }] })
  assert.deepEqual(out, { sketches: [{ sketch: 'Sketch x', left: 'the dimensions would over-define it' }], parameters: [] })
  // The three dimensions, then each half, then each alone: five undone; then the update and the parameters.
  assert.equal(calls.filter((c) => c.tool === 'history_undo').length, 7, 'the sketch, the update, the parameters')
  assert.ok(logs.some((l) => /left without dimensions/.test(l)))
})

test('the report says what was dimensioned', () => {
  const md = renderReport({
    name: 'p',
    status: 'not_done',
    route: 'profile',
    prep: [],
    warnings: [],
    tolerance: { T: 0.2 },
    review: {},
    profile: { options: [], kept: 'Y', dimensions: { sketches: [{ sketch: 'Sketch y', dimensions: 22 }, { sketch: 'Sketch z', left: 'it would not solve' }], parameters: ['len_y'] } },
  })
  assert.match(md, /Dimensioned for editing: 22 sketch dimensions, each as measured to 0\.01 mm; parameters `len_y` drive/)
  assert.match(md, /Sketch z was left without dimensions: it would not solve\./)
})

test('a part changed after the build is reported as changed, with what the scan check reads now', () => {
  const md = renderReport({ name: 'p', status: 'changed', scanVerdict: 'not_done', route: 'agent', agent: { model: 'm' }, prep: [], warnings: [], tolerance: { T: 0.2 }, review: { withinT: 84.3 }, edits: [{ at: 't', changes: ['arm +10 mm'], instruction: 'make the arm 10 mm longer', status: 'met', model: 'm' }] })
  assert.match(md, /\*\*Verdict: changed after the build\*\*/)
  assert.match(md, /it now reads 84\.3 % within ±0\.2 mm — not done by the plan’s measure/)
})

test('the model’s own score says which tolerance it was read at, when not the report’s', () => {
  const base = { name: 'p', status: 'done', route: 'agent', agent: { model: 'm', finish: { withinT: 100, tolerance: 0.3 } }, prep: [], warnings: [], tolerance: { T: 0.1 }, review: { withinT: 99.9 } }
  assert.match(renderReport(base), /\| Within T \| 99\.9 % of the scan \(model reported 100 % within its own ±0\.3 mm\) \|/)
  assert.match(renderReport({ ...base, agent: { model: 'm', finish: { withinT: 99.9, tolerance: 0.1 } } }), /\(model reported 99\.9 %\) \|/)
})

test('the report lists the model’s choices, and which were switched', () => {
  const md = renderReport({
    name: 'p', status: 'changed', scanVerdict: 'done', route: 'agent', prep: [], warnings: [], tolerance: { T: 0.2 }, review: { withinT: 90 },
    agent: { model: 'm', finish: { choices: [{ built: 'the bore runs through', other: 'blind, 12 mm' }, { built: 'R1 rounds', other: 'sharp | edges' }] } },
    edits: [{ at: 't', changes: ['bore blind'], instruction: 'Make the bore blind.', status: 'met', model: 'm', choice: { index: 0, back: false } }],
  })
  assert.match(md, /## Choices that could go the other way/)
  assert.match(md, /\| the bore runs through \| blind, 12 mm \| switched to the other reading \|/)
  assert.match(md, /\| R1 rounds \| sharp \\| edges \| as built \|/)
})

test('the lengths a closed loop already says are left off: two round a loop of held directions, one with a direction free, none with two', () => {
  const L = (id, a, b) => ({ id, kind: 'line', a, b })
  // A rectangle, each side level or upright.
  const rect = [L(1, [0, 0], [10, 0]), L(2, [10, 0], [10, 5]), L(3, [10, 5], [0, 5]), L(4, [0, 5], [0, 0])]
  const hv = [
    { kind: 'horizontal', entity: 1 },
    { kind: 'vertical', entity: 2 },
    { kind: 'horizontal', entity: 3 },
    { kind: 'vertical', entity: 4 },
  ]
  assert.deepEqual([...impliedLengths({ entities: rect, constraints: hv })].sort(), [3, 4])
  // Its dimensions: the other two lengths only.
  assert.deepEqual(
    sketchDimensions({ entities: rect, constraints: hv, nextId: 10 }).map((d) => d.entity),
    [1, 2],
  )
  // One side free (a chamfer cut across a corner, no relation on it): one length follows.
  const cham = [L(1, [0, 0], [10, 0]), L(2, [10, 0], [10, 3]), L(5, [10, 3], [8, 5]), L(3, [8, 5], [0, 5]), L(4, [0, 5], [0, 0])]
  assert.equal(impliedLengths({ entities: cham, constraints: hv }).size, 1)
  // Two free: none.
  assert.equal(impliedLengths({ entities: rect, constraints: hv.slice(0, 2) }).size, 0)
  // Rounded corners tangent both ends still say two; a loop not closed says none.
  const arc = { id: 6, kind: 'arc', c: [8, 3], r: 2, start: 0, sweep: Math.PI / 2 }
  const rounded = [L(1, [0, 0], [10, 0]), L(2, [10, 0], [10, 3]), arc, L(3, [8, 5], [0, 5]), L(4, [0, 5], [0, 0])]
  const tg = [...hv, { kind: 'tangent', a: 2, b: 6 }, { kind: 'tangent', a: 6, b: 3 }]
  assert.equal(impliedLengths({ entities: rounded, constraints: tg }).size, 2)
  assert.equal(impliedLengths({ entities: rect.slice(0, 3), constraints: hv }).size, 0)
  assert.equal(impliedLengths(null).size, 0)
})

const line = (id, a, b) => ({ id, kind: 'line', a, b })
/** A plate 80 × 50 with a centred bore Ø20, as the route fits it: corners joined, sides level and upright. */
const plate = {
  entities: [line(1, [-40, -25], [40, -25]), line(2, [40, -25], [40, 25]), line(3, [40, 25], [-40, 25]), line(4, [-40, 25], [-40, -25]), { id: 11, kind: 'circle', c: [0.002, 0], r: 10 }],
  constraints: [
    ...[[1, 2], [2, 3], [3, 4], [4, 1]].map(([p, q], i) => ({ id: 5 + i, kind: 'coincident', p: { entity: p, at: 'b' }, q: { entity: q, at: 'a' } })),
    ...[['horizontal', 1], ['vertical', 2], ['horizontal', 3], ['vertical', 4]].map(([kind, entity], i) => ({ id: 15 + i, kind, entity })),
  ],
  nextId: 20,
}

test('a sketch drawn as half gets the half’s sizes: none on the lines that close it, nor on the side the rest already say', () => {
  const half = (sketch) => halveSketch(sketch, { n: [1, 0], c: 0, keep: 1 }).sketch
  const said = (sketch) => sketchDimensions(half(sketch)).map(({ kind, entity, value }) => [kind, entity, value])
  // 40 out from the middle, 50 along it, the bore's radius: the far side's 40 follows.
  assert.deepEqual(said(plate), [['length', 1, 40], ['length', 2, 50], ['radius', 11, 10]])
  // A pocket across the middle is a run of its own, so one of its lengths follows too.
  const pocket = [line(30, [-6, -5], [6, -5]), line(31, [6, -5], [6, 5]), line(32, [6, 5], [-6, 5]), line(33, [-6, 5], [-6, -5])]
  const held = [['horizontal', 30], ['vertical', 31], ['horizontal', 32], ['vertical', 33]].map(([kind, entity], i) => ({ id: 40 + i, kind, entity }))
  const both = { entities: [...plate.entities.slice(0, 4), ...pocket], constraints: [...plate.constraints, ...held], nextId: 50 }
  assert.deepEqual(said(both), [['length', 1, 40], ['length', 2, 50], ['length', 30, 6], ['length', 31, 10]])
  // A side at a free angle: nothing follows, so both are said.
  const free = { ...plate, constraints: plate.constraints.filter((c) => c.entity !== 2) }
  assert.deepEqual([...impliedLengths(half(free))], [])
})

test('a dimension the sketch takes but the part would not build on is undone, and the parameters kept', async () => {
  // The outline comes apart when piece 1 is dimensioned: the sketch solves, the body made from it fails (a plate drawn as half).
  const { calls, tryCall } = engine({
    reverse_feature_list: (a) => (a.feature ? { sketch } : { features: [{ id: 5, status: 'ok' }, { id: 6, status: 'ok' }, { id: 9, status: 'failed' }] }),
    // Feature 9 had failed before: it is not the dimensions' doing.
    reverse_sketch_edit: (a) => ({ feature: { status: 'ok' }, solve: { ok: true, redundant: 0 }, failed: [{ id: 9 }, ...(a.add.constraints.some((c) => c.entity === 1) ? [{ id: 6 }] : [])] }),
    reverse_parameter_add: { parameters: [] },
    reverse_feature_update: { updated: [{ status: 'ok' }], failed: [{ id: 9 }] },
    history_undo: { ok: true },
  })
  const out = await dimensionPart({ tryCall, sketches: ['Sketch z'], extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }] })
  assert.deepEqual(out, { sketches: [{ sketch: 'Sketch z', dimensions: 2, over: 1 }], parameters: ['len_z'] })
  assert.equal(calls.filter((c) => c.tool === 'history_undo').length, 3)
  // None it would build on: said so, the parameters kept all the same.
  const none = engine({
    reverse_feature_list: (a) => (a.feature ? { sketch } : { features: [] }),
    reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 0 }, failed: [{ id: 6 }] },
    reverse_parameter_add: { parameters: [] },
    reverse_feature_update: { updated: [{ status: 'ok' }] },
    history_undo: { ok: true },
  })
  assert.deepEqual(await dimensionPart({ tryCall: none.tryCall, sketches: ['Sketch z'], extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }] }), {
    sketches: [{ sketch: 'Sketch z', left: 'the part would not build on them' }],
    parameters: ['len_z'],
  })
})

test('dimensions and parameters that do not both hold the fit are tried apart, the one that does kept', async () => {
  const run = async (keeps) => {
    const { tryCall } = engine({
      reverse_feature_list: (a) => (a.feature ? { sketch } : { features: [] }),
      reverse_sketch_edit: { feature: { status: 'ok' }, solve: { ok: true, redundant: 0 } },
      reverse_parameter_add: { parameters: [] },
      reverse_feature_update: { updated: [{ status: 'ok' }] },
    })
    const tried = []
    const guarded = async (what, edits) => {
      await edits()
      tried.push(what)
      return keeps(what)
    }
    return { tried, out: await dimensionGuarded({ guarded, tryCall, sketches: ['Sketch z'], extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }] }) }
  }
  assert.deepEqual(await run(() => true), { tried: ['The dimensions'], out: { sketches: [{ sketch: 'Sketch z', dimensions: 3 }], parameters: ['len_z'] } })
  assert.deepEqual((await run((w) => w === 'The parameters alone')).out, { sketches: [{ sketch: 'Sketch z', left: 'the part would fit the scan less well' }], parameters: ['len_z'] })
  assert.deepEqual((await run((w) => w === 'The sketch dimensions alone')).out, { sketches: [{ sketch: 'Sketch z', dimensions: 3 }], parameters: [] })
  assert.deepEqual(await run(() => false), { tried: ['The dimensions', 'The parameters alone', 'The sketch dimensions alone'], out: { sketches: [], parameters: [], undone: true } })
})

test('a hole pattern goes as deep as the extrude it goes through, by the numbers that one follows', () => {
  const value = (expr, vars) => Function(...Object.keys(vars), `return ${expr}`)(...Object.values(vars))
  const ends = (u, vars) => ['extent.from', 'extent.to'].map((k) => Number(value(u.set.exprs[k], vars).toFixed(6)))
  // A plate extruded both ways of its sketch: half its thickness each way, a hair past both faces, whichever way the tool runs.
  const plain = parameterPlan({ extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }] }).updates
  for (const flip of [false, true]) {
    const [u] = depthUpdates(plain, [{ tool: 'Hole pattern tool', feature: 'Body z', flip }])
    assert.equal(u.feature, 'Hole pattern tool')
    assert.deepEqual(ends(u, { len_z: 8 }), [-4.001, 4.001])
  }
  // A stacked part's slab between two levels, its sketch at 9: turned with a tool that runs against it.
  const slab = [{ feature: 'Body z level 2', set: { exprs: { 'extent.from': 'z_level_2 - 9', 'extent.to': 'z_level_3 - 9' } } }]
  const at = { z_level_2: 8, z_level_3: 12 }
  assert.deepEqual(ends(depthUpdates(slab, [{ tool: 'T', feature: 'Body z level 2', flip: false }])[0], at), [-1.001, 3.001])
  assert.deepEqual(ends(depthUpdates(slab, [{ tool: 'T', feature: 'Body z level 2', flip: true }])[0], at), [-3.001, 1.001])
  // As far past its own two ends as it was built.
  assert.deepEqual(ends(depthUpdates(slab, [{ tool: 'T', feature: 'Body z level 2', flip: true, past: [0.5, 0.001] }])[0], at), [-3.5, 1.001])
  // An extrude that follows no parameter: its holes left as they are.
  assert.deepEqual(depthUpdates(plain, [{ tool: 'T', feature: 'Body x', flip: false }]), [])
  assert.deepEqual(depthUpdates(plain), [])
})

test('hole patterns that would not build on the thickness are left at their depth, the parameters kept', async () => {
  const run = async (status) => {
    const { calls, tryCall } = engine({
      reverse_feature_list: { features: [] },
      reverse_parameter_add: { parameters: [] },
      reverse_feature_update: (a) => ({ updated: [{ status: a.features[0].feature === 'Body z' ? 'ok' : status }] }),
      history_undo: { ok: true },
    })
    const out = await dimensionPart({ tryCall, extrudes: [{ feature: 'Body z', axis: 'z', value: 6.04 }], depths: [{ tool: 'Hole pattern tool', feature: 'Body z', flip: false }] })
    return { out, updates: calls.filter((c) => c.tool === 'reverse_feature_update').map((c) => c.args.features[0].feature), undone: calls.filter((c) => c.tool === 'history_undo').length }
  }
  const out = { sketches: [], parameters: ['len_z'] }
  assert.deepEqual(await run('ok'), { out, updates: ['Body z', 'Hole pattern tool'], undone: 0 })
  assert.deepEqual(await run('failed'), { out, updates: ['Body z', 'Hole pattern tool'], undone: 1 })
})
