// SPDX-License-Identifier: AGPL-3.0-only
// The AI model's help with a cleanup (CLEANUP.md phase 4), with a model that
// answers from a script: the pictures it is shown, its labels set beside the
// rules' (agreed and sure applied, differences asked), words made into checked
// steps, a second look, the assistant within its limits, and the proposals
// kept as one undo.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { drawView, letterOf, picturesOf, sheetOf } from '../src/cloud/pictures.js'
import { askInWords, checkProposed, lookItems, prepareForAi, roughPatches, runAssistant, secondLook, stateLines, whichIsPart } from '../src/cloud/aiclean.js'
import { readState } from '../src/cloud/clean.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { readPng } from '../src/thumbnail.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff, union } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-aiclean-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A model that answers from a script: each turn, the next answer (a function of the request, or a fixed one). */
function scripted(answers, { vision = true } = {}) {
  const seen = []
  let n = 0
  return {
    vision,
    label: 'scripted',
    seen,
    async chat(req) {
      seen.push(req)
      const a = answers[Math.min(n++, answers.length - 1)]
      const r = typeof a === 'function' ? a(req) : a
      return { text: r.text ?? '', toolCalls: (r.calls ?? []).map((c, i) => ({ id: `c${n}-${i}`, name: c.name, args: c.args })), usage: { input: 1000, output: 100, cost: 0.01 } }
    },
  }
}
const call = (name, args = {}) => ({ calls: [{ name, args }] })

/** A cleanup of a plate standing on a table, a block standing apart from it and specks round it, read. */
let job = null
async function plateJob() {
  if (job) return job
  const dir = path.join(tmp, 'plate')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), rawCloud(union(diff(box([0, 0, 0], [50, 30, 6]), cyl('z', [15, 15, 0], 4, -1, 7)), box([62, 5, 0], [72, 15, 14])), { spacing: 0.6, seed: 2, table: 'table', specks: 4 }))
  await runClean({ dir, name: 'plate' }, { log: () => {}, stage: () => {} })
  job = { dir, prep: prepareForAi(dir) }
  return job
}

test('pictures: six views on a sheet, pieces lettered, a scale bar; a close-up alone', () => {
  const pts = []
  for (let x = 0; x <= 40; x += 0.5) for (let y = 0; y <= 20; y += 0.5) pts.push(x, y, 0)
  const cloud = { positions: Float32Array.from(pts), count: pts.length / 3 }
  const img = drawView(cloud, { view: 'top', width: 200, height: 150, labels: [{ text: 'A', at: [20, 10, 0] }], title: 'top' })
  assert.equal(img.data.length, 200 * 150 * 4)
  const dark = img.data.filter((v, i) => i % 4 === 0 && v < 60).length
  assert.ok(dark > 50, 'letters and the scale bar drawn')
  assert.equal(sheetOf([img, img, img, img], 2).width, 402)
  const pics = picturesOf(cloud, { focus: { min: [0, 0, -1], max: [10, 10, 1] } })
  assert.deepEqual(pics.map((p) => p.name), ['views', 'close'])
  const png = readPng(pics[0].png)
  assert.ok(png.width === 1204 && png.height === 602, `${png.width} × ${png.height}`)
  assert.deepEqual(picturesOf(cloud, { views: [], focus: { min: [0, 0, -1], max: [10, 10, 1] } }).map((p) => p.name), ['close'])
  assert.equal(letterOf(0), 'A')
  assert.equal(letterOf(27), 'AB')
})

test('a close-up shows what is in its box whole, whatever stands in front of it', () => {
  // A plate seen from above, and a second one over half of it, outside the box: it used to leave that half blank.
  const plate = []
  for (let x = 0; x <= 10; x += 0.25) for (let y = 0; y <= 10; y += 0.25) plate.push(x, y, 0)
  const over = []
  for (let x = 0; x <= 5; x += 0.25) for (let y = 0; y <= 10; y += 0.25) over.push(x, y, 8)
  const cloudOf = (pts) => ({ positions: Float32Array.from(pts), count: pts.length / 3 })
  const close = (pts) => picturesOf(cloudOf(pts), { views: [], spacing: 0.25, focus: { min: [0, 0, -1], max: [10, 10, 1] } })[0].png
  assert.deepEqual(close([...plate, ...over]), close(plate))
})

