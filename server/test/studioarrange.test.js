// SPDX-License-Identifier: AGPL-3.0-only
// Studio's panels moved (PARITY.md X43): the arrangement kept and read back, the grid it comes to, where a panel let go
// would stand, and the page of the window they share.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { gridOf, home, isUsual, moved, placeAt, read, usual } from '../public/studio/arrangemaths.js'

const { isPanelsUrl } = createRequire(import.meta.url)('../../desktop/origin.cjs')
const page = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8')

test('whatever was kept, what is read is an arrangement; nothing kept, the usual one', () => {
  for (const bad of [null, '', 'x', '7', 'null', '[]', '{"at":7}', '{"at":{"lists":"up","dock":"view"},"back":{"dock":"window"}}']) assert.deepEqual(read(bad), usual(), String(bad))
  assert.ok(isUsual(usual()))
  const arr = moved(moved(usual(), 'dock', 'left'), 'lists', 'window')
  assert.deepEqual(read(JSON.stringify(arr)), arr)
  assert.ok(!isUsual(arr))
})

test('the window closed, each goes back where it stood before; a place a panel has not is not taken', () => {
  let arr = moved(usual(), 'dock', 'left')
  for (const n of ['dock', 'lists', 'tool']) arr = moved(arr, n, 'window')
  assert.deepEqual(home(arr).at, { lists: 'left', tool: 'view', dock: 'left' })
  // Said twice, it does not forget where it was.
  assert.deepEqual(home(moved(arr, 'dock', 'window')).at.dock, 'left')
  assert.equal(moved(arr, 'dock', 'view'), arr)
  assert.equal(moved(arr, 'nothing', 'left'), arr)
})

test('the grid: a column for each side, those on one side under one another, the edge beside the lists', () => {
  const g = gridOf({ lists: 'right', tool: 'view', dock: 'right' })
  assert.equal(g.columns, '0px 0px minmax(0, 1fr) 7px max(var(--st-side, 290px), 268px)')
  assert.deepEqual([g.areas.lists, g.areas.dock, g.areas.grip, g.areas.view], ['1 / 5 / 2 / 6', '2 / 5 / 3 / 6', '1 / 4 / -1 / 5', '1 / 3 / -1 / 4'])
  assert.ok(!g.both && !g.areas.tool)
  // One alone beside two takes the whole height.
  const two = gridOf({ lists: 'left', tool: 'right', dock: 'left' })
  assert.equal(two.areas.tool, '1 / 5 / -1 / 6')
  assert.ok(two.both)
  assert.equal(two.rows.match(/minmax|fit-content/g).length, 2)
  // Nothing at a side takes no room there; without the lists the last one takes what is left.
  assert.match(gridOf({ lists: null, tool: null, dock: null }).columns, /^0px 0px minmax\(0, 1fr\) 0px 0px$/)
  assert.match(gridOf({ tool: 'left', dock: 'left' }).rows, / minmax\(0, 1fr\)$/)
  assert.match(gridOf({ lists: 'left', tool: 'left', dock: 'left' }).rows, /^minmax\(34%, 1fr\) fit-content\(36%\) fit-content\(30%\)$/)
})

test('let go at a side, in the middle or past the window’s edge; the box dragged about over the view only at the very edge', () => {
  const win = { width: 1000, height: 700 }
  assert.deepEqual([[10, 300], [500, 300], [990, 300], [-200, 300], [500, 900]].map(([x, y]) => placeAt('dock', { x, y }, win)), ['left', 'window', 'right', 'window', 'window'])
  assert.deepEqual([[10, 300], [100, 300], [500, 300], [900, 300], [990, 300], [1200, 300]].map(([x, y]) => placeAt('tool', { x, y }, win, true)), ['left', 'view', 'view', 'view', 'right', 'window'])
  assert.equal(placeAt('tool', { x: 500, y: 300 }, win), 'view')
  assert.equal(placeAt('lists', { x: -Infinity, y: 0 }, win), 'window')
})

test('the window of their own is a page of the service, with the styles Studio has and nothing in line; only it is taken for that', () => {
  const styles = (html) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1])
  assert.deepEqual(styles(page('studio-panels.html')), styles(page('studio.html')))
  assert.doesNotMatch(page('studio-panels.html'), /<script(?![^>]*\bsrc=)|\son\w+=/)
  const us = 'http://127.0.0.1:7417'
  assert.ok(isPanelsUrl(`${us}/studio-panels.html`, us))
  for (const no of [`${us}/studio.html`, 'http://127.0.0.1:9999/studio-panels.html', 'https://evil.example/studio-panels.html', 'about:blank', '']) assert.ok(!isPanelsUrl(no, us), no)
})
