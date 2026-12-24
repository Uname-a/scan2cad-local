// SPDX-License-Identifier: AGPL-3.0-only
// The window's level of detail, kept in the settings: Simple unless chosen,
// Engineer kept across a restart, anything else put back to Simple. And the
// page: every engineer's part marked so Simple can fold it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Settings, DEFAULTS, UI_LEVELS } from '../src/settings.js'

test('the level is kept in the settings: Simple for a new one, Engineer kept, an unknown one back to Simple', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-level-'))
  const file = path.join(dir, 'settings.json')
  try {
    assert.deepEqual(UI_LEVELS, ['simple', 'engineer'])
    assert.equal(DEFAULTS.ui.level, 'simple')
    const s = new Settings(file)
    assert.equal(s.publicView().ui.level, 'simple')
    assert.equal(s.update({ ui: { level: 'engineer' } }).ui.level, 'engineer')
    // The other choices in ui are left as they were.
    assert.equal(s.get().ui.language, 'auto')
    assert.equal(s.get().ui.mouseStyle, 'fusion')
    // Saved: read again, as at the next start.
    assert.equal(new Settings(file).get().ui.level, 'engineer')
    // A change to another ui choice keeps the level.
    assert.equal(s.update({ ui: { mouseStyle: 'solidworks' } }).ui.level, 'engineer')
    assert.equal(s.update({ ui: { level: 'expert' } }).ui.level, 'simple')
    // The flat view (W51): off for a new one, kept as chosen, anything but yes is no.
    assert.equal(DEFAULTS.ui.flatView, false)
    assert.equal(s.update({ ui: { flatView: true } }).ui.flatView, true)
    assert.equal(new Settings(file).get().ui.flatView, true)
    assert.equal(s.update({ ui: { flatView: 'perspective' } }).ui.flatView, false)
    // Settings saved before the level was there: Simple.
    fs.writeFileSync(file, JSON.stringify({ ui: { language: 'de' } }))
    assert.equal(new Settings(file).get().ui.level, 'simple')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the page: the engineer\'s tools and tabs are marked .eng, the everyday ones are not', () => {
  const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'index.html'), 'utf8')
  const classOf = (attr) => html.match(new RegExp(`<[^>]*${attr}[^>]*>`))?.[0].match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? []
  for (const tool of ['deviation', 'named', 'section', 'faces', 'feature', 'sketch', 'axes', 'hints', 'prepare', 'regions']) assert.ok(classOf(`data-tool="${tool}"`).includes('eng'), `tool ${tool}`)
  assert.ok(!classOf('data-tool="measure"').includes('eng'), 'Measure is for everyone')
  for (const tab of ['features', 'report', 'activity']) assert.ok(classOf(`data-dtab="${tab}"`).includes('eng'), `tab ${tab}`)
  for (const tab of ['summary', 'ask']) assert.ok(!classOf(`data-dtab="${tab}"`).includes('eng'), `tab ${tab} is for everyone`)
  for (const pane of ['reviewer', 'pipeline', 'engine', 'view']) assert.ok(classOf(`data-tab="${pane}"`).includes('eng'), `settings ${pane}`)
  for (const pane of ['model', 'inbox']) assert.ok(!classOf(`data-tab="${pane}"`).includes('eng'), `settings ${pane} is for everyone`)
  // Simple hides them, Engineer shows the lot.
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'style.css'), 'utf8')
  assert.match(css, /body\[data-level="simple"\] \.eng \{ display: none !important; \}/)
})
