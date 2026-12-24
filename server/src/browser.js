// SPDX-License-Identifier: AGPL-3.0-only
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
 * Whether the engine's page is drawn in software (GPU.md GP3): SCANLOCAL_ENGINE_GRAPHICS=software asks for it, for a
 * test that compares pictures or a computer whose graphics driver draws wrongly. Otherwise the graphics card, where
 * the browser will use one.
 */
export const softwareWanted = (env = process.env) => String(env.SCANLOCAL_ENGINE_GRAPHICS ?? '').toLowerCase() === 'software'

/**
 * Whether the browser's script compiler runs without its top tier: SCANLOCAL_ENGINE_TURBOFAN=off asks for it. In Chrome
 * 159 that tier now and then never finishes the engine's sketch solver, and the page freezes (STUDIO.md W68). Off,
 * the engine's own calculations are slower (docs/api/README.md). After a freeze it is off without being asked for (Engine).
 */
export const turbofanOff = (env = process.env) => String(env.SCANLOCAL_ENGINE_TURBOFAN ?? '').toLowerCase() === 'off'

/**
 * Settings › Engine › Engine graphics (GPU.md GP5): auto, the card where the browser will use one and software after a
 * page that did not come up on it or lost its graphics twice (GP4); card, never moved to software by the app; software,
 * always. SCANLOCAL_ENGINE_GRAPHICS=software outweighs the setting.
 */
export const GRAPHICS_CHOICES = ['auto', 'card', 'software']
export function graphicsChoice(settings, env = process.env) {
  if (softwareWanted(env)) return 'software'
  const c = settings?.engine?.graphics
  return GRAPHICS_CHOICES.includes(c) ? c : 'auto'
}

/**
 * Put into the engine's page once it pairs (GPU.md GP4): counts the graphics contexts the page loses and does not let
 * go of itself. Every WebGL canvas the page makes from now on, and those it has, are listened to; a loss asked for by
 * WEBGL_lose_context (a view let go, the probe above) is not counted. A WebGPU device lost for any reason but its own
 * destroy() is counted too. Only the page's own: a worker's device is not seen (the engine's search there falls back
 * to the processor by itself). Run again on the same page it changes nothing. Answers the count so far.
 */
export const GRAPHICS_WATCH = `(() => {
  const w = globalThis.__scan2cadGraphics ??= { lost: 0, deviceLost: 0 }
  if (!w.on) {
    w.on = true
    const watch = (c) => {
      if (!c || c.__scan2cadWatched || typeof c.addEventListener !== 'function') return
      c.__scan2cadWatched = true
      c.addEventListener('webglcontextlost', () => {
        if (c.__scan2cadLetGo) c.__scan2cadLetGo = false
        else w.lost++
      })
    }
    for (const C of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) {
      const p = C && C.prototype
      if (!p || typeof p.getContext !== 'function') continue
      const get = p.getContext
      p.getContext = function (type, ...rest) {
        const ctx = get.call(this, type, ...rest)
        if (ctx && /webgl/i.test(String(type))) watch(this)
        return ctx
      }
    }
    for (const G of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
      const p = G && G.prototype
      if (!p || typeof p.getExtension !== 'function') continue
      const ext = p.getExtension
      p.getExtension = function (name, ...rest) {
        const e = ext.call(this, name, ...rest)
        if (!e || String(name).toUpperCase() !== 'WEBGL_LOSE_CONTEXT' || e.__scan2cadWrapped) return e
        const canvas = this.canvas
        const lose = e.loseContext.bind(e)
        e.loseContext = () => {
          if (canvas) canvas.__scan2cadLetGo = true
          lose()
        }
        e.__scan2cadWrapped = true
        return e
      }
    }
    document.querySelectorAll('canvas').forEach(watch)
    const A = globalThis.GPUAdapter && globalThis.GPUAdapter.prototype
    if (A && typeof A.requestDevice === 'function') {
      const ask = A.requestDevice
      A.requestDevice = async function (...a) {
        const d = await ask.apply(this, a)
        d?.lost?.then((info) => {
          if (info?.reason !== 'destroyed') w.deviceLost++
        })
        return d
      }
    }
  }
  return w.lost + w.deviceLost
})()`

