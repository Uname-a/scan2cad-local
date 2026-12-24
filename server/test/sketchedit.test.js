// SPDX-License-Identifier: AGPL-3.0-only
// A sketch changed piece by piece (ROADMAP C4): its steps checked, played with
// the features above held back, kept as the part's edit (sketchedit.js,
// model.js), and solved step by step in the live session (live.js) — a shorter
// list an undo, a refused step left out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LiveTry } from '../src/live.js'
import { applyEdits, planEdits } from '../src/model.js'
import { checkOps, opsWords, openingCut, playOps, followed, scanCut, sheetOf, vanished } from '../src/sketchedit.js'
import { inTime, settledIn } from '../src/steplimit.js'

const TREE = {
  features: [
    { id: 3, name: 'Outline', kind: 'sketch', status: 'ok', dimensions: [{ id: 9, label: 'length of line 1', value: 50, unit: 'mm', editable: true }] },
    { id: 4, name: 'Body', kind: 'extrude', status: 'ok', value: 5, label: 'depth', editable: true },
  ],
  parameters: [],
}
const MOVE = { set: { 1: { a: [0, 0], b: [10, 0] } } }
const CIRCLE = { add: { entities: [{ kind: 'circle', c: [1, 2], r: 3 }] } }

test('steps are checked: what they may hold, every number a number', () => {
  assert.deepEqual(checkOps([MOVE, CIRCLE, { trim: [{ piece: 1, at: [0, 1] }] }, { remove: { pieces: [2], constraints: [7] } }]).length, 4)
  assert.deepEqual(checkOps([]), [])
  const bad = [
    [{}, /changes nothing/],
    [{ plane: 'XY' }, /not a change/],
    [{ set: { 1: { a: [NaN, 0] } } }, /number/],
    [{ set: {} }, /set names/],
    [{ add: { fit: { chains: 'all' } } }, /names a stretch/],
    [{ add: { fit: { within: { min: [0, 0], max: [1, 1] }, timeLimit: 9 } } }, /names a stretch/],
    [{ add: { project: [] } }, /cannot be added/],
    [{ add: { entities: [{ kind: 'line', a: [0, 0], b: [1, 0], source: { body: 1 } }] } }, /a line, an arc/],
    [{ add: { constraints: [{ kind: 'glue' }] } }, /relation/],
    [{ remove: { pieces: ['1'] } }, /remove names/],
    [{ trim: [{ piece: 1 }] }, /trim names/],
    ['set', /changes nothing/],
  ]
  for (const [op, why] of bad) assert.throws(() => checkOps([op]), why, JSON.stringify(op))
  assert.throws(() => checkOps('x'), /list of steps/)
  assert.throws(() => checkOps(Array(301).fill(MOVE)), /at most 300/)
})

test('what the steps come to is said in words', () => {
  assert.equal(opsWords([MOVE, { set: { 1: { a: [1, 1] }, 2: { b: [0, 0] } } }, CIRCLE]), '2 pieces moved, 1 drawn')
  // A dimension given another number: one set, none let go.
  assert.equal(opsWords([{ remove: { constraints: [9] }, add: { constraints: [{ id: 9, kind: 'length', entity: 1, value: 4 }] } }]), '1 relation or dimension set')
  assert.equal(opsWords([{ remove: { pieces: [1, 2], constraints: [5] }, trim: [{ piece: 3, at: [0, 0] }] }]), '2 pieces taken out, 1 trimmed, 1 relation let go')
})

test('played with the bar under the sketch, and the bar always brought back to where it was', async () => {
  const calls = []
  await playOps(async (tool, args) => (calls.push([tool, args]), { json: {} }), 3, [MOVE, CIRCLE])
  assert.deepEqual(calls.map(([t, a]) => (t === 'reverse_feature_rollback' ? a.after ?? a.to : Object.keys(a).find((k) => ['set', 'add', 'detail'].includes(k)))), ['detail', 3, 'set', 'add', null])
  // A part saved rolled back is left so.
  const bars = []
  await playOps(async (tool, args) => (tool === 'reverse_feature_rollback' && bars.push(args.after ?? args.to), { json: tool === 'reverse_feature_list' ? { rollback: { at: 4, of: 9 } } : {} }), 3, [MOVE])
  assert.deepEqual(bars, [3, 4])
  const said = []
  await assert.rejects(
    playOps(async (tool, args) => {
      if (tool !== 'reverse_feature_list') said.push(tool === 'reverse_feature_rollback' ? args.to === null ? 'down' : 'up' : 'step')
      if (tool === 'reverse_sketch_edit') throw new Error('the relations contradict each other')
      return { json: {} }
    }, 3, [MOVE]),
    /contradict/,
  )
  assert.deepEqual(said, ['up', 'step', 'down'])
})

