// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app's cut, copy and paste menu (desktop/textmenu.cjs, STUDIO.md W71).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const { textMenu } = createRequire(import.meta.url)('../../desktop/textmenu.cjs')
const all = { canUndo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true }
const offered = (menu) => menu.filter((x) => x.enabled).map((x) => x.role)

test('a field offers what it allows now', () => {
  const field = textMenu({ isEditable: true, selectionText: 'M6', editFlags: all })
  assert.deepEqual(offered(field), ['undo', 'cut', 'copy', 'paste', 'selectAll'])
  // A password: nothing is copied out of it. The items stay, greyed.
  const secret = textMenu({ isEditable: true, editFlags: { ...all, canCut: false, canCopy: false } })
  assert.deepEqual(offered(secret), ['undo', 'paste', 'selectAll'])
  assert.equal(secret.length, field.length)
})

test('picked text elsewhere can be copied; anything else opens no menu', () => {
  assert.deepEqual(offered(textMenu({ selectionText: '98.4 %', editFlags: all })), ['copy'])
  assert.deepEqual(textMenu({ selectionText: ' ', editFlags: all }), [])
  assert.deepEqual(textMenu({}), [])
})

test("the words are the app's language's", () => {
  assert.deepEqual(textMenu({ selectionText: 'x', editFlags: all }, (s) => `<${s}>`).map((x) => x.label), ['<Copy>'])
})

test("every file of the shell's own that main.cjs loads is packed: one left out, the installed app does not start", () => {
  const read = (name) => fs.readFileSync(new URL(`../../desktop/${name}`, import.meta.url), 'utf8')
  const packed = read('electron-builder.yml').split(/\r?\n/)
  const loaded = [...read('main.cjs').matchAll(/require\('\.\/([\w-]+\.cjs)'\)/g)].map((m) => m[1])
  assert.ok(loaded.includes('textmenu.cjs'))
  for (const name of loaded) assert.ok(packed.includes(`  - ${name}`), name)
})
