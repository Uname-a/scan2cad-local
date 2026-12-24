// SPDX-License-Identifier: AGPL-3.0-only
// A sketch's relations and sizes taken into the CAD scripts (src/cadties.js, PARITY.md X37). What FreeCAD makes of the
// macro was seen in 1.0 and 1.1, headless; here is what goes into it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { angleCorner, angleEnds, datumAxis, sketchTies } from '../src/cadties.js'
import { cadScripts, fusionSteps, scriptPlan } from '../src/cadscript.js'

const top = { origin: [0, 0, 10], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
const line = (id, a, b, more) => ({ id, kind: 'line', a, b, ...more })
const at = (entity, k) => ({ entity, at: k })

test('a plate’s sketch: what joins its lines first, then its symmetries, what a parameter drives, the rest', () => {
  const entities = [line(1, [-20, -10], [20, -10]), line(2, [20, -10], [20, 10]), line(3, [0, -30], [0, 30], { construction: true }), { id: 4, kind: 'circle', c: [5, 0], r: 3 }, line(9, [50, 0], [60, 0])]
  const constraints = [
    { kind: 'diameter', entity: 4, value: 6 },
    { kind: 'symmetric', p: at(1, 'a'), q: at(1, 'b'), about: { line: 3 } },
    { kind: 'length', entity: 1, value: 40, expr: 'w' },
    { kind: 'coincident', p: at(1, 'b'), q: at(2, 'a') },
    { kind: 'horizontal', entity: 9 },
    { kind: 'distance', p: at(4, 'center'), q: at(2, 'a'), axis: 'x', value: 15 },
    { kind: 'distance', p: at(2, 'a'), q: at(4, 'center'), axis: 'x', value: 15 },
    { kind: 'pointOn', p: at(4, 'center'), on: { datum: 'zx' } },
    { kind: 'coincident', p: at(4, 'q1'), q: at(2, 'b') },
  ]
  const { ties, helpers, loose } = sketchTies({ entities, constraints, drawn: [1, 2, 4], frame: top })
  assert.deepEqual(ties.map((x) => x.kind), ['coincident', 'symmetric', 'length', 'on', 'diameter', 'distanceU', 'distanceU'])
  assert.deepEqual(ties[2], { kind: 'length', on: [[0, '']], value: 40, expr: 'w' })
  // The construction line it is symmetric about comes with it, the line the part is not made of does not.
  assert.deepEqual(helpers.map((e) => e.id), [3])
  assert.deepEqual(ties[1].on, [[0, 'a'], [0, 'b'], [-2, '']])
  // On the plane Y = 0, which cuts this sheet in its u axis.
  assert.deepEqual(ties[3].on, [[2, 'c'], [-1, 'u']])
  // From the lesser to the greater, whichever way it was written.
  assert.deepEqual(ties.slice(5).map((x) => x.on), [[[2, 'c'], [1, 'a']], [[2, 'c'], [1, 'a']]])
  assert.deepEqual(loose, ['two ends that meet to a place on a rim'])
})

test('a coordinate plane is an axis of the sheet where it cuts it through its zero', () => {
  assert.equal(datumAxis('zx', top), 'u')
  assert.equal(datumAxis('yz', top), 'v')
  assert.equal(datumAxis('xy', top), null)
  assert.equal(datumAxis('zx', { ...top, origin: [0, 4, 10] }), null)
})

test('an angle is measured from the ends that read as its value, the other way round for the greater one', () => {
  const [e, f] = [{ a: [0, 0], b: [10, 0] }, { a: [0, 0], b: [5, 5 * Math.sqrt(3)] }]
  assert.deepEqual(angleEnds(e, f, 60), { ends: ['a', 'a'], first: 0 })
  assert.deepEqual(angleEnds(e, f, 120), { ends: ['a', 'b'], first: 1 })
  assert.equal(angleEnds(e, f, 45), null)
  const c = angleCorner({ a: [0, 0], b: [10, 0] }, { a: [2, 2], b: [4, 4] }, 45)
  assert.ok(Math.hypot(...c.at) < 1e-9 && Math.abs(c.legs[1][0] - Math.SQRT1_2) < 1e-9)
})

const tree = JSON.parse(fs.readFileSync(new URL('./fixtures/block-tree.json', import.meta.url), 'utf8'))

test('the block’s sketches go over with theirs: held in FreeCAD, in Fusion’s steps and in SOLIDWORKS’ macro', () => {
  const { freecad, solidworks } = cadScripts('block', tree)
  assert.match(freecad, /tie\(o0, "two ends that meet", \("Coincident", 0, 2, 1, 1\)\)/)
  assert.match(freecad, /tie\(o0, "a length", \("Distance", 0, 30\)\)/)
  assert.equal((freecad.match(/^ {4}hold\(o\d+\)$/gm) ?? []).length, 3)
  const sketch = fusionSteps(scriptPlan(tree).steps)[0]
  assert.deepEqual(sketch.u, [1, 0, 0])
  assert.ok(sketch.ties.some((x) => x.kind === 'diameter' && x.value === 6.59))
  assert.ok(sketch.pieces.every((p) => !('uv' in p)))
  assert.match(solidworks, /^ {4}Tie "diameter", "4:", "", "", 6\.59, "", "Sketch z level 1: a diameter"\r$/m)
  assert.equal((solidworks.match(/^ {4}HoldRest\r$/gm) ?? []).length, 3)
})

test('a sketch made on a face, or where a parameter says, stands on it', () => {
  const block = tree.features.find((f) => f.kind === 'extrude')
  const sketch = tree.features.find((f) => f.kind === 'sketch')
  const on = (plane, exprs) => scriptPlan({ ...tree, features: [...tree.features, { ...sketch, id: 90, name: 'S', plane, exprs, frame: { ...top, origin: [0, 0, 16.37] } }] }).steps.at(-1).stand
  const face = on({ kind: 'bodyFace', body: block.id, face: 1, offset: 2 })
  assert.deepEqual([face.face, face.offset], [`b${block.id}`, 2])
  assert.ok(Math.abs(face.at[2] - 14.37) < 1e-9)
  assert.deepEqual(on({ kind: 'world', axis: 'z', offset: 16.37 }, { offset: 'h' }), { offset: 16.37, expr: 'h' })
  assert.equal(on({ kind: 'world', axis: 'z', offset: 16.37 }), undefined)
})

test('a relation no script can say is named by each of them', () => {
  const features = tree.features.map((x) => (x.kind === 'sketch' && x === tree.features.find((y) => y.kind === 'sketch') ? { ...x, sketch: { ...x.sketch, constraints: [...x.sketch.constraints, { kind: 'coincident', p: at(x.sketch.entities[0].id, 'q1'), q: at(x.sketch.entities[1].id, 'a') }] } } : x))
  const { freecad, fusion, solidworks } = cadScripts('block', { ...tree, features })
  const said = 'two ends that meet to a place on a rim'
  assert.match(freecad, new RegExp(`^loose \\+= \\[".*: ${said}"\\]$`, 'm'))
  assert.ok(fusion.includes(said) && new RegExp(`Note ".*: ${said}, left out`).test(solidworks))
  assert.doesNotMatch(cadScripts('block', tree).freecad, /^loose \+=/m)
})
