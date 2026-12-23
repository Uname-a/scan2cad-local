// SPDX-License-Identifier: AGPL-3.0-only
// Limits that keep a run honest and the work safe: the spend limit priced for Anthropic and free on this computer,
// a model call that stalls given up and tried again, Ollama's variants kept apart by size, the inbox taking only
// scans, a running job never deleted by a refused delete, a cancelled run's checkpoint kept, and the pages' policy.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-limits-'))
process.env.SCANLOCAL_DATA_DIR = tmp
const { anthropicCost, retryAfterMs, isRetryable, createLlm, LlmError } = await import('../src/llm.js')
const { ollamaAlias, isOllamaAlias } = await import('../src/localModels.js')
const { isPointText } = await import('../src/meshprep.js')
const { Inbox, freeName } = await import('../src/inbox.js')
const { JobStore } = await import('../src/jobs.js')
const { writeCheckpoint } = await import('../src/pipeline.js')
const { pageCsp, outFileHeaders } = await import('../src/service.js')

test('Anthropic calls are priced from the list: input, output, cache reads and writes; unknown models stay unpriced', () => {
  // Opus 5.5: $4 in, $20 out, cache reads 5 % of input, 5-minute writes 1.25 ×.
  const u = { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 }
  assert.ok(Math.abs(anthropicCost('claude-opus-5-5', u) - (4 + 20 + 0.2 + 5)) < 1e-9)
  // Fable 5.2: reads at 2.5 % ($0.20); a 1-hour write at 2 ×.
  const v = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }
  assert.ok(Math.abs(anthropicCost('claude-fable-5-2', v) - (0.2 + 16)) < 1e-9)
  // Haiku 5.5 over 100 000 tokens of prompt: the higher rate.
  assert.ok(Math.abs(anthropicCost('claude-haiku-5-5', { input_tokens: 200000, output_tokens: 0 }) - 0.1) < 1e-9)
  assert.ok(Math.abs(anthropicCost('claude-sonnet-4-6-20260101', { input_tokens: 1e6 }) - 3) < 1e-9, 'a dated id is its model')
  assert.equal(anthropicCost('claude-opus-4-5', { input_tokens: 1 }), null)
  assert.equal(anthropicCost('some-proxy-model', { input_tokens: 1 }), null)
})

test('a retry waits as the provider asks, and only failures worth repeating are repeated', () => {
  assert.equal(retryAfterMs('3'), 3000)
  assert.equal(retryAfterMs('600'), 120000, 'at most two minutes')
  assert.equal(retryAfterMs(new Date(Date.UTC(2026, 0, 1, 0, 0, 10)).toUTCString(), Date.UTC(2026, 0, 1)), 10000)
  assert.equal(retryAfterMs(null), null)
  assert.equal(retryAfterMs('soon'), null)
  assert.equal(isRetryable(new LlmError('x', { retryable: true })), true)
  assert.equal(isRetryable(Object.assign(new Error('t'), { name: 'TimeoutError' })), true)
  assert.equal(isRetryable(new TypeError('fetch failed')), true)
  assert.equal(isRetryable(new TypeError("Cannot read properties of undefined (reading 'x')")), false, 'a bug is not retried')
})

test('a model call that stalls is given up at its time limit and tried again; a local model costs $0, known', async () => {
  let calls = 0
  const server = http.createServer((req, res) => {
    calls++
    if (calls === 1) return // stalls: never answers
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.close())
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
  const llm = createLlm({ provider: 'lmstudio', baseUrl, model: 'm', timeoutMs: 300 })
  const r = await llm.chat({ system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] })
  assert.equal(r.text, 'hi')
  assert.equal(calls, 2, 'the stalled call was given up and made again')
  assert.equal(r.usage.cost, 0, 'this computer: nothing spent, and known')
})

test("Ollama's variants keep the model's size: two sizes never share one", () => {
  assert.equal(ollamaAlias('qwen3:14b', 32768), 'qwen3-14b-s2c32k')
  assert.equal(ollamaAlias('qwen3:8b', 32768), 'qwen3-8b-s2c32k')
  assert.equal(ollamaAlias('qwen3:latest', 65536, true), 'qwen3-s2c64k-cpu', 'as named before')
  assert.match(ollamaAlias('hf.co/user/Model-GGUF:Q4_K_M', 32768), /^[\w.-]+-s2c32k$/)
  assert.ok(isOllamaAlias('qwen3-14b-s2c32k:latest') && isOllamaAlias('qwen3-s2c64k-cpu'))
  assert.ok(!isOllamaAlias('qwen3:14b'))
})