test('an edit of the part: one list of steps a sketch, not with its dimensions too', async () => {
  const plan = planEdits(TREE, [{ type: 'feature', id: 4, value: 6 }, { type: 'sketch', sketch: 3, ops: [MOVE] }])
  assert.deepEqual(plan.sheets, [{ id: 3, name: 'Outline', ops: [MOVE] }])
  const refused = [
    [[{ type: 'sketch', sketch: 4, ops: [MOVE] }], /No sketch 4/],
    [[{ type: 'sketch', sketch: 3, ops: [] }], /nothing changed/],
    [[{ type: 'sketch', sketch: 3, ops: [{ add: { fit: {} } }] }], /Outline: Step 1/],
    [[{ type: 'sketch', sketch: 3, ops: [MOVE] }, { type: 'sketch', sketch: 3, ops: [CIRCLE] }], /changed twice/],
    [[{ type: 'sketch', sketch: 3, ops: [MOVE] }, { type: 'dimension', sketch: 3, id: 9, value: 40 }], /not in both/],
  ]
  for (const [edits, why] of refused) assert.throws(() => planEdits(TREE, edits), why)
  const calls = []
  const done = await applyEdits(async (tool) => (calls.push(tool), { json: {} }), planEdits(TREE, [{ type: 'sketch', sketch: 3, ops: [MOVE, CIRCLE] }]))
  assert.deepEqual(done, ['Outline: 1 piece moved, 1 drawn'])
  assert.deepEqual(calls, ['reverse_feature_list', 'reverse_feature_rollback', 'reverse_sketch_edit', 'reverse_sketch_edit', 'reverse_feature_rollback'])
  await assert.rejects(applyEdits(async (tool) => { if (tool === 'reverse_sketch_edit') throw new Error('no piece 1') ; return { json: {} } }, planEdits(TREE, [{ type: 'sketch', sketch: 3, ops: [MOVE] }])), /Outline: no piece 1/)
})

test('a sheet: the pieces without their scan points, what is fitted, what is loose', () => {
  const s = sheetOf(
    { id: 3, name: 'Outline', fitted: { 1: 80 }, regions: [{}, {}], sketch: { entities: [{ id: 1, kind: 'line', a: [0.123456, 0], b: [1, 0], points: [[0, 0]], scatter: 0.01 }, { id: 2, kind: 'circle', c: [0, 0], r: 1 }], constraints: [{ id: 5, kind: 'length', entity: 1, value: 1 }] } },
    { open: [{ at: [0, 0] }], solve: { underConstrained: [2] }, set: { short: [{}] }, moved: { count: 1 } },
  )
  assert.deepEqual(s.pieces, [{ id: 1, kind: 'line', a: [0.1235, 0], b: [1, 0], fitted: 80 }, { id: 2, kind: 'circle', c: [0, 0], r: 1 }])
  assert.deepEqual([s.regions, s.open, s.loose, s.short, s.relations.length], [2, 1, [2], 1, 1])
})

test('a piece with no size left is told', () => {
  const entities = [{ id: 1, kind: 'line', a: [0, 0], b: [0, 1e-5] }, { id: 2, kind: 'line', a: [0, 0], b: [1, 0] }, { id: 3, kind: 'circle', c: [0, 0], r: 0 }, { id: 4, kind: 'arc', c: [0, 0], r: 5, start: 0, sweep: 1e-9 }, { id: 5, kind: 'point', p: [0, 0] }]
  assert.deepEqual(vanished({ entities }), [1, 3, 4])
})

test('a cut is judged by how much of the sketch it follows, not by its length', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]].map((a, i, all) => ({ id: i + 1, kind: 'line', a, b: all[(i + 1) % 4] }))
  const outline = [{ closed: true, points: [[0, 0.1], [10, 0.1], [10, 10], [0, 10], [0, 0.1]] }]
  const scribble = [{ closed: false, points: Array.from({ length: 400 }, (_, i) => [3 + (i % 7) * 0.5, 3 + (i % 11) * 0.3]) }]
  assert.equal(followed(square, outline), 1)
  assert.equal(followed(square, scribble), 0)
  assert.equal(followed([...square, { id: 9, kind: 'circle', c: [5, 5], r: 1 }], outline), 20 / 28)
  assert.equal(followed([{ id: 1, kind: 'point', p: [0, 0] }], outline), 0)
})

