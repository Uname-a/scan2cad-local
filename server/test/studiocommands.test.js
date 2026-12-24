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
