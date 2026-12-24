// SPDX-License-Identifier: AGPL-3.0-only
// A change asked for in words in Studio (studioask.js, STUDIO.md W61): a
// made-up model on this computer works through a session on a stand-in
// engine. Each change it makes is a step of the session's history with the
// fit after it; the question comes before the first call of a session; the
// spend limit and Stop end it with what was done kept; nothing reaches the
// part before "Update the part"; and no model set up, none asked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AUTOSAVE_FILE, Studio } from '../src/studio.js'
import { StudioAsk, sessionEngine, touched } from '../src/studioask.js'
import { banana, call, madeUpModel } from './madeupmodel.js'

const refusal = (code, message) => Object.assign(new Error(`${code}: ${message}`), { code })
const code = (c) => (e) => e.code === c && e.status === 409
const tool = (name, readOnlyHint, properties = {}) => [name, { name, title: { reverse_feature_add: 'Add a feature', reverse_parameter_set: 'Set a parameter' }[name] ?? name, description: `${name}.`, inputSchema: { type: 'object', properties }, annotations: { readOnlyHint } }]
const TOOLS = new Map([
  tool('session_reset', false, { discard: { type: 'boolean' } }),
  tool('project_save', false, { path: { type: 'string', description: 'a file path' } }),
  tool('reverse_feature_list', true),
  tool('reverse_body_check', true),
  tool('reverse_feature_add', false),
  tool('reverse_parameter_set', false),
  tool('history_checkpoint', true),
  tool('history_undo', false),
  tool('history_redo', false),
  tool('history_restore', false),
])
const round = (name) => banana('reverse_feature_add', { feature: { kind: 'fillet', name } })
const done = (more = {}) => ({ calls: [call('finish', { status: 'met', summary: 'The round is on.', ...more })] })

