// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Local models: hardware parsing, planning, GGUF facts, verified downloads,
// finding models on disk, the recommendation, and the agent's limits.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-local-'))
process.env.SCANLOCAL_DATA_DIR = tmp

const { parseNvidiaSmi, parseWindowsAdapters, parseLinuxDrm, appleUnified, usableMemory } = await import('../src/hardware.js')
const { planFit, estimateBytes, downloadVerified, BuiltIn, localOverview, CATALOGUE } = await import('../src/localModels.js')
const { readGgufMeta, modelFacts } = await import('../src/gguf.js')
const { agentLimits } = await import('../src/agent.js')

const GB = 1024 ** 3

// A minimal GGUF writer for the tests.
function gguf(kv) {
  const parts = []
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const str = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)])
  parts.push(Buffer.from('GGUF'), u32(3), u64(0), u64(Object.keys(kv).length))
  for (const [k, v] of Object.entries(kv)) {
    parts.push(str(k))
    if (typeof v === 'string') parts.push(u32(8), str(v))
    else if (typeof v === 'boolean') parts.push(u32(7), Buffer.from([v ? 1 : 0]))
    else if (Array.isArray(v) && typeof v[0] === 'string') parts.push(u32(9), u32(8), u64(v.length), ...v.map(str))
    else if (Array.isArray(v) && typeof v[0] === 'boolean') parts.push(u32(9), u32(7), u64(v.length), Buffer.from(v.map((x) => (x ? 1 : 0))))
    else if (Array.isArray(v)) parts.push(u32(9), u32(4), u64(v.length), ...v.map(u32))
    else parts.push(u32(4), u32(v))
  }
  return Buffer.concat(parts)
}

test('nvidia-smi, Windows registry, Linux DRM and Apple outputs parse', () => {
  const n = parseNvidiaSmi('NVIDIA GeForce RTX 5070 Ti, 16303, 7505, 617.14\n')
  assert.equal(n[0].vendor, 'nvidia')
  assert.equal(n[0].vramBytes, 16303 * 1024 * 1024)
  const w = parseWindowsAdapters('[{"DriverDesc":"AMD Radeon RX 7900 XTX","Mem":25753026560},{"DriverDesc":"Intel(R) UHD Graphics","Mem":134217728}]')
  assert.deepEqual(w.map((g) => g.vendor), ['amd', 'intel'])
  assert.equal(parseWindowsAdapters('{"DriverDesc":"NVIDIA RTX 4090","Mem":25769803776}')[0].vramBytes, 25769803776)
  const l = parseLinuxDrm([{ vendor: '0x1002', vram: String(16 * GB), used: String(GB), name: 'Radeon' }, { vendor: '0x8086', vram: '0' }])
  assert.equal(l.length, 1)
  assert.equal(l[0].freeBytes, 15 * GB)
  const a = appleUnified({ brand: 'Apple M3 Max', memsize: String(64 * GB) })
  assert.equal(a.unified, true)
  assert.equal(a.vramBytes, Math.floor(64 * GB * 0.75))
  assert.equal(appleUnified({ brand: 'Intel(R) Core(TM) i9', memsize: String(32 * GB) }), null)
})

test('usable memory: the big GPU less 10 %, Apple unified, else half the RAM', () => {
  assert.equal(usableMemory({ gpus: [{ vendor: 'nvidia', vramBytes: 16 * GB }, { vendor: 'intel', vramBytes: 2 * GB }], ramBytes: 64 * GB }).bytes, Math.floor(16 * GB * 0.9))
  assert.equal(usableMemory({ gpus: [{ vendor: 'apple', vramBytes: 48 * GB, unified: true }], ramBytes: 64 * GB }).where, 'unified')
  const cpu = usableMemory({ gpus: [{ vendor: 'intel', vramBytes: 2 * GB }], ramBytes: 32 * GB })
  assert.equal(cpu.where, 'cpu')
  assert.equal(cpu.bytes, 16 * GB)
})

