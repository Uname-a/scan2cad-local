// SPDX-License-Identifier: AGPL-3.0-only
// Studio's session on the server (studio.js, STUDIO.md W16): a finished part
// kept open in a stand-in engine while its tools are called by hand — opened,
// held against the engine's other users, its calls confined and in order, its
// history undone and redone, its shape read, saved when its window goes quiet,
// and kept as a change that says it was made in Studio.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BY_MODEL, AUTOSAVE_FILE, didLine, QUIET_MS, Studio, toolChanges, toolList } from '../src/studio.js'
import { ENGINE_EDIT_FILE, studioNote } from '../src/pipeline.js'
import { readRefusals } from '../src/studiorefusals.js'
import { buildVariant, readVariants, stemFor, variantFile, variantFiles, writeVariants } from '../src/variants.js'

import { dimension, fitted } from './madeupevidence.js'

const SOLID = { bodies: [{ closed: true, solids: 1 }] }
const refusal = (code, message) => Object.assign(new Error(`${code}: ${message}`), { code })
const code = (c) => (e) => e.code === c
const tick = () => new Promise((r) => setTimeout(r, 5))

const tool = (name, readOnlyHint, properties = {}, more = {}) => [name, { name, title: `${name} title`, description: `What ${name} does. And more.`, inputSchema: { type: 'object', properties }, annotations: { readOnlyHint }, ...more }]
const TOOLS = new Map([
  tool('session_reset', false, { discard: { type: 'boolean' } }),
  tool('project_load', false, { path: { type: 'string', description: 'The file to read.' }, discard: { type: 'boolean' } }),
  tool('bananascan_batch', false),
  tool('project_save', false, { path: { type: 'string', description: 'a file path' } }),
  tool('reverse_feature_list', true),
  tool('reverse_feature_add', false, { feature: { type: 'object', properties: { kind: { type: 'string', enum: ['sketch', 'fillet'] } } } }, { title: 'Add a feature' }),
  tool('reverse_export_step', false, { path: { type: 'string', description: 'Where to write the file: a file path' } }),
  tool('history_undo', false),
])