test('the inbox takes a .txt only when it holds points, numbers names already processed, and does not repeat a failed copy', async () => {
  const folder = path.join(tmp, 'inbox')
  fs.mkdirSync(path.join(folder, 'processed'), { recursive: true })
  const pts = path.join(folder, 'cloud.txt')
  fs.writeFileSync(pts, 'X Y Z\n1 2 3\n4.5 5 6\n7,8,9\n-1e-3 2 3 0 0 1\n')
  fs.writeFileSync(path.join(folder, 'README.txt'), 'Notes on the scan.\nTurntable, 12 passes.\n3 markers lost.\n')
  fs.writeFileSync(path.join(folder, 'processed', 'cloud.txt'), 'an earlier one')
  assert.ok(isPointText(pts))
  assert.ok(!isPointText(path.join(folder, 'README.txt')))
  let n = 0
  const jobs = {
    removed: [],
    create: () => ({ id: `j${n++}` }),
    inputPath: (id, name) => {
      fs.mkdirSync(path.join(tmp, 'ij', id), { recursive: true })
      return path.join(tmp, 'ij', id, name)
    },
    start: () => {},
    remove(id) {
      this.removed.push(id)
    },
  }
  const inbox = new Inbox({ jobs, folder })
  await inbox.scan(0)
  const made = await inbox.scan(5000)
  assert.equal(made.length, 1, 'the cloud, not the README')
  assert.ok(fs.existsSync(path.join(folder, 'README.txt')), 'the README is left where it is')
  assert.equal(fs.readFileSync(path.join(folder, 'processed', 'cloud.txt'), 'utf8'), 'an earlier one', 'the earlier file is kept')
  assert.ok(fs.existsSync(path.join(folder, 'processed', 'cloud (2).txt')))
  assert.equal(freeName(path.join(folder, 'processed'), 'cloud.txt'), path.join(folder, 'processed', 'cloud (3).txt'))
  // A copy that fails: one draft made and removed, and no new job every scan after it.
  jobs.inputPath = () => path.join(tmp, 'no-such-folder', 'x', 'part.stl')
  fs.writeFileSync(path.join(folder, 'part.stl'), 'solid x')
  await inbox.scan(10000)
  assert.deepEqual(await inbox.scan(15000), [])
  assert.deepEqual(await inbox.scan(20000), [])
  assert.deepEqual(await inbox.scan(25000), [])
  assert.equal(jobs.removed.length, 1)
  assert.ok(fs.existsSync(path.join(folder, 'part.stl')))
})

test('a running job is not deleted, nor cancelled, by a refused delete; a cancelled run keeps its checkpoint to pick up', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'jobs-'))
  let started
  const running = new Promise((r) => (started = r))
  const s = new JobStore({
    dir,
    engine: null,
    settings: { get: () => ({}) },
    runners: {
      run: (spec, ctx) =>
        new Promise((resolve, reject) => {
          // As the pipeline does once modelling has begun: a checkpoint after some turns.
          const project = path.join(spec.dir, 'prep.bananascan')
          fs.writeFileSync(project, 'project')
          writeCheckpoint(spec.dir, { turns: 8, usage: { cost: 1.25 } }, project)
          ctx.signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })))
          started()
        }),
      edit: async () => ({}),
    },
  })
  const job = s.create({ name: 'part.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'part.stl'), 'solid x')
  s.start(job.id)
  await running
  assert.throws(() => s.remove(job.id), (e) => e.code === 'busy')
  assert.equal(s.get(job.id).status, 'running', 'the refused delete cancelled nothing')
  s.cancel(job.id)
  await new Promise((r) => setTimeout(r, 50))
  const j = s.get(job.id)
  assert.equal(j.status, 'cancelled')
  assert.deepEqual([j.interrupted.kind, j.interrupted.turns, j.interrupted.cost, j.interrupted.cancelled], ['run', 8, 1.25, true])
  s.remove(job.id)
  assert.ok(!s.get(job.id), 'stopped, it is deleted')
})

test("the app's pages may run only their own scripts; a job's files are sandboxed but for pictures and PDFs", () => {
  const map = '{ "imports": { "three": "./vendor/three/three.module.min.js" } }'
  const csp = pageCsp(`<script type="importmap">${map}</script><script src="app.js" type="module"></script>`)
  const hash = crypto.createHash('sha256').update(map).digest('base64')
  assert.match(csp, new RegExp(`script-src 'self' 'sha256-${hash.replace(/[+/]/g, '\\$&')}'`))
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /object-src 'none'/)
  assert.ok(!/unsafe-inline'[^;]*;?\s*$/.test(csp.split('script-src')[1]), 'no inline script but by its hash')
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(pageCsp(html), /'sha256-/, "index.html's import map is let through")
  // Studio's window (STUDIO.md W39) under the same policy: one map for both, and nothing in either the policy would refuse.
  const studio = fs.readFileSync(new URL('../public/studio.html', import.meta.url), 'utf8')
  const mapOf = (page) => page.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1]
  assert.ok(mapOf(html), 'the map is read')
  assert.equal(mapOf(studio), mapOf(html), "studio.html's import map is index.html's")
  assert.equal(pageCsp(studio), pageCsp(html))
  for (const [name, page] of Object.entries({ 'index.html': html, 'studio.html': studio })) {
    const inline = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, tag, code]) => code.trim() && !/type="importmap"/.test(tag))
    assert.deepEqual(inline.map((m) => m[0].slice(0, 80)), [], `${name}: no script written in the page`)
    assert.deepEqual([...page.matchAll(/<[a-z][^>]*\son[a-z]+\s*=[^>]*>/gi)].map((m) => m[0].slice(0, 80)), [], `${name}: no handler written in the page`)
    assert.doesNotMatch(page, /(?:href|src)="(?:javascript:|https?:[^"]*\.js")/i, `${name}: no script from elsewhere`)
  }
  assert.match(outFileHeaders('part_inspection.html')['Content-Security-Policy'], /^sandbox/)
  assert.match(outFileHeaders('section.svg')['Content-Security-Policy'], /^sandbox/)
  assert.equal(outFileHeaders('part_inspection.pdf')['Content-Security-Policy'], undefined)
  assert.equal(outFileHeaders('part_model.png')['X-Content-Type-Options'], 'nosniff')
})
