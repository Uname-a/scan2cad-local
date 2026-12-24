// SPDX-License-Identifier: AGPL-3.0-only
// The keys of Studio's tools and the tools used last (public/studio/keys.js, STUDIO.md W63).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.location ??= { hash: '' }
const store = new Map()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } })
const { TOOL_KEYS, commandOfKey, keyOfCommand, lastUsed, noteUsed, toolKeysFree, usedNow, withKey } = await import('../public/studio/keys.js')
const { commandOf } = await import('../public/studio/commands.js')

test('each key opens its tool, a capital from Caps Lock too; F alone stays the view’s, and a held or a chorded key opens nothing', () => {
  const by = (key, more = {}) => commandOfKey({ key, ...more })
  assert.deepEqual(['e', 'h', 'i', 'm'].map((k) => by(k)), ['extrude', 'hole', 'measure', 'move-face'])
  assert.equal(by('E'), 'extrude')
  assert.equal(by('F', { shiftKey: true }), 'round')
  assert.equal(by('f', { shiftKey: true }), 'round', 'Caps Lock and Shift')
  assert.equal(by('f'), null)
  assert.equal(by('E', { shiftKey: true }), null)
  for (const held of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) assert.equal(by('e', { [held]: true }), null, held)
  for (const other of ['s', 'Enter', 'Escape', 'F6', '1', undefined]) assert.equal(by(other), null)
})

test('the keys are of tools the ribbon has, take none the window uses already, and stand in the Keys box and the tooltips', () => {
  const page = readFileSync(new URL('../public/studio.html', import.meta.url), 'utf8')
  const box = page.slice(page.indexOf('id="st-keys"'), page.indexOf('<h3>In a sketch'))
  const row = box.split('\n').find((l) => l.includes('Extrude, hole'))
  assert.deepEqual([...row.matchAll(/<kbd>([^<]+)/g)].map((m) => m[1]), TOOL_KEYS.map((k) => keyOfCommand(k.command)))
  assert.equal(/<dd>([^<]+)/.exec(row)[1].toLowerCase(), TOOL_KEYS.map((k) => commandOf(k.command)?.label.toLowerCase()).join(', '))
  for (const { letter, shift } of TOOL_KEYS) {
    assert.ok(shift || !['s', 'f', '1', '2', '3'].includes(letter), `${letter} is free`)
  }
  assert.equal(new Set(TOOL_KEYS.map((k) => keyOfCommand(k.command))).size, TOOL_KEYS.length)
  assert.equal(withKey('Rounds edges.', 'round'), 'Rounds edges. (Shift+F)')
  assert.equal(withKey('Bevels edges.', 'chamfer'), 'Bevels edges.')
})

test('a tool’s key does nothing while something is written, picked, drawn or built', () => {
  const idle = { writing: false, picking: false, sketching: false, busy: false, ended: null }
  assert.equal(toolKeysFree(idle), true)
  for (const k of Object.keys(idle)) assert.equal(toolKeysFree({ ...idle, [k]: true }), false, k)
})

test('the tools used last: the latest first, each once, five of them, whatever was kept', () => {
  assert.deepEqual(usedNow(['c:hole', 'c:round'], 'c:round'), ['c:round', 'c:hole'])
  assert.deepEqual(lastUsed(), [])
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) noteUsed(`c:${id}`)
  assert.deepEqual(lastUsed(), ['c:b', 'c:f', 'c:e', 'c:d', 'c:c'])
  for (const bad of ['{', '{"a":1}', '[1, null]']) {
    store.set('studio.tools.last', bad)
    assert.deepEqual(lastUsed(), [])
  }
})
