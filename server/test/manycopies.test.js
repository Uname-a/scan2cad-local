// SPDX-License-Identifier: AGPL-3.0-only
// More copies than the engine can hold are refused before it is asked, whichever way the number comes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOST, tooMany } from '../public/copies.js'
import { valuesOf, worksOutTo } from '../public/formula.js'
import { parametersRefused, toolRefused } from '../src/manycopies.js'
import { planEdits, readModel } from '../src/model.js'

test('a formula comes to what the engine makes of it; what is none comes to nothing', () => {
  const of = (text, values = {}) => worksOutTo(text, (name) => values[name])
  assert.deepEqual(
    ['12', ' 2 + 3*4', '2^3^2', '-2^2', '(1+2)*-3', '(1/2) * 1 in', '10 cm', 'pi rad', 'sin(30)', 'round(7/2)', 'max(1, 2, 3)', '1e3', '.5', '3 × 4 ÷ 2', '90°', '10 − 1'].map((x) => Math.round(of(x) * 1e6) / 1e6),
    [12, 14, 512, -4, -9, 12.7, 100, 180, 0.5, 4, 3, 1000, 0.5, 6, 90, 9],
  )
  assert.equal(of('rows * 25 + 1', { rows: 4 }), 101)
  for (const x of ['', '2 +', '(2', '2)', 'two', 'nofunction(2)', '1/0', '2,5', '3 3', 'constructor', '('.repeat(5000)]) assert.ok(Number.isNaN(of(x)), x)
})

test('parameters are read through each other, and one that reads itself has no value', () => {
  const v = valuesOf([{ name: 'a', expression: 'b * 2' }, { name: 'b', expression: '30' }, { name: 'c', expression: 'c + 1' }, { name: 'd', expression: 'beyond(1)', value: 7 }])
  assert.deepEqual([v('a'), v('b'), v('d')], [60, 30, 7])
  assert.ok(Number.isNaN(v('c')) && Number.isNaN(v('none')))
})

// A plate of 43 faces, and a row of it by a parameter.
const row = (more = {}) => ({ id: 70, name: 'Row', kind: 'pattern', status: 'ok', pattern: { body: 64, count: 3, exprs: { count: 'n' } }, ...more })
const tree = (features = [row()], bodies = [{ id: 64, name: 'Plate', faces: 43 }, { id: 70.1, name: 'Plate 2', faces: 43 }]) => ({
  features: [{ id: 64, name: 'Plate', kind: 'extrude', status: 'ok' }, ...features],
  parameters: [{ id: 1, name: 'n', expression: 'rows * 3', value: 3 }, { id: 2, name: 'rows', expression: '1', value: 1 }, { id: 3, name: 'wide', expression: '20 mm', value: 20 }],
  bodies,
})

test('a parameter a pattern reads is refused where the copies are too many, with the words Studio’s box has', () => {
  assert.equal(parametersRefused(tree(), [{ id: 1, expression: '200' }]), null)
  assert.equal(parametersRefused(tree(), [{ id: 1, expression: '5000' }]), `Row: ${tooMany(5000, 43)}`)
  assert.match(tooMany(5000, 43), /^That makes 5000 copies\. .* 230 copies of this body at most\.$/)
  // Through a formula, and through another parameter's.
  assert.match(parametersRefused(tree(), [{ id: 1, expression: '10^3 + rows' }]), /That makes 1001 copies/)
  assert.match(parametersRefused(tree(), [{ id: 2, expression: '5000/3' }]), /That makes 5000 copies/)
  // Two changed at once count together; one no pattern reads counts for nothing.
  assert.equal(parametersRefused(tree(), [{ id: 2, expression: '5000' }, { id: 1, expression: '4' }]), null)
  assert.equal(parametersRefused(tree(), [{ id: 3, expression: '90000 mm' }]), null)
  // What comes to nothing is left to the engine to refuse.
  assert.equal(parametersRefused(tree(), [{ id: 1, expression: 'rowz * 9000' }]), null)
  assert.equal(parametersRefused({ features: [], parameters: [] }, [{ id: 1, expression: '9000' }]), null)
})

test('copies that touch count in the faces of their body, a pattern on a pattern with both, one left out as if it were in', () => {
  const fused = (n) => tree([row({ pattern: { body: 64, count: 60, exprs: { count: 'n' } } })], [{ id: 64, name: 'Plate', faces: 60 * n }])
  assert.equal(parametersRefused(fused(43), [{ id: 1, expression: '200' }]), null)
  assert.match(parametersRefused(fused(43), [{ id: 1, expression: '240' }]), /230 copies/)
  const two = tree([row({ pattern: { body: 64, count: 10, exprs: { count: 'n' } } }), row({ id: 71, name: 'Rows', pattern: { body: 64, count: 10 } })], [{ id: 64, name: 'Plate', faces: 600 }])
  assert.equal(parametersRefused(two, [{ id: 1, expression: '100' }]), null)
  assert.match(parametersRefused(two, [{ id: 1, expression: '200' }]), /^Row: That makes 200 copies\. .* 160 copies/)
  assert.match(parametersRefused(tree([row({ status: 'suppressed' })], [{ id: 64, name: 'Plate', faces: 43 }]), [{ id: 1, expression: '5000' }]), /5000/)
  // More already, as an AI model made it: fewer may be asked for, though still many.
  const mad = tree([row({ pattern: { body: 64, count: 900, exprs: { count: 'n' } } })])
  assert.equal(parametersRefused(mad, [{ id: 1, expression: '500' }]), null)
  assert.match(parametersRefused(mad, [{ id: 1, expression: '901' }]), /901/)
})

