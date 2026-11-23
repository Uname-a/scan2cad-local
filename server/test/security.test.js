// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The audit's security batch: settings held to their types (A18), no
// __proto__ through a patch (S12), a key never sent in the clear and an
// address not the provider's own said (S9), the settings file this user's
// alone (S6), the engine given no API key (S8), only a browser started (S7).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Settings, DEFAULTS, checkValues, keyAddressRefused } from '../src/settings.js'
import { engineEnv } from '../src/engine.js'
import { isBrowserFile, findBrowser } from '../src/browser.js'

const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-sec-'))
  return { dir, file: path.join(dir, 'config', 'settings.json') }
}

test('A18: each setting held to its type and range; what is wrong goes back to its default', () => {
  const d = checkValues(
    structuredClone({
      ...DEFAULTS,
      pipeline: { ...DEFAULTS.pipeline, maxTriangles: 'lots', fillHolesUnderMm: -5, removeIslands: 'yes', defaultTolerance: 'abc' },
      inbox: { enabled: true, folder: 42 },
      llm: { ...DEFAULTS.llm, effort: 'enormous', provider: 'nowhere', contextTokens: 'big' },
      engine: { ...DEFAULTS.engine, consent: 1 },
    }),
  )
  assert.equal(d.pipeline.maxTriangles, DEFAULTS.pipeline.maxTriangles)
  assert.equal(d.pipeline.fillHolesUnderMm, DEFAULTS.pipeline.fillHolesUnderMm)
  assert.equal(d.pipeline.removeIslands, true)
  assert.equal(d.pipeline.defaultTolerance, null)
  assert.equal(d.inbox.folder, '')
  assert.equal(d.llm.effort, 'high')
  assert.equal(d.llm.provider, DEFAULTS.llm.provider)
  assert.equal(d.llm.contextTokens, null)
  assert.equal(d.engine.consent, false)
  // What is right stays.
  const ok = checkValues(structuredClone({ ...DEFAULTS, pipeline: { ...DEFAULTS.pipeline, maxTriangles: 800000, defaultTolerance: 0.05 } }))
  assert.equal(ok.pipeline.maxTriangles, 800000)
  assert.equal(ok.pipeline.defaultTolerance, 0.05)
  // A section sent as something else is put back whole.
  assert.deepEqual(checkValues({ ...structuredClone(DEFAULTS), inbox: 'x' }).inbox, DEFAULTS.inbox)
})

test('A18: saved and read again at start, a bad value never sticks', () => {
  const { file } = fresh()
  const s = new Settings(file)
  s.update({ pipeline: { maxTriangles: 'lots', fillHolesUnderMm: -1 } })
  assert.equal(s.get().pipeline.maxTriangles, DEFAULTS.pipeline.maxTriangles)
  // A file edited by hand.
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.inbox = { enabled: true, folder: 42 }
  fs.writeFileSync(file, JSON.stringify(raw))
  assert.equal(new Settings(file).get().inbox.folder, '')
})

test('S12: a patch cannot reach the object’s make', () => {
  const { file } = fresh()
  const s = new Settings(file)
  s.update(JSON.parse('{"__proto__": {"polluted": true}, "pipeline": {"constructor": {"prototype": {"bad": 1}}}}'))
  assert.equal({}.polluted, undefined)
  assert.equal(Object.prototype.bad, undefined)
})

test('S9: a key goes over https, or to this computer; never in the clear elsewhere', () => {
  assert.equal(keyAddressRefused('openai', 'https://example.com/v1'), null)
  assert.equal(keyAddressRefused('custom', 'http://127.0.0.1:8080/v1'), null)
  assert.equal(keyAddressRefused('custom', 'http://localhost:8080/v1'), null)
  assert.match(keyAddressRefused('openai', 'http://192.168.1.5:8000/v1'), /unencrypted to 192\.168\.1\.5:8000/)
  assert.match(keyAddressRefused('openai', 'ftp://x'), /unencrypted/)
  assert.match(keyAddressRefused('openai', 'not a url'), /not an address/)

  const { file } = fresh()
  const s = new Settings(file)
  s.update({ keys: { openai: { apiKey: 'sk-test-1234' } } })
  assert.throws(() => s.update({ keys: { openai: { apiKey: 'sk-test-1234', baseUrl: 'http://203.0.113.9/v1' } } }), /unencrypted/)
  // Refused whole: the key still goes where it went.
  assert.equal(s.baseUrlFor('openai'), 'https://api.openai.com/v1')
  assert.equal(s.keyFor('openai'), 'sk-test-1234')
  // The address alone changed: the key is not carried there at all (PLAN SEC-2), so nothing is refused.
  assert.equal(s.update({ keys: { openai: { baseUrl: 'http://203.0.113.9/v1' } } }).keyDropped.provider, 'openai')
  assert.equal(s.keyFor('openai'), '')
  // https elsewhere, with its key, is allowed, and said.
  s.update({ keys: { openai: { apiKey: 'sk-test-5678', baseUrl: 'https://proxy.example.com/v1' } } })
  assert.equal(s.publicView().keys.openai.addressNotOwn, true)
  assert.equal(s.publicView().keys.anthropic.addressNotOwn, false)
  // With no key there is nothing to protect: a plain local server is fine.
  s.update({ keys: { custom: { baseUrl: 'http://192.168.1.20:8000/v1' } } })
  assert.equal(s.baseUrlFor('custom'), 'http://192.168.1.20:8000/v1')
})

test('S6: the settings file and its folder are this user’s alone', { skip: process.platform === 'win32' && 'Windows keeps a profile’s folders to its user' }, () => {
  const { file } = fresh()
  new Settings(file).update({ keys: { openai: { apiKey: 'sk-test-5678' } } })
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700)
})

