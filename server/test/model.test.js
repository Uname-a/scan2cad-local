// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdits, keySet, planEdits, summarizeModel } from '../src/model.js'

// Shaped as Banana Scan's reverse.feature.list answers them (brief and full).
const brief = {
  features: [
    { id: 1, name: 'Sketch x', kind: 'sketch', status: 'ok' },
    { id: 2, name: 'Body x', kind: 'extrude', status: 'ok', value: 97.5282, unit: 'mm' },
    { id: 6, name: 'Body z', kind: 'extrude', status: 'ok', value: 21, unit: 'mm', exprs: { 'extent.total': 'height' } },
    { id: 7, name: 'Rounds', kind: 'fillet', status: 'failed', message: 'Edge 4 is gone.', value: 0.5, unit: 'mm' },
    { id: 8, name: 'Bore', kind: 'hole', status: 'ok', value: 8, unit: 'mm' },
    { id: 15, name: 'Profiles combined', kind: 'boolean', status: 'ok' },
  ],
  build: 'built',
}
const full = {
  features: [
    {
      id: 1,
      kind: 'sketch',
      name: 'Sketch x',
      sketch: {
        entities: [{ kind: 'line', id: 3, a: [0, 0], b: [14, 0] }, { kind: 'arc', id: 4 }],
        constraints: [
          { kind: 'coincident', id: 13 },
          { kind: 'length', entity: 3, id: 35, value: 14.196454638 },
          { kind: 'radius', entity: 4, id: 36, value: 2, expr: 'r1' },
        ],
      },
    },
    { id: 2, kind: 'extrude', name: 'Body x', extent: { kind: 'symmetric', total: 97.5282 } },
    { id: 6, kind: 'extrude', name: 'Body z', extent: { kind: 'symmetric', total: 21 }, exprs: { 'extent.total': 'height' } },
    { id: 7, kind: 'fillet', name: 'Rounds', edges: [4], radius: 0.5 },
    { id: 8, kind: 'hole', name: 'Bore', radius: 4 },
    { id: 15, kind: 'boolean', name: 'Profiles combined' },
  ],
}
const parameters = { parameters: [{ id: 1, name: 'height', kind: 'length', expression: '21', value: 21, unit: 'mm', usedBy: [{ feature: 'Body z', fields: ['extent.total'] }] }] }

test('the tree: key numbers, what drives them, the sketches’ dimensions, the parameters', () => {
  const t = summarizeModel(brief, full, parameters)
  const byId = Object.fromEntries(t.features.map((f) => [f.id, f]))
  assert.deepEqual(byId[2], { id: 2, name: 'Body x', kind: 'extrude', status: 'ok', value: 97.5282, unit: 'mm', label: 'depth (both ways)', editable: true })
  assert.equal(byId[6].editable, false)
  assert.equal(byId[6].expr, 'height')
  assert.equal(byId[7].message, 'Edge 4 is gone.')
  assert.equal(byId[8].label, 'diameter')
  assert.equal(byId[15].value, undefined)
  // Each with its relation whole, for the sketch editor (a number typed goes in as a step).
  assert.deepEqual(byId[1].dimensions.map((d) => d.relation.id), [35, 36])
  assert.deepEqual(byId[1].dimensions.map(({ relation: _relation, ...d }) => d), [
    { id: 35, kind: 'length', label: 'length of line 3', value: 14.1965, unit: 'mm', editable: true },
    { id: 36, kind: 'radius', label: 'radius of arc 4', value: 2, unit: 'mm', expr: 'r1', editable: false },
  ])
  assert.deepEqual(t.parameters[0].drives, ['Body z'])
})

test('a new number becomes the field Banana Scan’s panel sets', () => {
  assert.deepEqual(keySet({ kind: 'extrude', name: 'a', extent: { kind: 'symmetric', total: 9 } }, 12), { extent: { kind: 'symmetric', total: 12 } })
  // A distance extrude keeps its start and its direction.
  assert.deepEqual(keySet({ kind: 'extrude', name: 'a', extent: { kind: 'distance', from: 2, to: -3 } }, 10), { extent: { kind: 'distance', from: 2, to: -8 } })
  assert.deepEqual(keySet({ kind: 'hole', name: 'b', radius: 4 }, 10), { radius: 5 })
  assert.deepEqual(keySet({ kind: 'fillet', name: 'c', radius: 1 }, 0.75), { radius: 0.75 })
  assert.deepEqual(keySet({ kind: 'extend', name: 'x', distance: 5 }, 8), { distance: 8 })
  assert.throws(() => keySet({ kind: 'extend', name: 'x' }, -1), /the distance must be above 0/)
  assert.throws(() => keySet({ kind: 'fillet', name: 'c' }, 0), /above 0/)
  assert.throws(() => keySet({ kind: 'revolve', name: 'd' }, 400), /360/)
  assert.throws(() => keySet({ kind: 'boolean', name: 'e' }, 1), /no number/)
})

