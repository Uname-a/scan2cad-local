// SPDX-License-Identifier: AGPL-3.0-only
// Several parts at once and the app's keys (ROADMAP C7): the STEPs under names of their own, the results as a CSV, what
// the service refuses, and which key is which.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cell } from '../src/csv.js'
import { copySteps, ownName, partsCsv, partsOf, stepOf, stepsOf } from '../src/partsout.js'
import { SHORTCUTS, shortcutOf, stepTo } from '../public/keys.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-parts-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'svc')
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** Parts on disk, as a store keeps them: { id: { name, status, outputs, result } }. */
function store(parts) {
  const dir = fs.mkdtempSync(path.join(tmp, 'jobs-'))
  const jobs = new Map()
  for (const [id, p] of Object.entries(parts)) {
    const out = path.join(dir, id, 'out')
    fs.mkdirSync(out, { recursive: true })
    for (const f of p.outputs ?? []) fs.writeFileSync(path.join(out, f), `${id}:${f}`)
    if (p.file) fs.writeFileSync(path.join(dir, id, 'result.json'), JSON.stringify(p.file))
    jobs.set(id, { id, status: 'done', ...p })
  }
  return { get: (id) => jobs.get(id) ?? null, dirOf: (id) => path.join(dir, id) }
}

test('a part’s STEP: the part itself, not the whole beside a piece, and not while it is built', () => {
  assert.equal(stepOf({ status: 'done', outputs: ['a_whole.step', 'a.step', 'a.stl'] }), 'a.step')
  assert.equal(stepOf({ status: 'done', outputs: ['a_whole.step'] }), 'a_whole.step')
  assert.equal(stepOf({ status: 'done', outputs: ['a.stl'] }), null)
  assert.equal(stepOf({ status: 'done', outputs: ['..\\a.step', '../b.step'] }), null)
  for (const status of ['running', 'queued']) assert.equal(stepOf({ status, outputs: ['a.step'] }), null)
  assert.equal(stepOf({ status: 'failed' }), null)
})

test('the STEPs saved in a folder: each under a name of its own, over nothing that is there', () => {
  const jobs = store({ a: { outputs: ['plate.step'] }, b: { outputs: ['Plate.step'] }, c: { outputs: ['plate.step'] }, d: { outputs: ['x.stl'] }, e: { outputs: ['gone.step'] } })
  fs.rmSync(path.join(jobs.dirOf('e'), 'out', 'gone.step'))
  const to = fs.mkdtempSync(path.join(tmp, 'to-'))
  fs.writeFileSync(path.join(to, 'plate (2).step'), 'mine')
  const r = copySteps(jobs, partsOf(jobs, ['a', 'b', 'c', 'd', 'e', 'a', 'nobody', '../a', 7]), to)
  assert.deepEqual(r.saved, ['plate.step', 'Plate (3).step', 'plate (4).step'])
  assert.deepEqual(r.without, ['d', 'e'])
  assert.equal(fs.readFileSync(path.join(to, 'plate (2).step'), 'utf8'), 'mine')
  assert.equal(fs.readFileSync(path.join(to, 'plate.step'), 'utf8'), 'a:plate.step')
  // Again: beside the first, nothing written over.
  assert.deepEqual(copySteps(jobs, partsOf(jobs, ['a']), to).saved, ['plate (5).step'])
  assert.equal(ownName('noext', new Set(['noext'])), 'noext (2)')
  assert.throws(() => partsOf(jobs, 'a'), /Name the parts/)
  assert.throws(() => partsOf(jobs, Array(2001).fill('a')), /2000 at most/)
  assert.deepEqual(stepsOf(jobs, []), { files: [], without: [] })
})

