// SPDX-License-Identifier: AGPL-3.0-only
// The engine: a private copy of banana-scan-mcp (its own port, token and
// config folder, so it never meets the copy an editor or Claude may run on
// 7317), started over stdio with the MCP SDK and serving the built app, plus
// the browser page paired to it. call() is the one door every stage and the
// LLM agent go through; it knows the server's two answers that are not
// results — a call still running ({ queued, job }) and a page gone.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { ENGINE_DIR, ENGINE_OUT_DIR, ENGINE_PORT, HOST, MCP_CONFIG_DIR, engineDist, mcpBin } from './config.js'
import { BrowserHost, GRAPHICS_PROBE, GRAPHICS_WATCH, graphicsRefusal, graphicsWords } from './browser.js'
import { detectHardware } from './hardware.js'
import { inTime } from './steplimit.js'
import { HOLDS_PAGE, PageWatch, SILENT_HOLDING_MS, SILENT_MS, SILENT_STOPPED_MS, toolLimit } from './pagewatch.js'
import { threadLook } from './threadtime.js'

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

export function errorOf(parsed) {
  const j = parsed.json
  const e = j?.error ?? j
  // The engine's server answers a refusal as text, "code: message" (its mcp.js failure): the code read from there too,
  // else a lost page was never paired again (CLEANUP.md K77). Its words to an agent on how to pair a page, with the
  // pairing token, are not the person's to read: cut off.
  const said = !(e && typeof e === 'object') ? /^([a-z][a-z0-9_]{1,40}): /.exec(parsed.text ?? '') : null
  const code = (e && typeof e === 'object' && e.code) || said?.[1] || 'error'
  const message = String((e && typeof e === 'object' && e.message) || parsed.text || 'Tool call failed').replace(/;?\s*bananascan_open opens one\.[\s\S]*$/, '.')
  return new EngineError(code, message, j)
}

/** What an engine older than the one that saved a project says of it (its project.newer). */
const NEWER_PROJECT = /saved by a newer version of/i
/** Said as the app's own: the person knows the app, not the engine in it, and there is no page to load again. */
export const newerProject = (err) => (NEWER_PROJECT.test(err.message) ? new EngineError('newer_project', 'This part was saved by a newer version of Scan2CAD Local, with features this one does not know, so it cannot be opened here. Nothing of it was changed: update the app and open it again.', err.detail) : err)

const PAGE_GONE = /no banana scan page is connected|needs the banana scan page|page is not connected|no page/i
/** What the engine's server puts in the first answer from a page that loaded afresh (mcp.js withReload). */
const PAGE_RELOADED = /the banana scan page reloaded/i
/** The calls that open a session afresh, or clear it: after a lost one, the way back. */
const LOADS_SESSION = new Set(['scan_open', 'project_load', 'session_reset'])
/** The calls that need no session: answered while one is lost. */
const NEEDS_NO_SESSION = new Set(['bananascan_status', 'bananascan_wait'])

/**
 * The page holding the part was lost and a fresh one, holding nothing, took its place (AUDIT-2026-11-30 J11). Thrown
 * by call() in place of sending the call to the new page, and for every call after it until a session is opened
 * again: the model would otherwise take paid turns against "no scan" and empty answers. The run's checkpoint, saved
 * before, is what to pick up from.
 */
export class PageLostError extends EngineError {
  constructor(tool) {
    super('page_lost', `The Banana Scan page was lost during ${tool} and a new one holds nothing of the part: the run stops here. Its last checkpoint is kept, to pick up from.`)
  }
}

/**
 * The page answered nothing any more in the middle of a call and was closed (pagewatch.js). A lost page to all who know
 * of one: nothing goes to the next page until a session is opened there. The run goes on from its checkpoint once
 * (pipeline.js), Studio from its last save.
 */
export class FrozenPageError extends EngineError {
  /** atWork: its thread was at work or could not be read, and the time ran out; else it stood still for good. */
  constructor(tool, { atWork = false } = {}) {
    super('page_lost', `The engine stopped answering during ${tool} and was closed.`)
    this.frozen = true
    this.tool = tool
    this.atWork = atWork
  }
}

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

