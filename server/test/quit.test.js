// SPDX-License-Identifier: AGPL-3.0-only
// The service closed as the app quits: a page that keeps asking, or a request that never ends, does not hold it up,
// and an answer under way is still given. The desktop app's side (main.cjs before-quit) is read from its source.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-quit-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_ENGINES_DIR: path.join(tmp, 'engines'),
})
const { startService, closeServer } = await import('../src/service.js')
const { RUNTIMES } = await import('../src/localModels.js')
const { LiveTry } = await import('../src/live.js')
const { Studio } = await import('../src/studio.js')
const { CardHost } = await import('../src/cloud/cardhost.js')
const mainCjs = () => fs.readFileSync(new URL('../../desktop/main.cjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

/** A server on a free port, and its port. */
async function serve(handler) {
  const server = http.createServer(handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, port: server.address().port }
}
const took = async (doing) => {
  const t = Date.now()
  await doing
  return Date.now() - t
}
/** A raw connection that sent `text`, once something came back, or, with wait false, once it was sent. */
async function dial(port, text, { wait = true } = {}) {
  const c = net.connect(port, '127.0.0.1')
  c.on('error', () => {})
  await new Promise((r) => c.once('connect', r))
  const sent = new Promise((r) => c.write(text, r))
  await (wait ? new Promise((r) => c.once('data', r)) : sent)
  return c
}

test('a news stream asked for again on an open connection does not hold the close', async () => {
  const { server, port } = await serve((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write(': hello\n\n')
  })
  const c = await dial(port, 'GET /api/events HTTP/1.1\r\nHost: x\r\n\r\n')
  const ms = await took(closeServer(server, { graceMs: 100 }))
  assert.ok(ms >= 80 && ms < 1500, `${ms} ms`)
  c.destroy()
})

test('an answer under way is given whole, and the close does not wait longer than it', async () => {
  const { server, port } = await serve((_req, res) => setTimeout(() => res.end('whole'), 100))
  const answer = fetch(`http://127.0.0.1:${port}/`).then((r) => r.text())
  await new Promise((r) => server.once('request', r))
  const ms = await took(closeServer(server, { graceMs: 5000 }))
  assert.equal(await answer, 'whole')
  assert.ok(ms < 2500, `${ms} ms`)
})

test('the whole service closes within its 4 s with a request that never ends and a page listening', async () => {
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  let stopped = 0
  const stop = svc.engine.stop.bind(svc.engine)
  svc.engine.stop = (...a) => (stopped++, stop(...a))
  const port = Number(new URL(svc.url).port)
  const news = await dial(port, `GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`)
  const stuck = await dial(port, `POST /api/engine/start HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{`, { wait: false })
  await new Promise((r) => setTimeout(r, 100))
  const ms = await took(svc.close())
  assert.ok(ms < 2000, `${ms} ms`)
  assert.equal(stopped, 1)
  news.destroy()
  stuck.destroy()
})

test('a job, Studio, the live view and the search page that never stop: closed inside what the desktop app waits, the engine and the model runner told to stop', async (t) => {
  const waits = Number(/Promise\.race\(\[svc\.close\(\), new Promise\(\(r\) => setTimeout\(r, (\d+)\)\)\]\)/.exec(mainCjs())?.[1])
  assert.ok(waits > 0, 'what the desktop app waits')
  const lines = []
  const svc = await startService({ port: 0, log: (m) => lines.push(m), openInbox: false })
  const never = () => new Promise(() => {})
  let running = null
  const runs = new Promise((r) => (running = r))
  svc.jobs.runners = { run: () => (running(), never()) }
  const job = svc.jobs.create({ name: 'a.stl' })
  fs.writeFileSync(svc.jobs.inputPath(job.id, 'a.stl'), 'solid x')
  svc.jobs.start(job.id)
  await runs
  for (const [what, name] of [[Studio, 'close'], [LiveTry, 'stop'], [CardHost, 'stop']]) t.mock.method(what.prototype, name, never)
  // One that breaks, too, holds nothing up.
  t.mock.method(svc.inbox, 'stop', () => {
    throw new Error('broken')
  })
  const from = Date.now()
  const told = {}
  const says = (name, then) => () => {
    told[name] = Date.now() - from
    return then()
  }
  // The engine told, but slow to go; the runner gone at once.
  t.mock.method(svc.engine, 'stop', says('engine', never))
  t.mock.method(RUNTIMES.builtin, 'stop', says('runner', async () => {}))
  const ms = await took(Promise.race([svc.close(), new Promise((r) => setTimeout(r, 2 * waits))]))
  t.diagnostic(`closed in ${ms} ms, told at ${JSON.stringify(told)}`)
  assert.ok(ms < waits, `${ms} ms, the desktop app waits ${waits}`)
  assert.ok(told.engine < waits - 500 && told.runner < waits - 500, JSON.stringify(told))
  // The log names what it waited for, and nothing that was quick.
  const said = lines.filter((l) => l.includes('Closing: ')).join('\n')
  assert.match(said, /the scan under way was not over after \d+ ms, Studio was not over after \d+ ms, the live view was not over after \d+ ms/)
  assert.match(said, /the engine was not over after \d+ ms, the graphics card page was not over/)
  assert.doesNotMatch(said, /inbox|runner/)
})

test('the desktop app holds back every quit until the first is done', () => {
  const main = mainCjs()
  const quit = main.slice(main.indexOf("app.on('before-quit'"), main.indexOf("app.on('window-all-closed'"))
  assert.match(quit, /if \(!svc\) return\n {2}e\.preventDefault\(\)\n.*\n {2}if \(closing\) return\n {2}closing = true/)
})
