// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The browser that hosts the Banana Scan page when the service runs on its
// own (the desktop app hosts it in a window of its own). Banana Scan does its
// scan work in a page (WebGL, workers, WebAssembly), so the service keeps one
// Chrome or Edge of its own — headless unless the person wants to watch —
// with its own profile, paired to the service's engine server. The page's
// "your data leaves this computer" warning is accepted here only after the
// person accepted the same warning in the service's UI (settings.engine.consent).
//
// The service drives it through the DevTools protocol over a pipe the browser
// is started with (--remote-debugging-pipe), not over a debug port: a port
// would let any program or user on the computer drive this browser and read
// local files through it (AUDIT S7). The pipe is the service's alone, and the
// browser closes when it does.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { BROWSER_PROFILE } from './config.js'

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA || ''}/Google/Chrome/Application/chrome.exe`,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

/** The names a Chrome, Chromium or Edge program goes by. */
const BROWSER_NAMES = new Set(['chrome', 'chrome.exe', 'msedge', 'msedge.exe', 'chromium', 'chromium.exe', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'google chrome', 'microsoft-edge', 'microsoft-edge-stable', 'microsoft edge'])

/** Whether a path names a browser the service may start: a file called as Chrome, Chromium or Edge are (AUDIT S7). */
export function isBrowserFile(p) {
  return BROWSER_NAMES.has(path.basename(String(p)).toLowerCase())
}

/** The browser to start: the one set in Settings, if it is a browser that is there, else the first found. */
export function findBrowser(preferred) {
  if (preferred && isBrowserFile(preferred) && fs.existsSync(preferred)) return preferred
  return CANDIDATES.find((p) => p && fs.existsSync(p)) || null
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * What the browser is started with. It opens on a blank page and is sent to the engine's pairing link over the pipe
 * (AUDIT-2026-11-30 S6): the link carries the engine's token, and a command line is read by any user of the computer
 * on Linux and macOS (ps), while the token lets a program call any engine tool, past the job-folder fence.
 */
export function browserArgs({ profile, showWindow }) {
  const args = [
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    // WebGL without a GPU in headless mode: SwiftShader, allowed explicitly.
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--window-size=1400,900',
  ]
  if (showWindow) args.push('--app=about:blank')
  else args.push('--headless=new', '--mute-audio', 'about:blank')
  return args
}

/**
 * A page that sends the browser on to `url`, in a folder of its own only this user can read (AUDIT-2026-11-30 S6):
 * the person's browser is started on this file, not on the address, which carries the service's token. As Jupyter
 * does. { file, remove() }; the file is not needed once the browser has read it.
 */
export function redirectPage(url, { tmp = os.tmpdir() } = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'scan2cad-open-'))
  const file = path.join(dir, 'open.html')
  const href = String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${href}"><title>Scan2CAD Local</title></head>
<body><a href="${href}">Scan2CAD Local</a><script>location.replace(document.querySelector('a').href)</script></body></html>
`
  fs.writeFileSync(file, html, { mode: 0o600 })
  const remove = () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      /* held open: the system's temporary folder is emptied in time */
    }
  }
  return { file, remove }
}

/**
 * The DevTools protocol over the browser's pipe: each message JSON, ended by
 * a NUL byte, commands written to its fd 3 and answers read from its fd 4. A
 * page is spoken to through a session of its own (flat mode).
 */
export class PipeCdp {
  constructor(write, read) {
    this.write = write
    this.nextId = 1
    this.pending = new Map()
    this.closed = false
    let buf = Buffer.alloc(0)
    read.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
      for (let end = buf.indexOf(0); end >= 0; end = buf.indexOf(0)) {
        const text = buf.subarray(0, end).toString('utf8')
        buf = buf.subarray(end + 1)
        let msg
        try {
          msg = JSON.parse(text)
        } catch {
          continue
        }
        // An event (no id): to whoever listens (the window's browser test), else dropped.
        if (msg.id === undefined) {
          this.onEvent?.(msg)
          continue
        }
        const wait = this.pending.get(msg.id)
        if (!wait) continue
        this.pending.delete(msg.id)
        clearTimeout(wait.timer)
        if (msg.error) wait.reject(new Error(msg.error.message))
        else wait.resolve(msg.result)
      }
    })
    const gone = () => this.close(new Error('the browser closed'))
    read.on('close', gone)
    read.on('error', gone)
    write.on('error', gone)
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 8000) {
    if (this.closed) return Promise.reject(new Error('the browser is not running'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} timed out`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.write.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`)
    })
  }

  close(err = new Error('closed')) {
    if (this.closed) return
    this.closed = true
    for (const w of this.pending.values()) {
      clearTimeout(w.timer)
      w.reject(err)
    }
    this.pending.clear()
  }
}

export class BrowserHost {
  constructor({ settings, log = () => {}, profile = BROWSER_PROFILE }) {
    this.settings = settings
    this.log = log
    this.profile = profile
    this.proc = null
    this.cdp = null
    this.visible = null
  }

