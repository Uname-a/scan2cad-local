// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The browser that hosts the Banana Scan page. Banana Scan does its scan
// work in a page (WebGL, workers, WebAssembly), so the service keeps one
// Chrome or Edge of its own — headless unless the person wants to watch —
// with its own profile, paired to the service's engine server. The page's
// "your data leaves this computer" warning is accepted here only after the
// person accepted the same warning in the service's UI (settings.engine.consent).

import fs from 'node:fs'
import { spawn } from 'node:child_process'
import WebSocket from 'ws'
import { BROWSER_PROFILE, CDP_PORT, HOST } from './config.js'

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

export function findBrowser(preferred) {
  if (preferred && fs.existsSync(preferred)) return preferred
  return CANDIDATES.find((p) => p && fs.existsSync(p)) || null
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export class BrowserHost {
  constructor({ settings, log = () => {}, cdpPort = CDP_PORT, profile = BROWSER_PROFILE }) {
    this.settings = settings
    this.log = log
    this.cdpPort = cdpPort
    this.profile = profile
    this.proc = null
    this.visible = null
  }

  async #targets() {
    try {
      const r = await fetch(`http://${HOST}:${this.cdpPort}/json/list`, { signal: AbortSignal.timeout(1500) })
      return r.ok ? await r.json() : null
    } catch {
      return null
    }
  }

  async alive() {
    return (await this.#targets()) !== null
  }

  /** Start the browser at `url`, or point the running one's page at it. */
  async open(url) {
    const showWindow = Boolean(this.settings.get().engine.showWindow)
    if (await this.alive()) {
      if (this.visible === showWindow) {
        const page = await this.#page()
        if (page) {
          await this.#send(page, 'Page.navigate', { url })
          return
        }
      } else {
        await this.stop()
      }
    }
    const exe = findBrowser(this.settings.get().engine.browserPath)
    if (!exe) throw new Error('No Chrome or Edge found. Install Chrome, or set its path under Settings → Engine.')
    fs.mkdirSync(this.profile, { recursive: true })
    const args = [
      `--remote-debugging-port=${this.cdpPort}`,
      `--remote-debugging-address=${HOST}`,
      `--user-data-dir=${this.profile}`,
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
    if (showWindow) args.push(`--app=${url}`)
    else args.push('--headless=new', '--mute-audio', url)
    this.log(`Starting ${showWindow ? 'visible' : 'headless'} browser: ${exe}`)
    this.proc = spawn(exe, args, { stdio: 'ignore', detached: false, windowsHide: !showWindow })
    this.proc.on('exit', (code) => {
      this.log(`Browser exited (${code ?? 'signal'})`)
      this.proc = null
    })
    this.visible = showWindow
    for (let i = 0; i < 40 && !(await this.alive()); i++) await sleep(250)
    if (!(await this.alive())) throw new Error('The browser started but its debug port never answered.')
  }

  async #page() {
    const list = (await this.#targets()) ?? []
    return list.find((t) => t.type === 'page' && /#agent=|127\.0\.0\.1|localhost/.test(t.url)) || list.find((t) => t.type === 'page') || null
  }

  /**
   * An HTML file printed to PDF in a tab of its own (CDP Page.printToPDF):
   * opened, waited on until it has loaded, printed, closed.
   */
  async printPdf(file) {
    if (!(await this.alive())) throw new Error('the browser is not running')
    const url = `file:///${file.replace(/\\/g, '/').replace(/^\/+/, '')}`
    const r = await fetch(`http://${HOST}:${this.cdpPort}/json/new?${encodeURI(url)}`, { method: 'PUT' })
    if (!r.ok) throw new Error(`no tab to print in (${r.status})`)
    const tab = await r.json()
    try {
      for (let i = 0; i < 100; i++) {
        const s = await this.#send(tab, 'Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })
        if (s?.result?.value === 'complete') break
        await sleep(100)
      }
      const out = await this.#send(tab, 'Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, 60000)
      return Buffer.from(out.data, 'base64')
    } finally {
      await fetch(`http://${HOST}:${this.cdpPort}/json/close/${tab.id}`).catch(() => {})
    }
  }

  #send(target, method, params = {}, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false })
      const timer = setTimeout(() => {
        ws.terminate()
        reject(new Error(`CDP ${method} timed out`))
      }, timeoutMs)
      ws.on('open', () => ws.send(JSON.stringify({ id: 1, method, params })))
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw))
        if (msg.id !== 1) return
        clearTimeout(timer)
        ws.close()
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      })
      ws.on('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
    })
  }

  /** Evaluate an expression in the Banana Scan page; null without one. */
  async evaluate(expression) {
    const page = await this.#page()
    if (!page) return null
    const r = await this.#send(page, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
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
      p.kill()
      for (let i = 0; i < 20 && this.proc; i++) await sleep(100)
    } else if (await this.alive()) {
      // A browser left from an earlier run of the service: close it through CDP.
      try {
        const r = await fetch(`http://${HOST}:${this.cdpPort}/json/version`)
        const v = await r.json()
        await this.#send({ webSocketDebuggerUrl: v.webSocketDebuggerUrl }, 'Browser.close')
      } catch {
        /* already gone */
      }
    }
    this.proc = null
    this.visible = null
  }
}
