// SPDX-License-Identifier: AGPL-3.0-only
// What the one click was unsure of, answered (CLEANUP.md K81): each finding's
// answers are tried before they are offered; an answer is a step added or the
// step it doubts taken back, one undo; it stands while the list has what it
// did, a reload and a run again of the same scans too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { addStep, changeStep, importScans, readState, redo, removeStep, replay, undo, writeState } from '../src/cloud/clean.js'
import { withAnswers } from '../src/cloud/findanswers.js'
import { answer, answerIn, findingsOf, foundPoints, openFindings, viewOf } from '../src/cloud/findings.js'
import { selfCheck } from '../src/cloud/selfcheck.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { BUILT_IN } from '../src/cloud/cleanpresets.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'
import { answerText, askText, settledText } from '../public/clean/unsure.js'

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
const standard = { ...BUILT_IN.find((p) => p.id === 'standard'), mesh: false }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'findings-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

function job(name, cloud) {
  const dir = path.join(tmp, name)
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  const file = path.join(dir, 'input', 'scan.ply')
  writeCloudPly(file, cloud, { withNormals: true })
  return { dir, file }
}
/** Clouds as one. */
function joined(...clouds) {
  const cat = (k, Type) => (clouds.every((c) => c[k]) ? Type.from(clouds.flatMap((c) => Array.from(c[k].subarray(0, c.count * 3)))) : undefined)
  return { positions: cat('positions', Float32Array), normals: cat('normals', Float32Array), colors: cat('colors', Uint8Array), count: clouds.reduce((n, c) => n + c.count, 0) }
}
const raw = (shape, seed, table = null) => rawCloud(shape, { spacing: 0.5, seed, table })
/** How many of the result's points lie in a box. */
async function inBox(dir, min, max) {
  const { readCloud } = await import('../src/cloud/store.js')
  const { resultFile } = await import('../src/cloud/clean.js')
  const c = readCloud(resultFile(dir))
  let n = 0
  for (let i = 0; i < c.count; i++) if ([0, 1, 2].every((a) => c.positions[3 * i + a] >= min[a] && c.positions[3 * i + a] <= max[a])) n++
  return n
}
/** A state with steps, played and checked, as the one click leaves it. */
function checked(name, cloud, steps) {
  const { dir, file } = job(name, cloud)
  let state = { ...readState(dir), scans: importScans(dir, [file]) }
  for (const s of steps) state = addStep(state, { ...s, by: 'app' }).state
  state = { ...state, undo: [] }
  state.current = replay(dir, state)
  writeState(dir, state)
  const r = selfCheck(dir, state)
  state.preset = { name: 'Standard', played: true, partKept: r.partKept, tried: r.tried, unsure: r.unsure }
  writeState(dir, state)
  return { dir, state, r }
}

test('a piece kept beside the part: taken away by a step, one undo, still answered after a run again', async () => {
  const { dir } = job('apart', joined(raw(plate, 32, 'table'), raw(box([63, 5, 0], [75, 35, 10]), 33)))
  const run = () => runClean({ dir, name: 'apart', cleanPreset: standard }, { log: () => {}, stage: () => {} })
  await run()
  const st = readState(dir)
  const [f] = openFindings(st)
  assert.equal(f.why, 'apart')
  assert.deepEqual([f.answers, f.answered, f.tool], [['keep', 'take'], null, null])
  assert.match(f.id, /^apart-[0-9a-f]{8}$/)
  const block = [[62, 4, 1], [76, 36, 11]]
  const there = await inBox(dir, ...block)
  assert.ok(there > 500, `${there} points of the block`)
  // Its points are kept for the view to light.
  const lit = foundPoints(dir)
  let own = 0
  for (let i = 0; i < lit.count; i++) if (lit.scan[i] === f.lit) own += lit.positions[3 * i] > 62 ? 1 : -1000
  assert.ok(own > 300 && own <= 3000, `${own} points lit`)

  const after = await answerIn(dir, f.id, 'take', { ply: path.join(dir, 'out', 'apart_clean.ply') })
  assert.equal(after.find((x) => x.id === f.id).answered, 'take')
  assert.equal(await inBox(dir, ...block), 0)
  let now = readState(dir)
  assert.equal(now.steps.length, st.steps.length + 1)
  assert.deepEqual([now.steps.at(-1).op, now.steps.at(-1).by], ['delete', 'person'])
  assert.ok(now.current.count > 0.95 * (st.current.count - there), 'the part is whole')
  assert.equal(openFindings(now).length, openFindings(st).length - 1)
  // A run again of the same scans keeps the answer, as a reload does.
  await run()
  now = readState(dir)
  assert.equal(findingsOf(now).find((x) => x.id === f.id).answered, 'take')
  // One undo and it is open again; redo answers it.
  const back = undo(now)
  assert.equal(findingsOf(back).find((x) => x.id === f.id).answered, null)
  assert.equal(back.steps.length, st.steps.length)
  assert.equal(findingsOf(redo(back)).find((x) => x.id === f.id).answered, 'take')
  // Its step deleted by hand, it is asked again.
  assert.equal(findingsOf(removeStep(now, now.steps.at(-1).id)).find((x) => x.id === f.id).answered, null)
  // The same scan cleaned afresh has the same finding by the same name.
  const { dir: again } = job('apart2', joined(raw(plate, 32, 'table'), raw(box([63, 5, 0], [75, 35, 10]), 33)))
  await runClean({ dir: again, name: 'apart', cleanPreset: standard }, { log: () => {}, stage: () => {} })
  assert.deepEqual(findingsOf(readState(again)).map((x) => x.id), findingsOf(st).map((x) => x.id))
  // The report says what was answered.
  assert.match(reportHtml(reportOf(now, { name: 'apart' }), { lang: 'en' }), /a piece apart from the part kept, [\d.]+ % of its size: <b>taken away<\/b>/)
})

