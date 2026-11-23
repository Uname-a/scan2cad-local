// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in model runner and its downloads (AUDIT A10, S10, S11, R2, R4,
// R12): a finished part finished, pinned revisions, a key per launch, unloading
// when idle, a runner left over, free disk space, and the load time limit.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-runner-'))
process.env.SCANLOCAL_DATA_DIR = tmp
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const { downloadVerified, BuiltIn, CATALOGUE, LmStudio, hfUrl, isModelName, loadTimeoutMs, IDLE_UNLOAD_MIN } = await import('../src/localModels.js')
const { checkRoom, freeBytes } = await import('../src/disk.js')
const { runnerKeyFor, setRunnerKey } = await import('../src/runnerKeys.js')
const { createLlm } = await import('../src/llm.js')
const { JobStore } = await import('../src/jobs.js')

const GB = 1024 ** 3
const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'

// A minimal GGUF, as local.test.js writes one.
function gguf(kv) {
  const parts = []
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const str = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)])
  parts.push(Buffer.from('GGUF'), u32(3), u64(0), u64(Object.keys(kv).length))
  for (const [k, v] of Object.entries(kv)) {
    parts.push(str(k))
    if (typeof v === 'string') parts.push(u32(8), str(v))
    else parts.push(u32(4), u32(v))
  }
  return Buffer.concat(parts)
}

/** A file server that records the ranges asked for, answering 416 past the end as Hugging Face does. */
async function fileServer(body) {
  const asked = []
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
    asked.push(m ? Number(m[1]) : 0)
    if (m && Number(m[1]) >= body.length) {
      res.writeHead(416)
      return res.end()
    }
    if (m) {
      res.writeHead(206, { 'Content-Length': body.length - Number(m[1]) })
      return res.end(body.subarray(Number(m[1])))
    }
    res.end(body)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}/m.gguf`, asked }
}

const body = crypto.randomBytes(80_000)
const sha = crypto.createHash('sha256').update(body).digest('hex')

test('A10: a part already at full size is checked and finished, without asking past its end', async () => {
  const { url, asked } = await fileServer(body)
  const dest = path.join(tmp, 'a10', 'm.gguf')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(`${dest}.part`, body)
  let seen = 0
  await downloadVerified(url, dest, { size: body.length, sha256: sha, onBytes: (n) => (seen = n) })
  assert.deepEqual(asked, [], 'nothing asked of the server')
  assert.equal(seen, body.length)
  assert.ok(fs.readFileSync(dest).equals(body))
  assert.ok(!fs.existsSync(`${dest}.part`))

  // At full size but wrong: refused and deleted, so trying again starts clean.
  const bad = path.join(tmp, 'a10', 'bad.gguf')
  fs.writeFileSync(`${bad}.part`, crypto.randomBytes(body.length))
  await assert.rejects(downloadVerified(url, bad, { size: body.length, sha256: sha }), /SHA-256/)
  assert.ok(!fs.existsSync(`${bad}.part`))
  await downloadVerified(url, bad, { size: body.length, sha256: sha })
  assert.ok(fs.readFileSync(bad).equals(body))
})

test('A10: a part longer than the file is dropped and the download starts over', async () => {
  const { url, asked } = await fileServer(body)
  const dest = path.join(tmp, 'a10b', 'm.gguf')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(`${dest}.part`, Buffer.concat([body, Buffer.from('extra')]))
  await downloadVerified(url, dest, { size: body.length, sha256: sha })
  assert.deepEqual(asked, [0])
  assert.ok(fs.readFileSync(dest).equals(body))
})

test('A10: a 416 for a part the size says is short starts over', async () => {
  // The server's file is shorter than the size given (as if it changed): it answers 416 to the range.
  const { url, asked } = await fileServer(body.subarray(0, 1000))
  const dest = path.join(tmp, 'a10c', 'm.gguf')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(`${dest}.part`, body.subarray(0, 2000))
  await assert.rejects(downloadVerified(url, dest, { size: body.length, sha256: sha }), /is 1000 bytes, expected 80000/)
  assert.deepEqual(asked, [2000, 0], 'the range refused, then from the start')
})

test('S10: every catalogue download is pinned to a revision', () => {
  for (const c of CATALOGUE) {
    assert.match(c.hf.rev, /^[0-9a-f]{40}$/, `${c.id} has a pinned revision`)
    for (const f of [c.hf.file, c.hf.mmproj?.file].filter(Boolean)) {
      const url = hfUrl(c.hf, f)
      assert.ok(url.startsWith(`https://huggingface.co/${c.hf.repo}/resolve/${c.hf.rev}/`), url)
      assert.ok(!url.includes('/resolve/main/'))
    }
  }
  assert.throws(() => hfUrl({ repo: 'x/y' }, 'f.gguf'), /no pinned revision/)
})