test('planning picks the largest context that fits, else partial, else no', async () => {
  const hw = { usable: { bytes: 14 * GB, where: 'gpu' }, ramBytes: 64 * GB }
  const small = await planFit({ sizeBytes: 7 * GB, kvKB: 16 }, hw)
  assert.deepEqual([small.fit, small.contextTokens], ['gpu', 65536])
  const mid = await planFit({ sizeBytes: 9 * GB, kvKB: 160 }, hw)
  assert.equal(mid.fit, 'gpu')
  assert.ok(mid.contextTokens < 65536 && estimateBytes({ sizeBytes: 9 * GB, kvKB: 160 }, mid.contextTokens) <= 14 * GB)
  const big = await planFit({ sizeBytes: 20 * GB, kvKB: 256 }, hw)
  assert.deepEqual([big.fit, big.contextTokens], ['partial', 16384])
  assert.ok(big.gpuShare > 0 && big.gpuShare < 1)
  assert.equal((await planFit({ sizeBytes: 63 * GB, kvKB: 36 }, hw)).fit, 'no')
  assert.equal((await planFit({ sizeBytes: 3 * GB, kvKB: 50, maxContext: 8192 }, hw)).contextTokens, 8192, 'never past what the model was trained for')
})

test('GGUF facts: KV per token, sliding windows, tools, vocabulary skipped', () => {
  const f = path.join(tmp, 'tiny.gguf')
  fs.writeFileSync(f, gguf({
    'general.architecture': 'llama', 'general.name': 'Tiny', 'general.size_label': '1B',
    'llama.block_count': 4, 'llama.attention.head_count': 8, 'llama.attention.head_count_kv': 2, 'llama.embedding_length': 512, 'llama.context_length': 8192,
    'tokenizer.ggml.tokens': Array.from({ length: 5000 }, (_, i) => `tok${i}`),
    'tokenizer.chat_template': '{% if tools %}...{% endif %}',
  }))
  const x = modelFacts(readGgufMeta(f).meta)
  assert.equal(x.contextLength, 8192)
  assert.equal(x.kvKB, Math.round((4 * 2 * (64 + 64) * 2) / 1024))
  assert.equal(x.tools, true)
  const g = path.join(tmp, 'swa.gguf')
  fs.writeFileSync(g, gguf({
    'general.architecture': 'gemma4', 'gemma4.block_count': 6, 'gemma4.attention.head_count': 8, 'gemma4.attention.head_count_kv': [8, 8, 8, 8, 8, 1],
    'gemma4.attention.key_length': 512, 'gemma4.attention.value_length': 512, 'gemma4.attention.key_length_swa': 256, 'gemma4.attention.value_length_swa': 256,
    'gemma4.attention.sliding_window': 1024, 'gemma4.attention.sliding_window_pattern': [true, true, true, true, true, false],
  }))
  const y = modelFacts(readGgufMeta(g).meta)
  assert.equal(y.kvKB, 2, 'only the one global layer grows with the context: 1 head × 1024 × 2 bytes')
  assert.equal(y.swaBytes, 5 * 8 * 512 * 2 * 1024)
})

