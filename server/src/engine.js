// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The engine: a private copy of banana-scan-mcp (its own port, token and
// config folder, so it never meets the copy an editor or Claude may run on
// 7317), started over stdio with the MCP SDK and serving the built app, plus
// the browser page paired to it. call() is the one door every stage and the
// LLM agent go through; it knows the server's two answers that are not
// results — a call still running ({ queued, job }) and a page gone.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import fs from 'node:fs'
import { ENGINE_DIST, ENGINE_PORT, HOST, JOBS_DIR, MCP_BIN, MCP_CONFIG_DIR } from './config.js'
import { BrowserHost } from './browser.js'

export class EngineError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.code = code
    this.detail = detail
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** An MCP tool result as { json, text, images, isError }. */
export function parseResult(res) {
  const texts = []
  const images = []
  for (const c of res?.content ?? []) {
    if (c.type === 'text') texts.push(c.text)
    else if (c.type === 'image') images.push({ mime: c.mimeType || 'image/png', data: c.data })
  }
  const text = texts.join('\n')
  let json = res?.structuredContent ?? null
  if (json === null && text) {
    try {
      json = JSON.parse(text)
    } catch {
      /* plain text */
    }
  }
  return { json, text, images, isError: Boolean(res?.isError) }
}

function errorOf(parsed) {
  const j = parsed.json
  const e = j?.error ?? j
  const code = (e && typeof e === 'object' && e.code) || 'error'
  const message = (e && typeof e === 'object' && e.message) || parsed.text || 'Tool call failed'
  return new EngineError(code, message, j)
}

const PAGE_GONE = /no banana scan page is connected|needs the banana scan page|page is not connected|no page/i

/**
 * What of the service's environment the engine's server is given: what Node
 * and the system need to run it (the path, the temporary and home folders,
 * the locale, a display on Linux), and its own BANANA_SCAN_MCP_ settings —
 * nothing else, so no API key in the environment reaches it (AUDIT S8).
 */
const ENGINE_ENV = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE',
  'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'HOMEDRIVE', 'HOMEPATH',
  'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TZ',
  'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
])
export function engineEnv(env) {
  const out = {}
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue
    if (ENGINE_ENV.has(k.toUpperCase()) || k.startsWith('BANANA_SCAN_MCP_')) out[k] = v
  }
  return out
}

export class Engine {
  constructor({ settings, log = () => {}, port = ENGINE_PORT, outDir = JOBS_DIR, pageHost = null }) {
    this.settings = settings
    this.log = log
    this.port = port
    this.outDir = outDir
    this.client = null
    this.transport = null
    this.tools = new Map()
    // The page lives in our own Chrome, or — in the desktop app — in a hidden Electron window.
    this.browser = pageHost ?? new BrowserHost({ settings, log })
    this.starting = null
    this.pairing = null
    this.lastStatus = null
  }

  get token() {
    return this.settings.get().engine.token
  }

  /** An HTML file printed to a PDF by the page host (the app's window, or Chrome): its bytes. */
  async printPdf(file) {
    if (typeof this.browser.printPdf !== 'function') throw new Error('this page host cannot print')
    return this.browser.printPdf(file)
  }

  pairingLink() {
    return `http://${HOST}:${this.port}/#agent=${this.port}:${this.token}`
  }