test('R4: no download, nor a run, without room on the disk', async () => {
  assert.ok(freeBytes(tmp) > 0, 'this disk is read')
  assert.ok(freeBytes(path.join(tmp, 'not', 'yet', 'made')) > 0, 'a folder still to be made: its disk')
  assert.throws(() => checkRoom(tmp, 10 * GB, { what: 'Qwen3 8B', free: () => 4 * GB }), /Not enough disk space for Qwen3 8B: it needs 11\.0 GB and .* has 4\.0 GB free/)
  assert.equal(checkRoom(tmp, 1 * GB, { free: () => 4 * GB }), 4 * GB)
  assert.equal(checkRoom(tmp, 100 * GB, { free: () => null }), null, 'a disk that cannot be read is let through')

  const { url, asked } = await fileServer(body)
  const dest = path.join(tmp, 'r4', 'm.gguf')
  await assert.rejects(downloadVerified(url, dest, { size: body.length, sha256: sha, free: () => 1000 }), /Not enough disk space/)
  assert.deepEqual(asked, [], 'refused before asking')
  // A model: the whole of what is still to come, checked before anything starts.
  const rt = new BuiltIn({ binDir: tmp, modelsDir: path.join(tmp, 'r4models'), extraDirs: [], logFile: path.join(tmp, 'r4.log') })
  const c = CATALOGUE.find((x) => x.hf.mmproj)
  const need = c.hf.size + c.hf.mmproj.size
  await assert.rejects(rt.pull(c.id, () => {}, undefined, { free: () => need }), (err) => err.code === 'disk-full' && err.need > need && err.message.includes(c.label))

  // A run: refused plainly, the job failed with the reason, the runner never called.
  const dir = fs.mkdtempSync(path.join(tmp, 'jobs-'))
  let ran = 0
  const s = new JobStore({ dir, engine: null, settings: { get: () => ({}) }, free: () => 0.5 * GB, runners: { run: async () => (ran++, {}), edit: async () => ({}) } })
  const job = s.create({ name: 'part.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  for (let i = 0; i < 200 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(s.get(job.id).status, 'failed')
  assert.match(s.get(job.id).error, /Not enough disk space for this run/)
  assert.equal(ran, 0)
})

test('R12: the time a model may take to load grows with its size', () => {
  assert.equal(loadTimeoutMs(0), 5 * 60_000)
  assert.equal(loadTimeoutMs(5 * GB), 5 * 60_000, 'a small model keeps the 5 minutes')
  const big = loadTimeoutMs(63387346208)
  assert.ok(big > 25 * 60_000 && big < 35 * 60_000, `63 GB: ${big / 60_000} minutes`)
  assert.ok(loadTimeoutMs(20 * GB) < big)
})

// ---------------------------------------------------------------- a stand-in llama-server

const fakeScript = path.join(tmp, 'fake-llama.mjs')
fs.writeFileSync(
  fakeScript,
  `import http from 'node:http'
const args = process.argv.slice(2)
const port = Number(args[args.indexOf('--port') + 1])
const key = process.env.LLAMA_API_KEY
http.createServer((req, res) => {
  if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok' }))
  if (!key || req.headers.authorization !== 'Bearer ' + key) { res.writeHead(401); return res.end('{"error":{"message":"Invalid API Key"}}') }
  if (req.url === '/args') return res.end(JSON.stringify(args))
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
}).listen(port, '127.0.0.1')
`,
)

function runnerWithModel(name) {
  const root = fs.mkdtempSync(path.join(tmp, `${name}-`))
  fs.writeFileSync(path.join(root, EXE), '')
  const models = path.join(root, 'models')
  fs.mkdirSync(path.join(models, 'qwen3-8b'), { recursive: true })
  fs.writeFileSync(path.join(models, 'qwen3-8b', 'Qwen3-8B-Q4_K_M.gguf'), gguf({ 'general.architecture': 'llama', 'llama.block_count': 4, 'llama.attention.head_count': 8, 'llama.attention.head_count_kv': 2, 'llama.embedding_length': 512, 'llama.context_length': 32768, 'tokenizer.chat_template': 'tools' }))
  const spawned = []
  const rt = new BuiltIn({
    binDir: root, modelsDir: models, extraDirs: [], logFile: path.join(root, 'l.log'),
    spawnRunner: (bin, args, opts) => {
      spawned.push({ bin, args, env: opts.env })
      return spawn(process.execPath, [fakeScript, ...args], { ...opts, cwd: root })
    },
  })
  after(() => rt.stop())
  return { rt, root, spawned }
}

test('S11: the runner is started with a key of its own, which the app sends and others lack', async () => {
  const { rt, spawned } = runnerWithModel('s11')
  const a = await rt.ensureLoaded('qwen3-8b', 16384)
  assert.match(a.apiKey, /^[0-9a-f]{64}$/)
  assert.equal(spawned[0].env.LLAMA_API_KEY, a.apiKey, 'given in its environment')
  assert.ok(!spawned[0].args.some((x) => x.includes(a.apiKey)) && !spawned[0].args.includes('--api-key'), 'not on its command line')
  assert.equal(runnerKeyFor(a.baseUrl), a.apiKey)
  const root = a.baseUrl.replace(/\/v1$/, '')
  assert.equal((await fetch(`${root}/health`)).status, 200, 'health stays open, for the status check')
  assert.equal((await fetch(`${a.baseUrl}/chat/completions`, { method: 'POST', body: '{}' })).status, 401, 'another program, without the key, is refused')
  // The app's own calls (llm.js) carry it, without being given it: pipeline.js creates its client from the address alone.
  const llm = createLlm({ provider: 'custom', baseUrl: a.baseUrl, model: 'qwen3-8b' })
  const r = await llm.chat({ system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }], tools: [] })
  assert.equal(r.text, 'hi')
  // The same model again: the same runner and key.
  assert.equal((await rt.ensureLoaded('qwen3-8b', 16384)).apiKey, a.apiKey)
  assert.equal(spawned.length, 1)
  // Started again: a new key, the old one forgotten.
  await rt.stop()
  assert.equal(runnerKeyFor(a.baseUrl), null)
  const b = await rt.ensureLoaded('qwen3-8b', 16384)
  assert.notEqual(b.apiKey, a.apiKey)
  assert.equal(runnerKeyFor(b.baseUrl), b.apiKey)
  await rt.stop()
})

