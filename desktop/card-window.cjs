// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The page a cleanup's neighbour searches run on (GPU.md GP15): the service's
// own (server/src/cloud/cardpage.js), in a window never shown. It draws
// nothing; it is there for its WebGPU, which reaches any maker's card. It
// offers what the service's CardHost expects: open(url), close().

const { BrowserWindow, session } = require('electron')
const { sameOrigin } = require('./origin.cjs')

/** A session of its own, in memory: neither the app's windows' cookies nor the engine page's storage. */
const CARD_PARTITION = 'scan2cad-card'
let guarded = false

function cardSession() {
  const s = session.fromPartition(CARD_PARTITION)
  if (!guarded) {
    s.setPermissionRequestHandler((_contents, _permission, done) => done(false))
    s.setPermissionCheckHandler(() => false)
    guarded = true
  }
  return s
}

class CardWindow {
  constructor() {
    this.win = null
    this.origin = null
  }

  async open(url) {
    this.origin = new URL(url).origin
    if (!this.win || this.win.isDestroyed()) {
      this.win = new BrowserWindow({
        width: 200,
        height: 100,
        show: false,
        title: 'Scan2CAD Local — graphics card',
        webPreferences: {
          session: cardSession(),
          // Never shown, it must keep working at full speed.
          backgroundThrottling: false,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
        },
      })
      const wc = this.win.webContents
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      for (const ev of ['will-navigate', 'will-redirect']) {
        wc.on(ev, (e, to) => {
          if (!sameOrigin(to, this.origin)) e.preventDefault()
        })
      }
    }
    await this.win.loadURL(url)
  }

  /**
   * The page let go. As the app's last window (its own closed to the tray) it is emptied and kept: destroyed, the app
   * would quit with it, as with the engine's (engine-window.cjs).
   */
  async close() {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (BrowserWindow.getAllWindows().some((w) => w !== win && !w.isDestroyed())) {
      this.win = null
      win.destroy()
    } else await win.loadURL('about:blank').catch(() => {})
  }
}

module.exports = { CardWindow }
