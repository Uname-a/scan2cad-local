// SPDX-License-Identifier: AGPL-3.0-only
// Studio's History (PARITY.md X32): groups, what is made on what, features
// copied to another face, and changes that wait to be built once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { added, afterMove, dropAfter, grouped, tidied } from '../public/studio/groups.js'
import { carriedSketch, copyFeatures, familyOf, goesOver, motionTo, nameFor, onSheet, takenFrom, withChildren } from '../public/studio/featurecopy.js'
import { readGroups, refusedOf, togetherArgs, writeGroups } from '../src/studiogroups.js'

const close = (a, b, by = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) < by) || assert.deepEqual(a, b)

test('a group is features that stand together: it shrinks, grows and goes with what is moved', () => {
  const order = [1, 2, 3, 4, 5, 6]
  assert.equal(grouped([], [2, 4], 'A', order), null)
  const [g] = grouped([], [3, 2, 4], 'A', order)
  assert.deepEqual(g.features, [2, 3, 4])
  assert.equal(dropAfter(order, [6], 3, true), 3)
  assert.equal(dropAfter(order, [6], 1, false), null)
  assert.equal(dropAfter(order, [3], 3, true), undefined)
  assert.equal(dropAfter(order, [3], 2, true), undefined, 'where it stands already')
  assert.deepEqual(afterMove([g], [6], [1, 2, 3, 6, 4, 5])[0].features, [2, 3, 6, 4])
  assert.deepEqual(afterMove([g], [3], [1, 2, 4, 5, 6, 3])[0].features, [2, 4])
  assert.deepEqual(afterMove([g], [2, 3, 4], [1, 5, 6, 2, 3, 4])[0].features, [2, 3, 4])
  assert.deepEqual(tidied([g], [2, 1, 3]), [], 'one left alone is no group')
})

test('groups are kept beside the part, and none leaves no file', (ctx) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'groups-'))
  ctx.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.deepEqual(readGroups(dir), [])
  writeGroups(dir, [{ id: 1, name: 'Holes', features: [4, 5], folded: true, more: 1 }])
  assert.deepEqual(readGroups(dir), [{ id: 1, name: 'Holes', features: [4, 5], folded: true }])
  writeGroups(dir, [])
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.throws(() => writeGroups(dir, [{ id: 1, name: 'x', features: ['a'] }]), /groups are/)
})

test('changes that wait: one feature’s are one, the last value counts, and only such go together', () => {
  let list = added([], { tool: 'reverse_feature_update', args: { feature: 3, set: { radius: 2 } } })
  list = added(list, { tool: 'reverse_feature_update', args: { feature: 3, set: { chain: false } } })
  assert.deepEqual(list[0].args.set, { radius: 2, chain: false })
  list = added(added(list, { tool: 'reverse_parameter_set', args: { parameter: 1, expression: '5' } }), { tool: 'reverse_parameter_set', args: { parameter: 1, expression: '6' } })
  assert.equal(list.length, 2)
  const off = added(list, { tool: 'reverse_feature_suppress', args: { features: [4], on: true } })
  assert.equal(added(off, { tool: 'reverse_feature_suppress', args: { features: [4], on: false } }).length, 2)
  const check = (_, args) => ({ args })
  assert.deepEqual(togetherArgs(list, check).build, 'end')
  assert.throws(() => togetherArgs([{ tool: 'reverse_feature_add', args: {} }], check), /cannot wait/)
  assert.throws(() => togetherArgs([], check), /Give the changes/)
  assert.throws(() => togetherArgs(list, () => ({ refused: 'No.' })), /No\./)
  assert.equal(refusedOf({ results: [{ ok: true }] }), null)
  assert.deepEqual(refusedOf({ failed: { index: 1, error: { message: 'Too large.' } }, results: [{ ok: false, undone: true }, { ok: false }] }), { index: 1, error: 'Too large.' })
})

