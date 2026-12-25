// SPDX-License-Identifier: AGPL-3.0-only
// Studio's form without the page (public/studio/formmodel.js, STUDIO.md W21): a schema of each construct the engine's
// schemas are made of read into fields, the value sent, a value opened and sent back whole, and what is wrong found.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXTRA, Kept, changesOf, fieldRaw, fieldsOf, labelOf, missingRefs, numberOf, pickResolver, pickedValue, problemsOf, rawOf, sharedDefs, shortPick, startOf, unitOf, valueOf, wholeSchema } from '../public/studio/formmodel.js'
import { setSizes } from '../public/lengths.js'
import { refitSaid } from '../public/studio/refitsaid.js'
import { caliperSaid, dimensionSaid, referencesSaid, roundsSaid } from '../public/studio/answersaid.js'
import { elementWords, whyNone } from '../public/studio/trustwords.js'
import { folded, forPerson, shortHelp } from '../public/studio/plaintext.js'
import { ASK, MOST, putRight, slipsOf } from '../public/studio/slips.js'
import { allOrNone, argsFor, fieldSpokenOf, nothingRead, plainly, refusalOf } from '../public/studio/tool-run.js'

const obj = (properties, required = [], more = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...more })
const num = (description, more = {}) => ({ type: 'number', description, ...more })
const vec = (n, description) => ({ type: 'array', items: { type: 'number' }, minItems: n, maxItems: n, description })
const one = (word) => ({ type: 'string', enum: [word] })
const ref = (thing) => ({ oneOf: [num(`The ${thing}’s id.`), { type: 'string', description: `The ${thing}’s name.`, minLength: 1 }], description: `A ${thing}, by id or name.` })
const face = { oneOf: [{ type: 'integer', minimum: 0, description: 'The face’s index among the faces.' }, obj({ centroid: vec(3, 'Its middle, mm.') }, ['centroid'], { title: 'fingerprint' }), { type: 'object', title: 'where' }] }
const edge = { oneOf: [{ type: 'integer', minimum: 0, description: 'The edge’s index.' }, { type: 'object', title: 'where' }] }
const by = (fields) => Object.fromEntries(fields.map((f) => [f.key, f]))
const trip = (fields, value) => valueOf(fields, rawOf(fields, value))

test('a key made a label', () => {
  const says = { sketchId: 'Sketch', radiusMm: 'Radius', throughAll: 'Through all', angleDeg: 'Angle', distance2: 'Distance 2', op: 'Operation', dir: 'Direction', p95: '95 % lie below', rms: 'RMS', node: 'Point', id: 'Id', max_move_mm: 'Max move', maxDeg: 'Max' }
  for (const [key, label] of Object.entries(says)) assert.equal(labelOf(key), label)
})

test('a unit only where one is said', () => {
  assert.equal(unitOf('radius', 'The wall, mm.'), 'mm')
  assert.equal(unitOf('offset', 'mm the plane is moved; 0 by default.'), 'mm')
  assert.equal(unitOf('minArea', 'A face at least this large, mm².'), 'mm²')
  assert.equal(unitOf('leanDeg', ''), '°')
  assert.equal(unitOf('turn', 'Degrees turned: 360 for a whole turn.'), '°')
  assert.equal(unitOf('from', ''), undefined)
  assert.equal(unitOf('detail', '0 to 1; 0.5 by default.'), undefined)
  // Which of the two depends on another field.
  assert.equal(unitOf('step', 'Circular: the angle, degrees. Linear: the spacing, mm.'), undefined)
})

test('the plain kinds, their limits and their defaults', () => {
  const f = by(
    fieldsOf(
      obj(
        {
          size: num('The size, mm.', { exclusiveMinimum: 0, maximum: 50 }),
          count: { type: 'integer', minimum: 2, description: 'How many; 8 by default.' },
          name: { type: 'string' },
          chain: { type: 'boolean', description: 'Follow the edges (the default).' },
          quiet: { type: 'boolean', description: 'Say nothing (off by default).' },
          op: { type: 'string', enum: ['new', 'join', 'cut'], description: 'join (the default): one body; new: its own.' },
          turns: num('How many turns.', { default: 1.5 }),
          odd: { not: {} },
        },
        ['size'],
      ),
    ),
  )
  assert.deepEqual(Object.values(f).map((x) => x.kind), ['number', 'integer', 'text', 'switch', 'switch', 'choice', 'number', 'json'])
  assert.deepEqual([f.size.required, f.size.over, f.size.max, f.size.unit, f.count.required, f.count.min, f.count.default], [true, 0, 50, 'mm', false, 2, 8])
  assert.deepEqual([f.chain.default, f.quiet.default, f.op.default, f.turns.default, f.size.default], [true, false, 'join', 1.5, undefined])
  assert.deepEqual(f.op.choices, [{ value: 'new', label: 'New' }, { value: 'join', label: 'Join' }, { value: 'cut', label: 'Cut' }])
})

test('a default said in words is taken only when it is plainly one', () => {
  const d = (description) => fieldsOf(obj({ n: num(description) }))[0].default
  assert.equal(d('mm, 0.01 by default: how far.'), 0.01)
  assert.equal(d('Degrees turned: 360 (the default) for a whole turn.'), 360)
  assert.equal(d('mm either way; 2 % of it, 0.05 at least, by default.'), undefined)
  assert.equal(d('Where it ends (start + 360 by default).'), undefined)
})

test('a required field starts at its default, an optional one only shows it', () => {
  const fields = fieldsOf(obj({ a: num('', { default: 3 }), b: num('', { default: 4 }) }, ['a']))
  assert.deepEqual(valueOf(fields, startOf(fields)), { a: 3 })
})

test('$ref: followed, the words beside it kept, one within itself stopped, one not given still a field', () => {
  const schema = obj({ wall: { $ref: '#/$defs/len', description: 'The wall, mm.' }, tree: { $ref: '#/$defs/node' }, face: { $ref: '#/$defs/face' }, body: { $ref: '#/$defs/body' }, lost: { $ref: '#/$defs/what' } }, [], {
    $defs: { len: { type: 'number', minimum: 1 }, node: obj({ value: num(''), next: { $ref: '#/$defs/node' } }) },
  })
  const f = by(fieldsOf(schema))
  assert.deepEqual([f.wall.kind, f.wall.min, f.wall.unit], ['number', 1, 'mm'])
  let depth = 0
  let at = f.tree
  while (at.kind === 'group') {
    at = at.fields[1]
    depth++
  }
  assert.equal(at.kind, 'json')
  assert.ok(depth >= 1 && depth < 5)
  assert.deepEqual([f.face.kind, f.face.pick, f.body.kind, f.body.list, f.lost.kind], ['pick', 'face', 'choice', 'bodies', 'json'])
  assert.deepEqual(missingRefs(schema), ['face', 'body', 'what'])
  // What is nested past the form's depth is kept as JSON.
  const deep = { tree: { value: 1, next: { value: 2, next: { value: 3, next: { value: 4, next: { value: 5 } } } } } }
  assert.deepEqual(trip(fieldsOf(schema), deep), deep)
})

const EXTENT = {
  oneOf: [
    obj({ kind: one('distance'), from: num('mm'), to: num('mm') }, ['kind', 'from', 'to']),
    obj({ kind: one('toFace'), from: num('mm'), body: ref('body'), face }, ['kind', 'from', 'body', 'face']),
  ],
}