test('downloads resume, check the SHA-256, and delete a bad file', async () => {
  const body = crypto.randomBytes(200_000)
  const sha = crypto.createHash('sha256').update(body).digest('hex')
  const ranges = []
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
    ranges.push(m ? Number(m[1]) : 0)
    if (m) {
      res.writeHead(206, { 'Content-Length': body.length - Number(m[1]) })
      res.end(body.subarray(Number(m[1])))
    } else res.end(body)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/m.gguf`
  const dest = path.join(tmp, 'dl', 'm.gguf')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(`${dest}.part`, body.subarray(0, 50_000))
  let last = 0
  await downloadVerified(url, dest, { size: body.length, sha256: sha, onBytes: (n) => (last = n) })
  assert.deepEqual(ranges, [50_000])
  assert.equal(last, body.length)
  assert.ok(fs.readFileSync(dest).equals(body))
  const bad = path.join(tmp, 'dl', 'bad.gguf')
  await assert.rejects(downloadVerified(url, bad, { size: body.length, sha256: '0'.repeat(64) }), /SHA-256/)
  assert.ok(!fs.existsSync(bad) && !fs.existsSync(`${bad}.part`))
})

test('the built-in runtime finds downloads and LM Studio models, with their vision files', async () => {
  const models = path.join(tmp, 'models')
  const lms = path.join(tmp, 'lms')
  const facts = { 'general.architecture': 'llama', 'llama.block_count': 4, 'llama.attention.head_count': 8, 'llama.attention.head_count_kv': 2, 'llama.embedding_length': 512, 'llama.context_length': 32768, 'tokenizer.chat_template': 'tools' }
  fs.mkdirSync(path.join(models, 'qwen3-8b'), { recursive: true })
  fs.writeFileSync(path.join(models, 'qwen3-8b', 'Qwen3-8B-Q4_K_M.gguf'), gguf(facts))
  fs.mkdirSync(path.join(lms, 'pub', 'Thing-GGUF'), { recursive: true })
  fs.writeFileSync(path.join(lms, 'pub', 'Thing-GGUF', 'thing-Q4_K_M.gguf'), gguf(facts))
  fs.writeFileSync(path.join(lms, 'pub', 'Thing-GGUF', 'mmproj-thing-F16.gguf'), gguf({ 'general.architecture': 'clip' }))
  const rt = new BuiltIn({ binDir: tmp, modelsDir: models, extraDirs: [lms], logFile: path.join(tmp, 'l.log') })
  const list = await rt.models()
  assert.equal(list.length, 2)
  const q = list.find((m) => m.id === 'qwen3-8b')
  assert.equal(q.catalogue, 'qwen3-8b')
  assert.equal(q.source, 'downloaded')
  const t = list.find((m) => m.id.startsWith('found:'))
  assert.equal(t.vision, true)
  assert.equal(t.source, 'LM Studio')
  assert.equal((await rt.status()).installed, false, 'no llama-server in this folder')
})

test('the recommendation is the best model that fits the GPU and reads pictures', async () => {
  const none = { status: async () => ({ installed: false, running: false }), models: async () => [] }
  const hw16 = { usable: { bytes: 14.3 * GB, where: 'gpu' }, ramBytes: 64 * GB }
  const o = await localOverview(hw16, { runtimes: { builtin: none } })
  const rec = o.suggestions.find((s) => s.id === o.recommended)
  assert.equal(rec.vision, true)
  assert.equal(rec.plan.fit, 'gpu')
  const better = CATALOGUE.slice(0, CATALOGUE.indexOf(CATALOGUE.find((c) => c.id === rec.id))).filter((c) => c.vision)
  for (const c of better) assert.notEqual(o.suggestions.find((s) => s.id === c.id).plan.fit, 'gpu', `${c.id} would have been a better pick`)
  const tiny = await localOverview({ usable: { bytes: 3 * GB, where: 'cpu' }, ramBytes: 8 * GB }, { runtimes: { builtin: none } })
  assert.ok(tiny.recommended === null || tiny.suggestions.find((s) => s.id === tiny.recommended).plan.fit === 'partial')
})

test('agent limits shrink with the context; cloud models keep the defaults', () => {
  assert.deepEqual(agentLimits(null), { resultChars: 12000, imagesPerTurn: 3, contextChars: 450000, small: false })
  const k32 = agentLimits(32768)
  assert.equal(k32.imagesPerTurn, 1)
  assert.ok(k32.resultChars < 12000 && k32.resultChars >= 2500)
  assert.ok(k32.contextChars < 32768 * 3.2)
  assert.ok(agentLimits(65536).resultChars > k32.resultChars)
})