const top = { origin: [0, 0, 10], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
const foot = { origin: [0, 0, 0], normal: [0, 0, -1], basisU: [1, 0, 0], basisV: [0, -1, 0] }
const side = { origin: [30, 0, 5], normal: [1, 0, 0], basisU: [0, 1, 0], basisV: [0, 0, 1] }
const face = { kind: 'plane', centroid: [0, 0, 10], dir: [0, 0, 1], area: 2827, origin: 2 }
const SKETCH = {
  id: 3, kind: 'sketch', name: 'Pocket sketch', plane: { kind: 'bodyFace', body: 2, face, frame: top }, frame: top,
  sketch: {
    entities: [{ kind: 'circle', c: [0, 0], r: 30, projected: true, source: {}, id: 1 }, { kind: 'line', a: [14, -5], b: [22, -5], id: 2 }, { kind: 'line', a: [22, -5], b: [22, 5], id: 3 }, { kind: 'arc', c: [18, 5], r: 4, start: 0, sweep: Math.PI, id: 4 }, { kind: 'line', a: [14, 5], b: [14, -5], id: 5 }],
    constraints: [{ kind: 'horizontal', entity: 2, inferred: true, id: 9 }, { kind: 'vertical', entity: 3, id: 10 }, { kind: 'coincident', p: { entity: 3, at: 'b' }, q: { entity: 4, at: 'a' }, id: 11 }, { kind: 'distance', p: { entity: 2, at: 'a' }, q: { datum: 'yz' }, value: 14, id: 12 }, { kind: 'concentric', a: 1, b: 4, id: 13 }, { kind: 'length', entity: 2, value: 8, id: 14 }],
  },
  regions: [{ key: '2.3.4.5@18,0', inside: [18, 0] }],
}
const CUT = { id: 4, kind: 'extrude', name: 'Pocket', sketchId: 3, regions: ['2.3.4.5@18,0'], extent: { kind: 'distance', from: 0, to: -4 }, draftDeg: 0, op: 'cut', visible: true, result: { status: 'ok' } }
const ROUND = { id: 5, kind: 'fillet', name: 'Pocket round', body: 2, edges: [{ kind: 'line', mid: [14, -5, 8], dir: [0, 0, 1], length: 4, faces: [{ kind: 'plane', dir: [0, 1, 0] }, { kind: 'plane', dir: [1, 0, 0] }], origin: 4 }], radius: 1, chain: true }
const HOLE = { id: 6, kind: 'hole', name: 'Hole', body: 2, axis: { kind: 'point', face: { kind: 'plane', centroid: [18, 0, 6], dir: [0, 0, 1], area: 79, origin: 4 }, at: [18, 0, 6] }, radius: 1.5, depth: null }
const ROWS = [{ id: 1, kind: 'sketch', name: 'O' }, { id: 2, kind: 'extrude', name: 'Disc', uses: [1] }, { id: 3, kind: 'sketch', name: 'Pocket sketch' }, { id: 4, kind: 'extrude', name: 'Pocket', uses: [3] }, { id: 5, kind: 'fillet', name: 'Pocket round', uses: [2] }, { id: 6, kind: 'hole', name: 'Hole', uses: [2] }]
const FULLS = [SKETCH, CUT, ROUND, HOLE]

test('what a feature is made on is read off the faces and edges it takes, not off its body alone', () => {
  const family = familyOf(ROWS, new Map(FULLS.map((f) => [f.id, f])))
  assert.deepEqual(family.get(5).on.sort(), [2, 4])
  assert.deepEqual(family.get(4).under, [5, 6])
  assert.deepEqual(withChildren([3], ROWS, family), [3, 4, 5, 6])
  assert.equal(nameFor('Pocket', new Set(['Pocket 2'])), 'Pocket 3')
})

test('a sketch laid on another plane keeps its shape and what holds it but the part', () => {
  const m = motionTo(top, foot, { from: [18, 0], to: [-5, 7, 0] })
  const s = onSheet(m, top, foot)
  assert.equal(s.way, 1)
  close([...s.of([18, 0]), s.lift], [-5, -7, 0])
  const over = onSheet(motionTo(top, foot, { over: true }), top, foot)
  assert.equal(over.way, -1)
  const got = carriedSketch(SKETCH.sketch, over)
  assert.deepEqual(got.pieces.map((e) => e.id), [2, 3, 4, 5])
  assert.equal(got.left, 2, 'the distance to a plane of the part, and what held it to the part’s own edge')
  assert.deepEqual(got.constraints.find((c) => c.id === 11).q, { entity: 4, at: 'b' }, 'an arc mirrored runs the other way')
  assert.equal(got.constraints.find((c) => c.id === 9).inferred, undefined)
  const askew = carriedSketch(SKETCH.sketch, onSheet(motionTo(top, side, { deg: 30 }), top, side))
  assert.deepEqual(askew.constraints.find((c) => c.id === 10), { id: 10, kind: 'perpendicular', a: 2, b: 3 })
  const quarter = carriedSketch(SKETCH.sketch, onSheet(motionTo(top, top, { deg: 90 }), top, top))
  assert.equal(quarter.constraints.find((c) => c.id === 9).kind, 'vertical')
})

test('a pocket’s sketch, cut, round and hole copied to a second face: each names the copies before it', async () => {
  const sent = []
  const call = async (tool, { feature, plane }) => {
    if (tool === 'reverse_plane_describe') return { ok: true, json: plane }
    sent.push(feature)
    return { ok: true, json: { feature: { id: 10 + sent.length }, result: { status: 'ok' } } }
  }
  const to = { body: 2, face: { kind: 'plane', centroid: [0, 0, 0], dir: [0, 0, -1], area: 2827, origin: 2 }, frame: foot, at: [0, 0, 0] }
  const r = await copyFeatures(FULLS, to, { call, names: new Set(ROWS.map((f) => f.name)) })
  assert.deepEqual(r, { ids: [11, 12, 13, 14], left: 2 })
  const [sketch, cut, round, hole] = sent
  assert.deepEqual([sketch.name, cut.name, round.name, hole.name], ['Pocket sketch 2', 'Pocket 2', 'Pocket round 2', 'Hole 2'])
  assert.deepEqual(sketch.plane, { kind: 'bodyFace', body: 2, face: to.face })
  assert.equal(cut.sketchId, 11)
  assert.deepEqual(cut.extent, { kind: 'distance', from: 0, to: -4 })
  close(cut.regions[0].at, [0, -2.0])
  assert.equal(cut.result, undefined)
  close(round.edges[0].mid, [-4, 7, 2])
  assert.equal(round.edges[0].origin, 12)
  close(round.edges[0].dir, [0, 0, 1])
  close(hole.axis.face.centroid, [0, 2, 4])
  assert.equal(hole.depth, null)
  await assert.rejects(copyFeatures([CUT], to, { call }), /goes by a sketch/)
  await assert.rejects(copyFeatures([SKETCH, { ...CUT, kind: 'revolve', name: 'Turned', axis: { kind: 'world', axis: 'z' } }], to, { call }), /axis of the part/)
  assert.equal(goesOver([SKETCH, CUT]), false)
  assert.equal(goesOver([{ ...CUT, extent: { kind: 'distance', from: 0, to: 4 } }]), true)
  assert.equal(takenFrom([HOLE]).body, 2)
})
