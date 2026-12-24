// SPDX-License-Identifier: AGPL-3.0-only
// Edits not yet sent, kept beside the part (STUDIO.md W54): the file (src/unsent.js), its route, and what the page
// makes of a kept state (public/unsent.js).
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { changesIn, holdsSketch, partKey, takenUp, toKeep } from '../public/unsent.js'
import { dropOldUnsent, keepUnsent, unsentOf, UNSENT_FILE } from '../src/unsent.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-unsent-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { startService } = await import('../src/service.js')

const V1 = '2026-12-23T10:00:00.000Z'
const V2 = '2026-12-23T11:00:00.000Z'
const stand = (dir, finished) => fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ finished }))
let n = 0
function part(finished = V1) {
  const dir = path.join(tmp, `part${++n}`)
  fs.mkdirSync(dir)
  if (finished) stand(dir, finished)
  return dir
}
const typed = (v) => toKeep({ numbers: { 'feature//2': v } })
const file = (dir) => path.join(dir, UNSENT_FILE)

test('kept, read and taken away: nothing unsent leaves no file', () => {
  const dir = part()
  keepUnsent(dir, { slot: 'a', finished: V1, state: null })
  assert.equal(fs.existsSync(file(dir)), false)
  keepUnsent(dir, { slot: 'a', finished: V1, state: typed('5') })
  keepUnsent(dir, { slot: 'a', finished: V1, state: typed('6') }, { now: new Date('2026-12-23T12:00:00Z') })
  assert.deepEqual(unsentOf(dir), { finished: V1, kept: [{ slot: 'a', at: '2026-12-23T12:00:00.000Z', state: typed('6') }] })
  keepUnsent(dir, { slot: 'a', finished: V1, state: null })
  assert.equal(fs.existsSync(file(dir)), false)
})

test('two windows on one part never write over each other; one taken up goes with the same writing', () => {
  const dir = part()
  keepUnsent(dir, { slot: 'a', finished: V1, state: typed('5') }, { now: new Date('2026-12-23T12:00:00Z') })
  keepUnsent(dir, { slot: 'b', finished: V1, state: typed('7') }, { now: new Date('2026-12-23T12:01:00Z') })
  assert.deepEqual(unsentOf(dir).kept.map((k) => k.slot), ['b', 'a'])
  keepUnsent(dir, { slot: 'c', finished: V1, state: typed('5'), instead: 'a' }, { now: new Date('2026-12-23T12:02:00Z') })
  assert.deepEqual(unsentOf(dir).kept.map((k) => k.slot), ['c', 'b'])
  for (const slot of ['d', 'e', 'f', 'g']) keepUnsent(dir, { slot, finished: V1, state: typed('1') })
  assert.deepEqual(JSON.parse(fs.readFileSync(file(dir), 'utf8')).kept.map((k) => k.slot), ['c', 'd', 'e', 'f', 'g'], 'the oldest goes past five')
})

test('a change that could not be made leaves the part the same one, its edits in their fields', () => {
  const as = (finished, made) => partKey({ id: 'a', finished }, made && { finished: made })
  assert.equal(as(V2, V1), as(V1, V1), 'a run that ended with nothing made')
  assert.notEqual(as(V2, V2), as(V1, V1), 'made anew')
  assert.equal(as(V1), `a/${V1}`, 'a result that does not say')
})

test('they belong to the part as it stood: not given for another version, back with it, gone once a part is made anew', () => {
  const dir = part()
  keepUnsent(dir, { slot: 'a', finished: V1, state: typed('5') })
  // A try, or a change that failed: the part as it was, its edits too.
  dropOldUnsent(dir)
  assert.equal(unsentOf(dir).kept.length, 1)
  stand(dir, V2)
  assert.deepEqual(unsentOf(dir), { finished: V2, kept: [] })
  assert.throws(() => keepUnsent(dir, { slot: 'a', finished: V1, state: typed('5') }), { code: 'changed' })
  stand(dir, V1)
  assert.equal(unsentOf(dir).kept.length, 1)
  stand(dir, V2)
  dropOldUnsent(dir)
  assert.equal(fs.existsSync(file(dir)), false)
  assert.throws(() => keepUnsent(part(null), { slot: 'a', finished: null, state: typed('5') }), { code: 'changed' })
})

test('a damaged file is left out and said, never thrown; the next writing mends it', () => {
  const dir = part()
  const good = { slot: 'a', finished: V1, at: V2, state: typed('5') }
  for (const [text, left] of [['{"kept": [', 0], ['null', 0], ['{"kept": 5}', 0], [JSON.stringify({ kept: [good, { ...good, slot: 'b', state: { numbers: 5 } }, null] }), 1]]) {
    fs.writeFileSync(file(dir), text)
    const said = []
    assert.equal(unsentOf(dir, { log: (m) => said.push(m) }).kept.length, left, text)
    assert.match(said.join(), /damaged/)
    dropOldUnsent(dir)
  }
  fs.writeFileSync(file(dir), 'x')
  keepUnsent(dir, { slot: 'a', finished: V1, state: typed('5') })
  assert.equal(unsentOf(dir).kept.length, 1)
})

test('what is no state is refused', () => {
  const dir = part()
  const s = typed('5')
  for (const state of [5, [], {}, { ...s, numbers: { x: 5 } }, { ...s, sketches: [[1]] }, { ...s, drawn: [{}] }, { ...s, editor: { ops: [] } }, { ...s, faces: null }]) assert.throws(() => keepUnsent(dir, { slot: 'a', finished: V1, state }), /cannot be kept/)
  assert.throws(() => keepUnsent(dir, { slot: '../a', finished: V1, state: s }), /slot/)
})