/**
 * What the browser is started with. It opens on a blank page and is sent to the engine's pairing link over the pipe
 * (AUDIT-2026-11-30 S6): the link carries the engine's token, and a command line is read by any user of the computer
 * on Linux and macOS (ps), while the token lets a program call any engine tool, past the job-folder fence.
 *
 * On the graphics card (GPU.md GP3): the page's WebGPU has the card's adapter, so the engine's searches run there,
 * and its WebGL draws on it. Software only when asked (software: true), as every start was before 14 December 2026.
 * Where there is no card the browser will use, Chromium draws in SwiftShader by itself, allowed by
 * --enable-unsafe-swiftshader, and the page has no WebGPU adapter: the engine's searches run on the processor.
 */
export function browserArgs({ profile, showWindow, software = false, plain = turbofanOff() }) {
  const args = [
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    // WebGL where there is no graphics card to use: SwiftShader, allowed explicitly.
    '--enable-unsafe-swiftshader',
    // Drawn in software only when asked: otherwise on the card.
    ...(software ? ['--use-angle=swiftshader'] : []),
    ...(plain ? ['--js-flags=--no-turbofan'] : []),
    '--window-size=1400,900',
  ]
  if (showWindow) args.push('--app=about:blank')
  else args.push('--headless=new', '--mute-audio', 'about:blank')
  return args
}

/**
 * What the engine's page draws with, read in the page (GPU.md GP4): its WebGPU adapter, which the engine's searches
 * run on, and its WebGL renderer, which draws the views. The WebGL context made to read it is let go at once.
 */
export const GRAPHICS_PROBE = `(async () => {
  const o = {}
  try {
    const a = navigator.gpu ? await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) : null
    o.webgpu = a ? { vendor: a.info?.vendor || null, architecture: a.info?.architecture || null, fallback: a.info?.isFallbackAdapter === true } : null
  } catch (e) { o.webgpu = null; o.webgpuError = String(e && e.message || e) }
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    const d = gl && gl.getExtension('WEBGL_debug_renderer_info')
    o.webgl = gl ? (d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch (e) { o.webgl = null }
  return o
})()`

/** Whether a WebGL renderer draws in software (SwiftShader, Microsoft's Basic Render Driver, llvmpipe). */
export const softwareRenderer = (r) => /swiftshader|basic render|llvmpipe|softpipe/i.test(String(r ?? ''))

/**
 * A WebGL renderer as a card's name: "ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti (0x00002C05) Direct3D11 vs_5_0 ps_5_0,
 * D3D11)" → "NVIDIA GeForce RTX 5070 Ti". A renderer not in ANGLE's form is given as it is.
 */
export function cardName(renderer) {
  const r = String(renderer ?? '').trim()
  if (!r) return null
  if (/swiftshader/i.test(r)) return 'SwiftShader'
  const m = r.match(/^ANGLE \((.*)\)$/)
  if (!m) return r
  // Split at the commas outside brackets: the vendor, the device, the backend.
  const parts = []
  let depth = 0
  let cur = ''
  for (const c of m[1]) {
    if (c === ',' && depth === 0) {
      parts.push(cur.trim())
      cur = ''
      continue
    }
    if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    cur += c
  }
  parts.push(cur.trim())
  // The device less its bracketed id and driver words, and the backend's words after it.
  let device = parts[1] ?? parts[0]
  let prev
  do {
    prev = device
    device = device.replace(/\s*\([^()]*\)/g, '')
  } while (device !== prev)
  device = device
    .replace(/^ANGLE \w+ Renderer:\s*/i, '')
    .replace(/\s+(Direct3D\d*|D3D\d*|OpenGL|Vulkan|Metal)(\s.*)?$/i, '')
    .trim()
  return device || r
}

