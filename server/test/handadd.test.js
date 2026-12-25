// SPDX-License-Identifier: AGPL-3.0-only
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

// "Make a feature here": off one of the scan's faces (facefeature.js, ROADMAP A1).
const bore = { kind: 'cylinder', side: 'bore', axis: [0, 0, 1], centre: [10, 5, 3], radius: 3, box: { min: [7, 2, 0.2], max: [13, 8, 5.8] } }

test('a face made a feature: a bore cut through the part, a boss joined at its foot, a flat face a cut', async () => {
  const asked = []
  const call = async (name, args) => {
    asked.push([name, args])
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ bounds: { min: [-40, -25, 0], max: [40, 25, 6] } }] } }
    if (name === 'reverse_body_probe') return { json: { points: args.points.map((p) => ({ side: p[2] < 6 ? 'inside' : 'outside' })) } }
    return { json: { status: 'ok' } }
  }
  const boss = { ...bore, side: 'boss', box: { min: [7, 2, 6.1], max: [13, 8, 14] } }
  const flat = { kind: 'plane', normal: [0, 0, 2], point: [0, 0, 5] }
  const plan = planEdits({ parameters: [], features: [{ id: 1, name: 'Bore Ø6', kind: 'extrude' }] }, [bore, boss, flat].map((face) => ({ type: 'add', kind: 'face', face })))
  assert.deepEqual(plan.adds.map((a) => a.name), ['Bore Ø6 (2)', 'Boss Ø6', 'Cut by a face'])
  assert.deepEqual(await applyEdits(call, plan), ['added Bore Ø6 (2)', 'added Boss Ø6', 'added Cut by a face'])
  const made = asked.filter(([n]) => n === 'reverse_feature_add').map(([, a]) => a.feature)
  // Through: its wall stops 0.2 mm short of either face, and it is cut past both.
  assert.deepEqual([made[1].op, made[1].target, made[1].extent.total], ['cut', 'Part', 8])
  assert.deepEqual([made[0].plane.point, made[0].sketch.shapes[0].radius], [[10, 5, 3], 3])
  // Its foot half a millimetre into the part, its top where the scan has it.
  assert.deepEqual([made[3].op, made[3].extent.total, made[2].plane.point], ['join', 8.4, [10, 5, 9.8]])
  assert.deepEqual([made[4].kind, made[4].keep, made[4].plane.normal], ['cutPlane', -1, [0, 0, 1]])
})

test('a face that will not build leaves nothing behind; one with no place is refused', async () => {
  const removed = []
  const call = async (name, args) => {
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_feature_remove') return (removed.push(args.feature), { json: {} })
    if (name === 'reverse_feature_add') return { json: { status: args.feature.kind === 'extrude' ? 'failed' : 'ok', error: 'no' } }
    return { json: {} }
  }
  const one = (face) => planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'face', face }])
  await assert.rejects(applyEdits(call, one(bore)), /Bore Ø6 could not be built there: no/)
  assert.deepEqual(removed, ['Bore Ø6', 'Bore Ø6 circle'])
  for (const f of [null, { kind: 'cone' }, { ...bore, radius: 0 }, { ...bore, box: null }, { kind: 'plane', normal: [0, 0, 0], point: [0, 0, 0] }]) assert.throws(() => one(f), /flat or a round face|flat face|round face|cone/)
})

