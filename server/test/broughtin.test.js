// SPDX-License-Identifier: AGPL-3.0-only
// What a CAD script cannot build, brought in as its body (broughtin.js, bringbodies.js, PARITY.md X38): which bodies
// are asked of the engine and where, what the scripts say of them, and what stays as it was without them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bringBodies } from '../src/bringbodies.js'
import { packStep, settle, unpackStep } from '../src/broughtin.js'
import { cadScripts, scriptPlan, wholePlan } from '../src/cadscript.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brought-'))
test.after(() => fs.rmSync(dir, { recursive: true, force: true }))

const frame = { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
const lines = [[0, 0], [20, 0], [20, 20], [0, 20]].map((p, i, all) => ({ id: i + 1, kind: 'line', a: p, b: all[(i + 1) % 4] }))
const ok = (bodies) => ({ status: 'ok', ...(bodies ? { bodies } : {}) })
const SKETCH = { id: 1, kind: 'sketch', name: 'S', frame, sketch: { entities: lines } }
const BASE = { id: 2, kind: 'extrude', name: 'Base', sketchId: 1, op: 'new', extent: { kind: 'distance', from: 0, to: 10 }, result: ok([2]) }
const THREAD = { id: 5, kind: 'thread', name: 'Thread M10', body: 2, result: ok() }
const ROUND = { id: 6, kind: 'fillet', name: 'R1', body: 2, radius: 1, edges: [{ kind: 'line', mid: [10, 0, 10] }], result: ok() }

/** An engine that holds features and says which bodies there are after each; exports a STEP that names what was asked. */
function engine(features, bodiesAfter, { fail = null } = {}) {
  const calls = []
  let bar = null
  const call = async (tool, args = {}) => {
    calls.push([tool, args])
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'cp0' } }
    if (tool === 'history_restore') bar = null
    if (tool === 'reverse_feature_rollback') bar = args.after ?? null
    if (tool === 'session_state') return { json: { plugins: { reverse: { bodies: bodiesAfter[bar] ?? [] } } } }
    if (tool === 'reverse_export_step') {
      if (fail === bar) throw new Error('The kernel did not write it.')
      fs.writeFileSync(args.path, `ISO-10303-21;FILE_NAME('x','2026-12-24T10:00:00',(''));body ${args.bodies} after ${bar}`)
    }
    return { json: {} }
  }
  return { call, calls, bar: () => bar, exported: () => calls.filter((c) => c[0] === 'reverse_export_step').map((c) => c[1].bodies[0]), rolled: () => calls.filter((c) => c[0] === 'reverse_feature_rollback').map((c) => c[1].after) }
}
const solid = (id, name = `B${id}`) => ({ id, name, closed: true })

test('a thread and the round after it: the body comes in after the thread, the round is made on it', async () => {
  const features = [SKETCH, BASE, THREAD, ROUND]
  const e = engine(features, { 5: [solid(2, 'Base')] })
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: e.call, dir })
  assert.deepEqual(e.rolled(), [5])
  assert.equal(e.bar(), null, 'the session as it was')
  assert.equal(e.calls.at(-1)[0], 'history_restore')
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.deepEqual(tree.brought.map((b) => [b.feature, b.there, b.bodies.map((x) => x.id)]), [[5, [2], [2]]])
  assert.match(unpackStep(tree.brought[0].bodies[0].step), /'1970-01-01T00:00:00'.*body 2 after 5$/)
  for (const program of ['freecad', 'fusion']) {
    const plan = wholePlan(tree, program)
    assert.deepEqual(plan.steps.map((s) => [s.kind, s.name]), [['sketch', 'S'], ['extrude', 'Base'], ['body', 'Thread M10'], ['fillet', 'R1']])
    assert.deepEqual(plan.missed, [])
  }
  const s = cadScripts('bolt', tree)
  assert.deepEqual([s.missed, s.brought, s.solidworksMissed, s.steps], [[], ['Thread M10: a thread'], ['Thread M10: a thread'], 3])
  assert.match(s.freecad, /^# 3 of its steps are built here; brought in as the body the part had just after, from a STEP in this file: Thread M10: a thread\.$/m)
  assert.match(s.freecad, /^ {4}came = \{"b2": brought\("Brought2", "Thread M10 \(its body, from a STEP\)", "[\w+/=]+"\)\}\n {4}leave\(\[2\], came\)$/m)
  assert.doesNotMatch(s.freecad, /Not rebuilt here/)
  assert.match(s.fusion, /^BROUGHT = \["Thread M10: a thread"\]$/m)
  assert.match(s.solidworks, /Thread M10: a thread/)
  // As it was kept before bodies were: named as missing.
  assert.deepEqual(cadScripts('bolt', { features }).missed, ['Thread M10: a thread'])
  assert.doesNotMatch(cadScripts('bolt', { features }).freecad, /def brought/)
})

