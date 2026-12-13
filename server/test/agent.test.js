// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The agent loop against a fake engine and a scripted model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { guardArgs, runAgent } from '../src/agent.js'

function fakeEngine() {
  const calls = []
  const tools = new Map(['guide_read', 'scan_qa', 'view_render', 'reverse_body_review', 'scan_open', 'bananascan_batch', 'bananascan_read'].map((n) => [n, { name: n, description: `${n}. More.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      if (name === 'view_render') return { text: '{"ok":true}', json: { ok: true }, images: [{ mime: 'image/png', data: 'AAAA' }] }
      if (name === 'guide_read') return { text: 'x'.repeat(20000), json: null, images: [] }
      if (name === 'bananascan_batch') return { text: JSON.stringify({ results: args.calls.map((c) => ({ tool: c.tool, ok: true })) }), json: null, images: [] }
      return { text: '{"score":{"withinT":91}}', json: {}, images: [] }
    },
  }
}

function scriptedLlm(turns, { vision = true } = {}) {
  const seen = []
  let i = 0
  return {
    label: 'fake',
    vision,
    seen,
    async chat(req) {
      seen.push(JSON.parse(JSON.stringify(req.messages)))
      const t = turns[Math.min(i++, turns.length - 1)]
      return { text: t.text ?? '', toolCalls: t.calls ?? [], stop: t.stop, usage: { input: 10, output: 5, cost: 0.001 } }
    },
  }
}

const job = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-agent-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  return { id: 'j1', dir, name: 'part' }
}

test('the agent calls tools, is refused the reserved ones, cuts long answers to a file, and finishes', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    { calls: [{ id: 'a', name: 'banana', args: { tool: 'guide_read', arguments: { topic: ['model'] } } }] },
    { calls: [{ id: 'b', name: 'banana', args: { tool: 'scan_open', arguments: { path: 'x.stl' } } }, { id: 'c', name: 'banana', args: { tool: 'view_render', arguments: {} } }] },
    { calls: [{ id: 'd', name: 'banana_batch', args: { calls: [{ tool: 'scan_qa' }, { tool: 'reverse_body_review', arguments: { tolerance: 0.2 } }] } }] },
    { calls: [{ id: 'e', name: 'finish', args: { status: 'met', summary: 'done', withinT: 91 } }] },
  ])
  const j = job()
  const events = []
  const r = await runAgent({ engine, llm, job: j, context: 'Part: test', maxSteps: 20, onEvent: (e) => events.push(e) })
  assert.equal(r.finish.status, 'met')
  assert.equal(r.usage.turns, 4)
  assert.ok(Math.abs(r.usage.cost - 0.004) < 1e-9)
  assert.ok(!engine.calls.some((c) => c.name === 'scan_open'), 'scan_open never reaches the engine')
  // Turn 2's history: the long guide answer was cut and saved.
  const toolMsg = llm.seen[1].find((m) => m.role === 'tool')
  assert.ok(toolMsg.results[0].content.includes('[cut at 12000'))
  assert.ok(fs.readdirSync(path.join(j.dir, 'input', 'banana-scan-work', 'answers')).length === 1)
  // Turn 3's history: the refusal and the picture.
  const t3 = llm.seen[2].filter((m) => m.role === 'tool').pop()
  assert.match(t3.results[0].content, /reserved for the pipeline/)
  assert.equal(t3.images.length, 1)
  assert.ok(engine.calls.some((c) => c.name === 'bananascan_batch' && c.args.calls.length === 2))
  assert.ok(events.some((e) => e.type === 'image'))
})

test('the budget warning comes, and a run that never finishes stops at the budget', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'x', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 8 })
  assert.equal(r.finish, null)
  assert.equal(r.usage.turns, 8)
  const last = llm.seen.at(-1)
  assert.ok(last.some((m) => m.role === 'user' && m.content[0].text.startsWith('Budget:')))
})

test('a model without vision gets no pictures, and is told so', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm(
    [{ calls: [{ id: 'v', name: 'banana', args: { tool: 'view_render', arguments: {} } }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }],
    { vision: false },
  )
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 5 })
  const t = llm.seen[1].find((m) => m.role === 'tool')
  assert.equal(t.images.length, 0)
  assert.match(t.results[0].content, /without vision/)
})

test('writing outside the job folder is refused, on every platform; inside it is not', async () => {
  const j = job()
  const outside = [
    path.resolve(os.tmpdir(), 'evil.bananascan'), // absolute, elsewhere
    '../../evil.bananascan', // climbing out of input/ and the job
    `../../${path.basename(j.dir)}x/evil.bananascan`, // a sibling folder whose name starts with the job's
  ]
  for (const p of outside) {
    const engine = fakeEngine()
    engine.tools.set('project_save', { name: 'project_save', description: '', inputSchema: {} })
    const llm = scriptedLlm([
      { calls: [{ id: 'p', name: 'banana', args: { tool: 'project_save', arguments: { path: p } } }] },
      { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] },
    ])
    await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 5 })
    assert.ok(!engine.calls.some((c) => c.name === 'project_save'), `${p} refused`)
  }
  const engine = fakeEngine()
  engine.tools.set('project_save', { name: 'project_save', description: '', inputSchema: {} })
  const llm = scriptedLlm([
    { calls: [{ id: 'p', name: 'banana', args: { tool: 'project_save', arguments: { path: 'work/part.bananascan' } } }] },
    { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] },
  ])
  await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 5 })
  assert.ok(engine.calls.some((c) => c.name === 'project_save'), 'a path inside the job folder is let through')
})

/** The calls the model's tools sent, without the review the agent runs itself at the end. */
/** The primer's reads (agent.js primer): the app's own, before the model's first turn. */
const primed = (c) => (c.name === 'guide_read' && Array.isArray(c.args?.topic)) || (c.name === 'view_render' && c.args?.views?.length === 6 && c.args.show?.elements === false)
const sent = (engine) => engine.calls.filter((c) => !primed(c)).map((c) => c.name).filter((n) => n !== 'reverse_body_review')

test('the engine batch named through banana is checked call by call: no reserved tool, no path outside, at any depth', async () => {
  const j = job()
  const evil = path.resolve(os.tmpdir(), 'evil.step')
  const attempts = [
    // The reserved tool hidden in the engine's own batch.
    { tool: 'bananascan_batch', arguments: { calls: [{ tool: 'scan_open', arguments: { path: 'x.stl' } }] } },
    // A path outside, in a batch, in its call's own `to`, and as a $file deep in the arguments.
    { tool: 'bananascan_batch', arguments: { calls: [{ tool: 'scan_qa', arguments: { path: evil } }] } },
    { tool: 'scan_qa', arguments: { saveTo: evil } },
    { tool: 'scan_qa', arguments: { points: [{ at: { $file: evil } }] } },
  ]
  for (const a of attempts) {
    const engine = fakeEngine()
    const llm = scriptedLlm([{ calls: [{ id: 'x', name: 'banana', args: a }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
    await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 5 })
    assert.deepEqual(sent(engine), [], `${JSON.stringify(a)} never reaches the engine`)
    assert.equal(llm.seen[1].find((m) => m.role === 'tool').results[0].isError, true)
  }
  // A nested batch inside banana_batch is refused too; a batch named through banana with good calls runs as banana_batch.
  const nested = fakeEngine()
  const llm1 = scriptedLlm([{ calls: [{ id: 'n', name: 'banana_batch', args: { calls: [{ tool: 'bananascan_batch', arguments: { calls: [{ tool: 'scan_open' }] } }, null] } }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
  await runAgent({ engine: nested, llm: llm1, job: j, context: 'Part', maxSteps: 5 })
  assert.deepEqual(sent(nested), [])
  const good = fakeEngine()
  const llm2 = scriptedLlm([{ calls: [{ id: 'g', name: 'banana', args: { tool: 'bananascan_batch', arguments: { calls: [{ tool: 'scan_qa', arguments: { path: 'work/a.json' } }], file: evil } } }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
  await runAgent({ engine: good, llm: llm2, job: j, context: 'Part', maxSteps: 5 })
  assert.deepEqual(sent(good), ['bananascan_batch'])
  assert.deepEqual(good.calls.find((c) => c.name === 'bananascan_batch').args, { calls: [{ tool: 'scan_qa', arguments: { path: path.join(j.dir, 'input', 'work', 'a.json') } }] }, 'only the checked calls go on: the batch-level file is dropped')
})

test('guardArgs: an element named in `to` is no path outside; bananascan_read is held to the job’s folder as the rest', () => {
  const dir = path.resolve(os.tmpdir(), 'scanlocal-guard-job')
  assert.equal(guardArgs('dimension_add', { from: 'Plane 1', to: 'Sphere 1' }, dir), null)
  assert.match(guardArgs('bananascan_read', { path: path.resolve(os.tmpdir(), 'answer.json') }, dir), /outside/)
  assert.equal(guardArgs('bananascan_read', { path: path.join(dir, 'input', 'banana-scan-work', 'answer.json') }, dir), null)
  assert.match(guardArgs('bananascan_read', { path: 'a.json', also: { $file: path.resolve(os.tmpdir(), 'x.json') } }, dir), /outside/)
  assert.match(guardArgs('project_save', { path: `${dir}x${path.sep}p.bananascan` }, dir), /outside/)
})

test('a meta-tool called through banana runs as meant, and an empty tool name gets the right form', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    { calls: [{ id: 'a', name: 'banana', args: { tool: 'banana_tools', arguments: {} } }, { id: 'b', name: 'banana', args: { arguments: {} } }] },
    { calls: [{ id: 'c', name: 'banana', args: { tool: 'finish', arguments: { status: 'not_done', summary: 's' } } }] },
  ])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 5 })
  assert.equal(r.finish.status, 'not_done')
  const t = llm.seen[1].find((m) => m.role === 'tool')
  assert.match(t.results[0].content, /guide_read —/)
  assert.match(t.results[1].content, /Name the Banana Scan tool/)
})

test('a finish with the target reached but the verdict open is sent back once with the verdict', async () => {
  const engine = fakeEngine()
  const base = engine.call
  engine.call = async (name, args) =>
    name === 'reverse_body_review' && args?.places === 6
      ? { text: '', images: [], json: { target: { target: 90, got: 93.7, met: false, next: 'not done: Flange removed after failing and not built again' } } }
      : base(name, args)
  const llm = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
    { calls: [{ id: 'p', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] },
    { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
  ])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20 })
  assert.equal(r.finish.summary, 'second', 'the first finish was sent back, the second kept')
  const sentBack = llm.seen[1].find((m) => m.role === 'user' && /verdict is still open/.test(m.content?.[0]?.text ?? ''))
  assert.ok(sentBack, 'the model was told the verdict is open')
  assert.match(sentBack.content[0].text, /Flange removed after failing/)
  assert.equal(r.usage.turns, 3)
})

test('a finish sent back names the review places that lie on the scan overhangs', async () => {
  const engine = fakeEngine()
  const base = engine.call
  // The lock-side scale of 11 Dec: the lip over the cove missing, the slot cut through above its ledge, a bevel off elsewhere.
  const places = [
    { n: 1, kind: 'missing', mm3: 47, at: [-52.19, -10.9, 2.66], box: { min: [-62.7, -14.9, 1.5], max: [-39.6, -9.8, 3.6] } },
    { n: 2, kind: 'missing', mm3: 23, at: [-27.6, -2.01, 3.34], box: { min: [-29.8, -3.6, 2.1], max: [-25.2, -1, 4.6] } },
    { n: 3, kind: 'excess', mm3: 15, at: [30.09, 3.21, 4.54], box: { min: [29.4, -1, 3.6], max: [31.4, 9.3, 5.1] } },
  ]
  const overhangs = [
    { kind: 'curved', box: { min: [-63.1, -14.84, 0.56], max: [-38.76, -9.42, 2.27] }, from: 0.56, to: 2.27, toward: [-0.16, -0.99, 0] },
    { kind: 'ledge', at: 1.97, box: { min: [-29.71, -3.36, 1.97], max: [-25.1, -0.89, 1.97] }, from: 1.97, to: 1.97, toward: null },
    { kind: 'curved', wide: true, box: { min: [-64, -15, 0.2], max: [64, 15, 4] }, from: 0.2, to: 4, toward: null },
  ]
  engine.call = async (name, args) =>
    name === 'reverse_body_review' && args?.places === 6 ? { text: '', images: [], json: { target: { target: 90, got: 93.7, met: false, next: 'not done: 2 regions open' }, places } } : base(name, args)
  const llm = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
    { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
  ])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20, overhangs })
  assert.equal(r.finish.summary, 'second')
  const text = llm.seen[1].find((m) => m.role === 'user' && /verdict is still open/.test(m.content?.[0]?.text ?? '')).content[0].text
  assert.match(text, /place 1 \(missing 47 mm³ at \[-52\.19, -10\.9, 2\.66\]\): on a curved face facing down toward -Y, Z 0\.56 to 2\.27/)
  assert.match(text, /place 2 \(missing 23 mm³ .*\): on a flat face facing down at Z 1\.97/)
  // The bevel lies on no overhang but the wide one, which no place is laid on.
  assert.doesNotMatch(text, /place 3/)
  assert.match(text, /section_cut/)
})

test('a review the model calls names its places on the overhangs under it, alone or in a batch; none without overhangs', async () => {
  const places = [
    { n: 1, kind: 'missing', mm3: 47, at: [-52.19, -10.9, 2.66], box: { min: [-62.7, -14.9, 1.5], max: [-39.6, -9.8, 3.6] } },
    // A top bevel whose box reaches over the cove's: its point is not on it.
    { n: 2, kind: 'excess', mm3: 126, at: [-62.32, 0.9, 4.14], box: { min: [-63, -15, 3], max: [-60, 15, 5] } },
  ]
  const overhangs = [{ kind: 'curved', box: { min: [-63.1, -14.84, 0.56], max: [-38.76, -9.42, 2.27] }, from: 0.56, to: 2.27, toward: [-0.16, -0.99, 0] }]
  const run = async (opts) => {
    const engine = fakeEngine()
    const base = engine.call
    engine.call = async (name, args) => {
      if (name === 'reverse_body_review') return { text: '{"score":{"withinT":91}}', json: { places }, images: [] }
      if (name === 'bananascan_batch') return { text: '{"results":[]}', json: { results: [{ tool: 'scan_qa', ok: true, result: {} }, { tool: 'reverse_body_review', ok: true, result: { places } }] }, images: [] }
      return base(name, args)
    }
    const llm = scriptedLlm([
      { calls: [{ id: 'a', name: 'banana', args: { tool: 'reverse_body_review', arguments: { tolerance: 0.1 } } }] },
      { calls: [{ id: 'b', name: 'banana_batch', args: { calls: [{ tool: 'scan_qa' }, { tool: 'reverse_body_review', arguments: { tolerance: 0.1 } }] } }] },
      { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] },
    ])
    await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20, ...opts })
    return [1, 2].map((i) => llm.seen[i].filter((m) => m.role === 'tool').at(-1).results[0].content)
  }
  const [alone, batched] = await run({ overhangs })
  for (const said of [alone, batched]) {
    assert.match(said, /place 1 \(missing 47 mm³ at \[-52\.19, -10\.9, 2\.66\]\): on a curved face facing down toward -Y/)
    assert.doesNotMatch(said, /place 2/)
  }
  for (const said of await run({})) assert.doesNotMatch(said, /overhangs/)
})

test('a finish sent back to close its verdict near the end is not followed by the budget warning', async () => {
  const engine = fakeEngine()
  const base = engine.call
  engine.call = async (name, args) =>
    name === 'reverse_body_review' && args?.places === 6 ? { text: '', images: [], json: { target: { target: 90, got: 92.5, met: false, next: 'not done: 4 regions open' } } } : base(name, args)
  const llm = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
    { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
  ])
  // Sent back with 10 turns left, the budget's warning line.
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 11 })
  const told = llm.seen[1].filter((m) => m.role === 'user').map((m) => m.content?.[0]?.text ?? '')
  assert.ok(told.some((x) => /verdict is still open/.test(x)))
  assert.ok(!told.some((x) => /^Budget: \d+ turns left/.test(x)), 'no "stop adding features" after it')
})

test('no overhangs, or no place on one: the verdict sent back as before', async () => {
  const { overhangPlaces, overhangPlacesNote } = await import('../src/agent.js')
  assert.deepEqual(overhangPlaces([{ n: 1, box: { min: [0, 0, 0], max: [1, 1, 1] } }], []), [])
  assert.deepEqual(overhangPlaces(undefined, undefined), [])
  assert.equal(overhangPlacesNote([]), '')
  // A place far above an overhang (more than 2 mm; no point given, its box's middle) is not on it.
  const o = { kind: 'ledge', at: 1, box: { min: [0, 0, 1], max: [5, 5, 1] }, from: 1, to: 1 }
  assert.equal(overhangPlaces([{ n: 1, box: { min: [1, 1, 3], max: [2, 2, 4] } }], [o]).length, 0)
  assert.equal(overhangPlaces([{ n: 1, box: { min: [1, 1, 2], max: [2, 2, 4] } }], [o]).length, 1)
})

test('a finish far short of the target with a quarter of the turns left is sent back once to try another way', async () => {
  const { stayLeft } = await import('../src/agent.js')
  assert.equal(stayLeft(70), 18)
  assert.equal(stayLeft(20), 10)
  const run = async (maxSteps) => {
    const engine = fakeEngine()
    const base = engine.call
    // The moulded cap: 15.3 % against a 75 % target.
    engine.call = async (name, args) => (name === 'reverse_body_review' && args?.places === 6 ? { text: '', images: [], json: { target: { target: 75, got: 15.3, met: false, next: 'score under target' } } } : base(name, args))
    const llm = scriptedLlm([
      { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
      { calls: [{ id: 'p', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] },
      { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
    ])
    const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps })
    return { r, sentBack: (llm.seen[1] ?? []).find((m) => m.role === 'user' && /too many to stop on/.test(m.content?.[0]?.text ?? '')) }
  }
  const early = await run(40)
  assert.equal(early.r.finish.summary, 'second', 'the first finish was sent back, the second kept')
  assert.match(early.sentBack.content[0].text, /15\.3 % .* target 75 %, and 39 of your turns are left/)
  assert.match(early.sentBack.content[0].text, /reverse_freeform_body/)
  // Near the end of the budget: the finish stands.
  const late = await run(10)
  assert.equal(late.r.finish.summary, 'first')
  assert.equal(late.sentBack, undefined)
})

test('the wrap-up warning leaves room: at 70 turns it comes with at least 10 left', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'x', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 70 })
  const at = llm.seen.findIndex((msgs) => msgs.some((m) => m.role === 'user' && /^Budget:/.test(m.content?.[0]?.text ?? '')))
  assert.ok(at > 0 && 70 - at >= 10, `warned with ${70 - at} turns left`)
})

test('a change asked in words: its own prompt, no sending back to chase the score, and the changes listed', async () => {
  const { instructionMessage } = await import('../src/pipeline.js')
  const engine = fakeEngine()
  // A finish that is not "met": a run would be sent back once to close the verdict; a change is not.
  const llm = scriptedLlm([
    { calls: [{ id: 'a', name: 'banana', args: { tool: 'reverse_body_review', arguments: { tolerance: 0.2 } } }] },
    { calls: [{ id: 'b', name: 'finish', args: { status: 'met', summary: 'Bore widened.', changes: ['Ø6.0 → Ø8.0 mm bore'] } }] },
  ])
  const message = instructionMessage({
    job: { name: 'bracket', description: 'fridge bracket' },
    result: { tolerance: { T: 0.2 }, review: { withinT: 80.3, rms: 0.25 }, route: 'profile', edits: [{ changes: ['Body z: depth 30'] }] },
    tree: { features: [{ id: 6, name: 'Body z', kind: 'extrude', status: 'ok', value: 20.56, unit: 'mm', label: 'depth' }, { id: 1, name: 'Sketch x', kind: 'sketch', status: 'ok', dimensions: [{ id: 35, label: 'length of line 3', value: 15, unit: 'mm' }] }], parameters: [{ name: 'h', expression: '21', value: 21, unit: 'mm' }] },
    instruction: 'Make the bore 8 mm',
    maxSteps: 25,
  })
  assert.match(message, /^The person asks: "Make the bore 8 mm"/)
  assert.match(message, /6 Body z \(extrude\) depth 20.56 mm/)
  assert.match(message, /35 length of line 3 15 mm/)
  assert.match(message, /h = 21/)
  assert.match(message, /Changed by hand since: Body z: depth 30/)
  const reviewer = { label: 'second', chat: async () => assert.fail('no second opinion on a change asked for') }
  const r = await runAgent({ engine, llm, reviewer, job: job(), context: message, maxSteps: 25, instruction: true })
  assert.deepEqual(r.finish.changes, ['Ø6.0 → Ø8.0 mm bore'])
  assert.equal(r.usage.turns, 2)
  // Only the model's own review: none added to check the plan's verdict.
  assert.equal(engine.calls.filter((c) => c.name === 'reverse_body_review').length, 1)
})

test('the instruction prompt says to change only what was asked, and the person outranks the scan', async () => {
  const { instructionPrompt } = await import('../src/agent.js')
  const p = instructionPrompt({ maxSteps: 25 })
  assert.match(p, /Change what was asked and nothing else/)
  assert.match(p, /The person's words outrank the scan/)
  assert.match(p, /change nothing — undo what you tried/)
})

test('the spend limit: the model told to wrap up at 80 %, stopped at the limit', async () => {
  const engine = fakeEngine()
  // A model that never finishes, at $0.001 a call.
  const llm = scriptedLlm([{ calls: [{ id: 'q', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 50, maxCost: 0.005 })
  assert.equal(r.stoppedBy, 'spend')
  assert.equal(r.finish, null)
  assert.equal(r.usage.turns, 5, 'stopped once $0.005 was spent')
  const told = llm.seen.flat().flatMap((m) => m.content ?? []).filter((c) => c.type === 'text' && /Spend: \$0\.00 of the \$0\.01 limit used\. Stop adding features and wrap up now/.test(c.text))
  assert.ok(told.length >= 1, 'warned at 80 %')
})

test('the spend limit cannot stop a provider that reports no cost, and the run says so', async () => {
  const { spendWarnings } = await import('../src/pipeline.js')
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'q', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  const chat = llm.chat
  llm.chat = async (req) => ({ ...(await chat(req)), usage: { input: 10, output: 5, cost: null } })
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 6, maxCost: 0.001 })
  assert.equal(r.stoppedBy, 'turns', 'the turn budget stops it, not the spend limit')
  const result = { warnings: [] }
  spendWarnings(result, r, 0.001)
  assert.match(result.warnings[0], /could not apply: this provider does not say what a call costs/)
  const stopped = { warnings: [] }
  spendWarnings(stopped, { stoppedBy: 'spend', usage: { cost: 5.02, costKnown: true, turns: 40 } }, 5)
  assert.match(stopped.warnings[0], /The spend limit \(\$5\.00 a run\) stopped the model at \$5\.02/)
  const none = { warnings: [] }
  spendWarnings(none, { stoppedBy: 'spend', usage: { cost: 9, costKnown: true, turns: 9 } }, 0)
  assert.deepEqual(none.warnings, [], 'no limit, no warning')
})

test('one call of unknown cost does not switch the spend limit off: the known spend still counts (AUDIT-2026-11-30 M1)', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'q', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }])
  const chat = llm.chat
  let n = 0
  // The first call of no known cost (a model outside the table), then $0.001 a call.
  llm.chat = async (req) => {
    const r = await chat(req)
    return n++ === 0 ? { ...r, usage: { input: 10, output: 5, cost: null } } : r
  }
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 50, maxCost: 0.005 })
  assert.equal(r.stoppedBy, 'spend')
  assert.equal(r.usage.costKnown, false)
  assert.equal(r.usage.turns, 6, 'stopped once $0.005 of known spend, the unknown call besides')
})

test('the hand-over request: the loop’s own tools, and no thinking block replayed (AUDIT-2026-11-30 L2)', async () => {
  const { withoutThinking, shrinkHistory } = await import('../src/agent.js')
  const thinking = { type: 'thinking', thinking: '', signature: 'sig' }
  const use = { type: 'tool_use', id: 't1', name: 'banana', input: {} }
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'Part' }] },
    { role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'banana', args: {} }], raw: { anthropicContent: [thinking, use] } },
    { role: 'tool', results: [{ id: 't1', name: 'banana', content: 'x'.repeat(5000) }], images: [] },
    { role: 'assistant', text: '', toolCalls: [], raw: { anthropicContent: [thinking] } },
  ]
  const out = withoutThinking(shrinkHistory(history, 1))
  assert.deepEqual(out[1].raw.anthropicContent, [use], 'the tool call kept, its thinking left out')
  assert.deepEqual(out[3], { role: 'assistant', text: '(no answer)', toolCalls: [] }, 'an answer of thinking alone keeps a word')
  assert.ok(!JSON.stringify(out).includes('"thinking"'))
  assert.equal(withoutThinking(history)[2], history[2], 'the rest as it came')

  // In a run: the hand-over is asked with the same tools as every other turn.
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'q', name: 'banana', args: { tool: 'scan_qa', arguments: { pad: 'y'.repeat(4000) } } }] }])
  const chat = llm.chat
  const asked = []
  llm.chat = async (req) => {
    asked.push({ handover: JSON.stringify(req.messages.at(-1)).includes('Write a handover for yourself'), tools: req.tools?.length ?? 0 })
    return chat(req)
  }
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 12, contextTokens: 8000 })
  const handovers = asked.filter((a) => a.handover)
  assert.ok(handovers.length >= 1, `a hand-over was asked: ${JSON.stringify(asked)}`)
  assert.ok(handovers.every((h) => h.tools > 0 && h.tools === asked[0].tools), 'with the same tools')
})

test('an answer cut at the output limit: its last call is not run, the model is told, the calls before it run (AUDIT-2026-11-30 L3)', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    // A batch whose last call was being written when the limit came: a hole with no radius.
    { stop: 'max_tokens', calls: [{ id: 'a', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }, { id: 'b', name: 'banana_batch', args: { calls: [{ tool: 'reverse_body_review', arguments: { tolerance: 0.2 } }, { tool: 'scan_qa', arguments: { rad: null } }] } }] },
    // A cut finish is not recorded as the verdict.
    { stop: 'length', calls: [{ id: 'c', name: 'finish', args: { status: 'not_do' } }] },
    // Cut before any tool call.
    { stop: 'max_tokens', text: 'I think' },
    { calls: [{ id: 'd', name: 'finish', args: { status: 'met', summary: 'done' } }] },
  ])
  const logged = []
  const events = []
  const j = job()
  const r = await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 20, log: (l) => logged.push(l), onEvent: (e) => events.push(e) })
  assert.equal(r.finish.status, 'met', 'the cut finish was not taken; the whole one was')
  assert.deepEqual(sent(engine), ['scan_qa'], 'the whole call ran, the cut batch did not')
  const t1 = llm.seen[1].at(-1)
  assert.equal(t1.role, 'tool')
  assert.equal(t1.results.length, 2, 'every call has its answer')
  assert.equal(t1.results[0].isError, false)
  assert.equal(t1.results[1].isError, true)
  assert.match(t1.results[1].content, /cut off at the output limit.*smaller batches/)
  const t2 = llm.seen[2].at(-1)
  assert.match(t2.results[0].content, /finish was not recorded/)
  assert.match(llm.seen[3].at(-1).content[0].text, /cut off at the output limit before you called a tool/)
  assert.ok(logged.some((l) => /cut at its output limit: its last call \(batch\(reverse_body_review, scan_qa\)\) was not run/.test(l)))
  assert.ok(events.some((e) => e.type === 'tool_error' && /cut off/.test(e.text)))
  const lines = fs.readFileSync(path.join(j.dir, 'agent', 'transcript.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(lines.filter((l) => l.cut).map((l) => l.cut), ['max_tokens', 'length', 'max_tokens'], 'the record says which answers were cut')
})

test('a malformed banana_batch is answered, not the end of the run: calls as JSON text, holding a null, or none (AUDIT-2026-11-30 L4)', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([
    // As small models send it: the list as the JSON of one, a call's arguments as JSON too.
    { calls: [{ id: 'a', name: 'banana_batch', args: { calls: JSON.stringify([{ tool: 'scan_qa', arguments: '{"x":1}' }, { tool: 'guide_read' }]) } }] },
    { calls: [{ id: 'b', name: 'banana_batch', args: { calls: [null, { tool: 'scan_qa' }] } }] },
    { calls: [{ id: 'c', name: 'banana_batch', args: { calls: 'not a list' } }, { id: 'd', name: 'banana_batch', args: {} }, { id: 'e', name: 'banana_batch', args: { calls: [7, 'scan_qa'] } }] },
    { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] },
  ])
  const events = []
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20, onEvent: (e) => events.push(e) })
  assert.equal(r.error, undefined, r.error)
  assert.equal(r.finish.status, 'not_done')
  const batches = engine.calls.filter((c) => c.name === 'bananascan_batch')
  assert.equal(batches.length, 1, 'only the batch given as JSON text ran')
  assert.deepEqual(batches[0].args.calls, [{ tool: 'scan_qa', arguments: { x: 1 } }, { tool: 'guide_read', arguments: {} }])
  assert.equal(llm.seen[2].at(-1).results[0].isError, true, 'a null in the list is refused, said in words')
  const t3 = llm.seen[3].at(-1).results
  assert.equal(t3.length, 3)
  assert.ok(t3.every((x) => x.isError))
  assert.match(t3[0].content, /banana_batch takes calls/)
  assert.match(t3[1].content, /banana_batch takes calls/)
  assert.ok(events.some((e) => e.type === 'tool' && e.name === 'batch(scan_qa, guide_read)'))
  assert.ok(events.some((e) => e.type === 'tool' && e.name === 'batch(?, scan_qa)'))
})

test('a warning said on the turn of a hand-over is in the fresh context (AUDIT-2026-11-30 L6)', async () => {
  const engine = fakeEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'q', name: 'banana', args: { tool: 'scan_qa', arguments: { pad: 'y'.repeat(4000) } } }] }])
  const chat = llm.chat
  const asked = []
  llm.chat = async (req) => {
    const all = JSON.stringify(req.messages)
    asked.push({ handover: JSON.stringify(req.messages.at(-1)).includes('Write a handover for yourself'), budget: all.includes('Budget: ') })
    return chat(req)
  }
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 14, contextTokens: 8000 })
  const first = asked.findIndex((a) => a.budget)
  assert.ok(first >= 0, 'the wrap-up warning was said')
  assert.equal(asked[first].handover, true, `said on a hand-over's turn: ${JSON.stringify(asked)}`)
  assert.ok(asked.slice(first + 1).some((a) => !a.handover && a.budget), 'the model then works with it before it')
})

test('a pause asked while a failed call waits to be tried again stops the run there, its checkpoint saved (AUDIT-2026-11-30 L6)', async () => {
  const engine = fakeEngine()
  const stop = new AbortController()
  const pause = new AbortController()
  let calls = 0
  const given = []
  const llm = {
    label: 'fake',
    vision: true,
    async chat(req) {
      given.push(req.stopWaiting)
      calls++
      if (calls === 1) return { text: '', toolCalls: [{ id: 'a', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }], usage: { input: 1, output: 1, cost: 0 } }
      // The call failed and waits to be tried again; a pause is asked meanwhile, and llm.js stops the wait.
      pause.abort()
      throw Object.assign(new Error('Stopped waiting to try the model again: a pause was asked.'), { code: 'wait-stopped' })
    },
  }
  const ends = []
  const onTurnEnd = async (u) => {
    ends.push(u.turns)
    // As pipeline.js does when pausing: the checkpoint saved, then the run stopped (jobs.js pause.now()).
    if (pause.signal.aborted) stop.abort()
  }
  await assert.rejects(runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20, signal: stop.signal, onTurnEnd, pauseSignal: () => pause.signal }), (err) => err.code === 'cancelled')
  assert.equal(given[0], pause.signal, 'the pause signal goes with each call')
  assert.deepEqual(ends, [1, 1], 'the turn’s end once after the first turn, then once more where the wait stopped')
  assert.equal(calls, 2)

  // The checkpoint not saved: the call is tried again, now waiting out its retries as before.
  let n = 0
  const seen = []
  const again = {
    label: 'fake',
    vision: true,
    async chat(req) {
      seen.push(req.stopWaiting)
      if (++n === 1) throw Object.assign(new Error('Stopped waiting'), { code: 'wait-stopped' })
      return { text: '', toolCalls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'ok' } }], usage: { input: 1, output: 1, cost: 0 } }
    },
  }
  const r = await runAgent({ engine, llm: again, job: job(), context: 'Part', maxSteps: 20, onTurnEnd: async () => {}, pauseSignal: () => pause.signal })
  assert.equal(r.finish.status, 'met')
  assert.deepEqual(seen, [pause.signal, null])
})