test('which is the part: agreed and sure applied as one step; a difference asked, with a picture', async () => {
  const { prep } = await plateJob()
  const p = prep.facts.pieces
  assert.ok(p.length >= 2, `pieces ${p.map((x) => x.kind)}`)
  assert.equal(p[0].kind, 'part')
  // The model agrees with the rules on every piece.
  const agree = scripted([call('label_pieces', { pieces: p.map((x) => ({ letter: x.letter, kind: x.kind === 'part' ? 'part' : x.kind === 'fixture' ? 'clamp' : 'loose', sure: 0.9, why: 'plain' })), tableIsTable: true })])
  let spent = 0
  const a = await whichIsPart({ llm: agree, prep, description: 'A flat plate with one hole', spend: (u) => (spent += u.cost) })
  assert.equal(spent, 0.01)
  // The pictures went to the model, the description and the table with them.
  const sent = agree.seen[0].messages[0].content
  assert.equal(sent.filter((c) => c.type === 'image').length, 1)
  assert.match(sent[0].text, /A flat plate with one hole/)
  assert.match(sent[0].text, /A: .* the rules say part/)
  assert.equal(a.steps[0].op, 'base')
  assert.ok(checkProposed(a.steps).refused.length === 0, JSON.stringify(checkProposed(a.steps).refused))
  // Each piece not the part: taken where the rules are sure too, else asked (when it is of some size), never both.
  const taken = JSON.stringify(a.steps.find((s) => s.op === 'delete') ?? {})
  for (const x of p.slice(1)) {
    const asked = a.ask.some((q) => q.letter === x.letter)
    const gone = taken.includes(JSON.stringify(x.at))
    assert.ok(!(asked && gone), x.letter)
    if (x.sure >= 0.5) assert.ok(gone, `${x.letter} (${x.kind} ${x.sure}) agreed and sure, not taken`)
    else if (x.count >= 0.01 * p[0].count) assert.ok(asked, `${x.letter} (${x.kind} ${x.sure}) not asked`)
  }
  // Sure on both sides: the block apart taken, with the plate left.
  const sure = await whichIsPart({ llm: agree, prep: { ...prep, facts: { ...prep.facts, pieces: p.map((x) => (x.kind === 'fixture' ? { ...x, sure: 0.8 } : x)) } } })
  const del = sure.steps.find((s) => s.op === 'delete')
  assert.ok(del && JSON.stringify(del).includes(JSON.stringify(p.find((x) => x.kind === 'fixture').at)), JSON.stringify(sure.steps))
  assert.ok(!JSON.stringify(del).includes(JSON.stringify(p[0].at)))
  // The model calls the fixture part: asked, not taken.
  const fixture = p.find((x) => x.kind === 'fixture')
  assert.ok(fixture, `the block apart: ${p.map((x) => x.kind)}`)
  {
    const differ = scripted([call('label_pieces', { pieces: p.map((x) => ({ letter: x.letter, kind: x === fixture || x.kind === 'part' ? 'part' : 'loose', sure: 0.9 })), tableIsTable: true })])
    const b = await whichIsPart({ llm: differ, prep, description: '' })
    assert.ok(b.ask.some((q) => q.letter === fixture.letter && q.picture), JSON.stringify(b.ask.map((q) => q.letter)))
    assert.ok(!JSON.stringify(b.steps).includes(JSON.stringify(fixture.at)))
  }
  // A model that cannot see is sent no pictures.
  const blind = scripted([call('label_pieces', { pieces: [] })], { vision: false })
  await whichIsPart({ llm: blind, prep })
  assert.equal(blind.seen[0].messages[0].content.filter((c) => c.type === 'image').length, 0)
})

