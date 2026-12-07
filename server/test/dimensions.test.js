// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's part dimensioned: a sketch's pieces as measured, the
// main sizes as parameters, and whatever would over-define or not build put
// back as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sketchDimensions, parameterPlan, dimensionPart } from '../src/dimensions.js'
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
  assert.deepEqual(calls.map((c) => c.tool), ['reverse_feature_list', 'reverse_sketch_edit', 'reverse_parameter_add', 'reverse_feature_update'])
  assert.equal(calls[1].args.add.constraints.length, 3)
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

test('the lengths a closed loop already says are left off: two round a loop of held directions, one with a direction free, none with two', async () => {
  const { impliedLengths } = await import('../src/dimensions.js')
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