test('a union told apart by one word: the word is the choice, never a field to fill', () => {
  const [f] = fieldsOf(obj({ extent: EXTENT }, ['extent']))
  assert.equal(f.kind, 'either')
  assert.deepEqual(f.variants.map((v) => v.label), ['Distance', 'To face'])
  assert.deepEqual(f.variants[0].field.fields.map((x) => [x.key, Boolean(x.hidden)]), [['kind', true], ['from', false], ['to', false]])
  assert.deepEqual(valueOf([f], { extent: { variant: 1, raw: { from: '0', body: 2, face: 5 } } }), { extent: { kind: 'toFace', from: 0, body: 2, face: 5 } })
  const given = { extent: { kind: 'toFace', from: 1, body: 'Solid 1', face: { centroid: [1, 2, 3] } } }
  assert.equal(rawOf([f], given).extent.variant, 1)
  assert.deepEqual(trip([f], given), given)
})

test('a const does as a one-word enum; anyOf as oneOf; null among the shapes is a value the field may have', () => {
  const [f, g] = fieldsOf(obj({ at: { anyOf: [obj({ type: { const: 'a' } }, ['type']), obj({ type: { const: 'b' }, n: num('') }, ['type'])] }, target: { oneOf: [ref('body'), { type: 'null' }] } }))
  assert.deepEqual(f.variants.map((v) => v.label), ['A', 'B'])
  assert.deepEqual([g.kind, g.list, g.nullable], ['choice', 'bodies', true])
  assert.deepEqual(trip([f, g], { at: { type: 'b', n: 2 }, target: null }), { at: { type: 'b', n: 2 }, target: null })
})

test('a number or a word: the number is there to type in, and left empty it is not sent', () => {
  const fields = fieldsOf(obj({ radius: { oneOf: [num('mm', { exclusiveMinimum: 0 }), one('fit')] } }))
  const raw = startOf(fields)
  assert.equal(raw.radius.variant, 0)
  assert.deepEqual([valueOf(fields, raw), problemsOf(fields, raw)], [{}, []])
  raw.radius.raw = '0'
  assert.deepEqual(problemsOf(fields, raw), [{ path: 'radius', why: 'over', min: 0 }])
  assert.deepEqual(valueOf(fields, { radius: { variant: 1 } }), { radius: 'fit' })
  assert.deepEqual(trip(fields, { radius: 'fit' }), { radius: 'fit' })
})

test('a point is one row of three, picked in the view; a corner and a turn are not', () => {
  const f = by(fieldsOf(obj({ at: vec(3, 'A point, mm.'), dir: vec(3, 'Its direction.'), min: vec(3, 'The lowest corner, mm.'), on: vec(2, 'Its start, [u, v] mm.') })))
  assert.deepEqual([f.at.kind, f.at.tuple, f.at.unit, f.at.pick], ['list', ['X', 'Y', 'Z'], 'mm', 'point'])
  assert.deepEqual([f.dir.pick, f.dir.unit, f.min.pick, f.on.tuple], ['normal', undefined, undefined, ['U', 'V']])
  const fields = Object.values(f)
  assert.deepEqual(valueOf(fields, { at: ['1', '2,5', '-3'], dir: ['', '', ''] }), { at: [1, 2.5, -3] })
  assert.deepEqual(problemsOf(fields, { at: ['1', '', 'x'] }), [{ path: 'at.1', why: 'needed' }, { path: 'at.2', why: 'number' }])
})

test('things of the part by number or name, coordinate planes among them', () => {
  const f = by(fieldsOf(obj({ sketchId: ref('sketch'), tools: { type: 'array', items: ref('body'), minItems: 1 }, plane: { oneOf: [{ type: 'integer', description: 'Its id.' }, { type: 'string', description: 'Its name.' }], description: 'A plane element, or "XY", "YZ", "XZ".' } })))
  assert.deepEqual([f.sketchId.list, f.tools.item.list, f.plane.list, f.plane.pick], ['sketches', 'bodies', 'elements', 'element'])
  assert.deepEqual(f.plane.choices.map((c) => c.value), ['XY', 'YZ', 'XZ'])
  // Typed where there is no list: a number is an id, the rest a name.
  assert.deepEqual(valueOf(Object.values(f), { sketchId: '12', plane: 'XY' }), { sketchId: 12, plane: 'XY' })
})

test('hints: hidden, named, picked; a tool’s own switches and its file’s path hidden unless shown', () => {
  const schema = obj({ a: num(''), b: num(''), where: { type: 'object' }, wait: { type: 'boolean' }, timings: { type: 'boolean' }, path: { type: 'string' } })
  const f = fieldsOf(schema, { hints: { hide: ['a'], labels: { b: 'Height' }, picks: { where: 'edge' } } })
  assert.deepEqual(f.map((x) => [x.key, x.label, x.kind]), [['b', 'Height', 'number'], ['where', 'Where', 'pick']])
  assert.ok(fieldsOf(schema, { hints: { show: ['path'] } }).some((x) => x.key === 'path'))
  // A path that is a thing of the part is a field like any other.
  assert.equal(fieldsOf(obj({ path: ref('sketch') }))[0].list, 'sketches')
  // What is hidden is still sent when it was given.
  assert.deepEqual(trip(f, { a: 1, b: 2 }), { a: 1, b: 2 })
})

const DRIVEN = obj({ extent: EXTENT, lean: num('Degrees.'), move: vec(3, 'mm along X, Y and Z.'), exprs: { type: 'object', description: 'Expressions by field.' } }, ['extent'], {
  names: { field: 'exprs', slots: ['extent.from', 'extent.to', 'lean', 'move.x', 'move.y', 'move.z', 'height'] },
})

test('a number that may follow a formula: a number sent as one, a formula in the field the engine reads it from', () => {
  const fields = fieldsOf(DRIVEN)
  const f = by(fields)
  assert.deepEqual([f.lean.kind, f.extent.variants[0].field.fields[2].kind, f.move.item.kind], ['expression', 'expression', 'expression'])
  // Only the formula no field stands for is asked for apart.
  assert.deepEqual(f.exprs.fields.map((x) => x.key), ['height'])
  assert.deepEqual(valueOf(fields, { extent: { variant: 0, raw: { from: '0', to: 'wall * 2' } }, lean: '1,5', move: ['0', 'gap', '0'] }), {
    extent: { kind: 'distance', from: 0, to: 0 },
    lean: 1.5,
    move: [0, 0, 0],
    exprs: { 'extent.to': 'wall * 2', 'move.y': 'gap' },
  })
  assert.deepEqual(problemsOf(fields, { extent: { variant: 0, raw: { from: '0', to: 'wall * 2' } } }), [])
})

test('a driven feature opened again: the formula in its number’s place, the number it came to kept beside it', () => {
  const fields = fieldsOf(DRIVEN)
  const given = { extent: { kind: 'distance', from: 0, to: 5 }, exprs: { 'extent.to': 'wall', height: 'h', 'other.0.start': 'x' } }
  const raw = rawOf(fields, given)
  assert.deepEqual(raw.extent.raw.to, { text: 'wall', number: 5 })
  assert.deepEqual(valueOf(fields, raw), given)
  raw.extent.raw.to = '7'
  assert.deepEqual(valueOf(fields, raw), { extent: { kind: 'distance', from: 0, to: 7 }, exprs: { height: 'h', 'other.0.start': 'x' } })
})

test('a union of a number and a text that names nothing takes either', () => {
  const [f] = fieldsOf(obj({ value: { oneOf: [num('mm'), { type: 'string', description: 'A formula.' }] } }))
  assert.equal(f.kind, 'expression')
  assert.deepEqual([valueOf([f], { value: '4' }), valueOf([f], { value: 'd / 2' })], [{ value: 4 }, { value: 'd / 2' }])
})