test('the route: written, given, refused for a part changed since', async (t) => {
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  t.after(() => svc.close())
  const base = svc.url.replace(/\/$/, '')
  const ask = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, body: await r.json() }
  }
  const { id } = (await ask('POST', '/api/jobs', { name: 'a.stl' })).body
  const url = `/api/jobs/${id}/unsent`
  assert.deepEqual((await ask('GET', url)).body, { finished: null, kept: [] })
  stand(path.join(tmp, 'jobs', id), V1)
  assert.equal((await ask('PUT', url, { slot: 'a', finished: V1, state: typed('5') })).status, 200)
  assert.deepEqual((await ask('GET', url)).body.kept[0].state, typed('5'))
  const no = await ask('PUT', url, { slot: 'a', finished: V2, state: typed('5') })
  assert.deepEqual([no.status, no.body.code], [409, 'changed'])
  assert.equal((await ask('PUT', url, { slot: 'a', finished: V1, state: 5 })).status, 400)
  assert.equal((await ask('GET', '/api/jobs/nope/unsent')).status, 404)
})

// ---- The page's part ---------------------------------------------------------

const TREE = {
  parameters: [{ id: 1, name: 'wall' }],
  features: [
    { id: 10, name: 'Outline', kind: 'sketch', status: 'ok', dimensions: [{ id: 4, editable: true }, { id: 5, editable: false }] },
    { id: 11, name: 'Block', kind: 'extrude', status: 'ok', value: 20, editable: true },
    { id: 12, name: 'Hole', kind: 'hole', status: 'ok' },
  ],
}
const NONE = { numbers: {}, asked: {}, sketches: [], drawn: [], faces: [] }
const op = (k) => ({ remove: { pieces: [k] } })
const drawnOne = (id, words) => ({ id, words, plane: { normal: [0, 0, 1], point: [0, 0, 5] }, ops: [op(1)], extrude: { op: 'join', depth: 5 } })

test('nothing unsent is nothing to keep: an emptied field, Live alone', () => {
  assert.equal(toKeep({ live: true, numbers: { 'feature//11': ' ' } }), null)
  assert.equal(toKeep({ editor: { sketch: 10, about: null, ops: [] } }).editor.sketch, 10, 'every step taken back is a change to keep')
  assert.deepEqual(toKeep({ numbers: { 'feature//11': '21' }, names: { 'feature//11': 'Block depth', 12: 'Hole' } }).names, { 'feature//11': 'Block depth' })
})

test('taken up on the same part, all is as it was, through the file’s JSON', () => {
  const was = { numbers: { 'feature//11': '21', 'parameter//1': '2*3', 'dimension/10/4': '7' }, asked: { 12: 'suppressed', roll: 11 }, sketches: [[10, [op(1), op(2)]]], drawn: [drawnOne(1, 'New')], faces: [{ type: 'faces', op: 'delete' }] }
  const kept = JSON.parse(JSON.stringify(toKeep({ ...was, editor: { sketch: 10, about: null, ops: [op(1), op(2), op(3)] }, live: true })))
  const { state, editor, left } = takenUp(kept, NONE, TREE)
  assert.deepEqual(state, was)
  assert.deepEqual(editor.ops, [op(1), op(2), op(3)])
  assert.deepEqual(left, [])
  assert.equal(changesIn(kept), 8)
  assert.deepEqual([holdsSketch(kept, 10), holdsSketch(kept, 11)], [true, false])
})

test('what the part has no place for is left out by name; none rolled back is a change every part has', () => {
  const kept = toKeep({
    numbers: { 'feature//99': '3', 'dimension/10/5': '3', 'feature//11': '21' },
    asked: { 98: 'deleted', 12: 'suppressed', roll: null },
    sketches: [[97, [op(1)]], [11, [op(1)]]],
    editor: { sketch: 97, about: null, ops: [op(1)] },
    names: { 'feature//99': 'Rib depth', 98: 'Slot', 97: 'Old sketch', 'dimension/10/5': 'Outline radius' },
  })
  const { state, editor, left } = takenUp(kept, NONE, TREE)
  assert.deepEqual(state, { ...NONE, numbers: { 'feature//11': '21' }, asked: { 12: 'suppressed', roll: null } })
  assert.equal(editor, null)
  assert.deepEqual(left, ['Rib depth', 'Outline radius', 'Slot', 'Old sketch', '11'])
})

test('changes made before the answer stay, and new sketches keep apart, the one in the editor with its own', () => {
  const kept = toKeep({ numbers: { 'feature//11': '21', 'parameter//1': '4' }, sketches: [[10, [op(1)]]], drawn: [drawnOne(1, 'Kept')], faces: [{ a: 1 }], editor: { sketch: null, about: drawnOne(1, 'Kept'), ops: [op(1), op(2)] } })
  const now = { ...NONE, numbers: { 'feature//11': '30' }, sketches: [[10, [op(9)]]], drawn: [drawnOne(1, 'Mine')], faces: [{ b: 1 }] }
  const { state, editor } = takenUp(kept, now, TREE)
  assert.deepEqual(state.numbers, { 'feature//11': '30', 'parameter//1': '4' })
  assert.deepEqual(state.sketches, [[10, [op(9)]]])
  assert.deepEqual(state.drawn.map((x) => [x.id, x.words]), [[2, 'Kept'], [1, 'Mine']])
  assert.equal(editor.about.id, 2)
  assert.deepEqual(state.faces, [{ a: 1 }, { b: 1 }])
})

after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }))
