// SPDX-License-Identifier: AGPL-3.0-only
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
import { DONE, checkWord, main, parseAddArgs, putFile } from '../bin/scan2cad.mjs'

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

test('a check against a CAD part is said by its verdict: one that cannot be told is neither pass nor fail', () => {
  const s = (pass, status = 'not_done') => ({ job: { status }, result: { inspect: { verdict: { pass } } } })
  assert.deepEqual([checkWord(s(true, 'done')), checkWord(s(false)), checkWord(s(null))], ['pass', 'fail', 'cannot be told'])
  assert.deepEqual([checkWord({ job: { status: 'not_done' }, result: {} }), checkWord({ job: { status: 'failed' } }), checkWord(s(null, 'cancelled'))], ['', '', ''])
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

test('a paid AI model is named as a scan is queued; one left waiting for the OK to another is said and not waited for', async () => {
  const dir = scratch()
  const scan = path.join(dir, 'bracket.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const send = (b) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(b))
    }
    if (p === '/api/state') return send({ settings: { engine: { consent: true } } })
    if (p === '/api/jobs') return send({ id: 'j9' })
    if (p.includes('/files/')) return req.resume().on('end', () => send({ ok: true }))
    if (p.endsWith('/start')) return send({ id: 'j9', status: 'queued', pays: ['OpenRouter · m'], asks: null })
    if (p === '/api/jobs/j9') return send({ job: { id: 'j9', status: 'queued', pays: ['OpenRouter · m'], asks: ['OpenRouter · n'] }, files: [] })
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token: 't' }))
  try {
    await withEnv({ SCANLOCAL_USER_DATA: dir }, async () => {
      const said = await quietly(() => main([scan, '--out', path.join(dir, 'out')]))
      assert.equal(said.result, 1)
      assert.ok(said.out.some((l) => /Queued bracket\.stl: it uses OpenRouter · m, which costs money/.test(l)), said.out.join('\n'))
      assert.ok(said.out.some((l) => /bracket\.stl: waiting for your OK: it would use OpenRouter · n, which costs money \(scan2cad allow j9, or in the app\)/.test(l)), said.out.join('\n'))
      const json = await quietly(() => main([scan, '--json', '--out', path.join(dir, 'out')]))
      const line = JSON.parse(json.out.find((l) => l.startsWith('{')))
      assert.deepEqual([line.status, line.pays, line.asks], ['queued', ['OpenRouter · m'], ['OpenRouter · n']])
    })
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

test('--clean: each scan cleaned with the cleanup preset Settings choose, its files beside it in "<scan> clean"', async () => {
  const { parseArgs } = await import('../bin/scan2cad.mjs')
  assert.deepEqual([parseArgs(['a.stl', '--clean']).clean, parseArgs(['a.stl', '--clean']).cleanWith], [true, null])
  assert.deepEqual([parseArgs(['a.stl', '--clean-with', 'fine']).clean, parseArgs(['a.stl', '--clean-with', 'fine']).cleanWith], [true, 'fine'])
  const dir = scratch()
  const scan = path.join(dir, 'bracket.ply')
  fs.writeFileSync(scan, 'ply\nformat ascii 1.0\nelement vertex 0\nend_header\n')
  const asked = []
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const send = (b, type = 'application/json') => {
      res.writeHead(200, { 'content-type': type })
      res.end(type === 'application/json' ? JSON.stringify(b) : b)
    }
    // No engine consent: cleaning reads nothing to an AI model.
    if (p === '/api/state') return send({ settings: { engine: { consent: false }, cleaning: { preset: 'fine', presets: [{ name: 'Mine' }] } } })
    if (p === '/api/jobs') {
      let body = ''
      req.on('data', (c) => (body += c))
      return req.on('end', () => {
        asked.push(JSON.parse(body))
        send({ id: 'c1' })
      })
    }
    if (p.includes('/files/')) return req.resume().on('end', () => send({ ok: true }))
    if (p.endsWith('/start')) return send({ ok: true })
    if (p === '/api/jobs/c1') return send({ job: { id: 'c1', status: 'done', result: { clean: { points: 1000, kept: 800, steps: 4, mesh: { triangles: 1500 } } } }, result: null, files: [{ name: 'bracket.ply_clean.ply' }, { name: 'bracket.ply_mesh.stl' }, { name: 'bracket_record.json' }] })
    if (p.endsWith('_record.json')) return send(Buffer.from('{ "kept":  "as it is" }\n'), 'application/json; charset=utf-8')
    if (p.startsWith('/api/jobs/c1/out/')) return send(Buffer.from('data'), 'application/octet-stream')
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token: 't' }))
  try {
    const { result, out } = await withEnv({ SCANLOCAL_USER_DATA: dir }, () => quietly(() => main([scan, '--clean'])))
    assert.equal(result, 0, out.join('\n'))
    assert.equal(asked[0].purpose, 'clean')
    assert.equal(asked[0].cleanPreset, 'Fine detail', 'Settings’ cleanup preset')
    assert.ok(fs.existsSync(path.join(dir, 'bracket clean', 'bracket.ply_clean.ply')))
    assert.equal(fs.readFileSync(path.join(dir, 'bracket clean', 'bracket_record.json'), 'utf8'), '{ "kept":  "as it is" }\n', 'a JSON file of the part is saved as it is')
    assert.ok(out.some((l) => /bracket\.ply: cleaned — 800 of 1,000 points kept, a mesh of 1,500 triangles/.test(l)), out.join('\n'))
    assert.ok(out.some((l) => /All 1 cleaned/.test(l)))
    const mine = await withEnv({ SCANLOCAL_USER_DATA: dir }, () => quietly(() => main([scan, '--clean-with', 'mine', '--quiet'])))
    assert.equal(mine.result, 0)
    assert.equal(asked[1].cleanPreset, 'Mine')
    const none = await withEnv({ SCANLOCAL_USER_DATA: dir }, () => quietly(() => main([scan, '--clean-with', 'Shiny'])))
    assert.equal(none.result, 2)
    assert.ok(none.out.some((l) => /no cleanup preset named "Shiny": draft, standard, fine, or Mine/.test(l)), none.out.join('\n'))
    assert.equal(asked.length, 2, 'nothing sent for an unknown preset')
  } finally {
    server.close()
  }
})