test('a bore that opens on a face lower than the part’s outside is cut on past it; one that ends in the part keeps its depth', async () => {
  // A flange 6 thick under a boss 20 high beside the bore: the part's own box does not say where the bore opens.
  const made = []
  const call = (floor) => async (name, args) => {
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ bounds: { min: [-40, -25, 0], max: [40, 25, 20] } }] } }
    if (name === 'reverse_body_probe') return { json: { points: args.points.map((p) => ({ side: p[2] > floor && p[2] < 6 ? 'inside' : 'outside' })) } }
    if (name === 'reverse_feature_add') made.push(args.feature)
    return { json: { status: 'ok' } }
  }
  const add = (face) => planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'face', face }])
  await applyEdits(call(0), add(bore))
  // From 0.2 to 5.8 in the scan: 1 mm past the part's foot, and as far past its wall's end on the flange.
  assert.deepEqual([made[1].extent.total, made[0].plane.point], [7.8, [10, 5, 2.9]])
  made.length = 0
  await applyEdits(call(0), add({ ...bore, box: { min: [7, 2, 3], max: [13, 8, 5.8] } }))
  assert.deepEqual([made[1].extent.total, made[0].plane.point[2]], [3.8, 4.9])
  // A floor 0.4 mm thick is one: not cut through. And over a shelf 0.6 mm behind, no further than is clear.
  made.length = 0
  const thin = { ...bore, box: { min: [7, 2, 1.4], max: [13, 8, 5.8] } }
  await applyEdits(call(1), add(thin))
  assert.deepEqual([made[1].extent.total, made[0].plane.point[2]], [5.4, 4.1])
  made.length = 0
  const shelf = async (name, args) => (name === 'reverse_body_probe' ? { json: { points: args.points.map(([, , z]) => ({ side: (z > 1.4 && z < 6) || z < 0.8 ? 'inside' : 'outside' })) } } : call(0)(name, args))
  await applyEdits(shelf, add(thin))
  assert.deepEqual([made[1].extent.total, made[0].plane.point[2]], [5.9, 3.85])
})

const cone = { kind: 'cone', side: 'bore', axis: [0, 0, -1], centre: [20, 10, 5], radius: 2, halfAngle: 45, box: { min: [17, 7, 4], max: [23, 13, 5.9] } }

test('a cone and a sphere turned about their own axis: cut where hollow, joined where not', async () => {
  const made = []
  const call = async (name, args) => {
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ bounds: { min: [-40, -25, 0], max: [40, 25, 6] } }] } }
    if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 0, 1] } }
    if (name === 'reverse_feature_add') return (made.push(args.feature), { json: { status: 'ok' } })
    return { json: {} }
  }
  const faces = [cone, { kind: 'sphere', side: 'boss', centre: [1, 2, 3], radius: 4 }]
  const plan = planEdits({ parameters: [], features: [] }, faces.map((face) => ({ type: 'add', kind: 'face', face })))
  assert.deepEqual(plan.adds.map((a) => a.name), ['Conical hole 90°', 'Sphere R4'])
  await applyEdits(call, plan)
  assert.deepEqual(made.map((f) => [f.kind, f.op]), [['sketch', undefined], ['revolve', 'cut'], ['sketch', undefined], ['revolve', 'join']])
  // The cone's wide mouth a millimetre past the part's top, its axis the sketch's own construction line.
  const profile = made[0].sketch.entities
  assert.deepEqual([profile[0].construction, made[1].axis], [true, { kind: 'sketchLine', entity: 1 }])
  assert.equal(Math.max(...profile.slice(1).flatMap((e) => [e.a[1], e.b[1]])), 7)
  // Half the sphere: a diameter and the arc from one end of it to the other.
  const half = made[2].sketch.entities
  assert.deepEqual([half[1].kind, half[2].kind, half[2].r], ['line', 'arc', 4])
  assert.ok(Math.abs(half[2].sweep - Math.PI) < 1e-6)
})