/** Listen on `port` (0: any free one) at `host` and let go again: the port taken, or the error. */
function probe(port, host) {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.unref()
    s.once('error', reject)
    s.listen(port, host, () => {
      const got = s.address().port
      s.close(() => resolve(got))
    })
  })
}

/**
 * The port for the engine's server (AUDIT R3): the one asked for when it is
 * free, otherwise any free one, as the service does for its own. A port held
 * by another program (EADDRINUSE) or barred by Windows (EACCES: a reserved
 * range) is passed over; any other error is thrown.
 */
export async function freeEnginePort(preferred, host = HOST) {
  if (preferred) {
    try {
      return await probe(preferred, host)
    } catch (err) {
      if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') throw err
    }
  }
  return probe(0, host)
}

/** How long a file stays in the engine's output folder: nothing of a part's is kept there. */
const OUT_KEPT_MS = 24 * 3600 * 1000

/**
 * The engine's output folder emptied of what is older than `keptMs` (PLAN BUG-4): the files no path was given for,
 * which belong to no part. Only for a folder of the engine's own: never the jobs folder, or another the person keeps
 * files in. How many went.
 */
export function emptyOut(dir, { now = Date.now(), keptMs = OUT_KEPT_MS } = {}) {
  let names
  try {
    // A link in the folder's place would lead the emptying elsewhere.
    if (!fs.lstatSync(dir).isDirectory()) return 0
    names = fs.readdirSync(dir)
  } catch {
    return 0
  }
  let gone = 0
  for (const name of names) {
    const file = path.join(dir, name)
    try {
      if (now - fs.lstatSync(file).mtimeMs <= keptMs) continue
      fs.rmSync(file, { recursive: true, force: true })
      gone++
    } catch {
      /* held open: next time */
    }
  }
  return gone
}

/**
 * The seconds a call is held before the engine answers that it is still at work: a change then goes on as a job (waited
 * for), a read is given up. A read of a part's every edge takes minutes on a machine with other work, and one given up is
 * rounds the part does not get (the bench M12 on a full processor, 25 November): held for longer than any has taken.
 */
export const ANSWER_S = 240

/**
 * A deviation map's search in a line for the log (GPU.md GP8), from Banana Scan's deviation.search: { on: 'card',
 * adapter, seconds } or { on: 'processor', why, seconds }. Null for anything else.
 */
export function mapSearchWords(s, of = 'scan') {
  if (!s || typeof s !== 'object' || !['card', 'processor'].includes(s.on)) return null
  const what = of === 'fit' ? 'the fit' : 'the map'
  const secs = Number.isFinite(s.seconds) ? `, ${what} in ${s.seconds < 10 ? s.seconds.toFixed(2) : s.seconds.toFixed(1)} s` : ''
  // The map on the reference (GP10) reads the reference's readings against the scan: the faces found are the scan's.
  // The fit (GP11) pairs its samples of the scan with the reference's nearest faces.
  const head = {
    scan: 'Deviation map: nearest faces searched',
    reference: 'Deviation map on the reference: nearest scan faces searched',
    fit: 'Alignment: nearest faces for its samples searched',
  }[of]
  // The reference's readings whose nearest face looks another way are searched for again, on the card too: where that was
  // the processor's, the engine says why.
  const again = typeof s.facing === 'string' && s.facing ? `; those facing a reading's way on the processor, as ${s.facing}` : ''
  if (s.on === 'card') return `${head} on the graphics card${s.adapter ? ` (${s.adapter})` : ''}${again}${secs}`
  return `${head} on the processor${s.why ? `, as ${s.why}` : ''}${secs}`
}

/** Graphics contexts the page may lose before the next pairing starts it again in software (GPU.md GP4). */
export const GRAPHICS_LOSSES = 2
/** Seconds at least between two reads of the page's lost graphics during a run. */
const GRAPHICS_CHECK_S = 20

/**
 * pair() (start the engine and pair its page) with an engine update's fallback (engineupdate.js): when it fails for any
 * reason but a missing consent, engine.onPairFailed(err) may give another engine folder; the engine is stopped, pointed
 * there and paired once more. engine.onPaired() once a page is paired.
 */
