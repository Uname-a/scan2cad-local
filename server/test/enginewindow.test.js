// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
  constructor(opts) {
    this.opts = opts
    windows.push(this)
    this.webContents = { setFrameRate() {}, setWindowOpenHandler() {}, on() {}, reload() {}, isCrashed: () => false, executeJavaScript: async () => null }
  }
  on() {}
  isDestroyed() {
    return false
  }
  async loadURL(url) {
    this.url = url
  }
  showInactive() {}
  destroy() {}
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
Module._load = load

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
