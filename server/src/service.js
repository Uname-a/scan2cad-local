// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The local service: the UI's static files and a small JSON API, on
// 127.0.0.1 only. The desktop app runs it in its main process; `npm start`
// runs it on its own (a headless Linux box, say, with Chrome for the page).
// Requests must carry a loopback Host (no DNS rebinding) and, when they
// change anything, a loopback Origin.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pipeline as streamPipeline } from 'node:stream/promises'
import { HOST, PORT, JOBS_DIR, PUBLIC_DIR, DATA_DIR, ENGINE_DIR, INBOX_DIR, CONFIG_DIR } from './config.js'
import { Settings } from './settings.js'
import { Engine } from './engine.js'
import { JobStore } from './jobs.js'
import { Inbox } from './inbox.js'
import { PROVIDERS, isLocalUrl } from './providers.js'
import { listModels, testLlm } from './llm.js'
import { ACCEPTED_EXT, ext } from './meshprep.js'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.step': 'application/step',
  '.stl': 'model/stl',
  '.ico': 'image/x-icon',
}
const MAX_UPLOAD = 4 * 1024 ** 3

export function defaultInbox() {
  return INBOX_DIR
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string'
  res.writeHead(status, { 'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', ...headers })
  res.end(isBuf ? body : JSON.stringify(body))
}

async function readJson(req, limit = 1e6) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 })
    chunks.push(c)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i

