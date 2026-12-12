// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What was sent to the AI model (AUDIT F9): the part's file names kept out of everything the model reads when
// asked, put back in the files it names, and the record of a run read back in order with its sizes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { nameHider, runAgent } from '../src/agent.js'
import { readTranscript, callLabel } from '../src/transcript.js'

/** A part whose name and files say whose it is: what must never reach the model when names are hidden. */
function secretJob() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-sent-'))
  const dir = path.join(root, 'AcmeAerospace-Jobs', '20261117-acme')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'AcmeTurbineBracket_v7.stl'), 'solid x\nendsolid x\n')
  fs.writeFileSync(path.join(dir, 'input', 'AcmeTurbineBracket_v7.closed.ply'), 'ply\n')
  fs.writeFileSync(path.join(dir, 'input', 'Customer-Underside.obj'), 'v 0 0 0\n')
  return { root, job: { id: '20261117-acme', dir, name: 'AcmeTurbineBracket_v7.stl' } }
}
const SECRETS = ['AcmeTurbineBracket', 'Customer-Underside', 'AcmeAerospace', 'acmeturbinebracket']

/** An engine that answers with the part's real names and folder, as Banana Scan's own answers do. */
function namingEngine(dir) {
  const calls = []
  const tools = new Map(['session_state', 'bananascan_read', 'view_render', 'reverse_body_review'].map((n) => [n, { name: n, description: `${n}.`, inputSchema: { type: 'object' } }]))
  return {
    calls,
    tools,
    hasTool: (n) => tools.has(n),
    async call(name, args) {
      calls.push({ name, args })
      if (name === 'session_state') {
        const json = { scan: { file: 'AcmeTurbineBracket_v7.stl', path: path.join(dir, 'input', 'AcmeTurbineBracket_v7.stl'), name: 'ACMETURBINEBRACKET_V7' }, pieces: ['Customer-Underside.obj'], work: path.join(dir, 'input', 'banana-scan-work') }
        return { text: JSON.stringify(json), json, images: [] }
      }
      if (name === 'bananascan_read') return { text: `Read ${args.path}: from AcmeTurbineBracket_v7.closed.ply`, json: null, images: [] }
      if (name === 'view_render') return { text: '{"ok":true}', json: { ok: true }, images: [{ mime: 'image/png', data: 'iVBORw0KGgoAAAA=' }, { mime: 'image/png', data: 'iVBORw0KGgoBBBB=' }, { mime: 'image/png', data: 'iVBORw0KGgoCCCC=' }, { mime: 'image/png', data: 'iVBORw0KGgoDDDD=' }] }
      return { text: 'Refused: AcmeTurbineBracket_v7 has no such thing', json: null, images: [] }
    },
  }
}

function recordingLlm(turns) {
  const requests = []
  let i = 0
  return {
    label: 'fake-cloud',
    vision: true,
    requests,
    async chat(req) {
      // Everything that would go over the wire: the system prompt, the tools, the whole history.
      requests.push(JSON.stringify({ system: req.system, tools: req.tools, messages: req.messages }))
      const t = turns[Math.min(i++, turns.length - 1)]
      return { text: t.text ?? '', toolCalls: t.calls ?? [], usage: { input: 100, output: 20, cost: 0.01 } }
    },
  }
}

const TURNS = [
  { text: 'Reading the session.', calls: [{ id: 'a', name: 'banana', args: { tool: 'session_state', arguments: {} } }] },
  // The model names the files as it was told them: the neutral names, which must find the real files.
  { calls: [{ id: 'b', name: 'banana', args: { tool: 'bananascan_read', arguments: { path: '<job>/input/part.stl' } } }, { id: 'c', name: 'banana', args: { tool: 'view_render', arguments: {} } }] },
  { calls: [{ id: 'd', name: 'banana', args: { tool: 'reverse_body_review', arguments: {} } }] },
  { calls: [{ id: 'e', name: 'finish', args: { status: 'met', summary: 'done' } }] },
]
const context = (dir) => `Part: AcmeTurbineBracket_v7.stl\nScan file: AcmeTurbineBracket_v7.stl (opened)\nPieces: Customer-Underside.obj\nFolder: ${dir}\nThe user's description: the AcmeTurbineBracket_v7 from line 4.`