/** An engine whose guides answer as Banana Scan's do: one guide an answer, the model guide naming its building section. */
function guideEngine({ model = 21000, scan = 59000, building = 32000 } = {}) {
  const engine = fakeEngine()
  engine.tools.set('reverse_feature_add', { name: 'reverse_feature_add', description: 'Add a feature.', inputSchema: { type: 'object', properties: { feature: { type: 'object', description: 'f'.repeat(3800) } } } })
  engine.tools.set('reverse_plan_set', { name: 'reverse_plan_set', description: 'Set the plan.', inputSchema: { type: 'object', properties: { regions: { type: 'array', description: 'r'.repeat(4400) } } } })
  engine.tools.set('reverse_feature_schema', { name: 'reverse_feature_schema', description: 'A kind.', inputSchema: { type: 'object' } })
  const base = engine.call
  engine.call = async (name, args) => {
    if (name === 'guide_read') {
      const answer = (o) => ({ text: JSON.stringify(o), json: o, images: [] })
      if (args.section) return answer({ topic: args.topic, section: args.section, text: 'b'.repeat(building) })
      const topic = [args.topic].flat()[0]
      if (topic === 'model') return answer({ guides: [{ topic, text: 'm'.repeat(model), later: [{ section: '2. Building', when: 'before the first feature is added' }, { section: '9. Lettering', when: 'when the part has lettering' }] }] })
      return answer({ guides: [{ topic, text: 's'.repeat(scan) }] })
    }
    if (name === 'reverse_feature_schema') return { text: `{"kind":"${args.kind}"}`, json: { kind: args.kind }, images: [] }
    return base(name, args)
  }
  return engine
}