/** A part "Part" (j1) and another (j2), an engine holding a list of features with a history, and Studio on them. */
function rig({ status = 'done', busy = () => null, steps = {}, result = { tolerance: { T: 0.1 } }, answer = null, edit = null, limits = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-studio-'))
  const list = {}
  for (const id of ['j1', 'j2']) {
    fs.mkdirSync(path.join(root, id, 'out'), { recursive: true })
    fs.writeFileSync(path.join(root, id, 'out', 'Part.bananascan'), 'x')
    fs.writeFileSync(path.join(root, id, 'result.json'), JSON.stringify(result))
    list[id] = { id, name: id === 'j1' ? 'Part' : 'Other', status, finished: 'f1' }
  }
  const dir = path.join(root, 'j1')
  const calls = []
  const saves = []
  const e = { past: [], future: [] }
  const engine = {
    tools: TOOLS,
    ensurePage: async () => calls.push(['ensurePage']),
    stop: async () => calls.push(['engine.stop']),
    call: async (name, args, { signal } = {}) => {
      if (signal?.aborted) throw refusal('cancelled', 'Cancelled')
      calls.push([name, args])
      const own = await answer?.(name, args, { signal, e })
      if (own !== undefined && own !== null) return own
      if (name === 'project_load') Object.assign(e, { past: [], future: [] })
      if (name === 'history_checkpoint') return { json: { checkpoint: `cp${e.past.length}`, top: e.past.at(-1) ?? null, steps: e.past.length } }
      if (name === 'history_undo') {
        if (!e.past.length) throw refusal('invalid_state', 'There is nothing to undo.')
        e.future.push(e.past.pop())
      }
      if (name === 'history_redo') {
        if (!e.future.length) throw refusal('invalid_state', 'There is nothing to redo.')
        e.past.push(e.future.pop())
      }
      if (name === 'history_restore') {
        const undone = e.past.splice(Number(args.checkpoint.slice(2)))
        return { json: { undone } }
      }
      if (name === 'reverse_feature_add') {
        const name = args.feature.name
        Object.assign(e, { past: [...e.past, name], future: [] })
        return { json: { feature: { id: 10 + e.past.length, name } }, text: '{}', images: [{ mime: 'image/png', data: 'AA' }] }
      }
      if (name === 'session_state') return { json: { history: { undo: e.past.at(-1) ? `Agent: ${e.past.at(-1)}` : null, redo: e.future.at(-1) ?? null }, elements: [{ id: 5, name: 'Plane 1' }], plugins: { reverse: { bodies: [{ id: 64, name: 'Solid 1', closed: true, visible: true }] } } } }
      if (name === 'reverse_feature_list') return { json: { features: [{ id: 1, name: 'Plate', kind: 'extrude', status: 'ok' }, ...e.past.map((n, i) => ({ id: 11 + i, name: n, kind: 'fillet', status: n === 'Bad' ? 'failed' : 'ok', ...(n === 'Bad' ? { message: 'Too large.' } : {}) }))], rollback: { at: 1, of: 1 }, build: 'built' } }
      if (name === 'reverse_parameter_list') return { json: { parameters: [{ id: 7, name: 'width', expression: '10' }] } }
      if (name === 'reverse_body_compare') return { json: { within: 980, read: 1000, rms: 0.04 } }
      if (name === 'project_save') {
        saves.push(path.basename(args.path))
        fs.writeFileSync(args.path, `saved ${e.past.join(',')}`)
      }
      if (name === 'reverse_export_stl' || name === 'reverse_export_step') fs.writeFileSync(args.path, 'part')
      return { json: {}, text: '{}', images: [] }
    },
  }
  let freed = 0
  const edits = []
  const jobs = {
    get: (id) => list[id] ?? null,
    dirOf: (id) => path.join(root, id),
    engineFree: () => freed++,
    edit: (id, request) => {
      if (edit) edit()
      edits.push([id, request])
      list[id].status = 'queued'
      return list[id]
    },
  }
  const clock = { t: 1e9 }
  const told = []
  const studio = new Studio({
    engine,
    jobs,
    busy,
    stopLive: async () => calls.push(['live.stop']),
    tell: (m) => told.push(m),
    ...limits,
    now: () => clock.t,
    steps: {
      waitForBodies: async () => SOLID,
      measure: async ({ dir: d }) => (fs.writeFileSync(path.join(d, 'live-scan.bin'), 's'), fs.writeFileSync(path.join(d, 'live-reference.bin'), 'r'), { measured: 5 }),
      readFaces: async ({ file }) => (fs.writeFileSync(file, 'faces'), { faces: 6 }),
      ...steps,
    },
  })
  return { studio, calls, saves, dir, list, edits, told, clock, e, freed: () => freed, names: () => calls.map((c) => c[0]) }
}
const add = (name) => ({ feature: { kind: 'fillet', name } })

test('a review marks where a broken part was carried on past its scan as the run does, with the share without it (STUDIO.md W44)', async () => {
  // The bench's link with one end broken off (pastbreak.test.js); the scan read from where the part was laid.
  const end = { n: 1, kind: 'excess', mm3: 1517, at: [-33.46, -1.25, 2.11], box: { min: [-44.4, -11.9, 0.1], max: [-19.6, 12, 5] } }
  const fault = { n: 2, kind: 'missing', mm3: 1, at: [10, 0, 2], box: { min: [9, -1, 1], max: [11, 1, 3] } }
  const link = { tolerance: { T: 0.1 }, broken: { mode: 'whole' }, route: 'profile', profile: { whole: { axis: 'x', keep: 1, at: -10.461, gain: 20.89, matched: 8.7 } } }
  const TOOL = tool('reverse_body_review', true)
  TOOLS.set(...TOOL)
  let at = 0
  const answer = (name, args, { e }) => {
    if (name === 'reverse_body_review') return { json: { tolerance: 0.1, score: { withinT: 92.1 }, places: [end, fault], next: '1: excess' } }
    if (name === 'reverse_body_compare' && args.within) return (asked.push(args), { json: { within: 1222, read: 2244, far: { inside: { count: 1379 }, outside: 0 } } })
    if (name === 'reverse_body_compare') return { json: { within: 28639, read: 29721, far: { count: 1379 }, rms: 0.112 } }
    if (name === 'session_state') return { json: { history: { undo: e.past.at(-1) ?? null }, plugins: { reverse: { bodies: [{ id: 64, closed: true }] } }, scan: { fileName: 'link.stl', bounds: { min: [at, 0, 0], max: [40, 12, 5] } } } }
  }
  const asked = []
  const review = async (studio) => (await studio.call('j1', 'reverse_body_review', {})).json
  try {
    const { studio } = rig({ result: link, answer })
    await studio.open('j1')
    const first = await review(studio)
    assert.deepEqual(first.places.map((p) => Boolean(p.pastBreak)), [true, false])
    assert.deepEqual(first.thisSide, { withinT: 99.8, leftOutPct: 11.6 })
    assert.deepEqual([asked.length, asked[0].tolerance, asked[0].within.max[0]], [1, 0.1, -19.1])
    // Changed since: marked all the same.
    await studio.call('j1', 'reverse_feature_add', add('Edge'))
    assert.equal((await review(studio)).places[0].pastBreak, true)
    // The scan moved here: the run's places are elsewhere now.
    at = -5
    await studio.call('j1', 'reverse_feature_add', add('Edge 2'))
    const moved = await review(studio)
    assert.deepEqual([moved.places, moved.thisSide], [[end, fault], undefined])
    // A part not said to be broken: as the engine has it.
    at = 0
    const other = rig({ result: { ...link, broken: null }, answer }).studio
    await other.open('j1')
    assert.deepEqual((await review(other)).places, [end, fault])
  } finally {
    TOOLS.delete(TOOL[0])
  }
})

test('a part is opened in order, held while open, and its state read', async () => {
  const { studio, names, told, freed } = rig()
  assert.equal(studio.state(), null)
  assert.deepEqual(studio.view('j1'), { open: false, opening: false, running: null, state: null, autosave: false, canOpen: true, why: null })
  const opening = studio.open('j1')
  assert.equal(studio.state().job, 'j1', 'the engine is held from the start')
  assert.equal(studio.view('j1').opening, true)
  const { state, T, tools } = await opening
  assert.deepEqual(names().slice(0, 5), ['live.stop', 'ensurePage', 'session_reset', 'project_load', 'history_checkpoint'])
  assert.deepEqual([T, tools], [0.1, 5])
  assert.deepEqual([state.job, state.seq, state.changed, state.canUndo, state.canRedo, state.did], ['j1', 0, false, false, false, []])
  assert.deepEqual(state.features, [{ id: 1, name: 'Plate', kind: 'extrude', status: 'ok', suppressed: false, rolledBack: false }])
  assert.deepEqual(state.fit, { withinT: 98, rms: 0.04 })
  assert.deepEqual(state.before, state.fit)
  assert.equal(state.elements[0].name, 'Plane 1')
  assert.equal(state.bodies[0].solid, true)
  assert.equal(state.tree.parameters[0].name, 'width')
  assert.deepEqual(told, [{ job: 'j1', open: true }])
  assert.equal(freed(), 0)
  // Opened again: the same session.
  assert.equal((await studio.open('j1')).state.seq, 0)
  assert.equal(names().filter((n) => n === 'project_load').length, 1)
  // Another part, meanwhile, is refused, and says which is open.
  await assert.rejects(studio.open('j2'), (e) => e.code === 'busy' && /^Part is open in Studio/.test(e.message))
  assert.match(studio.view('j2').why, /^Part is open in Studio/)
  await assert.rejects(studio.call('j2', 'reverse_feature_list'), code('ended'))
  await studio.close()
})

test('refused while the engine is wanted elsewhere, or for a part that cannot be opened', async () => {
  const busy = rig({ busy: () => 'A part is being built: open this one in Studio when it has finished.' })
  await assert.rejects(busy.studio.open('j1'), (e) => e.code === 'busy' && /being built/.test(e.message))
  assert.deepEqual([busy.studio.view('j1').canOpen, busy.studio.state()], [false, null])
  await assert.rejects(rig({ status: 'running' }).studio.open('j1'), code('busy'))
  await assert.rejects(rig({ status: 'draft' }).studio.open('j1'), code('gone'))
  await assert.rejects(rig({ result: {} }).studio.open('j1'), code('gone'))
  await assert.rejects(rig().studio.open('nope'), code('gone'))
  await assert.rejects(rig().studio.open('j1', { from: 'autosave' }), code('gone'))
  const none = rig()
  fs.rmSync(path.join(none.dir, 'out', 'Part.bananascan'))
  await assert.rejects(none.studio.open('j1'), /no Banana Scan project/)
  // An opening that fails lets the engine go.
  const fails = rig({ answer: (n) => { if (n === 'project_load') throw refusal('failed', 'not a project') } })
  await assert.rejects(fails.studio.open('j1'), /not a project/)
  assert.deepEqual([fails.studio.state(), fails.freed(), fails.told.at(-1).open], [null, 1, false])
})

test('a call: confined to the job, its answer and the state after it, a refusal in the engine’s words', async () => {
  const { studio, calls, dir } = rig({ answer: (n, a) => { if (a?.feature?.name === 'No') throw refusal('invalid_input', 'There is no such edge.') } })
  await studio.open('j1')
  const n = calls.length
  for (const [tool, args, why] of [['project_load', { path: 'x' }, /cannot be used/], ['bananascan_batch', {}, /one at a time/], ['reverse_export_step', { path: path.join(dir, 'out', 'Part.step') }, /outside it/], ['reverse_export_step', { path: '../job.json' }, /outside it/], ['nope', {}, /no tool/], [undefined, {}, /Name the tool/]]) {
    const r = await studio.call('j1', tool, args)
    assert.equal(r.ok, false)
    assert.match(r.error, why)
  }
  assert.equal(calls.length, n, 'none reached the engine')
  const read = await studio.call('j1', 'reverse_feature_list', {})
  assert.deepEqual([read.ok, read.json.features.length, read.state], [true, 1, undefined])
  const r = await studio.call('j1', 'reverse_feature_add', add('Round 3'))
  assert.deepEqual([r.ok, r.json.feature.name, r.text, r.images.length, r.error], [true, 'Round 3', '', 1, null])
  assert.deepEqual([r.state.seq, r.state.changed, r.state.canUndo, r.state.undo, r.state.did], [1, true, true, 'Round 3', ['Add a feature: Round 3']])
  const no = await studio.call('j1', 'reverse_feature_add', add('No'))
  assert.deepEqual([no.ok, no.error, no.state], [false, 'There is no such edge.', undefined])
  await studio.call('j1', 'reverse_export_step', { path: 'mine.step' })
  assert.equal(calls.findLast((c) => c[0] === 'reverse_export_step')[1].path, path.join(dir, 'input', 'mine.step'))
  await studio.close()
})

test('more copies than the engine can hold are not sent, but by the app’s own AI model', async () => {
  const { studio, calls } = rig()
  await studio.open('j1')
  const many = { feature: { kind: 'pattern', name: 'Row', body: 64, mode: 'linear', axis: 'x', step: 9, count: 100000 } }
  const n = calls.length
  for (const by of [null, 'Your AI agent']) assert.match((await studio.call('j1', 'reverse_feature_add', many, { by })).error, /^Row: That makes 100,000 copies/)
  assert.equal(calls.length, n, 'none reached the engine')
  assert.equal((await studio.call('j1', 'reverse_feature_add', many, { by: BY_MODEL })).ok, true)
  await studio.close()
})

test('a file for a tool to read is kept apart from the part’s scans, and gone once read or the session is over', async (t) => {
  const { studio, calls, dir } = rig()
  // The tool that reads a file into the part, for this test alone: the others count the tools.
  TOOLS.set(...tool('reverse_import_step', false, { path: { type: 'string', description: 'a file path' }, name: { type: 'string' } }))
  t.after(() => TOOLS.delete('reverse_import_step'))
  assert.throws(() => studio.uploadTo('j1', 'mate.step'), code('ended'), 'no session: nowhere to put it')
  await studio.open('j1')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'scan.stl'), 'scan')
  const file = studio.uploadTo('j1', '../mate.step')
  assert.equal(file, path.join(dir, 'input', 'studio', 'mate.step'))
  fs.writeFileSync(file, 'step')
  // What a run takes for the part's scans (pipeline.js reads input/'s own files): the scan alone.
  const scans = () => fs.readdirSync(path.join(dir, 'input')).filter((f) => fs.statSync(path.join(dir, 'input', f)).isFile())
  assert.deepEqual(scans(), ['scan.stl'])
  const r = await studio.call('j1', 'reverse_import_step', { path: 'studio/mate.step', name: 'mate' })
  assert.equal(r.ok, true)
  assert.equal(calls.findLast((c) => c[0] === 'reverse_import_step')[1].path, file)
  assert.equal(fs.existsSync(file), false, 'read into the part: not kept')
  assert.deepEqual(scans(), ['scan.stl'])
  // One sent and never read goes with the session.
  fs.writeFileSync(studio.uploadTo('j1', 'other.stp'), 'step')
  assert.throws(() => studio.uploadTo('j2', 'x.step'), code('ended'), 'another part is not open')
  await studio.discard('j1')
  assert.equal(fs.existsSync(path.join(dir, 'input', 'studio')), false)
  assert.deepEqual(scans(), ['scan.stl'])
})

test('calls run one at a time, in order', async () => {
  let running = 0
  let most = 0
  const order = []
  const { studio } = rig({ answer: async (n, a) => {
    most = Math.max(most, ++running)
    await tick()
    running--
    if (n === 'reverse_feature_add') order.push(a.feature.name)
  } })
  await studio.open('j1')
  const all = await Promise.all(['A', 'B', 'C'].map((x) => studio.call('j1', 'reverse_feature_add', add(x))))
  assert.deepEqual([order, most, all.map((r) => r.state.seq)], [['A', 'B', 'C'], 1, [1, 2, 3]])
  await studio.close()
})

