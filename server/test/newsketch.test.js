// SPDX-License-Identifier: AGPL-3.0-only
// A sketch on a new plane, drawn by hand (newsketch.js, ROADMAP C4): checked, made the same each time, taken off again where it cannot be built.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdits, planEdits } from '../src/model.js'
import { checkPlane, enginePlane, makeNewSketch } from '../src/newsketch.js'

const tree = { parameters: [], features: [{ id: 1, name: 'Boss (by hand)', kind: 'extrude' }] }
const circle = [{ add: { entities: [{ kind: 'circle', c: [0, 0], r: 4 }] } }]
const top = { normal: [0, 0, 1], point: [3, 4, 6] }
const edit = (over = {}) => ({ type: 'newsketch', plane: top, ops: circle, extrude: { op: 'join', depth: 5 }, ...over })

/** An engine that says yes; fail: the kind it refuses; fits: whether the scan gives an outline. */
function engine({ fail = null, fits = true } = {}) {
  const [calls, added] = [[], []]
  const call = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1 }] } }
    if (name === 'section_cut') return { json: { section: { id: 7 } } }
    if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 6], basisU: [1, 0, 0], basisV: [0, 1, 0] } }
    if (name === 'reverse_feature_add') {
      if (args.feature.sketch?.fit && !fits) throw new Error('failed: no chain')
      if (args.feature.kind === fail) return { json: { status: 'failed', failed: [{ message: 'it meets nothing' }] } }
      added.push(args.feature)
      return { json: { id: 40 + added.length, status: 'ok' } }
    }
    return { json: {} }
  }
  return { call, calls, added }
}

test('checked: its plane, its steps, what is made of it; named apart from the tree', () => {
  const plan = planEdits(tree, [edit(), edit({ extrude: { op: 'cut', depth: 2 } })])
  assert.deepEqual(plan.adds.map((a) => [a.sketch, a.name]), [['Sketch (by hand)', 'Boss (by hand 2)'], ['Sketch (by hand 2)', 'Cut (by hand)']])
  for (const [bad, why] of [[{ plane: null }, /its plane/], [{ plane: { normal: [0, 0, 0], point: [0, 0, 0] } }, /its plane/], [{ ops: [] }, /Draw something/], [{ ops: [{ nonsense: 1 }] }, /Step 1/], [{ extrude: { op: 'join', depth: 0 } }, /how far/], [{ extrude: { op: 'melt', depth: 1 } }, /adds or cuts/]]) assert.throws(() => planEdits(tree, [edit(bad)]), why)
  assert.ok(planEdits(tree, [edit({ ops: [], plane: { ...top, scan: true } })]), 'the scan’s outline as it is')
})

test('a face a hair off square is on the axis’ own plane; a slanted one on its own', () => {
  assert.deepEqual(enginePlane(checkPlane({ normal: [0.002, 0, -1], point: [1, 2, 3] })), { plane: { kind: 'world', axis: 'z', offset: 3 }, way: -1, axis: 2 })
  assert.equal(enginePlane(checkPlane({ normal: [0, 0.5, 0.866], point: [1, 2, 3] })).plane.kind, 'oriented')
})

test('made: two construction lines to draw on, the steps played, added away from the part or cut into it', async () => {
  const e = engine()
  const done = await applyEdits(e.call, planEdits(tree, [edit()]))
  assert.deepEqual(done, ['added Boss (by hand 2), 5 mm (1 drawn)'])
  const [sketch, boss] = e.added
  assert.deepEqual([sketch.plane, sketch.sketch.entities.map((x) => x.construction), sketch.sketch.entities[0].a], [{ kind: 'world', axis: 'z', offset: 6 }, [true, true], [-7, 4]])
  assert.ok(e.calls.some(([n, a]) => n === 'bananascan_batch' && a.calls.every((c) => c.tool === 'reverse_sketch_edit' && c.arguments.sketch === 41)))
  assert.deepEqual([boss.op, boss.target, boss.extent], ['join', 'Part', { kind: 'distance', from: -0.3, to: 5 }])
  // Cut, and from a face looking down: the other way each.
  const extent = async (over) => {
    const x = engine()
    await applyEdits(x.call, planEdits(tree, [edit(over)]))
    return [x.added[1].extent.from, x.added[1].extent.to]
  }
  assert.deepEqual(await extent({ extrude: { op: 'cut', depth: 2 } }), [-2, 0.3])
  assert.deepEqual(await extent({ plane: { normal: [0, 0, -1], point: [0, 0, 0] } }), [-5, 0.3])
})

test('from the scan’s outline there, read a little into the part; without one, drawn from nothing', async () => {
  const e = engine()
  assert.equal((await makeNewSketch(e.call, checkPlane({ ...top, scan: true }), 'S')).id, 41)
  const cut = e.calls.find(([n]) => n === 'section_cut')[1]
  assert.deepEqual([cut.across, cut.offset, e.added[0].plane], ['xy', 5.6, { kind: 'section', id: 7, offset: 0.4 }])
  const none = engine({ fits: false })
  await makeNewSketch(none.call, checkPlane({ ...top, scan: true }), 'S')
  assert.equal(none.added[0].sketch.entities.length, 2)
})

test('what cannot be built is taken off again, and said', async () => {
  const e = engine({ fail: 'extrude' })
  await assert.rejects(applyEdits(e.call, planEdits(tree, [edit()])), /Boss \(by hand 2\) could not be built: it meets nothing/)
  assert.deepEqual(e.calls.filter(([n]) => n === 'reverse_feature_remove').map(([, a]) => a.feature), ['Boss (by hand 2)', 'Sketch (by hand)'])
})