test('the scan cut on the plane: the longest chains first, one without an outline left out', async () => {
  const asked = []
  const call = async (tool, args) => {
    if (tool === 'reverse_section_stack') return { json: { levels: [{ chains: [{ index: 0, closed: false, points: 5 }, { index: 1, closed: true, points: 90 }, { index: 2, closed: true, points: 40 }] }] } }
    asked.push([args.chain, args.plane.offset])
    if (args.chain === 2) throw new Error('too short')
    return { json: { shape: { points: [[0, 0], [1, args.chain]] } } }
  }
  assert.deepEqual(await scanCut(call, { kind: 'section', id: 1 }, 0.5), [{ closed: true, points: [[0, 0], [1, 1]] }, { closed: false, points: [[0, 0], [1, 0]] }])
  assert.deepEqual(asked, [[1, 0.5], [2, 0.5], [0, 0.5]])
})

test('a plane on a face of the part is asked for without the frame it came to, which the engine refuses', async () => {
  const planes = []
  const call = async (tool, args) => (planes.push(args.plane), tool === 'reverse_section_stack' ? { json: { levels: [{ chains: [{ index: 0, points: 4 }] }] } } : { json: { shape: { points: [[0, 0], [1, 0]] } } })
  const plane = { kind: 'bodyFace', body: 64, face: 3, frame: { origin: [0, 0, 0] } }
  assert.equal((await scanCut(call, plane, -0.3)).length, 1)
  assert.equal((await scanCut(call, plane)).length, 1)
  assert.deepEqual(planes, [{ kind: 'bodyFace', body: 64, face: 3 }, { kind: 'bodyFace', body: 64, face: 3, offset: -0.3 }, { kind: 'bodyFace', body: 64, face: 3 }, { kind: 'bodyFace', body: 64, face: 3 }])
})

test('a sketch in the surface of the scan opens over the cut a little off it, where that follows it too', async () => {
  const line = [{ id: 1, kind: 'line', a: [0, 0], b: [10, 0] }]
  const on = [{ closed: false, points: [[0, 0], [10, 0]] }]
  const opens = async (plane, { pieces = line, there = () => true, elements = [{ id: 26, source: { type: 'fitted' } }, { id: 27, source: { type: 'constructed' } }] } = {}) => {
    const asked = []
    const r = await openingCut(async (offset) => (asked.push(offset), { offset, chains: there(offset) ? on : [] }), plane, pieces, async () => elements)
    return [r.offset, asked]
  }
  assert.deepEqual(await opens({ kind: 'plane', id: 26 }), [0.3, [0.3]])
  // The material on the other side of it.
  assert.deepEqual(await opens({ kind: 'plane', id: 26 }, { there: (at) => at <= 0 }), [-0.3, [0.3, -0.3]])
  assert.deepEqual(await opens({ kind: 'bodyFace', body: 1, face: 2 }, { there: (at) => at <= 0 }), [-0.3, [0.3, -0.3]])
  // Off the surface, or on a plane that is none, the plane itself does.
  assert.deepEqual(await opens({ kind: 'plane', id: 26, offset: 2 }), [0, [0]])
  assert.deepEqual(await opens({ kind: 'plane', id: 27 }), [0, [0]])
  assert.deepEqual(await opens({ kind: 'world', axis: 'y' }), [0, [0]])
  // Nothing drawn yet: just under a face.
  assert.deepEqual(await opens({ kind: 'bodyFace', body: 1, face: 2 }, { pieces: [{ ...line[0], construction: true }] }), [-0.4, [-0.4]])
})