test('add: another scan sent to a finished part and waited out; refused, exit 1 with the reason', async () => {
  assert.deepEqual(parseAddArgs(['j9', 'u.stl', '--units', 'in', '--no-rebuild']), { job: 'j9', file: 'u.stl', units: 'in', across: null, shows: 'unseen', rebuild: false, wait: true })
  assert.equal(parseAddArgs(['j9', 'u.stl', '--across', '6.02']).across, 6.02)
  assert.throws(() => parseAddArgs(['j9', 'u.stl', '--across', 'x']), /calipers/)
  assert.throws(() => parseAddArgs(['j9']), /a job id and one scan/)
  assert.throws(() => parseAddArgs(['j9', 'u.stl', '--shows', 'all']), /unseen, any/)
  const dir = scratch()
  const scan = path.join(dir, 'under.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  let refuse = false
  let sent = null
  const added = { id: '0123abcd', file: 'under.stl', source: 'shape', overlap: 0.6, rms: 0.02, freshArea: 3900, before: { inferredPct: 38 }, places: [] }
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const send = (b) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(b))
    }
    if (p === '/api/state') return send({ settings: { engine: { consent: true } } })
    if (p === '/api/jobs/j9/scans/under.stl') return req.resume().on('end', () => send({ ok: true, id: '0123abcd', file: 'under.stl' }))
    if (p === '/api/jobs/j9/scans') {
      let b = ''
      return req.on('data', (d) => (b += d)).on('end', () => {
        sent = JSON.parse(b)
        send({ id: 'j9', name: 'plate' })
      })
    }
    if (p === '/api/jobs/j9') return send({ job: { id: 'j9', status: 'done', error: refuse ? 'The scan was not added: it could slide along Z.' : null }, result: { review: { withinT: 99 }, tolerance: { T: 0.1 }, provenance: { inferredPct: 2 }, ...(refuse ? {} : { addedScans: [added] }) } })
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token: 't' }))
  try {
    const run = () => withEnv({ SCANLOCAL_USER_DATA: dir }, () => quietly(() => main(['add', 'j9', scan])))
    const ok = await run()
    assert.equal(ok.result, 0, ok.out.join('\n'))
    assert.deepEqual(sent, { id: '0123abcd', file: 'under.stl', units: null, shows: 'unseen', rebuild: true })
    assert.ok(ok.out.some((l) => /2 % is without a scan now, 38 % before/.test(l)), ok.out.join('\n'))
    refuse = true
    const no = await run()
    assert.equal(no.result, 1)
    assert.ok(no.out.some((l) => /slide along Z/.test(l)))
  } finally {
    server.close()
  }
})