test('numbers typed', () => {
  assert.deepEqual(['1', ' 2,5 ', '-.5', '−3', '1e-3', '+4'].map(numberOf), [1, 2.5, -0.5, -3, 0.001, 4])
  for (const s of ['', '1,2,3', '5 mm', 'abc', '1.2.3']) assert.ok(Number.isNaN(numberOf(s)), s)
})

test('a value opened and sent back whole: what no field knows kept, what fits none kept as it came', () => {
  const fields = fieldsOf(obj({ kind: one('shell'), body: ref('body'), faces: { type: 'array', items: face }, wall: num('mm'), fit: obj({ n: num('') }), flip: { type: 'boolean' } }, ['kind', 'body']))
  const given = { id: 9, kind: 'shell', body: 'Solid 1', faces: [], wall: 'thick', fit: {}, flip: false, result: { status: 'ok' } }
  const raw = rawOf(fields, given)
  assert.deepEqual(raw[EXTRA], { id: 9, result: { status: 'ok' } })
  assert.ok(raw.wall instanceof Kept)
  assert.deepEqual(valueOf(fields, raw), given)
  assert.deepEqual(problemsOf(fields, raw), [])
  assert.deepEqual(valueOf(fields, { body: 2, faces: [], wall: ' ', fit: { n: '' } }), { kind: 'shell', body: 2 })
})

test('an object the schema leaves open takes what else is given as JSON', () => {
  const fields = fieldsOf(obj({ kind: { type: 'string', enum: ['a', 'b'] } }, ['kind'], { additionalProperties: true }))
  assert.deepEqual(valueOf(fields, { kind: 'a', '*': '{ "n": 1 }' }), { kind: 'a', n: 1 })
  assert.deepEqual(trip(fields, { kind: 'b', m: [1] }), { kind: 'b', m: [1] })
  assert.deepEqual(problemsOf(fields, { kind: 'a', '*': '[1]' }), [{ path: '*', why: 'object' }])
})

test('what is wrong before sending', () => {
  const fields = fieldsOf(
    obj({ a: num('', { minimum: 1 }), b: num('', { maximum: 9 }), n: { type: 'integer' }, name: { type: 'string' }, spec: { type: 'object' }, edges: { type: 'array', items: edge, minItems: 1 }, box: obj({ min: num(''), max: num('') }, ['min', 'max']) }, ['a', 'name', 'edges']),
  )
  assert.deepEqual(problemsOf(fields, {}), [{ path: 'a', why: 'needed' }, { path: 'name', why: 'needed' }, { path: 'edges', why: 'needed' }])
  assert.deepEqual(problemsOf(fields, { a: '0', b: '10', n: '1.5', name: 'x', spec: '{ no', edges: [3, 'near'], box: { min: '1' } }), [
    { path: 'a', why: 'min', min: 1 },
    { path: 'b', why: 'max', max: 9 },
    { path: 'n', why: 'whole' },
    { path: 'spec', why: 'json' },
    { path: 'edges.1', why: 'pick' },
    { path: 'box.max', why: 'needed' },
  ])
  assert.deepEqual(problemsOf(fields, { a: 'abc', name: 'x', edges: [1] }), [{ path: 'a', why: 'number' }])
})

test('an element by its number or its name: one of them is needed, though the schema asks for neither', () => {
  const fields = fieldsOf(obj({ axis: obj({ kind: one('element'), id: { type: 'integer', description: 'The element’s id.' }, name: { type: 'string' } }, ['kind']) }, ['axis']))
  assert.deepEqual(problemsOf(fields, {}), [{ path: 'axis.id', why: 'needed' }])
  assert.deepEqual([problemsOf(fields, { axis: { id: 4 } }), problemsOf(fields, { axis: { name: 'Bore' } })], [[], []])
})

test('a pick as the engine takes it', () => {
  const at = { pick: 'edge' }
  assert.deepEqual(pickedValue(at, { near: [10.20004, 4, 0], faces: null }), { through: { at: [10.2, 4, 0], within: 0.5 } })
  assert.equal(pickedValue(at, { near: [1, 2, 3], value: 7, body: 2 }), 7)
  assert.equal(pickedValue({ pick: 'face' }, { face: 12, at: [0, 0, 0] }), 12)
  assert.deepEqual(pickedValue({ pick: 'point' }, { point: [1, 2, 3], on: 'scan' }), [1, 2, 3])
  assert.equal(pickedValue({ pick: 'normal' }, { face: 1, at: [0, 0, 0], normal: null }), undefined)
  const plane = { oneOf: [{ type: 'string', description: 'A plane by name: "XY", "YZ", "XZ".' }, obj({ kind: one('oriented'), point: vec(3, 'mm'), normal: vec(3, '') }, ['kind', 'point', 'normal']), obj({ kind: one('bodyFace'), body: ref('body'), face }, ['kind', 'body', 'face'])] }
  const [f] = fieldsOf(obj({ plane }))
  assert.equal(f.pick, 'plane')
  const top = { face: 3, at: [0, 0, 5], normal: [0, 0, 1] }
  assert.deepEqual(pickedValue(f, top), { kind: 'oriented', point: [0, 0, 5], normal: [0, 0, 1] })
  assert.deepEqual(pickedValue(f, { ...top, body: 2, value: 8 }), { kind: 'bodyFace', body: 2, face: 8 })
  assert.deepEqual(trip([f], { plane: 'XY' }), { plane: 'XY' })
})

test('a surface’s open edge is found on the surface, not on the solid beside it', async () => {
  const asked = []
  const call = async (tool, args) => {
    asked.push(tool)
    if (tool === 'reverse_body_probe') return { ok: true, json: { points: [{ distance: 0, body: { id: 2 }, face: { index: 4 } }] } }
    return { ok: true, json: { bodies: [{ id: 5, edgeList: [{ index: 7, faces: [1, 0], fingerprint: { kind: 'line' } }, { index: 3, faces: [0], fingerprint: { kind: 'line', origin: 5 } }] }] } }
  }
  const rim = { near: [60, 15, 20], faces: null, open: 5 }
  assert.deepEqual(await pickResolver(call)('edge', rim), { ...rim, body: 5, value: 3 })
  assert.deepEqual((await pickResolver(call, { fingerprint: true })('edge', rim)).value, { kind: 'line', origin: 5 })
  assert.ok(!asked.includes('reverse_body_probe'), 'which knows solids alone')
  assert.equal(await pickResolver(async () => ({ ok: true, json: { bodies: [{ id: 2, edgeList: [{ index: 7, faces: [1, 4] }] }] } }))('edge', rim), null)
})

test('a pick in short', () => {
  assert.deepEqual(shortPick('face', 12), { what: 'face', n: 12 })
  assert.deepEqual(shortPick('edge', { through: { at: [10.2, 4, 0], within: 0.5 } }), { what: 'edgeNear', at: '10.2, 4, 0' })
  assert.deepEqual(shortPick('face', { kind: 'plane', near: { at: [0, 0, 0], radius: 1 } }), { what: 'query' })
})