test('kept as it is: no step, still one undo; answered the other way after, the first answer is taken back', async () => {
  const { dir, state } = checked('keep', joined(raw(plate, 32), raw(box([63, 5, 0], [75, 35, 10]), 33)), [])
  const f = openFindings(state).find((x) => ['apart', 'against'].includes(x.why))
  assert.ok(f, JSON.stringify(state.preset.unsure.map((u) => u.why)))
  const kept = answer(state, f.id, 'keep')
  assert.deepEqual([kept.steps.length, kept.undo.length, findingsOf(kept).find((x) => x.id === f.id).answered], [0, 1, 'keep'])
  const taken = answer(kept, f.id, 'take')
  assert.deepEqual([taken.steps.length, taken.undo.length, findingsOf(taken).find((x) => x.id === f.id).answered], [1, 2, 'take'])
  const asked = answer(taken, f.id, null)
  assert.deepEqual([asked.steps.length, findingsOf(asked).find((x) => x.id === f.id).answered], [0, null])
  assert.throws(() => answer(state, 'apart-00000000', 'keep'), { status: 404 })
  assert.throws(() => answer(state, f.id, 'maybe'), { status: 400 })
  assert.equal(viewOf(state).findings.length, state.preset.unsure.length)
  assert.equal(readState(dir).preset.unsure.length, state.preset.unsure.length)
})

test('a piece taken: put back by telling the isolation to keep it, the specks it took still gone', () => {
  // A block a third of the plate's size, 30 mm off, named for isolation to take; and a small speck of a piece.
  const cloud = joined(raw(plate, 51), raw(box([95, 0, 0], [125, 30, 10]), 52), raw(box([0, 80, 0], [4, 84, 3]), 53))
  const { dir, state } = checked('taken', cloud, [{ op: 'isolate', params: { rate: 15, keep: [[0, 0, 4]], remove: [[110, 15, 10]] } }])
  const f = openFindings(state).find((x) => x.why === 'taken')
  assert.ok(f, JSON.stringify(state.preset.unsure))
  assert.deepEqual(f.answers, ['keep', 'take'])
  const next = answer(state, f.id, 'keep')
  assert.equal(next.steps.length, 1)
  assert.equal(next.steps[0].params.keep.length, 2)
  assert.ok(next.steps[0].enabled)
  const r = replay(dir, next)
  assert.ok(r.bounds.max[0] > 120, 'the block is back')
  assert.ok(r.bounds.max[1] < 45, 'the speck is not')
  assert.equal(findingsOf(next).find((x) => x.id === f.id).answered, 'keep')
  assert.equal(findingsOf(answer(next, f.id, 'take')).find((x) => x.id === f.id).answered, 'take')
  assert.deepEqual(answer(next, f.id, 'take').steps[0].params, state.steps[0].params)
  // The step's numbers changed by hand so that it goes again: asked again.
  assert.equal(findingsOf(changeStep(next, next.steps[0].id, { params: state.steps[0].params })).find((x) => x.id === f.id).answered, null)
  // The step switched off by hand and its own answer given after: the step is put on again.
  const cut = { ...state, preset: { ...state.preset, unsure: [{ ...state.preset.unsure.find((u) => u.id === f.id), do: { keep: { as: 'change', step: state.steps[0].id, enabled: false, params: state.steps[0].params, was: { enabled: true, params: state.steps[0].params } }, take: { as: 'is' } } }] } }
  const off = changeStep(cut, state.steps[0].id, { enabled: false })
  assert.equal(findingsOf(off)[0].answered, 'keep')
  const on = answer(off, f.id, 'take')
  assert.deepEqual([on.steps[0].enabled, findingsOf(on)[0].answered], [true, 'take'])
})

