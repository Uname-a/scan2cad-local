// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Two loads of the built-in model runner at once (Settings → Test while a job starts): the first one's failure no
// longer stops the runner the second started (AUDIT-2026-11-30 L6). A stand-in llama-server, as localrunner.test.js.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-loads-'))
process.env.SCANLOCAL_DATA_DIR = tmp
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { BuiltIn } = await import('../src/localModels.js')

const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'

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

const fakeScript = path.join(tmp, 'fake-llama.mjs')
fs.writeFileSync(
  fakeScript,
  `import http from 'node:http'
const args = process.argv.slice(2)
const port = Number(args[args.indexOf('--port') + 1])
http.createServer((req, res) => res.end(JSON.stringify({ status: 'ok' }))).listen(port, '127.0.0.1')
`,
)

test('L6: two loads at once: the first fails, the second’s runner is left running', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'rt-'))
  fs.writeFileSync(path.join(root, EXE), '')
  const models = path.join(root, 'models')
  fs.mkdirSync(path.join(models, 'qwen3-8b'), { recursive: true })
  fs.writeFileSync(path.join(models, 'qwen3-8b', 'Qwen3-8B-Q4_K_M.gguf'), gguf({ 'general.architecture': 'llama', 'llama.block_count': 4, 'llama.attention.head_count': 8, 'llama.attention.head_count_kv': 2, 'llama.embedding_length': 512, 'llama.context_length': 32768, 'tokenizer.chat_template': 'tools' }))
  let n = 0
  const procs = []
  const rt = new BuiltIn({
    binDir: root,
    modelsDir: models,
    extraDirs: [],
    logFile: path.join(root, 'l.log'),
    spawnRunner: (bin, args, opts) => {
      // The first launch fails at once (its model will not load); the second answers.
      const p = ++n === 1 ? spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(3), 50)'], { ...opts, cwd: root }) : spawn(process.execPath, [fakeScript, ...args], { ...opts, cwd: root })
      procs.push(p)
      return p
    },
  })
  after(() => rt.stop())
  const [a, b] = await Promise.allSettled([rt.ensureLoaded('qwen3-8b', 8192), rt.ensureLoaded('qwen3-8b', 16384)])
  assert.equal(a.status, 'rejected')
  assert.match(a.reason.message, /could not start/)
  assert.equal(b.status, 'fulfilled', String(b.reason?.message))
  assert.equal(procs.length, 2)
  assert.equal(procs[1].exitCode, null, 'the second’s runner still running')
  assert.equal(rt.current?.contextTokens, 16384)
  assert.equal((await rt.status()).running, true)
  await rt.stop()
})