test('S11: a key goes only to the address it was made for', () => {
  setRunnerKey('http://127.0.0.1:9/v1', 'k')
  assert.equal(runnerKeyFor('http://127.0.0.1:9/v1/'), 'k')
  assert.equal(runnerKeyFor('http://127.0.0.1:10/v1'), null)
  assert.equal(runnerKeyFor('https://openrouter.ai/api/v1'), null)
  setRunnerKey('http://127.0.0.1:9/v1', null)
  assert.equal(runnerKeyFor('http://127.0.0.1:9/v1'), null)
})

test('R2: a model unused for a while, no job running, is unloaded; a job keeps it', async () => {
  const { rt } = runnerWithModel('r2')
  const a = await rt.ensureLoaded('qwen3-8b', 16384)
  assert.ok(fs.existsSync(rt.pidFile), 'its process noted, to be found if the app is killed')
  const t0 = rt.lastUsed
  const later = t0 + (IDLE_UNLOAD_MIN + 1) * 60_000
  // A job running: kept, and its clock starts again.
  assert.equal(await rt.checkIdle({ busy: () => true, now: later }), false)
  assert.equal(rt.lastUsed, later)
  assert.ok(rt.current)
  // No job, not yet long enough.
  assert.equal(await rt.checkIdle({ now: later + 60_000 }), false)
  let unloaded = null
  assert.equal(await rt.checkIdle({ now: later + IDLE_UNLOAD_MIN * 60_000, onUnload: (n) => (unloaded = n) }), true)
  assert.equal(unloaded, 'Qwen3 8B')
  assert.equal(rt.current, null)
  assert.equal(runnerKeyFor(a.baseUrl), null)
  assert.ok(!fs.existsSync(rt.pidFile))
  assert.equal(await rt.checkIdle({ now: Number.MAX_SAFE_INTEGER }), false, 'nothing loaded: nothing to do')
})

/** A process that has exited: its pid, now free. */
async function deadPid() {
  const p = spawn(process.execPath, ['-e', ''])
  await new Promise((r) => p.on('exit', r))
  return p.pid
}

