// SPDX-License-Identifier: AGPL-3.0-only
// The Banana Scan page in a window of the app itself — hidden unless the
// person wants to watch — instead of a separate Chrome. It offers what the
// service's Engine expects of a page host: open(url), acceptAgentWarning(),
// evaluate(), alive(), stop(), and pulse(), pagePid() and drawingPid() for its
// watch over a page that freezes.

const { app, BrowserWindow, session, shell } = require('electron')
const { sameOrigin } = require('./origin.cjs')

/**
 * The engine page's session, apart from the app's windows' (AUDIT-2026-11-30 S4). Those keep the service's token in
 * a cookie, and a cookie for 127.0.0.1 goes to every port there: in the same session the engine's page could send
 * requests to the service with it. Kept on disk, as the page's own storage was before.
 */
const ENGINE_PARTITION = 'persist:engine'
/** What a page may be granted, as for the app's own windows (main.cjs): a copy to the clipboard, full screen, the 3D view's pointer lock. */
const PERMITTED = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock'])
let guarded = false

function engineSession() {
  const s = session.fromPartition(ENGINE_PARTITION)
  if (!guarded) {
    s.setPermissionRequestHandler((_contents, permission, done) => done(PERMITTED.has(permission)))
    s.setPermissionCheckHandler((_contents, permission) => PERMITTED.has(permission))
    guarded = true
  }
  return s
}

class EngineWindow {
  constructor({ settings, log = () => {}, icon }) {
    this.settings = settings
    this.log = log
    this.icon = icon
    this.win = null
    this.origin = null
    /** Set once the page has frozen (the service's engine.js): its window from then on has the script compiler's top tier off. */
    this.plain = false
    /** Whether the window there is was made so. */
    this.madePlain = false
  }

  /** Without the compiler's top tier: after a freeze, or SCANLOCAL_ENGINE_TURBOFAN=off (the service's browser.js turbofanOff). */
  get withoutTurbofan() {
    return this.plain || String(process.env.SCANLOCAL_ENGINE_TURBOFAN ?? '').toLowerCase() === 'off'
  }

  /** Whether the window there is can show the page as it is wanted now: on screen or off, with or without that tier. */
  #fits() {
    return Boolean(this.win && !this.win.isDestroyed() && this.visible === this.#wantVisible() && this.madePlain === this.withoutTurbofan)
  }