test('two in a row are one body, a surface is none, and what is of a sheet comes in with the cut it makes', async () => {
  const features = [SKETCH, BASE, THREAD, { ...THREAD, id: 7, name: 'Knurl', kind: 'emboss' }, { id: 8, kind: 'surface', name: 'Top', result: ok() }, { id: 9, kind: 'split', name: 'Cut', body: 2, tools: [8], result: ok() }, ROUND]
  const e = engine(features, { 5: [solid(2)], 7: [solid(2)], 8: [solid(2), { id: 8, closed: false }], 9: [solid(2), { id: 8, closed: false }] })
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: e.call, dir })
  assert.deepEqual(e.exported(), [2], 'one export, after the last of them')
  const plan = wholePlan(tree, 'freecad')
  assert.deepEqual(plan.steps.map((s) => s.name), ['S', 'Base', 'Cut', 'R1'])
  assert.deepEqual(cadScripts('x', tree).brought, ['Thread M10: a thread', 'Knurl: a emboss', 'Top: a surface fitted to the scan', 'Cut: a split — the body is not cut there'])
  assert.deepEqual(plan.missed, [])
})

const GEAR = { id: 11, kind: 'gear', name: 'Gear', teeth: 20, module: 2, pressureDeg: 20, helixDeg: 0, shift: 0, tipDiameter: 44, rootDiameter: 35, rootFillet: 0, from: 0, to: 10, origin: [0, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0], op: 'new', result: ok([11]) }
const JOIN = { id: 12, kind: 'boolean', name: 'Join', op: 'join', body: 2, tool: 11, result: ok() }

test('a spur gear goes over as a gear; a helical one, and one on a leaning axis, comes into Fusion alone as its body', async () => {
  const kinds = (tree, program) => wholePlan(tree, program).steps.map((s) => s.kind)
  const bring = async (gear, more = []) => {
    const features = [SKETCH, BASE, gear, JOIN, ...more]
    const e = engine(features, { 5: [solid(2)], 11: [solid(2), solid(11)] })
    return { e, tree: await bringBodies({ tree: { features, parameters: [] }, call: e.call, dir }) }
  }
  const spur = await bring(GEAR)
  assert.deepEqual([spur.e.calls, spur.tree.brought], [[], undefined], 'nothing is asked of the engine for it')
  assert.deepEqual(kinds(spur.tree, 'freecad'), ['sketch', 'extrude', 'gear', 'boolean'])
  assert.deepEqual(kinds(spur.tree, 'fusion'), ['sketch', 'extrude', 'sketch', 'extrude', 'boolean'])
  for (const gear of [{ ...GEAR, helixDeg: 15 }, { ...GEAR, dir: [0, Math.SQRT1_2, Math.SQRT1_2] }]) {
    const { tree } = await bring(gear)
    assert.deepEqual(kinds(tree, 'freecad'), ['sketch', 'extrude', 'gear', 'boolean'])
    assert.deepEqual(kinds(tree, 'fusion'), ['sketch', 'extrude', 'body', 'boolean'])
    assert.deepEqual(wholePlan(tree, 'fusion').missed, [])
  }
  const helical = await bring({ ...GEAR, helixDeg: 15 })
  const s = cadScripts('g', helical.tree)
  assert.deepEqual([s.brought, s.missed, s.solidworksMissed.length], [['Gear: a helical gear (Fusion alone)'], [], 2], 'SOLIDWORKS has neither it nor its join')
  assert.doesNotMatch(s.freecad, /def brought/)
  // No body of it to bring in (a part kept before): named, as it was.
  assert.match(cadScripts('g', { features: [SKETCH, BASE, { ...GEAR, helixDeg: 15 }] }).missed[0], /^Gear: an involute gear, 20 teeth/)
  // A thread beside a spur gear: the thread alone is a body.
  const both = await bring(GEAR, [THREAD])
  assert.deepEqual(kinds(both.tree, 'fusion'), ['sketch', 'extrude', 'sketch', 'extrude', 'boolean', 'body'])
})