test('undo, redo and reset, what was done following them', async () => {
  const { studio, names } = rig()
  await studio.open('j1')
  await assert.rejects(studio.undo('j1'), (e) => e.code === 'refused' && e.message === 'There is nothing to undo.')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.call('j1', 'reverse_feature_add', add('B'))
  let { state } = await studio.undo('j1')
  assert.deepEqual([state.did, state.canRedo, state.seq], [['Add a feature: A'], true, 3])
  ;({ state } = await studio.redo('j1'))
  assert.deepEqual([state.did, state.canRedo], [['Add a feature: A', 'Add a feature: B'], false])
  // Called as a tool, the engine's undo is followed too.
  assert.deepEqual((await studio.call('j1', 'history_undo')).state.did, ['Add a feature: A'])
  ;({ state } = await studio.reset('j1'))
  assert.deepEqual([state.did, state.changed, state.features.length], [[], false, 1])
  assert.equal(names().filter((n) => n === 'project_load').length, 1, 'by the history, not opened again')
  await studio.close()
  // A mark the history no longer reaches: the part opened afresh.
  const gone = rig({ answer: (n) => { if (n === 'history_restore') throw refusal('invalid_state', 'gone') } })
  await gone.studio.open('j1')
  await gone.studio.call('j1', 'reverse_feature_add', add('A'))
  ;({ state } = await gone.studio.reset('j1'))
  assert.deepEqual([state.changed, state.canUndo, gone.names().filter((n) => n === 'project_load').length], [false, false, 2])
  assert.ok(state.seq > 1)
  await gone.studio.close()
})

test('bodies read while the engine still built them are read anew with the shape', async () => {
  let built = false
  const one = (max) => ({ id: 64, name: 'Solid 1', closed: true, visible: true, bounds: { min: [0, 0, 0], max } })
  const answer = (n) => {
    if (n === 'session_state') return { json: { history: {}, plugins: { reverse: { bodies: [one(built ? [8, 42, 6] : [40, 25, 6])] } } } }
    if (n === 'reverse_feature_list') return { json: { features: [{ id: 1, name: 'Plate', kind: 'extrude', status: built ? 'ok' : 'not built' }], build: built ? 'built' : 'building' } }
  }
  const { studio } = rig({ answer, steps: { waitForBodies: async () => ((built = true), SOLID) } })
  await studio.open('j1')
  built = false
  const { state } = await studio.call('j1', 'reverse_feature_add', add('A'))
  assert.deepEqual([state.building, state.bodies[0].bounds.max], [true, [40, 25, 6]])
  const shape = await studio.shape('j1')
  assert.deepEqual([shape.bodies[0].bounds.max, shape.bodies[0].solid], [[8, 42, 6], true])
  const now = studio.view('j1').state
  assert.deepEqual([now.building, now.features[0].status, now.bodies[0].bounds.max], [false, 'ok', [8, 42, 6]])
  await studio.discard('j1')
})

test('the part’s shape: its files, faces, colours and fit; the latest two kept; nothing changed, not made again', async () => {
  let solid = true
  const { studio, dir, saves, names } = rig({ steps: { waitForBodies: async () => { if (!solid) throw Object.assign(new Error('none'), { code: 'no_solid' }); return SOLID } } })
  await studio.open('j1')
  const first = await studio.shape('j1')
  assert.deepEqual(first, { seq: 1, solid: true, faces: true, colours: true, fit: { withinT: 98, rms: 0.04 }, before: { withinT: 98, rms: 0.04 }, failed: [], unbuilt: [], loose: {} })
  assert.ok(['stl', 'faces', 'scan', 'reference'].every((w) => studio.file('j1', 1, w)))
  assert.deepEqual([studio.file('j1', 1, 'x'), studio.file('j2', 1, 'stl'), studio.file('j1', 9, 'stl')], [null, null, null])
  assert.equal((await studio.shape('j1')).seq, 1)
  assert.equal(names().filter((n) => n === 'reverse_export_stl').length, 1)
  await studio.work
  assert.deepEqual(saves, [], 'nothing changed, nothing to pick up')
  await studio.call('j1', 'reverse_feature_add', add('Bad'))
  const second = await studio.shape('j1')
  assert.deepEqual([second.seq, second.failed], [2, [{ id: 11, name: 'Bad', message: 'Too large.' }]])
  await studio.work
  assert.ok(fs.existsSync(path.join(dir, AUTOSAVE_FILE)), 'the session saved after a changed shape')
  await studio.call('j1', 'reverse_feature_add', add('C'))
  await studio.shape('j1')
  assert.deepEqual(fs.readdirSync(path.join(dir, 'studio')).sort(), ['2', '3'])
  solid = false
  await studio.call('j1', 'reverse_feature_add', add('D'))
  const none = await studio.shape('j1')
  assert.deepEqual([none.seq, none.solid, none.faces, none.fit, studio.file('j1', 4, 'stl')], [4, false, false, null, null])
  // No solid: the part is not updated, and the session goes on.
  await assert.rejects(studio.keep('j1'), code('no_solid'))
  assert.equal(studio.state().job, 'j1')
  await studio.discard('j1')
  assert.deepEqual([fs.existsSync(path.join(dir, 'studio')), fs.existsSync(path.join(dir, AUTOSAVE_FILE))], [false, false])
})

test('a session slow to save is saved at a pause, not between one change and the next, and after two minutes all the same (PARITY.md X1)', async () => {
  const put = []
  const slow = 8000
  const r = rig({ limits: { later: (fn, ms) => void put.push([fn, ms]) }, answer: (name) => void (name === 'project_save' && (r.clock.t += slow)) })
  const { studio, saves, clock } = r
  const change = async (name) => {
    await studio.call('j1', 'reverse_feature_add', add(name))
    await studio.shape('j1')
    await studio.work
  }
  await studio.open('j1')
  await change('A')
  assert.deepEqual([saves.length, put.length], [1, 0], 'the first: it is not known yet to be slow')
  await change('B')
  await change('C')
  assert.deepEqual([saves.length, put.map((p) => p[1])], [1, [2 * slow, 2 * slow]])
  // The pause has come, but a step is under way: later again. Then nothing is.
  const step = studio.call('j1', 'reverse_feature_list')
  put.at(-1)[0]()
  await step
  assert.deepEqual([saves.length, put.length], [1, 3])
  put.at(-1)[0]()
  await studio.work
  assert.equal(saves.length, 2)
  // Saved as it stands: a late call saves nothing more.
  put[0][0]()
  await studio.work
  assert.equal(saves.length, 2)
  await change('D')
  clock.t += 2 * 60 * 1000 + 1
  await change('E')
  assert.equal(saves.length, 3)
  // Left with a change not saved yet: saved as it is left.
  await change('F')
  await studio.leave()
  assert.equal(saves.length, 4)
  assert.equal(studio.view('j1').autosave, true)
})

test('update the part: saved where a change by hand is taken from, queued as one, and the session over', async () => {
  const { studio, dir, edits, freed, told } = rig()
  await studio.open('j1')
  await assert.rejects(studio.keep('j1'), code('unchanged'))
  await studio.call('j1', 'reverse_feature_add', add('Round 3'))
  await studio.shape('j1')
  const job = await studio.keep('j1')
  assert.equal(job.id, 'j1')
  assert.equal(fs.readFileSync(path.join(dir, ENGINE_EDIT_FILE), 'utf8'), 'saved Round 3')
  assert.deepEqual(edits, [['j1', { fromEngine: true, studio: ['Add a feature: Round 3'] }]])
  assert.deepEqual([studio.state(), freed(), told.at(-1)], [null, 1, { job: 'j1', open: false }])
  assert.ok(!fs.existsSync(path.join(dir, AUTOSAVE_FILE)) && !fs.existsSync(path.join(dir, 'studio')))
  await assert.rejects(studio.call('j1', 'reverse_feature_list'), code('ended'))
  // A change that cannot be queued leaves the session as it is.
  const no = rig({ edit: () => { throw new Error('Only a finished part can be changed.') } })
  await no.studio.open('j1')
  await no.studio.call('j1', 'reverse_feature_add', add('A'))
  await assert.rejects(no.studio.keep('j1'), /Only a finished part/)
  assert.deepEqual([no.studio.state().job, no.freed()], ['j1', 0])
  await no.studio.close()
})

test('the change’s note: what was done, shortened', () => {
  assert.equal(studioNote([]), 'Edited in Studio')
  assert.equal(studioNote(['Add a feature: Round 3', 'Undo', 'Undo']), 'Edited in Studio: Add a feature: Round 3; Undo')
  const long = studioNote(Array.from({ length: 60 }, (_, i) => `Add a feature: Round ${i}`))
  assert.ok(long.length < 450)
  assert.match(long, /; and \d+ more$/)
})

