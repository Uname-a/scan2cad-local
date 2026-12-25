// SPDX-License-Identifier: AGPL-3.0-only
// A change asked for in words in Studio (studioask.js, STUDIO.md W61): a
// made-up model on this computer works through a session on a stand-in
// engine. Each change it makes is a step of the session's history with the
// fit after it; the question comes before the first call of a session; the
// spend limit and Stop end it with what was done kept; nothing reaches the
// part before "Update the part"; and no model set up, none asked. And the same
// session lent to the person's own AI agent (external.js) for one change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ASKED_FILE, AUTOSAVE_FILE, Studio } from '../src/studio.js'
import { agentFarewell, agentSession, agentSessions, runExternalAgent } from '../src/external.js'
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
async function rig(t, turns, { llm = {}, price = { input: 100, output: 0 }, room = null, useLlm = true, times = {}, hold = null, freeze = () => false } = {}) {
  const model = await madeUpModel(turns)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-ask-'))
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'input'))
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), 'as made')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ tolerance: { T: 0.1 }, review: { withinT: 12 } }))
  const e = { past: [], future: [], base: [] }
  const engine = {
    tools: TOOLS,
    ensurePage: async () => {},
    call: async (name, args, { signal } = {}) => {
      if (signal?.aborted) throw refusal('cancelled', 'Cancelled')
      if (hold?.tool === name) await Promise.race([hold.until, new Promise((_, no) => signal?.addEventListener('abort', () => no(refusal('cancelled', 'Cancelled'))))])
      const step = (what) => Object.assign(e, { past: [...e.past, what], future: [] })
      if (freeze(name, args)) throw Object.assign(refusal('page_lost', `The engine stopped answering during ${name}`), { frozen: true, tool: name })
      if (name === 'project_load') Object.assign(e, { past: [], future: [], base: (/^saved (.+)/.exec(fs.readFileSync(args.path, 'utf8'))?.[1] ?? '').split(',').filter(Boolean) })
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
      if (name === 'reverse_feature_list') return { json: { features: ['Plate', ...e.base, ...e.past].map((n, i) => ({ id: i + 1, name: n, kind: 'fillet', status: 'ok' })) } }
      if (name === 'reverse_body_compare') return { json: { within: 900 + 10 * (e.base.length + e.past.length), read: 1000, rms: 0.04 } }
      if (name === 'project_save') fs.writeFileSync(args.path, `saved ${[...e.base, ...e.past].join(',')}`)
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
  const ask = new StudioAsk({ studio, jobs, settings, ...times })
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
  return { ask, studio, model, dir, spent, held, edits, logged, data, over, did: () => studio.view('j1').state.did, holds: () => [...e.base, ...e.past], part: () => fs.readFileSync(path.join(dir, 'out', 'Part.bananascan'), 'utf8') }
}

test('a change of three steps: each a step of the history with the fit after it, on top of the person’s own; kept only by the update', async (t) => {
  const { ask, studio, model, spent, held, edits, over, did, part, logged } = await rig(t, [
    { calls: [banana('reverse_feature_list', { detail: 'brief' })] },
    { text: 'The edge first.', calls: [round('Round 1')] },
    { calls: [call('banana_batch', { calls: [{ tool: 'reverse_feature_add', arguments: { feature: { kind: 'fillet', name: 'Round 2' } } }, { tool: 'reverse_parameter_set', arguments: { parameter: 'width', expression: '12' } }] })] },
    done({ assumptions: ['The top edge was meant.'] }),
  ])
  await studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'Mine' } })
  studio.session.state.reference = { name: 'old.step' }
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
  assert.match(told, /Beside the part stands "old\.step".*still judged against the scan/)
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

// ---- the engine's page frozen under a change (pagewatch.js)

/** Freezes at the nth call that is tool and passes the test, for each n given. */
const freezeAt = (tool, ns, ok = () => true) => {
  let n = 0
  return (name, args) => name === tool && ok(args) && ns.includes(++n)
}
const isRound = (args) => /^Round/.test(args.feature?.name ?? '')