test('the results as a CSV: figures, cost and time, the model; text a spreadsheet would run stays text', () => {
  const built = (route, extra = {}) => ({ route, started: '2026-11-23T10:00:00Z', finished: '2026-11-23T10:06:30Z', tolerance: { T: 0.1 }, review: { withinT: 98.4, rms: 0.034567 }, ...extra })
  const jobs = store({
    a: { name: 'Bracket, left', result: { withinT: 98.4, T: 0.1 }, file: built('profile') },
    b: { name: '=HYPERLINK("http://x")', result: { withinT: 98.4, T: 0.1 }, file: built('agent', { agent: { model: 'openai/gpt-6.1-sol', usage: { cost: 1.23456, costKnown: true } } }) },
    c: { name: 'untold', result: { withinT: 98.4, T: 0.1 }, file: built('agent', { agent: { model: 'm', usage: { cost: 0, costKnown: false } } }) },
    d: { name: '部品', status: 'draft' },
    e: { name: 'changed', result: { withinT: 98.4, T: 0.1 }, file: built('profile', { finished: '2027-01-01T00:00:00Z', edits: [{ changes: ['x'] }] }) },
  })
  const text = partsCsv(jobs, partsOf(jobs, ['a', 'b', 'c', 'd']))
  assert.ok(text.startsWith('\ufeffName,Status,'))
  const lines = text.slice(1).split('\r\n')
  assert.equal(lines[1], '"Bracket, left",done,98.4,0.1,0.0346,0,6.5,built-in route,2026-11-23T10:06:30Z,a,,,,,,,,,,,')
  assert.equal(lines[2], '"\'=HYPERLINK(""http://x"")",done,98.4,0.1,0.0346,1.2346,6.5,openai/gpt-6.1-sol,2026-11-23T10:06:30Z,b,,,,,,,,,,,')
  assert.equal(lines[3].split(',')[5], '', 'a cost that was not told is not zero')
  assert.equal(lines[4], '部品,draft,,,,,,,,d,,,,,,,,,,,')
  assert.equal(lines[5], '')
  assert.match(partsCsv(jobs, partsOf(jobs, ['e'])).split('\r\n')[1], /^changed,done,98.4,0.1,0.0346,0,,built-in route,/, 'a change made later is not the run’s time')
  for (const [v, want] of [['-1', "'-1"], [-1, '-1'], ['+x', "'+x"], ['@x', "'@x"], ['\tx', "'\tx"], ['a\nb', '"a\nb"'], [NaN, ''], [null, '']]) assert.equal(cell(v), want)
})

test('a part’s own fields in the CSV, after the figures (STUDIO.md W53)', () => {
  const jobs = store({ a: { name: 'hub', description: 'Material: Steel. Process: cast. A pump hub', fields: { partNumber: '-12', revision: 'B', customer: 'Smith, Jones', project: 'Pumps', inspector: '=A1', note: 'two\nlines', material: 'Steel', process: 'cast' } } })
  const [head, line] = [partsCsv(jobs, partsOf(jobs, ['a'])).split('\r\n')].flatMap(([h, l]) => [h, l])
  assert.ok(head.endsWith(',Id,Part number,Revision,Customer,Material,Process,Description,Note,Project,Serial number,Inspector,Part temperature (°C)'))
  assert.ok(line.endsWith(`,a,'-12,B,"Smith, Jones",Steel,cast,A pump hub,"two\nlines",Pumps,,'=A1,`), line)
})