export async function startService({ pageHost = null, port = PORT, log = (m) => console.log(m), openInbox = true } = {}) {
  const settings = new Settings()
  const syslog = (m) => log(`[${new Date().toLocaleTimeString()}] ${m}`)
  const engine = new Engine({ settings, log: syslog, pageHost })
  const jobs = new JobStore({ dir: JOBS_DIR, engine, settings, log: syslog })
  const inbox = new Inbox({ jobs, folder: settings.get().inbox.folder || defaultInbox(), log: syslog })
  if (openInbox && settings.get().inbox.enabled) inbox.start()

  const clients = new Set()
  const broadcast = (msg) => {
    const data = `data: ${JSON.stringify(msg)}\n\n`
    for (const c of clients) c.write(data)
  }
  jobs.on(broadcast)
  const engineLog = []
  const origLog = engine.log
  engine.log = (m) => {
    origLog(m)
    engineLog.push({ t: new Date().toISOString(), msg: m })
    if (engineLog.length > 300) engineLog.shift()
    broadcast({ type: 'engine-log', line: m })
  }

  const engineState = async () => {
    try {
      if (!engine.client) return { running: false, connected: false }
      const st = await engine.status()
      return { running: true, connected: Boolean(st?.connected), version: st?.page?.version ?? null, tools: engine.tools.size }
    } catch (err) {
      return { running: Boolean(engine.client), connected: false, error: err.message }
    }
  }

  const state = async () => {
    const s = settings.publicView()
    const llm = s.llm
    const base = settings.baseUrlFor(llm.provider)
    return {
      version: '0.1.0',
      settings: s,
      providers: PROVIDERS,
      llmLocal: isLocalUrl(base),
      engine: await engineState(),
      inbox: { folder: inbox.folder, running: Boolean(inbox.timer) },
      dataDir: DATA_DIR,
      jobsDir: JOBS_DIR,
      configDir: CONFIG_DIR,
      engineDir: ENGINE_DIR,
      jobs: jobs.list(),
    }
  }

  const routes = async (req, res, url) => {
    const p = url.pathname
    const m = req.method
    // --- API
    if (p === '/api/state' && m === 'GET') return send(res, 200, await state())
    if (p === '/api/events' && m === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
      res.write(': hello\n\n')
      clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 20000)
      req.on('close', () => {
        clearInterval(ping)
        clients.delete(res)
      })
      return
    }
    if (p === '/api/settings' && m === 'POST') {
      const before = settings.get().inbox.folder || defaultInbox()
      const view = settings.update(await readJson(req))
      const s = settings.get()
      const folder = s.inbox.folder || defaultInbox()
      if (folder !== before) inbox.setFolder(folder)
      if (s.inbox.enabled) inbox.start()
      else inbox.stop()
      return send(res, 200, view)
    }
    if (p === '/api/models' && m === 'GET') {
      const provider = url.searchParams.get('provider') || settings.get().llm.provider
      try {
        return send(res, 200, { models: await listModels({ provider, apiKey: settings.keyFor(provider), baseUrl: settings.baseUrlFor(provider) }) })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (p === '/api/test-llm' && m === 'POST') {
      const body = await readJson(req)
      const which = body.which === 'reviewer' ? 'reviewer' : 'llm'
      const c = settings.get()[which]
      try {
        return send(res, 200, await testLlm({ provider: c.provider, apiKey: settings.keyFor(c.provider), baseUrl: settings.baseUrlFor(c.provider), model: c.model, effort: 'low', maxOutputTokens: 2000 }))
      } catch (err) {
        return send(res, 400, { ok: false, error: err.message })
      }
    }
    if (p === '/api/engine/start' && m === 'POST') {
      const body = await readJson(req)
      if (body.consent === true) settings.update({ engine: { consent: true } })
      try {
        return send(res, 200, { ok: true, status: await engine.ensurePage() })
      } catch (err) {
        return send(res, 400, { ok: false, code: err.code, error: err.message })
      }
    }
    if (p === '/api/engine/stop' && m === 'POST') {
      await engine.stop()
      return send(res, 200, { ok: true })
    }
    if (p === '/api/engine/log' && m === 'GET') return send(res, 200, { lines: engineLog })
    if (p === '/api/jobs' && m === 'POST') {
      const b = await readJson(req)
      return send(res, 200, jobs.summary(jobs.create({ name: b.name, description: b.description, tolerance: b.tolerance })))
    }
    let mm = p.match(/^\/api\/jobs\/([\w-]+)$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      let result = null
      try {
        result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8'))
      } catch {
        /* not finished */
      }
      const out = path.join(jobs.dirOf(j.id), 'out')
      const files = fs.existsSync(out) ? fs.readdirSync(out).map((f) => ({ name: f, size: fs.statSync(path.join(out, f)).size })) : []
      return send(res, 200, { job: jobs.summary(j), log: jobs.readLog(j.id), result, files })
    }
    if (mm && m === 'DELETE') {
      jobs.remove(mm[1])
      return send(res, 200, { ok: true })
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/files\/([^/]+)$/)
    if (mm && m === 'PUT') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const name = decodeURIComponent(mm[2])
      if (!ACCEPTED_EXT.has(ext(name))) return send(res, 415, { error: `Not a scan file: ${name}` })
      if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) return send(res, 413, { error: 'File too large' })
      const target = jobs.inputPath(j.id, name)
      await streamPipeline(req, fs.createWriteStream(target))
      return send(res, 200, { ok: true, name: path.basename(target), size: fs.statSync(target).size })
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/(start|cancel)$/)
    if (mm && m === 'POST') {
      try {
        if (mm[2] === 'start') return send(res, 200, jobs.summary(jobs.start(mm[1])))
        jobs.cancel(mm[1])
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/out\/(.+)$/)
    if (mm && m === 'GET') {
      const dir = path.join(jobs.dirOf(mm[1]), 'out')
      const f = path.resolve(dir, decodeURIComponent(mm[2]))
      if (!f.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(f)) return send(res, 404, 'Not found')
      const download = url.searchParams.has('download')
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
        'Content-Length': fs.statSync(f).size,
        ...(download ? { 'Content-Disposition': `attachment; filename="${path.basename(f)}"` } : {}),
      })
      return fs.createReadStream(f).pipe(res)
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Unknown API' })
    // --- static UI
    const rel = p === '/' ? 'index.html' : p.slice(1)
    const f = path.resolve(PUBLIC_DIR, rel)
    if (!f.startsWith(path.resolve(PUBLIC_DIR)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found')
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
    fs.createReadStream(f).pipe(res)
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!LOOPBACK_HOST.test(req.headers.host || '')) return send(res, 421, 'This service answers on 127.0.0.1 only.')
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin
        if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin)) return send(res, 403, 'Cross-origin request refused.')
      }
      await routes(req, res, new URL(req.url, `http://${req.headers.host}`))
    } catch (err) {
      if (!res.headersSent) send(res, err.status || 500, { error: err.message || String(err) })
      else res.end()
    }
  })
  const listen = (p) =>
    new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(p, HOST, resolve)
    })
  try {
    await listen(port)
  } catch (err) {
    // Another program holds the usual port: take any free one.
    if (err.code !== 'EADDRINUSE') throw err
    await listen(0)
  }
  const addr = server.address()
  const url = `http://${HOST}:${addr.port}/`
  syslog(`scanlocal on ${url} (data in ${DATA_DIR}, ${os.platform()})`)

  return {
    url,
    settings,
    engine,
    jobs,
    inbox,
    async close() {
      inbox.stop()
      for (const c of clients) c.end()
      await new Promise((r) => server.close(r))
      await engine.stop()
    },
  }
}