test('a window gone quiet: its session saved, the engine let go, and picked up again', async () => {
  const { studio, dir, clock, freed, list, e } = rig()
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  clock.t += QUIET_MS - 1000
  assert.deepEqual(studio.beat('j1'), { ok: true })
  clock.t += QUIET_MS - 1000
  assert.equal(await studio.lookQuiet(), false, 'heard from since')
  clock.t += 1000
  assert.equal(await studio.lookQuiet(), true)
  assert.deepEqual([studio.state(), freed()], [null, 1])
  assert.equal(fs.readFileSync(path.join(dir, AUTOSAVE_FILE), 'utf8'), 'saved A')
  assert.throws(() => studio.beat('j1'), code('ended'))
  assert.equal(studio.view('j1').autosave, true)
  const { state } = await studio.open('j1', { from: 'autosave' })
  assert.deepEqual([state.changed, state.did, e.past], [true, ['Add a feature: A'], []])
  assert.equal(studio.view('j1').autosave, false, 'open: nothing to offer')
  // Left again with nothing more done, it is still there.
  clock.t += QUIET_MS
  await studio.lookQuiet()
  assert.equal(studio.view('j1').autosave, true)
  // The part changed otherwise since: the saved session is of another part.
  list.j1.finished = 'f2'
  assert.equal(studio.view('j1').autosave, false)
  await assert.rejects(studio.open('j1', { from: 'autosave' }), code('gone'))
  // Nothing done: nothing saved.
  const idle = rig()
  await idle.studio.open('j1')
  idle.clock.t += QUIET_MS
  assert.equal(await idle.studio.lookQuiet(), true)
  assert.deepEqual([idle.saves, idle.studio.state()], [[], null])
})

test('a window gone with its sketch editor open: the later features are back, the sketch as it had got, and which is said', async () => {
  const bars = []
  const start = async () => {
    const r = rig({ answer: (n, a, { e }) => {
      if (n === 'reverse_feature_rollback') bars.push(a.to === undefined ? 'down' : a.to)
      if (n === 'reverse_feature_rollback' || n === 'reverse_feature_update') return void Object.assign(e, { past: [...e.past, n], future: [] })
    } })
    r.studio.engine.tools = new Map([...TOOLS, tool('reverse_feature_rollback', false), tool('reverse_feature_update', false, {}, { title: 'Edit a feature' })])
    await r.studio.open('j1')
    // As the page's editor opens on a sketch (feature 1).
    assert.deepEqual(r.studio.sketch('j1', { id: 1, bar: { to: null } }), { ok: true })
    await r.studio.call('j1', 'reverse_feature_rollback', { after: 1 })
    return r
  }
  const draw = (r) => r.studio.call('j1', 'reverse_feature_update', { feature: 1, set: {} })
  // Gone quiet.
  const quiet = await start()
  await draw(quiet)
  await draw(quiet)
  quiet.clock.t += QUIET_MS
  await quiet.studio.lookQuiet()
  assert.deepEqual(bars, ['down', null])
  const again = await quiet.studio.open('j1', { from: 'autosave' })
  assert.deepEqual([again.left, again.state.did], ['Plate', ['Edit a feature: Plate']])
  // Opened again before that: the same, once.
  const back = await start()
  await draw(back)
  const taken = await back.studio.open('j1')
  assert.deepEqual([taken.left, taken.state.did, bars.at(-1)], ['Plate', ['Edit a feature: Plate'], null])
  assert.equal((await back.studio.open('j1')).left, null)
  // Nothing drawn: nothing changed, nothing to pick up.
  const idle = await start()
  idle.clock.t += QUIET_MS
  await idle.studio.lookQuiet()
  assert.deepEqual([idle.saves, idle.studio.view('j1').autosave, idle.e.past], [[], false, []])
  // Away again by Done or Cancel: a session left later is left as it stands.
  const done = await start()
  await draw(done)
  done.studio.sketch('j1', null)
  const n = bars.length
  done.clock.t += QUIET_MS
  await done.studio.lookQuiet()
  assert.equal(bars.length, n)
  assert.throws(() => done.studio.sketch('j1', null), code('ended'))
})

test('a long call is no quiet window; stopped, it says so and the session goes on', async () => {
  let started
  const begun = new Promise((r) => (started = r))
  const { studio, clock } = rig({ answer: (n, a, { signal }) => (a?.feature?.name === 'Long' ? new Promise((_, no) => (started(), signal.addEventListener('abort', () => no(refusal('cancelled', 'Cancelled'))))) : undefined) })
  await studio.open('j1')
  const long = studio.call('j1', 'reverse_feature_add', add('Long'))
  const waiting = studio.undo('j1')
  await begun
  assert.equal(studio.view('j1').running, 'reverse_feature_add')
  clock.t += 2 * QUIET_MS
  assert.equal(await studio.lookQuiet(), false)
  assert.deepEqual(studio.stop('j1'), { ok: true, stopped: 2 })
  await assert.rejects(waiting, code('stopped'))
  const r = await long
  assert.deepEqual([r.ok, r.stopped, r.state.job], [false, true, 'j1'])
  assert.equal((await studio.call('j1', 'reverse_feature_add', add('B'))).ok, true)
  await studio.close()
})

test('a sketch step that never comes back is given up, and the part stands in a fresh engine as it was last saved', async () => {
  const { studio, calls, names, saves } = rig({ limits: { stepMs: 40 }, answer: (n, a) => (a?.feature?.name === 'Frozen' ? new Promise(() => {}) : undefined) })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  assert.deepEqual(await studio.save('j1'), { ok: true })
  await studio.save('j1')
  assert.equal(saves.length, 1, 'saved once as it stands')
  calls.length = 0
  const frozen = studio.call('j1', 'reverse_feature_add', add('Frozen'), { step: true })
  const behind = studio.call('j1', 'reverse_feature_add', add('B'))
  const r = await frozen
  assert.deepEqual([r.ok, r.lost, r.state.job, r.state.changed, r.state.did], [false, true, 'j1', true, ['Add a feature: A']])
  assert.match(r.error, /given up/)
  assert.deepEqual(names().slice(0, 5), ['reverse_feature_add', 'engine.stop', 'ensurePage', 'session_reset', 'project_load'])
  assert.equal(path.basename(calls[4][1].path), AUTOSAVE_FILE)
  assert.equal((await behind).ok, true, 'the next step runs')
  await studio.close()
})

test('the engine that cannot be started afresh ends the session, which can be picked up', async () => {
  const { studio, freed } = rig({ limits: { stepMs: 20 }, answer: (n, a) => (a?.feature?.name === 'Frozen' ? new Promise(() => {}) : undefined) })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.save('j1')
  studio.engine.ensurePage = async () => { throw new Error('no page') }
  await assert.rejects(studio.call('j1', 'reverse_feature_add', add('Frozen'), { step: true }), (e) => e.code === 'ended' && /picked up/.test(e.message))
  assert.deepEqual([studio.state(), freed(), studio.view('j1').autosave], [null, 1, true])
})

test('the engine stopped while nothing is answered: the session ends all the same', async () => {
  let dead = false
  const { studio, freed } = rig({ limits: { leaveMs: 40, heardMs: 40 }, answer: () => (dead ? new Promise(() => {}) : undefined) })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  dead = true
  studio.call('j1', 'reverse_feature_add', add('B')).catch(() => {})
  await tick()
  await studio.leave()
  assert.deepEqual([studio.state(), freed()], [null, 1])
  dead = false
  assert.equal((await studio.open('j1')).state.job, 'j1')
  await studio.discard('j1')
})

test('the engine stopped: a page that answers is given its time to save, a frozen one is not waited for', async () => {
  let save
  let answers = true
  const { studio, saves, freed } = rig({ limits: { leaveMs: 5000, heardMs: 40 }, answer: (n) => (!answers ? new Promise(() => {}) : n === 'project_save' && save === undefined ? new Promise((r) => (save = r)) : undefined) })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  const over = studio.leave()
  await new Promise((r) => setTimeout(r, 120))
  assert.equal(studio.state()?.job, 'j1', 'the save, slower than an answer, is waited for')
  save(null)
  await over
  assert.deepEqual([saves.length, freed(), studio.view('j1').autosave], [1, 1, true])
  await studio.open('j1', { from: 'autosave' })
  answers = false
  const t = Date.now()
  await studio.leave()
  assert.ok(Date.now() - t < 2000)
  assert.deepEqual([freed(), studio.state(), studio.view('j1').autosave], [2, null, true])
})

const frozen = () => Object.assign(refusal('page_lost', 'The engine stopped answering.'), { frozen: true })

test('the engine’s page frozen under a step: the part as last saved in a fresh engine, and what is lost said', async () => {
  let ice = false
  const { studio, names, calls, freed } = rig({ answer: (n, a) => { if (ice && (a?.feature?.name === 'Ice' || n === 'history_undo')) { ice = false; throw frozen() } } })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.save('j1')
  ice = true
  let r = await studio.call('j1', 'reverse_feature_add', add('Ice'))
  assert.deepEqual([r.ok, r.lost, r.state.did], [false, true, ['Add a feature: A']])
  assert.equal(r.error, 'The engine stopped answering during “Add a feature” and was started afresh. The part is as it was before this step.')
  await studio.call('j1', 'reverse_feature_add', add('B'))
  await studio.call('j1', 'reverse_feature_add', add('C'))
  ice = true
  r = await studio.call('j1', 'reverse_feature_add', add('Ice'))
  assert.match(r.error, /The part is as it was last saved: the 2 steps before this one are lost too\.$/)
  assert.deepEqual(r.state.did, ['Add a feature: A'])
  // Undo and the others: a refusal with the state.
  ice = true
  calls.length = 0
  await assert.rejects(studio.undo('j1'), (e) => e.code === 'lost' && e.state.job === 'j1' && /^The engine stopped answering and was started afresh\./.test(e.message))
  assert.deepEqual(names().slice(0, 5), ['history_undo', 'engine.stop', 'ensurePage', 'session_reset', 'project_load'])
  assert.equal(freed(), 0)
  await studio.close()
})

