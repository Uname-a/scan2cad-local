// SPDX-License-Identifier: AGPL-3.0-only
// Studio's ribbon as a list (public/studio/commands.js, STUDIO.md W22): every tool on it can be found, drawn and opened.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasIcon } from '../public/icons.js'

// The list asks the session what the engine can do, and the session reads its part from the page's address as it loads.
globalThis.location ??= { hash: '' }
const { COMMANDS, TABS, available, commandOf } = await import('../public/studio/commands.js')
const { session } = await import('../public/studio/session.js')
const { ON_A_BODY, wantsBody } = await import('../public/studio/needsbody.js')
const { argsFor, hintsFor, schemaFor } = await import('../public/studio/tool-run.js')
const { fieldsOf, problemsOf, rawOf } = await import('../public/studio/formmodel.js')
const { HELPED, helpsFor } = await import('../public/studio/fieldwords.js')

test('every tool of the ribbon has an id of its own, a tab there is, words, a picture, and one thing it does', () => {
  const tabs = TABS.map((x) => x.id)
  assert.equal(new Set(tabs).size, tabs.length)
  assert.ok(TABS.every((x) => x.label))
  assert.ok(COMMANDS.length > 60, 'the list was read')
  const ids = COMMANDS.map((c) => c.id)
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'each id once')
  const wrong = []
  for (const c of COMMANDS) {
    const no = (what) => wrong.push(`${c.id ?? c.label}: ${what}`)
    if (!c.id) no('no id')
    for (const tab of [c.tab, ...(c.also ?? [])]) if (!tabs.includes(tab)) no(`no tab "${tab}"`)
    if (c.also?.includes('main') && !c.mainGroup) no('on Main in no group')
    if (!c.label || !c.group || !c.tip) no('no label, group or tip')
    if (!hasIcon(c.icon)) no(`no icon "${c.icon}"`)
    const does = ['tool', 'kind', 'action'].filter((k) => c[k])
    if (does.length !== 1) no(`${does.join(' and ') || 'nothing'} to do, not one of tool, kind, action`)
  }
  assert.deepEqual(wrong, [])
  for (const tab of tabs) assert.ok(COMMANDS.some((c) => c.tab === tab || c.also?.includes(tab)), `nothing under ${tab}`)
})

test('a tool is found by its id; one this engine does not have is left out, and before a part is open none is', () => {
  assert.equal(commandOf('extrude').kind, 'extrude')
  assert.equal(commandOf('no-such'), null)
  assert.ok(COMMANDS.every(available))
  Object.assign(session, { tools: [{ name: 'scan_qa' }], kinds: ['extrude'] })
  assert.deepEqual(['scan-check', 'mesh-inspect', 'extrude', 'revolve', 'cutaway'].map((id) => available(commandOf(id))), [true, false, true, false, true])
})

test('the app’s own words on a tool’s fields: for tools of the ribbon, short, and over the engine’s', () => {
  assert.deepEqual(HELPED.filter((id) => !commandOf(id)), [])
  for (const id of HELPED) for (const [path, words] of Object.entries(helpsFor(id))) assert.ok(words.length <= 140, `${id} ${path}: ${words.length}`)
  assert.deepEqual(helpsFor('no-such'), {})
  const shell = commandOf('shell')
  const [thickness, spare] = fieldsOf({ type: 'object', properties: { thickness: { type: 'number', description: 'The wall, mm.' }, spare: { type: 'number', description: 'mm.' } } }, { hints: hintsFor(shell, (x) => x) })
  assert.deepEqual([thickness.said, thickness.help, thickness.unit], ['How thick the wall is.', 'The wall, mm.', 'mm'], 'what the engine says still gives the unit')
  assert.equal(spare.said, undefined)
})

test('a tool that works on a body says so while there is none, and only then', () => {
  assert.deepEqual([...ON_A_BODY].filter((id) => !commandOf(id)), [], 'each is a tool of the ribbon')
  const none = { bodies: [] }
  Object.assign(session, { state: none })
  assert.match(wantsBody(commandOf('round')), /there is none yet/)
  assert.deepEqual(['sketch-new', 'sketch-from-cut', 'extrude', 'fit-plane', 'cutaway'].map((id) => wantsBody(commandOf(id))), [null, null, null, null, null])
  Object.assign(session, { state: { bodies: [{ id: 1 }] } })
  assert.equal(wantsBody(commandOf('round')), null)
  Object.assign(session, { state: null })
})

