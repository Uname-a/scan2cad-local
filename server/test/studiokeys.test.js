// SPDX-License-Identifier: AGPL-3.0-only
// The keys of Studio's tools and the tools used last (public/studio/keys.js, STUDIO.md W63).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Settings } from '../src/settings.js'

globalThis.location ??= { hash: '' }
const store = new Map()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } })
const { TOOL_KEYS, commandOfKey, keyOfCommand, lastUsed, noteUsed, toolKeysFree, usedNow, withKey } = await import('../public/studio/keys.js')
const { keptToolKeys, keysOf, pressOf, sentToolKeys, withToolKey } = await import('../public/toolkeys.js')
const { setToolKeys, toolKeys } = await import('../public/studio/keys.js')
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

test('the keys are of tools the ribbon has, take none the window uses already, and stand in the tooltips', () => {
  assert.ok(TOOL_KEYS.every((k) => commandOf(k.command)))
  assert.deepEqual(toolKeys().map(([id]) => id), TOOL_KEYS.map((k) => k.command))
  for (const { letter, shift } of TOOL_KEYS) {
    assert.ok(shift || !['s', 'f', '1', '2', '3'].includes(letter), `${letter} is free`)
  }
  assert.equal(new Set(TOOL_KEYS.map((k) => keyOfCommand(k.command))).size, TOOL_KEYS.length)
  assert.equal(withKey('Rounds edges.', 'round'), 'Rounds edges. (Shift+F)')
  assert.equal(withKey('Bevels edges.', 'chamfer'), 'Bevels edges.')
})

test('the person’s own keys (X42): given, taken from another tool, taken off, and the app’s own again', () => {
  assert.equal(pressOf({ key: 'b' }), 'B')
  assert.equal(pressOf({ key: 'B', shiftKey: true }), 'Shift+B')
  for (const e of [{ key: 'b', ctrlKey: true }, { key: '1' }, { key: 'Enter' }, { key: 'ß' }, {}]) assert.equal(pressOf(e), null)
  const first = withToolKey({}, 'chamfer', 'B')
  assert.deepEqual(first, { kept: { chamfer: 'B' }, from: null })
  const second = withToolKey(first.kept, 'mirror', 'E')
  assert.deepEqual(second, { kept: { chamfer: 'B', extrude: '', mirror: 'E' }, from: 'extrude' })
  const keys = keysOf(second.kept)
  assert.deepEqual([keys.get('mirror'), keys.has('extrude'), keys.get('hole'), keys.get('chamfer')], ['E', false, 'H', 'B'])
  // The app's own again is not kept, but said to the settings, which lay what is sent over what they have.
  const back = withToolKey(second.kept, 'extrude', 'E')
  assert.deepEqual(back.kept, { chamfer: 'B', mirror: '' })
  assert.deepEqual(sentToolKeys({}, second.kept), { chamfer: '', extrude: 'E', mirror: '' })
  setToolKeys(second.kept)
  assert.deepEqual([commandOfKey({ key: 'e' }), commandOfKey({ key: 'b' }), withKey('Bevels edges.', 'chamfer')], ['mirror', 'chamfer', 'Bevels edges. (B)'])
  setToolKeys({})
  assert.equal(commandOfKey({ key: 'e' }), 'extrude')
})

test('the settings keep the keys that can be, and nothing else', () => {
  assert.deepEqual(keptToolKeys({ chamfer: 'B', mirror: 'B', hole: 'S', extrude: 'E', round: '', 'Not an id': 'Q', shell: 'Ctrl+P', loft: 3 }), { chamfer: 'B', round: '' })
  for (const bad of [null, 'x', [1]]) assert.deepEqual(keptToolKeys(bad), {})
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-'))
  try {
    const file = path.join(dir, 'settings.json')
    const s = new Settings(file)
    s.update({ ui: { toolKeys: { chamfer: 'B', extrude: '', hole: 'F' } } })
    assert.deepEqual(new Settings(file).data.ui.toolKeys, { chamfer: 'B', extrude: '' })
    s.update({ ui: { toolKeys: sentToolKeys({}, s.data.ui.toolKeys) } })
    assert.deepEqual(new Settings(file).data.ui.toolKeys, {})
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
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