  async start() {
    if (this.client) return
    if (this.starting) return this.starting
    this.starting = (async () => {
      if (!fs.existsSync(MCP_BIN)) throw new Error(`Banana Scan's agent server is missing (${MCP_BIN}). Run setup.ps1.`)
      if (!fs.existsSync(`${ENGINE_DIST}/index.html`)) throw new Error('Banana Scan is not built (engine/dist). Run setup.ps1.')
      fs.mkdirSync(MCP_CONFIG_DIR, { recursive: true })
      fs.mkdirSync(this.outDir, { recursive: true })
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [MCP_BIN, '--serve', ENGINE_DIST, '--port', String(this.port), '--out', this.outDir, '--answer-within', '40', '--no-update', '--tools', 'full'],
        env: {
          ...engineEnv(process.env),
          BANANA_SCAN_MCP_TOKEN: this.token,
          BANANA_SCAN_MCP_CONFIG_DIR: MCP_CONFIG_DIR,
          BANANA_SCAN_MCP_HOST: HOST,
          // Inside Electron, process.execPath is the app: run it as plain Node.
          ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
        },
        stderr: 'pipe',
      })
      transport.stderr?.on('data', (b) => {
        for (const line of String(b).split(/\r?\n/)) if (line.trim()) this.log(`[engine] ${line.trim()}`)
      })
      const client = new Client({ name: 'scanlocal', version: '0.1.0' })
      client.onclose = () => {
        this.log('Engine server closed')
        this.client = null
      }
      await client.connect(transport)
      this.client = client
      this.transport = transport
      await this.refreshTools()
      client.setNotificationHandler?.(
        (await import('@modelcontextprotocol/sdk/types.js')).ToolListChangedNotificationSchema,
        () => this.refreshTools().catch(() => {}),
      )
      this.log(`Engine server up on ${HOST}:${this.port}`)
    })()
    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  async refreshTools() {
    const out = []
    let cursor
    do {
      const page = await this.client.listTools(cursor ? { cursor } : {})
      out.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    this.tools = new Map(out.map((t) => [t.name, t]))
    return out
  }

  hasTool(name) {
    return this.tools.has(name)
  }

  /** Whether a tool's input takes a property — schemas differ between builds. */
  takes(name, prop) {
    return Boolean(this.tools.get(name)?.inputSchema?.properties?.[prop])
  }

  async status() {
    await this.start()
    const r = parseResult(await this.client.callTool({ name: 'bananascan_status', arguments: {} }))
    this.lastStatus = r.json
    return r.json
  }

  /**
   * A paired, connected page — starting the browser if need be. Callers at
   * the same time share one start: a second open would load the page again,
   * aborting the first load or wiping a project a job had just opened in it
   * (the app starts the engine at launch while a change may already wait).
   */
  ensurePage(opts) {
    this.pairing ??= this.#ensurePage(opts).finally(() => {
      this.pairing = null
    })
    return this.pairing
  }

  async #ensurePage({ timeoutMs = 90000 } = {}) {
    await this.start()
    let st = await this.status()
    if (st?.connected) return st
    if (!this.settings.get().engine.consent) {
      throw new EngineError('consent', 'The engine page needs your consent first: open the service in your browser and press "Start engine".')
    }
    const link = this.pairingLink()
    this.log('Opening the Banana Scan page and pairing it')
    await this.browser.open(link)
    const until = Date.now() + timeoutMs
    while (Date.now() < until) {
      try {
        await this.browser.acceptAgentWarning()
      } catch {
        /* the page is still loading */
      }
      st = await this.status()
      if (st?.connected) {
        await this.refreshTools()
        this.log(`Page connected (Banana Scan ${st.page?.version ?? ''}, ${this.tools.size} tools)`)
        return st
      }
      await sleep(1000)
    }
    throw new EngineError('no_page', `The Banana Scan page did not connect within ${Math.round(timeoutMs / 1000)} s.`)
  }

  async #raw(name, args, timeoutMs) {
    if (!this.client) await this.start()
    return parseResult(await this.client.callTool({ name, arguments: args ?? {} }, undefined, { timeout: timeoutMs, resetTimeoutOnProgress: true }))
  }

  /**
   * Call a tool and return { json, text, images }. A queued answer is waited
   * for (never sent again); a lost page is paired again and the call retried
   * once. Refusals throw EngineError with the tab's code.
   */
  async call(name, args = {}, { timeoutMs = 30 * 60 * 1000, signal } = {}) {
    let retried = false
    for (;;) {
      if (signal?.aborted) throw new EngineError('cancelled', 'Cancelled')
      let r = await this.#raw(name, args, 120000)
      if (r.isError) {
        const err = errorOf(r)
        if (!retried && (err.code === 'unavailable' || err.code === 'no_page') && PAGE_GONE.test(err.message)) {
          retried = true
          this.log(`Page lost during ${name}; pairing again`)
          await this.ensurePage()
          continue
        }
        throw err
      }
      if (r.json?.queued && r.json?.job) r = await this.#waitJob(r.json.job, timeoutMs, signal)
      return r
    }
  }

  async #waitJob(job, timeoutMs, signal) {
    const until = Date.now() + timeoutMs
    while (Date.now() < until) {
      if (signal?.aborted) throw new EngineError('cancelled', 'Cancelled')
      const r = await this.#raw('bananascan_wait', { for: 'job', job, timeoutSeconds: 40 }, 90000)
      if (r.isError) throw errorOf(r)
      const j = r.json ?? {}
      if (j.state === 'running') continue
      if (j.error) throw new EngineError(j.error.code || 'error', j.error.message || 'Job failed', j)
      const result = j.result
      const text = typeof result === 'string' ? result : JSON.stringify(result ?? null)
      return { json: result ?? null, text, images: r.images, isError: false }
    }
    throw new EngineError('timeout', `Job ${job} still running after ${Math.round(timeoutMs / 60000)} min`)
  }

  async stop() {
    await this.browser.stop().catch(() => {})
    try {
      await this.client?.close()
    } catch {
      /* already closed */
    }
    this.client = null
  }
}
