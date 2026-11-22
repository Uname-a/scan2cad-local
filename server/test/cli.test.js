// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The command line (AUDIT A16): a job the app's restart cut short ends the
// wait; Ctrl+C closes an app it started; a scan is sent as it is read, never
// whole in memory.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DONE, main, putFile } from '../bin/scan2cad.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-cli-'))

/** Run with these environment variables, restored after. */
async function withEnv(vars, fn) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  Object.assign(process.env, vars)
  try {
    return await fn()
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

/** Console output kept quiet while `fn` runs; what was printed. */
async function quietly(fn) {
  const out = []
  const { log, error } = console
  console.log = (...a) => out.push(a.join(' '))
  console.error = (...a) => out.push(a.join(' '))
  try {
    return { result: await fn(), out }
  } finally {
    Object.assign(console, { log, error })
  }
}

test('the wait ends on every status jobs.js counts as the end, interrupted among them', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'jobs.js'), 'utf8')
  const m = src.match(/const TERMINAL = new Set\(\[([^\]]*)\]\)/)
  assert.ok(m, 'jobs.js TERMINAL found')
  const terminal = [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1])
  assert.deepEqual([...DONE].sort(), terminal.sort())
  assert.ok(DONE.has('interrupted'))
})

test('putFile sends the file as a stream with its length and the token', async () => {
  const dir = scratch()
  const file = path.join(dir, 'part.stl')
  const data = Buffer.alloc(3 * 1024 * 1024 + 17, 7)
  fs.writeFileSync(file, data)
  let got = null
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      got = { len: req.headers['content-length'], token: req.headers['x-scan2cad-token'], body: Buffer.concat(chunks), chunks: chunks.length }
      if (req.url.includes('refuse')) {
        res.writeHead(415, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: 'Not a scan file' }))
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, size: got.body.length }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const r = await putFile(new URL('/api/jobs/j1/files/part.stl', base), 'tok', file)
    assert.deepEqual(r, { ok: true, size: data.length })
    assert.equal(got.len, String(data.length))
    assert.equal(got.token, 'tok')
    assert.ok(got.body.equals(data))
    assert.ok(got.chunks > 1, 'sent in pieces')
    await assert.rejects(putFile(new URL('/refuse', base), 'tok', file), (e) => e.status === 415 && /Not a scan file/.test(e.message))
  } finally {
    server.close()
  }
})

test('a job the app cut short (interrupted) ends the wait as not a part', async () => {
  const dir = scratch()
  const scan = path.join(dir, 'bracket.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  let polls = 0
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const send = (b) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(b))
    }
    if (p === '/api/state') return send({ settings: { engine: { consent: true } } })
    if (p === '/api/jobs') return send({ id: 'j9' })
    if (p.includes('/files/')) return req.resume().on('end', () => send({ ok: true }))
    if (p.endsWith('/start')) return send({ ok: true })
    if (p === '/api/jobs/j9') return send({ job: { id: 'j9', status: polls++ ? 'interrupted' : 'running' }, files: [] })
    if (p === '/api/app/quit') throw new Error('an app already running is never closed')
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token: 't' }))
  try {
    const { result, out } = await withEnv({ SCANLOCAL_USER_DATA: dir }, () => quietly(() => main([scan, '--out', path.join(dir, 'out')])))
    assert.equal(result, 1)
    assert.ok(out.some((l) => /bracket\.stl: cut short when the app stopped/.test(l)), out.join('\n'))
  } finally {
    server.close()
  }
})

test('Ctrl+C closes an app the command line started', { timeout: 30000 }, async () => {
  const dir = scratch()
  const scan = path.join(dir, 'bracket.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const stop = new AbortController()
  const env = { SCANLOCAL_USER_DATA: dir, SCAN2CAD_APP: process.execPath, SCAN2CAD_APP_DIR: path.join(here, 'fixtures', 'fake-app.mjs') }
  const { result, out } = await withEnv(env, () =>
    quietly(async () => {
      const run = main([scan], { stop })
      // Ctrl+C once the scan is queued and being waited for.
      while (!fs.existsSync(path.join(dir, 'polled'))) await new Promise((r) => setTimeout(r, 50))
      const t0 = Date.now()
      stop.abort(new Error('Interrupted'))
      const code = await run
      return { code, ms: Date.now() - t0 }
    }),
  )
  assert.equal(result.code, 130)
  assert.ok(result.ms < 5000, `stopping took ${result.ms} ms`)
  assert.ok(fs.existsSync(path.join(dir, 'quit')), `the app was not closed:\n${out.join('\n')}`)
  assert.equal(fs.readFileSync(path.join(dir, 'quit'), 'utf8'), '--hidden')
  assert.ok(out.some((l) => /Closing the Scan2CAD Local it started/.test(l)), out.join('\n'))
})

test('a preset, the built-in route alone, and JSON lines for scripts', async () => {
  const { parseArgs } = await import('../bin/scan2cad.mjs')
  const o = parseArgs(['a.stl', '--preset', 'PLA bracket', '--route', 'builtin', '--json'])
  assert.equal(o.preset, 'PLA bracket')
  assert.equal(o.route, 'builtin')
  assert.equal(o.json, true)
  assert.equal(parseArgs(['a.stl']).route, 'app')
  assert.throws(() => parseArgs(['a.stl', '--route', 'cloud']), /--route takes app or builtin/)
})