test('part of the part lost: the step that took it switched off; not offered where that brings back much else', () => {
  const corner = { kind: 'box', min: [-1, -1, -1], max: [15, 41, 9] }
  // An app's step the check has no gentler way for but off, kept as it was: the check itself puts it off, so the
  // answers are looked at on a state whose loss is the person's word: strays cannot do it here, a keep of a box can.
  const { r } = checked('lost', raw(plate, 31), [{ op: 'delete', params: { selection: corner } }])
  assert.equal(r.unsure.filter((u) => u.why === 'lost').length, 0, 'the check mends this one itself')
  // The table's step cut the part's foot with it: its step off would bring the table back.
  const { state } = checked('foot', raw(plate, 31, 'table'), [{ op: 'base', params: { above: 5 } }])
  const f = findingsOf(state).find((x) => x.why === 'lost')
  if (f) {
    assert.deepEqual(f.answers, ['take'], JSON.stringify(state.preset))
    assert.deepEqual(f.tool, { name: 'step', step: state.steps[0].id })
  } else assert.ok(state.preset.tried.length, 'mended or said')
})

test('two pieces of a size: the other one is the part, by one answer', () => {
  const { dir, state } = checked('which', joined(raw(plate, 61), raw(box([100, 0, 0], [158, 40, 8]), 62)), [{ op: 'isolate', params: { rate: 15 } }])
  const f = findingsOf(state).find((x) => x.why === 'which')
  assert.ok(f, JSON.stringify(state.preset.unsure))
  assert.deepEqual(f.answers, ['keep', 'take'])
  const first = f.at[0] < 80
  const next = answer(state, f.id, 'take')
  const b = replay(dir, next).bounds
  assert.ok(first ? b.min[0] > 90 : b.max[0] < 70, JSON.stringify(b))
  assert.equal(findingsOf(next).find((x) => x.id === f.id).answered, 'take')
})

test('a delete that would take another piece along is not offered: the page selects it instead', () => {
  const dir = path.join(tmp, 'spares')
  fs.mkdirSync(path.join(dir, 'clean'), { recursive: true })
  // The part along X at y 0; two pieces, at y 10 and y 20.
  const n = 400
  const positions = Float32Array.from({ length: 9 * n }, (_, i) => (i % 3 === 0 ? 0.1 * (Math.floor(i / 3) % n) : i % 3 === 1 ? 10 * Math.floor(i / (3 * n)) : 0))
  const cloud = { count: 3 * n, positions }
  const labels = Int32Array.from({ length: 3 * n }, (_, i) => Math.floor(i / n))
  const box = (y0, y1) => ({ selection: { kind: 'box', min: [-1, y0, -1], max: [41, y1, 1] } })
  const ask = (sels) => withAnswers(dir, [{ u: { why: 'against', share: 1, at: [20, 10, 0] }, at: [20, 10, 0], own: () => Uint8Array.from(labels, (k) => (k === 1 ? 1 : 0)), sels }], { before: cloud, result: cloud, after: cloud, left: { labels }, partCount: n, steps: [], play: (c) => c, keptShare: () => 1 })[0]
  const both = ask([box(5, 25)])
  assert.deepEqual([Object.keys(both.do), both.tool.name], [['keep'], 'select'])
  assert.deepEqual(Object.keys(ask([box(-5, 15)]).do), ['keep'], 'nor one that takes the part')
  const one = ask([box(5, 25), box(5, 15)])
  assert.deepEqual([Object.keys(one.do), one.do.take.params.selection.max[1], one.tool], [['keep', 'take'], 15, undefined])
})