test('a Stop the page does not hear: the engine is started afresh, and it is said', async () => {
  let ice = false
  const { studio } = rig({ answer: (n, a, { signal }) => {
    if (a?.feature?.name === 'Long') return new Promise((_, no) => signal.addEventListener('abort', () => ((ice = true), no(refusal('cancelled', 'Cancelled')))))
    if (ice && n === 'history_checkpoint') { ice = false; throw frozen() }
  } })
  await studio.open('j1')
  const long = studio.call('j1', 'reverse_feature_add', add('Long'))
  await tick()
  studio.stop('j1')
  const r = await long
  assert.deepEqual([r.ok, r.lost, r.stopped, r.state.did], [false, true, undefined, []])
  assert.match(r.error, /did not answer Stop, and was started afresh\. The part is as it was before this step\./)
  assert.equal((await studio.call('j1', 'reverse_feature_add', add('B'))).ok, true)
  await studio.close()
})

test('what holds the engine’s page for minutes is begun with the part saved, not again where it is saved already', async () => {
  const { studio, names } = rig({ limits: { later: () => null } })
  studio.engine.tools = new Map([...TOOLS, tool('reverse_network_auto', false)])
  await studio.open('j1')
  await studio.shape('j1')
  const lay = () => studio.call('j1', 'reverse_network_auto', { mode: 'organic' })
  await lay()
  assert.ok(!names().includes('project_save'), 'as opened, there is nothing to save')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await lay()
  const all = names()
  assert.ok(all.indexOf('project_save') > all.indexOf('reverse_feature_add') && all.indexOf('project_save') < all.lastIndexOf('reverse_network_auto'), all.join(' '))
  await studio.save('j1')
  const saved = names().filter((n) => n === 'project_save').length
  await studio.call('j1', 'reverse_network_auto', { mode: 'organic' })
  assert.equal(names().filter((n) => n === 'project_save').length, saved)
  await studio.close()
})

test('the engine stopped with its page frozen: the session ends as it was last saved, without the wait', async () => {
  let ice = false
  const { studio, freed, saves } = rig({ answer: () => (ice ? new Promise(() => {}) : undefined) })
  studio.engine.frozen = async () => ice
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.save('j1')
  ice = true
  const t = Date.now()
  await studio.leave()
  assert.ok(Date.now() - t < 1000)
  assert.deepEqual([studio.state(), freed(), saves.length, studio.view('j1').autosave], [null, 1, 1, true])
})

test('discarded while a call runs: it ends, and the engine is let go only then', async () => {
  let settle
  const { studio, freed } = rig({ answer: (n, a) => (a?.feature?.name === 'Long' ? new Promise((_, no) => (settle = () => no(refusal('cancelled', 'Cancelled')))) : undefined) })
  await studio.open('j1')
  const long = studio.call('j1', 'reverse_feature_add', add('Long')).catch((e) => e)
  await tick()
  const over = studio.discard('j1')
  await tick()
  assert.deepEqual([freed(), studio.state()?.job], [0, 'j1'], 'still settling')
  await assert.rejects(studio.shape('j1'), code('ended'))
  settle()
  assert.deepEqual(await over, { ok: true })
  assert.equal((await long).code, 'ended')
  assert.deepEqual([freed(), studio.state()], [1, null])
})

test('the engine’s page lost: the session ends, and says whether it can be picked up', async () => {
  let lost = false
  const { studio, freed } = rig({ answer: () => { if (lost) throw refusal('page_lost', 'lost') } })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.shape('j1')
  await studio.work
  lost = true
  await assert.rejects(studio.call('j1', 'reverse_feature_add', add('B')), (e) => e.code === 'ended' && /picked up/.test(e.message))
  assert.deepEqual([studio.state(), freed(), studio.view('j1').autosave], [null, 1, true])
  lost = false
  await studio.open('j1')
  lost = true
  await assert.rejects(studio.undo('j1'), code('ended'))
  assert.equal(studio.state(), null)
})

test('a variant is built, written under its name, and the part put back, also where it was stopped or refused (PARITY.md X33)', async () => {
  let wait = null
  const answer = (name, args, { e }) => {
    if (name === 'bananascan_batch') {
      if (args.calls[0].arguments.expression === 'no') return { json: { failed: { index: 0, error: { message: 'width: no such thing' } } } }
      e.past.push(...args.calls.map((c) => c.arguments.expression))
      return { json: {} }
    }
    if (name === 'session_state') return { json: { history: { undo: e.past.at(-1) ?? null, redo: 'width' }, plugins: { reverse: { bodies: [{ id: 1, closed: true, volume: 12, bounds: { min: [0, 0, 0], max: [2, 3, 2] } }] } } } }
  }
  const { studio, calls, dir, e } = rig({ answer, steps: { waitForBodies: async () => wait?.() } })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  const how = (name) => ({ stem: `plate_${name}`, schema: 'AP242' })
  const r = await studio.variant('j1', { name: 'M8', values: { width: '9' }, stl: true }, how('M8'))
  assert.deepEqual([r.name, r.files, r.volume, r.size], ['M8', ['plate_M8.step', 'plate_M8.stl'], 12, [2, 3, 2]])
  assert.deepEqual(variantFiles(dir).map((f) => f.file), ['plate_M8.step', 'plate_M8.stl'])
  assert.deepEqual(calls.findLast(([n]) => n === 'bananascan_batch')[1].calls.map((c) => c.arguments), [{ parameter: 7, expression: '9' }])
  assert.equal(calls.findLast(([n]) => n === 'reverse_export_step')[1].schema, 'AP242')
  // Back as it was: the steps, and nothing of the variant to do again.
  assert.deepEqual([e.past, r.state.steps, r.state.canRedo], [['A'], 1, false])
  await assert.rejects(studio.redo('j1'), code('refused'))
  // The same value sets nothing; a name the part has not is said; what the engine refuses leaves no old file behind.
  const sets = calls.filter(([n]) => n === 'bananascan_batch').length
  await studio.variant('j1', { name: 'As it is', values: { width: '10' } }, how('As'))
  assert.equal(calls.filter(([n]) => n === 'bananascan_batch').length, sets)
  assert.match((await studio.variant('j1', { name: 'B', values: { depth: '1' } }, how('B'))).error, /no parameter depth/)
  assert.match((await studio.variant('j1', { name: 'M8', values: { width: 'no' } }, how('M8'))).error, /no such thing/)
  assert.deepEqual(variantFiles(dir).map((f) => f.file), ['plate_As.step'])
  // Stopped while it builds.
  wait = () => { studio.stop('j1'); throw refusal('cancelled', 'Cancelled') }
  await assert.rejects(studio.variant('j1', { name: 'M10', values: { width: '11' } }, how('M10')), code('stopped'))
  assert.deepEqual([e.past, studio.view('j1').state.steps], [['A'], 1])
  await assert.rejects(async () => studio.variant('j1', { name: ' ' }, how('x')), code('bad'))
})

test('the part is read as it stood before a feature, and put back, also where that is refused or stopped (PARITY.md X18, X19)', async () => {
  let refuse = null
  const answer = (name, args, { e }) => {
    if (name === 'reverse_feature_rollback') return e.past.push(`bar ${args.to}`), { json: {} }
    if (name === 'reverse_body_probe') return refuse ? refuse() : { json: { rays: args.rays.map(() => ({ hits: [{ t: e.past.length, way: 'enter' }] })) } }
  }
  const { studio, calls, e } = rig({ answer })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  await studio.call('j1', 'reverse_feature_add', add('B'))
  const { seq } = studio.view('j1').state
  const rays = [{ from: [0, 0, 0], dir: [1, 0, 0] }]
  const r = await studio.before('j1', { feature: 12, rays })
  // Read with the bar above B, the second made: the plate and A stand.
  assert.deepEqual(calls.findLast(([n]) => n === 'reverse_feature_rollback')[1], { to: 2, detail: 'none' })
  assert.deepEqual(r.hits, [[{ t: 3, way: 'enter' }]])
  // No step of the part's: the same count, and the bar is nothing to do again.
  assert.deepEqual([e.past, r.state.seq, r.state.steps, r.state.canRedo], [['A', 'B'], seq, 2, false])
  refuse = () => { throw refusal('invalid', 'No body there.') }
  assert.match((await studio.before('j1', { feature: 12, rays })).error, /No body there/)
  assert.deepEqual(e.past, ['A', 'B'])
  refuse = () => { studio.stop('j1'); throw refusal('cancelled', 'Cancelled') }
  await assert.rejects(studio.before('j1', { feature: 12, rays }), code('stopped'))
  assert.deepEqual(e.past, ['A', 'B'])
  await assert.rejects(studio.before('j1', { feature: 99, rays }), code('bad'))
  await assert.rejects(studio.before('j1', { feature: 12 }), code('bad'))
})