/**
 * GRAPHICS_PROBE's answer in a line for the log (which stays English), and card: true where WebGL draws on a graphics
 * card and WebGPU has its adapter, false where the page draws in software, null where it could not be read. A refusal
 * (graphicsRefusal) is said after it, in words a person can act on.
 */
export function graphicsWords(g, refusal = null) {
  if (!g || (g.webgl == null && g.webgpu == null)) return { card: null, line: 'Engine graphics: not read (the page did not answer)' }
  const gpu = hasAdapter(g)
  const searches = gpu
    ? `WebGPU on ${[gpu.vendor, gpu.architecture].filter(Boolean).join(' ') || 'the card'}, for the engine's searches`
    : "no WebGPU adapter, so the engine's searches run on the processor"
  const after = refusal ? `. ${refusal.words}` : ''
  if (softwareRenderer(g.webgl)) return { card: false, line: `Engine graphics: software (${cardName(g.webgl)}); ${searches}${after}` }
  return { card: Boolean(gpu), line: `Engine graphics: ${cardName(g.webgl) ?? 'a graphics card'}; ${searches}${after}` }
}

/** The page's WebGPU adapter, if it is a card's (not the software fallback). */
const hasAdapter = (g) => (g?.webgpu && !g.webgpu.fallback ? g.webgpu : null)

/** A card's makers whose drivers the browser may refuse; anything else the system lists (a virtual adapter) is no card. */
const CARD_MAKERS = new Set(['nvidia', 'amd', 'intel', 'apple'])

/** Chromium's word for a feature it does not run on the card: "unavailable_software", "disabled_off", … */
const turnedOff = (status) => typeof status === 'string' && !status.startsWith('enabled')

/**
 * Why the page is not on the graphics card, where the browser chose so itself (GPU.md GP24): { kind, words }, or null.
 * g: GRAPHICS_PROBE's answer; features: the browser's own feature status (Chromium's chrome://gpu, over the pipe or
 * Electron's app.getGPUFeatureStatus()); cards: the system's graphics cards (hardware.js gpus: vendor, name, driver);
 * asked: software was asked for (the setting, the environment) or the app moved the page there itself, so not refused.
 *
 *   card    WebGL in software though the system has a card: the browser refused it, mostly for its driver (Chromium
 *           names it in chrome://gpu, "Problems detected", which is not readable from here).
 *   webgpu  WebGL on the card but WebGPU turned off for it: the engine's searches run on the processor. Not said on
 *           Linux, where headless WebGPU is off by default whatever the driver (GP7).
 */