test('the guides and the core schemas are read for the model into its opening, kept through a hand-over in a large context', async () => {
  const { primer } = await import('../src/agent.js')
  const engine = guideEngine()
  const llm = scriptedLlm([{ calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }])
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 10 })
  const opening = llm.seen[0][0].content[0].text
  assert.match(opening, /^Part\n\n---\nRead and asked for you before your first turn/)
  // In order: both guides, the building section (not the lettering one), the tools, the feature kinds.
  const at = (re) => opening.search(re)
  const order = [/guide_read \{ topic: "model" \}:/, /guide_read \{ topic: "scan-to-cad" \}:/, /guide_read \{ topic: "model", section: "2\. Building" \}:/, /banana_tools \{ names: \["reverse_plan_set", "reverse_body_review", "reverse_feature_add", "reverse_feature_schema"/, /reverse_feature_schema \{ kind: "sketch" \}:\n\{"kind":"sketch"\}/]
  for (const re of order) assert.ok(at(re) > 0, String(re))
  assert.deepEqual(order.map(at), order.map(at).toSorted((x, y) => x - y))
  assert.doesNotMatch(opening, /section: "9\. Lettering" \}:/, 'a section for later is left for its moment')
  // Past the cap, or no guide read: none.
  assert.equal(await primer({ engine: guideEngine(), max: 10000 }), '')
  const failing = { tools: new Map(), call: async () => Promise.reject(Object.assign(new Error('no page'), { code: 'engine' })) }
  assert.equal(await primer({ engine: failing }), '')
  // A piece that does not fit is left out, the smaller ones after it kept.
  const fit = await primer({ engine: guideEngine(), max: 80000 })
  assert.doesNotMatch(fit, /topic: "scan-to-cad"/)
  assert.match(fit, /section: "2\. Building"/)
  assert.match(fit, /banana_tools/)
})