test('a feature fitted again: the number its kind has is named, unless some are; for another kind the engine says', () => {
  const refit = commandOf('refit')
  const was = session.state
  session.state = { features: [{ id: 4, name: 'Round 1', kind: 'fillet' }, { id: 5, name: 'Plate', kind: 'extrude' }, { id: 6, name: 'Outline', kind: 'sketch' }] }
  assert.deepEqual(argsFor(refit, { feature: 4 }), { feature: 4, fields: ['radius'] })
  assert.deepEqual(argsFor(refit, { feature: 'Plate' }), { feature: 'Plate', fields: ['extent.to'] })
  assert.deepEqual(argsFor(refit, { feature: 4, fields: ['distance'] }), { feature: 4, fields: ['distance'] })
  assert.deepEqual(argsFor(refit, { feature: 6 }), { feature: 6 })
  session.state = was
})

test('a sweep asks for its path, unless it goes by points', () => {
  const sweep = commandOf('sweep')
  const engine = { type: 'object', required: ['profile'], properties: { profile: { type: 'number' }, path: { oneOf: [{ type: 'number' }, { type: 'string' }] }, route: { type: 'object', required: ['points', 'bendRadius'], properties: { points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, minItems: 2 }, bendRadius: { type: 'number' } } } } }
  const hints = hintsFor(sweep, (x) => x)
  const fields = fieldsOf(schemaFor(sweep, engine), { hints })
  const wrong = (held) => problemsOf(fields, rawOf(fields, held), hints.oneOf).map((p) => `${p.path} ${p.why}`)
  assert.deepEqual(fields.filter((f) => f.asked).map((f) => f.key), ['path'])
  assert.deepEqual(wrong({ profile: 1 }), ['path needed'])
  assert.deepEqual(wrong({ profile: 1, path: 2 }), [])
  assert.deepEqual(wrong({ profile: 1, route: { points: [[0, 0, 0], [0, 0, 9]], bendRadius: 2 } }), [])
  assert.deepEqual(wrong({ profile: 1, route: { bendRadius: 2 } }), ['route.points needed'])
})

test('a slot fitted and a caliper set: one place picked is enough, sent as the engine takes it; the second jaw may be left to it', () => {
  const place = { oneOf: [{ type: 'object', properties: { vertex: { type: 'integer' } } }, { type: 'object', properties: { point: { type: 'array' } } }] }
  const [slot, caliper] = ['fit-slot', 'caliper'].map(commandOf)
  assert.deepEqual(argsFor(slot, { at: [1, 2, 3] }), { kind: 'slot', at: { point: [1, 2, 3] } })
  assert.deepEqual(argsFor(caliper, { at: [1, 2, 3], mode: 'inside' }), { at: { point: [1, 2, 3] }, mode: 'inside' })
  assert.deepEqual(argsFor(caliper, { at: [1, 2, 3], opposite: [4, 5, 6] }).opposite, { point: [4, 5, 6] })
  const fields = fieldsOf(schemaFor(caliper, { type: 'object', required: ['at'], properties: { at: place, opposite: place } }), { hints: hintsFor(caliper, (x) => x) })
  assert.deepEqual(problemsOf(fields, rawOf(fields, {}), []).map((p) => p.path), ['at'])
  assert.deepEqual(problemsOf(fields, rawOf(fields, { at: [1, 2, 3] }), []), [])
})

test('extend: a surface, its edges picked in the view and how far; the four new ways to construct ask for what they are made of', () => {
  const extend = commandOf('extend')
  const pick = { oneOf: [{ type: 'integer', description: 'An edge’s index on the body.' }, { type: 'object', properties: { open: { type: 'boolean' }, through: { type: 'object' } } }] }
  const engine = { type: 'object', required: ['body', 'edges', 'distance'], properties: { body: { type: 'integer' }, edges: { type: 'array', items: pick, minItems: 1 }, distance: { type: 'number', exclusiveMinimum: 0 }, way: { type: 'string', enum: ['straight', 'curved'] } } }
  const fields = fieldsOf(schemaFor(extend, engine), { hints: hintsFor(extend, (x) => x) })
  assert.deepEqual(problemsOf(fields, rawOf(fields, {}), []).map((p) => p.path), ['body', 'edges', 'distance'])
  assert.equal(fields.find((f) => f.key === 'edges').item.pick, 'edge')
  assert.deepEqual(argsFor(extend, { body: 4, edges: [3], distance: 5, way: 'curved' }), { kind: 'extend', body: 4, edges: [3], distance: 5, way: 'curved' })
  const construct = commandOf('construct')
  for (const method of ['point-furthest', 'line-parallel-point', 'plane-mean', 'plane-furthest']) {
    assert.ok(construct.enums.method.includes(method), method)
    assert.ok(hintsFor(construct, (x) => x).oneOfWhen({ method }), `${method}: what it is made from`)
  }
})

