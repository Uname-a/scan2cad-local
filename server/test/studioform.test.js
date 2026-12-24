// SPDX-License-Identifier: AGPL-3.0-only
// Studio's form without the page (public/studio/formmodel.js, STUDIO.md W21): a schema of each construct the engine's
// schemas are made of read into fields, the value sent, a value opened and sent back whole, and what is wrong found.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXTRA, Kept, changesOf, fieldRaw, fieldsOf, labelOf, missingRefs, numberOf, pickResolver, pickedValue, problemsOf, rawOf, sharedDefs, shortPick, startOf, unitOf, valueOf, wholeSchema } from '../public/studio/formmodel.js'
import { folded, shortHelp } from '../public/studio/plaintext.js'
import { argsFor, fieldSpokenOf, plainly, refusalOf } from '../public/studio/tool-run.js'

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
  const says = { sketchId: 'Sketch', radiusMm: 'Radius', throughAll: 'Through all', angleDeg: 'Angle', distance2: 'Distance 2', op: 'Operation', dir: 'Direction', id: 'Id', max_move_mm: 'Max move', maxDeg: 'Max' }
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
  assert.match(plainly('Reading the faces: out of memory: the WebAssembly memory could not grow'), /^The engine ran out of memory/)
  assert.equal(plainly('The edge does not round at 50 mm — drawn red on the part. Try less.'), 'The edge does not round at 50 mm. Try less.')
  // A person's own words are left: a file, a name in quotes.
  for (const own of ['The file scan.stl is empty.', 'There is no parameter “angleDeg”.', 'iPhone holder does not build.']) assert.equal(plainly(own), own)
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