test('ask in words: the steps proposed checked, those that do not check refused', async () => {
  const { dir, prep } = await plateJob()
  const llm = scripted([
    call('propose_steps', {
      steps: [
        { op: 'delete', params: { selection: { kind: 'box', min: [40, -5, -1], max: [70, 40, 10] } }, note: 'the clamp on the right' },
        { op: 'melt', params: {} },
        { list: 'mesh', op: 'fillHoles', params: { holes: [1] } },
      ],
      answer: 'Takes the clamp on the right.',
    }),
  ])
  const r = await askInWords({ llm, prep, state: readState(dir), text: 'take off the clamp on the right' })
  assert.deepEqual(r.steps.map((s) => [s.list, s.op]), [['cloud', 'delete'], ['mesh', 'fillHoles']])
  assert.equal(r.steps[0].params.note, 'the clamp on the right')
  assert.equal(r.refused.length, 1)
  assert.match(r.refused[0].why, /Not an operation/)
  assert.match(llm.seen[0].system, /markers: sizes/)
  assert.match(llm.seen[0].messages[0].content[0].text, /take off the clamp on the right/)
})

test('a second look: an open hole and its close-up; the answer a suggestion with its step', async () => {
  const { dir } = await plateJob()
  const state = { ...readState(dir), mesh: { current: { holes: { list: [{ number: 1, across: 8, perimeter: 25, centre: [15, 15, 6], fill: false }, { number: 2, across: 3, perimeter: 9, centre: [40, 10, 6], fill: true }] } } } }
  const look = lookItems(dir, state)
  const holes = look.items.filter((i) => i.what === 'hole')
  assert.equal(holes.length, 1)
  assert.equal(look.images.length, look.items.length)
  const n = look.items.indexOf(holes[0]) + 1
  const llm = scripted([call('judge', { items: [{ n, is: 'open', sure: 0.9, why: 'a drilled hole' }] })])
  const r = await secondLook({ llm, look })
  const h = r.items.find((i) => i.what === 'hole')
  assert.equal(h.is, 'open')
  assert.equal(h.step, null)
  // How far round it goes, for the page to show the place before its step can be done (K81).
  assert.deepEqual([h.at, h.reach], [[15, 15, 6], 4])
  const fill = await secondLook({ llm: scripted([call('judge', { items: [{ n, is: 'fill', sure: 0.8 }] })]), look })
  assert.deepEqual(fill.items.find((i) => i.what === 'hole').step, { list: 'mesh', op: 'fillHoles', params: { holes: [1], patch: 'tangent' } })
})

test('smooth and noisy patches (K36): a rough patch on a flat face found, the edges not; noise smoothed there only', async () => {
  const clean = rawCloud(diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9)), { spacing: 0.4, seed: 7, table: null, noise: 0.01 })
  assert.deepEqual(roughPatches(clean), [], 'edges and the bore are lines, not patches')
  // A patch 12 mm across on the top face, its points scattered ±0.2 mm.
  const P = Float32Array.from(clean.positions)
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5
  for (let i = 0; i < clean.count; i++) if (Math.abs(P[3 * i + 2] - 8) < 0.05 && Math.hypot(P[3 * i] - 45, P[3 * i + 1] - 20) < 6) P[3 * i + 2] += 0.4 * rnd()
  const rough = roughPatches({ ...clean, positions: P })
  assert.equal(rough.length, 1, JSON.stringify(rough))
  assert.ok(Math.hypot(rough[0].at[0] - 45, rough[0].at[1] - 20) < 2 && rough[0].radius > 3 && rough[0].radius < 9, JSON.stringify(rough[0]))
  const look = { items: [{ what: 'rough', at: rough[0].at, radius: rough[0].radius, half: 8 }], images: [] }
  const r = await secondLook({ llm: scripted([call('judge', { items: [{ n: 1, is: 'noise', sure: 0.8, why: 'a speckle the scanner left' }] })], { vision: false }), look })
  assert.deepEqual(r.items[0].step.params.selection, { kind: 'sphere', centre: rough[0].at, radius: rough[0].radius })
  assert.deepEqual(checkProposed([r.items[0].step]).refused, [], 'a step the list takes')
  const keep = await secondLook({ llm: scripted([call('judge', { items: [{ n: 1, is: 'texture', sure: 0.7 }] })], { vision: false }), look })
  assert.equal(keep.items[0].step, null)
})