test('the service: the CSV and the STEPs as a zip, and what it refuses', async () => {
  const base = svc.url.replace(/\/$/, '')
  const post = (what, body) => fetch(`${base}/api/parts/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const job = svc.jobs.create({ name: 'p.stl' })
  const none = await post('steps', { ids: [job.id] })
  assert.equal(none.status, 404)
  fs.mkdirSync(path.join(svc.jobs.dirOf(job.id), 'out'), { recursive: true })
  fs.writeFileSync(path.join(svc.jobs.dirOf(job.id), 'out', 'p.step'), 'ISO-10303-21;')
  Object.assign(svc.jobs.get(job.id), { status: 'done', outputs: ['p.step'] })
  const other = svc.jobs.create({ name: 'q.stl' })
  const zip = await post('steps', { ids: [job.id, other.id] })
  assert.equal(zip.status, 200)
  assert.equal(zip.headers.get('x-parts-without'), '1')
  assert.ok(Buffer.from(await zip.arrayBuffer()).includes('ISO-10303-21;') || zip.headers.get('content-type') === 'application/zip')
  const csv = await post('csv', { ids: [job.id] })
  assert.match(csv.headers.get('content-disposition'), /Scan2CAD-parts\.csv/)
  assert.match(await csv.text(), /p\.stl,done/)
  for (const bad of [{}, { ids: 'x' }, { ids: Array(2001).fill('a') }]) assert.equal((await post('csv', bad)).status, 400)
  assert.equal((await fetch(`${base}/api/parts/csv`)).status, 404)
})

test('the keys: which is which, left to a field being typed in, to a dialog, and to the 3D view', () => {
  const k = (key, more = {}) => ({ key, ...more })
  assert.equal(shortcutOf(k('o', { ctrlKey: true })), 'open')
  assert.equal(shortcutOf(k('S', { metaKey: true })), 'save')
  assert.equal(shortcutOf(k(',', { ctrlKey: true }), { typing: true }), 'settings', 'with Ctrl, in a field too')
  assert.equal(shortcutOf(k('F1'), { typing: true }), 'guide')
  assert.equal(shortcutOf(k('/')), 'search')
  assert.equal(shortcutOf(k('/', { shiftKey: true })), 'search', 'Shift + 7')
  assert.equal(shortcutOf(k('/'), { typing: true }), null)
  // In the list alone: the arrows are the 3D view's elsewhere, and Delete deletes nothing unseen.
  for (const [key, want] of [['ArrowUp', 'up'], ['ArrowDown', 'down'], ['Home', 'first'], ['End', 'last'], ['Delete', 'delete']]) {
    assert.equal(shortcutOf(k(key), { list: true }), want)
    assert.equal(shortcutOf(k(key)), null)
    assert.equal(shortcutOf(k(key), { list: true, typing: true }), null)
    assert.equal(shortcutOf(k(key, { altKey: true }), { list: true }), null)
  }
  for (const e of [k('o', { ctrlKey: true, altKey: true }), k('s', { ctrlKey: true, shiftKey: true }), k('x'), k('a', { ctrlKey: true }), k('o')]) assert.equal(shortcutOf(e), null)
  assert.equal(shortcutOf(k('F1'), { dialog: true }), null)
  assert.equal(shortcutOf(k('k', { ctrlKey: true }), { typing: true }), 'palette')
  assert.equal(shortcutOf(k('z', { metaKey: true })), 'undo')
  assert.equal(shortcutOf(k('z', { ctrlKey: true }), { typing: true }), null, 'a field has its own undo')
  assert.equal(shortcutOf(k('y', { ctrlKey: true })), 'redo')
  assert.equal(shortcutOf(k('y', { ctrlKey: true }), { typing: true }), null)
  assert.equal(shortcutOf(k('z', { ctrlKey: true }), { typing: true, text: false }), 'undo', 'a list to pick from has none')
  assert.equal(shortcutOf(k('z', { ctrlKey: true }), { dialog: true }), null)
  assert.equal(shortcutOf(k('Z', { ctrlKey: true, shiftKey: true })), null)
  assert.equal(SHORTCUTS.length, 11)
  assert.equal(stepTo(['a', 'b', 'c'], 'a', 'down'), 'b')
  assert.equal(stepTo(['a', 'b', 'c'], 'a', 'up'), null)
  assert.equal(stepTo(['a', 'b', 'c'], 'c', 'down'), null)
  assert.equal(stepTo(['a', 'b', 'c'], 'gone', 'down'), 'a')
  assert.equal(stepTo(['a', 'b', 'c'], 'a', 'last'), 'c')
  assert.equal(stepTo([], 'a', 'first'), null)
})

test('the desktop app: the menu’s keys are shown and left to the page, and the page’s request names parts, never paths', () => {
  const main = fs.readFileSync(new URL('../../desktop/main.cjs', import.meta.url), 'utf8')
  assert.match(main, /accelerator, registerAccelerator: false/)
  assert.match(main, /handle\('save-steps', async \(event, ids\) => \{\s+if \(!svc \|\| !Array\.isArray\(ids\) \|\| !ids\.every\(isJobId\)\) return null/)
})
