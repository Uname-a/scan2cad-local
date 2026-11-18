// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A stacked part's slabs made editable (AUDIT Q5): regions picked by a point
// inside each, extents between two levels, the levels as parameters.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { levelParameterPlan, regionPicks, slabExtent } from '../src/profile.js'
import { dimensionPart } from '../src/dimensions.js'

test('regions picked by a point inside each, a key where the listing gave none', () => {
  const regions = [
    { key: '1.2.3.4@0,0', inside: [1.5, -2] },
    { key: '5.6.7@9,9', inside: null },
    { key: '8.9.10', inside: [3, 'x'] },
  ]
  assert.deepEqual(regionPicks(regions, ['1.2.3.4@0,0', '5.6.7@9,9', '8.9.10', 'gone']), [{ at: [1.5, -2] }, '5.6.7@9,9', '8.9.10', 'gone'])
  assert.deepEqual(regionPicks(undefined, ['a']), ['a'])
})

test('a slab runs from its lower level to its upper, measured from its sketch plane either way the plane faces', () => {
  assert.deepEqual(slabExtent({ lo: 6.25, hi: 10.25, o: 8.25, sg: 1 }), { kind: 'distance', from: -2, to: 2 })
  assert.deepEqual(slabExtent({ lo: 6.25, hi: 10.25, o: 7, sg: 1 }), { kind: 'distance', from: -0.75, to: 3.25 })
  assert.deepEqual(slabExtent({ lo: 6.25, hi: 10.25, o: 7, sg: -1 }), { kind: 'distance', from: -3.25, to: 0.75 })
})

test('the levels as parameters: each slab follows the two it lies between, so two slabs meeting at a level still meet', () => {
  const levels = [0, 2.153, 10.2471, 15.35]
  const slabs = [
    { feature: 'Body z level 1', lo: 0, hi: 2.153, o: 1.0765, sg: 1 },
    { feature: 'Body z level 2', lo: 2.153, hi: 10.2471, o: 6.2, sg: -1 },
    { feature: 'Body z level 3', lo: 10.2471, hi: 15.35, o: -0.5, sg: 1 },
  ]
  const plan = levelParameterPlan({ axis: 'z', levels, slabs })
  assert.deepEqual(
    plan.parameters.map((p) => [p.name, p.expression]),
    [
      ['z_level_1', '0'],
      ['z_level_2', '2.15'],
      ['z_level_3', '10.25'],
      ['z_level_4', '15.35'],
    ],
  )
  assert.match(plan.parameters[0].comment, /low end along Z/)
  assert.match(plan.parameters[3].comment, /high end along Z/)
  assert.deepEqual(plan.updates[0], { feature: 'Body z level 1', set: { exprs: { 'extent.from': 'z_level_1 - 1.0765', 'extent.to': 'z_level_2 - 1.0765' } } })
  // A plane facing down the axis: the extent counted the other way.
  assert.deepEqual(plan.updates[1].set.exprs, { 'extent.from': '6.2 - z_level_3', 'extent.to': '6.2 - z_level_2' })
  // A plane below zero, bracketed.
  assert.deepEqual(plan.updates[2].set.exprs, { 'extent.from': 'z_level_3 - (-0.5)', 'extent.to': 'z_level_4 - (-0.5)' })
  // Slab 1's top and slab 2's bottom read one parameter.
  assert.match(plan.updates[0].set.exprs['extent.to'], /z_level_2/)
  assert.match(plan.updates[1].set.exprs['extent.to'], /z_level_2/)
  // A slab whose ends are not among the levels is left on its own numbers.
  assert.equal(levelParameterPlan({ axis: 'x', levels: [0, 5], slabs: [{ feature: 'B', lo: 0, hi: 4, o: 2, sg: 1 }] }).updates.length, 0)
})

test('the level plan goes in with the rest of the parameters, in one add and one update', async () => {
  const calls = []
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_feature_list') return { json: { sketch: { entities: [{ id: 1, kind: 'line', a: [0, 0], b: [10, 0] }], constraints: [], nextId: 2 } } }
    if (name === 'reverse_sketch_edit') return { json: { status: 'ok', solve: { ok: true } } }
    if (name === 'reverse_parameter_add') return { json: {} }
    if (name === 'reverse_feature_update') return { json: { updated: args.features.map((x) => ({ feature: x.feature, status: 'ok' })) } }
    return null
  }
  const also = [levelParameterPlan({ axis: 'z', levels: [0, 2, 5], slabs: [{ feature: 'Body z level 1', lo: 0, hi: 2, o: 1, sg: 1 }, { feature: 'Body z level 2', lo: 2, hi: 5, o: 3.5, sg: 1 }] })]
  const out = await dimensionPart({ tryCall, sketches: ['Sketch z level 1'], fillets: [{ feature: 'Round R1', radius: 1, edges: 4 }], also })
  assert.deepEqual(out.parameters, ['r_round', 'z_level_1', 'z_level_2', 'z_level_3'])
  assert.deepEqual(out.sketches, [{ sketch: 'Sketch z level 1', dimensions: 1 }])
  const update = calls.find(([n]) => n === 'reverse_feature_update')[1]
  assert.deepEqual(update.features.map((x) => x.feature), ['Round R1', 'Body z level 1', 'Body z level 2'])
})
