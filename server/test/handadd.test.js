// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A feature added by hand on the results page (model.js planEdits, type
// add): checked before the job is queued, named apart from the tree's, and
// built on the part's body — a round or chamfer on the edge picked, a hole
// into the flat face picked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addName, applyEdits, planEdits, planeFaceAt } from '../src/model.js'

const tree = { parameters: [], features: [{ id: 1, name: 'Round R1 (by hand)', kind: 'fillet' }] }

test('a feature added by hand: checked, and named apart from the tree', () => {
  const plan = planEdits(tree, [
    { type: 'add', kind: 'fillet', at: [1, 2, 3], size: 1 },
    { type: 'add', kind: 'hole', at: [0, 0, 5], size: 6.6 },
  ])
  assert.deepEqual(
    plan.adds.map((a) => a.name),
    ['Round R1 (by hand 2)', 'Hole Ø6.6 (by hand)'],
  )
  assert.equal(plan.adds[1].depth, null)
  assert.throws(() => planEdits(tree, [{ type: 'add', kind: 'boss', at: [0, 0, 0], size: 1 }]), /a round, a chamfer or a hole/)
  assert.throws(() => planEdits(tree, [{ type: 'add', kind: 'hole', size: 1 }]), /Pick where it goes/)
  assert.throws(() => planEdits(tree, [{ type: 'add', kind: 'chamfer', at: [0, 0, 0], size: 0 }]), /a size above 0/)
  assert.equal(addName({ features: [] }, 'chamfer', 0.5), 'Chamfer C0.5 (by hand)')
})

test('the flat face a point lies on: the one whose plane holds it, the nearest of several', () => {
  const faces = [
    { index: 0, kind: 'plane', normal: [0, 0, 1], centroid: [0, 0, 5] },
    { index: 3, kind: 'plane', normal: [0, 0, 2], centroid: [40, 0, 5] },
    { index: 4, kind: 'cylinder', centroid: [0, 0, 5] },
  ]
  assert.equal(planeFaceAt(faces, [38, 1, 5.02]), 3)
  assert.equal(planeFaceAt(faces, [0, 0, 6]), null)
})

test('built on the part: a chamfer by the edge near the point, a hole into its face; one that fails said and taken off', async () => {
  const calls = []
  const call = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: [{ index: 2, kind: 'plane', normal: [0, 0, 1], centroid: [0, 0, 5] }] }] } }
    if (name === 'reverse_feature_add') return { json: { status: args.feature.name.startsWith('Round') ? 'failed' : 'ok' } }
    return { json: {} }
  }
  const done = await applyEdits(call, planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'chamfer', at: [1, 0, 5], size: 0.5 }, { type: 'add', kind: 'hole', at: [3, 3, 5], size: 6, depth: 4 }]))
  assert.deepEqual(done, ['added Chamfer C0.5 (by hand)', 'added Hole Ø6 (by hand), 4 mm deep'])
  const adds = calls.filter(([n]) => n === 'reverse_feature_add').map(([, a]) => a.feature)
  assert.deepEqual(adds[0], { kind: 'chamfer', name: 'Chamfer C0.5 (by hand)', body: 'Part', edges: [{ through: { at: [1, 0, 5], within: 1 } }], distance: 0.5 })
  assert.deepEqual(adds[1], { kind: 'hole', name: 'Hole Ø6 (by hand)', body: 'Part', axis: { kind: 'point', face: 2, at: [3, 3, 5] }, radius: 3, depth: 4 })
  await assert.rejects(applyEdits(call, planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'fillet', at: [0, 0, 0], size: 1 }])), /Round R1 \(by hand\) could not be built there/)
  assert.ok(calls.some(([n, a]) => n === 'reverse_feature_remove' && a.feature === 'Round R1 (by hand)'))
})