test('a curve beside another and a twisted sweep have their number in the tree, to be read and set (PARITY.md X15, X17)', () => {
  const rows = [
    { id: 1, name: 'Row line', kind: 'curve', status: 'ok', source: { by: 'points', on: 'scan', points: [[0, 0, 0], [9, 0, 0]] } },
    { id: 2, name: 'Second row', kind: 'curve', status: 'ok', source: { by: 'offset', curve: 1, distance: 5 } },
    { id: 3, name: 'Rib', kind: 'sweep', status: 'ok', profile: 9, path: 2, twistDeg: 10 },
    { id: 4, name: 'Plain rib', kind: 'sweep', status: 'ok', profile: 9, path: 2 },
  ]
  const short = rows.map(({ id, name, kind, status }) => ({ id, name, kind, status }))
  const [line, beside, twisted, plain] = summarizeModel({ features: short }, { features: rows }, []).features
  assert.equal(line.value, undefined)
  assert.equal(plain.value, undefined)
  assert.deepEqual([beside.value, beside.unit, beside.label, beside.editable], [5, 'mm', 'distance', true])
  assert.deepEqual([twisted.value, twisted.unit, twisted.label, twisted.editable], [10, '°', 'twist angle', true])
  assert.deepEqual(keySet(rows[1], -7), { source: { by: 'offset', curve: 1, distance: -7 } })
  assert.throws(() => keySet(rows[1], 0), /above 0, or below it/)
  assert.throws(() => keySet(rows[0], 3), /no number/)
  assert.deepEqual(keySet(rows[2], 0), { twistDeg: 0 })
})

test('edits are checked against the tree, and ordered: parameters, features, one update per sketch', () => {
  const t = summarizeModel(brief, full, parameters)
  const plan = planEdits(t, [
    { type: 'dimension', sketch: 1, id: 35, value: 15 },
    { type: 'feature', id: 2, value: 100 },
    { type: 'parameter', id: 1, expression: '22' },
  ])
  assert.deepEqual(plan.params, [{ id: 1, name: 'height', expression: '22', unit: 'mm' }])
  assert.deepEqual(plan.features, [{ id: 2, name: 'Body x', value: 100 }])
  assert.deepEqual(plan.sketches, [{ id: 1, name: 'Sketch x', dimensions: [{ id: 35, label: 'length of line 3', value: 15 }] }])
  assert.throws(() => planEdits(t, [{ type: 'feature', id: 6, value: 30 }]), /follows the expression height/)
  assert.throws(() => planEdits(t, [{ type: 'dimension', sketch: 1, id: 36, value: 3 }]), /follows the expression r1/)
  assert.throws(() => planEdits(t, [{ type: 'dimension', sketch: 1, id: 35, value: -1 }]), /above 0/)
  assert.throws(() => planEdits(t, [{ type: 'feature', id: 15, value: 1 }]), /No feature 15/)
  assert.throws(() => planEdits(t, []), /No changes/)
})

test('the edits go to Banana Scan as its commands, the sketch handed back whole with the new value', async () => {
  const t = summarizeModel(brief, full, parameters)
  const sent = []
  const call = async (tool, args) => {
    sent.push([tool, args])
    if (tool === 'reverse_feature_list') return { json: structuredClone(full.features.find((f) => f.id === args.feature)) }
    return { json: {} }
  }
  const done = await applyEdits(call, planEdits(t, [{ type: 'parameter', id: 1, expression: '22' }, { type: 'feature', id: 8, value: 10 }, { type: 'dimension', sketch: 1, id: 35, value: 15 }]))
  assert.deepEqual(done, ['parameter height = 22 mm', 'Bore: diameter 10 mm', 'Sketch x: length of line 3 15 mm'])
  assert.deepEqual(sent[0], ['reverse_parameter_set', { parameter: 1, expression: '22' }])
  assert.deepEqual(sent[2], ['reverse_feature_update', { feature: 8, set: { radius: 5 } }])
  const sketchUpdate = sent[4]
  assert.equal(sketchUpdate[0], 'reverse_feature_update')
  assert.equal(sketchUpdate[1].set.sketch.constraints.find((c) => c.id === 35).value, 15)
  assert.equal(sketchUpdate[1].set.sketch.entities.length, 2)
})