export async function pairOrFallBack(engine, pair) {
  let st
  try {
    st = await pair()
  } catch (err) {
    if (err?.code === 'consent' || !engine.onPairFailed) throw err
    const next = await engine.onPairFailed(err)
    if (!next) throw err
    await engine.stop({ restarting: true })
    engine.dir = next
    st = await pair()
  }
  engine.onPaired?.()
  return st
}

/**
 * A comparison asked at a tolerance and no range counted at that tolerance: the engine counts the scan's points "within"
 * its range, 0.1 mm where none is given, whatever the tolerance is, which is only what its patches lie over. So the
 * shares the routes, Studio and the model choose by are the ones they asked for. A batch's calls likewise.
 */
export function countedAt(name, args) {
  if (name === 'bananascan_batch' && Array.isArray(args?.calls)) return { ...args, calls: args.calls.map((c) => (c?.arguments ? { ...c, arguments: countedAt(c.tool, c.arguments) } : c)) }
  return name === 'reverse_body_compare' && args?.tolerance > 0 && args.range === undefined ? { ...args, range: args.tolerance } : args
}

export class Engine {
  constructor({ settings, log = () => {}, port = ENGINE_PORT, outDir = ENGINE_OUT_DIR, pageHost = null, dir = ENGINE_DIR, hardware = detectHardware }) {
    this.settings = settings
    /** The system's graphics cards (hardware.js), read only where the page is not on one: to say which the browser refused. */
    this.hardware = hardware
    /** The engine's folder (dist/, mcp/): the bundled one, or one installed by an engine update (engineupdate.js), set while stopped. */
    this.dir = dir
    /**
     * Engine updates' hooks (engineupdate.js): onPaired() when a page has paired; onPairFailed(err) when the engine did
     * not start or pair, giving another folder to try once (the engine before an update that fails), or null.
     */
    this.onPaired = null
    this.onPairFailed = null
    this.log = log
    /** The port asked for (SCANLOCAL_ENGINE_PORT, else 7417); this.port is the one taken, set by start(). */
    this.wantPort = port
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
    /** Whether the page holds a session this service opened (a scan or project opened, not reset since). */
    this.holds = false
    /** A session lost with its page (AUDIT-2026-11-30 J11): { tool, at } until a session is opened again. */
    this.lost = null
    /** After a cancel: the build being stopped and the engine settling (AUDIT R8); the next call waits for it. */
    this.settling = null
    /** What the page draws with (GPU.md GP4): { webgpu, webgl, card, line, lost }, set once it pairs. */
    this.graphics = null
    /** Graphics contexts the page lost since its browser started (GP4), and the count its current page has said. */
    this.graphicsLost = 0
    this.pageLosses = 0
    this.graphicsAt = 0
    this.graphicsAdvised = false
    /** The page asked whether it still answers while a call is out (pagewatch.js); not where its host cannot ask. */
    this.silentMs = SILENT_MS
    this.silentStoppedMs = SILENT_STOPPED_MS
    this.silentHoldingMs = SILENT_HOLDING_MS
    this.watch = new PageWatch({
      ask: typeof this.browser.pulse === 'function' ? () => this.browser.pulse() : null,
      look: async () => threadLook(await this.browser.pagePid?.(), { beside: await this.browser.drawingPid?.() }),
      onFrozen: (how) => this.#closeFrozen(how),
    })
    /** A frozen page being closed, and the server with it; the next call and the next page wait for it. */
    this.closing = null
  }