test('a variant’s files keep all of its name, and one that comes to no solid says which feature failed', async () => {
  assert.deepEqual(['M8/B', 'M10/B', 'Größe 1.5', 'a\\b'].map((n) => stemFor('Plate', n)), ['Plate_M8_B', 'Plate_M10_B', 'Plate_Größe_1_5', 'Plate_a_b'])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'variants-'))
  try {
    const features = [{ name: 'Disc', status: 'failed', message: 'it has no height' }, { name: 'Holes', status: 'failed', message: 'there is no body' }]
    const how = (list, err) => ({ dir, stem: 'Plate_x', parameters: [], check: () => {}, call: async () => ({ json: { features: list } }), built: async () => { throw err } })
    const none = new Error('No closed solid was built')
    assert.equal((await buildVariant({ name: 'x', values: {} }, how(features, none))).error, 'Disc was not built: it has no height')
    assert.equal((await buildVariant({ name: 'x', values: {} }, how([], none))).error, 'No closed solid was built')
    await assert.rejects(buildVariant({ name: 'x', values: {} }, how(features, refusal('cancelled', 'Cancelled'))), code('cancelled'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the table of variants is kept beside the part', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'variants-'))
  try {
    assert.deepEqual(readVariants(dir), [])
    writeVariants(dir, [{ name: ' M6 ', values: { bolt: ' 6.6 mm ', thick: '' } }])
    assert.deepEqual(readVariants(dir), [{ name: 'M6', values: { bolt: '6.6 mm' } }])
    assert.throws(() => writeVariants(dir, [{ name: 'M6', values: { bolt: 6 } }]), code('bad'))
    assert.equal(variantFile(dir, '../studio-variants.json'), null)
    writeVariants(dir, [])
    assert.equal(fs.readdirSync(dir).length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a shape’s own bends and edges are read once, and its walls at the places asked for; one that is gone is said (PARITY.md X30)', async () => {
  const asked = []
  const { studio } = rig({ steps: { readBody: async (args) => (asked.push(args.rays?.length ?? 0), args.rays ? { walls: args.rays.map(() => 2) } : { bends: [], edges: [] }) } })
  await studio.open('j1')
  const { seq } = await studio.shape('j1')
  assert.deepEqual(await studio.body('j1', { seq }), { bends: [], edges: [] })
  await studio.body('j1', { seq })
  assert.deepEqual(await studio.body('j1', { seq, rays: [{ at: [0, 0, 0], dir: [0, 0, 1], face: 3 }] }), { walls: [2] })
  assert.deepEqual(asked, [0, 1])
  for (const rays of [[], [{ at: [0, 0], dir: [0, 0, 1] }], [{ at: [0, 0, 0], dir: [0, 0, 0] }], Array(201).fill({ at: [0, 0, 0], dir: [0, 0, 1] })]) await assert.rejects(studio.body('j1', { seq, rays }), code('bad'))
  await assert.rejects(studio.body('j1', { seq: 9 }), code('gone'))
  await assert.rejects(studio.body('j1', { seq: '../1' }), code('gone'))
})
test('the engine’s tools as the window lists them', () => {
  const { tools, kinds } = toolList(TOOLS)
  assert.deepEqual(tools.map((t) => [t.name, t.group, t.changes]), [
    ['project_save', 'project', false],
    ['reverse_feature_list', 'reverse.feature', false],
    ['reverse_feature_add', 'reverse.feature', true],
    ['reverse_export_step', 'reverse.export', false],
    ['history_undo', 'history', true],
  ])
  assert.deepEqual(kinds, ['sketch', 'fillet'])
  // An engine that says nothing of its tools: by their names; when unsure, it may change the part.
  assert.deepEqual(['scan_qa', 'reverse_body_check', 'reverse_feature_add', 'new_thing'].map((name) => toolChanges({ name })), [false, false, true, true])
  assert.equal(toolChanges({ name: 'reverse_feature_add' }, { feature: { kind: 'split' }, preview: true }), false, 'the pieces of a cut only looked at')
  for (const preview of [false, null, undefined, 1, 'true', 'brief', {}, []]) assert.equal(toolChanges({ name: 'reverse_feature_add' }, { feature: { kind: 'split' }, preview }), true, `preview: ${JSON.stringify(preview)} is no look`)
  assert.equal(toolChanges({ name: 'reverse_feature_remove' }, { preview: true }), true, 'nor is it on another tool')
  assert.equal(toolChanges({ name: 'reverse_plane_along_path' }, { create: false }), false, 'where a curve runs, only read')
  assert.equal(toolChanges({ name: 'reverse_plane_along_path' }, { path: { curve: 1 } }), true, 'planes made across it')
  assert.equal(toolList(new Map([['a_b', { name: 'a_b', description: 'Does it. Well.' }]])).tools[0].title, 'Does it.')
  const s = { features: [{ id: 3, name: 'Lug pad' }], parameters: [{ id: 1, name: 'width' }] }
  assert.equal(didLine({ title: 'Suppress features' }, { features: [3, 'Hole 1'] }, {}, s), 'Suppress features: Lug pad, Hole 1')
  assert.equal(didLine({ title: 'Set a parameter' }, { parameter: 1, expression: '12 mm' }, {}, s), 'Set a parameter: width = 12 mm')
  // A line the scan tells only weakly, and what is turned about it: the report has these lines (PARITY.md X10).
  const weak = { id: 4, name: 'Axis 1', source: { type: 'constructed', method: 'line-turned-axis', refs: [], found: { guess: true } } }
  assert.equal(didLine({ title: 'Construct an element' }, { kind: 'line' }, { element: weak }, s), 'Construct an element: Axis 1 (a guess)')
  assert.equal(didLine({ title: 'Add a feature' }, { feature: { kind: 'revolve', name: 'Turned', axis: { kind: 'element', id: 4 } } }, { feature: { id: 9, name: 'Turned' } }, { ...s, elements: [weak] }), 'Add a feature: Turned (on a guess: Axis 1)')
})

test('what the engine refuses or cannot build is counted beside the part, once; what the app did not send is not (PARITY.md X2)', async () => {
  const steps = []
  const answer = (name, args) => {
    if (name === 'reverse_feature_add' && args.feature.name === 'No') throw refusal('invalid_input', 'The radius is too large.')
    if (name === 'reverse_feature_add' && args.feature.name === 'Bad') return { json: { feature: { id: 11, name: 'Bad', kind: 'fillet' }, result: { status: 'failed', message: 'It does not build.' } } }
    if (name === 'reverse_feature_list') return { json: { features: steps.includes('Bad') ? [{ id: 11, name: 'Bad', kind: 'fillet', status: 'failed', message: 'It does not build.' }, { id: 1, name: 'Plate', kind: 'extrude', status: 'failed', message: 'Nothing to pull.' }] : [], build: 'done' } }
  }
  const { studio, dir } = rig({ answer })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('No'))
  steps.push('Bad')
  await studio.call('j1', 'reverse_feature_add', add('Bad'), { by: BY_MODEL })
  // Not sent: no such tool, and a file outside the part.
  await studio.call('j1', 'nothing_like_it', {})
  await studio.call('j1', 'reverse_export_step', { path: path.resolve(dir, '..', 'elsewhere', 'a.step') })
  // The shape says both again, and one more that no step said.
  await studio.shape('j1')
  await studio.shape('j1')
  const kept = readRefusals(dir)
  assert.deepEqual(kept.map((x) => [x.outcome, x.tool, x.kind, x.words, x.by ?? null]), [
    ['refused', 'reverse_feature_add', 'fillet', 'The radius is too large.', null],
    ['failed', 'reverse_feature_add', 'fillet', 'It does not build.', BY_MODEL],
    ['failed', null, 'extrude', 'Nothing to pull.', null],
  ])
  assert.ok(kept.every((x) => typeof x.at === 'string'))
})

test('a dimension comes with its own ±, and an element is asked for once as it is fitted (CAPTURE.md Y94)', async () => {
  const flat = (z) => Array.from({ length: 900 }, (_, i) => [(i % 30) - 15, Math.floor(i / 30) - 15, z + 0.01 * Math.sin(i * i)])
  const [A, B] = [8, 0].map((z) => fitted(flat(z), { kind: 'plane', at: [0, 0, z], dir: [0, 0, 1] }))
  const typed = { id: 900, name: 'Plane', kind: 'plane', fit: A.el.fit, source: { type: 'constructed', method: 'plane-coords', refs: [], params: [] } }
  const thick = { ...dimension('dist-plane-plane', A.el, B.el), limit: { kind: 'max', max: 8 } }
  const asked = []
  const answer = (name, args) => {
    if (name === 'session_state') return { json: { history: {}, elements: [A.el, B.el, typed], dimensions: [thick], plugins: { reverse: { bodies: [{ id: 64, closed: true }] } }, scan: { fileName: 'plate.stl', bounds: { min: [0, 0, 0], max: [30, 30, 8] } } } }
    if (name === 'element_evidence') return (asked.push(args), { json: args.element === A.el.id ? A.ev : B.ev })
    if (name === 'dimension_add') return { json: { dimension: thick } }
  }
  const TOOL = tool('dimension_add', false)
  TOOLS.set(...TOOL)
  try {
    const { studio } = rig({ answer })
    await studio.open('j1')
    const r = await studio.call('j1', 'dimension_add', { type: 'dist-plane-plane', refs: [A.el.id, B.el.id] })
    assert.ok(r.trust.u > 0.0003 && r.trust.u < 0.005, JSON.stringify(r.trust))
    assert.deepEqual([r.trust.scanner, r.trust.verdict], [false, 'untold'])
    assert.deepEqual(asked, [A, B].map((x) => ({ element: x.el.id, points: 6000 })))
    // The AI model's own step is not kept waiting for one.
    assert.equal((await studio.call('j1', 'dimension_add', {}, { by: BY_MODEL })).trust, undefined)
    const one = await studio.trust('j1', { element: A.el.id })
    assert.deepEqual([one.used, one.sizes, asked.length], [A.ev.used, {}, 2], 'known from the dimension')
    assert.equal((await studio.trust('j1', { dimension: 1 })).u, r.trust.u)
    assert.equal((await studio.trust('j1', { element: 900 })).why, 'numbers')
    await assert.rejects(studio.trust('j1', {}), code('bad'))
    await assert.rejects(studio.trust('j2', { element: 1 }), code('ended'))
    // The scanner's last check, on record with the scan, is in it.
    const checked = rig({ answer, result: { tolerance: { T: 0.1 }, calibration: { name: 'Mine', date: '2026-01-02', uPct: 0.02, rmsMm: 0.02 } } }).studio
    await checked.open('j1')
    const wide = await checked.trust('j1', { dimension: 1 })
    assert.ok(wide.scanner && wide.u > 5 * r.trust.u, JSON.stringify(wide))
  } finally {
    TOOLS.delete(TOOL[0])
  }
})

test('a reading is read, pinned, named, read again on the next shape and kept beside the part without a rebuild (PARITY.md X31)', async () => {
  const asked = []
  const value = (picks, kept) => [...picks.map((p) => ({ kept: { a: p.a, b: p.b, anchor: p.anchor }, n: 0 })), ...kept.map((k) => ({ kept: k, n: k.id }))]
  const readings = async (o) => {
    asked.push(o)
    return value(o.picks, o.kept).map(({ kept }) => ({ kept, reading: { a: { what: 'face', by: 11 }, b: { what: 'element', id: 5 }, feet: [[0, 0, 0], [1, 0, 0]], values: [{ what: 'distance', unit: 'mm', part: 20 + asked.length, scan: 20.02, u: 0.01 }] } }))
  }
  const { studio, dir, list, freed, edits } = rig({ steps: { readings } })
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('Round 3'))
  const shape = await studio.shape('j1')
  const a = { what: 'face', face: 3, at: [0, 0, 0] }
  const b = { what: 'element', id: 5 }
  const one = await studio.readings('j1', { read: { a, b }, seq: shape.seq })
  assert.deepEqual([one.reading.a.name, one.reading.b.name, one.reading.values[0].part], ['Round 3', 'Plane 1', 21])
  await assert.rejects(studio.readings('j1', { read: { a, b }, seq: shape.seq - 1 }), code('bad'))
  await assert.rejects(studio.readings('j1', { read: { a, b, anchor: 'side' } }), code('bad'))
  await assert.rejects(studio.readings('j1', { drop: 4 }), code('bad'))
  const kept = await studio.readings('j1', { pin: { a, b, anchor: 'near', name: 'Across' }, seq: shape.seq })
  assert.deepEqual(kept.pinned.map((r) => [r.name, r.values[0].part]), [['Across', 22]])
  assert.equal(kept.state.changed, true)
  const id = kept.pinned[0].id
  assert.equal((await studio.readings('j1', { name: { id, name: 'Width' } })).pinned[0].name, 'Width')
  await studio.call('j1', 'reverse_feature_add', add('Round 4'))
  const next = await studio.shape('j1')
  assert.deepEqual((await studio.readings('j1', {})).pinned.map((r) => r.name), ['Width'])
  assert.equal(path.basename(asked.at(-1).dir), String(next.seq), 'read on the part as last shown')
  // Let go with the session, unless it is kept.
  await studio.discard('j1')
  await studio.open('j1')
  assert.deepEqual((await studio.readings('j1', {})).pinned, [])
  const again = await studio.readings('j1', { pin: { a: b, b: null } })
  assert.equal(again.pinned.length, 1)
  assert.equal((await studio.keep('j1')).id, 'j1')
  assert.deepEqual([edits.length, list.j1.status, freed()], [0, 'done', 2], 'the part itself is as it was')
  assert.ok(fs.existsSync(path.join(dir, 'studio-readings.json')))
})

test('a reference beside the part: read, kept, the scan laid on it by numbers alone, moved and taken away', async () => {
  const asked = []
  const steps = {
    readReference: async ({ from, file }) => (asked.push(path.basename(from)), fs.writeFileSync(file, 'faces'), { faces: 6, flat: true, triangles: 12, size: [1, 2, 3] }),
    layOnReference: async (o) => (asked.push(o), { ambiguous: false, move: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 4] }, near: 100, within: 99, rms: 0.01 }),
  }
  const { studio, dir, edits } = rig({ steps })
  await studio.open('j1')
  assert.equal(studio.reference('j1'), null)
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'best' } }), code('bad'))
  const kept = await studio.setReference('j1', path.join(dir, 'x.step'), 'x.step')
  assert.deepEqual([kept.name, kept.pose, kept.seq, fs.existsSync(path.join(dir, 'studio-reference.bin'))], ['x.step', null, 1, true])
  const { laid } = await studio.changeReference('j1', { lay: { how: 'best' } })
  assert.deepEqual([asked[0], asked[1].how, asked[1].tol, laid.args.origin.point], ['x.step', 'best', 0.1, [0, 0, -4]])
  for (const lay of [{ how: 'near' }, { how: 'points', pairs: [] }, { how: 'points', pairs: [{ scan: [0, 0], reference: [0, 0, 0] }] }, { how: 'datums', faces: ['a'] }]) await assert.rejects(studio.changeReference('j1', { lay }), code('bad'))
  const pose = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [1, 2, 3] }
  assert.deepEqual((await studio.changeReference('j1', { pose })).reference.pose, pose)
  assert.equal((await studio.setReference('j1', path.join(dir, 'y.stl'), 'y.stl')).seq, 2)
  assert.equal((await studio.changeReference('j1', { remove: true })).reference, null)
  assert.equal(studio.referenceFile('j1'), null)
  // No change of the part: nothing to be kept of it.
  assert.equal(edits.length, 0)
  await studio.discard('j1')
})