test('a new run clears what the last one made, and keeps the input, the record, the log and transcripts', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const { clearRun } = await import('../src/pipeline.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-clear-'))
  const put = (p) => {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true })
    fs.writeFileSync(path.join(dir, p), 'x')
  }
  const kept = ['input/part.stl', 'job.json', 'log.jsonl', 'agent/transcript.jsonl']
  const cleared = ['out/part.step', 'out/part.stl', 'out/part_REPORT.md', 'out/part.bananascan', 'out/part_as-built.bananascan', 'out/part_model.png', 'result.json', 'model.json', 'review.json', 'scan-points.ply', 'deviation-scan.ply', 'deviation-reference.ply']
  for (const p of [...kept, ...cleared]) put(p)
  clearRun(dir)
  for (const p of kept) assert.ok(fs.existsSync(path.join(dir, p)), `${p} kept`)
  for (const p of cleared) assert.ok(!fs.existsSync(path.join(dir, p)), `${p} cleared`)
  assert.ok(fs.existsSync(path.join(dir, 'out')), 'out/ itself stays')
})

test('a rib, a thin wall, a shell with walls of its own and the rounds on faces have their numbers in the list, and take new ones (PARITY.md X18, X19, X22)', async () => {
  const list = [
    { id: 1, kind: 'rib', name: 'Rib', thickness: 2, draftDeg: 1.5, exprs: { thickness: 'web' } },
    { id: 2, kind: 'extrude', name: 'Wall', extent: { kind: 'distance', from: 0, to: 15 }, thin: { thickness: 2, side: 'left' } },
    { id: 3, kind: 'shell', name: 'Hollow', thickness: 2, walls: [{ faces: ['a'], thickness: 5 }, { faces: ['b'], thickness: 4 }], exprs: { 'walls.1.thickness': 'side' } },
    { id: 4, kind: 'fillet', name: 'Top', full: ['c'], radius: 1 },
    { id: 5, kind: 'fillet', name: 'Corner', between: [['a'], ['b']], radius: 3 },
  ]
  // As the engine's brief list has them: a rib's and a round between faces' are not in it.
  const values = { 2: 15, 3: 2, 4: 1 }
  const t = summarizeModel({ features: list.map(({ id, name, kind }) => ({ id, name, kind, status: 'ok', ...(values[id] ? { value: values[id], unit: 'mm' } : {}) })) }, { features: list }, {})
  const said = t.features.map((f) => [f.value, f.label, f.editable, ...(f.dimensions ?? []).map((d) => [d.id, d.label, d.value, d.unit, d.editable])])
  assert.deepEqual(said, [
    [2, 'thickness', false, ['draftDeg', 'draft angle', 1.5, '°', true]],
    [15, 'depth', true, ['thin.thickness', 'wall thickness', 2, 'mm', true]],
    [2, 'thickness', true, ['walls.0.thickness', 'thickness of wall 1', 5, 'mm', true], ['walls.1.thickness', 'thickness of wall 2', 4, 'mm', false]],
    // Its radius comes from the face's own width.
    [undefined, undefined, undefined],
    [3, 'radius', true],
  ])
  const sent = []
  const call = async (tool, args) => (tool === 'reverse_feature_list' ? { json: structuredClone(list.find((f) => f.id === args.feature)) } : (sent.push(args), { json: {} }))
  const edits = [{ type: 'dimension', sketch: 1, id: 'draftDeg', value: 0 }, { type: 'dimension', sketch: 2, id: 'thin.thickness', value: 3 }, { type: 'feature', id: 2, value: 12 }, { type: 'dimension', sketch: 3, id: 'walls.0.thickness', value: 6 }, { type: 'feature', id: 5, value: 4 }]
  assert.deepEqual(await applyEdits(call, planEdits(t, edits)), ['Wall: depth 12 mm', 'Corner: radius 4 mm', 'Rib: draft angle 0°', 'Wall: wall thickness 3 mm', 'Hollow: thickness of wall 1 6 mm'])
  assert.deepEqual(sent.slice(2), [
    { feature: 1, set: { draftDeg: 0 } },
    { feature: 2, set: { thin: { thickness: 3, side: 'left' } } },
    { feature: 3, set: { walls: [{ faces: ['a'], thickness: 6 }, { faces: ['b'], thickness: 4 }] } },
  ])
  assert.throws(() => planEdits(t, [{ type: 'dimension', sketch: 3, id: 'walls.1.thickness', value: 6 }]), /follows the expression side/)
  assert.throws(() => planEdits(t, [{ type: 'dimension', sketch: 2, id: 'thin.thickness', value: 0 }]), /wall thickness: a length above 0/)
  assert.throws(() => planEdits(t, [{ type: 'dimension', sketch: 1, id: 'draftDeg', value: 40 }]), /between 0 and 30°/)
  assert.throws(() => planEdits(t, [{ type: 'feature', id: 4, value: 2 }]), /No feature 4/)
  assert.throws(() => keySet(list[3], 2), /no number/)
})