test('the engine frozen under a change: it goes on from the last step on a fresh one, the model told, the person’s own steps kept', async (t) => {
  const r = await rig(t, [{ calls: [round('Round 1')] }, { calls: [round('Round 2')] }, { calls: [round('Round 2')] }, { calls: [round('Round 3')] }, done()], { freeze: freezeAt('reverse_feature_add', [2], isRound) })
  await r.studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'Mine' } })
  r.ask.start('j1', { text: 'Round it', agreed: true })
  const run = await r.over()
  assert.deepEqual([run.status, run.error, r.holds()], ['done', null, ['Mine', 'Round 1', 'Round 2', 'Round 3']])
  assert.deepEqual(run.steps.map((s) => [s.line, s.undone]), [1, 2, 3].map((n) => [`Add a feature: Round ${n}`, false]))
  assert.deepEqual(r.did(), ['Add a feature: Mine', ...[1, 2, 3].map((n) => `AI model: Add a feature: Round ${n}`)])
  assert.match(JSON.stringify(r.model.seen[2].messages), /stopped answering during “Add a feature” and was started afresh.*undo history went with it/)
  assert.ok(r.logged.includes('The engine stopped answering during reverse_feature_add. It was closed and is started afresh. The change goes on from its last save, 1 step of it made.'), r.logged.join('\n'))
  assert.equal(fs.existsSync(path.join(r.dir, ASKED_FILE)), false)
  await r.studio.keep('j1')
  assert.equal(r.edits[0].studio.length, 4)
})

test('frozen as a step is built and measured: nothing of it is lost, and the model is told at its next call', async (t) => {
  const r = await rig(t, [{ calls: [round('Round 1')] }, { calls: [round('Round 2')] }, { calls: [round('Round 2')] }, done()], { freeze: freezeAt('reverse_body_compare', [2]) })
  r.ask.start('j1', { text: 'Round it', agreed: true })
  const run = await r.over()
  assert.deepEqual([run.status, r.holds()], ['done', ['Round 1', 'Round 2']], JSON.stringify([run, r.logged]))
  assert.match(JSON.stringify(r.model.seen[2].messages), /after your last call, and was started afresh\. This call was not made/)
})

test('a second freeze ends the change, the part as it was before it, unsaved steps and all', async (t) => {
  for (const mine of [true, false]) {
    const r = await rig(t, (n) => ({ calls: [round(`Round ${n + 1}`)] }), { freeze: freezeAt('reverse_feature_add', [2, 4], isRound) })
    if (mine) await r.studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'Mine' } })
    r.ask.start('j1', { text: 'Round it', agreed: true })
    const run = await r.over()
    assert.equal(run.status, 'error')
    assert.equal(run.error, 'The engine stopped answering a second time in this change, during “Add a feature”: the change stops here. The part is as it was before it.')
    assert.deepEqual([r.holds(), r.did(), run.steps], mine ? [['Mine'], ['Add a feature: Mine'], []] : [[], [], []])
    assert.equal(r.model.seen.length, 4)
    // The next is a change of its own, with a freeze of its own to spare.
    assert.equal((await r.studio.call('j1', 'reverse_feature_add', { feature: { kind: 'fillet', name: 'After' } })).ok, true)
  }
})

// ---- lent to the person's own agent

const mine = { feature: { kind: 'fillet', name: 'Mine' } }
const add = (name) => ({ tool: 'reverse_feature_add', arguments: { feature: { kind: 'fillet', name } } })
const lend = (r, more = {}) => r.ask.start('j1', { text: 'Round the edge', by: 'agent', agreed: true, ...more })
/** The agent's side: its session as the service finds it, the brief taken. */
const join = () => {
  const s = agentSession('j1')
  s.take()
  return s
}

