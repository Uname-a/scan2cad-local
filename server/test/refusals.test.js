// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A model that keeps sending what the engine refuses: the engine's dotted tool names given as they are called, and
// a third refusal in a row told what to look up instead (Qwen3 30B A3B on the CP33 buffer, 30 Nov).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { argsRepaired, bananaCall, callableNames, engineTool, featureWrapped, refusedAgain, runAgent } from '../src/agent.js'

const def = (name) => ({ name, description: `${name}: see reverse.feature.schema { kind }.`, inputSchema: { type: 'object' } })

function fakeEngine(names, answer) {
  const calls = []
  const tools = new Map(names.map((n) => [n, def(n)]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      return answer(name, args)
    },
  }
}

const refusal = (message) => {
  throw Object.assign(new Error(message), { code: 'error' })
}

test('dotted names of the engine’s tools are given as they are called; anything else dotted is left', () => {
  const engine = fakeEngine(['reverse_feature_schema', 'reverse_body_fillet_read'], () => ({}))
  assert.equal(
    callableNames('input.feature.kind: expected one of "sketch" — reverse.feature.schema { kind: "extrude" } gives the fields.', engine),
    'input.feature.kind: expected one of "sketch" — reverse_feature_schema { kind: "extrude" } gives the fields.',
  )
  assert.equal(callableNames('read with reverse.body.fillet_read, e.g. on part.step', engine), 'read with reverse_body_fillet_read, e.g. on part.step')
  assert.equal(callableNames('reverse.parameter.add is not here', engine), 'reverse.parameter.add is not here')
  assert.equal(callableNames('as is', null), 'as is')
})

test('engineTool: a refusal and a listing name the tools as called; a dotted name called is run as its tool', async () => {
  const engine = fakeEngine(['reverse_feature_add', 'reverse_feature_schema', 'bananascan_batch'], (name) =>
    name === 'reverse_feature_add' ? refusal('invalid_input: input.feature.extent: required — reverse.feature.schema { kind: "extrude" } gives the fields.') : { text: '{"ok":true}', json: { ok: true }, images: [] },
  )
  const job = { dir: path.join(os.tmpdir(), 'scanlocal-refusals') }
  const run = (name, args) => engineTool({ engine, job, name, args })
  const r = await run('banana', { tool: 'reverse_feature_add', arguments: { feature: { kind: 'extrude' } } })
  assert.ok(r.isError)
  assert.match(r.content, /— reverse_feature_schema \{ kind: "extrude" \}/)
  assert.match((await run('banana_tools', { names: ['reverse_feature_add'] })).content, /see reverse_feature_schema \{ kind \}/)
  assert.ok(!(await run('banana', { tool: 'reverse.feature.schema', arguments: { kind: 'extrude' } })).isError)
  await run('banana_batch', { calls: [{ tool: 'reverse.feature.schema', arguments: { kind: 'hole' } }] })
  assert.deepEqual(engine.calls.slice(-2).map((c) => c.name), ['reverse_feature_schema', 'bananascan_batch'])
  assert.equal(engine.calls.at(-1).args.calls[0].tool, 'reverse_feature_schema')
  assert.ok((await run('banana', { tool: 'reverse.nothing.here', arguments: {} })).isError)
})

test('banana_tools at a small answer limit: the tools that fit given whole, the rest named to ask for again', async () => {
  const big = (name, n) => ({ name, description: `${name} `.repeat(n), inputSchema: { type: 'object', properties: { a: { type: 'string', description: 'x'.repeat(2000) } } } })
  const tools = new Map([big('reverse_feature_add', 40), big('reverse_plan_set', 40), big('reverse_body_review', 40), big('element_fit', 600)].map((t) => [t.name, t]))
  const engine = { tools, hasTool: (n) => tools.has(n), call: async () => ({}) }
  const ask = async (names, fit) => JSON.parse((await engineTool({ engine, job: { dir: os.tmpdir() }, name: 'banana', args: { tool: 'banana_tools', arguments: { names } }, fit })).content)
  const three = await ask(['reverse_feature_add', 'reverse.plan.set', 'reverse_body_review'], 6200)
  assert.deepEqual(three.slice(0, 2).map((t) => t.name), ['reverse_feature_add', 'reverse_plan_set'])
  assert.deepEqual(three[2].notGiven, ['reverse_body_review'])
  assert.ok(JSON.stringify(three).length <= 6200)
  const one = await ask(['element_fit'], 6200)
  assert.equal(one.length, 1)
  assert.deepEqual(one[0].inputSchema, tools.get('element_fit').inputSchema, 'the schema whole')
  assert.match(one[0].description, /… \(shortened\)$/)
  assert.ok(JSON.stringify(one).length <= 6200)
  assert.equal((await ask(['reverse_feature_add', 'reverse_plan_set', 'reverse_body_review'])).length, 3, 'no limit given: all of them')
})

