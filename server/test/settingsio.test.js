// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings and presets moved to another computer (settingsio.js, PLAN PRO-3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Settings } from '../src/settings.js'
import { exportSettings, importSettings, KIND } from '../src/settingsio.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20, 1)])
const two = (fn) => async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-settingsio-'))
  try {
    await fn(new Settings(path.join(dir, 'a', 'settings.json')), new Settings(path.join(dir, 'b', 'settings.json')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('saved on one computer, read on another: the settings, presets and logo; not the keys, folders, consent or prices', two((a, b) => {
  a.update({
    keys: { openrouter: { apiKey: 'sk-secret-1234' } },
    engine: { consent: true, browserPath: 'C:\\x\\chrome.exe' },
    inbox: { folder: 'C:\\shop\\in', results: 'C:\\shop\\out', enabled: false },
    updates: { feed: 'https://example.com/latest.json', channel: 'beta' },
    fallback: { cloudOk: true },
    pipeline: { maxTriangles: 300000, printClearanceMm: 0.2 },
    report: { company: 'The Shop' },
    presets: [{ name: 'Cast', process: 'casting', tolerance: 0.25 }],
    prices: [{ provider: 'openai', model: 'm', input: 2, output: 10 }],
    ui: { language: 'de', level: 'engineer' },
  })
  a.setLogo(PNG)
  const file = JSON.parse(JSON.stringify(exportSettings(a, { version: '0.11.0' })))
  const text = JSON.stringify(file)
  for (const no of ['sk-secret', 'chrome.exe', 'shop\\', 'example.com', a.get().engine.token]) assert.ok(!text.includes(no), no)
  for (const k of ['keys', 'engine', 'setup']) assert.ok(!(k in file.settings), k)

  b.update({ keys: { openrouter: { apiKey: 'sk-mine-5678' } }, inbox: { folder: 'D:\\mine' }, presets: [{ name: 'Own', material: 'PLA' }, { name: 'cast', tolerance: 1 }], prices: [{ provider: 'openai', model: 'other', input: 1, output: 1 }], ui: { language: 'fr' } })
  const { askAgain } = importSettings(b, file)
  const s = b.get()
  assert.equal(askAgain, false, 'nothing was agreed to here')
  assert.equal(b.keyFor('openrouter'), 'sk-mine-5678')
  assert.deepEqual([s.inbox.folder, s.inbox.results, s.inbox.enabled], ['D:\\mine', '', true], 'the inbox stays on here (AUDIT-2026-11-30 S7)')
  assert.deepEqual([s.updates.feed, s.updates.channel], ['', 'beta'])
  assert.deepEqual([s.pipeline.maxTriangles, s.pipeline.printClearanceMm, s.report.company], [300000, 0.2, 'The Shop'])
  assert.deepEqual([s.ui.language, s.ui.level], ['fr', 'engineer'])
  assert.equal(s.engine.consent, false)
  assert.equal(s.fallback.cloudOk, false)
  assert.deepEqual(s.presets.map((p) => [p.name, p.tolerance]).sort(), [['Cast', 0.25], ['Own', null]])
  assert.deepEqual(s.prices.map((p) => p.model), ['other'], 'the prices here stay, alone (AUDIT-2026-11-30 S7)')
  assert.ok(b.logo().data.equals(PNG))
  // Read again from disk: kept.
  assert.equal(new Settings(b.file).get().pipeline.maxTriangles, 300000)
}))

test('a file naming another model: asked about again before anything is sent to it; the same one, not', two((a, b) => {
  a.update({ llm: { provider: 'anthropic', model: 'claude-x' } })
  b.update({ llm: { provider: 'anthropic', model: 'claude-x' }, engine: { consent: true } })
  assert.equal(importSettings(b, exportSettings(a)).askAgain, false)
  assert.equal(b.get().engine.consent, true)
  a.update({ llm: { provider: 'openrouter', model: 'y' } })
  assert.equal(importSettings(b, exportSettings(a)).askAgain, true)
  assert.equal(b.get().engine.consent, false)
}))

test('what is no settings file, or asks for more than one may: refused, or left out', two((a, b) => {
  const before = JSON.stringify(b.publicView())
  const whole = exportSettings(a)
  for (const bad of [null, [], 'x', {}, { kind: 'other', version: 1 }, { ...whole, version: 2 }, { ...whole, version: '1' }, { ...whole, logo: Buffer.from('no picture').toString('base64') }]) assert.throws(() => importSettings(b, bad), (e) => e.status === 400)
  assert.equal(JSON.stringify(b.publicView()), before, 'nothing changed by a refused one')
  importSettings(b, JSON.parse(`{"kind":"${KIND}","version":1,"settings":{"keys":{"openrouter":{"baseUrl":"https://evil.example"}},"engine":{"consent":true,"browserPath":"x"},"__proto__":{"a":1},"unknown":1,"pipeline":{"maxTriangles":"lots","nope":1},"presets":"x","prices":[null,5]}}`))
  const s = b.get()
  assert.equal(s.engine.consent, false)
  assert.ok(!('unknown' in s) && !('nope' in s.pipeline) && !s.keys.openrouter && {}.a === undefined)
  assert.equal(s.pipeline.maxTriangles, 400000)
  assert.deepEqual([s.presets, s.prices], [[], []])
}))

// AUDIT-2026-11-30 S7: one file read in turned on the AI model and the inbox, lifted the spend limits, priced the model
// at 0, showed the names and set the clean-up to a day, and nothing was asked.
test('a file read in cannot switch on spending, sending or deleting without asking', two((a, b) => {
  a.update({
    pipeline: { useLlm: true },
    llm: { maxCostUsd: 1000, maxMonthUsd: 0, maxRunMTokens: 0 },
    inbox: { enabled: true },
    prices: [{ provider: 'openrouter', model: 'x', input: 0, output: 0 }],
    privacy: { hideNames: false },
    cleanup: { enabled: true, days: 1, inputs: true, versions: true },
  })
  b.update({ pipeline: { useLlm: false }, llm: { maxCostUsd: 5, maxMonthUsd: 50, maxRunMTokens: 2 }, inbox: { enabled: false }, privacy: { hideNames: true }, engine: { consent: true } })
  const file = exportSettings(a)
  for (const k of ['cleanup', 'privacy', 'prices']) assert.ok(!(k in file.settings), `${k} is not saved`)
  assert.ok(!('enabled' in file.settings.inbox))
  // Written into the file by hand: left out all the same.
  file.settings = { ...file.settings, prices: [{ provider: 'openrouter', model: 'x', input: 0, output: 0 }], privacy: { hideNames: false }, cleanup: { enabled: true, days: 1, inputs: true, versions: true }, inbox: { enabled: true } }
  const { askAgain } = importSettings(b, file)
  const s = b.get()
  assert.deepEqual([s.llm.maxCostUsd, s.llm.maxMonthUsd, s.llm.maxRunMTokens], [5, 50, 2], 'no limit raised or taken away')
  assert.equal(s.inbox.enabled, false)
  assert.deepEqual(s.prices, [])
  assert.equal(s.privacy.hideNames, true)
  assert.equal(s.cleanup.enabled, false)
  assert.equal(s.pipeline.useLlm, true, 'the AI model is on, as the file says')
  assert.equal(askAgain, true, 'and asked about again before anything is sent')
  assert.equal(s.engine.consent, false)

  // A lower limit is taken, and a limit where there was none.
  a.update({ llm: { maxCostUsd: 2, maxMonthUsd: 100, maxRunMTokens: 1 } })
  b.update({ llm: { maxCostUsd: 0, maxMonthUsd: 0, maxRunMTokens: 3 }, engine: { consent: true } })
  assert.equal(importSettings(b, exportSettings(a)).askAgain, false, 'the AI model was on here already')
  assert.deepEqual([b.get().llm.maxCostUsd, b.get().llm.maxMonthUsd, b.get().llm.maxRunMTokens], [2, 100, 1])
}))