test('a boss joined over the part’s holes leaves them as they were: each drilled again where it filled it', async () => {
  const made = []
  const call = async (name, args) => {
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe' && args.where?.kind === 'cylinder')
      return {
        json: {
          bodies: [
            {
              faceList: [
                { kind: 'cylinder', side: 'bore', axis: [0, 0, 1], center: [20, 0, 4], radius: 3.3, length: 8 },
                { kind: 'cylinder', side: 'bore', axis: [0, 0, 1], center: [45, 0, 4], radius: 3.3, length: 8 },
                { kind: 'cylinder', side: 'bore', axis: [1, 0, 0], center: [0, 0, 4], radius: 1, length: 8 },
                { kind: 'cylinder', side: 'boss', axis: [0, 0, 1], center: [0, 0, 4], radius: 15, length: 8 },
              ],
            },
          ],
        },
      }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ bounds: { min: [-40, -40, 0], max: [40, 40, 8] } }] } }
    if (name === 'reverse_body_probe') return { json: { points: args.points.map((p) => ({ side: p[2] < 8 ? 'inside' : 'outside' })) } }
    if (name === 'reverse_feature_add') return (made.push(args.feature), { json: { status: 'ok' } })
    return { json: {} }
  }
  const boss = { kind: 'cylinder', side: 'boss', axis: [0, 0, 1], centre: [0, 0, 0], radius: 30, box: { min: [-30, -30, 2], max: [30, 30, 12] } }
  await applyEdits(call, planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'face', face: boss }]))
  // The one hole inside its circle and along its axis, from where the boss starts to where the hole ends.
  assert.deepEqual(made.map((f) => [f.kind, f.op]), [['sketch', undefined], ['extrude', 'join'], ['sketch', undefined], ['extrude', 'cut']])
  assert.deepEqual([made[2].sketch.shapes[0].center, made[2].sketch.shapes[0].radius, made[3].extent.total], [[20, 0, 4.75], 3.3, 6.52])
})

test('a freeform surface made a feature: a surface fitted through the scan on it, the part cut to it within its outline', async () => {
  const made = []
  const call = async (name, args) => {
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ bounds: { min: [-30, -20, 0], max: [30, 20, 20] } }] } }
    if (name === 'reverse_feature_add') return (made.push(args.feature), { json: { status: 'ok' } })
    return { json: {} }
  }
  const dome = { kind: 'freeform', normal: [0, 0, 2], box: { min: [-10, -8, 17], max: [12, 9, 19] } }
  const plan = planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'face', face: dome }])
  assert.deepEqual(plan.adds.map((a) => a.name), ['Cut to a surface'])
  assert.deepEqual(await applyEdits(call, plan), ['added Cut to a surface'])
  const [surface, slab, outline, prism, trimmed, cut] = made
  assert.equal(surface.kind, 'surface')
  assert.equal(surface.name, 'Cut to a surface surface')
  // Its points read a little round its box, facing its way; the strays left out.
  assert.deepEqual(surface.region, { box: { min: [-10.5, -8.5, 16.5], max: [12.5, 9.5, 19.5] }, normal: { dir: [0, 0, 1], withinDeg: 70 } })
  assert.equal(surface.fit.robust, true)
  // Not a split, which takes the kernel minutes on a part of many faces: the surface thickened outward as deep as its box and 2 mm more ...
  assert.deepEqual(slab, { kind: 'thicken', name: 'Cut to a surface slab', sheet: 'Cut to a surface surface', thickness: 5, side: 'out', op: 'new' })
  // ... trimmed to a prism over its box grown by 1 mm, standing along Z through the slab's depth ...
  assert.deepEqual([outline.plane, outline.sketch.shapes[0].from, outline.sketch.shapes[0].to], [{ kind: 'world', axis: 'z', offset: 11.5 }, [-11.5, -9.5, 11.5], [13.5, 10.5, 11.5]])
  assert.deepEqual([prism.op, prism.extent], ['new', { kind: 'distance', from: 0, to: 13 }])
  assert.deepEqual([trimmed.op, trimmed.body, trimmed.tool], ['intersect', 'Cut to a surface slab', 'Cut to a surface prism'])
  // ... and what is left cut from the part.
  assert.deepEqual(cut, { kind: 'boolean', name: 'Cut to a surface', op: 'cut', body: 'Part', tool: 'Cut to a surface slab' })
  // One with no box, or no way it faces, is refused.
  for (const f of [{ ...dome, box: null }, { ...dome, normal: [0, 0, 0] }, { ...dome, box: { min: [0, 0, 0], max: [0.1, 0.1, 0.1] } }]) assert.throws(() => planEdits({ parameters: [], features: [] }, [{ type: 'add', kind: 'face', face: f }]), /freeform surface has no place/)
})