  /** The page found frozen: closed with the engine's server, nothing sent to the next one until a session is opened there. */
  async #closeFrozen({ idle, ms, what: tool }) {
    this.log(`The engine page has said nothing for ${Math.round(ms / 1000)} s during ${tool}, ${idle ? 'and does no work: it is frozen, and' : 'though it may be at work: it'} is closed, to start afresh`)
    // Refused from here on, whoever asks while it closes; stop() lets go of a lost session, so it is said again after.
    this.afterFreeze()
    const lost = { tool, at: new Date().toISOString(), frozen: true, atWork: !idle }
    this.closing = this.stop()
      .catch((err) => this.log(`The frozen engine could not be closed: ${err.message}`))
      .finally(() => {
        this.lost = lost
        this.closing = null
      })
    await this.closing
    return new FrozenPageError(tool, { atWork: !idle })
  }

  /**
   * The page froze: every page from here on, until the app is started again, runs without the script compiler's top
   * tier (browser.js turbofanOff, STUDIO.md W88). That tier is what froze it in Chrome 159; the engine is slower for it.
   */
  afterFreeze() {
    if (this.browser.withoutTurbofan !== false) return
    this.browser.plain = true
    this.log('The engine goes on without its script compiler’s top tier (TurboFan), which can freeze the page. Some steps, smoothing above all, take up to twice as long. Starting the app again turns it back on')
  }

  /** Whether the page is frozen, asked now, with no call of its own: closed then. At once where it answers, or there is none; some ten seconds where it says nothing. */
  async frozen() {
    if (!this.watch.ask) return false
    const answered = async () => void (await this.watch.ask().catch(() => {}))
    return this.watch.over('a look at it', answered, this.silentStoppedMs).then(
      () => false,
      (err) => err?.frozen === true,
    )
  }

  get token() {
    return this.settings.get().engine.token
  }

  /** An HTML file printed to a PDF by the page host (the app's window, or Chrome): its bytes. */
  async printPdf(file) {
    if (typeof this.browser.printPdf !== 'function') throw new Error('this page host cannot print')
    return this.browser.printPdf(file)
  }

  /** The page's address with the engine's token: never on a command line, the browser is sent to it over its pipe (AUDIT-2026-11-30 S6). */
  pairingLink() {
    return `http://${HOST}:${this.port}/#agent=${this.port}:${this.token}`
  }

  async start() {
    if (this.client) return
    if (this.starting) return this.starting
    this.starting = (async () => {
      if (!fs.existsSync(mcpBin(this.dir))) throw new Error(`Banana Scan's agent server is missing (${mcpBin(this.dir)}). Run setup.ps1.`)
      if (!fs.existsSync(path.join(engineDist(this.dir), 'index.html'))) throw new Error(`Banana Scan is not built (${engineDist(this.dir)}). Run setup.ps1.`)
      fs.mkdirSync(MCP_CONFIG_DIR, { recursive: true })
      fs.mkdirSync(this.outDir, { recursive: true })
      this.#emptyOut()
      // The port asked for, or a free one when another program holds it (AUDIT R3). The pairing
      // link, and so the page (the app's engine window, or Chrome), follows this.port.
      let port = await freeEnginePort(this.wantPort)
      if (port !== this.wantPort) this.log(`Engine port ${this.wantPort} is taken; the engine uses ${port}`)
      for (let attempt = 1; ; attempt++) {
        await this.#spawn(port)
        // Taken between the check and the server's listen: the server would wait for it, or relay
        // through whoever holds it. Start it again on another free port, once.
        const { role, error } = await this.#role()
        if (role === 'holder' || attempt > 1) {
          if (role !== 'holder') this.log(`Engine server on ${HOST}:${port} has no port of its own (${role}${error ? `: ${error}` : ''})`)
          break
        }
        this.log(`Engine port ${port} was taken as the engine started (${role}${error ? `: ${error}` : ''}); trying another`)
        await this.#closeClient()
        port = await freeEnginePort(0)
      }
      this.log(`Engine server up on ${HOST}:${this.port}`)
    })()
    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  /** Its own output folder kept small; one given by the caller is the caller's. */
  #emptyOut() {
    if (this.outDir !== ENGINE_OUT_DIR) return
    const n = emptyOut(this.outDir)
    if (n) this.log(`Engine output folder: ${n} old file${n === 1 ? '' : 's'} with no part cleared`)
  }

  async #spawn(port) {
    this.port = port
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [mcpBin(this.dir), '--serve', engineDist(this.dir), '--port', String(port), '--out', this.outDir, '--answer-within', String(ANSWER_S), '--no-update', '--tools', 'full'],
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
      if (this.client !== client) return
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
  }

  /** The server's hold on its port, { role: holder | relay | none, error }, waiting up to 5 s while it is still trying. */
  async #role() {
    const until = Date.now() + 5000
    for (;;) {
      let server = null
      try {
        server = parseResult(await this.client.callTool({ name: 'bananascan_status', arguments: {} }, undefined, { timeout: 15000 })).json?.server
      } catch {
        /* a slow server: taken as holding, as an older one that does not say */
      }
      if (!server?.role) return { role: 'holder', error: null }
      if (server.role !== 'none' || server.error || Date.now() > until) return { role: server.role, error: server.error ?? null }
      await sleep(250)
    }
  }

  async #closeClient() {
    const client = this.client
    this.client = null
    try {
      await client?.close()
    } catch {
      /* already closed */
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
    this.#emptyOut()
    this.pairing ??= this.#ensurePageOrFallBack(opts).finally(() => {
      this.pairing = null
    })
    return this.pairing
  }

  #ensurePageOrFallBack(opts) {
    return pairOrFallBack(this, () => this.#ensurePage(opts))
  }

  async #ensurePage({ timeoutMs = 90000 } = {}) {
    await this.closing
    await this.start()
    // A page that lost its graphics too often is started again drawing in software before the next run (GPU.md GP4).
    const losses = await this.#checkGraphics()
    const moved = losses >= GRAPHICS_LOSSES && this.#mayDrawInSoftware()
    if (moved) {
      this.log(`The engine page lost its graphics ${losses} times: starting it again, drawing in software`)
      await this.browser.useSoftware()
      this.graphicsLost = 0
      this.pageLosses = 0
    } else if (losses >= GRAPHICS_LOSSES && !this.graphicsAdvised) {
      this.graphicsAdvised = true
      this.log(`The engine page lost its graphics ${losses} times${this.browser.software ? ' while drawing in software' : ''}: Settings › Engine › Engine graphics: Software draws it on the processor${typeof this.browser.useSoftware === 'function' ? '' : ' once the app is started again'}`)
    }
    let st = moved ? null : await this.status()
    if (st?.connected) return st
    if (!this.settings.get().engine.consent) {
      throw new EngineError('consent', 'The engine page needs your consent first: open the service in your browser and press "Start engine".')
    }
    const link = this.pairingLink()
    try {
      return await this.#openAndPair(link, timeoutMs)
    } catch (err) {
      // Not come up on the graphics card: once more drawing in software (GPU.md GP4), where the page's host can start
      // so. The desktop app's window cannot: its drawing is the app's own, chosen as it starts.
      if (err?.code !== 'no_page' || !this.#mayDrawInSoftware()) throw err
      this.log('The engine page did not come up on the graphics card: starting it again, drawing in software')
      await this.browser.useSoftware()
      return await this.#openAndPair(link, timeoutMs)
    }
  }

  /** The page opened at the pairing link and waited for until it is connected: its status. */
  async #openAndPair(link, timeoutMs) {
    this.log('Opening the Banana Scan page and pairing it')
    await this.browser.open(link)
    let st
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
        await this.#readGraphics()
        await this.#watchGraphics()
        await this.onPage?.()
        return st
      }
      await sleep(1000)
    }
    throw new EngineError('no_page', `The Banana Scan page did not connect within ${Math.round(timeoutMs / 1000)} s.`)
  }

  /**
   * What the page draws with, in the log and in this.graphics (GPU.md GP4): the graphics card or software, and
   * whether its WebGPU has an adapter for the engine's searches. Never fails the pairing.
   */
  async #readGraphics() {
    // Ten seconds at most; a page that cannot answer (gone, or busy) is said not read.
    const g = await Promise.race([Promise.resolve(this.browser.evaluate?.(GRAPHICS_PROBE)), sleep(10000).then(() => null)]).catch(() => null)
    const refusal = await this.#graphicsRefusal(g)
    const words = graphicsWords(g, refusal)
    this.graphics = { ...(g ?? {}), card: words.card, line: words.line, lost: this.graphicsLost, ...(refusal ? { refused: refusal.kind } : {}) }
    this.log(words.line)
  }

  /**
   * Why the page is not on the graphics card, where the browser refused it (GPU.md GP24): its feature status and the
   * system's cards read only then, each in a few seconds at most. Never fails the pairing.
   */
  async #graphicsRefusal(g) {
    if (!g || (g.webgl == null && g.webgpu == null)) return null
    if (g.webgpu && !g.webgpu.fallback) return null
    const b = this.browser
    const asked = typeof b.softwareChosen === 'function' ? b.softwareChosen() : Boolean(b.software)
    if (asked) return null
    const within = (p, ms) => Promise.race([Promise.resolve(p), sleep(ms).then(() => null)]).catch(() => null)
    const [features, hw] = await Promise.all([within(b.gpuFeatures?.(), 5000), within(this.hardware?.(), 15000)])
    return graphicsRefusal({ g, features, cards: hw?.gpus ?? [], asked })
  }

  /** Whether the page's host can start it again drawing in software, and may (GPU.md GP4, GP5): not where it already is, nor when the setting asks for the card. */
  #mayDrawInSoftware() {
    const b = this.browser
    return typeof b.useSoftware === 'function' && !b.software && b.mayFallBack?.() !== false
  }

  /** The page's lost graphics counted from now (GPU.md GP4): the watch put into the page just paired. Never fails the pairing. */
  async #watchGraphics() {
    const n = await Promise.race([Promise.resolve(this.browser.evaluate?.(GRAPHICS_WATCH)), sleep(5000).then(() => null)]).catch(() => null)
    this.pageLosses = Number.isFinite(n) ? n : 0
    this.graphicsAt = Date.now()
  }

  /**
   * The graphics contexts the page has lost since its browser started (GPU.md GP4): each new one said in the log.
   * A page that cannot answer, or has no watch (not paired yet, reloaded), adds none.
   */
  async #checkGraphics() {
    this.graphicsAt = Date.now()
    const ask = '(() => { const w = globalThis.__scan2cadGraphics; return w && w.on ? w.lost + w.deviceLost : null })()'
    const n = await Promise.race([Promise.resolve(this.browser.evaluate?.(ask)), sleep(3000).then(() => null)]).catch(() => null)
    if (!Number.isFinite(n)) return this.graphicsLost
    // A page that reloaded counts from 0 again: what it has said is new.
    const fresh = n < this.pageLosses ? n : n - this.pageLosses
    this.pageLosses = n
    if (fresh > 0) {
      this.graphicsLost += fresh
      if (this.graphics) this.graphics.lost = this.graphicsLost
      this.log(`The engine page lost its graphics context (${this.graphicsLost} ${this.graphicsLost === 1 ? 'time' : 'times'} since it started)`)
    }
    return this.graphicsLost
  }

  /**
   * Which search found a deviation map's nearest faces, from an answer that carries the map (Banana Scan's
   * deviation.search: the graphics card, or the processor and why), said once a map in the log (GPU.md GP8: the log
   * says which ran). An engine before it says nothing.
   */
  #sayMapSearch(json) {
    const d = json?.deviation
    const line = mapSearchWords(d?.search)
    if (line && line !== this.lastMapSearch) {
      this.lastMapSearch = line
      this.log(line)
    }
    // The map on the reference says its own (Banana Scan's deviation.onReference.search, GP10).
    const onReference = mapSearchWords(d?.onReference?.search, 'reference')
    if (onReference && onReference !== this.lastReferenceSearch) {
      this.lastReferenceSearch = onReference
      this.log(onReference)
    }
    // And the fit, once a fit (Banana Scan's deviation.align.search, GP11).
    const fit = mapSearchWords(d?.align?.search, 'fit')
    if (fit && fit !== this.lastFitSearch) {
      this.lastFitSearch = fit
      this.log(fit)
    }
  }

  /** During a run, the page's lost graphics read now and then: never waited for, never failing a call. */
  #glanceAtGraphics() {
    if (!this.graphics || this.graphicsChecking || Date.now() - this.graphicsAt < GRAPHICS_CHECK_S * 1000) return
    this.graphicsChecking = this.#checkGraphics()
      .catch(() => {})
      .finally(() => {
        this.graphicsChecking = null
      })
  }

  async #raw(name, args, timeoutMs, signal) {
    // A cancelled job's build is still being stopped: the next job's calls wait for it rather than find the engine busy.
    // One given up meanwhile goes no further: it would start again an engine that was stopped (STUDIO.md W68).
    if (this.settling) await inTime(this.settling, { signal })
    if (!this.client) await this.start()
    // A signal of the call's own, let go of when it is answered. The MCP client never takes its listener off the one it
    // is given: a Studio session's, or a run's, would keep one for every call ever made, and send the engine a
    // cancellation for each of them, hundreds at once, as it ends.
    const own = signal ? new AbortController() : null
    const pass = () => own.abort(signal.reason)
    if (signal?.aborted) pass()
    signal?.addEventListener('abort', pass, { once: true })
    const opts = { timeout: timeoutMs, resetTimeoutOnProgress: true, ...(own ? { signal: own.signal } : {}) }
    try {
      return parseResult(await this.client.callTool({ name, arguments: args ?? {} }, undefined, opts))
    } finally {
      signal?.removeEventListener('abort', pass)
    }
  }

  /**
   * After a cancel cut a call short (AUDIT R8): stop the build the engine may
   * be running (reverse_build_stop: the step running is suppressed and the
   * kernel restarted), then wait for the engine to be idle, at most `idleS`
   * seconds, so the next job does not find it busy. Cancel does not wait for it. after: the tool cut short.
   */
  settle({ idleS = 60, after = null } = {}) {
    // A page that does not hear the stop is closed after seconds, not minutes (pagewatch.js).
    this.settling ??= this.watch.over('a stop', async () => {
      const client = this.client
      if (!client) return
      const t0 = Date.now()
      if (this.hasTool('reverse_build_stop')) {
        const r = parseResult(await client.callTool({ name: 'reverse_build_stop', arguments: {} }, undefined, { timeout: 60000 }))
        const s = r.json?.stopped
        this.log(s ? `Cancel: the build was stopped at ${s.feature ?? 'a step'}${s.seconds != null ? ` after ${s.seconds} s` : ''}` : 'Cancel: nothing was building')
      }
      const until = Date.now() + idleS * 1000
      while (Date.now() < until) {
        const left = Math.max(1, Math.min(40, Math.ceil((until - Date.now()) / 1000)))
        const w = parseResult(await client.callTool({ name: 'bananascan_wait', arguments: { for: 'idle', timeoutSeconds: left } }, undefined, { timeout: (left + 30) * 1000 }))
        if (w.isError || w.json?.state !== 'running') break
      }
      this.log(`Cancel: the engine settled in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
    }, HOLDS_PAGE.has(after) ? this.silentHoldingMs : this.silentStoppedMs)
      .catch((e) => this.log(`Cancel: stopping the engine's work: ${e?.message || e}`))
      .finally(() => {
        this.settling = null
      })
    return this.settling
  }

  /**
   * Call a tool and return { json, text, images }. A queued answer is waited
   * for (never sent again); a lost page is paired again and the call retried
   * once. Refusals throw EngineError with the tab's code. The page is watched
   * meanwhile: one that freezes is closed, and the call throws FrozenPageError.
   */
  async call(name, args = {}, { timeoutMs = toolLimit(name), signal } = {}) {
    // What opens a session has no need of the page a cancelled call before it is being stopped on: should that prove frozen,
    // the fresh one is waited for here, and the next part does not spend on it one of the freezes a run is gone on after.
    if (this.settling && LOADS_SESSION.has(name)) {
      await inTime(this.settling, { signal })
      if (this.lost?.frozen) await this.ensurePage()
    }
    if (this.closing) await inTime(this.closing, { signal })
    // A session lost with its page: nothing is sent to the new one but what opens a session again (J11).
    if (this.lost && !LOADS_SESSION.has(name) && !NEEDS_NO_SESSION.has(name)) throw this.lost.frozen ? new FrozenPageError(this.lost.tool, this.lost) : new PageLostError(this.lost.tool)
    return this.watch.over(name, (cut) => this.#ask(name, args, { timeoutMs, signal, cut }), this.silentMs)
  }

  /** The call itself. signal: the caller's; cut: the page found frozen, nothing more to be asked of it. */
  async #ask(name, args, { timeoutMs, signal: asked, cut }) {
    const signal = cut && asked ? AbortSignal.any([asked, cut]) : (asked ?? cut ?? undefined)
    let retried = false
    for (;;) {
      if (asked?.aborted) throw new EngineError('cancelled', 'Cancelled')
      if (cut?.aborted) throw new EngineError('page_lost', 'The page is being closed')
      try {
        let r = await this.#raw(name, countedAt(name, args), (ANSWER_S + 60) * 1000, signal)
        if (r.isError) {
          const err = errorOf(r)
          if (!retried && (err.code === 'unavailable' || err.code === 'no_page') && PAGE_GONE.test(err.message)) {
            retried = true
            const was = this.lastStatus?.page?.since ?? null
            this.log(`Page lost during ${name}; pairing again`)
            await this.ensurePage()
            // A page that loaded afresh holds nothing of the session: the call is not sent again to it (J11).
            if (this.holds && !LOADS_SESSION.has(name) && this.#freshPage(was)) throw this.#lose(name)
            continue
          }
          if (this.#reloaded(r, name)) throw this.#lose(name)
          throw name === 'project_load' ? newerProject(err) : err
        }
        // The page reloaded between two calls (the engine's server says so in the answer): this one ran on an empty session.
        if (this.#reloaded(r, name)) throw this.#lose(name)
        this.#glanceAtGraphics()
        if (r.json?.queued && r.json?.job) r = await this.#waitJob(r.json.job, timeoutMs, signal)
        this.#sayMapSearch(r.json)
        if (LOADS_SESSION.has(name)) {
          this.holds = name !== 'session_reset'
          this.lost = null
        }
        return r
      } catch (err) {
        // Cancelled mid-call (AUDIT R8): answer at once, and stop what the engine is building.
        if (asked?.aborted) {
          this.log(`Cancelled during ${name}`)
          this.settle({ after: name })
          throw new EngineError('cancelled', 'Cancelled')
        }
        // Cut short by the watch, waiting for a stop among others: the page is gone, nobody cancelled.
        if (cut?.aborted) throw new EngineError('page_lost', 'The page is being closed')
        throw err
      }
    }
  }

  /** Whether the page paired again is another than the one before: it loaded since (page.since), or, from an engine that does not say, holds no scan. */
  #freshPage(was) {
    const st = this.lastStatus
    const now = st?.page?.since ?? null
    if (was && now) return was !== now
    return Boolean(st?.session) && !st.session.scan
  }

  /** An answer saying the page reloaded while it held this service's session. */
  #reloaded(r, name) {
    if (!this.holds || LOADS_SESSION.has(name)) return false
    return Boolean(r.json?.pageReloaded) || PAGE_RELOADED.test(r.text ?? '')
  }

  #lose(name) {
    this.holds = false
    this.lost = { tool: name, at: new Date().toISOString() }
    this.log(`The Banana Scan page was lost during ${name}, and the new one holds nothing of the part: calls refused until a scan or project is opened again`)
    return new PageLostError(name)
  }

  async #waitJob(job, timeoutMs, signal) {
    const until = Date.now() + timeoutMs
    while (Date.now() < until) {
      if (signal?.aborted) throw new EngineError('cut', 'Cut short')
      const r = await this.#raw('bananascan_wait', { for: 'job', job, timeoutSeconds: 40 }, 90000, signal)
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

  /** The page and the server stopped. restarting: started again from another folder at once (an engine update's switch). */
  async stop({ restarting = false } = {}) {
    await this.browser.stop({ restarting }).catch(() => {})
    // Stopped on purpose: the next page starts empty, and the next run opens its own session.
    this.holds = false
    this.lost = null
    this.graphicsLost = 0
    this.pageLosses = 0
    try {
      await this.client?.close()
    } catch {
      /* already closed */
    }
    this.client = null
  }
}