test('refusedAgain: the third refusal in a row and every third after, with the lookup that fits', () => {
  const invalid = 'Refused (error): invalid_input: input.feature.kind: expected one of "sketch", "extrude"'
  assert.equal(refusedAgain('reverse_feature_add', 2, invalid, { feature: { kind: 'cylinder' } }), '')
  assert.equal(refusedAgain('reverse_feature_add', 4, invalid, { feature: { kind: 'cylinder' } }), '')
  const third = refusedAgain('reverse_feature_add', 3, invalid, { feature: { kind: 'cylinder' } })
  assert.match(third, /3 refusals of reverse_feature_add in a row/)
  assert.match(third, /"tool": "reverse_feature_schema", "arguments": \{ "kind": "cylinder" \}/)
  assert.match(refusedAgain('reverse_feature_add', 6, invalid, { features: [{ kind: 'x"y' }] }), /"kind": "extrude"/, 'an odd kind is not written into the hint')
  assert.match(refusedAgain('section_cut', 3, 'Refused (error): invalid_input: input.across: required', {}), /banana_tools \{ "names": \["section_cut"\] \}/)
  assert.match(refusedAgain('reverse_body_review', 3, 'Refused (error): not_found: There is no body “main_body” — there are none.', {}), /build a body before reviewing it/)
})

