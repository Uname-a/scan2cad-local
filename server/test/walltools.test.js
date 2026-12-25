// SPDX-License-Identifier: AGPL-3.0-only
// The parts of Shell's walls, Thin wall, Rib and Round's whole face and
// between faces that need no page (PARITY.md X18, X19, X22).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { checkBefore, faceToldBy, readBefore } from '../src/beforefeature.js'
import { scriptPlan } from '../src/cadscript.js'
import { looseEnds } from '../src/looseends.js'
import { likeFace, placesOver, skinOf } from '../public/studio/faceskin.js'
import { fieldRaw, fieldsOf } from '../public/studio/formmodel.js'
import { handleOf } from '../public/studio/handlemath.js'
import { roundRead } from '../public/studio/roundread.js'
import { changesFor } from '../public/studio/tool-run.js'

globalThis.location ??= { hash: '' }
const { commandOf } = await import('../public/studio/commands.js')
const { piecesOn } = await import('../public/studio/thinends.js')

const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off, `${a}, not ${b}`)
/** A box's bottom of two triangles, and a strip of small ones beside it. */
const read = (() => {
  const positions = [0, 0, 0, 40, 0, 0, 40, 30, 0, 0, 30, 0]
  const indices = [0, 1, 2, 0, 2, 3]
  for (let i = 0; i <= 80; i++) positions.push(40, (30 * i) / 80, 0, 40, (30 * i) / 80, 0.5)
  for (let i = 0; i < 80; i++) indices.push(4 + 2 * i, 6 + 2 * i, 5 + 2 * i, 6 + 2 * i, 7 + 2 * i, 5 + 2 * i)
  const normals = positions.map((_, i) => (i < 12 ? [0, 0, -1][i % 3] : [1, 0, 0][i % 3]))
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), faces: [{ kind: 'plane', at: [20, 15, 0], way: [0, 0, -1], area: 1200, tris: [0, 2] }, { kind: 'plane', at: [40, 15, 0.25], way: [1, 0, 0], area: 15, tris: [2, 160] }] }
})()