test('a change under Features is refused with the rest that is wrong, before it is queued', () => {
  assert.throws(() => planEdits(tree(), [{ type: 'parameter', id: 1, expression: '100000' }]), /^Error: Row: That makes 100,000 copies\./)
  assert.equal(planEdits(tree(), [{ type: 'parameter', id: 1, expression: '4' }]).params.length, 1)
  // A tree saved before patterns were kept in it says nothing: the one read as the change is made does.
  assert.equal(planEdits(tree([row({ pattern: undefined })]), [{ type: 'parameter', id: 1, expression: '100000' }]).params.length, 1)
})

test('the tree read from the engine holds what a pattern makes, and the faces of the bodies only then', async () => {
  const asked = []
  const call = (features) => async (tool, args) => {
    asked.push(tool)
    if (tool === 'reverse_parameter_list') return { json: { parameters: [] } }
    if (tool === 'session_state') return { json: { plugins: { reverse: { bodies: [{ id: 64, name: 'Plate', faces: 43, closed: true }] } } } }
    return { json: { features: args.detail === 'brief' ? features.map(({ id, name, kind }) => ({ id, name, kind, status: 'ok' })) : features } }
  }
  const got = await readModel(call([{ id: 70, name: 'Row', kind: 'pattern', body: 64, mode: 'linear', axis: 'x', count: 3, step: 9, axis2: 'y', count2: 2, step2: 9, exprs: { count: 'n' } }]))
  assert.deepEqual(got.features[0].pattern, { body: 64, count: 3, count2: 2, exprs: { count: 'n' } })
  assert.deepEqual(got.bodies, [{ id: 64, name: 'Plate', faces: 43 }])
  asked.length = 0
  assert.equal((await readModel(call([{ id: 1, name: 'A', kind: 'extrude' }]))).bodies, undefined)
  assert.ok(!asked.includes('session_state'))
})

test('a tool run in Studio: a parameter, a pattern added or changed, pieces repeated in a sketch', () => {
  const state = { tree: tree(), bodies: tree().bodies }
  const no = (tool, args) => toolRefused(tool, args, state)
  assert.match(no('reverse_parameter_set', { parameter: 1, expression: '5000' }), /^Row: That makes 5000 copies/)
  assert.match(no('reverse_parameter_set', { name: 'rows', expression: '5000' }), /15,000 copies/)
  assert.equal(no('reverse_parameter_set', { parameter: 'n', expression: '12' }), null)
  assert.equal(no('reverse_parameter_set', { parameter: 'n', comment: 'x' }), null)
  const p = { kind: 'pattern', body: 'Plate', mode: 'linear', axis: 'x', count: 2, step: 9 }
  assert.equal(no('reverse_feature_add', { feature: p }), null)
  assert.match(no('reverse_feature_add', { feature: { ...p, count: 800 } }), /^That makes 800 copies/)
  assert.match(no('reverse_feature_add', { feature: { ...p, exprs: { count: 'rows * 900' } } }), /900 copies/)
  assert.match(no('reverse_feature_add', { features: [{ kind: 'hole' }, { ...p, count: 30, axis2: 'y', count2: 31 }] }), /930 copies/)
  assert.equal(no('reverse_feature_add', { feature: { ...p, mode: 'circular', count: 30, axis2: 'y', count2: 31 } }), null)
  assert.match(no('reverse_feature_update', { feature: 'Row', set: { count: 800 } }), /800 copies/)
  assert.match(no('reverse_feature_update', { features: [{ feature: 70, set: { exprs: { count: 'n * 300' } } }] }), /900 copies/)
  assert.equal(no('reverse_feature_update', { feature: 64, set: { count: 800 } }), null)
  assert.match(no('reverse_sketch_edit', { sketch: 1, add: { patterns: [{ kind: 'circular', pieces: [1, 2], count: MOST }] } }), /10,000 copies/)
  assert.equal(no('reverse_sketch_edit', { sketch: 1, add: { patterns: [{ kind: 'circular', pieces: [1, 2], count: 6 }] } }), null)
  assert.equal(no('reverse_body_check', {}), null)
  assert.equal(toolRefused('reverse_feature_add', { feature: { ...p, count: 800 } }, null), null)
})

test('features repeated on their body are counted by themselves, however many faces the body has', () => {
  const holes = (count, more = {}) => tree([row({ name: 'Holes', pattern: { body: 64, features: 1, count, exprs: { count: 'n' } }, ...more })], [{ id: 64, name: 'Plate', faces: 900 }])
  assert.equal(parametersRefused(holes(6), [{ id: 1, expression: '600' }]), null)
  assert.match(parametersRefused(holes(6), [{ id: 1, expression: '3000' }]), /^Holes: That makes 3000 copies\. .* 2000 copies of these at most\.$/)
  const state = { tree: holes(6), bodies: [{ id: 64, name: 'Plate', faces: 900 }] }
  const add = (count) => toolRefused('reverse_feature_add', { feature: { kind: 'pattern', features: [3, 4], mode: 'circular', count, step: 360 } }, state)
  assert.equal(add(400), null)
  assert.match(add(5000), /1000 copies of these at most/)
})