/** A session with a sketch, the engine standing in: its sketch is the list of steps played since the checkpoint. */
function rig({ lost = () => false, hang = () => false, stepMs } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-sketch-'))
  fs.mkdirSync(path.join(dir, 'out'))
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), 'x')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ tolerance: { T: 0.1 } }))
  const calls = []
  let steps = []
  let bar = null
  const marks = new Map()
  const call = async (tool, args = {}) => {
    calls.push(tool)
    if (hang(tool, args)) return new Promise(() => {})
    if (tool === 'history_checkpoint') {
      const id = `c${marks.size + 1}`
      marks.set(id, { steps: [...steps], bar })
      return { json: { checkpoint: id } }
    }
    if (tool === 'history_restore') {
      if (lost(args.checkpoint)) throw new Error('The history no longer holds it.')
      const m = marks.get(args.checkpoint)
      steps = [...m.steps]
      bar = m.bar
      return { json: {} }
    }
    if (tool === 'project_load') (steps = []), (bar = null)
    if (tool === 'reverse_feature_rollback') bar = args.after ?? null
    if (tool === 'reverse_sketch_edit') {
      assert.equal(bar, 3, 'a step is played with the features above held back')
      if (args.set?.[99]) throw new Error('not_found: Outline has no piece 99.')
      if (args.set?.[98]) return steps.push('nothing'), { json: {} }
      steps.push(args.set ? 'set' : 'add')
      return { json: { regions: [{}], solve: { underConstrained: [] } } }
    }
    if (tool === 'reverse_feature_list') return { json: { id: args.feature, kind: args.feature === 3 ? 'sketch' : 'extrude', name: 'Outline', plane: { kind: 'section', id: 1 }, sketch: { entities: args.feature === 3 && !steps.length ? [{ id: 1, kind: 'line', a: [0, 0], b: [1, 0] }] : steps.map((k, i) => (k === 'nothing' ? { id: i + 1, kind: 'circle', c: [0, 0], r: 0 } : { id: i + 1, kind: 'point', p: [i, 0] })), constraints: [] } } }
    if (tool === 'reverse_section_stack') return { json: { levels: [{ chains: args.offsets[0] === 0.3 ? [{ index: 0, closed: true, points: 9 }] : [] }] } }
    if (tool === 'reverse_section_outline') return { json: { shape: { points: [[0, 0], [1, 0]] } } }
    return { json: {} }
  }
  const live = new LiveTry({
    engine: { ensurePage: async () => {}, call, stop: async () => void calls.push('engine.stop') },
    ...(stepMs ? { stepMs } : {}),
    jobs: { get: () => ({ id: 'j1', name: 'Part', status: 'done' }), dirOf: () => dir },
    steps: { waitForBodies: async () => ({ bodies: [{ closed: true, solids: 1 }] }), readModel: async () => TREE, applyEdits: async () => [] },
  })
  return { live, calls, now: () => steps }
}

test('a sketch is changed step by step, a shorter list an undo, the scan cut where it meets some', async () => {
  const { live, calls, now } = rig()
  await live.start('j1')
  const a = await live.sketch('j1', { sketch: 3, ops: [], seq: 1, cut: { offset: null } })
  assert.deepEqual([a.applied, a.sheet.pieces.length, a.cut.offset, a.cut.chains.length], [0, 1, 0.3, 1])
  const b = await live.sketch('j1', { sketch: 3, ops: [MOVE, CIRCLE], seq: 2 })
  assert.deepEqual([b.applied, b.sheet.pieces.length, b.cut], [2, 2, undefined])
  // Undone: back to the checkpoint, nothing played again.
  calls.length = 0
  const c = await live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 3 })
  assert.equal(c.applied, 1)
  assert.deepEqual(now(), ['set'])
  assert.ok(!calls.includes('reverse_sketch_edit') && calls.filter((x) => x === 'history_restore').length === 1)
  // And another step from there.
  const d = await live.sketch('j1', { sketch: 3, ops: [MOVE, { ...CIRCLE, remove: { pieces: [1] } }], seq: 4 })
  assert.deepEqual([d.applied, now()], [2, ['set', 'add']])
})

test('a step the engine refuses is said and left out; the ones before it stand', async () => {
  const { live, now } = rig()
  await live.start('j1')
  const r = await live.sketch('j1', { sketch: 3, ops: [MOVE, { set: { 99: { a: [0, 0] } } }, CIRCLE], seq: 1 })
  assert.deepEqual([r.applied, r.refused.at, r.sheet.pieces.length], [1, 1, 1])
  assert.equal(r.refused.why, 'Outline has no piece 99.')
  // One that leaves a circle no size is taken back.
  const v = await live.sketch('j1', { sketch: 3, ops: [MOVE, { set: { 98: { r: 1 } } }], seq: 9 })
  assert.deepEqual([v.applied, now()], [1, ['set']])
  assert.match(v.refused.why, /piece 2 without any size/)
  await assert.rejects(live.sketch('j1', { sketch: 3, ops: [{ nonsense: 1 }], seq: 2 }), /not a change/)
  await assert.rejects(live.sketch('j1', { sketch: 4, ops: [], seq: 3 }), /no such sketch/)
  await assert.rejects(live.sketch('j2', { sketch: 3, ops: [], seq: 1 }), (e) => e.code === 'ended')
})

