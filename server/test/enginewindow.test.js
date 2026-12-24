// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app's engine window (desktop/engine-window.cjs), with a stand-in for Electron: the engine's page lives
// in a session of its own, apart from the app's windows, which hold the service's token in a cookie of theirs
// (AUDIT-2026-11-30 S4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'

class FakeSession {
  constructor(partition) {
    this.partition = partition
    this.cleared = 0
  }
  setPermissionRequestHandler(fn) {
    this.request = fn
  }
  setPermissionCheckHandler(fn) {
    this.check = fn
  }
  async clearCache() {
    this.cleared++
  }
}
const sessions = new Map()
const windows = []
class FakeWindow {
  static getAllWindows() {
    return windows.filter((w) => !w.gone)
  }
  constructor(opts) {
    this.opts = opts
    windows.push(this)
    this.webContents = { setFrameRate() {}, setWindowOpenHandler() {}, on() {}, reload() {}, isCrashed: () => false, executeJavaScript: async () => null }
  }
  on() {}
  isDestroyed() {
    return Boolean(this.gone)
  }
  async loadURL(url) {
    this.url = url
  }
  showInactive() {}
  destroy() {
    this.gone = true
  }
}
const electron = {
  BrowserWindow: FakeWindow,
  session: {
    defaultSession: new FakeSession('default'),
    fromPartition(p) {
      if (!sessions.has(p)) sessions.set(p, new FakeSession(p))
      return sessions.get(p)
    },
  },
  shell: { openExternal() {} },
}
const load = Module._load
Module._load = function (request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest)
}
const { EngineWindow } = createRequire(import.meta.url)('../../desktop/engine-window.cjs')
const { CardWindow } = createRequire(import.meta.url)('../../desktop/card-window.cjs')
Module._load = load

test('the window says whether its page answers, and which process it runs in, for the watch over a frozen page', async () => {
  const w = new EngineWindow({ settings: { get: () => ({ engine: { showWindow: false, consent: true } }) } })
  await assert.rejects(w.pulse(), /no page/)
  assert.equal(await w.pagePid(), null)
  await w.open('http://127.0.0.1:7417/#agent=7417:token')
  await w.pulse()
  w.win.webContents.getOSProcessId = () => 4242
  assert.equal(await w.pagePid(), 4242)
  w.win.webContents.executeJavaScript = () => new Promise(() => {})
  assert.equal(await Promise.race([w.pulse().then(() => 'answered'), new Promise((r) => setTimeout(r, 30, 'silent'))]), 'silent')
  await w.stop()
  windows.length = 0
})

test('after a freeze the page is opened in a window without the compiler’s top tier, that window alone', async () => {
  const w = new EngineWindow({ settings: { get: () => ({ engine: { showWindow: false, consent: true } }) } })
  await w.open('http://127.0.0.1:7417/#agent=7417:token')
  const first = w.win
  assert.equal(first.opts.webPreferences.additionalArguments, undefined)
  assert.equal(w.withoutTurbofan, false)
  w.plain = true
  await w.open('http://127.0.0.1:7417/#agent=7417:token')
  assert.notEqual(w.win, first)
  assert.equal(first.gone, true)
  assert.deepEqual(w.win.opts.webPreferences.additionalArguments, ['--js-flags=--no-turbofan'])
  const second = w.win
  await w.open('http://127.0.0.1:7417/#agent=7417:token')
  assert.equal(w.win, second, 'the same window from then on')
  await w.stop()
  windows.length = 0
})

test("the engine's page has a session of its own, kept on disk, with the app's permissions; its cache cleared there", async () => {
  const w = new EngineWindow({ settings: { get: () => ({ engine: { showWindow: false, consent: true } }) } })
  await w.open('http://127.0.0.1:7417/#agent=7417:token')
  const s = windows[0].opts.webPreferences.session
  assert.ok(s instanceof FakeSession)
  assert.equal(s.partition, 'persist:engine')
  assert.notEqual(s, electron.session.defaultSession)
  const asked = (p) => new Promise((resolve) => s.request(null, p, resolve))
  assert.equal(await asked('media'), false)
  assert.equal(await asked('geolocation'), false)
  assert.equal(await asked('fullscreen'), true)
  assert.equal(s.check(null, 'notifications'), false)
  await w.clearCache()
  assert.deepEqual([s.cleared, electron.session.defaultSession.cleared], [1, 0])
})

test("the graphics card's page (GPU.md GP15): never shown, in a session of its own with no permissions; as the app's last window emptied, not destroyed", async () => {
  const before = windows.length
  const w = new CardWindow()
  await w.open('http://127.0.0.1:5000/token/')
  const win = windows[before]
  assert.equal(win.opts.show, false)
  assert.equal(win.opts.webPreferences.backgroundThrottling, false)
  const s = win.opts.webPreferences.session
  assert.ok(!['default', 'persist:engine'].includes(s.partition))
  assert.equal(await new Promise((resolve) => s.request(null, 'clipboard-sanitized-write', resolve)), false)
  // Another window is there (the engine's, of the test above): it goes.
  await w.close()
  assert.equal(win.gone, true)
  await w.open('http://127.0.0.1:5001/token/')
  const next = windows.at(-1)
  assert.notEqual(next, win)
  for (const other of windows) if (other !== next) other.gone = true
  await w.close()
  assert.equal(next.gone, undefined)
  assert.equal(next.url, 'about:blank')
  // And the same window again for the next search.
  await w.open('http://127.0.0.1:5002/token/')
  assert.equal(windows.at(-1), next)
  assert.equal(next.url, 'http://127.0.0.1:5002/token/')
})