test('a pick found on the engine’s body, by its number or its fingerprint', async () => {
  const asked = []
  const call = async (tool, args) => {
    asked.push([tool, args])
    if (tool === 'reverse_body_probe') return { ok: true, json: { points: [{ body: { id: 2, name: 'Solid 1' }, face: { index: 4 } }] } }
    if (args.where.faces) return { ok: true, json: { bodies: [{ faceList: [{ index: 4, fingerprint: { kind: 'plane' } }] }] } }
    return { ok: true, json: { bodies: [{ edgeList: args.where.through.within >= 0.5 ? [{ index: 11 }] : [] }] } }
  }
  assert.equal((await pickResolver(call)('face', { face: 1, at: [0, 0, 0] })).value, 4)
  assert.deepEqual((await pickResolver(call, { fingerprint: true })('face', { face: 1, at: [0, 0, 0] })).value, { kind: 'plane' })
  assert.deepEqual(await pickResolver(call)('edge', { near: [0, 0, 0], faces: null }), { near: [0, 0, 0], faces: null, body: 2, value: 11 })
  assert.equal(await pickResolver(async () => ({ ok: false }))('face', { at: [0, 0, 0] }), null)
})

test('a kind’s schema put together from the engine’s answers in parts', async () => {
  const answers = {
    '': { kind: 'k', fields: { kind: { required: true }, plane: {}, inner: { what: 'Too long.' } }, example: { kind: 'k' } },
    kind: { schema: one('k') },
    plane: { schema: { $ref: '#/$defs/plane' } },
    inner: { what: 'Pieces.', fields: { line: {} } },
    'inner.line': { schema: obj({ kind: one('line') }, ['kind']) },
    def: { schema: { ...obj({ up: { $ref: '#/$defs/up' } }), $defs: { up: { type: 'string', enum: ['x', 'y'] } } } },
  }
  const ask = async ({ field = '', def }) => answers[def ? 'def' : field]
  const { schema, example } = await wholeSchema(ask, 'k')
  assert.deepEqual(example, { kind: 'k' })
  assert.deepEqual(schema.required, ['kind'])
  assert.deepEqual(fieldsOf(schema).map((f) => f.kind), ['choice', 'group', 'json'])
  assert.deepEqual(Object.keys(await sharedDefs(ask, ['plane'])).sort(), ['plane', 'up'])
})

test('a field the schema calls optional can be asked for, and a shape only begun is opened as that shape', () => {
  const schema = obj({
    radius: num('mm'),
    axis: { oneOf: [obj({ kind: one('element'), id: num('An id.') }, ['kind']), obj({ kind: one('point'), face, at: vec(3, 'mm') }, ['kind', 'face'])] },
    region: { oneOf: [{ type: 'array', items: { type: 'integer' } }, obj({ box: obj({ min: vec(3, 'mm') }, ['min']) }, ['box'])] },
  })
  const fields = fieldsOf(schema, { hints: { need: ['radius'] } })
  assert.deepEqual(fields.map((f) => f.required), [true, false, false])
  assert.deepEqual(problemsOf(fields, startOf(fields)), [{ path: 'radius', why: 'needed' }])
  const raw = rawOf(fields, { axis: { kind: 'point' }, region: { box: {} } })
  assert.deepEqual([raw.axis.variant, raw.region.variant], [1, 1])
  assert.deepEqual(valueOf(fields, raw).axis, { kind: 'point' })
  // One that is no shape's is still kept as it came.
  assert.ok(rawOf(fields, { axis: { kind: 'moon' } }).axis instanceof Kept)
})

test('one body by its number or name, or several: a choice from the list, or a list of them', () => {
  const [f] = fieldsOf(obj({ tool: { oneOf: [num('The body’s id.'), { type: 'string', description: 'Its name.', minLength: 1 }, { type: 'array', items: ref('body'), minItems: 1 }], description: 'A body by id or name, or a list of them.' } }, ['tool']))
  assert.equal(f.kind, 'either')
  assert.deepEqual(f.variants.map((v) => [v.field.kind, v.field.list]), [['choice', 'bodies'], ['list', undefined]])
  assert.deepEqual(trip([f], { tool: 64 }), { tool: 64 })
  assert.deepEqual(trip([f], { tool: [64, 70] }), { tool: [64, 70] })
})

test('what a changed feature sends: what differs, its formulas with it, a formula let go only where its number stays', () => {
  const was = { id: 7, radius: 1, depth: 4.68, exprs: { depth: 'wall' } }
  assert.deepEqual(changesOf(was, { ...was }, 'exprs'), {})
  assert.deepEqual(changesOf(was, { ...was, radius: 2 }, 'exprs'), { radius: 2, exprs: { depth: 'wall' } })
  assert.deepEqual(changesOf(was, { id: 7, radius: 1, depth: 3 }, 'exprs'), { depth: 3, exprs: { depth: null } })
  assert.deepEqual(changesOf(was, { id: 7, radius: 1 }, 'exprs'), { depth: null })
  assert.deepEqual(changesOf({ radius: 1 }, { radius: 1, exprs: { radius: 'wall' } }, 'exprs'), { exprs: { radius: 'wall' } })
})