test('runAgent: the third refusal of a tool in a row carries the hint; a success between starts the count again', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-refusals-'))
  try {
    const dir = path.join(root, 'job')
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    let built = false
    const engine = fakeEngine(['reverse_feature_add', 'reverse_body_review'], (name, args) => {
      if (name === 'reverse_feature_add' && args?.feature?.kind === 'cylinder') return refusal('invalid_input: input.feature.kind: expected one of "sketch", "extrude"')
      if (name === 'reverse_feature_add') return (built = true), { text: '{"status":"ok"}', json: { status: 'ok' }, images: [] }
      return built ? { text: '{"target":{"met":true}}', json: { target: { met: true } }, images: [] } : refusal('not_found: There is no body “main_body” — there are none.')
    })
    const add = (kind) => ({ id: `${kind}-${Math.random()}`, name: 'banana', args: { tool: 'reverse_feature_add', arguments: { feature: { kind } } } })
    const turns = [[add('cylinder')], [add('cylinder')], [add('cylinder')], [add('extrude')], [add('cylinder')], [add('cylinder')], [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 'stopped' } }]]
    const seen = []
    let i = 0
    const llm = {
      label: 'fake-local',
      vision: false,
      async chat(req) {
        const last = req.messages.at(-1)
        if (last?.role === 'tool') seen.push(last.results.map((r) => r.content).join('\n'))
        return { text: '', toolCalls: turns[Math.min(i++, turns.length - 1)], usage: { input: 10, output: 5, cost: 0 } }
      },
    }
    await runAgent({ engine, llm, job: { id: 'job', dir, name: 'p.stl' }, context: 'Part: p.stl', maxSteps: 20 })
    const hinted = seen.map((s) => /refusals of reverse_feature_add in a row/.test(s))
    assert.deepEqual(hinted.slice(0, 6), [false, false, true, false, false, false])
    assert.match(seen[2], /reverse_feature_schema", "arguments": \{ "kind": "cylinder" \}/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('runAgent: a finish with no closed solid is sent back once, with the refusals counted; the second is taken', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-refusals-'))
  try {
    const dir = path.join(root, 'job')
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    const engine = fakeEngine(['reverse_feature_add', 'reverse_body_check'], (name) =>
      name === 'reverse_body_check' ? refusal('invalid_state: There is no body to check — build one first.') : refusal('invalid_input: input.feature: expected an object'),
    )
    const fin = (id) => ({ id, name: 'finish', args: { status: 'not_done', summary: 'Added an extrusion' } })
    const turns = [[{ id: 'a', name: 'banana', args: { tool: 'reverse_feature_add', arguments: { kind: 'extrude' } } }], [fin('f1')], [fin('f2')]]
    const told = []
    let i = 0
    const llm = {
      label: 'fake-local',
      vision: false,
      async chat(req) {
        const last = req.messages.at(-1)
        if (last?.role === 'user') told.push(typeof last.content === 'string' ? last.content : JSON.stringify(last.content))
        return { text: '', toolCalls: turns[Math.min(i++, turns.length - 1)], usage: { input: 10, output: 5, cost: 0 } }
      },
    }
    const r = await runAgent({ engine, llm, job: { id: 'job', dir, name: 'p.stl' }, context: 'Part: p.stl', maxSteps: 20 })
    assert.equal(i, 3, 'the model asked again after its first finish, not after its second')
    assert.equal(r.finish.summary, 'Added an extrusion')
    const back = told.filter((s) => /no closed solid in the session/.test(s))
    assert.equal(back.length, 1)
    assert.match(back[0], /1 of your Banana Scan calls were refused/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a feature given at the top of reverse_feature_add’s input is put under feature; anything else as given', async () => {
  const flat = { kind: 'extrude', sketchId: 'S1', extent: { kind: 'distance', total: 15 }, detail: 'brief' }
  assert.deepEqual(featureWrapped('reverse_feature_add', flat), { feature: { kind: 'extrude', sketchId: 'S1', extent: { kind: 'distance', total: 15 } }, detail: 'brief' })
  assert.deepEqual(featureWrapped('reverse_feature_add', { kind: 'hole', after: 3, detail: { x: 1 } }), { feature: { kind: 'hole' }, after: 3 })
  for (const same of [{ feature: { kind: 'extrude' } }, { features: [] }, { kind: 3 }, 'text', null, [{ kind: 'extrude' }]]) assert.deepEqual(featureWrapped('reverse_feature_add', same), same)
  assert.deepEqual(featureWrapped('element_construct', { kind: 'plane' }), { kind: 'plane' })
  // Through banana and banana_batch alike, the engine gets it wrapped.
  const engine = fakeEngine(['reverse_feature_add', 'bananascan_batch'], () => ({ text: '{}', json: {}, images: [] }))
  const job = { dir: path.join(os.tmpdir(), 'scanlocal-refusals') }
  await engineTool({ engine, job, name: 'banana', args: { tool: 'reverse_feature_add', arguments: flat } })
  await engineTool({ engine, job, name: 'banana_batch', args: { calls: [{ tool: 'reverse_feature_add', arguments: JSON.stringify(flat) }] } })
  assert.equal(engine.calls[0].args.feature.kind, 'extrude')
  assert.equal(engine.calls[1].args.calls[0].arguments.feature.kind, 'extrude')
})

test('argsRepaired: bare coordinates read as a point, a sketch given as JSON text read as one; the rest as given', () => {
  assert.deepEqual(argsRepaired('element_fit', { kind: 'plane', at: [1, 2, 3] }), { kind: 'plane', at: { point: [1, 2, 3] } })
  assert.deepEqual(argsRepaired('element_fit', { kind: 'cylinder', at: [[1, 2, 3], [4, 5, 6]] }).at, [{ point: [1, 2, 3] }, { point: [4, 5, 6] }])
  // Places already, or not coordinates: as given.
  const placed = { kind: 'plane', at: { point: [1, 2, 3] } }
  assert.equal(argsRepaired('element_fit', placed), placed)
  for (const at of [[1, 2], [1, 2, 'x'], [{ vertex: 4 }], 7]) assert.deepEqual(argsRepaired('element_fit', { at }).at, at)
  const sketch = { entities: [{ type: 'circle', center: [32.59, 0.01, 0], radius: 4.67 }] }
  assert.deepEqual(argsRepaired('reverse_feature_add', { feature: { kind: 'sketch', name: 's', sketch: JSON.stringify(sketch) } }).feature.sketch, sketch)
  assert.equal(argsRepaired('reverse_feature_add', { feature: { kind: 'sketch', sketch: '{ not json' } }).feature.sketch, '{ not json')
  assert.equal(argsRepaired('reverse_feature_add', { feature: { kind: 'extrude', sketch: 'main' } }).feature.sketch, 'main')
  // featureWrapped still applies.
  assert.deepEqual(argsRepaired('reverse_feature_add', { kind: 'extrude', sketchId: 's', at: [0, 0, 1] }), { feature: { kind: 'extrude', sketchId: 's', at: { point: [0, 0, 1] } } })
})

test('argsRepaired leaves at as given where the tool takes coordinates: reverse_freeform_body was refused every right call (1 Dec)', () => {
  // The engine's own shapes: reverse_freeform_body's at is [x, y, z]; element_fit's a place; a pattern's heights or points.
  const bare = { type: 'object', properties: { at: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } } }
  const place = { type: 'object', properties: { at: { oneOf: [{ type: 'object', properties: { point: { type: 'array' } } }, { type: 'array', items: { type: 'object' } }] } } }
  const heights = { type: 'object', properties: { at: { type: 'array', items: { oneOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }] }, minItems: 1 } } }
  const call = { at: [4.80872, 2.96019, 62.7013], planes: [{ point: [0, 0, 20], normal: [0, 0, 1] }] }
  assert.equal(argsRepaired('reverse_freeform_body', call, bare), call)
  assert.deepEqual(argsRepaired('element_fit', { at: [1, 2, 3] }, place).at, { point: [1, 2, 3] })
  assert.deepEqual(argsRepaired('scan_pattern', { at: [[1, 2, 3], [4, 5, 6]] }, heights).at, [[1, 2, 3], [4, 5, 6]])
  // Four numbers where the tool takes three: not its shape, so read as before.
  assert.deepEqual(argsRepaired('reverse_freeform_body', { at: [1, 2, 3] }, { properties: { at: { type: 'array', items: { type: 'number' }, minItems: 4 } } }).at, { point: [1, 2, 3] })
})