test('R2: a runner left by an app that was killed is stopped at the next start, and nothing else', async () => {
  const rt = new BuiltIn({ binDir: tmp, modelsDir: tmp, extraDirs: [], logFile: path.join(tmp, 'reap', 'l.log') })
  fs.mkdirSync(path.dirname(rt.pidFile), { recursive: true })
  const sleeper = () => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'])
  const owner = await deadPid()

  // Still llama-server, its app gone: stopped.
  const left = sleeper()
  fs.writeFileSync(rt.pidFile, JSON.stringify({ pid: left.pid, owner, port: 8475 }))
  assert.equal(await rt.reapLeftover({ image: async () => EXE }), left.pid)
  await new Promise((r) => left.on('exit', r))
  assert.ok(!fs.existsSync(rt.pidFile))

  // Its pid since taken by another program: left alone (the real check reads the process's name).
  const other = sleeper()
  after(() => other.kill())
  fs.writeFileSync(rt.pidFile, JSON.stringify({ pid: other.pid, owner, port: 8475 }))
  assert.equal(await rt.reapLeftover(), null)
  assert.equal(other.exitCode, null, 'node is not llama-server: still running')
  assert.ok(!fs.existsSync(rt.pidFile))

  // Its app still running (another copy): its runner is its own.
  fs.writeFileSync(rt.pidFile, JSON.stringify({ pid: other.pid, owner: process.pid, port: 8475 }))
  assert.equal(await rt.reapLeftover({ image: async () => EXE }), null)
  assert.equal(other.exitCode, null)
  assert.ok(fs.existsSync(rt.pidFile))
  fs.rmSync(rt.pidFile)
  assert.equal(await rt.reapLeftover(), null, 'no file: nothing to do')
})

// ---------------------------------------------------------------- a connection that slows, stops or drops

const { SpeedWatch } = await import('../src/localModels.js')

test('the speed watch: a connection far below the best is slow, one with nothing is stalled, a slow line is not', () => {
  const w = new SpeedWatch({ windowMs: 10_000, idleMs: 30_000, slowShare: 0.15 })
  w.connected(0, 0)
  let have = 0
  for (let t = 1000; t <= 20_000; t += 1000) assert.equal(w.check(t, (have += 80e6)), 'ok')
  assert.ok(Math.abs(w.best - 80e6) < 1, `best ${w.best}`)
  // The next connection, from where the last left off, stuck at 1.5 MB/s.
  w.connected(20_000, have)
  const verdicts = []
  for (let t = 21_000; t <= 31_000; t += 1000) verdicts.push(w.check(t, (have += 1.5e6)))
  assert.deepEqual(verdicts.slice(0, 9), Array(9).fill('ok'), 'judged only after a whole window')
  assert.equal(verdicts.at(-1), 'slow')
  assert.ok(Math.abs(w.best - 80e6) < 1, 'a slow connection does not lower the best')
  // Nothing at all over a window, after something came: stalled, not slow.
  w.connected(32_000, have)
  let z
  for (let t = 33_000; t <= 42_000; t += 1000) z = w.check(t, have)
  assert.equal(z, 'stalled')
  // Nothing at all for idleMs, with no best yet: stalled.
  w.best = 0
  w.connected(40_000, have)
  let v
  for (let t = 41_000; t <= 70_000; t += 1000) v = w.check(t, have)
  assert.equal(v, 'stalled')

  // What came at once is counted though the first check after a whole window comes late (a busy computer): the trickle
  // after it is a crawl, not the best there was.
  const late = new SpeedWatch({ windowMs: 1000, idleMs: 2000, slowShare: 0.15 })
  late.connected(0, 0)
  for (const t of [250, 500]) assert.equal(late.check(t, 200_000), 'ok')
  assert.equal(late.check(1600, 200_500), 'ok')
  assert.ok(late.best > 100_000, `best ${late.best}`)
  assert.equal(late.check(2700, 201_000), 'slow')

  // A line that is slow throughout is measured against itself: never slow.
  const s = new SpeedWatch({ windowMs: 10_000, idleMs: 30_000 })
  s.connected(0, 0)
  let n = 0
  for (let t = 1000; t <= 120_000; t += 1000) assert.equal(s.check(t, (n += 1e6 * (0.9 + 0.2 * Math.random()))), 'ok')
})