test('one of several fields asked for: the first marked, and only while the tool cannot do without', () => {
  const num = { type: 'number' }
  const wrong = (id, properties, held) => {
    const entry = commandOf(id)
    const hints = hintsFor(entry, (x) => x)
    const fields = fieldsOf(schemaFor(entry, { type: 'object', properties }), { hints })
    return problemsOf(fields, rawOf(fields, held), !hints.oneOfWhen || hints.oneOfWhen(held) ? hints.oneOf : []).map((p) => p.path)
  }
  const extrude = { sketchId: num, face: { type: 'object', properties: { body: num } } }
  assert.deepEqual([wrong('extrude', extrude, {}), wrong('extrude', extrude, { sketchId: 1 }), wrong('extrude', extrude, { face: { body: 1 } })], [['sketchId'], [], []])
  assert.deepEqual(wrong('extract', { element: num, section: num }, {}), ['element'])
  assert.deepEqual(wrong('wrap', { surface: num, region: num }, { region: 2 }), [])
  assert.deepEqual(wrong('move-body', { translate: num, rotate: num, copy: { type: 'boolean' } }, {}), ['translate'])
  // A hole into a flat face is given a size; down a bore, or on a cylinder fitted, it has one.
  const was = session.state
  session.state = { elements: [{ id: 1, kind: 'cylinder' }, { id: 2, kind: 'line' }] }
  const hole = (axis, more = {}) => wrong('hole', { axis: { type: 'object', additionalProperties: true }, radius: num, insert: { type: 'string' } }, { axis, ...more })
  assert.deepEqual([hole({ kind: 'point', face: 3 }), hole({ kind: 'element', id: 2 })], [['radius'], ['radius']])
  assert.deepEqual([hole({ kind: 'point', face: 3 }, { insert: 'M3' }), hole({ kind: 'face', face: 3 }), hole({ kind: 'element', id: 1 })], [[], [], []])
  session.state = was
  // A position tolerance is of a place the drawing gives; no other kind has one.
  assert.deepEqual(['loc-position', 'loc-coaxiality', undefined].map((type) => wrong('dimension', { refs: { type: 'array', items: num }, type: { type: 'string' }, position: { type: 'object', properties: { x: num } } }, { refs: [1], ...(type ? { type } : {}) })), [['position'], [], []])
  assert.deepEqual([wrong('align-frame', { origin: num, z: num, x: num }, {}), wrong('align-frame', { origin: num, z: num, x: num }, { z: 3 })], [['origin'], []])
  assert.deepEqual(['line-two-points', 'line-coords', 'plane-symmetry'].map((method) => wrong('construct', { refs: { type: 'array', items: num }, method: { type: 'string' } }, { method })), [['refs'], [], []])
})

test('editing a patch network: networks alone to choose from, then its points and curves by number, the points marked where they lie', async () => {
  const entry = commandOf('network-edit')
  assert.equal(entry.lists.feature, 'networks')
  const asked = []
  const json = { nodes: [{ id: 2, at: [1, -20.04, 8] }, { id: 4, at: [5, 6, 7] }], curves: [{ id: 5, from: 2, to: 4 }] }
  const call = async (tool, args) => (asked.push([tool, args]), { ok: true, json })
  const got = await entry.offers(call, { feature: 93 })
  assert.deepEqual(asked, [['reverse_network_read', { feature: 93, detail: 'full' }]])
  assert.deepEqual(got.lists.nodes.map((x) => x.id), [2, 4])
  assert.match(got.lists.nodes[0].name, /^2 · 1(\.0)?, -20(\.0)?, 8(\.0)? mm$/)
  assert.equal(got.lists.curves[0].name, '5 · from point 2 to point 4')
  assert.deepEqual(got.marks.map((x) => [x.at, x.text]), [[[1, -20.04, 8], '2'], [[5, 6, 7], '4']])
  assert.deepEqual((await entry.offers(call, {})).lists, { nodes: [], curves: [] })
  assert.equal(asked.length, 1, 'nothing read while none is chosen')
})