test('places over a face, however few or many triangles it has, none of it further from one than it says', () => {
  const { P, N, within } = placesOver(read, 0)
  assert.ok(P.length > 900 && P.length < 6000, `${P.length}`)
  assert.equal(P.length, N.length)
  for (const [x, y] of [[0, 0], [40, 30], [40, 0], [21, 13]]) assert.ok(Math.min(...Array.from({ length: P.length / 3 }, (_, i) => Math.hypot(P[3 * i] - x, P[3 * i + 1] - y))) <= within)
  const strip = placesOver(read, 1)
  assert.ok(strip.P.length / 3 < 80, `${strip.P.length / 3}`)
  assert.deepEqual(strip.N.slice(0, 3), [1, 0, 0])
  assert.equal(skinOf(read, 0).ends.length, 24)
  assert.equal(skinOf(read, 7), null)
})
test('a face the engine tells by what it is like, found in the view', () => {
  assert.equal(likeFace(read, { kind: 'plane', centroid: [20, 15, 0.01], dir: [0, 0, -1] }), 0)
  assert.equal(likeFace(read, { kind: 'plane', centroid: [20, 15, 0], dir: [0, 0, 1] }), null)
  assert.equal(likeFace(read, { kind: 'cylinder', centroid: [20, 15, 0] }), null)
  assert.equal(likeFace(read, { kind: 'plane', centroid: [40, 22, 0], dir: [1, 0, 0] }), null)
  assert.equal(likeFace(read, 3), null)
})
test('a round changed from edges to a whole face sends that alone: the engine takes one of them, and "none" for one given', () => {
  const round = commandOf('round')
  assert.deepEqual(changesFor(round, { edges: [1], radius: 2, chain: true }, { full: [4] }), { full: [4] })
  assert.deepEqual(changesFor(round, { full: [4] }, { between: [[1], [2]], radius: 3 }), { between: [[1], [2]], radius: 3 })
  // One field emptied and nothing in its place is still said.
  assert.deepEqual(changesFor(round, { edges: [1], radius: 2 }, { edges: [1] }), { radius: null })
  // A wall taken out takes its expression along: the engine knows no such field any more. One that is still there says that it has none.
  const shell = commandOf('shell')
  const was = { thickness: 2, walls: [{ faces: [1], thickness: 3 }], exprs: { 'walls.0.thickness': 'w' } }
  assert.deepEqual(changesFor(shell, was, { thickness: 2, walls: [] }, 'exprs'), { walls: [] })
  assert.deepEqual(changesFor(shell, was, { thickness: 2, walls: [{ faces: [1], thickness: 4 }] }, 'exprs'), { walls: [{ faces: [1], thickness: 4 }], exprs: { 'walls.0.thickness': null } })
})
test('"fit" given to a radius is the word, not an expression of that name', () => {
  const [f] = fieldsOf({ type: 'object', properties: { radius: { oneOf: [{ type: 'number', exclusiveMinimum: 0 }, { type: 'string', enum: ['fit'] }] }, exprs: { type: 'object' } }, names: { field: 'exprs', slots: ['radius'] } })
  assert.equal(f.variants[fieldRaw(f, 'fit').variant].field.fixed?.value, 'fit')
  assert.equal(f.variants[fieldRaw(f, 3).variant].field.fixed, undefined)
})
test('the round read off the scan: its round value where every edge has it, else what was read', () => {
  const e = (radius, more = {}) => ({ round: true, radius, sigma: 0.02, nominal: 3, ...more })
  assert.deepEqual(roundRead({ edges: [e(3.03), e(2.98), { round: null }], median: 3.005 }), { mm: 3.005, spread: 3.03 - 2.98, n: 2, of: 3, nominal: 3 })
  assert.equal(roundRead({ edges: [e(3.2)] }).nominal, null)
  assert.equal(roundRead({ edges: [e(3), e(4, { nominal: 4 })] }).nominal, null)
  assert.equal(roundRead({ edges: [{ round: false }], sharp: { edges: [1, 2] } }), null)
})
test('a line’s ends carried on are pieces of their own, held to it', () => {
  const line = { kind: 'line', id: 3 }
  const got = piecesOn([{ piece: line, end: 'b', at: [10, 0], dir: [1, 0], by: 4 }, { piece: { kind: 'arc', id: 5 }, end: 'a', at: [0, 0], dir: [0, -1], by: 2 }], 8)
  assert.deepEqual(got.entities, [{ kind: 'line', id: 8, a: [10, 0], b: [14, 0] }, { kind: 'line', id: 9, a: [0, 0], b: [0, -2] }])
  assert.deepEqual(got.constraints.map((c) => c.kind), ['coincident', 'parallel', 'coincident', 'tangent'])
  assert.deepEqual(got.constraints[2], { kind: 'coincident', p: { entity: 9, at: 'a' }, q: { entity: 5, at: 'a' } })
})
test('the ghost of a thin wall is the band beside its line, not the sketch’s regions', () => {
  const sketch = { frame: { origin: [0, 0, 5], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, sketch: { entities: [{ kind: 'line', id: 1, a: [0, 0], b: [20, 0] }] }, regions: [] }
  const h = handleOf('extrude', { value: { sketchId: 1, thin: { thickness: 2, side: 'left' }, extent: { kind: 'distance', from: 0, to: 8 } }, sketch })
  assert.deepEqual(h.at, [10, 0, 5])
  assert.deepEqual(h.rim, [[[0, 2, 5], [20, 2, 5], [20, 0, 5], [0, 0, 5], [0, 2, 5]]])
  near(h.along, 8)
  assert.equal(handleOf('extrude', { value: { sketchId: 1, thin: { thickness: '' }, extent: { kind: 'distance', to: 8 } }, sketch }), null)
})
test('the CAD scripts say of a rib, a thin wall, a shell with its own walls and the two rounds that they are not steps of theirs', () => {
  const tree = JSON.parse(fs.readFileSync(new URL('./fixtures/block-tree.json', import.meta.url), 'utf8'))
  const line = tree.features.find((f) => f.kind === 'sketch')
  const plan = (f) => scriptPlan({ ...tree, features: [...tree.features, { id: 99, body: 34, ...f }] })
  for (const [f, words] of [
    [{ kind: 'extrude', name: 'Wall', sketchId: line.id, thin: { thickness: 2, side: 'both' }, extent: { kind: 'distance', from: 0, to: 5 }, op: 'new' }, 'Wall: a thin wall along the lines of its sketch'],
    [{ kind: 'rib', name: 'Web', sketchId: line.id, thickness: 2 }, 'Web: a rib filled in from one line'],
    [{ kind: 'fillet', name: 'Top', full: [{ centroid: [0, 0, 0] }], edges: [] }, 'Top: a whole face rounded from side to side'],
    [{ kind: 'fillet', name: 'Foot', between: [[{}], [{}]], radius: 2, edges: [] }, 'Foot: a round between two sets of faces'],
    [{ kind: 'shell', name: 'Hollow', faces: [{ centroid: [0, 0, 0] }], thickness: 2, walls: [{ faces: [{}], thickness: 3 }] }, 'Hollow: a shell with walls of their own thickness'],
  ]) assert.deepEqual(plan(f).missed, [words])
  // Without them, a step as ever.
  assert.deepEqual(plan({ kind: 'shell', name: 'Hollow', faces: [{ centroid: [0, 0, 0] }], thickness: 2, walls: [] }).missed, [])
})

test('a thin wall whose carried-on ends no longer reach the part is found, one drawn to end in the air is not', async () => {
  const frame = { origin: [0, 0, 5], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
  const entities = [{ kind: 'line', id: 1, a: [0, 0], b: [10, 0] }, { kind: 'line', id: 2, a: [10, 0], b: [14, 0] }]
  const wall = { id: 9, kind: 'extrude', op: 'join', sketchId: 8, thin: { thickness: 2, side: 'both' }, extent: { kind: 'distance', from: 0, to: 6 }, result: { status: 'ok' } }
  const sketch = (constraints) => ({ id: 8, kind: 'sketch', frame, sketch: { entities, constraints } })
  const asked = []
  const call = (t) => async (tool, { rays }) => (asked.push(rays.length), { json: { rays: rays.map(() => ({ hits: [{ t, way: 'leave' }] })) } })
  const held = [{ kind: 'parallel', a: 2, b: 1 }]
  assert.deepEqual(await looseEnds(call(0.3), [sketch(held), wall]), { 9: 1 })
  // Its other end was never carried on: it is not asked about.
  assert.deepEqual(asked, [6])
  assert.deepEqual(await looseEnds(call(2), [sketch(held), wall]), {})
  for (const list of [[sketch([]), wall], [sketch(held), { ...wall, op: 'cut' }], [sketch(held), { ...wall, suppressed: true }], [sketch(held), { ...wall, thin: undefined }]]) assert.deepEqual(await looseEnds(call(0.3), list), {})
  assert.equal(asked.length, 2)
})
test('a round between faces is read on the part as it stood before it: its faces found again, their edges read', async () => {
  const list = [
    { index: 0, kind: 'plane', centroid: [0, 0, 0], normal: [0, 0, -1] },
    { index: 3, kind: 'plane', centroid: [0, -20, 15], normal: [0, -1, 0] },
    { index: 4, kind: 'plane', centroid: [0, -18, 15], normal: [0, 1, 0] },
    { index: 7, kind: 'plane', centroid: [-30, 0, 15], normal: [-1, 0, 0] },
  ]
  assert.equal(faceToldBy(list, { kind: 'plane', centroid: [0, -18.5, 15], dir: [0, -1, 0] }), 3)
  assert.equal(faceToldBy(list, 7), 7)
  assert.equal(faceToldBy(list, 5), null)
  assert.equal(faceToldBy(list, { kind: 'cylinder', centroid: [0, 0, 0] }), null)
  const calls = []
  const call = async (tool, args) => (calls.push([tool, args]), { json: tool === 'reverse_body_describe' ? { bodies: [{ faceList: list }] } : { edges: [] } })
  const round = { body: 2, between: [[{ kind: 'plane', centroid: [0, -20, 15], dir: [0, -1, 0] }], [{ kind: 'plane', centroid: [-30, 0, 15], dir: [-1, 0, 0] }]] }
  assert.deepEqual(await readBefore(call, checkBefore({ round })), { read: { edges: [] } })
  assert.deepEqual(calls.at(-1), ['reverse_body_fillet_read', { body: 2, edges: [{ faces: [3, 7], optional: true }] }])
  assert.deepEqual(await readBefore(call, { round: { ...round, between: [[{ kind: 'cone', centroid: [0, 0, 0] }], round.between[1]] } }), { read: null })
  assert.match(checkBefore({ round: { body: 2, between: [[1], []] } }), /both sets/)
  assert.match(checkBefore({ rays: [{ from: [0, 0], dir: [1, 0, 0] }] }), /what to read/)
  assert.match(checkBefore({}), /what to read/)
})