test('a small context: the model guide, its building section and the tools first, for the first context only', async () => {
  // 65 536 tokens: about 130k characters of room, 78k of them for the primer.
  const engine = guideEngine()
  const turns = [{ calls: [{ id: 'a', name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] }, { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }]
  const llm = scriptedLlm(turns)
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 10, contextTokens: 65536 })
  const opening = llm.seen[0][0].content[0].text
  assert.match(opening, /guide_read \{ topic: "model" \}:/)
  assert.match(opening, /section: "2\. Building"/)
  assert.match(opening, /banana_tools \{ names: \["reverse_plan_set", "reverse_body_review", "reverse_feature_add", "reverse_feature_schema"/)
  assert.doesNotMatch(opening, /topic: "scan-to-cad"/, 'the long guide left for the model to read')
  assert.ok(opening.length < 0.6 * 130000 + 200)
})

test('a small context hands over: the guides read for it leave the opening, the handover is asked to carry what it needs', async () => {
  const { runAgent: run } = await import('../src/agent.js')
  const engine = guideEngine()
  const base = engine.call
  // Long answers fill the room: a hand-over after a few turns.
  engine.call = async (name, args) => (name === 'scan_qa' ? { text: 'q'.repeat(11000), json: {}, images: [] } : base(name, args))
  const asked = []
  const llm = {
    label: 'fake',
    vision: true,
    async chat(req) {
      const last = JSON.stringify(req.messages.at(-1))
      asked.push({ handover: last.includes('Write a handover for yourself'), carry: last.includes('go with the reset'), primed: JSON.stringify(req.messages[0]).includes('Read and asked for you before your first turn'), system: req.system })
      if (asked.at(-1).handover) return { text: 'HANDOVER: the plan is set.', toolCalls: [], usage: { input: 1, output: 1 } }
      const n = asked.filter((x) => !x.handover).length
      return n < 8 ? { text: '', toolCalls: [{ id: `q${n}`, name: 'banana', args: { tool: 'scan_qa', arguments: {} } }], usage: { input: 1, output: 1 } } : { text: '', toolCalls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }], usage: { input: 1, output: 1 } }
    },
  }
  const logs = []
  await run({ engine, llm, job: job(), context: 'Part', maxSteps: 20, contextTokens: 65536, log: (l) => logs.push(l) })
  const h = asked.findIndex((x) => x.handover)
  assert.ok(h > 0, 'handed over')
  assert.equal(asked[h].carry, true, 'told the guides go with the reset')
  assert.ok(asked[0].primed)
  assert.equal(asked[h + 1].primed, false, 'the fresh context has no primer')
  assert.match(asked[h + 1].system, /were read for you at the run's start/)
  assert.ok(logs.some((l) => /a small context, handed over/.test(l)))
})

test('the best closed part a review scores is kept: an open one or another tolerance is not', async () => {
  const engine = fakeEngine()
  const base = engine.call
  // Reviews in order: 80 % closed, 90 % open, 85 % closed, 95 % at another tolerance.
  const reviews = [
    { withinT: 80, closed: true, T: 0.1 },
    { withinT: 90, closed: false, T: 0.1 },
    { withinT: 85, closed: true, T: 0.1 },
    { withinT: 95, closed: true, T: 0.2 },
  ]
  let at = -1
  engine.call = async (name, args) => {
    if (name === 'reverse_body_review') {
      at++
      return { text: '{}', json: { tolerance: reviews[at].T, score: { withinT: reviews[at].withinT } }, images: [] }
    }
    if (name === 'reverse_body_check') return { text: '{}', json: { bodies: [{ closed: reviews[at].closed, solids: 1 }] }, images: [] }
    if (name === 'history_checkpoint') return { text: '{}', json: { checkpoint: `c${at}` }, images: [] }
    if (name === 'project_save') return { text: '{}', json: {}, images: [] }
    return base(name, args)
  }
  const review = (id) => ({ calls: [{ id, name: 'banana', args: { tool: 'reverse_body_review', arguments: {} } }] })
  const llm = scriptedLlm([review('a'), review('b'), review('c'), review('d'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }])
  const j = job()
  const r = await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 20, primer: false })
  assert.deepEqual(r.best, { withinT: 85, T: 0.1, turn: 3, checkpoint: 'c2', file: path.join(j.dir, 'best-part.bananascan') })
})

/** An engine whose reviews answer the targets given, in order (the last again after them). */
function reviewEngine(targets) {
  const engine = fakeEngine()
  const base = engine.call
  let at = -1
  engine.call = async (name, args) => {
    if (name === 'reverse_body_review') {
      at = Math.min(at + 1, targets.length - 1)
      const target = targets[at]
      const json = { tolerance: 0.1, score: { withinT: target.got }, target }
      return { text: JSON.stringify(json), json, images: [] }
    }
    if (name === 'reverse_body_check') return { text: '{}', json: { bodies: [{ closed: true, solids: 1 }] }, images: [] }
    return base(name, args)
  }
  return engine
}
const reviewCall = (id) => ({ calls: [{ id, name: 'banana', args: { tool: 'reverse_body_review', arguments: {} } }] })
const workCall = (id) => ({ calls: [{ id, name: 'banana', args: { tool: 'scan_qa', arguments: {} } }] })
const toolAnswers = (messages) => messages.filter((m) => m.role === 'tool').flatMap((m) => m.results.map((x) => x.content))
const saidTo = (messages) => messages.filter((m) => m.role === 'user').map((m) => m.content?.[0]?.text ?? '')

