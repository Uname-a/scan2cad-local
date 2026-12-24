// SPDX-License-Identifier: AGPL-3.0-only
// The part's size with its name before the 3D view has its model (public/app/headsize.js): which the record gives,
// where it gives none, and the room held for the one to come.
import test from 'node:test'
import assert from 'node:assert/strict'

const el = { textContent: '', hidden: true, style: {}, getBoundingClientRect: () => ({ width: 7 * el.textContent.length }) }
globalThis.document ??= { querySelector: () => el }
const { forgetSize, headSize, readSize, recordSize } = await import('../public/app/headsize.js')

const files = [{ name: 'part.step' }, { name: 'part.stl' }, { name: 'part_inches.stl' }]
const job = { id: 'a', status: 'done' }
const stl = { file: 'part.stl', bounds: { min: [-1, 0, 2], max: [9, 5, 2.5] } }

test('the record’s size: the box of the STL the view loads', () => {
  assert.deepEqual(recordSize(job, { stl }, files), [10, 5, 0.5])
  assert.deepEqual(recordSize({ ...job, status: 'changed' }, { stl, exportFrame: 'run' }, files), [10, 5, 0.5])
})

test('a scan checked against a CAD part: the CAD part’s, from the start', () => {
  const inspect = { reference: 'cad.step', bounds: { min: [0, 0, 0], max: [35.7, 10.4, 18.4] } }
  assert.deepEqual(recordSize({ ...job, status: 'not_done' }, { inspect, bounds: { min: [0, 0, 0], max: [35.7, 11, 18.4] } }, []), [35.7, 10.4, 18.4])
  assert.equal(recordSize({ ...job, status: 'running' }, { inspect }, []), null)
  assert.equal(recordSize(job, { inspect: { reference: 'cad.step' } }, []), null, 'checked before its size was kept')
})

test('files in the scanner’s axes: the size in the run’s, or none where it was not kept', () => {
  assert.deepEqual(recordSize(job, { stl: { ...stl, runSize: [7, 8, 9] }, exportFrame: 'scan' }, files), [7, 8, 9])
  assert.equal(recordSize(job, { stl, exportFrame: 'scan' }, files), null)
})

test('none where the record is of something else than what is shown, or says nothing', () => {
  for (const status of ['draft', 'queued', 'running', 'waiting', 'byhand']) assert.equal(recordSize({ ...job, status }, { stl }, files), null, status)
  assert.equal(recordSize(job, { stl, broken: { files: { stl: 'whole.stl' } } }, files), null, 'a replacement piece')
  assert.equal(recordSize(job, { stl }, [{ name: 'other.stl' }]), null)
  assert.equal(recordSize(job, { stl }), null)
  for (const result of [null, undefined, {}, { stl: { manifold: true } }, { stl: { file: 'part.stl', bounds: null } }, { stl: { file: 'part.stl', bounds: { min: [0, 0], max: [1, 1] } } }]) assert.equal(recordSize(job, result, files), null)
})

test('the head: the record’s at once, the view’s over it, and a live update leaves it', () => {
  forgetSize()
  assert.equal(el.hidden, true)
  headSize(job, [10, 5, 0.5], true)
  const said = el.textContent
  assert.ok(said && !el.hidden && !el.style.minWidth)
  readSize([11, 5, 0.5])
  const read = el.textContent
  assert.notEqual(read, said)
  headSize(job, [10, 5, 0.5], true)
  assert.equal(el.textContent, read, 'nothing new in the record')
  headSize(job, [12, 5, 0.5], true)
  assert.notEqual(el.textContent, read, 'a new version')
})

test('no size in the record: its room is held, empty, until the view brings one; none to come, no room', () => {
  forgetSize()
  headSize(job, null, true)
  assert.equal(el.textContent, '')
  assert.equal(el.hidden, false)
  const room = parseFloat(el.style.minWidth)
  readSize([110.7, 42, 30])
  assert.ok(el.textContent && parseFloat(el.style.minWidth) === room && el.getBoundingClientRect().width <= room)
  const read = el.textContent
  headSize(job, null, false)
  assert.equal(el.textContent, read, 'the same part, being built again')
  headSize({ id: 'b' }, null, false)
  assert.ok(el.hidden && !el.style.minWidth)
})