test('lent to the person’s own agent: listed as a change in Studio, each step seen with its fit, finish keeping nothing; no model called or paid', async (t) => {
  const r = await rig(t, [done()], { useLlm: false })
  const { ask, studio, model, over, did, spent, edits, part, logged } = r
  await studio.call('j1', 'reverse_feature_add', mine)
  const begun = lend(r, { about: 'feature 1 "Plate"' })
  assert.deepEqual([begun.on, begun.running, begun.runs[0].by, begun.runs[0].model, begun.agent.taken, begun.agentWaits], [false, true, 'agent', null, false, { come: 10, away: 10 }])
  assert.ok(Date.parse(begun.agent.until) > Date.now() + 9 * 60000)
  const listed = agentSessions().find((x) => x.job === 'j1')
  assert.deepEqual([listed.studio, listed.change, listed.name, listed.calls], [true, 'Round the edge', 'Part', 0])
  // The person's own changes wait from the first, and are told for what.
  assert.throws(() => ask.hold('j1'), (e) => code('asking')(e) && /waiting for your AI agent/.test(e.message))
  const s = join()
  assert.equal(ask.view('j1').agent.taken, true)
  assert.throws(() => ask.hold('j1'), (e) => code('asking')(e) && /Your AI agent is working/.test(e.message))
  // Told what the app's model is told: the words, the unsaved step, what is picked.
  for (const words of [/The person asks: "Round the edge"/, /Add a feature: Mine/, /feature 1 "Plate"/, /lent the part for this one change/]) assert.match(s.brief, words)
  // Not past the person's own step.
  const no = await s.call('banana', { tool: 'history_undo', arguments: {} })
  assert.deepEqual([no.isError, /person’s own/.test(no.content), did().length], [true, true, 1])
  assert.equal((await s.call('banana', add('Round 1'))).isError, undefined)
  // Two calls at once are taken in turn, each its own step.
  await Promise.all([s.call('banana', add('Round 2')), s.call('banana', { tool: 'reverse_parameter_set', arguments: { parameter: 'width', expression: '12' } })])
  await s.call('banana_batch', { calls: [add('Round 3'), add('Bad')] })
  // A step it took back and made again is there again; one it took back is not.
  await s.call('banana', { tool: 'history_undo', arguments: {} })
  assert.equal(ask.view('j1').runs[0].steps.length, 2)
  await s.call('banana', { tool: 'history_redo', arguments: {} })
  assert.equal(ask.view('j1').runs[0].steps.length, 3)
  assert.equal(ask.view('j1').agent.calls, 7)
  assert.equal((await s.call('finish', { status: 'met' })).isError, true, 'finish wants its summary')
  const fin = await s.call('finish', { status: 'met', summary: 'The edge is round.', assumptions: ['The top one.'] })
  assert.deepEqual([fin.finished, fin.studio], [true, true])
  assert.match(fin.content, /does not check, export or keep/)
  const run = await over()
  assert.deepEqual([run.status, run.said, run.assumptions, run.turns, run.cost], ['done', 'The edge is round.', ['The top one.'], 0, 0])
  assert.deepEqual(run.steps.map((x) => x.line), ['Add a feature: Round 1', 'Add a feature: Round 2', 'Set a parameter: width = 12'])
  assert.deepEqual(run.steps.map((x) => x.undone), [false, false, false])
  assert.deepEqual([run.steps[0].fit.withinT, run.fit.withinT], [92, 94])
  assert.equal(did()[1], 'Your AI agent: Add a feature: Round 1')
  assert.ok(logged.includes('→ reverse_feature_add'))
  // Nothing asked of a model, paid or kept; a call after it is told so.
  assert.deepEqual([model.seen.length, spent.length, edits.length, part()], [0, 0, 0, 'as made'])
  assert.equal(agentSession('j1'), null)
  assert.match(agentFarewell('j1'), /over: you finished it/)
  assert.match((await s.call('banana', add('Late'))).content, /over: you finished it/)
  ask.hold('j1')
  await studio.keep('j1')
  assert.deepEqual(edits[0].studio.length, 4)
})

test('the engine frozen under the agent’s change: told and gone on with once; the second time it is over, in words', async (t) => {
  const r = await rig(t, [done()], { useLlm: false, freeze: freezeAt('reverse_feature_add', [2, 3], isRound) })
  await r.studio.call('j1', 'reverse_feature_add', mine)
  lend(r)
  const s = join()
  await s.call('banana', add('Round 1'))
  const first = await s.call('banana', add('Round 2'))
  assert.equal(first.isError, true)
  assert.match(first.content, /was started afresh.*go on from there/)
  assert.equal(r.ask.view('j1').running, true)
  const second = await s.call('banana', add('Round 2'))
  assert.match(second.content, /a second time in this change.*Make no more calls for it/)
  assert.doesNotMatch(second.content, /scan2cad_join/)
  const run = await r.over()
  assert.deepEqual([run.status, r.holds()], ['error', ['Mine']])
  assert.match((await s.call('banana', add('Late'))).content, /This change is over/)
})

test('the person’s yes is asked for each time; what was agreed for the model does not stand for the agent', async (t) => {
  const r = await rig(t, [done()])
  r.ask.start('j1', { text: 'Round it', agreed: true })
  await r.over()
  assert.throws(() => lend(r, { agreed: false }), code('agree'))
  assert.throws(() => lend(r, { agreed: 'yes' }), code('agree'))
  assert.throws(() => lend(r, { by: 'toString' }), (e) => e.code === 'bad')
  assert.equal(agentSession('j1'), null)
  lend(r)
  await join().call('finish', { status: 'not_done', summary: 'No such edge.' })
  assert.equal((await r.over()).status, 'not_done')
  assert.throws(() => lend(r, { agreed: undefined }), code('agree'))
})