test('the app\'s agent sends reverse_freeform_body its coordinates as the model gave them, alone or in a batch', async () => {
  const engine = fakeEngine(['element_fit', 'bananascan_batch'], () => ({ text: 'ok', json: {} }))
  engine.tools.set('reverse_freeform_body', { name: 'reverse_freeform_body', description: 'A closed solid fitted to a region.', inputSchema: { type: 'object', properties: { at: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, required: ['at'] } })
  const job = { dir: os.tmpdir() }
  await engineTool({ engine, job, name: 'banana', args: { tool: 'reverse_freeform_body', arguments: { at: [1, 2, 3] } } })
  assert.deepEqual(engine.calls.at(-1), { name: 'reverse_freeform_body', args: { at: [1, 2, 3] } })
  await engineTool({ engine, job, name: 'banana_batch', args: { calls: [{ tool: 'reverse_freeform_body', arguments: { at: [1, 2, 3] } }, { tool: 'element_fit', arguments: { at: [4, 5, 6] } }] } })
  assert.deepEqual(engine.calls.at(-1).args.calls.map((c) => c.arguments.at), [[1, 2, 3], { point: [4, 5, 6] }])
})

test('bananaCall: the tool named inside its arguments is taken from there, as Gemma 4 12B gave it', async () => {
  assert.deepEqual(bananaCall({ tool: 'guide_read', arguments: { topic: 'model' } }), { tool: 'guide_read', args: { topic: 'model' } })
  assert.deepEqual(bananaCall({ arguments: { tool: 'guide_read' }, tools: [] }), { tool: 'guide_read', args: {} })
  assert.deepEqual(bananaCall({ arguments: { feature: { kind: 'extrude' }, tool: 'reverse_feature_add' }, type: 'extrude' }), { tool: 'reverse_feature_add', args: { feature: { kind: 'extrude' } } })
  assert.deepEqual(bananaCall({ arguments: JSON.stringify({ tool: 'scan_qa', arguments: { detail: 'short' } }) }), { tool: 'scan_qa', args: { detail: 'short' } })
  assert.deepEqual(bananaCall({ arguments: {} }), { tool: '', args: {} })
  const engine = fakeEngine(['element_fit'], () => ({ text: '{"ok":true}', json: { ok: true }, images: [] }))
  const r = await engineTool({ engine, job: { dir: os.tmpdir() }, name: 'banana', args: { arguments: { tool: 'element_fit', kind: 'plane', at: [0, 0, 5] } } })
  assert.ok(!r.isError, r.content)
  assert.deepEqual(engine.calls.at(-1), { name: 'element_fit', args: { kind: 'plane', at: { point: [0, 0, 5] } } })
})