test('a patch network by curves asks for a point in each region to fill', () => {
  const draw = commandOf('network-draw')
  const point = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }
  const engine = { type: 'object', required: ['curves'], properties: { curves: { type: 'array', items: point, minItems: 1 }, fill: { oneOf: [{ type: 'string', enum: ['all'] }, { type: 'array', items: point, minItems: 1 }] } } }
  const fields = fieldsOf(schemaFor(draw, engine), { hints: hintsFor(draw, (x) => x) })
  const fill = fields.find((x) => x.key === 'fill')
  assert.equal(fill.kind, 'list')
  assert.equal(fill.item.pick, 'point')
  assert.deepEqual(problemsOf(fields, rawOf(fields, { curves: [[0, 0, 0]] })).map((p) => p.path), ['fill'])
  assert.deepEqual(problemsOf(fields, rawOf(fields, { curves: [[0, 0, 0]], fill: [[1, 1, 0]] })), [])
})

test('replacing a face starts from the surface made last, and says how far the face moved; a split says how many faces came of it (PARITY.md X21)', async () => {
  const { startFor } = await import('../public/studio/tool-run.js')
  const was = session.state
  session.state = { bodies: [{ id: 2, name: 'Block', solid: true }, { id: 5, name: 'Dome', solid: false }, { id: 7, name: 'Other', solid: true }] }
  try {
    const [replace, split] = ['replace-face', 'split-face'].map(commandOf)
    assert.deepEqual(startFor(replace, { body: 2, faces: [4] }), { sheet: 5, body: 2, faces: [4] })
    assert.equal(startFor(replace, { sheet: 9 }).sheet, 9, 'one that is given stays')
    assert.equal(replace.told({ result: { replaced: { off: [4.03, 7.05], area: 10, healed: 4 } } }), 'The new face lies 4.03 mm to 7.05 mm off the old one. 4 faces beside it were healed over first.')
    assert.equal(replace.told({ result: { replaced: { off: [2, 2], area: 10 } } }), 'The new face lies 2.00 mm off the old one.')
    assert.equal(split.told({ result: { parted: { faces: 1, pieces: [{}, {}] } } }), 'It is 2 faces now.')
    assert.equal(split.told({ result: {} }), '')
  } finally {
    session.state = was
  }
})

test('the Mesh tab: every edit of it is one the server makes, left out where the engine has not the tool for it (PARITY.md X34, X35)', async () => {
  const { MESH_EDITS } = await import('../src/studiomesh.js')
  const edits = COMMANDS.filter((c) => c.tab === 'mesh')
  assert.equal(edits.length, 13)
  assert.deepEqual(edits.filter((c) => c.action !== c.id || !c.uses?.length).map((c) => c.id), [])
  // The brush smooths; the others are each an edit of their own.
  assert.deepEqual(edits.map((c) => c.id).filter((id) => id !== 'mesh-brush').sort(), Object.keys(MESH_EDITS).map((k) => `mesh-${k}`).sort())
  const was = session.tools
  session.tools = [{ name: 'mesh_smooth' }]
  assert.deepEqual(edits.filter(available).map((c) => c.id), ['mesh-smooth', 'mesh-brush'])
  session.tools = was
})

test('a sketch fitted again: what of it is not the scan’s is counted, joined ends not', async () => {
  const { ownWork } = await import('../public/studio/cutmaths.js')
  const sketch = { entities: [{ id: 1 }, { id: 2 }, { id: 3 }], constraints: [{ kind: 'coincident' }, { kind: 'coincident' }, { kind: 'length' }] }
  assert.deepEqual(ownWork({ sketch, fitted: { 1: 40, 2: 12 } }), { fitted: 2, drawn: 1, sized: 1 })
  assert.deepEqual(ownWork({}), { fitted: 0, drawn: 0, sized: 0 })
})
