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

const { downloadVerified, BuiltIn, CATALOGUE, hfUrl, loadTimeoutMs, IDLE_UNLOAD_MIN } = await import('../src/localModels.js')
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