/** An engine whose mesh tools are a step of its history each, the scan's points told again after each edit. */
const meshed = (more = {}) => ({
  answer: async (name, args, { e }) => {
    const own = await more.answer?.(name, args, { e })
    if (own) return own
    if (!/^mesh_/.test(name) || args?.preview) return null
    Object.assign(e, { past: [...e.past, name], future: [] })
    return { json: { report: { tool: name } }, text: '{}', images: [] }
  },
  steps: more.steps,
  result: more.result,
})

test('an edit of the scan’s mesh is one step to undo, whatever it is to the engine, and says what was done (PARITY.md X34)', async () => {
  const { studio, e, names } = rig(meshed())
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  const r = await studio.mesh('j1', { edit: 'reduce', given: { tolerance: 0.02, maxTriangles: 900 } })
  assert.equal(r.ok, true)
  assert.deepEqual(r.json, { report: { tool: 'mesh_reduce' } })
  assert.deepEqual(e.past, ['A', 'mesh_reduce', 'mesh_apply_reduced', 'mesh_use_edited'])
  assert.deepEqual(r.state.mesh, { edits: ['Reduce the mesh: within 0.02 mm'], against: 'opened' })
  assert.equal(r.state.undo, 'Reduce the mesh: within 0.02 mm')
  assert.deepEqual(r.state.did.length, 2)

  let s = (await studio.undo('j1')).state
  assert.deepEqual(e.past, ['A'])
  assert.equal(s.mesh, null)
  assert.equal(s.redo, 'Reduce the mesh: within 0.02 mm')
  s = (await studio.redo('j1')).state
  assert.equal(e.past.length, 4)
  assert.equal(s.mesh.edits.length, 1)
  // By the engine's own tool, the same.
  await studio.call('j1', 'history_undo', {})
  assert.deepEqual(e.past, ['A'])
  // Another step instead: the edit is gone for good.
  s = (await studio.call('j1', 'reverse_feature_add', add('B'))).state
  assert.equal(s.mesh, null)
  assert.equal(s.canRedo, false)
  // Back to the opening, past an edit.
  await studio.mesh('j1', { edit: 'flip', given: {} })
  s = (await studio.reset('j1')).state
  assert.deepEqual([s.mesh, s.steps, e.past], [null, 0, []])
  assert.equal(names().filter((n) => n === 'project_load').length, 1)
})