test('a scan left out: left so, or brought back and placed; nothing of an older cleanup is offered that was not worked out', () => {
  const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const drop = { id: 'aa', op: 'delete', enabled: true, params: { selection: { kind: 'scan', scan: 1, invert: false } } }
  const state = { scans: [{ k: 0, name: 'a.ply', pose }, { k: 1, name: 'b.ply', pose }], steps: [drop], undo: [], redo: [], mesh: { steps: [] }, preset: { played: true, unsure: [{ why: 'unplaced', name: 'b.ply', scan: 1, at: null, pose }, { why: 'against', share: 0.2, at: [1, 2, 3] }] } }
  const [left, against] = findingsOf(state)
  assert.deepEqual([left.answers, left.answered, left.tool], [['take'], null, { name: 'align', scan: 1, step: 'aa' }])
  assert.throws(() => answer(state, left.id, 'keep'), { status: 409 })
  assert.equal(findingsOf(answer(state, left.id, 'take'))[0].answered, 'take')
  const back = { ...state, steps: [{ ...drop, enabled: false }] }
  assert.equal(findingsOf(back)[0].answered, null, 'back, but not placed yet')
  assert.equal(findingsOf({ ...back, scans: [state.scans[0], { ...state.scans[1], pose: [...pose.slice(0, 12), 5, 0, 0, 1] }] })[0].answered, 'keep')
  assert.deepEqual([against.answers, against.id], [['keep'], findingsOf(state)[1].id])
  // The points moved since: their places are not said.
  assert.equal(findingsOf({ ...state, steps: [drop, { id: 'bb', op: 'place', enabled: true, params: {} }] })[1].at, null)
  assert.deepEqual(findingsOf({ ...state, preset: null }), [])
})

test('answered through the cleanup jobs: the view, the log, the list played', async () => {
  const { dir, state } = checked('jobs', joined(raw(plate, 32), raw(box([63, 5, 0], [75, 35, 10]), 33)), [])
  const lines = []
  const cleaning = new CleanJobs({ get: () => ({ id: 'j', name: 'jobs', purpose: 'clean', status: 'done' }), dirOf: () => dir, log: (_, l) => lines.push(l), pictured: () => {} })
  const f = cleaning.findings('j').find((x) => ['apart', 'against'].includes(x.why))
  const v = await cleaning.answer('j', f.id, 'take')
  assert.ok(v.current.count < state.current.count)
  assert.equal(v.findings.find((x) => x.id === f.id).answered, 'take')
  assert.ok(lines.some((l) => /^Answered: a piece .*: taken away$/.test(l)), lines.join('\n'))
  assert.ok(cleaning.findings('j', { points: true }).count > 0)
  const u = await cleaning.undo('j')
  assert.equal(u.findings.find((x) => x.id === f.id).answered, null)
  assert.equal(u.current.count, state.current.count)
  await assert.rejects(cleaning.answer('j', 'nothing', 'take'), { status: 404 })
  // Taken away by a selection of one's own, no answer given: settled all the same, open again with the undo.
  const by = await cleaning.addStep('j', { op: 'delete', params: { selection: { kind: 'box', min: [61, 0, -5], max: [80, 40, 15] } } })
  assert.equal(by.findings.find((x) => x.id === f.id).answered, 'take')
  assert.equal(by.standing, undefined, 'the state’s own, not the page’s')
  assert.equal((await cleaning.undo('j')).findings.find((x) => x.id === f.id).answered, null)
  // Half of it is not settled.
  const half = await cleaning.addStep('j', { op: 'delete', params: { selection: { kind: 'box', min: [61, 0, -5], max: [80, 20, 15] } } })
  assert.equal(half.findings.find((x) => x.id === f.id).answered, null)
})

test('each finding in words: asked, answered, settled', () => {
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
  for (const why of ['lost', 'which', 'taken', 'against', 'clamp', 'apart', 'unplaced']) {
    const u = { why, share: 0.123, name: 'b.ply' }
    assert.ok(/[.?]$/.test(askText(u, t)) && !askText(u, t).includes('undefined'), askText(u, t))
    assert.notEqual(settledText(u, 'keep', t), settledText(u, 'take', t))
    if (why !== 'unplaced') assert.notEqual(answerText(u, 'keep', t), answerText(u, 'take', t))
  }
  assert.equal(answerText({ why: 'against' }, 'take', t), 'Take it away')
  assert.equal(answerText({ why: 'clamp' }, 'keep', t), 'Put it back')
})