test('hidden names: no file name, folder or part name reaches the model, in the opening, the answers or the record', async () => {
  const { root, job } = secretJob()
  try {
    const engine = namingEngine(job.dir)
    const llm = recordingLlm(TURNS)
    const r = await runAgent({ engine, llm, job, context: context(job.dir), maxSteps: 20, hideNames: true })
    assert.equal(r.finish.status, 'met')
    assert.ok(llm.requests.length >= 4)
    const wire = llm.requests.join('\n')
    for (const s of SECRETS) assert.ok(!wire.toLowerCase().includes(s.toLowerCase()), `"${s}" was sent to the model`)
    assert.ok(!wire.includes(job.dir) && !wire.includes(job.dir.replace(/\\/g, '\\\\')), 'the job folder was sent')
    assert.ok(!wire.includes(os.homedir().replace(/\\/g, '\\\\')), 'the home folder was sent')
    // What it read instead: neutral names, the extension kept, and the folders as <job> and ~.
    assert.match(wire, /Part: part\.stl/)
    assert.match(wire, /part-2\.obj/)
    assert.match(wire, /part\.closed\.ply/)
    assert.match(wire, /<job>/)
    // The neutral name the model sent came back to the engine as the real file.
    const read = engine.calls.find((c) => c.name === 'bananascan_read')
    assert.equal(read.args.path, path.join(path.resolve(job.dir), 'input', 'AcmeTurbineBracket_v7.stl'))
    // The record holds what was sent, so it too is free of the names, and says names were hidden.
    const raw = fs.readFileSync(path.join(job.dir, 'agent', 'transcript.jsonl'), 'utf8')
    for (const s of SECRETS) assert.ok(!raw.toLowerCase().includes(s.toLowerCase()), `"${s}" is in the record`)
    const tr = readTranscript(job.dir)
    assert.equal(tr.runs.length, 1)
    assert.equal(tr.runs[0].start.hiddenNames, true)
    assert.equal(tr.totals.hiddenNames, true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('names as they are when not asked to hide them: the same run sends the real names, and says so', async () => {
  const { root, job } = secretJob()
  try {
    const llm = recordingLlm(TURNS)
    await runAgent({ engine: namingEngine(job.dir), llm, job, context: context(job.dir), maxSteps: 20 })
    assert.match(llm.requests.join('\n'), /AcmeTurbineBracket_v7/)
    assert.equal(readTranscript(job.dir).runs[0].start.hiddenNames, false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the record of a run, read back: in order, with sizes, the pictures sent and not, the notes', async () => {
  const { root, job } = secretJob()
  try {
    const llm = recordingLlm(TURNS)
    await runAgent({ engine: namingEngine(job.dir), llm, job, context: context(job.dir), maxSteps: 20, primer: false })
    const tr = readTranscript(job.dir)
    const items = tr.runs[0].items
    const kinds = items.map((i) => i.kind)
    assert.deepEqual(kinds.slice(0, 4), ['system', 'opening', 'request', 'reply'])
    assert.ok(items[0].chars > 1000, 'the system prompt is recorded whole')
    assert.equal(items[1].text, context(job.dir))
    // Each request's size: the system prompt and the history, growing.
    const reqs = items.filter((i) => i.kind === 'request')
    assert.equal(reqs.length, 4)
    assert.ok(reqs[1].chars > reqs[0].chars)
    // A tool answer: its whole size; the pictures: four returned, three sent (a cloud model's three a turn), each named.
    const result = items.find((i) => i.kind === 'result' && i.tool === 'session_state')
    assert.equal(result.chars, result.text.length)
    const pics = items.find((i) => i.kind === 'pictures').pictures
    assert.equal(pics.length, 4)
    assert.equal(pics.filter((p) => p.sent).length, 3)
    for (const p of pics) assert.ok(fs.existsSync(path.join(job.dir, 'agent', p.file)), p.file)
    assert.equal(tr.totals.requests, 4)
    assert.equal(tr.totals.pictures, 3)
    assert.equal(tr.totals.picturesKept, 1)
    assert.ok(tr.totals.sentChars > items[0].chars + items[1].chars)
    assert.equal(tr.totals.requestChars, reqs.reduce((n, r) => n + r.chars, 0))
    assert.equal(tr.partial, false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a record from before the viewer is shown for what it has, and said to be partial; a broken line is passed over', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-sent-old-'))
  try {
    fs.mkdirSync(path.join(dir, 'agent'))
    const lines = [
      { t: '2026-11-01T10:00:00Z', assistant: 'Reading.', toolCalls: [{ id: 'a', name: 'banana_batch', args: { calls: [{ tool: 'scan_qa' }, { tool: 'guide_read' }] } }], usage: { input: 5, output: 1 } },
      { t: '2026-11-01T10:00:01Z', tool: 'banana_batch', args: { calls: [{ tool: 'scan_qa' }] }, ms: 12, isError: false, result: 'y'.repeat(4000), images: 0 },
      { t: '2026-11-01T10:00:02Z', fallback: { from: 'a', to: 'b', reason: 'down', turn: 2 } },
    ]
    fs.writeFileSync(path.join(dir, 'agent', 'transcript.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n{"t":"2026-11-01T10:0`)
    const tr = readTranscript(dir)
    assert.equal(tr.partial, true)
    assert.equal(tr.runs.length, 1)
    assert.equal(tr.runs[0].start, null)
    assert.deepEqual(tr.runs[0].items.map((i) => i.kind), ['reply', 'result', 'fallback'])
    assert.equal(tr.runs[0].items[0].calls[0].label, 'batch(scan_qa, guide_read)')
    assert.equal(tr.runs[0].items[1].atLeast, true, 'an old answer kept at 4000 characters may have been longer')
    assert.equal(tr.totals.requestKnown, false)
    assert.deepEqual(readTranscript(path.join(dir, 'none')), { runs: [], totals: readTranscript(path.join(dir, 'none')).totals, partial: false, cut: false, found: false })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a very long record: its last part read, said cut', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-sent-long-'))
  try {
    fs.mkdirSync(path.join(dir, 'agent'))
    const line = (i) => JSON.stringify({ t: 't', user: `note ${i} ${'z'.repeat(200)}` })
    fs.writeFileSync(path.join(dir, 'agent', 'transcript.jsonl'), Array.from({ length: 200 }, (_, i) => line(i)).join('\n') + '\n')
    const tr = readTranscript(dir, { maxBytes: 5000 })
    assert.equal(tr.cut, true)
    const notes = tr.runs[0].items
    assert.ok(notes.length > 5 && notes.length < 30)
    assert.match(notes.at(-1).text, /^note 199 /)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('nameHider: names bounded as words, any case, folders in every form; short names and the neutral words left', () => {
  const dir = path.join(os.tmpdir(), 'scanlocal-hider', 'job-1')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  try {
    for (const f of ['Widget_A.stl', 'ab.ply', 'part.obj']) fs.writeFileSync(path.join(dir, 'input', f), '')
    const h = nameHider({ dir, name: 'Widget_A.stl' }, path.join(os.tmpdir(), 'home-of-someone'))
    assert.equal(h.hide('Widget_A.stl and WIDGET_A, not Widget_AB or MyWidget_A'), 'part.stl and part, not Widget_AB or MyWidget_A')
    assert.equal(h.hide(`at ${dir}${path.sep}input`), `at <job>${path.sep}input`)
    assert.equal(h.hide(JSON.stringify({ p: path.join(dir, 'out') })), JSON.stringify({ p: '<job>' + (path.sep === '\\' ? '\\out' : '/out') }))
    assert.equal(h.hide(`${dir.replace(/\\/g, '/')}/x`), '<job>/x')
    assert.equal(h.hide(path.join(os.tmpdir(), 'home-of-someone', 'Desktop')), path.join('~', 'Desktop'))
    assert.equal(h.hide('ab and part'), 'ab and part', 'a two-letter name would replace parts of words; "part" is already neutral')
    // Put back only in files and folders the model names.
    assert.deepEqual(h.reveal({ path: '<job>/input/part.stl', note: 'part.stl', calls: [{ arguments: { file: 'part.closed.ply' } }] }), { path: `${path.resolve(dir)}/input/Widget_A.stl`, note: 'part.stl', calls: [{ arguments: { file: 'Widget_A.closed.ply' } }] })
    assert.equal(callLabel('banana', { tool: 'scan_qa' }), 'scan_qa')
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true })
  }
})
