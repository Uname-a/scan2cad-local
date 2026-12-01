// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A mixture of experts too large for the GPU: its experts' bytes read from
// the GGUF's tensors table, planned layer by layer into RAM (--n-cpu-moe),
// the rest on the GPU, and its speed estimated from what each token reads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readGgufMeta, modelFacts } from '../src/gguf.js'
import { planFit, speedOf, placeOf, catalogueExperts, bytesPerToken, CATALOGUE, prepareLocalModel, thinksOf, TYPICAL_PART } from '../src/localModels.js'
import { usableMemory, cpuUsableBytes, bandwidths } from '../src/hardware.js'

const GB = 1024 ** 3
const MB = 1024 ** 2

/** A GGUF with metadata and a tensors table: tensors [{ name, bytes }], laid out one after another. */
function gguf(kv, tensors) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const str = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)])
  const parts = [Buffer.from('GGUF'), u32(3), u64(tensors.length), u64(Object.keys(kv).length)]
  for (const [k, v] of Object.entries(kv)) parts.push(str(k), ...(typeof v === 'string' ? [u32(8), str(v)] : [u32(4), u32(v)]))
  let offset = 0
  for (const t of tensors) {
    parts.push(str(t.name), u32(1), u64(t.bytes), u32(0), u64(offset))
    offset += t.bytes
  }
  const head = Buffer.concat(parts)
  const pad = Buffer.alloc((32 - (head.length % 32)) % 32)
  return Buffer.concat([head, pad, Buffer.alloc(offset)])
}

const machine = ({ vramGB, ramGB, mtps = 3600, type = 'DDR4', cores = 8 }) => {
  const hw = { gpus: [{ name: 'card', vendor: 'nvidia', vramBytes: vramGB * GB }], ramBytes: ramGB * GB, memory: { type, mtps, modules: 2 }, physicalCores: cores }
  hw.usable = usableMemory(hw)
  hw.cpuUsable = cpuUsableBytes(hw)
  hw.bandwidth = bandwidths(hw)
  return hw
}