test('a place in a sketch is two numbers side by side, though the schema allows a third; one that has it is kept', () => {
  const [center, size] = fieldsOf({ type: 'object', properties: { center: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3, description: 'Its centre, [u, v] mm.' }, size: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Its width along u and its height along v, mm.' } } })
  assert.deepEqual(center.tuple, ['U', 'V'])
  assert.deepEqual(size.tuple, ['U', 'V'])
  assert.ok(fieldRaw(center, [1, 2, 3]) instanceof Kept)
})

// ---- What a tool's box sends, and a refusal read (tool-run.js)

test('a ribbon entry’s places and hidden fields are put into what the tool takes', () => {
  const entry = { tool: 'element_fit', preset: { kind: 'plane' }, hide: ['kind'], places: { at: 1 } }
  assert.deepEqual(argsFor(entry, { at: [1, 2, 3] }), { kind: 'plane', at: { point: [1, 2, 3] } })
  assert.deepEqual(argsFor({ places: { at: 3 } }, { at: [[1, 2, 3], [4, 5, 6]] }), { at: [{ point: [1, 2, 3] }, { point: [4, 5, 6] }] })
  assert.deepEqual(argsFor({ kind: 'sketch', args: ({ shapes, ...o }) => ({ ...o, sketch: { shapes } }) }, { plane: 'XY', shapes: [] }), { kind: 'sketch', plane: 'XY', sketch: { shapes: [] } })
})

test('a refusal is read into the fields it names, without what is said to programs', () => {
  assert.deepEqual(refusalOf('input.feature.radius: expected a number; input.feature.radius: must be more than 0 — reverse.feature.schema { "kind": "hole" } gives the fields.', { kind: 'hole' }), [{ path: 'radius', text: 'must be more than 0' }])
  assert.deepEqual(refusalOf('input.at.point[1]: expected a number', { places: { at: 1 } }), [{ path: 'at.1', why: 'number' }])
  assert.deepEqual(refusalOf('There is no element 1.'), [{ text: 'There is no element 1.' }])
  assert.equal(plainly('Too small (reverse.body.check lists such faces); take it off. (Filleting: operation failed [faulty edges: 36000])'), 'Too small; take it off.')
})

test('a sketch with several closed regions: which there are, each to be chosen, and no JSON', () => {
  const said = 'Sketch 57 has 2 closed regions — say which in regions ("all", "largest", their keys, or a point inside each): [{"key":"5@25.00,5.00","area":12.55,"inside":[25,5],"holes":0,"min":[23,3],"max":[27,7]},{"key":"1.2.3.4@25.00,5.00","area":87.45,"inside":[21.5,5.123456],"holes":1,"min":[20,0],"max":[30,10]}]'
  const [p, ...others] = refusalOf(said, { kind: 'extrude' }, ['sketchId', 'regions'])
  assert.deepEqual(others, [])
  assert.deepEqual([p.path, p.text], ['regions', 'Sketch 57 has 2 closed regions. Choose which to use.'])
  assert.deepEqual(p.offers.map((o) => [o.size, o.holes, o.value]), [[[10, 10], 1, { at: [21.5, 5.1235] }], [[4, 4], 0, { at: [25, 5] }]], 'the largest first')
  // A tool with no such field: said all the same, without the rows.
  assert.doesNotMatch(refusalOf(said)[0].text, /[{}]|"key"/)
})

test('a refusal finds its field by the words it starts with, or by what it counts; the checker’s own words are put plainly', () => {
  assert.deepEqual(refusalOf('sheet: Plate is a solid.', null, ['sheet']), [{ path: 'sheet', bare: true, text: 'Plate is a solid.' }])
  assert.deepEqual(refusalOf('sheet: Plate is a solid.'), [{ text: 'sheet: Plate is a solid.' }])
  assert.deepEqual(refusalOf('Through two points takes 2 source elements (Point A, Point B), not 1.', null, ['refs', 'params']), [{ path: 'refs', bare: true, text: 'Through two points takes 2 elements (Point A, Point B), not 1.' }])
  assert.deepEqual(refusalOf('input.feature.body: required'), [{ path: 'body', why: 'needed' }])
  assert.deepEqual(refusalOf('input.set.radius: not a known field — the fields here: kind, sketchId'), [{ path: 'radius', text: 'It has no “Radius”.', bare: true }])
  assert.doesNotMatch(refusalOf('input.feature.regions: expected one of string, { at }, array')[0].text, /string|array|\{/)
})

test('an engine’s message loses its tools, its JSON and its kernel’s errors, and keeps the rest', () => {
  assert.equal(plainly('Plate has no edge 99 — it has 12; reverse.body.describe lists them.'), 'Plate has no edge 99 — it has 12.')
  assert.equal(plainly('It is too thin. (Shelling: the kernel refused (shellWithHistory: operation failed))'), 'It is too thin.')
  assert.equal(plainly('0.6 mm on face 31 (cylinder, made by Counterbore (feature 74)); or cut an inner body (a sketch\'s inset, offsetBody).'), '0.6 mm on face 31 (cylinder, made by Counterbore); or cut an inner body (a sketch\'s inset, offset body).')
  assert.equal(plainly('Sketch the profile square to it — the plane { kind: "world", axis: "x", offset: 20 } is square to it there.'), 'Sketch the profile square to it — the YZ plane at X = 20 mm is square to it there.')
  assert.equal(plainly('Name the numbers (angleDeg, extent.to).'), 'Name the numbers (angle, “Extent › To”).')
  assert.match(plainly('The offsetBody is missing something it needs — see the feature’s fields.'), /^Something it needs is missing/)
  assert.equal(plainly('The face given a wall of 4.00 mm is gone (was: plane 1200 mm² at (30.0, 0.0, 15.0)).'), 'The face given a wall of 4.00 mm is gone (was: plane 1200 mm² at (30.0, 0.0, 15.0)). Pick it again in the feature’s box, or undo the change above it.')
  assert.match(plainly('Reading the faces: out of memory: the WebAssembly memory could not grow'), /^The engine ran out of memory/)
  assert.equal(plainly('The edge does not round at 50 mm — drawn red on the part. Try less.'), 'The edge does not round at 50 mm. Try less.')
  // A person's own words are left: a file, a name in quotes.
  for (const own of ['The file scan.stl is empty.', 'There is no parameter “angleDeg”.', 'iPhone holder does not build.']) assert.equal(plainly(own), own)
})

test('what the scan’s, the review’s and the import’s tools say, put plainly', () => {
  assert.equal(plainly('Patch network 1 (step 18) did not build within the 1 s it was given (limit).'), 'Patch network 1 did not build within the 1 s it was given.')
  assert.equal(plainly('Pattern 1 (step 20, Checking the body) did not finish in 300 s: the kernel was started again. Change it before you build it again (reverse.feature.update { feature: "Pattern 1" }).'), 'Pattern 1 did not finish in 300 s: the kernel was started again. Change it before you build it again.')
  assert.equal(plainly('weakDeg (100) is over strongDeg (5) — a crease is followed on at a fold no larger than the one it starts on.'), '“Weak” (100°) must be smaller than “Strong” (5°).')
  assert.equal(plainly('Reading STEP: importStep: no shapes found in STEP data'), 'There is no shape in this file to bring in.')
  assert.equal(plainly('not compared yet — reverse.body.volume_compare: how much material is wrong'), 'not compared yet.')
  assert.equal(shortHelp('T, ± mm; the plan’s T by default.'), '')
  assert.equal(labelOf('withinT'), 'Within tolerance')
})

test('a section that does not stand on its path, and a path too tight for it, are told with what puts them right (PARITY.md X17)', () => {
  const start = 'Row line starts at (-55, 5, 8) and leaves along (1, 0, 0) — reverse.plane.along_path { path: { curve } } gives the plane square to it there.'
  assert.match(plainly(`Fat's plane stands 21.0° off square to it where it starts, more than the 15° it is turned by. ${start}`), /^“Fat” is 21\.0° off square to the start of “Row line” \(15° at most\)\. .*“With a sketch across its start”/)
  assert.match(plainly(`Fat's plane lies 9 mm off it where it starts, more than the profile's own reach of 3 mm. ${start}`), /^“Fat” lies 9 mm from the start of “Row line”\. .*“With a sketch across its start”/)
  assert.match(plainly(`Fat's profile stands 9 mm aside of it where it starts and reaches only 3 mm. ${start}`), /^“Fat” lies 9 mm from the start of “Row line”\. /)
  assert.match(plainly('Way bends to a radius of 16.14 mm at (13.4, 10.7, 15) and the section reaches 27.51 mm to the inside of it: it would fold through itself there. A smaller profile, or a gentler path.'), /^“Way” bends to a radius of 16\.14 mm, the section reaches 27\.51 mm inwards\. Take a smaller section .*“One smooth curve”.* It is at \(13\.4, 10\.7, 15\)\.$/)
  assert.equal(plainly('The face has 2 rims: this is the longest. A point beside another picks that one (near).'), 'The face has 2 rims: this is the longest. A click beside another picks that one.')
  assert.equal(plainly('The surface ends 31.43 mm from the curve at (-45, 11, 8): there is nothing to carry it on over.'), 'The surface ends 31.43 mm from the curve at (-45, 11, 8). Take a smaller distance or the other side, or a curve further from the edge.')
  assert.match(plainly('Way turns a corner of 7.0° at (1, 2, 3): a section cannot follow it round. Round the corner — a curve’s smooth: true runs through it — or sweep each side of it on its own and join them.'), /^“Way” turns a corner of 7\.0° at \(1, 2, 3\), .*“One smooth curve”/)
})

test('an answer as a person reads it: no tool of the engine’s, no guide to read and no plan to set, what was given left as it is', () => {
  const said = forPerson({
    next: 'reverse.feature.refit { feature: 64 }',
    target: null,
    targetWhy: 'no plan set: reverse.plan.set names one',
    note: 'Curved runs are read as flats. element.fit_marked fits one.',
    name: 'scan.heightmap test',
    fileName: 'scan_qa.stl',
    findings: ['nearParallel 0.65° at Solid 1', 'reverse.sketch.edit puts it right'],
    count: 0,
  })
  assert.deepEqual(said, { note: 'Curved runs are read as flats.', name: 'scan.heightmap test', fileName: 'scan_qa.stl', findings: ['Near parallel 0.65° at Solid 1'], count: 0 })
  assert.equal(forPerson({ say: 'tell the person' }), undefined)
  assert.deepEqual(forPerson({ rows: [] }), { rows: [] })
})

test('a caliper’s width: said as a dimension is; too few points under a jaw make it a bound, the other way in a gap', () => {
  const seen = { id: 3, label: 'Caliper, inside', unit: 'mm', value: 5.98, title: '', type: 'caliper', detail: 'mean 6.012 mm' }
  assert.match(caliperSaid({ dimension: seen })[0].head, /^Caliper, inside: 5\.98/)
  assert.match(caliperSaid({ dimension: seen })[0].rest, /^mean 6\.012 mm\. It rests on the scan’s highest points/i)
  const [bound] = caliperSaid({ dimension: { ...seen, atMost: 'Too few points under jaw B.', verdict: { pass: null, over: 0, allowance: 'limit 6.1 mm' } } })
  assert.match(bound.head, /: ≤ 5\.98/)
  assert.match(bound.rest, /cannot be told: 6\.1 mm\..*Too few points under jaw B\./)
  assert.deepEqual(caliperSaid(null), [])
})

test('a feature fitted again: what it was and what the scan gives, first', () => {
  const answer = (was, value) => ({ feature: { name: 'Lug pad' }, was: { 'extent.to': was }, fitted: { 'extent.to': { value, points: 950, rms: 0.0001 } } })
  const [x] = refitSaid(answer(11, 13.001))
  assert.match(x.head, /^Lug pad: 11(\.000)? mm before, 13\.001 mm fitted$/)
  assert.match(x.rest, /950 points of the scan\.$/)
  assert.match(refitSaid(answer(8.4163, 8.4161))[0].head, /8\.416 mm fitted, the same as before$/)
  assert.deepEqual(refitSaid(null), [])
})

test('a dimension measured: what it is and between what; its limit kept or not; the engine’s own names left out', () => {
  // As the engine (0.15.11) answers for two fitted planes.
  const dimension = { id: 1, name: 'Distance 1', type: 'dist-plane-plane', family: 'dimension', title: 'Plane 1 → Plane 2', refs: [26, 27], label: 'Plane distance', value: 10.4, unit: 'mm', display: '10.400 mm', visible: true, range: [10.396, 10.407], detail: 'Planes 0.02° off parallel · surface to surface 10.396 – 10.407 mm' }
  assert.deepEqual(dimensionSaid({ dimension }), [{ head: 'Plane distance: 10.400 mm', rest: 'Plane 1 → Plane 2. Planes 0.02° off parallel, surface to surface 10.396 – 10.407 mm.' }])
  const [angle] = dimensionSaid({ dimension: { label: 'Plane angle', unit: '°', value: 89.987, title: 'Plane 1 → Plane 3', verdict: { pass: false, over: 0.003, allowance: 'limit 0.01°', alarm: '0.003° over the limit' } } })
  assert.deepEqual(angle, { head: 'Plane angle: 89.99°', rest: 'Plane 1 → Plane 3. Outside its limit: 0.01°. 0.003° over the limit.' })
  assert.deepEqual(dimensionSaid(null), [])
  // A run-out the scan did not show whole (b1780c5): the least it can be, and within its limit neither kept nor broken.
  const seen = { label: 'Total run-out', unit: 'mm', value: 0.0412, title: 'Seat ⌰ Journal', atLeast: '9 of 24 sections were not seen all the way round: the run-out is at least this.' }
  const [open] = dimensionSaid({ dimension: { ...seen, verdict: { pass: null, over: 0, allowance: 'limit 0.05 mm', untold: 'cannot be told: too little was seen to say it passes' } } })
  assert.deepEqual(open, { head: 'Total run-out: ≥ 0.041 mm', rest: 'Seat ⌰ Journal. Whether it is within its limit cannot be told: 0.05 mm. Too little was seen to say it passes. 9 of 24 sections were not seen all the way round: the run-out is at least this.' })
  assert.match(dimensionSaid({ dimension: { ...seen, verdict: { pass: false, over: 0.001, allowance: 'limit 0.04 mm' } } })[0].rest, /Outside its limit: 0\.04 mm\./)
  assert.match(dimensionSaid({ dimension: { ...seen, atLeast: undefined, verdict: { pass: true, over: 0, allowance: 'limit 0.05 mm' } } })[0].rest, /Within its limit: 0\.05 mm\./)
  // The noise is in it, and said: outside its limit need not be the part's own.
  assert.match(dimensionSaid({ dimension: { ...seen, type: 'runout-total', verdict: { pass: false, over: 0.001, allowance: 'limit 0.04 mm' } } })[0].rest, /Outside its limit: 0\.04 mm\..* with the scan’s own noise in it: the part itself can be better\.$/)
  assert.doesNotMatch(dimensionSaid({ dimension: { ...seen, type: 'loc-position' } })[0].rest, /noise/)
  // An answer with neither is no pass and no failure either.
  assert.doesNotMatch(dimensionSaid({ dimension: { ...seen, verdict: { allowance: 'limit 0.05 mm' } } })[0].rest, /Within|Outside/)
  assert.deepEqual(['dist-point-plane', 'angle-axis-axis', 'size-diameter', 'form-flatness', 'loc-coaxiality', 'loc-position', 'form-straightness', 'form-straightness-axis', 'runout-total'].map((x) => fieldsOf({ type: 'object', properties: { type: { type: 'string', enum: [x, 'b'] } } })[0].choices[0].label), ['Distance, point to plane', 'Angle, axis to axis', 'Diameter', 'Flatness', 'Coaxiality', 'Position', 'Straightness', 'Straightness of an axis', 'Total run-out'])
  // The ways a reference point is held.
  assert.deepEqual(fieldsOf({ type: 'object', properties: { hold: { type: 'string', enum: ['xyz', 'xz', 'y'] } } })[0].choices.map((c) => c.label), ['X, Y and Z', 'X and Z', 'Y'])
  assert.deepEqual(fieldsOf({ type: 'object', properties: { edge: { type: 'string', enum: ['u0', 'u1', 'v0', 'v1'] } } })[0].choices.map((c) => c.label), ['Edge 1', 'Edge 2', 'Edge 3', 'Edge 4'])
})

test('a dimension with its ±, and why one has none (Y94)', () => {
  const d = { type: 'dist-plane-plane', label: 'Plane distance', unit: 'mm', value: 10.4, title: 'Plane 1 → Plane 2' }
  const [x] = dimensionSaid({ dimension: d }, { trust: { u: 0.0121, scanner: true } })
  assert.equal(x.head, 'Plane distance: 10.400 mm ± 0.013 mm', 'rounded up')
  assert.match(x.rest, /95 in 100: .* the scanner’s error by its last check\.$/)
  assert.match(dimensionSaid({ dimension: d }, { trust: { u: 0.0121, scanner: false } })[0].rest, /No check of the scanner is on record, so its own error is not in it\.$/)
  assert.match(dimensionSaid({ dimension: { ...d, unit: '°', value: 89.99 } }, { trust: { u: 0.0001 } })[0].head, /89\.99° ± 0\.01°$/)
  // A limit its ± reaches over: neither kept nor broken, whatever the bare value says.
  const over = { ...d, verdict: { pass: false, over: 0.004, allowance: 'nominal 10.300 mm +0.1 mm / −0.1 mm', alarm: '0.004 mm over the upper limit' } }
  const [untold] = dimensionSaid({ dimension: over }, { trust: { u: 0.02, verdict: 'untold' } })
  assert.match(untold.rest, /cannot be told, its ± reaches over it: nominal 10\.300 mm/)
  assert.doesNotMatch(untold.rest, /over the upper limit/)
  assert.match(dimensionSaid({ dimension: over }, { trust: { u: 0.001, verdict: 'out' } })[0].rest, /Outside its limit: .*over the upper limit/)
  const [none] = dimensionSaid({ dimension: d }, { trust: { why: 'cut' } })
  assert.equal(none.head, 'Plane distance: 10.400 mm')
  assert.match(none.rest, /No ±: the fit left out points/)
  assert.equal(whyNone({ why: 'kind' }), '')
  assert.deepEqual(elementWords({ used: 5210, sigma: 0.0123, coverage: { roundDeg: 183.4 }, sizes: { diameter: { value: 10.0021, u: 0.0034 } }, place: 0.002, lean: 0.031, scanner: true }).slice(0, 3), ['5210 points, 0.012 mm of scatter, 183° of it seen', 'Ø 10.002 mm ± 0.004', 'Its place ± 0.002 mm, its direction ± 0.04°'])
  assert.deepEqual(elementWords(null), [])
})

test('a scan laid on reference points: how well as a whole, each by itself, one only read said to be', () => {
  // As align_references (b1780c5) answers.
  const references = [
    { name: 'Sphere 1', nominal: [0, 0, 10], hold: 'xyz', weight: 1, held: 0.0312, off: [0.03, -0.0086, 0] },
    { name: 'Point 2', nominal: [120, 0, 10], hold: 'z', weight: 0, held: 0, off: [0.2, 0, -0.05] },
  ]
  assert.deepEqual(referencesSaid({ rms: 0.0213, references }), [{ head: 'The scan lies on its reference points to 0.021 mm (RMS).', rest: 'Sphere 1: 0.031 mm off where it is held (X 0.030 mm, Y -0.009 mm, Z 0.000 mm). Point 2, read only: off by X 0.200 mm, Y 0.000 mm, Z -0.050 mm.' }])
  assert.deepEqual(referencesSaid(null), [])
})

test('a round tried: the sizes that build, those that do not, and that nothing was kept; the kernel’s own words left out', () => {
  const ok = (size) => ({ size, builds: true, closed: true, valid: true, faces: 44, ms: 49 })
  const bad = { size: 20, builds: false, closed: false, valid: false, faces: 0, ms: 27, message: 'Filleting: operation failed [faulty edges: 27443]' }
  const kept = 'Nothing was kept; what comes after the feature was not built.'
  assert.deepEqual(roundsSaid({ feature: { id: 80, name: 'Fillet 1' }, tries: [ok(0.3), ok(3), ok(0.8), bad], largest: 3, status: `Builds at 0.3, 3, 0.8. Fails at 20. ${kept}` }), [
    { head: 'It builds at 0.3, 3, 0.8 mm.', rest: 'The largest that builds is 3 mm.' },
    { head: 'It does not build at 20 mm.', rest: 'Nothing was kept: the part is as it was.' },
  ])
  // Earlier rounds in its way, and one there was no time for.
  const met = '1 of its 2 edges meet faces of earlier rounds: Fillet 1 (1 edge, faces there as small as 0.5 mm²). Fillet 1\'s faces are too small for a size of 2, and likely what holds it back: suppress it, or move it below this round (reverse.feature.move), and try again.'
  const lines = roundsSaid({ tries: [{ ...bad, size: 2 }, { size: 4, tried: false }], status: `Builds at none tried. Fails at 2. Not tried, out of time: 4. ${met} ${kept}` })
  assert.deepEqual(lines.map((x) => x.head), ['It does not build at 2 mm.', 'There was no time to try 4 mm.'])
  assert.equal(lines[1].rest, `${met.replace(' (reverse.feature.move)', '')} Nothing was kept: the part is as it was.`)
  assert.deepEqual(roundsSaid(null), [])
})

test('a comparison whose box holds none of the scan says so', () => {
  const box = { within: { min: [500, 500, 500], max: [600, 600, 600] } }
  assert.match(nothingRead({ score: { read: 0 } }, box), /^None of the scan/)
  assert.match(nothingRead({ read: 0 }, box), /^None of the scan/)
  assert.deepEqual([nothingRead({ read: 9 }, box), nothingRead({ read: 0 }, {}), nothingRead(null, box)], ['', '', ''])
})

test('a long text: its first sentence and how far it would go first, the whole of it behind', () => {
  assert.deepEqual(folded('Too small.'), { head: 'Too small.', rest: '' })
  const why = `A wall of 0.6 mm does not fit the body even with no face opened: the body is thinner than two walls at (2.07, 1.25, 6.62)${', and there'.repeat(12)}. It hollows at a wall of up to 0.3 mm. Shell before the cut instead.`
  assert.deepEqual(folded(why), { head: 'A wall of 0.6 mm does not fit the body even with no face opened. It hollows at a wall of up to 0.3 mm.', rest: why })
  const list = folded(`There is no such size (see: the table): ${'M1, '.repeat(80)}`)
  assert.equal(list.head, 'There is no such size (see: the table).')
})

test('what is said of a field: the first sentence, for a person', () => {
  assert.equal(shortHelp('mm along the normal where it starts; negative is behind.'), 'Along the normal where it starts.')
  assert.equal(shortHelp('A body, by id or name. A feature that made several.'), 'A body.')
  assert.equal(shortHelp('With "fit": how far from each edge the scan is read, mm, as reverse.body.fillet_read takes it — it caps.'), 'With "fit": how far from each edge the scan is read, mm.')
  assert.deepEqual(['mm.', 'mm² — a', 'Degrees.', '', undefined].map((x) => shortHelp(x)), ['', 'A.', '', '', ''])
  assert.ok(shortHelp(`A plane ${'and another '.repeat(40)}`).length <= 160)
})

test('the number a failed build speaks of is found in the form', () => {
  assert.equal(fieldSpokenOf('The edge does not round at 500 mm — it is the edge.', { radius: 500, chain: true }), 'radius')
  assert.equal(fieldSpokenOf('It does not round at 1500 mm.', { radius: 500 }), null)
  assert.equal(fieldSpokenOf('No room for 2.5 mm.', { extent: { to: 2.5 } }), 'extent.to')
})

// ---- Slips of the hand (slips.js)

const pattern = obj(
  {
    body: ref('body'),
    mode: { type: 'string', enum: ['circular', 'linear'] },
    axis: { type: 'string' },
    count: { type: 'integer', minimum: 2, description: 'Copies in all.' },
    step: num('Circular: the whole angle the copies span, degrees. Linear: the spacing, mm.', { exclusiveMinimum: 0 }),
    axis2: { type: 'string' },
    count2: { type: 'integer', minimum: 1, description: 'Rows along axis2.' },
    exprs: { type: 'object', additionalProperties: { type: 'string' } },
  },
  ['body', 'count'],
  { names: { field: 'exprs', slots: ['count', 'step', 'count2'] } },
)
const slipping = (schema, value, about = {}) => {
  const fields = fieldsOf(schema)
  return slipsOf(fields, rawOf(fields, value), { size: 35.7, bodies: [{ id: 64, name: 'Plate', faces: 43 }], ...about })
}

test('more copies than the engine holds are refused, many are asked about, few are let through', () => {
  const [few, many, mad] = [Math.floor(ASK / 43), Math.floor(ASK / 43) + 1, Math.ceil(MOST / 43) + 1]
  assert.deepEqual(slipping(pattern, { body: 64, count: few }), [])
  const asked = slipping(pattern, { body: 64, count: many })
  assert.deepEqual(asked.map((x) => [x.path, x.stop]), [['count', undefined]])
  assert.match(asked[0].text, new RegExp(`^That makes ${many} copies\\. `))
  assert.deepEqual(slipping(pattern, { body: 'Plate', count: mad }).map((x) => [x.path, x.stop]), [['count', true]])
  assert.match(slipping(pattern, { body: 64, count: 100000 })[0].text, /^That makes 100,000 copies\. .* 230 copies of this body at most\.$/)
  // A plainer body may have more of them.
  assert.deepEqual(slipping(pattern, { body: 64, count: many }, { bodies: [{ id: 64, faces: 6 }] }), [])
})

test('rows multiply the copies, but only where the second direction is given; a parameter counts by its value', () => {
  assert.deepEqual(slipping(pattern, { body: 64, count: 30, count2: 30 }), [])
  assert.deepEqual(slipping(pattern, { body: 64, count: 30, axis2: 'y', count2: 31 }).map((x) => [x.path, x.stop, /930/.test(x.text)]), [['count2', true, true]])
  const fields = fieldsOf(pattern)
  const raw = rawOf(fields, { body: 64, count: 2, exprs: { count: 'holes' } })
  assert.deepEqual(slipsOf(fields, raw, { bodies: [{ id: 64, faces: 43 }], parameters: [{ name: 'holes', value: 90000 }] }).map((x) => x.stop), [true])
})

test('the turns of a coil and of a thread are asked about where they are many', () => {
  const coil = obj({ angleDeg: num('Degrees turned.'), pitch: num('mm the profile climbs every turn.') })
  const thread = obj({ pitch: num('The pitch, mm.'), length: num('mm along the face.') })
  assert.deepEqual([slipping(coil, { angleDeg: 3600, pitch: 2 }), slipping(coil, { angleDeg: 36000 }), slipping(thread, { pitch: 1.75 }), slipping(thread, { pitch: 0.5, length: 40 })], [[], [], [], []])
  assert.deepEqual(slipping(coil, { angleDeg: 36000, pitch: -2 }).map((x) => [x.path, x.text]), [['angleDeg', 'That makes about 100 turns. Building them can take minutes.']])
  assert.deepEqual(slipping(thread, { pitch: 0.0175 }).map((x) => [x.path, x.text.slice(0, 33), x.stop]), [['pitch', 'That makes about 2040 turns. Buil', undefined]])
})

test('a pattern opened again: where they touch its body has their faces already, and what stood is not asked about', () => {
  const was = { body: 64, count: 60 }
  const about = { was, fused: true, bodies: [{ id: 64, faces: 60 * 43 }] }
  assert.deepEqual(slipping(pattern, was, about), [])
  assert.deepEqual(slipping(pattern, { body: 64, count: 30 }, about), [])
  assert.deepEqual(slipping(pattern, { body: 64, count: 61 }, about).map((x) => x.stop), [undefined])
  // Apart, each copy is a body of its own.
  assert.deepEqual(slipping(pattern, { body: 64, count: 400 }, { was, fused: false }).map((x) => x.stop), [true])
})

test('a size a hundred times the part, or under a micrometre, is asked about with the part’s own; angles and places next to nothing are not', () => {
  const s = obj({ depth: num('How deep, mm.'), angleDeg: num('Degrees turned.'), at: vec(3, 'A point, mm.'), extent: { oneOf: [obj({ kind: one('distance'), from: num(''), to: num('') }, ['kind', 'from', 'to']), obj({ kind: one('all') }, ['kind'])] } })
  const said = (value, about) => slipping(s, value, about).map((x) => [x.path, x.text])
  assert.deepEqual(said({ depth: 3500, angleDeg: 1e7, at: [0, 1e-9, 5], extent: { kind: 'distance', from: 0, to: -20 } }), [])
  assert.deepEqual(said({ extent: { kind: 'distance', from: 0, to: 1e10 } }), [['extent.to', '10,000,000,000 mm is 280,112,045 times the part’s largest side, 35.7 mm. Check the unit and the decimal point.']])
  assert.deepEqual(said({ depth: 0.0000004 }), [['depth', '0.0000004 mm is less than this app shows, 0.001 mm. The part’s largest side is 35.7 mm. Check the unit and the decimal point.']])
  assert.deepEqual(said({ at: [0, 0, 5000] }).map((x) => x[0]), ['at.2'])
  assert.deepEqual(said({ depth: 5000 }, { was: { depth: 5000 } }), [], 'what stood is not asked about')
  assert.deepEqual(said({ depth: 5000 }, { size: 0 }), [], 'nothing to compare it with')
  // An angle or a spacing, by the choice beside it.
  assert.deepEqual([slipping(pattern, { body: 64, count: 3, mode: 'circular', step: 360 }, { size: 1 }).length, slipping(pattern, { body: 64, count: 3, mode: 'linear', step: 360 }, { size: 1 }).length], [0, 1])
})

test('a slip is said in the unit sizes are shown in', () => {
  setSizes('in')
  try {
    assert.equal(slipping(obj({ depth: num('How deep, mm.') }), { depth: 25400 }, { size: 25.4 })[0].text, '1000 in is 1000 times the part’s largest side, 1 in. Check the unit and the decimal point.')
  } finally {
    setSizes('mm')
  }
})

test('a least above its greatest is put right, a box number by number, and a tool’s own from and to; an extrusion’s are left', () => {
  const s = obj({ within: obj({ min: vec(3, 'mm'), max: vec(3, 'mm') }), radius: obj({ min: num('mm'), max: num('mm') }), extent: obj({ from: num('mm'), to: num('mm') }), from: num('mm'), to: num('mm') })
  const fields = fieldsOf(s)
  const raw = rawOf(fields, { within: { min: [5, 0, 9], max: [1, 4, -2] }, radius: { min: 6, max: 2 }, extent: { from: 5, to: 0 }, from: 9, to: 1 })
  assert.deepEqual(putRight(fields, raw).map((x) => [x.path, ...x.keys]), [['', 'from', 'to'], ['within', 'min', 'max'], ['radius', 'min', 'max']])
  assert.deepEqual(valueOf(fields, raw), { within: { min: [1, 0, -2], max: [5, 4, 9] }, radius: { min: 2, max: 6 }, extent: { from: 5, to: 0 }, from: 1, to: 9 })
  assert.deepEqual(putRight(fields, raw), [])
  assert.deepEqual(putRight(fields, rawOf(fields, { radius: { min: 6 } })), [], 'one of them alone')
})

test('a box that makes several things leaves none where one fails, answers an error or throws', async () => {
  const run = async (fails) => {
    const part = { made: 0, changes: 0 }
    const add = () => (part.made++, part.changes++)
    const got = await allOrNone(async () => (add(), fails()), { seq: () => part.changes, back: () => ((part.made = 0), (part.changes += 1)) })
    return [part.made, got.why]
  }
  assert.deepEqual(await run(() => ({ ok: true, json: {} })), [1, null])
  assert.deepEqual(await run(() => ({ ok: false, error: 'no' })), [0, 'no'])
  assert.deepEqual(await run(() => ({ ok: true, json: { result: { status: 'failed', message: 'does not build' } } })), [0, 'does not build'])
  assert.deepEqual(await run(() => Promise.reject(new Error('thrown'))), [0, 'thrown'])
  // Nothing made: nothing to take back. A session that ended says so itself.
  let backs = 0
  await allOrNone(async () => ({ ok: false, error: 'no' }), { seq: () => 1, back: () => backs++ })
  assert.equal(backs, 0)
  await assert.rejects(allOrNone(async () => { throw Object.assign(new Error('over'), { code: 'ended' }) }, { seq: () => 1, back: () => backs++ }), /over/)
})
