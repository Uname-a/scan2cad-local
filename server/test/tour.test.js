// SPDX-License-Identifier: AGPL-3.0-only
// The first look round (public/app/tournotes.js, STUDIO.md W72): three notes for each path at each level, each a
// sentence of the guide and beside something the page has; when they come, once; where a note stands.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NOTES, comesNow, notesFor, pathOf, placeNote } from '../public/app/tournotes.js'
import { sentenceIn, sentencesOf, topicOf } from '../public/guidetopics.js'
import { Settings } from '../src/settings.js'

const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'index.html'), 'utf8')

test('three notes for each path at each level, each one sentence of a topic there is', () => {
  for (const p of ['cad', 'clean']) for (const level of ['simple', 'engineer']) assert.equal(notesFor(p, level).length, 3, `${p}, ${level}`)
  assert.notDeepEqual(notesFor('cad', 'simple')[2], notesFor('cad', 'engineer')[2])
  assert.deepEqual(notesFor('other', 'simple'), [])
  for (const n of Object.values(NOTES).flat()) {
    const said = sentenceIn(topicOf(n.at[0]), n.at[1])
    assert.ok(said, n.at.join(': '))
    assert.equal(sentencesOf(said).length, 1)
  }
})

test('what the notes name is on the page', () => {
  for (const s of Object.values(NOTES).flat().flatMap((n) => n.on.flat()))
    for (const [, id, attr, cls] of s.matchAll(/#([\w-]+)|\[([\w-]+="[\w-]+")\]|\.([\w-]+)/g))
      assert.ok(id ? html.includes(`id="${id}"`) : attr ? html.includes(attr) : new RegExp(`class="[^"]*\\b${cls}\\b`).test(html), s)
})

test('the path of the part shown: a finished one, a cleanup, and none while it runs or for a scan checked against a CAD part', () => {
  const done = ['done', 'changed']
  assert.equal(pathOf({ status: 'done' }, done), 'cad')
  assert.equal(pathOf({ status: 'changed', purpose: 'print', result: {} }, done), 'cad')
  assert.equal(pathOf({ status: 'done', purpose: 'clean' }, done), 'clean')
  assert.equal(pathOf({ status: 'done', result: { clean: {} } }, done), 'clean')
  assert.equal(pathOf({ status: 'done', result: { inspect: {} } }, done), null)
  for (const status of ['running', 'queued', 'draft', 'failed']) assert.equal(pathOf({ status, purpose: 'clean' }, done), null)
  assert.equal(pathOf(null, done), null)
})

test('they come once for each path, and never over the setup, a question or someone typing', () => {
  assert.equal(comesNow({ path: 'cad' }), 'yes')
  assert.equal(comesNow({ path: null }), 'no')
  assert.equal(comesNow({ path: 'cad', seen: { cad: true } }), 'no')
  assert.equal(comesNow({ path: 'clean', seen: { cad: true, clean: false } }), 'yes')
  for (const why of [{ setup: true }, { dialog: true }, { typing: true }, { ready: false }]) assert.equal(comesNow({ path: 'cad', ...why }), 'later')
})

test('seen is kept with the settings, a path each: across a restart, and with every setting put back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-tour-'))
  const file = path.join(dir, 'settings.json')
  try {
    const s = new Settings(file)
    assert.deepEqual(s.publicView().ui.tour, { cad: false, clean: false })
    s.update({ ui: { tour: { cad: true } } })
    assert.deepEqual(new Settings(file).get().ui.tour, { cad: true, clean: false })
    assert.equal(s.get().ui.level, 'simple')
    assert.deepEqual(s.reset().ui.tour, { cad: true, clean: false })
    assert.deepEqual(s.update({ ui: { tour: { clean: 'yes' } } }).ui.tour, { cad: true, clean: false })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a note stands beside what it names, whole in the window, and covers none of it', () => {
  const size = { width: 340, height: 130 }
  const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height })
  const clear = (boxes, view) => {
    const p = placeNote(size, boxes, view)
    assert.ok(p.left >= 0 && p.top >= 0 && p.left + size.width <= view.width && p.top + size.height <= view.height, JSON.stringify(p))
    for (const b of boxes) assert.ok(p.left >= b.right || p.left + size.width <= b.left || p.top >= b.bottom || p.top + size.height <= b.top, `${JSON.stringify(p)} over ${JSON.stringify(b)}`)
    return p
  }
  const view = { width: 1280, height: 800 }
  // Under it; over it where it is at the foot; beside it where it is as tall as the window.
  assert.equal(clear([box(500, 60, 200, 30)], view).top, 102)
  assert.equal(clear([box(300, 650, 600, 120)], view).top, 508)
  assert.equal(clear([box(0, 0, 300, 800)], view).left, 312)
  // In a corner it is pushed into the window; and it keeps off everything it names.
  clear([box(1180, 60, 90, 36)], view)
  clear([box(500, 60, 200, 30), box(400, 110, 500, 40)], view)
  clear([box(100, 60, 500, 30), box(20, 100, 700, 40)], { width: 760, height: 560 })
  // Over none of the window's head.
  assert.ok(placeNote(size, [box(320, 99, 323, 28), box(328, 180, 211, 37)], view, { top: 56 }).top >= 64)
  // No room at all: still in the window.
  const p = placeNote(size, [box(0, 0, 400, 300)], { width: 400, height: 300 })
  assert.ok(p.left >= 8 && p.top >= 8)
})