/** A server whose first connection behaves as told (behave(req, res, from)) and whose later ones send the rest at once. */
async function flakyServer(file, behave) {
  const asked = []
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
    const from = m ? Number(m[1]) : 0
    asked.push(from)
    res.writeHead(m ? 206 : 200, { 'Content-Length': file.length - from })
    if (asked.length === 1) return behave(req, res, from)
    res.end(file.subarray(from))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}/m.gguf`, asked }
}

const big = crypto.randomBytes(600_000)
const bigSha = crypto.createHash('sha256').update(big).digest('hex')
// Windows of a second or two (20 s in use): wide enough that a busy computer's late timers do not look like a slow line.
const quick = { windowMs: 1000, idleMs: 2000, slowShare: 0.15 }

/** Send file from `from` in pieces of `piece` bytes every `ms`, `until` bytes in all (then stop sending, never ending). */
function trickle(res, file, { from = 0, until = file.length, piece, ms, then = () => {} }) {
  let at = from
  const t = setInterval(() => {
    if (res.destroyed) return clearInterval(t)
    if (at >= until) {
      clearInterval(t)
      return then()
    }
    res.write(file.subarray(at, Math.min(until, at + piece)))
    at += piece
  }, ms)
}

test('a connection that slows to a crawl is left for another, from where the file is', { timeout: 60_000 }, async () => {
  // 200 KB at once, then 500 bytes a second.
  const { url, asked } = await flakyServer(big, (req, res) => res.write(big.subarray(0, 200_000), () => trickle(res, big, { from: 200_000, piece: 100, ms: 200 })))
  const dest = path.join(tmp, 'slow', 'm.gguf')
  const why = []
  await downloadVerified(url, dest, { size: big.length, sha256: bigSha, stall: quick, onReconnect: (r) => why.push(r.why) })
  assert.deepEqual(why, ['slow'])
  assert.equal(asked.length, 2)
  assert.ok(asked[1] >= 200_000, `resumed from ${asked[1]}`)
  assert.ok(fs.readFileSync(dest).equals(big))
})

test('a connection that stops, or drops, is picked up by another', async () => {
  const stops = await flakyServer(big, (req, res) => res.write(big.subarray(0, 250_000)))
  const a = path.join(tmp, 'stops', 'm.gguf')
  const whyA = []
  await downloadVerified(stops.url, a, { size: big.length, sha256: bigSha, stall: quick, onReconnect: (r) => whyA.push(r.why) })
  // On a busy computer a stop can show first as a crawl: one reconnect either way, from what had come.
  assert.equal(whyA.length, 1)
  assert.ok(['stalled', 'slow'].includes(whyA[0]), whyA[0])
  assert.equal(stops.asked.length, 2)
  assert.ok(stops.asked[1] > 0 && stops.asked[1] <= 250_000, `resumed from ${stops.asked[1]}`)
  assert.ok(fs.readFileSync(a).equals(big))

  const drops = await flakyServer(big, (req, res) => res.write(big.subarray(0, 250_000), () => setTimeout(() => res.destroy(), 50)))
  const b = path.join(tmp, 'drops', 'm.gguf')
  const whyB = []
  await downloadVerified(drops.url, b, { size: big.length, sha256: bigSha, stall: quick, onReconnect: (r) => whyB.push(r.why) })
  assert.deepEqual(whyB, ['dropped'])
  // Dropped before all it was sent had come: resumed from what had.
  assert.equal(drops.asked.length, 2)
  assert.ok(drops.asked[1] > 0 && drops.asked[1] <= 250_000, `resumed from ${drops.asked[1]}`)
  assert.ok(fs.readFileSync(b).equals(big))
})

// A line slow from the start, never cut off, is the speed watch's test above, on its own clock: here, with real
// timers, a busy computer's stalls can look like a line that slowed, so it is not tried.
test('a connection that keeps stopping is given up, the part kept', async () => {
  // Every connection sends a little and stops.
  const asked = []
  const server = http.createServer((req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
    asked.push(from)
    res.writeHead(from ? 206 : 200, { 'Content-Length': big.length - from })
    res.write(big.subarray(from, from + 10_000))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.closeAllConnections())
  const b = path.join(tmp, 'stuck', 'm.gguf')
  await assert.rejects(
    downloadVerified(`http://127.0.0.1:${server.address().port}/m.gguf`, b, { size: big.length, sha256: bigSha, stall: { ...quick, maxStallReconnects: 2 } }),
    /kept stopping: 3 connections in a row\. Try again to resume/,
  )
  assert.equal(asked.length, 3)
  assert.equal(fs.statSync(`${b}.part`).size, 30_000, 'what came is kept, to resume')
  server.close()
})

test('a model name that reads as a switch never reaches LM Studio’s command line (PLAN SEC-6)', async () => {
  for (const ok of ['qwen/qwen3-14b', 'gpt-oss:20b', 'a name with spaces', 'mistral-small-3.2@q4']) assert.equal(isModelName(ok), true, ok)
  for (const bad of ['-y', '--help', ' -y', '', ' ', 'a\nb', null, 7]) assert.equal(isModelName(bad), false, String(bad))
  const lm = new LmStudio()
  lm.binary = () => assert.fail('asked for the program')
  lm.start = () => assert.fail('started')
  await assert.rejects(lm.ensureLoaded('--identifier', 4096), /Not a model name/)
  lm.binary = () => 'no-such-program'
  await assert.rejects(lm.pull('--help'), /Not a model name/)
})