test('a cut with no body named is made on the one the engine met; on several at once, they come in as they are after it', async () => {
  const other = { ...BASE, id: 3, name: 'Other', result: ok([3]) }
  const cut = (bodies) => ({ ...BASE, id: 4, name: 'Bore', op: 'cut', result: ok(bodies) })
  assert.equal(scriptPlan({ features: [SKETCH, BASE, other, cut([2])] }).steps.at(-1).target, 'b2')
  assert.equal(scriptPlan({ features: [SKETCH, BASE, other, cut([3.0009765625])] }).steps.at(-1).target, 'b3')
  // Joined to nothing it met: a body of its own.
  assert.equal(scriptPlan({ features: [SKETCH, BASE, { ...cut([4]), op: 'join' }] }).steps.at(-1).target, null)
  const features = [SKETCH, BASE, other, cut([2, 3]), ROUND]
  assert.deepEqual(scriptPlan({ features }).missed, ['Bore: made on 2 bodies at once'])
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: engine(features, { 4: [solid(2), solid(3)] }).call, dir })
  const plan = wholePlan(tree, 'freecad')
  assert.deepEqual([plan.steps.map((s) => s.kind), plan.steps[3].bodies.map((b) => b.key), plan.missed], [['sketch', 'extrude', 'extrude', 'body', 'fillet'], ['b2', 'b3'], []])
})

test('a gear no script draws comes in as a body of its own and is joined natively; one the engine cannot write is named, the rest built', async () => {
  const features = [SKETCH, BASE, { ...GEAR, tipDiameter: 90 }, JOIN, ROUND]
  const after = { 11: [solid(2), solid(11)] }
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: engine(features, after).call, dir })
  assert.deepEqual(wholePlan(tree, 'fusion').steps.map((s) => s.kind), ['sketch', 'extrude', 'body', 'boolean', 'fillet'])
  assert.deepEqual(wholePlan(tree, 'fusion').steps[2].bodies.map((b) => b.key), ['b11'])
  // Not written: the join of it is tried next, whose own body holds the gear.
  const said = []
  const e = engine(features, { ...after, 12: [solid(2)] }, { fail: 11 })
  const less = await bringBodies({ tree: { features, parameters: [] }, call: e.call, dir, log: (m) => said.push(m) })
  assert.deepEqual(e.exported(), [11, 2])
  assert.match(said[0], /after "Gear" could not be read/)
  assert.deepEqual(wholePlan(less, 'freecad').steps.map((s) => s.name), ['S', 'Base', 'Join', 'R1'])
  assert.equal(wholePlan(less, 'freecad').missed.length, 1)
})

test('what one program alone cannot build comes in for that one', async () => {
  const lean = { ...frame, normal: [0, Math.SQRT1_2, Math.SQRT1_2], basisV: [0, Math.SQRT1_2, -Math.SQRT1_2] }
  const features = [SKETCH, BASE, { ...SKETCH, id: 3, name: 'T', frame: lean }, { ...BASE, id: 4, name: 'Boss', sketchId: 3, op: 'join', target: 2, result: ok([2]) }]
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: engine(features, { 4: [solid(2)] }).call, dir })
  assert.deepEqual(wholePlan(tree, 'freecad').steps.map((s) => s.kind), ['sketch', 'extrude', 'sketch', 'extrude'])
  assert.deepEqual(wholePlan(tree, 'fusion').steps.map((s) => s.kind), ['sketch', 'extrude', 'body'])
  assert.deepEqual(cadScripts('x', tree).brought, ['Boss: its sketch leans to the axes (Fusion alone)'])
})