test('the latest list wins, and a history that no longer reaches a checkpoint is opened afresh', async () => {
  const { live, calls, now } = rig({ lost: (m) => m !== 'x' })
  await live.start('j1')
  const [a, b] = await Promise.all([live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 }), live.sketch('j1', { sketch: 3, ops: [MOVE, CIRCLE], seq: 2 })])
  assert.deepEqual([a.superseded, b.applied], [true, 2])
  calls.length = 0
  const c = await live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 3 })
  assert.deepEqual([c.applied, now()], [1, ['set']])
  assert.equal(calls.filter((x) => x === 'project_load').length, 1)
})

test('a try of the whole part ends the sheet, which is opened again with its steps', async () => {
  const { live, now } = rig()
  await live.start('j1')
  await live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 })
  await live.try('j1', [{ type: 'sketch', sketch: 3, ops: [MOVE] }], 1).catch(() => {})
  const again = await live.sketch('j1', { sketch: 3, ops: [MOVE, CIRCLE], seq: 2 })
  assert.deepEqual([again.applied, now()], [2, ['set', 'add']])
})

const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms).unref())])

test('a step the engine never answers is given up in its time, the engine closed, and the same steps can be made again', async () => {
  let frozen = true
  // Frozen, it answers nothing more; the engine closed, the next one does.
  const { live, calls, now } = rig({ stepMs: 60, hang: (tool) => frozen && tool === 'reverse_sketch_edit' })
  await live.start('j1')
  await live.sketch('j1', { sketch: 3, ops: [], seq: 1, cut: { offset: null } })
  const first = live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 2 })
  await new Promise((r) => setTimeout(r, 10))
  const behind = live.sketch('j1', { sketch: 3, ops: [MOVE, CIRCLE], seq: 3 })
  await within(assert.rejects(first, (e) => e.code === 'stuck' && /given up/.test(e.message)), 1000)
  await within(assert.rejects(behind, (e) => e.code === 'stuck'), 1000)
  assert.equal(live.state(), null)
  assert.equal(calls.filter((c) => c === 'engine.stop').length, 1)
  frozen = false
  calls.length = 0
  await within(live.start('j1'), 1000)
  const again = await within(live.sketch('j1', { sketch: 3, ops: [MOVE, CIRCLE], seq: 4 }), 1000)
  assert.deepEqual([again.applied, now()], [2, ['set', 'add']])
  assert.equal(calls.filter((c) => c === 'project_load').length, 1, 'opened afresh')
})

test('a page found frozen under a step ends the session as one given up does', async () => {
  let frozen = false
  const { live } = rig({ hang: (tool) => { if (frozen && tool === 'reverse_sketch_edit') throw Object.assign(new Error('page_lost: gone'), { code: 'page_lost', frozen: true }) } })
  await live.start('j1')
  frozen = true
  await assert.rejects(live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 }), (e) => e.code === 'stuck' && /^The engine stopped answering: this step was given up/.test(e.message))
  frozen = false
  await live.start('j1')
  assert.equal((await live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 })).applied, 1)
})

test('a session ends whatever it waits for, and the next one does not wait behind it', async () => {
  let frozen = true
  const { live } = rig({ hang: (tool) => frozen && tool === 'reverse_sketch_edit' })
  await live.start('j1')
  const step = live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 })
  await new Promise((r) => setTimeout(r, 20))
  const ended = assert.rejects(step, (e) => e.code === 'ended')
  assert.equal(await within(live.stop(), 1000), true)
  await ended
  frozen = false
  await within(live.start('j1'), 1000)
  assert.equal((await live.sketch('j1', { sketch: 3, ops: [MOVE], seq: 1 })).applied, 1)
})

test('a promise in its time: its answer, its refusal, given up, or cut short', async () => {
  const never = new Promise(() => {})
  assert.equal(await inTime(Promise.resolve(4), { ms: 1000 }), 4)
  await assert.rejects(inTime(Promise.reject(new Error('no')), { ms: 1000 }), /no/)
  await assert.rejects(inTime(never, { ms: 5 }), (e) => e.code === 'stuck')
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 5)
  await assert.rejects(inTime(never, { signal: ac.signal }), (e) => e.code === 'cancelled')
  await assert.rejects(inTime(never, { signal: ac.signal }), (e) => e.code === 'cancelled')
  assert.deepEqual([await settledIn(never, 5), await settledIn(Promise.reject(new Error('no')), 1000), await settledIn(Promise.resolve(), 1000)], [false, true, true])
})