  #wantVisible() {
    return Boolean(this.settings.get().engine.showWindow || this.forceVisible)
  }

  #ensure() {
    const visible = this.#wantVisible()
    if (this.win && !this.win.isDestroyed()) {
      if (this.#fits()) return this.win
      // Offscreen and on-screen are different kinds of window, and a page's compiler is set as its window is made: make the other kind.
      this.quitting = true
      this.win.destroy()
      this.quitting = false
    }
    this.visible = visible
    this.madePlain = this.withoutTurbofan
    this.win = new BrowserWindow({
      width: 1400,
      height: 900,
      show: false,
      title: 'Scan2CAD Local — engine',
      icon: this.icon,
      autoHideMenuBar: true,
      webPreferences: {
        session: engineSession(),
        // Hidden, the page renders offscreen: a window never shown gets no animation
        // frames, and Banana Scan's viewport work waits on them.
        offscreen: !visible,
        // A hidden page must keep working at full speed: the scan work runs in it.
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        // For this page's process alone: the app's own windows keep their speed.
        ...(this.madePlain ? { additionalArguments: ['--js-flags=--no-turbofan'] } : {}),
      },
    })
    const wc = this.win.webContents
    if (!visible) wc.setFrameRate(30)
    // The engine page stays on the engine; anything else opens outside.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url)
      return { action: 'deny' }
    })
    for (const ev of ['will-navigate', 'will-redirect']) {
      wc.on(ev, (e, url) => {
        if (this.origin && !sameOrigin(url, this.origin)) e.preventDefault()
      })
    }
    // Closing the engine window hides it; the app keeps its engine.
    this.win.on('close', (e) => {
      if (!this.quitting) {
        e.preventDefault()
        this.win.hide()
      }
    })
    wc.on('render-process-gone', (_e, d) => this.log(`Engine page crashed (${d.reason}); it is reopened on the next call`))
    return this.win
  }

  async open(url) {
    this.origin = new URL(url).origin
    this.lastUrl = url
    // A window blanked for an engine switch loads the page anew: no reload after.
    const fresh = this.blanked || !this.#fits()
    this.blanked = false
    const win = this.#ensure()
    if (this.visible) win.showInactive()
    this.log(`Loading the engine page${this.visible ? ' (window shown)' : ' (offscreen)'}${this.madePlain ? ', TurboFan off' : ''}`)
    await win.loadURL(url)
    // On a page already open, a hash-only change (the pairing link) does not reload: make it.
    if (!fresh) win.webContents.reload()
  }

  async alive() {
    return Boolean(this.win && !this.win.isDestroyed() && !this.win.webContents.isCrashed())
  }

  /** Software asked for (Settings › Engine › Engine graphics, or the environment): taken as the app started (main.cjs). */
  softwareChosen() {
    return String(process.env.SCANLOCAL_ENGINE_GRAPHICS ?? '').toLowerCase() === 'software' || this.settings.get().engine?.graphics === 'software'
  }

  /** Chromium's own feature status for the app's drawing ({ webgl: 'enabled', … }), as the service's browser gives it (GPU.md GP24). */
  async gpuFeatures() {
    return app.getGPUFeatureStatus?.() ?? null
  }

  async evaluate(expression) {
    if (!(await this.alive())) return null
    return this.win.webContents.executeJavaScript(expression, true)
  }

  /** Resolves once the page's own thread answers (the service's pagewatch.js), however long that takes; rejects where there is no page. */
  async pulse() {
    if (!(await this.alive())) throw new Error('there is no page')
    await this.win.webContents.executeJavaScript('1')
  }

  /** The process the page runs in, null where there is none. */
  async pagePid() {
    return (await this.alive()) ? this.win.webContents.getOSProcessId() || null : null
  }

  /** The process that draws for the app's pages, this one's too, null where it is not told. */
  async drawingPid() {
    return app.getAppMetrics?.().find((p) => p.type === 'GPU')?.pid ?? null
  }

  /** An HTML file printed to PDF in a hidden window of its own: its bytes. */
  async printPdf(file) {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, spellcheck: false } })
    try {
      await win.loadFile(file)
      return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })
    } finally {
      win.destroy()
    }
  }

  async acceptAgentWarning() {
    if (!this.settings.get().engine.consent) return 'no-consent'
    return this.evaluate(`(() => {
      const b = document.querySelector('[data-test="agent-data-accept"]');
      if (!b) return 'none';
      b.click();
      return 'clicked';
    })()`)
  }

  /** Bring the engine on screen: an offscreen page is opened again in a visible
   *  window (the engine pairs it again on its next call). */
  show() {
    this.forceVisible = true
    if (this.win && !this.win.isDestroyed() && this.visible) this.win.show()
    else if (this.lastUrl) this.open(this.lastUrl).catch((e) => this.log(`Engine window: ${e.message}`))
  }

  /** Take the engine off screen again after a part was edited in it by hand, unless Settings keeps it shown. */
  hide() {
    this.forceVisible = false
    if (this.win && !this.win.isDestroyed() && this.visible && !this.#wantVisible() && this.lastUrl) this.open(this.lastUrl).catch((e) => this.log(`Engine window: ${e.message}`))
  }

  /** The page's cached files dropped: after an engine update the new page is served at the old one's address. */
  async clearCache() {
    await engineSession().clearCache()
  }

  /**
   * The page closed. restarting (an engine update switching engines): the window kept, emptied, for the next open —
   * destroyed, it could be the app's last window, and the app would quit with it (hidden, or in the tray).
   */
  async stop({ restarting = false } = {}) {
    if (restarting && this.win && !this.win.isDestroyed()) {
      this.blanked = true
      await this.win.loadURL('about:blank').catch(() => {})
      return
    }
    if (this.win && !this.win.isDestroyed()) {
      this.quitting = true
      this.win.destroy()
    }
    this.win = null
    this.quitting = false
  }
}

module.exports = { EngineWindow }