test('S8: the engine gets what it runs on, and no API key', () => {
  const env = engineEnv({ PATH: '/usr/bin', Path: 'C:\\Windows', TEMP: '/tmp', OPENROUTER_API_KEY: 'sk-or-secret', ANTHROPIC_API_KEY: 'sk-ant', SCANLOCAL_API_TOKEN: 'x', BANANA_SCAN_MCP_TRACE: '1', LANG: 'de_DE.UTF-8' })
  assert.deepEqual(Object.keys(env).sort(), ['BANANA_SCAN_MCP_TRACE', 'LANG', 'PATH', 'Path', 'TEMP'])
})

test('S7: only a file named as Chrome, Chromium or Edge is started from Settings', () => {
  assert.equal(isBrowserFile('C:/Program Files/Google/Chrome/Application/chrome.exe'), true)
  assert.equal(isBrowserFile('/usr/bin/chromium-browser'), true)
  assert.equal(isBrowserFile('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), true)
  assert.equal(isBrowserFile('C:/Users/x/Downloads/setup.exe'), false)
  assert.equal(isBrowserFile('/bin/sh'), false)
  // A path that is not a browser is passed over for the ones found.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-sec-'))
  const evil = path.join(dir, 'run.cmd')
  fs.writeFileSync(evil, 'echo hi')
  assert.notEqual(findBrowser(evil), evil)
})

test('Back to defaults (PLAN UX-9): every setting as the app came, but what the person set up', () => {
  const { file } = fresh()
  const s = new Settings(file)
  s.update({
    keys: { openai: { apiKey: 'sk-test-9999' } },
    llm: { provider: 'openai', model: 'gpt-x', maxCostUsd: 42, effort: 'low', maxSteps: 12 },
    pipeline: { useLlm: true, maxTriangles: 900000, printClearanceMm: 0.4 },
    inbox: { enabled: false, folder: '/scans' },
    presets: [{ name: 'Cast', material: 'Aluminium' }],
    report: { company: 'Northfield' },
    ui: { language: 'de', level: 'engineer', mouseStyle: 'solidworks', onClose: 'quit' },
    engine: { consent: true, showWindow: true },
    cleanup: { enabled: true, days: 5 },
  })
  const v = s.reset()
  const d = s.get()
  // Back as the app came.
  assert.equal(d.llm.maxCostUsd, DEFAULTS.llm.maxCostUsd)
  assert.equal(d.llm.effort, DEFAULTS.llm.effort)
  assert.equal(d.llm.maxSteps, DEFAULTS.llm.maxSteps)
  assert.equal(d.pipeline.maxTriangles, DEFAULTS.pipeline.maxTriangles)
  assert.equal(d.pipeline.printClearanceMm, DEFAULTS.pipeline.printClearanceMm)
  assert.equal(d.ui.mouseStyle, DEFAULTS.ui.mouseStyle)
  assert.equal(d.ui.onClose, 'ask')
  assert.equal(d.engine.showWindow, false)
  assert.equal(d.cleanup.enabled, false)
  // Kept: what would have to be set up again.
  assert.equal(s.keyFor('openai'), 'sk-test-9999')
  assert.equal(d.llm.provider, 'openai')
  assert.equal(d.llm.model, 'gpt-x')
  assert.equal(d.pipeline.useLlm, true)
  assert.deepEqual(d.inbox, { enabled: false, folder: '/scans', results: '' })
  assert.equal(d.presets[0].name, 'Cast')
  assert.equal(d.report.company, 'Northfield')
  assert.equal(d.ui.language, 'de')
  assert.equal(d.ui.level, 'engineer')
  assert.equal(d.engine.consent, true)
  assert.ok(d.engine.token, 'the engine keeps its token')
  assert.equal(v.keys.openai.hasKey, true)
  // And on disk.
  assert.equal(new Settings(file).get().llm.maxCostUsd, DEFAULTS.llm.maxCostUsd)
})

test('the engine token is made at each launch and never written: one from an earlier version is taken off the disk (PLAN SEC-6)', () => {
  const { file } = fresh()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ engine: { token: 'kept-since-the-first-start', consent: true }, llm: { model: 'm' } }))
  const a = new Settings(file)
  const b = new Settings(file)
  for (const s of [a, b]) assert.ok(s.get().engine.token.length >= 20)
  assert.notEqual(a.get().engine.token, b.get().engine.token)
  assert.ok(![a, b].some((s) => s.get().engine.token === 'kept-since-the-first-start'))
  a.update({ llm: { maxSteps: 11 } })
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(onDisk.engine.token, undefined)
  assert.equal(onDisk.engine.consent, true)
  assert.equal(onDisk.llm.model, 'm')
})

test('a key entry that is not an object does not stop the start; the others are kept (PLAN SEC-6)', () => {
  const { file } = fresh()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  for (const keys of [{ x: null, y: 'word', z: [1], openai: { apiKey: 'sk-test-9999' }, gemini: { apiKey: 7, baseUrl: 'https://example.com/v1' } }, null, 'text', []]) {
    fs.writeFileSync(file, JSON.stringify({ keys }))
    const s = new Settings(file)
    assert.equal(s.damaged, undefined)
    assert.equal(s.keyFor('openai'), keys?.openai ? 'sk-test-9999' : '')
    assert.deepEqual(Object.keys(s.get().keys), keys?.openai ? ['openai', 'gemini'] : [])
    if (keys?.openai) assert.deepEqual(s.get().keys.gemini, { baseUrl: 'https://example.com/v1' })
    s.publicView()
    s.save()
  }
})