test('a pattern of features, a face replaced or split, an opening filled and surfaces sewn: each its body, and named where none comes in', () => {
  const sheets = [20, 21].map((id) => ({ id, kind: 'sheet', name: `Sheet ${id}`, sketchId: 1, from: 0, to: 5, result: ok() }))
  const on = (body) => ({ ...ROUND, body })
  const cases = [
    [2, { id: 8, kind: 'pattern', name: 'Five', body: 2, mode: 'circular', axis: { kind: 'world', axis: 'z' }, count: 6, step: 360, features: [7], skip: [3] }, 'a pattern — of Hole, 5 in all', [{ id: 7, kind: 'hole', name: 'Hole', body: 2, radius: 1, axis: { kind: 'point', at: [5, 5, 10] }, result: ok() }]],
    [2, { id: 8, kind: 'replaceFace', name: 'Five', body: 2 }, 'a face put in another’s place', []],
    [2, { id: 8, kind: 'splitFace', name: 'Five', body: 2 }, 'a face split in two', []],
    [20, { id: 8, kind: 'fill', name: 'Five', body: 20 }, 'an opening filled', sheets],
    [20, { id: 8, kind: 'boolean', name: 'Five', op: 'join', body: 20, tool: [21], solid: true }, 'surfaces sewn into a solid', sheets],
  ]
  for (const [body, step, why, before] of cases) {
    const features = [SKETCH, BASE, ...before, { ...step, result: ok() }, on(body)]
    const bring = (f) => ({ feature: f.id, bodies: f.kind === 'sheet' ? [] : [{ id: body, name: 'B', step: 'x' }], there: [2, 20] })
    const whole = wholePlan({ features }, 'freecad', bring)
    assert.deepEqual(whole.missed, [], why)
    assert.deepEqual(whole.steps.filter((s) => s.kind === 'body').map((s) => [s.why, s.bodies[0].key]), [[why, `b${body}`]])
    assert.equal(whole.steps.at(-1).kind, 'fillet', 'the round after it is made on that body')
    // SOLIDWORKS, which takes no body: named, and nothing is made on a body that is not there.
    const plain = scriptPlan({ features })
    assert.ok(plain.missed.includes(`Five: ${why}`), why)
    assert.equal(plain.steps.some((s) => s.body === 'b20'), false)
    assert.equal(plain.missed.includes('R1: the body it is made on is not here'), body === 20)
  }
})

test('a sketch with a piece no script draws: what is made of it is its body', async () => {
  const features = [{ ...SKETCH, sketch: { entities: [...lines.slice(0, 3), { id: 4, kind: 'spline' }] } }, BASE]
  assert.deepEqual(scriptPlan({ features }).missed, ['S: a spline piece'])
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: engine(features, { 2: [solid(2)] }).call, dir })
  const plan = wholePlan(tree, 'freecad')
  assert.deepEqual([plan.steps.map((s) => s.kind), plan.missed], [['sketch', 'body'], []])
})

test('a part every script builds asks nothing of the engine', async () => {
  const features = [SKETCH, BASE, ROUND]
  const e = engine(features, {})
  const tree = await bringBodies({ tree: { features, parameters: [] }, call: e.call, dir })
  assert.deepEqual([e.calls, tree.brought], [[], undefined])
})

test('a body is kept where a step works on it before it is replaced', () => {
  const body = (name, id, there = null) => ({ kind: 'body', name, why: 'x', there, bodies: [{ key: `b${id}`, step: '' }] })
  const cut = { kind: 'extrude', name: 'c', op: 'cut', target: 'b2' }
  assert.deepEqual(settle([body('a', 2), cut, body('b', 2)]).map((s) => s.name), ['a', 'c', 'b'])
  assert.deepEqual(settle([body('a', 2), body('b', 3), body('c', 2)]).map((s) => s.name), ['b', 'c'])
  assert.deepEqual(settle([body('a', 5), body('b', 2, [2])]).map((s) => s.name), ['a', 'b'], 'nothing says the later one replaces it')
  assert.equal(packStep("FILE_NAME('a','2026-12-24T10:00:00',(''))"), packStep("FILE_NAME('a','2027-01-02T03:04:05',(''))"))
})