test('under a review at or over the target: met — stop; regions not ticked — tick them; else what keeps it open; nothing below it', async () => {
  const { verdictNote, MET_END } = await import('../src/agent.js')
  assert.equal(verdictNote(null), '')
  assert.equal(verdictNote({ target: 90, got: 88.9, met: false, regions: { open: ['Hooks'] }, next: 'not done: 88.9 % of 90' }), '', 'below the target the review speaks for itself')
  const met = verdictNote({ target: 90, got: 98.4, met: true, regions: { open: [] } })
  assert.match(met, /The plan's verdict is met \(98\.4 % ≥ 90 %, nothing open\)\. Stop here\./)
  assert.match(met, new RegExp(`${MET_END} turns after a verdict met the app ends the run itself`))
  const open = verdictNote({ target: 90, got: 99, met: false, regions: { open: ['Outline and plate', 'Left underside cove'] }, featurePatches: { overT: 0 }, next: 'not done: 2 regions open' })
  assert.match(open, /The score meets the plan's target \(99 % ≥ 90 %\)\. What keeps the verdict open is the plan: 2 regions not ticked \(Outline and plate, Left underside cove\)\./)
  assert.match(open, /reverse_plan_tick \{ region, feature \}/)
  const patch = verdictNote({ target: 90, got: 95.7, met: false, regions: { open: ['Hooks'] }, featurePatches: { overT: 2 }, next: 'not done: 2 feature patches over T' })
  assert.match(patch, /the verdict is still open: not done: 2 feature patches over T\nClose it as rule 12 says/)
})

test('the verdict met: the model is told under the review, told again two turns on, and the app ends the run five turns on', async () => {
  const engine = reviewEngine([{ target: 90, got: 98.4, tolerance: 0.1, met: true, regions: { open: [] } }])
  const llm = scriptedLlm([reviewCall('r'), workCall('a'), workCall('b'), workCall('c'), workCall('d'), workCall('e'), workCall('f'), workCall('g')])
  const logs = []
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 30, primer: false, log: (l) => logs.push(l) })
  assert.match(toolAnswers(llm.seen[1])[0], /The plan's verdict is met \(98\.4 % ≥ 90 %, nothing open\)\. Stop here\./)
  assert.equal(r.usage.turns, 6, 'the review and five turns after it')
  assert.deepEqual({ status: r.finish.status, withinT: r.finish.withinT, tolerance: r.finish.tolerance, byApp: r.finish.byApp }, { status: 'met', withinT: 98.4, tolerance: 0.1, byApp: true })
  assert.match(r.finish.summary, /met at turn 1: 98\.4 % .* went on for 5 turns without calling finish/)
  const told = saidTo(llm.seen.at(-1)).filter((x) => /has been met since turn 1/.test(x))
  assert.equal(told.length, 1, 'told once, two turns on')
  assert.match(told[0], /Call finish now.* 3 turns from now the app ends the run itself/)
  assert.ok(logs.some((l) => /the run ends here/.test(l)))
})

test('the verdict met and the model finishes: its own finish, no word from the app; a later review not met takes the stop back', async () => {
  const engine = reviewEngine([{ target: 90, got: 98.4, tolerance: 0.1, met: true, regions: { open: [] } }])
  const llm = scriptedLlm([reviewCall('r'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'mine' } }] }])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 30, primer: false })
  assert.equal(r.finish.summary, 'mine')
  assert.equal(r.finish.byApp, undefined)
  assert.equal(r.usage.turns, 2)
  // Met at 93.8 %, then met again at 99.5 % after a closing change: the app's words and its finish carry the later numbers.
  const better = reviewEngine([{ target: 90, got: 93.8, tolerance: 0.1, met: true, regions: { open: [] } }, { target: 90, got: 99.5, tolerance: 0.1, met: true, regions: { open: [] } }])
  const llm3 = scriptedLlm([reviewCall('r1'), reviewCall('r2'), workCall('a'), workCall('b'), workCall('c'), workCall('d'), workCall('e')])
  const r3 = await runAgent({ engine: better, llm: llm3, job: job(), context: 'Part', maxSteps: 30, primer: false })
  assert.equal(r3.finish.withinT, 99.5)
  assert.match(r3.finish.summary, /met at turn 1: 99\.5 %/)
  assert.equal(r3.usage.turns, 6)
  // Met, then a change that opened it again: the run goes on past five turns.
  const again = reviewEngine([
    { target: 90, got: 98.4, tolerance: 0.1, met: true, regions: { open: [] } },
    { target: 90, got: 97, tolerance: 0.1, met: false, regions: { open: ['Hooks'] }, featurePatches: { overT: 0 }, next: 'not done: 1 region open (Hooks)' },
  ])
  const llm2 = scriptedLlm([reviewCall('r1'), reviewCall('r2'), workCall('a'), workCall('b'), workCall('c'), workCall('d'), workCall('e'), workCall('g'), { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 'hooks open' } }] }])
  const r2 = await runAgent({ engine: again, llm: llm2, job: job(), context: 'Part', maxSteps: 30, primer: false })
  assert.equal(r2.finish.summary, 'hooks open')
  assert.equal(r2.usage.turns, 9)
  // Told under its review what keeps the verdict open, its finish not_done is not sent back for that.
  assert.ok(!saidTo(llm2.seen.at(-1)).some((x) => /verdict is still open/.test(x)))
  assert.match(toolAnswers(llm2.seen[2])[1], /1 region not ticked \(Hooks\)/)
})

test('a finish sent back and answered with words alone stands; its tool answer says it ended nothing', async () => {
  const engine = fakeEngine()
  const base = engine.call
  engine.call = async (name, args) =>
    name === 'reverse_body_review' && args?.places === 6
      ? { text: '', images: [], json: { target: { target: 90, got: 98.8, met: false, next: 'not done: 1 region open (End hooks)' } } }
      : base(name, args)
  const llm = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'hooks unresolved' } }] },
    { text: 'The run has already been finalized as not_done.' },
    { text: 'Still finalized.' },
  ])
  const logs = []
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 20, primer: false, log: (l) => logs.push(l) })
  assert.equal(r.finish.summary, 'hooks unresolved')
  assert.equal(r.usage.turns, 2, 'the turn of words ends the run: none spent telling it nobody reads the chat')
  assert.match(toolAnswers(llm.seen[1])[0], /^Not accepted yet: the app sent this finish back/)
  assert.ok(logs.some((l) => /its finish stands/.test(l)))
  // Sent back, then at work again: a later turn of words alone is not that finish standing.
  const llm2 = scriptedLlm([
    { calls: [{ id: 'f1', name: 'finish', args: { status: 'not_done', summary: 'first' } }] },
    workCall('a'),
    { text: 'Thinking aloud.' },
    { calls: [{ id: 'f2', name: 'finish', args: { status: 'not_done', summary: 'second' } }] },
  ])
  const r2 = await runAgent({ engine, llm: llm2, job: job(), context: 'Part', maxSteps: 20, primer: false })
  assert.equal(r2.finish.summary, 'second')
  assert.equal(r2.usage.turns, 4)
})

test('the session as it stands, the sections due before the first measurement and feature, and six views go in the opening', async () => {
  const engine = guideEngine()
  for (const n of ['bananascan_status', 'session_state']) engine.tools.set(n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } })
  const base = engine.call
  engine.call = async (name, args) => {
    if (name === 'bananascan_status') return { text: '{"connected":true}', json: { connected: true }, images: [] }
    if (name === 'session_state') return { text: '{"scan":{"fileName":"part.stl"}}', json: {}, images: [] }
    if (name === 'guide_read' && [args.topic].flat()[0] === 'scan-to-cad' && !args.section) {
      const o = { guides: [{ topic: 'scan-to-cad', text: 's'.repeat(59000), later: [{ section: '3. Measuring', when: 'before the first measurement for a feature — a fit, a section read, a height map' }] }] }
      return { text: JSON.stringify(o), json: o, images: [] }
    }
    return base(name, args)
  }
  const llm = scriptedLlm([{ calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }])
  const j = job()
  await runAgent({ engine, llm, job: j, context: 'Part', maxSteps: 10 })
  const [text, image] = llm.seen[0][0].content
  assert.match(text.text, /bananascan_status \{\}, as it answers now:\n\{"connected":true\}/)
  assert.match(text.text, /session_state \{\}, as it answers now:\n\{"scan":\{"fileName":"part\.stl"\}\}/)
  assert.match(text.text, /guide_read \{ topic: "scan-to-cad", section: "3\. Measuring" \}:/)
  assert.match(text.text, /guide_read \{ topic: "model", section: "2\. Building" \}:/)
  assert.match(text.text, /reverse_feature_schema \{ kind: "sketch", field: "sketch\.fit" \}:/)
  assert.match(text.text, /view_render \{ views: \["iso","top","bottom","front","rear","left"\] \}: the picture with this message/)
  assert.deepEqual(image, { type: 'image', mime: 'image/png', data: 'AAAA' })
  assert.ok(fs.existsSync(path.join(j.dir, 'agent', 'view-opening.png')))
  // A model that does not see gets no picture.
  const blind = scriptedLlm([{ calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }], { vision: false })
  await runAgent({ engine, llm: blind, job: job(), context: 'Part', maxSteps: 10 })
  assert.equal(blind.seen[0][0].content.length, 1)
  assert.doesNotMatch(blind.seen[0][0].content[0].text, /the picture with this message/)
})

/** An angle check's answer (angles.js angleCheck) with two walls of one sweep off, a face and a round of their own, and a pair. */
const anglesOff = () => ({
  limitDeg: 0.5,
  met: false,
  off: 5,
  faces: { checked: 12, read: 10, ok: 6, off: 4, unread: 2 },
  pairs: { checked: 40, exact: 30, ok: 9, off: 1, asScanned: 0, look: 0 },
  sweeps: [{ feature: 'Scale blank', walls: 6, read: 5, alike: 4, ids: ['P1', 'P2'], partDir: [0, 0, 1], scanDir: [0, -0.01484, 0.99989], offDeg: 0.853, mends: 2 }],
  elements: [
    { id: 'P1', kind: 'plane', features: ['Scale blank'], at: [41.74, -12.08, 1.09], tiltDeg: 0.853, verdict: 'off', lean: { axis: 'Z', deg: -0.85 }, turnDeg: 0.02 },
    { id: 'P2', kind: 'plane', features: ['Scale blank'], at: [44.32, 14.74, 1.26], tiltDeg: 0.844, verdict: 'off', lean: { axis: 'Z', deg: 0.84 }, turnDeg: -0.03 },
    { id: 'P7', kind: 'plane', features: ['Tip recess'], faceList: [{ body: 'Part', index: 20 }], at: [-55.41, -10.57, 2.72], tiltDeg: 1.243, verdict: 'off', lean: { axis: 'Z', deg: -0.4 }, turnDeg: 1.18 },
    { id: 'A3', kind: 'axis', features: ['Pivot seat'], diameter: 9.47, at: [-10.24, 8.27, 2.96], tiltDeg: 0.644, verdict: 'off' },
    { id: 'P9', kind: 'plane', features: ['Scale blank'], at: [0, 0, 5], tiltDeg: 0.1, verdict: 'ok' },
  ],
  pairList: [{ a: { id: 'P7', kind: 'plane', features: ['Tip recess'] }, b: { id: 'P9', kind: 'plane', features: ['Scale blank'] }, relation: 'square', nominal: 90, offDeg: 1.254, scanOffDeg: 0.11, verdict: 'off' }],
})
const anglesOk = () => ({ limitDeg: 0.5, met: true, off: 0, faces: { checked: 12, read: 10, ok: 10, off: 0, unread: 2 }, pairs: { checked: 40, exact: 30, ok: 10, off: 0 }, sweeps: [], elements: [], pairList: [] })
const metTarget = (got = 99.5) => ({ target: 90, got, tolerance: 0.1, met: true, regions: { open: [] } })