test('Stop while the agent is at a step, and before it came: what was done stays, and its next call is refused in words', async (t) => {
  const hold = { tool: 'reverse_parameter_set', until: new Promise(() => {}) }
  const r = await rig(t, [done()], { hold })
  lend(r)
  const s = join()
  await s.call('banana', add('Round 1'))
  const cut = s.call('banana', { tool: 'reverse_parameter_set', arguments: { parameter: 'width', expression: '12' } })
  const ended = assert.rejects(cut, (e) => e.code === 'cancelled')
  while (r.ask.view('j1').runs[0].doing !== 'reverse_parameter_set') await new Promise((go) => setTimeout(go, 5))
  // finish beside a call still running would leave a step behind it.
  assert.match((await s.call('finish', { status: 'met', summary: 'x' })).content, /still running/)
  // As the service does it: the agent told first, then the engine's step stopped.
  assert.equal(r.ask.stop('j1'), true)
  r.studio.stop('j1')
  await ended
  assert.match(agentFarewell('j1'), /pressed Stop/)
  assert.match((await s.call('banana', add('Round 2'))).content, /pressed Stop.*Make no more calls/)
  const run = await r.over()
  assert.deepEqual([run.status, run.steps.length, r.did()[0]], ['stopped', 1, 'Your AI agent: Add a feature: Round 1'])
  r.ask.hold('j1')
  // Taken back before the agent came.
  lend(r)
  assert.equal(agentFarewell('j1'), null)
  r.ask.stop('j1')
  assert.deepEqual([(await r.over()).status, agentSession('j1')], ['stopped', null])
})

test('an agent that never comes, goes away, or works with nobody watching does not hold the part; Discard ends it', async (t) => {
  const never = await rig(t, [done()], { times: { comeMs: 30 } })
  lend(never)
  assert.deepEqual([(await never.over()).status, /given up/.test(agentFarewell('j1'))], ['never', true])
  never.ask.hold('j1')
  const away = await rig(t, [done()], { times: { comeMs: 5000, awayMs: 40 } })
  lend(away)
  await join().call('banana', add('Round 1'))
  const left = await away.over()
  assert.deepEqual([left.status, left.steps.length, away.did().length], ['away', 1, 1])
  // The window asks no more, though the agent goes on calling.
  const gone = await rig(t, [done()], { times: { unwatchedMs: 60 } })
  lend(gone)
  const { now } = gone.ask.sessions.get(gone.studio.session)
  const s = join()
  while (!agentFarewell('j1')) {
    await s.call('banana', { tool: 'reverse_feature_list', arguments: {} }).catch(() => {})
    await new Promise((go) => setTimeout(go, 5))
  }
  await now.done
  assert.equal(now.run.status, 'unwatched')
  assert.match(agentFarewell('j1'), /window was closed/)
  const shut = await rig(t, [done()])
  lend(shut)
  const at = shut.ask.sessions.get(shut.studio.session).now
  const open = join()
  await open.call('banana', add('Round 1'))
  await shut.studio.discard('j1')
  await at.done
  assert.match((await open.call('banana', add('Round 2'))).content, /not open in Studio any more/)
  assert.deepEqual([shut.part(), shut.edits.length, agentSession('j1')], ['as made', 0, null])
})

test('one agent job at a time: refused while another waits for the agent; names hidden from it where Settings say so', async (t) => {
  const r = await rig(t, [done()])
  const stop = new AbortController()
  const other = runExternalAgent({ engine: { tools: new Map() }, job: { id: 'j2', name: 'Other', dir: r.dir }, brief: 'b', signal: stop.signal }).catch(() => {})
  assert.throws(() => lend(r), (e) => code('agent')(e) && /Other/.test(e.message))
  stop.abort()
  await other
  assert.equal(agentFarewell('j2'), null, 'only a change in Studio leaves words behind')
  r.data.privacy = { hideNames: true }
  r.studio.jobs.get('j1').name = 'Secret bracket'
  lend(r, { text: 'Round the Secret bracket' })
  assert.doesNotMatch(agentSession('j1').brief, /Secret bracket/)
  assert.doesNotMatch(agentSessions()[0].change, /Secret bracket/)
  r.ask.stop('j1')
  await r.over()
})