test('the experts\' bytes and layers are read from the tensors table; a dense model has none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-moe-'))
  const tensors = []
  for (let l = 0; l < 4; l++) {
    tensors.push({ name: `blk.${l}.attn_q.weight`, bytes: 1 * MB }, { name: `blk.${l}.ffn_gate_exps.weight`, bytes: 3 * MB }, { name: `blk.${l}.ffn_up_exps.weight`, bytes: 3 * MB }, { name: `blk.${l}.ffn_down_exps.weight`, bytes: 3 * MB }, { name: `blk.${l}.ffn_gate_shexp.weight`, bytes: 1 * MB })
  }
  tensors.push({ name: 'token_embd.weight', bytes: 2 * MB })
  const f = path.join(dir, 'moe.gguf')
  fs.writeFileSync(f, gguf({ 'general.architecture': 'qwen3moe', 'qwen3moe.block_count': 4, 'qwen3moe.expert_count': 64, 'qwen3moe.expert_used_count': 8 }, tensors))
  const r = readGgufMeta(f)
  assert.deepEqual(r.tensors, { expertBytes: 36 * MB, expertLayers: 4 })
  const facts = modelFacts(r.meta, r.tensors)
  assert.equal(facts.expertBytes, 36 * MB)
  assert.equal(facts.expertLayers, 4)
  assert.equal(facts.experts, 64)
  assert.equal(facts.expertsUsed, 8)
  const dense = path.join(dir, 'dense.gguf')
  fs.writeFileSync(dense, gguf({ 'general.architecture': 'llama', 'llama.block_count': 2 }, [{ name: 'blk.0.ffn_up.weight', bytes: MB }, { name: 'blk.1.ffn_up.weight', bytes: MB }]))
  assert.equal(modelFacts(readGgufMeta(dense).meta, readGgufMeta(dense).tensors).expertBytes, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('too large for the GPU: the experts of whole layers to RAM, the rest kept on the GPU, faster than spilling layers', async () => {
  const hw = machine({ vramGB: 16, ramGB: 64 })
  // A 30B mixture of experts from its file: 48 layers, 17 GB of experts in 18.5 GB.
  const model = { sizeBytes: 18.5 * GB, kvKB: 96, maxContext: 131072, layers: 48, experts: 128, expertsUsed: 8, expertBytes: 17 * GB, expertLayers: 48 }
  const plan = await planFit(model, hw)
  assert.equal(plan.fit, 'experts')
  assert.equal(plan.contextTokens, 65536)
  const perLayer = (17 * GB) / 48
  assert.ok(plan.cpuMoe >= 1 && plan.cpuMoe <= 48)
  // Just enough layers moved: one fewer would not fit the GPU.
  assert.ok(plan.needBytes - plan.cpuMoe * perLayer <= hw.usable.bytes)
  assert.ok(plan.needBytes - (plan.cpuMoe - 1) * perLayer > hw.usable.bytes)
  assert.match(placeOf(plan), new RegExp(`experts of ${plan.cpuMoe} layers in RAM`))
  // Faster than the same model spilled layer by layer, which reads its RAM half's attention and rest too.
  const fast = speedOf(model, plan, hw)
  const spilled = speedOf(model, { fit: 'partial', gpuShare: plan.gpuShare, contextTokens: 16384 }, hw)
  assert.ok(fast.tokensPerSecond > 1.3 * spilled.tokensPerSecond, `${fast.tokensPerSecond} vs ${spilled.tokensPerSecond}`)
  // Each token reads the rest in full and an eighth of the experts (8 of 64… here 8 of 128).
  assert.ok(Math.abs(bytesPerToken(model) - (1.5 * GB + (17 * GB * 8) / 128)) < 1)
  // A dense model of the same size still spills whole layers.
  assert.equal((await planFit({ sizeBytes: 18.5 * GB, kvKB: 96, layers: 48 }, hw)).fit, 'partial')
})

test('a catalogue mixture of experts: its experts from its parameter counts, before the file is here', () => {
  const c = CATALOGUE.find((x) => x.id === 'gpt-oss-120b')
  const e = catalogueExperts(c)
  // 5.1 of 117B used, 4 of 128 experts: nearly all of it is experts.
  assert.ok(e.expertBytes / c.hf.size > 0.98 && e.expertBytes / c.hf.size < 0.995)
  // Consistent: a token's reads are the active share of the weights.
  assert.ok(Math.abs(bytesPerToken({ sizeBytes: c.hf.size, ...e }) / c.hf.size - c.active) < 0.002)
  assert.deepEqual(catalogueExperts(CATALOGUE.find((x) => x.id === 'qwen3-32b')), {})
})

test('the runner is told which layers\' experts stay in RAM', async () => {
  const loads = []
  const model = { id: 'qwen3-30b-a3b', name: 'Qwen3 30B A3B', sizeBytes: 18.5 * GB, kvKB: 96, layers: 48, experts: 128, expertsUsed: 8, expertBytes: 17 * GB, expertLayers: 48, vision: false }
  const rt = {
    label: 'Built in',
    models: async () => [model],
    estimate: (m, ctx) => m.sizeBytes + ctx * m.kvKB * 1024 + 0.8 * GB,
    ensureLoaded: async (id, ctx, opts) => (loads.push(opts), { baseUrl: 'http://127.0.0.1:1/v1', model: id }),
  }
  const logs = []
  const settings = { get: () => ({ llm: { provider: 'local', model: model.id, device: 'gpu', contextTokens: null } }) }
  await prepareLocalModel(settings, machine({ vramGB: 16, ramGB: 64 }), (m) => logs.push(m), { runtimes: { builtin: rt }, freeNow: null })
  assert.ok(loads[0].cpuMoe >= 1)
  assert.equal(loads[0].device, 'gpu')
  assert.match(logs.at(-1), /experts of \d+ layers in RAM/)
})

test('a model that reasons before it answers: its turns write its thinking too, the minutes a part said so', async () => {
  for (const id of ['qwen3-30b-a3b', 'qwen3-8b', 'gpt-oss-20b']) assert.equal(thinksOf({ id }), true, id)
  for (const id of ['gemma-4-12b', 'mistral-small-3.2']) assert.equal(thinksOf({ id }), false, id)
  // An installed file the catalogue knows; one it does not, by its name; and what the model itself says first.
  assert.equal(thinksOf({ id: 'found:x/Qwen3-30B-A3B-Q4_K_M.gguf', catalogue: 'qwen3-30b-a3b' }), true)
  assert.equal(thinksOf({ id: 'found:deepseek-r1-distill-14b', name: 'DeepSeek R1 Distill' }), true)
  assert.equal(thinksOf({ id: 'found:qwen3-30b-a3b-instruct-2507' }), false)
  assert.equal(thinksOf({ id: 'found:llama-3.3' }), false)
  assert.equal(thinksOf({ id: 'qwen3-8b', thinks: false }), false)
  const hw = machine({ vramGB: 16, ramGB: 64 })
  const shape = { sizeBytes: 18.5 * GB, kvKB: 96, maxContext: 131072, layers: 48, experts: 128, expertsUsed: 8, expertBytes: 17 * GB, expertLayers: 48 }
  const plan = await planFit(shape, hw)
  const plain = speedOf({ ...shape, thinks: false }, plan, hw)
  const thinking = speedOf({ ...shape, thinks: true }, plan, hw)
  assert.equal(thinking.tokensPerSecond, plain.tokensPerSecond, 'the same speed')
  const writeMin = (TYPICAL_PART.turns * TYPICAL_PART.thinking) / plain.tokensPerSecond / 60
  assert.ok(Math.abs(thinking.minutesPerPart - plain.minutesPerPart - writeMin) <= 1, `${thinking.minutesPerPart} vs ${plain.minutesPerPart} + ${writeMin}`)
})