export function graphicsRefusal({ g, features = null, cards = [], asked = false, platform = process.platform }) {
  if (asked || !g || (g.webgl == null && g.webgpu == null)) return null
  const real = (cards ?? []).filter((c) => c && CARD_MAKERS.has(c.vendor) && c.name)
  if (!real.length) return null
  const which = real.map((c) => `${c.name}${c.driver ? ` (driver ${c.driver})` : ''}`).join(', ')
  if (softwareRenderer(g.webgl) || turnedOff(features?.webgl)) {
    return { kind: 'card', words: `The browser would not draw on ${which}: it refuses some graphics drivers, mostly older ones, and updating the driver may let it` }
  }
  if (!hasAdapter(g) && turnedOff(features?.webgpu) && platform !== 'linux') {
    return { kind: 'webgpu', words: `The browser turned WebGPU off for ${which}: updating the driver may give the engine's searches the card` }
  }
  return null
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
    /** Moved to software by the app (useSoftware): the page did not come up on the card, or lost its graphics (GPU.md GP4). */
    this.fellBack = false
    /** Whether the running browser was started drawing in software; null while none runs. */
    this.startedSoftware = null
    /** Set once the page has frozen (engine.js): the browser started from then on has its compiler's top tier off (turbofanOff). */
    this.plain = false
    /** Whether the running browser was started so. */
    this.startedPlain = null
  }

  /** Whether the browser is (or is next) started without the compiler's top tier: asked for, or after a freeze. */
  get withoutTurbofan() {
    return this.plain || turbofanOff()
  }

  /** The engine graphics setting, the environment over it (GPU.md GP5): auto, card or software. */
  graphicsChoice() {
    return graphicsChoice(this.settings.get())
  }

  /** Whether the browser is (or is next) started drawing in software: asked for, or moved there under auto. */
  get software() {
    const c = this.graphicsChoice()
    return c === 'software' || (c === 'auto' && this.fellBack)
  }

  /** Whether the app may move the page to software by itself: not when the setting asks for the card. */
  mayFallBack() {
    return this.graphicsChoice() !== 'card'
  }

  /** Whether drawing in software was chosen (the setting, the environment, or the app's own move), not the browser's refusal (GP24). */
  softwareChosen() {
    return this.graphicsChoice() === 'software' || this.fellBack
  }

  /** The browser's own feature status, as chrome://gpu has it ({ webgl: 'enabled', webgpu: 'unavailable_software', … }); null if unread. */
  async gpuFeatures() {
    if (!(await this.alive())) return null
    const info = await this.cdp.send('SystemInfo.getInfo', {}, undefined, 5000).catch(() => null)
    return info?.gpu?.featureStatus ?? null
  }

  /** The browser stopped, to be started again drawing in software (GPU.md GP4): the page did not come up on the card, or lost its graphics. */
  async useSoftware() {
    this.fellBack = true
    await this.stop()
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
      // The engine graphics setting changed since it started: started again as it now asks.
      if (this.startedSoftware !== null && this.startedSoftware !== this.software) {
        this.log(`Engine graphics changed: starting the browser again${this.software ? ', drawing in software' : ', on the graphics card'}`)
        await this.stop()
      } else if (this.startedPlain !== null && this.startedPlain !== this.withoutTurbofan) {
        await this.stop()
      } else if (this.visible === showWindow) {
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
    const software = this.software
    const plain = this.withoutTurbofan
    const args = browserArgs({ profile: this.profile, showWindow, software, plain })
    this.log(`Starting ${showWindow ? 'visible' : 'headless'} browser${software ? ', drawing in software' : ''}${plain ? ', TurboFan off' : ''}: ${exe}`)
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
    this.startedSoftware = software
    this.startedPlain = plain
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

  /** Resolves once the page's own thread answers (pagewatch.js), however long that takes; rejects where there is none to ask. */
  async pulse() {
    if (!this.proc || !this.cdp || this.cdp.closed) throw new Error('the browser is not running')
    const { cdp } = this
    const page = await this.#page()
    if (!page) throw new Error('there is no page')
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })
    try {
      // Longer than any silence allowed: how long is too long is the asker's to say.
      await cdp.send('Runtime.evaluate', { expression: '1' }, sessionId, 3600 * 1000)
    } finally {
      cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {})
    }
  }

  /** The process the page runs in: of the browser's few, the one that has worked most. Null where it does not say. */
  async pagePid() {
    const { processInfo = [] } = (await this.cdp?.send('SystemInfo.getProcessInfo').catch(() => null)) ?? {}
    const pages = processInfo.filter((p) => p.type === 'renderer').sort((a, b) => b.cpuTime - a.cpuTime)
    return pages[0]?.id ?? null
  }

  /** The process that draws for the page, which it may wait for (threadtime.js). Null where the browser does not say. */
  async drawingPid() {
    const { processInfo = [] } = (await this.cdp?.send('SystemInfo.getProcessInfo').catch(() => null)) ?? {}
    return processInfo.find((p) => p.type === 'GPU')?.id ?? null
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
    this.startedSoftware = null
    this.startedPlain = null
  }
}
