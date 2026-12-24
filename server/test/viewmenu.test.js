// SPDX-License-Identifier: AGPL-3.0-only
// The right-click menu of the views (public/viewmenu.js, STUDIO.md W49): a click told from a move of the view, and what
// each view offers at each level.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SIX, clickTeller, isMenuKey, itemsOf, pointText, sideItem, viewEntries } from '../public/viewmenu.js'

const RIGHT = 2
const MIDDLE = 4
/** The pointer events of a gesture, [type, x, y, button, buttons], handed over one by one: whether each was a click. */
const played = (...events) => {
  const tell = clickTeller()
  return events.map(([type, clientX, clientY, button, buttons, pointerType = 'mouse']) => tell({ type: `pointer${type}`, clientX, clientY, button, buttons, pointerType }))
}

test('a right press let go where it was is a click, a hand’s tremble with it', () => {
  assert.deepEqual(played(['down', 50, 50, 2, RIGHT], ['up', 50, 50, 2, 0]), [false, true])
  assert.deepEqual(played(['down', 50, 50, 2, RIGHT], ['move', 52, 51, -1, RIGHT], ['up', 52, 51, 2, 0]), [false, false, true])
})

test('a right drag is a move of the view, brought back to where it began too', () => {
  assert.equal(played(['down', 50, 50, 2, RIGHT], ['move', 80, 50, -1, RIGHT], ['up', 80, 50, 2, 0]).at(-1), false)
  assert.equal(played(['down', 50, 50, 2, RIGHT], ['move', 80, 50, -1, RIGHT], ['move', 50, 50, -1, RIGHT], ['up', 50, 50, 2, 0]).at(-1), false)
  // Let go of far off, with no move between.
  assert.equal(played(['down', 50, 50, 2, RIGHT], ['up', 90, 50, 2, 0]).at(-1), false)
})

test('the right button with another held is no click, whichever came first (FreeCAD turns with both)', () => {
  assert.equal(played(['down', 5, 5, 1, MIDDLE], ['move', 5, 5, 2, MIDDLE | RIGHT], ['move', 5, 5, 1, RIGHT], ['up', 5, 5, 2, 0]).at(-1), false)
  assert.equal(played(['down', 5, 5, 2, RIGHT], ['move', 5, 5, 1, MIDDLE | RIGHT], ['move', 5, 5, 1, RIGHT], ['up', 5, 5, 2, 0]).at(-1), false)
})

test('the left button, a finger, a press begun elsewhere or taken away open nothing; the next click does', () => {
  assert.equal(played(['down', 5, 5, 0, 1], ['up', 5, 5, 0, 0]).at(-1), false)
  assert.equal(played(['down', 5, 5, 2, RIGHT, 'touch'], ['up', 5, 5, 2, 0, 'touch']).at(-1), false)
  assert.equal(played(['up', 5, 5, 2, 0]).at(-1), false)
  assert.deepEqual(played(['down', 5, 5, 2, RIGHT], ['cancel', 5, 5, 2, 0], ['up', 5, 5, 2, 0], ['down', 5, 5, 2, RIGHT], ['up', 5, 5, 2, 0]), [false, false, false, false, true])
})

test('on the part: the tools that apply there, then the views; Simple the shorter list; beside it only the views', () => {
  const can = { hint: true, ask: true }
  assert.deepEqual(viewEntries({ view: 'part', level: 'engineer', place: true, can }), [['measure', 'hint', 'ask', 'copy'], ['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'part', level: 'simple', place: true, can: { ask: true } }), [['measure', 'ask'], ['fit']])
  assert.deepEqual(viewEntries({ view: 'part', level: 'engineer', place: true }), [['measure', 'copy'], ['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'part', level: 'engineer', can }), [['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'part', level: 'simple', can }), [['fit']])
})

test('in the cleanup what is selected, in Studio what is picked and the last tool, each only when there is one', () => {
  assert.deepEqual(viewEntries({ view: 'clean', level: 'engineer', can: { selection: true } }), [['selection'], ['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'clean', level: 'simple', can: { selection: true } }), [['selection'], ['fit']])
  assert.deepEqual(viewEntries({ view: 'clean', level: 'engineer' }), [['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'studio', place: true, can: { picked: true, again: true } }), [['picked'], ['again'], ['copy'], ['fit', ...SIX]])
  assert.deepEqual(viewEntries({ view: 'studio' }), [['fit', ...SIX]])
})

test('a line stands between two groups, and none by one with nothing in it', () => {
  const what = (name) => ({ a: { label: 'A' }, b: [{ label: 'B1' }, { label: 'B2' }] })[name]
  assert.deepEqual(itemsOf([['gone'], ['a'], ['gone'], ['b', 'gone']], what), [{ label: 'A' }, { line: true }, { label: 'B1' }, { label: 'B2' }])
})

test('each of the six views turns to its own side; a point is copied to a thousandth, with no minus nought', () => {
  const seen = []
  for (const name of SIX) sideItem(name, (n) => seen.push(n)).run()
  assert.deepEqual(seen, SIX)
  assert.equal(sideItem('elsewhere', () => {}), null)
  assert.equal(pointText([12.34567, -0.0001, -3]), '12.346, 0.000, -3.000')
})

test('the menu key and Shift + F10 open it, F10 alone does not', () => {
  assert.deepEqual([{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }, { key: 'F10' }].map((e) => Boolean(isMenuKey(e))), [true, true, false])
})