/** A finished part open in Studio, its engine a stand-in whose fit goes up a point a step, and the model the script of turns. */
async function rig(t, turns, { llm = {}, price = { input: 100, output: 0 }, room = null, useLlm = true } = {}) {
  const model = await madeUpModel(turns)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-ask-'))
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'input'))
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), 'as made')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ tolerance: { T: 0.1 }, review: { withinT: 12 } }))
  const e = { past: [], future: [] }
  const engine = {
    tools: TOOLS,
    ensurePage: async () => {},
    call: async (name, args, { signal } = {}) => {
      if (signal?.aborted) throw refusal('cancelled', 'Cancelled')
      const step = (what) => Object.assign(e, { past: [...e.past, what], future: [] })
      if (name === 'project_load') Object.assign(e, { past: [], future: [] })
      if (name === 'history_checkpoint') return { json: { checkpoint: `cp${e.past.length}`, steps: e.past.length } }
      if (name === 'history_undo') e.future.push(e.past.pop())
      if (name === 'history_redo') e.past.push(e.future.pop())
      if (name === 'history_restore') return { json: { undone: e.past.splice(Number(args.checkpoint.slice(2))) } }
      if (name === 'reverse_feature_add') {
        if (args.feature.name === 'Bad') throw refusal('invalid_input', 'There is no such edge.')
        step(args.feature.name)
        return { json: { feature: { name: args.feature.name } } }
      }
      if (name === 'reverse_parameter_set') return (step('width'), { json: {} })
      if (name === 'session_state') return { json: { history: { undo: e.past.at(-1), redo: e.future.at(-1) }, plugins: { reverse: { bodies: [{ id: 1, closed: true }] } } } }
      if (name === 'reverse_feature_list') return { json: { features: ['Plate', ...e.past].map((n, i) => ({ id: i + 1, name: n, kind: 'fillet', status: 'ok' })) } }
      if (name === 'reverse_body_compare') return { json: { within: 900 + 10 * e.past.length, read: 1000, rms: 0.04 } }
      if (name === 'project_save') fs.writeFileSync(args.path, `saved ${e.past.join(',')}`)
      if (/^reverse_export_/.test(name)) fs.writeFileSync(args.path, 'part')
      return { json: {} }
    },
  }
  const job = { id: 'j1', name: 'Part', status: 'done', finished: 'f1' }
  const spent = []
  const held = []
  const edits = []
  const logged = []
  const jobs = {
    get: (id) => (id === 'j1' ? job : null),
    dirOf: () => dir,
    engineFree: () => {},
    log: (_id, msg) => logged.push(msg),
    spendRoom: () => room ?? { refused: null, limit: 5 },
    holdSpend: (_id, u) => held.push(u.cost),
    addSpend: (_id, u) => spent.push(u),
    edit: (_id, request) => (edits.push(request), job),
  }
  const data = { llm: { provider: 'custom', model: 'made-up', vision: true, maxSteps: 70, ...llm }, pipeline: { useLlm }, ui: { language: 'en' } }
  const settings = { get: () => data, keyFor: () => '', baseUrlFor: () => model.url, priceFor: () => price }
  const studio = new Studio({ engine, jobs, steps: { waitForBodies: async () => ({ bodies: [{ closed: true, solids: 1 }] }), measure: async () => ({ measured: 1 }), readFaces: async () => ({ faces: 1 }) } })
  const ask = new StudioAsk({ studio, jobs, settings })
  t.after(async () => {
    await studio.close()
    await model.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  await studio.open('j1')
  const over = async () => {
    while (ask.view('j1').running) await new Promise((r) => setTimeout(r, 5))
    return ask.view('j1').runs.at(-1)
  }
  return { ask, studio, model, dir, spent, held, edits, logged, data, over, did: () => studio.view('j1').state.did, part: () => fs.readFileSync(path.join(dir, 'out', 'Part.bananascan'), 'utf8') }
}

test('a change of three steps: each a step of the history with the fit after it, on top of the person’s own; kept only by the update', async (t) => {
  const { ask, studio, model, spent, held, edits, over, did, part, logged } = await rig(t, [
    { calls: [banana('reverse_feature_list', { detail: 'brief' })] },
    { text: 'The edge first.', calls: [round('Round 1')] },
    { calls: [call('banana_batch', { calls: [{ tool: 'reverse_feature_add', arguments: { feature: { kind: 'fillet', name: 'Round 2' } } }, { tool: 'reverse_parameter_set', arguments: { parameter: 'width', expression: '12' } }] })] },
    done({ assumptions: ['The top edge was meant.'] }),
  ])
  await studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'Mine' } })
  const begun = ask.start('j1', { text: ' Round the edge \u0007', about: 'feature 1 "Plate"', agreed: true })
  assert.deepEqual([begun.running, begun.runs[0].status, begun.runs[0].text], [true, 'running', 'Round the edge'])
  // The person's own changes wait for it, and so does the end.
  assert.throws(() => ask.hold('j1'), code('asking'))
  assert.throws(() => ask.start('j1', { text: 'More' }), code('asking'))
  const run = await over()
  assert.deepEqual([run.status, run.said, run.assumptions, run.turns, run.error], ['done', 'The round is on.', ['The top edge was meant.'], 4, null])
  assert.deepEqual(did(), ['Add a feature: Mine', 'AI model: Add a feature: Round 1', 'AI model: Add a feature: Round 2', 'AI model: Set a parameter: width = 12'])
  assert.deepEqual(run.steps.map((s) => [s.line, s.features]), [['Add a feature: Round 1', [3]], ['Add a feature: Round 2', [4]], ['Set a parameter: width = 12', [5]]])
  // The first alone, before the next was asked for; and the part as it was left.
  assert.deepEqual([run.steps[0].fit.withinT, run.steps[2].fit.withinT, run.fit.withinT], [92, 94, 94])
  // Told the part as it stands: their unsaved step and what they picked, not the fit it was finished with.
  const told = model.seen[0].messages[1].content[0]?.text ?? model.seen[0].messages[1].content
  assert.match(told, /Add a feature: Mine/)
  assert.match(told, /feature 1 "Plate"/)
  assert.match(told, /The person asks: "Round the edge"/)
  assert.doesNotMatch(told, /12 % of the scan/)
  // Paid once, and held on the record meanwhile.
  assert.deepEqual([spent.length, spent[0].turns, Number(spent[0].cost.toFixed(3)), held.length], [1, 4, 0.4, 4])
  assert.ok(logged.includes('The edge first.') && logged.includes('→ reverse_feature_add'))
  // One of its steps undone by hand, like any other; nothing of the part's own until the update.
  assert.equal((await studio.undo('j1')).state.did.length, 3)
  assert.deepEqual(ask.view('j1').runs[0].steps.map((s) => s.undone), [false, false, true])
  assert.deepEqual([part(), edits.length], ['as made', 0])
  await studio.keep('j1')
  assert.deepEqual(edits, [{ fromEngine: true, studio: ['Add a feature: Mine', 'AI model: Add a feature: Round 1', 'AI model: Add a feature: Round 2'] }])
})