  async alive() {
    if (!this.proc || !this.cdp || this.cdp.closed) return false
    try {
      await this.cdp.send('Browser.getVersion', {}, undefined, 1500)
      return true
    } catch {
      return false
    }
  }

  /** Start the browser at `url`, or point the running one's page at it. */
  async open(url) {
    const showWindow = Boolean(this.settings.get().engine.showWindow)
    if (await this.alive()) {
      if (this.visible === showWindow) {
        if (await this.#page()) {
          await this.#navigate(url)
          return
        }
      } else {
        await this.stop()
      }
    }
    const exe = findBrowser(this.settings.get().engine.browserPath)
    if (!exe) throw new Error('No Chrome or Edge found. Install Chrome, or set its path under Settings → Engine.')
    fs.mkdirSync(this.profile, { recursive: true })
    const args = browserArgs({ profile: this.profile, showWindow })
    this.log(`Starting ${showWindow ? 'visible' : 'headless'} browser: ${exe}`)
    const proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: false, windowsHide: !showWindow })
    this.proc = proc
    this.cdp = new PipeCdp(proc.stdio[3], proc.stdio[4])
    proc.on('exit', (code) => {
      this.log(`Browser exited (${code ?? 'signal'})`)
      if (this.proc === proc) {
        this.proc = null
        this.cdp?.close(new Error('the browser exited'))
      }
    })
    this.visible = showWindow
    for (let i = 0; i < 40 && !(await this.alive()); i++) await sleep(250)
    if (!(await this.alive())) throw new Error('The browser started but never answered on its pipe.')
    // Started on a blank page, then sent to the pairing link over the pipe: the link carries the engine's token (AUDIT-2026-11-30 S6).
    await this.#navigate(url)
  }

    /** The page pointed at `url` over the pipe, made when the browser shows none yet. */
  async #navigate(url) {
    const page = await this.#page()
    if (page) await this.#inPage(page, (send) => send('Page.navigate', { url }))
    else await this.cdp.send('Target.createTarget', { url })
  }

  /** The Banana Scan page: the one paired with the engine, else the first. */
  async #page() {
    const { targetInfos = [] } = (await this.cdp.send('Target.getTargets')) ?? {}
    const pages = targetInfos.filter((t) => t.type === 'page')
    return pages.find((t) => /#agent=|127\.0\.0\.1|localhost/.test(t.url)) || pages[0] || null
  }

  /** Run `job` with a send bound to a session on the target, the session let go after. */
  async #inPage(target, job) {
    const { sessionId } = await this.cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
    try {
      return await job((method, params, timeoutMs) => this.cdp.send(method, params, sessionId, timeoutMs))
    } finally {
      await this.cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {})
    }
  }

  /**
   * An HTML file printed to PDF in a tab of its own (CDP Page.printToPDF):
   * opened, waited on until it has loaded, printed, closed.
   */
  async printPdf(file) {
    if (!(await this.alive())) throw new Error('the browser is not running')
    // Made a URL by the platform's rules: a space, a # or a % in the path encoded.
    const url = pathToFileURL(path.resolve(file)).href
    const { targetId } = await this.cdp.send('Target.createTarget', { url })
    try {
      return await this.#inPage({ targetId }, async (send) => {
        // Loaded: the file itself, not the blank page a new tab starts on, which is "complete" at once and printed
        // blank (a cleanup's report came out an empty page).
        for (let i = 0; i < 100; i++) {
          const s = await send('Runtime.evaluate', { expression: "location.protocol === 'file:' && document.readyState === 'complete'", returnByValue: true })
          if (s?.result?.value === true) break
          await sleep(100)
        }
        const out = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, 60000)
        return Buffer.from(out.data, 'base64')
      })
    } finally {
      await this.cdp.send('Target.closeTarget', { targetId }).catch(() => {})
    }
  }

  /** Evaluate an expression in the Banana Scan page; null without one. */
  async evaluate(expression) {
    if (!(await this.alive())) return null
    const page = await this.#page()
    if (!page) return null
    const r = await this.#inPage(page, (send) => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))
    return r?.result?.value ?? null
  }

  /** Press "Connect the agent" when the page asks and the person consented. */
  async acceptAgentWarning() {
    if (!this.settings.get().engine.consent) return 'no-consent'
    return this.evaluate(`(() => {
      const b = document.querySelector('[data-test="agent-data-accept"]');
      if (!b) return 'none';
      b.click();
      return 'clicked';
    })()`)
  }

  async stop() {
    const p = this.proc
    if (p) {
      // Asked to close, then made to: a browser that holds its profile blocks the next start.
      await this.cdp?.send('Browser.close', {}, undefined, 3000).catch(() => {})
      for (let i = 0; i < 20 && this.proc; i++) await sleep(100)
      if (this.proc) p.kill()
      for (let i = 0; i < 20 && this.proc; i++) await sleep(100)
    }
    this.cdp?.close()
    this.proc = null
    this.cdp = null
    this.visible = null
  }
}