test('an edit refused half way leaves nothing of it, and one only looked at is no step', async () => {
  const { studio, e } = rig(meshed({ answer: (name) => {
    if (name === 'mesh_apply_reduced') throw refusal('failed', 'Nothing to reduce.')
  } }))
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', add('A'))
  const r = await studio.mesh('j1', { edit: 'reduce', given: { tolerance: 0.02, maxTriangles: 900 } })
  assert.deepEqual([r.ok, r.error, e.past], [false, 'Nothing to reduce.', ['A']])
  assert.equal(r.state.mesh, null)
  assert.equal(r.state.did.length, 1)
  const look = await studio.mesh('j1', { edit: 'remesh', given: { size: 1, edgesDeg: 30 }, preview: true })
  assert.deepEqual([look.ok, look.state.mesh, e.past], [true, null, ['A']])
  // What is selected is named by numbers: those of a scan not the one in use are not sent.
  await assert.rejects(studio.mesh('j1', { edit: 'delete', given: { vertices: [1] }, of: 3 }), code('bad'))
  await assert.rejects(studio.mesh('j1', { against: 'both' }), code('bad'))
})

test('a copy made under All tools and not in use is in the way, and one taken into use there counts as an edit', async (t) => {
  for (const name of ['mesh_smooth', 'mesh_use_edited']) {
    TOOLS.set(...tool(name, false))
    t.after(() => TOOLS.delete(name))
  }
  let copy = null
  const { studio } = rig(meshed({ answer: (name, args, { e }) => (name === 'session_state' ? { json: { history: { undo: e.past.at(-1) ?? null }, scan: { fileName: 'a.stl' }, plugins: { mesh: { copy }, reverse: { bodies: [] } } } } : null) }))
  await studio.open('j1')
  copy = { triangles: 10, edits: [] }
  await assert.rejects(studio.mesh('j1', { edit: 'flip', given: {} }), code('bad'))
  copy = null
  await studio.call('j1', 'mesh_smooth', {})
  const { state } = await studio.call('j1', 'mesh_use_edited', {})
  assert.equal(state.mesh.edits.length, 1)
  assert.ok(state.scan.edit > 0)
})

test('with an edited mesh the part is measured against the scan as opened, or against the edited one where asked', async () => {
  const asked = []
  const { studio, dir } = rig(meshed({ steps: { measure: async (args) => {
    asked.push(args)
    for (const f of ['live-scan.bin', 'live-reference.bin']) fs.writeFileSync(path.join(args.dir, f), 'x')
    return { measured: 5, ...(args.T ? { fit: { withinT: 88.8, rms: 0.05 } } : {}) }
  } } }))
  fs.writeFileSync(path.join(dir, 'deviation-scan.ply'), 'x')
  await studio.open('j1')
  assert.equal((await studio.shape('j1')).fit.withinT, 98)
  const { seq } = (await studio.mesh('j1', { edit: 'flip', given: {} })).state
  const own = await studio.shape('j1')
  assert.deepEqual([own.fit.withinT, own.against], [88.8, 'opened'])
  assert.equal(asked.at(-1).points, undefined)
  const r = await studio.mesh('j1', { against: 'edited' })
  assert.ok(r.state.seq > seq, 'the page asks for its colours anew')
  assert.equal(r.state.mesh.against, 'edited')
  const other = await studio.shape('j1')
  assert.deepEqual([other.fit.withinT, other.against], [98, 'edited'])
  assert.equal(asked.at(-1).T, undefined)
  await studio.undo('j1')
  const none = await studio.shape('j1')
  assert.deepEqual([none.fit.withinT, none.against], [98, undefined])
})

test('handed over with an edited mesh: the project is parted, and opened again the mesh is put back in it', async () => {
  const parted = []
  const joined = []
  const steps = {
    partMesh: async (args) => (parted.push(args), { lost: 0 }),
    joinMesh: async (args) => (joined.push(args), fs.writeFileSync(args.out, 'joined'), { lost: 0 }),
  }
  const { studio, dir, edits, calls, list } = rig(meshed({ steps }))
  await studio.open('j1')
  await studio.mesh('j1', { edit: 'flip', given: {} })
  await studio.keep('j1')
  const file = path.join(dir, ENGINE_EDIT_FILE)
  assert.deepEqual([parted[0].saved, parted[0].out, parted[0].edits], [file, file, ['Turn triangles over: all of them']])
  assert.equal(parted[0].project, path.join(dir, 'out', 'Part.bananascan'))
  assert.equal(edits.length, 1)

  // The part made of it, with the mesh beside.
  list.j1.status = 'done'
  fs.writeFileSync(path.join(dir, 'studio-mesh.ply'), 'ply')
  fs.writeFileSync(path.join(dir, 'studio-mesh.json'), JSON.stringify({ of: 'x', edits: ['Fill holes: up to 5 mm'], at: 'then' }))
  const { state } = await studio.open('j1')
  assert.equal(joined.length, 1)
  assert.equal(calls.findLast(([n]) => n === 'project_load')[1].path, joined[0].out)
  assert.deepEqual(state.mesh, { edits: ['Fill holes: up to 5 mm'], against: 'opened' })
  assert.equal(state.changed, false)
  // Discarded: what the part had is as it was.
  await studio.mesh('j1', { edit: 'flip', given: {} })
  await studio.discard('j1')
  assert.ok(fs.existsSync(path.join(dir, 'studio-mesh.ply')))
  assert.equal(parted.length, 1)
  // The part changed and not its mesh: that is still of the time it was edited, by which the part as built is known to have had it.
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', { feature: { kind: 'box' } })
  await studio.keep('j1')
  assert.deepEqual([parted[1].edits, parted[1].at], [['Fill holes: up to 5 mm'], 'then'])
  assert.equal(parted[0].at, undefined, 'one edited is of now')
})

test('strokes of the brush are saved once they rest, with no shape asked for: a crash costs none that were done before', async () => {
  const put = []
  const r = rig({ ...meshed(), limits: { later: (fn, ms) => void put.push([fn, ms]) } })
  await r.studio.open('j1')
  await r.studio.shape('j1')
  for (let i = 0; i < 2; i++) await r.studio.mesh('j1', { edit: 'flip', given: {} })
  assert.equal(r.saves.length, 0, 'not between two strokes')
  assert.ok(put.at(-1)[1] >= 1000)
  put.at(-1)[0]()
  await r.studio.work
  assert.equal(r.saves.length, 1)
  const note = JSON.parse(fs.readFileSync(path.join(r.dir, 'studio-autosave.json'), 'utf8'))
  assert.equal(note.mesh.edits.length, 2)
})

test('a long edit of the mesh stopped, which the engine does not hear: its page is given up, and nothing done before is lost', async () => {
  let deaf = false
  let cut = null
  const m = meshed({ answer: (name) => {
    if (name === 'mesh_remesh') return new Promise((_, no) => ((deaf = true), (cut = () => no(Object.assign(new Error('Cancelled'), { code: 'cancelled' })))))
    return deaf ? new Promise(() => {}) : null
  } })
  const r = rig({ ...m, limits: { stepMs: 40, later: () => null } })
  const { studio } = r
  await studio.open('j1')
  await studio.shape('j1')
  await studio.mesh('j1', { edit: 'flip', given: {} })
  assert.equal(r.saves.length, 0)
  const ensure = studio.engine.ensurePage
  studio.engine.ensurePage = async () => ((deaf = false), ensure())
  const long = studio.mesh('j1', { edit: 'remesh', given: { size: 1, edgesDeg: 30 } })
  while (!cut) await tick()
  assert.equal(r.saves.length, 1, 'saved before a long one begins')
  studio.stop('j1')
  cut()
  await assert.rejects(long, (e) => e.code === 'lost' && /did not answer Stop/.test(e.message) && /as it was before this step/.test(e.message) && e.state.mesh.edits.length === 1)
  assert.equal(studio.view('j1').state.mesh.edits.length, 1, 'the session goes on')
  assert.ok(r.names().includes('engine.stop'))
})

test('an edit of the mesh stopped with strokes before it not saved yet: the engine is waited for, and none is lost', async () => {
  let cut = null
  let free = null
  const m = meshed({ answer: (name) => {
    if (name === 'mesh_smooth') return new Promise((_, no) => (cut = () => no(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))))
    // Deaf until what it works out is done.
    return cut && !free?.done ? new Promise((yes) => (free ??= { go: () => ((free.done = true), yes(null)) })) : null
  } })
  const r = rig({ ...m, limits: { stepMs: 20, later: () => null } })
  const { studio } = r
  await studio.open('j1')
  await studio.shape('j1')
  await studio.mesh('j1', { edit: 'flip', given: {} })
  const stroke = studio.mesh('j1', { edit: 'smooth', given: { size: 6, limit: 1, keepEdges: true } })
  const ended = assert.rejects(stroke, code('stopped'))
  while (!cut) await tick()
  studio.stop('j1')
  cut()
  await new Promise((yes) => setTimeout(yes, 80))
  assert.ok(!r.names().includes('engine.stop'), 'not given up')
  assert.equal(r.saves.length, 0)
  free.go()
  await ended
  assert.equal(studio.view('j1').state.mesh.edits.length, 1)
})