test('the person is asked before the first call of a session, once; again for another model or another session', async (t) => {
  const { ask, studio, model, data, over } = await rig(t, [done()])
  const view = ask.view('j1')
  assert.deepEqual([view.on, view.agreed, view.local, view.limit, view.model, view.runs.length], [true, false, true, 5, 'Custom OpenAI-compatible · made-up', 0])
  assert.throws(() => ask.start('j1', { text: 'Round it' }), code('agree'))
  assert.throws(() => ask.start('j1', { text: 'Round it', agreed: 'yes' }), code('agree'))
  assert.equal(model.seen.length, 0, 'nothing was sent')
  ask.start('j1', { text: 'Round it', agreed: true })
  await over()
  assert.equal(ask.view('j1').agreed, true)
  ask.start('j1', { text: 'And that one' })
  await over()
  assert.equal(model.seen.length, 2)
  data.llm.model = 'another'
  assert.equal(ask.view('j1').agreed, false)
  assert.throws(() => ask.start('j1', { text: 'Round it' }), code('agree'))
  data.llm.model = 'made-up'
  await studio.discard('j1')
  assert.throws(() => ask.view('j1'), code('ended'))
  await studio.open('j1')
  assert.throws(() => ask.start('j1', { text: 'Round it' }), code('agree'))
  assert.equal(model.seen.length, 2)
})

test('the spend limit ends it, and says so; what was done stays', async (t) => {
  // $0.10 a turn, $0.25 a change: the third turn passes it.
  const { ask, model, over, did, spent } = await rig(t, (n) => ({ calls: [round(`Round ${n + 1}`)] }), { room: { refused: null, limit: 0.25 } })
  ask.start('j1', { text: 'Round every edge', agreed: true })
  const run = await over()
  assert.deepEqual([run.status, run.limit, Number(run.cost.toFixed(2)), run.steps.length, model.seen.length], ['spend', 0.25, 0.3, 3, 3])
  assert.equal(did().length, 3)
  assert.equal(Number(spent[0].cost.toFixed(2)), 0.3)
})

test('Stop while the model thinks, and while the engine works: what was done stays, and the part is the person’s again', async (t) => {
  let thinking
  const waits = new Promise((r) => (thinking = r))
  const { ask, studio, over, did, spent } = await rig(t, (n) => (n === 0 ? { calls: [round('Round 1')] } : (thinking(), new Promise(() => {}))))
  assert.equal(ask.stop('j1'), false, 'nothing to stop')
  ask.start('j1', { text: 'Round it', agreed: true })
  await waits
  assert.equal(ask.stop('j1'), true)
  studio.stop('j1')
  const run = await over()
  assert.deepEqual([run.status, run.steps.length, run.steps[0].fit.withinT, did().length, spent.length], ['stopped', 1, 91, 1, 1])
  ask.hold('j1')
  assert.equal((await studio.undo('j1')).state.did.length, 0)
})

test('the session over while the model works: no more is asked of it', async (t) => {
  let thinking
  const waits = new Promise((r) => (thinking = r))
  const { ask, studio, model, dir, part, spent } = await rig(t, (n) => (n === 0 ? { calls: [round('Round 1')] } : (thinking(), new Promise(() => {}))))
  ask.start('j1', { text: 'Round it', agreed: true })
  await waits
  const { now } = ask.sessions.get(studio.session)
  await studio.discard('j1')
  await now.done
  assert.deepEqual([now.run.status, model.seen.length, spent.length], ['stopped', 2, 1])
  assert.deepEqual([part(), fs.existsSync(path.join(dir, AUTOSAVE_FILE))], ['as made', false])
})