test("the app's angle check in words for the model: walls leaning alike as one cause, the rest face by face, the pairs, how to correct", async () => {
  const { anglesNote, verdictNote, ANGLE_ROUNDS } = await import('../src/agent.js')
  const note = anglesNote(anglesOff(), { round: 1 })
  assert.match(note, new RegExp(`^\\n\\nThe app's angle check \\(round 1 of ${ANGLE_ROUNDS}\\)`))
  assert.match(note, /at ±0\.5°: 4 faces lean against the scan and 1 pair is off\./)
  assert.match(note, /- Scale blank: 2 of its walls lean alike \(P1 0\.85°, P2 0\.84°\) — the scan's walls there run along \[0, -0\.01484, 0\.99989\], 0\.85° off the \[0, 0, 1\] yours run along\./)
  assert.match(note, /an extrude's `direction`, set by reverse_feature_update.*brings 2 of the 2 within ±0\.5°/)
  // The walls of the sweep are not said again face by face; the others are, each with which way the scan stands off it.
  assert.doesNotMatch(note, /- plane P1 \(Scale blank\) at/)
  assert.match(note, /- plane P7 \(Tip recess\), face 20, at -55\.4, -10\.6, 2\.7: 1\.24° — the scan's face looks 0\.4° more toward −Z than yours \(a lean\) and is turned 1\.18° about Z \(its line in the sketch\)/)
  assert.match(note, /- axis A3 \(Pivot seat\) Ø9\.47, at -10\.2, 8\.3, 3: 0\.64° — the scan's round there leans 0\.64° from its axis/)
  // The correction a leaning wall takes, as a call: a draft at the scan's own angle.
  assert.match(note, /kind: "draft", body, neutral: <the plane its foot stands on>, faces: \[<its face number>\], angleDeg: "fit"/)
  assert.match(note, /- a face turned: its line's direction in the sketch;/)
  // A face turned whose line the app found (pipeline.js linesUnder): the piece, what holds it, and the one edit that turns it.
  const edit = { sketch: 'Upper bevel cutter profile', remove: { constraints: [30] }, set: { 1: { a: [-99.9253, 10.9751], b: [-58.5478, 8.4634] } } }
  const bevel = { id: 'P33', kind: 'plane', features: ['Upper broad bevel'], faceList: [{ body: 'Part', index: 68 }], at: [-59.36, 13.08, 3.48], tiltDeg: 1.098, verdict: 'off', lean: { axis: 'Z', deg: 0.02 }, turnDeg: -3.47, line: { sketch: 'Upper bevel cutter profile', piece: 1, lineDeg: -3.47, tiltDeg: 1.098, held: [{ id: 30, kind: 'horizontal' }], edit } }
  const turned = anglesNote({ ...anglesOff(), elements: [...anglesOff().elements, bevel] }, { round: 1 })
  assert.match(turned, /- plane P33 \(Upper broad bevel\), face 68, at -59\.4, 13\.1, 3\.5: 1\.1° — the scan's face is turned 3\.47° about Z \(its line in the sketch: piece 1 of Upper bevel cutter profile, held horizontal by relation 30\)/)
  assert.ok(turned.includes(`- a face turned: its line's direction in the sketch — turned about the point under the face's middle, so nothing but its angle moves, the relation that held it level, upright or parallel taken out with it:\n  P33: reverse_sketch_edit ${JSON.stringify(edit)};`), turned)
  // Tangent to the piece beside it: named, no edit given.
  const tied = anglesNote({ ...anglesOff(), elements: [{ ...bevel, line: { ...bevel.line, held: [], bound: 'tangent', edit: undefined } }] }, { round: 1 })
  assert.match(tied, /\(its line in the sketch: piece 1 of Upper bevel cutter profile, tangent to the piece beside it, which turns with it\)/)
  assert.doesNotMatch(tied, /P33: reverse_sketch_edit/)
  // Asked while the part is still being built: now, and when the app looks again.
  // A round wall that leans: which way, and that its draft takes the angle as a number; one already drafted, its draft.
  const rim = { id: 'A1', kind: 'axis', features: ['Plate blank'], faceList: [{ body: 'Solid 1', index: 60 }], area: 94, at: [42.17, 14.9, 1.2], dir: [0, 0, 1], diameter: 595.77, tiltDeg: 0.617, scanDir: [0, -0.0063, 0.99998], lean: { axis: 'Z', deg: 0.33 }, wall: [0.012, 0.9999, 0], verdict: 'off' }
  const leaning = anglesNote({ ...anglesOff(), elements: [rim, { ...rim, id: 'A2', lean: undefined, wall: undefined, draftDeg: -0.8 }] }, { round: 1 })
  assert.match(leaning, /- axis A1 \(Plate blank\) Ø595\.77, face 60, at 42\.2, 14\.9, 1\.2: 0\.62° — at its most; along the whole of it the scan's wall looks 0\.33° more toward \+Z than yours \(a lean of a round wall: a draft on it takes the angle as a number, angleDeg: 0\.33 — "fit" reads flat faces only — and a wall that runs tangent into the rounds beside it takes none alone\)/)
  assert.match(leaning, /- axis A2 \(Plate blank\) Ø595\.77, face 60, at 42\.2, 14\.9, 1\.2: 0\.62° — the scan's round there leans 0\.62° from its axis \(a round wall with a draft of -0\.8°: the draft's angle is what to set\)/)
  assert.match(anglesNote(anglesOff(), { round: 1, met: false }), /Now is the cheapest time — what you build next stands on these faces\. The app checks again at the review whose verdict is met\./)
  assert.match(note, /- plane P7 \(Tip recess\) square to plane P9 \(Scale blank\): 1\.25° off on the part, 0\.11° on the scan/)
  assert.match(note, /Then one reverse_body_review: the app checks again \(2 rounds more\)/)
  assert.match(anglesNote(anglesOff(), { round: ANGLE_ROUNDS }), /the app checks again, a last time/)
  // The rounds used up: what is left, and nothing more asked.
  const last = anglesNote(anglesOff(), { round: ANGLE_ROUNDS, ask: false })
  assert.match(last, /4 faces lean against the scan and 1 pair is off, by more than ±0\.5° \(P1 0\.85°, P2 0\.84°, P7 1\.24°, A3 0\.64°\)\. It asks no more: leave them, and name them in finish's summary/)
  // Nothing off: said only where a correction was asked before.
  assert.equal(anglesNote(anglesOk(), { round: 0 }), '')
  assert.match(anglesNote(anglesOk(), { round: 1 }), /every face and pair read is within ±0\.5° now/)
  assert.equal(anglesNote(null), '')
  // The verdict met with angles asked for: not the place to stop.
  const held = verdictNote(metTarget(), { anglesOff: 5 })
  assert.doesNotMatch(held, /Stop here/)
  assert.match(held, /The plan's verdict is met \(99\.5 % ≥ 90 %, nothing open\).* What is left is the angles below/)
})

test('angles off under a verdict met: the model is asked to correct them, the run is not ended under it, and met stands once they pass', async () => {
  const answers = [anglesOff(), anglesOk()]
  let asked = 0
  const angles = async () => answers[Math.min(asked++, answers.length - 1)]
  const engine = reviewEngine([metTarget(99.5), metTarget(99.4)])
  const llm = scriptedLlm([reviewCall('r1'), workCall('a'), workCall('b'), workCall('c'), workCall('d'), workCall('e'), workCall('f'), reviewCall('r2'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'mine' } }] }])
  const logs = []
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 30, primer: false, angles, log: (l) => logs.push(l) })
  const first = toolAnswers(llm.seen[1])[0]
  assert.match(first, /What is left is the angles below/)
  assert.match(first, /The app's angle check \(round 1 of 3\)/)
  assert.doesNotMatch(first, /Stop here/)
  // Six turns of correcting: no word that the verdict has been met, and the app did not end the run.
  assert.ok(!saidTo(llm.seen.at(-1)).some((x) => /has been met since/.test(x)))
  const second = toolAnswers(llm.seen[8]).at(-1)
  assert.match(second, /The plan's verdict is met \(99\.4 % ≥ 90 %, nothing open\)\. Stop here\./)
  assert.match(second, /every face and pair read is within ±0\.5° now/)
  assert.equal(asked, 2)
  assert.equal(r.finish.summary, 'mine')
  assert.equal(r.usage.turns, 9)
  assert.ok(logs.some((l) => /angle check put to the model \(round 1 of 3\): 4 faces and 1 pairs off, 2 walls of Scale blank leaning alike/.test(l)))
})

test('the angle check asks three times, then only says what is left; before the verdict is met it asks once; none where it cannot be made', async () => {
  const { ANGLE_ROUNDS } = await import('../src/agent.js')
  // Off every time: three rounds asked, the fourth review says it asks no more and the verdict's met stands.
  let asked = 0
  const engine = reviewEngine([metTarget()])
  const llm = scriptedLlm([reviewCall('r1'), reviewCall('r2'), reviewCall('r3'), reviewCall('r4'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'angles left: P7' } }] }])
  const r = await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 30, primer: false, angles: async () => (asked++, anglesOff()) })
  assert.equal(asked, ANGLE_ROUNDS + 1)
  const answers = toolAnswers(llm.seen[4])
  assert.match(answers[2], /round 3 of 3.*a last time/s)
  assert.match(answers[3], /Stop here\..*It asks no more: leave them, and name them in finish's summary/s)
  assert.equal(r.finish.summary, 'angles left: P7')
  // The score over the target with regions still open: asked once, as soon as it is — not again until the verdict is met.
  let early = 0
  const open = { target: 90, got: 93.8, tolerance: 0.1, met: false, regions: { open: ['Hooks'] }, featurePatches: { overT: 0 }, next: 'not done: 1 region open (Hooks)' }
  const building = reviewEngine([{ ...open, got: 88 }, open, open, metTarget()])
  const llm2 = scriptedLlm([reviewCall('r1'), reviewCall('r2'), reviewCall('r3'), reviewCall('r4'), { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 'x' } }] }])
  await runAgent({ engine: building, llm: llm2, job: job(), context: 'Part', maxSteps: 30, primer: false, angles: async () => (early++, anglesOff()) })
  assert.equal(early, 2, 'not below the target; once while building; again at the verdict met')
  const built = toolAnswers(llm2.seen[4])
  assert.doesNotMatch(built[0], /angle check/)
  assert.match(built[1], /1 region not ticked \(Hooks\).*The app's angle check \(round 1 of 3\)/s)
  assert.doesNotMatch(built[2], /angle check/)
  assert.match(built[3], /What is left is the angles below.*round 2 of 3/s)
  // The check cannot be made (no closed solid, the comparison refused): the verdict speaks alone, and after two tries it is not asked for.
  let failed = 0
  const llm3 = scriptedLlm([reviewCall('r1'), reviewCall('r2'), reviewCall('r3'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'y' } }] }])
  await runAgent({ engine: reviewEngine([metTarget()]), llm: llm3, job: job(), context: 'Part', maxSteps: 30, primer: false, angles: async () => (failed++, null) })
  assert.equal(failed, 2)
  assert.match(toolAnswers(llm3.seen[1])[0], /Stop here\./)
  // Too few turns left to correct in: said, not asked.
  const llm4 = scriptedLlm([reviewCall('r1'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'z' } }] }])
  await runAgent({ engine: reviewEngine([metTarget()]), llm: llm4, job: job(), context: 'Part', maxSteps: 5, primer: false, angles: async () => anglesOff() })
  assert.match(toolAnswers(llm4.seen[1])[0], /Stop here\..*It asks no more/s)
})