test('the assistant: looks, applies, finishes; stopped by its turns or its spend', async () => {
  const did = []
  const on = {
    state: async () => 'No steps yet.',
    render: async () => ({ text: 'A: part', images: [Buffer.from([1, 2, 3])] }),
    apply: async (s) => {
      did.push(s)
      return 'Added s1: 120 points taken.'
    },
    undo: async () => 'Undone.',
  }
  const llm = scripted([call('cleanup_state'), call('cleanup_render'), call('cleanup_apply', { op: 'strays', params: { strength: 'light' }, note: 'specks' }), call('cleanup_finish', { summary: 'Took the specks.' })])
  const r = await runAssistant({ llm, ask: 'tidy it', on, maxTurns: 10 })
  assert.equal(r.summary, 'Took the specks.')
  assert.equal(r.turns, 4)
  assert.equal(r.changes, 1)
  assert.deepEqual(did, [{ list: 'cloud', op: 'strays', params: { strength: 'light', note: 'specks' } }])
  // The render's picture went back to it, as a picture.
  assert.ok(llm.seen[3].messages.some((m) => m.role === 'tool' && m.images?.length === 1))
  const loop = scripted([call('cleanup_state')])
  assert.equal((await runAssistant({ llm: loop, on, maxTurns: 3 })).stoppedBy, 'turns')
  assert.equal((await runAssistant({ llm: scripted([call('cleanup_state')]), on, maxTurns: 10, maxCost: 0.025 })).stoppedBy, 'spend')
})

test('a job: the AI help off by its switch; proposals kept together as one undo, by the AI model', async () => {
  const { dir } = await plateJob()
  const settings = { pipeline: { useLlm: true, cleanAi: true }, llm: { provider: 'openrouter', model: 'x', vision: true } }
  const jobs = {
    get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }),
    dirOf: () => dir,
    log: () => {},
    settings: { get: () => settings, keyFor: () => 'k', baseUrlFor: () => 'https://openrouter.ai/api/v1' },
  }
  const clean = new CleanJobs(jobs)
  assert.equal(clean.aiStatus().on, true)
  assert.equal(clean.aiStatus().local, false)
  settings.pipeline.cleanAi = false
  assert.deepEqual(clean.aiStatus(), { on: false, why: 'switch' })
  await assert.rejects(clean.aiPieces('j'), /switched off for cleanups/)
  settings.pipeline.useLlm = false
  assert.equal(clean.aiStatus().why, 'off')
  const before = readState(dir).steps.length
  const v = await clean.aiApply('j', [
    { op: 'strays', params: { strength: 'light' } },
    { op: 'delete', params: { selection: { kind: 'box', min: [60, -9, -9], max: [99, 99, 99] } } },
    { op: 'nope', params: {} },
  ])
  assert.equal(v.steps.length, before + 2)
  assert.ok(v.steps.slice(-2).every((s) => s.by === 'ai'))
  assert.equal(v.refused.length, 1)
  const u = await clean.undo('j')
  assert.equal(u.steps.length, before)
})

test('names kept out of what the model reads: the scans as scan 0, scan 1 (AUDIT-2026-11-30 C4)', () => {
  const state = { scans: [{ k: 0, name: 'acme-bracket-rev3.ply', count: 10 }, { k: 1, name: 'acme-bracket-back.ply', count: 20 }], steps: [], current: null }
  assert.match(stateLines(state).join('\n'), /acme-bracket-rev3\.ply/)
  const hidden = stateLines(state, { hideNames: true }).join('\n')
  assert.doesNotMatch(hidden, /acme/)
  assert.match(hidden, /0: scan 0, 10 points; 1: scan 1, 20 points/)
})
