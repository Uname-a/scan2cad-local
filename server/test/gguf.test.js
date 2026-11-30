// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A GGUF's header read for planning (gguf.js): the counts a file gives are held to what a model can have, so a
// crafted or broken file in the models folder cannot hold the service (AUDIT-2026-11-30 S8).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readGgufMeta, modelFacts, MAX_LAYERS } from '../src/gguf.js'

/** A GGUF of metadata alone (u32 numbers and strings), claiming `tensors` tensors. */
function gguf(kv, tensors = 0) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const str = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)])
  const parts = [Buffer.from('GGUF'), u32(3), u64(tensors), u64(Object.keys(kv).length)]
  for (const [k, v] of Object.entries(kv)) parts.push(str(k), ...(typeof v === 'string' ? [u32(8), str(v)] : [u32(4), u32(v)]))
  return Buffer.concat(parts)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-gguf-'))
test.after(() => fs.rmSync(dir, { recursive: true, force: true }))
const read = (name, kv, tensors) => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, gguf(kv, tensors))
  const r = readGgufMeta(f)
  return modelFacts(r.meta, r.tensors)
}

test('a file claiming 400 million layers is read at once, its layers not known', () => {
  const t0 = Date.now()
  const facts = read('huge.gguf', { 'general.architecture': 'llama', 'llama.block_count': 400_000_000, 'llama.attention.head_count': 32, 'llama.attention.head_count_kv': 8, 'llama.embedding_length': 4096 })
  assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0} ms`)
  assert.equal(facts.layers, null)
  assert.equal(facts.kvKB, null)
})

test('a model of 1 to 4,096 layers is planned as before; 0 or more is not known', () => {
  const kv = (n) => ({ 'general.architecture': 'llama', 'llama.block_count': n, 'llama.attention.head_count': 32, 'llama.attention.head_count_kv': 8, 'llama.embedding_length': 4096 })
  const facts = read('ok.gguf', kv(32))
  assert.equal(facts.layers, 32)
  // 32 layers × 8 heads × (128 + 128) × 2 bytes per token.
  assert.equal(facts.kvKB, Math.round((32 * 8 * 256 * 2) / 1024))
  assert.equal(read('max.gguf', kv(MAX_LAYERS)).layers, MAX_LAYERS)
  for (const n of [0, MAX_LAYERS + 1]) assert.equal(read(`n${n}.gguf`, kv(n)).layers, null, String(n))
})

test("a tensors' table claiming more tensors than any model has is not read", () => {
  const f = path.join(dir, 'tensors.gguf')
  fs.writeFileSync(f, gguf({ 'general.architecture': 'llama' }, 2 ** 40))
  assert.equal(readGgufMeta(f).tensors, null)
})