/** A sketch's curve drawn as lines, as pipeline.js sketchCurves gives it. */
const curveFound = () => {
  const row = { pieces: [16, 17, 18, 19, 20, 21, 22, 23], stepDeg: 2.26, lengthMm: 24.26, ccw: true, arc: { c: [2.58881, 48.83785], r: 75.25781, start: -0.9314085, sweep: 0.3223958, residualMm: 0.0176, bowMm: 0.0269 } }
  const edit = { remove: { pieces: row.pieces }, add: { entities: [{ kind: 'arc', id: 146, c: [2.58881, 48.83785], r: 75.25781, start: -0.9314085, sweep: 0.3223958 }], constraints: [{ kind: 'coincident', p: { entity: 146, at: 'a' }, q: { entity: 15, at: 'b' } }] } }
  return [{ sketch: 'Scale plan', frame: null, sweeps: ['Scale blank'], rows: [row], edit }]
}

test('a curve drawn as a row of short lines is said under the answer that drew it, once, with the call that redraws it', async () => {
  const { curvesNote, anglesNote } = await import('../src/agent.js')
  assert.equal(curvesNote([]), '')
  const note = curvesNote(curveFound())
  assert.match(note, /a curved edge is drawn as a row of short lines/)
  assert.match(note, /- Scale plan: pieces 16–23, 8 lines turning 2\.26° each over 24\.26 mm — an arc of R 75\.26 mm, their corners within 0\.02 mm of it\. One call redraws it:/)
  assert.ok(note.includes('reverse_sketch_edit {"sketch":"Scale plan","remove":{"pieces":[16,17,18,19,20,21,22,23]},"add":{"entities":[{"kind":"arc","id":146,'), note)
  assert.match(note, /Leave a row as it is only where the part truly has flats there/)
  // In the run: under the sketch edit's answer, not under a read; the same row is not said again.
  const engine = fakeEngine()
  for (const n of ['reverse_sketch_edit', 'reverse_feature_add']) engine.tools.set(n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } })
  const sketch = (id) => ({ calls: [{ id, name: 'banana', args: { tool: 'reverse_sketch_edit', arguments: { sketch: 'Scale plan' } } }] })
  const llm = scriptedLlm([workCall('q'), sketch('s1'), sketch('s2'), { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
  let read = 0
  const logs = []
  await runAgent({ engine, llm, job: job(), context: 'Part', maxSteps: 10, primer: false, log: (l) => logs.push(l), curves: async () => (read++, curveFound()) })
  const answers = toolAnswers(llm.seen[3])
  assert.equal(read, 2)
  assert.doesNotMatch(answers[0], /The app read the sketch/)
  assert.match(answers[1], /The app read the sketch: a curved edge is drawn as a row of short lines/)
  assert.doesNotMatch(answers[2], /The app read the sketch/)
  assert.ok(logs.some((l) => /Curves drawn as rows of short lines said to the model: Scale plan \(8 lines, R 75\.3\)/.test(l)), logs.join('\n'))
  // A read that fails says nothing and ends nothing.
  const llm2 = scriptedLlm([sketch('s1'), { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
  const r2 = await runAgent({ engine, llm: llm2, job: job(), context: 'Part', maxSteps: 10, primer: false, curves: async () => Promise.reject(new Error('no list')) })
  assert.equal(r2.finish.status, 'not_done')
  // The angle check's note: a wall off that is a flat of such a row is named as that — an arc, no draft — with the call.
  const a = anglesOff()
  a.sweeps = []
  a.elements[1].row = { sketch: 'Scale plan', pieces: [16, 17, 18, 19, 20, 21, 22, 23], lines: 8, radius: 75.26 }
  a.pairList.push({ a: { id: 'P2', kind: 'plane', features: ['Scale blank'] }, b: { id: 'P9', kind: 'plane', features: ['Scale blank'] }, relation: 'parallel', nominal: 0, offDeg: 1.984, scanOffDeg: 2.829, verdict: 'off' })
  a.curves = curveFound()
  const angled = anglesNote(a, { round: 1 })
  assert.match(angled, /plane P2 \(Scale blank\), at 44\.3, 14\.7, 1\.3: 0\.84° — one flat of a curve — Scale plan draws that edge as 8 short lines \(pieces 16–23\), and a flat along a curve reads tilted: redraw the row as one arc, no draft/)
  assert.match(angled, /1\.98° off on the part, 2\.83° on the scan — flats of a curve drawn as lines \(Scale plan\): one arc ends the pair/)
  assert.match(angled, /- a flat of a curve drawn as lines \(said above\): neither a draft nor a line turned — the row redrawn as one arc:\n {2}reverse_sketch_edit \{"sketch":"Scale plan"/)
  // The wall that only leans keeps its own words.
  assert.match(angled, /plane P1 \(Scale blank\), at 41\.7, -12\.1, 1\.1: 0\.85° — the scan's face looks 0\.85° more toward −Z than yours \(a lean\)/)
  assert.match(anglesNote(anglesOff(), { round: 1 }), /the row redrawn as one arc \(reverse_sketch_edit: its pieces removed/)
  // A wall flat to the scan but for a strip along one edge (angles.js stripOf): no lean said, no draft — the edge to move.
  const s = anglesOff()
  s.sweeps = []
  s.elements[2] = { id: 'P25', kind: 'plane', features: ['Scale blank'], faceList: [{ body: 'Part', index: 4 }], at: [-54.16, -10.52, 2.73], tiltDeg: 4.14, verdict: 'off', lean: { axis: 'Z', deg: -4.14 }, turnDeg: -0.07, strip: { toward: '−Z', dir: [-0.016, 0, -1], at: [-54.17, -10.52, 2.28], widthMm: 0.4, flatMm: 1.09, offMm: 0.177, flatTiltDeg: 0.05 } }
  const edged = anglesNote(s, { round: 1 })
  assert.match(edged, /plane P25 \(Scale blank\), face 4, at -54\.2, -10\.5, 2\.7: 4\.14° — no lean — its flat reads 0\.05° to the scan over 1\.09 mm, and only the 0\.4 mm strip along its edge toward −Z stands off it, up to 0\.18 mm outside the scan: the scan turns away there — a round, a bevel or a step the face runs over\. No draft: the flat ends at -54\.2, -10\.5, 2\.3\n/)
  assert.match(edged, /- a flat with a strip off along one edge \(said above\): neither a draft nor a line turned — that edge moved to where the scan turns: the round, bevel or chamfer beside the face made that much larger/)
  assert.doesNotMatch(edged, /P25[^\n]*\(a lean\)/)
  // The scan standing out there instead; and no such bullet where no face has a strip.
  s.elements[2].strip.offMm = -0.09
  assert.match(anglesNote(s, { round: 1 }), /up to 0\.09 mm inside the scan: the scan stands out there — a step, a rib or a flare the face cuts through/)
  assert.doesNotMatch(anglesNote(anglesOff(), { round: 1 }), /a strip off along one edge/)
  // A flat face so far off that the scan has another surface there (angles.js OTHER_SURFACE_DEG): counted apart, no
  // lean said, no draft and no line turned — the face to rebuild. The lock-side scale's strip under the 45° bevel.
  const o = anglesOff()
  o.sweeps = []
  o.elements[2] = { id: 'P19', kind: 'plane', features: ['Scale blank'], faceList: [{ body: 'Part', index: 30 }], at: [25.39, -12.27, 2], tiltDeg: 43.491, verdict: 'off', lean: { axis: 'Z', deg: 43.49 }, turnDeg: -0.01, other: { underShare: 0.25, reachMm: 1, insideMm: 0.95, outsideMm: 0 }, line: { sketch: 'Scale master', piece: 4, tiltDeg: 0.01, lineDeg: 0.01, edit: { sketch: 'Scale master' } } }
  const far = anglesNote(o, { round: 1 })
  assert.match(far, /at ±0\.5°: 3 faces lean against the scan, 1 face stands where the scan has another surface and 1 pair is off\./)
  assert.match(far, /plane P19 \(Scale blank\), face 30, at 25\.4, -12\.3, 2: 43\.49° — no lean — that far off, the scan has another surface there: a bevel, a round or a step where yours is flat, or no face where yours stands \(scan within 1 mm of 25 % of it, the face up to 0\.95 mm inside the scan there\)\. No draft, no line turned\n/)
  assert.match(far, /- a face where the scan has another surface \(said above\): neither a draft nor a line turned — cut a section through it square to the face \(section_cut, section_render\) and rebuild what makes the face as the scan runs there: the bevel, round or step it lacks added, or the cut that made it taken back where the scan is solid;\n- a face turned/)
  assert.doesNotMatch(far, /P19[^\n]*\(a lean\)|P19: reverse_sketch_edit/)
  // The others keep their words, and where no face is that far off nothing of it is said.
  assert.match(far, /plane P1 \(Scale blank\), at 41\.7, -12\.1, 1\.1: 0\.85° — the scan's face looks 0\.85° more toward −Z than yours \(a lean\)/)
  assert.match(anglesNote(anglesOff(), { round: 1 }), /at ±0\.5°: 4 faces lean against the scan and 1 pair is off\./)
  assert.doesNotMatch(anglesNote(anglesOff(), { round: 1 }), /another surface/)
})

test('a run whose verdict stays open is asked the angle check again twelve turns on, three rounds in all', async () => {
  const { ANGLE_GAP, ANGLE_ROUNDS } = await import('../src/agent.js')
  // The score past the target, a region of the plan still open: every review answers so.
  const open = { target: 90, got: 94, tolerance: 0.1, met: false, regions: { open: ['Underside cove'] } }
  const turns = Array.from({ length: 3 * ANGLE_GAP + 2 }, (_, i) => reviewCall(`r${i}`))
  const llm = scriptedLlm([...turns, { calls: [{ id: 'f', name: 'finish', args: { status: 'not_done', summary: 's' } }] }])
  const asked = []
  await runAgent({ engine: reviewEngine([open]), llm, job: job(), context: 'Part', maxSteps: 60, primer: false, angles: async () => (asked.push(llm.seen.length), anglesOff()) })
  // At the first review, then each ANGLE_GAP turns after the last round; the rounds used up, no more while it stays open.
  assert.deepEqual(asked, [1, 1 + ANGLE_GAP, 1 + 2 * ANGLE_GAP])
  assert.equal(asked.length, ANGLE_ROUNDS)
  const answers = toolAnswers(llm.seen.at(-1))
  assert.match(answers[ANGLE_GAP], /The app's angle check \(round 2 of 3\)/)
  assert.doesNotMatch(answers[ANGLE_GAP - 1], /The app's angle check/)
})

test('a correction that turns a true face off is said to the model once, the rounds used up or not, to be taken back', async () => {
  const { anglesWorse, anglesNote } = await import('../src/agent.js')
  // The ledge of 12 Dec: its extrude's draftDeg set for one wall leaned the slit's wall, true until then, and 40 pairs with it.
  const broken = () => {
    const a = anglesOff()
    a.elements[4] = { id: 'P24', kind: 'plane', features: ['Lock ledge'], faceList: [{ body: 'Part', index: 53 }], at: [0.03, 0, 5.02], tiltDeg: 1.436, verdict: 'off', lean: { axis: 'X', deg: 0 }, turnDeg: -1.44 }
    for (let i = 0; i < 40; i++) a.pairList.push({ a: { id: 'P24', kind: 'plane', features: ['Lock ledge'] }, b: { id: `A${i}`, kind: 'axis', features: ['Scale blank'] }, relation: 'parallel', nominal: 0, offDeg: 1.45, scanOffDeg: 0.014, verdict: 'off' })
    Object.assign(a, { off: 46, faces: { ...a.faces, off: 5 }, pairs: { ...a.pairs, off: 41 } })
    return a
  }
  const w = anglesWorse(anglesOff(), broken())
  assert.deepEqual([w.was, w.now, w.faces.map((e) => [e.id, e.pairs])], [5, 46, [['P24', 40]]])
  // No more off in all, or what is newly off was not there before (a feature built since): nothing to take back.
  assert.equal(anglesWorse(broken(), broken()), null)
  assert.equal(anglesWorse(null, broken()), null)
  const built = broken()
  built.elements[4].at = [30, 2, 1]
  assert.equal(anglesWorse(anglesOff(), built), null)
  // In words: with the rounds used up, and within a round.
  const said = anglesNote(broken(), { round: 3, ask: false, worse: w })
  assert.match(said, /Worse than at the last check: 46 off where 5 were\. A face that read true then is off now: plane P24 \(Lock ledge\), face 53, at 0, 0, 5, 1\.44° \(in 40 of the pairs off\)\. What you changed since moved it: a correction leans its own face only — an extrude's `draftDeg` or `direction` leans every wall of the feature, a sketch line turned moves every face drawn from it\. Take that change back \(history_undo, or the value set back to what it was\) and leave the face it was meant for as it stood, named in finish's summary; then one reverse_body_review\. Of the rest it asks no more: leave them/)
  assert.match(anglesNote(broken(), { round: 2, worse: w }), /±0\.5°\.\n\nWorse than at the last check: 46 off where 5 were\./)
  assert.doesNotMatch(anglesNote(broken(), { round: 3, ask: false }), /Worse than/)
  assert.match(anglesNote(anglesOff(), { round: 1 }), /The extrude's own `draftDeg` leans every wall of it, the true ones too: only where all of them lean alike/)
  // In the run: three rounds, then the check reads worse — said, and the run not ended under it; put back, it asks no
  // more; worse a second time, not said again.
  const checks = [anglesOff, anglesOff, anglesOff, broken, anglesOff, broken]
  let n = 0
  const logs = []
  const llm = scriptedLlm([...checks.map((_, i) => reviewCall(`r${i}`)), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 's' } }] }])
  await runAgent({ engine: reviewEngine([metTarget()]), llm, job: job(), context: 'Part', maxSteps: 40, primer: false, onEvent: (e) => e.type === 'log' && logs.push(e.text), log: (l) => logs.push(l), angles: async () => checks[Math.min(n++, checks.length - 1)]() })
  const answers = toolAnswers(llm.seen.at(-1))
  assert.match(answers[2], /The app's angle check \(round 3 of 3\)/)
  assert.match(answers[3], /Worse than at the last check: 46 off where 5 were\..*Of the rest it asks no more/s)
  assert.match(answers[3], /What is left is the angles below/, 'the verdict is not yet the place to stop')
  assert.match(answers[4], /It asks no more: leave them/)
  assert.doesNotMatch(answers[4], /Worse than/)
  assert.doesNotMatch(answers[5], /Worse than/)
})

test("the app's fin check in words for the model: each fin with its faces and the cut that left it; the verdict held open while one is asked for; asked twice, then only said", async () => {
  const { finsNote, verdictNote, FIN_ROUNDS } = await import('../src/agent.js')
  const fin = { at: [61.53, 2.25, 4], sizeMm: [8.6, 2.2], areaMm2: 17, thickMm: [0.006, 0.122], spots: 707, scan: { read: 1, within: 0.05, none: 0.79 }, probed: 5, faces: [{ index: 73, kind: 'plane', feature: 'Tip recess' }, { index: 34, kind: 'cylinder', feature: 'Scale blank' }], cause: { cut: 'Tip recess', short: 'Scale blank' } }
  const flat = { at: [-41.52, -12.65, 0.84], sizeMm: [2.8, 1.9], areaMm2: 2.2, thickMm: [0, 0], spots: 405, scan: { read: 1, within: 0, none: 0.99 } }
  const fins = (...list) => ({ T: 0.1, limitMm: 0.3, list })
  const note = finsNote(fins(fin, flat), { round: 1 })
  assert.match(note, /^\n\nThe app's fin check \(round 1 of 2\) — the part's own mesh read for walls under 0\.3 mm thick, each then measured exactly through the solid: 2 fins, where the scan has no such wall\.\n- 8\.6 × 2\.2 mm, 0\.006–0\.122 mm thick, at 61\.53, 2\.25, 4 between a plane of Tip recess \(face 73\) and a cylinder of Scale blank \(face 34\); the scan within ±0\.1 mm on 5 % of it, none in reach on 79 % — Tip recess stops short of the face Scale blank made there: run its sketch, or its extent, past that face — 0\.5 mm or more beyond it — so the cut leaves nothing standing\n- 2\.8 × 1\.9 mm, 0 mm thick, at -41\.52, -12\.65, 0\.84; the scan within ±0\.1 mm on 0 % of it, none in reach on 99 % — two faces in one place, back to back: a cut that ends exactly on another face/)
  assert.match(note, /A fin is no wall of the part: a cut whose sketch or extent ends on an edge or a hair short of it, or of another cut, leaves it standing\..*review again: the check runs with each review that reaches the target, and the report warns of a fin left\.$/s)
  // Its faces known, the later feature not: the cut to look for.
  assert.match(finsNote(fins({ ...flat, faces: fin.faces, cause: fin.cause })), /— Tip recess ends exactly on the face Scale blank made there: run its sketch/)
  assert.match(finsNote(fins({ ...fin, cause: undefined })), /— the later of the two features is the cut that ends there: run it through to the face beyond, or end it clear of it/)
  // The rounds used up: what is left, and nothing more asked.
  assert.equal(finsNote(fins(fin), { round: FIN_ROUNDS, ask: false }), "\n\nThe app's fin check: 1 fin still on the part (8.6 × 2.2 mm at 61.53, 2.25, 4). It asks no more: leave it, and name it in finish's summary — the app's report warns of it.")
  // None: said only where one was asked for before. No check made: nothing.
  assert.equal(finsNote(fins(), { round: 0 }), '')
  assert.equal(finsNote(fins(), { round: 1 }), "\n\nThe app's fin check: no wall of the part under 0.3 mm thick that the scan does not have, now.")
  assert.equal(finsNote(undefined), '')
  // The verdict met with a fin asked for, alone or with angles: not the place to stop.
  const held = verdictNote(metTarget(), { fins: 1 })
  assert.doesNotMatch(held, /Stop here/)
  assert.match(held, /nothing open\): the score and the plan are done\. What is left is the fin below — correct them, then review again; finish when the app's check passes, or when it says it asks no more\.$/)
  assert.match(verdictNote(metTarget(), { anglesOff: 3, fins: 2 }), /What is left is the angles and the fins below — correct them, then review again; finish when the app's checks pass, or when they say they ask no more\.$/)
  assert.match(verdictNote(metTarget(), { anglesOff: 3 }), /What is left is the angles below/)

  // In a run: angles all true, a fin on the part — asked, the run not ended under it, and met once it is gone.
  const answers = [{ ...anglesOk(), fins: fins(fin) }, { ...anglesOk(), fins: fins() }]
  let asked = 0
  const llm = scriptedLlm([reviewCall('r1'), workCall('a'), workCall('b'), workCall('c'), workCall('d'), workCall('e'), workCall('f'), reviewCall('r2'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'mine' } }] }])
  const logs = []
  const r = await runAgent({ engine: reviewEngine([metTarget(99.5), metTarget(99.4)]), llm, job: job(), context: 'Part', maxSteps: 30, primer: false, angles: async () => answers[Math.min(asked++, answers.length - 1)], log: (l) => logs.push(l) })
  const first = toolAnswers(llm.seen[1])[0]
  assert.match(first, /What is left is the fin below/)
  assert.match(first, /The app's fin check \(round 1 of 2\)/)
  assert.doesNotMatch(first, /Stop here|angle check/)
  assert.ok(!saidTo(llm.seen.at(-1)).some((x) => /has been met since/.test(x)))
  const second = toolAnswers(llm.seen[8]).at(-1)
  assert.match(second, /The plan's verdict is met \(99\.4 % ≥ 90 %, nothing open\)\. Stop here\./)
  assert.match(second, /The app's fin check: no wall of the part under 0\.3 mm thick that the scan does not have, now\./)
  assert.equal(r.usage.turns, 9)
  assert.ok(logs.some((l) => /fin check put to the model \(round 1 of 2\): 1 fin$/.test(l)), logs.join('\n'))
  // Left standing: asked twice, the third review says it asks no more and the verdict's met stands. With angles off too, both are asked.
  let again = 0
  const llm2 = scriptedLlm([reviewCall('r1'), reviewCall('r2'), reviewCall('r3'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'a fin left at the tip' } }] }])
  const said = []
  await runAgent({ engine: reviewEngine([metTarget()]), llm: llm2, job: job(), context: 'Part', maxSteps: 30, primer: false, angles: async () => (again++ === 0 ? { ...anglesOff(), fins: fins(fin) } : { ...anglesOk(), fins: fins(fin) }), log: (l) => said.push(l) })
  const three = toolAnswers(llm2.seen[3])
  assert.match(three[0], /What is left is the angles and the fin below.*The app's angle check \(round 1 of 3\).*The app's fin check \(round 1 of 2\)/s)
  assert.match(three[1], /What is left is the fin below.*every face and pair read is within ±0\.5° now.*The app's fin check \(round 2 of 2\)/s)
  assert.match(three[2], /Stop here\..*The app's fin check: 1 fin still on the part \(8\.6 × 2\.2 mm at 61\.53, 2\.25, 4\)\. It asks no more/s)
  assert.ok(said.some((l) => /The app's fin check: 1 still on the part; the model is not asked again/.test(l)), said.join('\n'))
  // Too few turns left to cut it away in: said, not asked.
  const llm3 = scriptedLlm([reviewCall('r1'), { calls: [{ id: 'f', name: 'finish', args: { status: 'met', summary: 'z' } }] }])
  await runAgent({ engine: reviewEngine([metTarget()]), llm: llm3, job: job(), context: 'Part', maxSteps: 5, primer: false, angles: async () => ({ ...anglesOk(), fins: fins(fin) }) })
  assert.match(toolAnswers(llm3.seen[1])[0], /Stop here\..*1 fin still on the part.*It asks no more/s)
})