test('no model set up, or the month’s money spent: said, and none asked', async (t) => {
  const off = await rig(t, [done()], { useLlm: false })
  assert.deepEqual([off.ask.view('j1').on, off.ask.view('j1').why], [false, 'off'])
  assert.throws(() => off.ask.start('j1', { text: 'Round it', agreed: true }), code('model'))
  const nameless = await rig(t, [done()], { llm: { model: '' } })
  assert.equal(nameless.ask.view('j1').why, 'off')
  const own = await rig(t, [done()], { llm: { provider: 'external', model: '' } })
  assert.equal(own.ask.view('j1').why, 'external')
  const keyless = await rig(t, [done()], { llm: { provider: 'openrouter' } })
  assert.equal(keyless.ask.view('j1').why, 'key')
  assert.throws(() => keyless.ask.start('j1', { text: 'Round it', agreed: true }), (e) => code('model')(e) && /No key is set/.test(e.message))
  const spent = await rig(t, [done()], { room: { refused: 'This month’s limit is reached.', limit: 0 } })
  assert.equal(spent.ask.view('j1').refused, 'This month’s limit is reached.')
  assert.throws(() => spent.ask.start('j1', { text: 'Round it', agreed: true }), code('limit'))
  for (const r of [off, nameless, own, keyless, spent]) assert.equal(r.model.seen.length, 0)
  for (const text of ['', ' \u0001 ', 'x'.repeat(2001)]) assert.throws(() => spent.ask.start('j1', { text, agreed: true }), (e) => e.code === 'bad')
})

test('the model cannot undo past its own steps; a batch refused part way takes its own back', async (t) => {
  const { studio, did } = await rig(t, [done()])
  await studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'Mine' } })
  await studio.undo('j1')
  await studio.redo('j1')
  const before = (await studio.call('j1', 'history_checkpoint')).json.checkpoint
  const engine = sessionEngine(studio, 'j1')
  await assert.rejects(engine.call('history_undo'), /person’s own/)
  await assert.rejects(engine.call('history_redo'), /nothing of yours to redo/)
  await assert.rejects(engine.call('history_restore', { checkpoint: before.replace('1', '0') }), /person’s own/)
  await engine.call('reverse_feature_add', { feature: { kind: 'fillet', name: 'A' } })
  await engine.call('history_undo')
  await engine.call('history_redo')
  await engine.call('history_undo')
  assert.deepEqual(did(), ['Add a feature: Mine'])
  const add = (name) => ({ tool: 'reverse_feature_add', arguments: { feature: { kind: 'fillet', name } } })
  const { json } = await engine.call('bananascan_batch', { calls: [add('B'), add('C'), add('Bad'), add('D')] })
  assert.deepEqual([json.ran, json.of, json.stopped, json.failed.error.message, json.undone, json.results.map((r) => r.ok)], [3, 4, 2, 'There is no such edge.', ['B', 'C'], [false, false, false]])
  assert.deepEqual(did(), ['Add a feature: Mine'])
  await engine.call('bananascan_batch', { calls: [add('B'), add('Bad'), add('D')], stopOnError: false })
  assert.equal(did().length, 3)
  // The files it writes are held to the part's input/, as any call's there.
  await assert.rejects(engine.call('project_save', { path: '../job.json' }), /outside it/)
})

test('the features a step made, or changed', () => {
  const f = (id, more) => ({ id, name: `F${id}`, ...more })
  assert.deepEqual(touched({ features: [f(1), f(2)] }, { features: [f(1), f(2), f(3)] }), [3])
  assert.deepEqual(touched({ features: [f(1), f(2)] }, { features: [f(1), f(2, { value: 3 })] }), [2])
  assert.deepEqual(touched({ features: [f(1), f(2)] }, { features: [f(1)] }), [])
  // A parameter's: the list says nothing of it, the engine names them.
  assert.deepEqual(touched({ features: [f(1), f(2)] }, { features: [f(1), f(2)] }, ['F2']), [2])
})
