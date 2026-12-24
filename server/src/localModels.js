// SPDX-License-Identifier: AGPL-3.0-only
// Local models: running an open model on this computer's GPU.
//
// The app carries its own runner, llama.cpp's llama-server (Vulkan on Windows
// and Linux, Metal on Apple Silicon), so nothing else needs installing: the
// "built in" runtime downloads a model from Hugging Face (checked against
// its SHA-256), finds models already on disk (LM Studio's too), and starts the
// server at a context size planned for this GPU. Ollama and LM Studio, when
// installed, are offered as well.
//
// The agent needs room: Banana Scan's guides and answers fill a context
// quickly, so a model is planned at the largest context, 64k down to 16k
// tokens, that fits in GPU memory beside its weights; under 16k it is not
// offered.
//
// Where it runs is the person's choice (settings llm.device): the GPU —
// fast, with only its memory, a model too large spilling into RAM — the CPU
// alone — slow, with all the RAM, so a larger model fits — or auto, which
// reads this computer and picks. Speed is estimated from memory bandwidth,
// since every token written reads the model's active weights once: a mixture
// of experts (gpt-oss, Qwen3 30B A3B) reads a tenth of itself and so runs on
// a CPU at a usable pace where a dense model of its size crawls.

import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { LLAMA_DIR, MODELS_DIR, CONFIG_DIR } from './config.js'
import { isCloudModel } from './providers.js'
import { readGgufMeta, modelFacts } from './gguf.js'
import { bandwidths } from './hardware.js'
import { checkRoom } from './disk.js'
import { runnerKeyFor, setRunnerKey } from './runnerKeys.js'

const GB = 1024 ** 3
export const CONTEXT_STEPS = [65536, 49152, 32768, 24576, 16384]
export const MIN_CONTEXT = 16384
const OVERHEAD = 0.8 * GB

/**
 * Suggested downloads, best first for this work (long tool-using runs, ideally
 * reading pictures). strength: how well it does this work, 1–10, for choosing
 * between a stronger model run slowly and a weaker one run fast. hf: the exact files on Hugging Face, sizes and SHA-256
 * from the Hub's API, at a pinned revision (rev, a commit of the repository): a file changed upstream later is not
 * downloaded only to fail its SHA-256. To move to a newer revision, check each file's lfs oid and size there
 * (https://huggingface.co/api/models/<repo>/tree/<rev>) and change rev, size and sha256 together. kvKB: KV cache per token of context (sliding windows
 * counted), for planning before the file is here.
 */
export const CATALOGUE = [
  {
    id: 'gpt-oss-120b', strength: 10, label: 'gpt-oss 120B', params: '117B (MoE)', kvKB: 36, vision: false, thinks: true, active: 5.1 / 117, experts: 128, expertsUsed: 4,
    hf: { repo: 'ggml-org/gpt-oss-120b-GGUF', rev: 'f59990363fbbb67f01bce03e5e7bf0929e3e320b', file: 'gpt-oss-120b-MXFP4.gguf', size: 63387346208, sha256: '582bd40f6886200101f4c4ed9f25f3fe80cc14c86e9e2b37746cd8904a0c622d' },
    ollama: 'gpt-oss:120b', lmstudio: 'openai/gpt-oss-120b',
    note: 'The strongest open model here for long tool use; needs a workstation GPU or a 96 GB Mac.',
  },
  {
    id: 'qwen3-32b', strength: 8, label: 'Qwen3 32B', params: '32B', kvKB: 256, vision: false, thinks: true,
    hf: { repo: 'Qwen/Qwen3-32B-GGUF', rev: '938a7432affaec9157f883a87164e2646ae17555', file: 'Qwen3-32B-Q4_K_M.gguf', size: 19762149024, sha256: 'efd971561896866f0e910cce52761ca77b1b138090c7f15fe284676d57d1f689' },
    ollama: 'qwen3:32b', lmstudio: 'qwen/qwen3-32b',
    note: 'Strong reasoning and tool use; a 24 GB GPU.',
  },
  {
    id: 'mistral-small-3.2', strength: 7.5, label: 'Mistral Small 3.2 24B', params: '24B', kvKB: 160, vision: true,
    hf: {
      repo: 'unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF', rev: 'b750ec2299225e492f1bd27cab88a0a595fa848f', file: 'Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf', size: 14333922848, sha256: 'a3cc56310807ed0d145eaf9f018ccda9ae7ad8edb41ec870aa2454b0d4700b3c',
      mmproj: { file: 'mmproj-F16.gguf', size: 878053568, sha256: 'd6af684ae9136398eaa0b59ea9e0b0b850bb6ac5084f1e8c5cb8f85251825eaf' },
    },
    ollama: 'mistral-small3.2:24b', lmstudio: 'mistralai/mistral-small-3.2',
    note: 'Reads pictures and calls tools; a 24 GB GPU for a long context.',
  },
  {
    id: 'qwen3-30b-a3b', strength: 7, label: 'Qwen3 30B A3B', params: '30B (MoE)', kvKB: 96, vision: false, thinks: true, active: 3.3 / 30.5, experts: 128, expertsUsed: 8,
    hf: { repo: 'Qwen/Qwen3-30B-A3B-GGUF', rev: 'e4d4bafdfb96a411a163846265362aceb0b9c63a', file: 'Qwen3-30B-A3B-Q4_K_M.gguf', size: 18556685824, sha256: '0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5' },
    ollama: 'qwen3:30b', lmstudio: 'qwen/qwen3-30b-a3b',
    note: 'Fast for its size (3B active); runs partly on the CPU when the GPU is smaller.',
  },
  {
    id: 'gpt-oss-20b', strength: 7, label: 'gpt-oss 20B', params: '21B (MoE)', kvKB: 24, vision: false, thinks: true, active: 3.6 / 21, experts: 32, expertsUsed: 4,
    hf: { repo: 'ggml-org/gpt-oss-20b-GGUF', rev: '41e8a94d15d62070b36cf4553a0250717ecf46b8', file: 'gpt-oss-20b-MXFP4.gguf', size: 12109566624, sha256: '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901' },
    ollama: 'gpt-oss:20b', lmstudio: 'openai/gpt-oss-20b',
    note: 'The best text-only fit for a 16 GB GPU: long context, good tool use.',
  },
  {
    id: 'gemma-4-12b', strength: 6, label: 'Gemma 4 12B', params: '12B', kvKB: 16, vision: true,
    hf: {
      repo: 'lmstudio-community/gemma-4-12B-it-GGUF', rev: '40b870babe39398ce917bbf4b4ff9b5a1f12710e', file: 'gemma-4-12B-it-Q4_K_M.gguf', size: 7381382944, sha256: '95d83ba36642b1f385fb906b5962a71763361be3bac930a709945f72d97473f8',
      mmproj: { file: 'mmproj-gemma-4-12B-it-BF16.gguf', size: 175115296, sha256: '7fd884a5f7d9ee60f6b88e5b51287151e547454b2b60a4a6270bb5434310ad0e' },
    },
    ollama: null, lmstudio: 'google/gemma-4-12b',
    note: 'Reads pictures and calls tools; the best fit for a 12–16 GB GPU.',
  },
  {
    id: 'qwen3-14b', strength: 6, label: 'Qwen3 14B', params: '14B', kvKB: 160, vision: false, thinks: true,
    hf: { repo: 'Qwen/Qwen3-14B-GGUF', rev: '530227a7d994db8eca5ab5ced2fb692b614357fd', file: 'Qwen3-14B-Q4_K_M.gguf', size: 9001752960, sha256: '500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0' },
    ollama: 'qwen3:14b', lmstudio: 'qwen/qwen3-14b',
    note: 'Good tool use on a 12–16 GB GPU; no pictures.',
  },
  {
    id: 'qwen3-8b', strength: 4, label: 'Qwen3 8B', params: '8B', kvKB: 144, vision: false, thinks: true,
    hf: { repo: 'Qwen/Qwen3-8B-GGUF', rev: '7c41481f57cb95916b40956ab2f0b139b296d974', file: 'Qwen3-8B-Q4_K_M.gguf', size: 5027783488, sha256: 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785' },
    ollama: 'qwen3:8b', lmstudio: 'qwen/qwen3-8b',
    note: 'For 8 GB GPUs. Expect simple parts only.',
  },
  {
    id: 'gemma-4-e4b', strength: 3.5, label: 'Gemma 4 E4B', params: '7.5B', kvKB: 28, vision: true, active: 0.55,
    hf: {
      repo: 'lmstudio-community/gemma-4-E4B-it-GGUF', rev: '99210a71094c6aa8559f764e0cadedd7d89de94d', file: 'gemma-4-E4B-it-Q4_K_M.gguf', size: 5335291936, sha256: '0ffb122c8b6921f13cbc34186e052524d0b5803b17f4867b7197a561400b3770',
      mmproj: { file: 'mmproj-gemma-4-E4B-it-BF16.gguf', size: 991551840, sha256: 'bdfc4935857658dfdc8d1adebfa3897c2fec8b3323410f4f73ade36d6efa02be' },
    },
    ollama: null, lmstudio: 'google/gemma-4-e4b',
    note: 'Small, reads pictures; for 8 GB GPUs. Expect simple parts only.',
  },
]

const catalogueSize = (c) => (c.hf ? c.hf.size + (c.hf.mmproj?.size ?? 0) : 8 * GB)

/** The address of one of a catalogue model's files, at its pinned revision. */
export function hfUrl(hf, file) {
  if (!/^[0-9a-f]{40}$/.test(hf.rev ?? '')) throw new Error(`${hf.repo} has no pinned revision.`)
  return `https://huggingface.co/${hf.repo}/resolve/${hf.rev}/${encodeURIComponent(file)}`
}

/** Bytes a model needs at a context size, by formula. */
export function estimateBytes({ sizeBytes, kvKB = 150, swaBytes = 0 }, ctx) {
  return sizeBytes + ctx * kvKB * 1024 + swaBytes + OVERHEAD
}

/** kvKB for a model nothing describes: roughly 12 KB per billion parameters, 64–320. */
export function guessKvKB(paramsString) {
  const b = Number(String(paramsString ?? '').match(/[\d.]+/)?.[0])
  return Number.isFinite(b) && b > 0 ? Math.min(320, Math.max(64, Math.round(b * 12))) : 150
}

/** A typical part, for comparing speeds: model turns, and per turn the tokens
 *  read (tool answers, pictures) and written (thinking and calls). */
export const TYPICAL_PART = { turns: 40, read: 1500, written: 350, thinking: 500 }

/** Names of models that reason before they answer, for one the catalogue does not describe. */
const THINKING_NAME = /qwen3(?!.*instruct)|gpt-oss|deepseek-r1|qwq|magistral|reasoning|thinking/i

/**
 * Whether a model writes its reasoning before each answer (thinks): such a turn writes about 850 tokens, not 350.
 * Measured with Qwen3 30B A3B on this app's parts (30 Nov): 800–950 tokens a turn over 20 and 60 turns, the time
 * of each turn its writing, the prompt cache keeping reads to about 1,100 tokens. Without it, "about 9 minutes a
 * part" was said of parts that took 25 and 79.
 */
export function thinksOf(model) {
  if (typeof model?.thinks === 'boolean') return model.thinks
  const known = CATALOGUE.find((c) => c.id === (model?.catalogue ?? model?.id))
  if (known) return Boolean(known.thinks)
  return THINKING_NAME.test(`${model?.id ?? ''} ${model?.name ?? ''}`)
}

/** Tokens a typical part's turn writes, for this model. */
const writtenPerTurn = (model) => TYPICAL_PART.written + (thinksOf(model) ? TYPICAL_PART.thinking : 0)
/** The longest a typical part may take for a model to be recommended, minutes. */
export const PART_BUDGET_MIN = 30
/** Share of the memory bandwidth a token's reads get, in practice. Measured
 *  with Gemma 4 E4B and a 1.5k-token turn on an RTX 5070 Ti (GDDR7, taken as
 *  the cautious 550 GB/s) and dual-channel DDR4-3600: 111 tokens/s on the
 *  GPU, 8.6 on the CPU alone. When the GPU and the CPU share each token, RAM
 *  gives less (shared): measured with Qwen3 30B A3B on the same computer,
 *  24.3 tokens/s with the experts of 28 of 48 layers in RAM and 16.8 with
 *  whole layers spilled — 0.30 and 0.29 of the RAM's bandwidth. Again on 30
 *  Nov: 29.8 tokens/s with the experts of 26 layers in RAM (the estimate's
 *  rate holds), and 7.5 while some other program loaded the computer. */
const EFFICIENCY = { gpu: 0.7, ram: 0.5, shared: 0.3 }
export const DEVICES = ['auto', 'gpu', 'cpu']

/** Bytes a token written reads: the weights, less the picture reader, times
 *  the share a mixture of experts routes it to. */
export function bytesPerToken(model) {
  const weights = Math.max(0.5 * GB, (model.sizeBytes ?? 8 * GB) - (model.mmprojBytes ?? 0))
  // From the file: the rest read in full, the experts by the share a token is routed to.
  if (model.expertBytes && model.experts && model.expertsUsed) return weights - model.expertBytes + (model.expertBytes * model.expertsUsed) / model.experts
  return weights * (model.activeShare ?? model.active ?? 1)
}

/**
 * A catalogue mixture of experts' experts, before its file is here: with a
 * the share of parameters a token uses and u = used / experts, the share f
 * of the weights outside the experts solves a = f + u·(1 − f).
 */
export function catalogueExperts(c) {
  if (!c.experts || !c.expertsUsed || !c.active) return {}
  const u = c.expertsUsed / c.experts
  const f = Math.max(0, Math.min(1, (c.active - u) / (1 - u)))
  const weights = catalogueSize(c) - (c.hf?.mmproj?.size ?? 0)
  return { experts: c.experts, expertsUsed: c.expertsUsed, expertBytes: (1 - f) * weights }
}

/** Of a token's reads, the bytes in experts' weights. */
function expertBytesPerToken(model) {
  if (model.expertsUsed && model.experts) return (model.expertBytes * model.expertsUsed) / model.experts
  const weights = Math.max(0.5 * GB, (model.sizeBytes ?? 8 * GB) - (model.mmprojBytes ?? 0))
  return Math.max(0.3 * bytesPerToken(model), bytesPerToken(model) - (weights - model.expertBytes))
}

/**
 * Estimated speeds of a plan on this computer: tokens written per second
 * (bandwidth-bound, split between GPU and RAM by the plan's GPU share),
 * tokens read per second (compute-bound: the GPU's thousands, or about 50 per
 * core for each billion active parameters — 82/s measured, 8 cores), and the minutes a typical part
 * takes. Rough, for choosing; null when it does not fit.
 */
export function speedOf(model, plan, hw) {
  if (!plan || plan.fit === 'no') return null
  const bw = hw.bandwidth ?? bandwidths(hw)
  if (plan.fit === 'experts') {
    // Every layer on the GPU; the experts moved to RAM read from there, the share of a token's expert reads they hold.
    const gpuRate = (bw.gpuGBs ?? 0) * 1e9 * EFFICIENCY.gpu
    const ramRate = bw.ramGBs * 1e9 * EFFICIENCY.shared
    const bytes = bytesPerToken(model)
    const cpuBytes = expertBytesPerToken(model) * Math.min(1, plan.movedBytes / model.expertBytes)
    const write = 1 / ((bytes - cpuBytes) / gpuRate + cpuBytes / ramRate)
    const activeB = bytes / (0.6 * 1e9)
    const onGpu = 1 - cpuBytes / bytes
    const readGpu = ((bw.gpuGBs / 550) * 30000) / activeB
    const readCpu = ((hw.physicalCores ?? Math.max(1, Math.round((os.cpus().length || 8) / 2))) * 50) / activeB
    const read = 1 / (onGpu / readGpu + (1 - onGpu) / readCpu)
    const minutes = (TYPICAL_PART.turns * (TYPICAL_PART.read / read + writtenPerTurn(model) / write)) / 60
    return { tokensPerSecond: Math.round(write * 10) / 10, readPerSecond: Math.round(read), minutesPerPart: Math.max(1, Math.round(minutes)) }
  }
  const share = plan.fit === 'cpu' ? 0 : plan.fit === 'gpu' ? 1 : Math.max(0, Math.min(1, plan.gpuShare ?? 0))
  const onGpu = hw.usable?.where === 'cpu' ? 0 : share
  const gpuRate = (bw.gpuGBs ?? 0) * 1e9 * EFFICIENCY.gpu
  // The CPU alone gets more of the RAM than when it shares each token with the GPU.
  const ramRate = bw.ramGBs * 1e9 * (onGpu > 0 ? EFFICIENCY.shared : EFFICIENCY.ram)
  const bytes = bytesPerToken(model)
  const write = 1 / ((onGpu > 0 && gpuRate ? (onGpu * bytes) / gpuRate : 0) + ((1 - onGpu) * bytes) / ramRate)
  const activeB = bytes / (0.6 * 1e9)
  const readGpu = gpuRate ? ((bw.gpuGBs / 550) * 30000) / activeB : 0
  const readCpu = ((hw.physicalCores ?? Math.max(1, Math.round((os.cpus().length || 8) / 2))) * 50) / activeB
  const read = onGpu > 0 && readGpu ? 1 / (onGpu / readGpu + (1 - onGpu) / readCpu) : readCpu
  const minutes = (TYPICAL_PART.turns * (TYPICAL_PART.read / read + writtenPerTurn(model) / write)) / 60
  return { tokensPerSecond: Math.round(write * 10) / 10, readPerSecond: Math.round(read), minutesPerPart: Math.max(1, Math.round(minutes)) }
}

/** The devices this computer offers: a discrete GPU and the CPU, the GPU of
 *  unified memory alone (the CPU reads the same memory, slower), or the CPU. */
export function devicesOf(hw) {
  if (hw.usable?.where === 'unified') return ['gpu']
  // No suitable GPU, or one the runner cannot use (runnerCheck: its driver offers no Vulkan).
  if (hw.usable?.where === 'cpu' || hw.gpuReady === false) return ['cpu']
  return ['gpu', 'cpu']
}

/**
 * A model's plan on each device with its speeds, and the faster of them
 * (fewer minutes a part). Each plan: { fit, contextTokens, needBytes,
 * gpuShare?, device, tokensPerSecond, readPerSecond, minutesPerPart }.
 */
export async function planWays(model, hw, estimate) {
  const ways = {}
  for (const device of devicesOf(hw)) {
    const plan = await planFit(model, hw, estimate, { device })
    ways[device] = plan.fit === 'no' ? { ...plan, device } : { ...plan, device, ...speedOf(model, plan, hw) }
  }
  const fitting = Object.values(ways).filter((w) => w.fit !== 'no')
  const faster = fitting.sort((a, b) => a.minutesPerPart - b.minutesPerPart)[0] ?? null
  return { ways, faster: faster?.device ?? null }
}

/** The plan for the device asked for: auto takes the faster way; a device
 *  this computer lacks falls back to the one it has. */
export function planOn(planned, device) {
  const { ways, faster } = planned
  if (device === 'auto' || !ways[device]) return ways[faster] ?? Object.values(ways)[0]
  return ways[device]
}

/**
 * The largest context step that fits. fit: "gpu" (all on the GPU), "experts"
 * (a mixture of experts: every layer on the GPU, the experts of the first
 * cpuMoe layers in RAM — llama-server --n-cpu-moe), "partial"
 * (spills to system RAM: works, several times slower), "cpu" (on the CPU
 * alone, in RAM), "no". estimate(ctx) → bytes overrides the formula. device
 * "cpu" plans in the RAM a model may take (hardware.js cpuUsableBytes).
 */
export async function planFit(model, hw, estimate, { device = 'gpu' } = {}) {
  if (device === 'cpu') {
    const est = estimate ?? ((ctx) => estimateBytes(model, ctx))
    const room = hw.cpuUsable ?? Math.floor((hw.ramBytes ?? 0) * 0.5)
    const maxCtx = model.maxContext ?? 131072
    for (const ctx of CONTEXT_STEPS) {
      if (ctx > maxCtx) continue
      const need = await est(ctx)
      if (need != null && need <= room) return { fit: 'cpu', contextTokens: ctx, needBytes: need, gpuShare: 0 }
    }
    return { fit: 'no', contextTokens: null, needBytes: await est(Math.min(MIN_CONTEXT, maxCtx)) }
  }
  const usable = hw.usable?.bytes ?? 0
  const ram = hw.ramBytes ?? 0
  const est = estimate ?? ((ctx) => estimateBytes(model, ctx))
  const maxCtx = model.maxContext ?? 131072
  for (const ctx of CONTEXT_STEPS) {
    if (ctx > maxCtx) continue
    const need = await est(ctx)
    if (need == null) continue
    if (need <= usable) return { fit: hw.usable?.where === 'cpu' ? 'partial' : 'gpu', contextTokens: ctx, needBytes: need }
  }
  // A mixture of experts too large for the GPU: its experts, layer by layer, to RAM — each token
  // reads only the few it is routed to there — the attention, the cache and the rest kept on the GPU.
  if (model.expertBytes > 0 && hw.usable?.where !== 'cpu' && usable > 0) {
    const room = hw.cpuUsable ?? Math.floor(ram * 0.5)
    const perLayer = model.expertLayers ? model.expertBytes / model.expertLayers : null
    for (const c of CONTEXT_STEPS) {
      if (c > maxCtx) continue
      const need = await est(c)
      if (need == null) continue
      const over = need - usable
      if (over <= 0 || over > 0.97 * model.expertBytes) continue
      const cpuMoe = perLayer ? Math.ceil(over / perLayer) : null
      const movedBytes = perLayer ? Math.min(model.expertBytes, cpuMoe * perLayer) : over
      if (movedBytes > room || (cpuMoe != null && cpuMoe > model.expertLayers)) continue
      return { fit: 'experts', contextTokens: c, needBytes: need, gpuShare: (need - movedBytes) / need, cpuMoe, movedBytes }
    }
  }
  const ctx = Math.min(MIN_CONTEXT, maxCtx)
  const need = await est(ctx)
  if (need != null && hw.usable?.where !== 'cpu' && need <= usable + ram * 0.5) return { fit: 'partial', contextTokens: ctx, needBytes: need, gpuShare: usable / need }
  if (need != null && hw.usable?.where === 'cpu' && need <= ram * 0.6) return { fit: 'partial', contextTokens: ctx, needBytes: need, gpuShare: 0 }
  return { fit: 'no', contextTokens: null, needBytes: need }
}

function run(cmd, args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout ?? ''), err: String(stderr ?? err?.message ?? '') }))
  })
}

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url, init = {}, timeout = 3000) {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) })
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

function freePort(preferred) {
  return new Promise((resolve) => {
    const s = net.createServer()
    s.once('error', () => {
      const t = net.createServer()
      t.listen(0, '127.0.0.1', () => {
        const p = t.address().port
        t.close(() => resolve(p))
      })
    })
    s.listen(preferred, '127.0.0.1', () => s.close(() => resolve(preferred)))
  })
}

/**
 * Download one file with resume and a SHA-256 check; onBytes(n) as it grows.
 * A part already at its full size (a download that finished but was not
 * renamed) is checked and finished without asking the server for more; one
 * past its size is dropped and started over. free(dir) overrides the disk
 * reading (disk.js), for tests.
 */
export async function downloadVerified(url, dest, { size, sha256, onBytes = () => {}, signal, free, stall, onReconnect = () => {} } = {}) {
  if (fs.existsSync(dest) && (!size || fs.statSync(dest).size === size)) return dest
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const part = `${dest}.part`
  const again = () => downloadVerified(url, dest, { size, sha256, onBytes, signal, free, stall, onReconnect })
  const hash = crypto.createHash('sha256')
  const finish = (have) => {
    if (size && have !== size) throw new Error(`${path.basename(dest)} is ${have} bytes, expected ${size}. Try again to resume.`)
    const got = hash.digest('hex')
    if (sha256 && got !== sha256) {
      fs.rmSync(part, { force: true })
      throw new Error(`${path.basename(dest)} failed its SHA-256 check and was deleted.`)
    }
    fs.renameSync(part, dest)
    return dest
  }
  let have = 0
  if (fs.existsSync(part)) {
    have = fs.statSync(part).size
    if (size && have > size) {
      // Longer than the file can be: nothing in it can be trusted.
      fs.rmSync(part, { force: true })
      have = 0
    } else {
      // Resume: the bytes already here go through the hash first.
      for await (const chunk of fs.createReadStream(part)) hash.update(chunk)
      onBytes(have)
      // All here already: check it and finish, without asking for bytes past the end (a 416).
      if (size && have === size) return finish(have)
    }
  }
  if (size) checkRoom(path.dirname(dest), size - have, { what: path.basename(dest), free })
  const name = path.basename(dest)
  const final = (message) => Object.assign(new Error(message), { final: true })
  const o = { ...STALL, ...stall }
  const watch = new SpeedWatch(o)
  const tick = Math.max(20, Math.min(o.windowMs, o.idleMs) / 4)
  let out = null
  let slowN = 0
  let stallN = 0
  try {
    // One connection after another: a connection that slows to a crawl, stops, or drops is left and
    // another asked for from where the file is, the hash carried on — never read again from the disk.
    for (;;) {
      const conn = new AbortController()
      let why = null
      watch.connected(Date.now(), have)
      const timer = setInterval(() => {
        const v = watch.check(Date.now(), have)
        if (v === 'slow' && slowN < o.maxSlowReconnects) why = 'slow'
        else if (v === 'stalled') why = stallN < o.maxStallReconnects ? 'stalled' : 'gave-up'
        if (why) conn.abort()
      }, tick)
      timer.unref?.()
      try {
        const res = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', signal: signal ? AbortSignal.any([signal, conn.signal]) : conn.signal })
        if (!out) {
          if (have && res.status === 416) {
            // The server has nothing past what is here, yet the size says there should be: start over.
            await res.body?.cancel()
            fs.rmSync(part, { force: true })
            return again()
          }
          if (!(res.ok || res.status === 206)) throw final(`Download failed (${res.status}) for ${name}.`)
          if (have && res.status !== 206) {
            // The server ignored the range: start over.
            await res.body?.cancel()
            fs.rmSync(part, { force: true })
            return again()
          }
          out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' })
        } else if (res.status !== 206) {
          await res.body?.cancel()
          throw final(`The server would not go on with ${name} (${res.status}). Try again to resume.`)
        }
        for await (const chunk of res.body) {
          hash.update(chunk)
          have += chunk.length
          if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
          onBytes(have)
        }
        break
      } catch (err) {
        if (signal?.aborted || err.final) throw err
        // The connection dropped mid-file: once something is written, picked up like one that stopped.
        if (!why) {
          if (!out || stallN >= o.maxStallReconnects) throw err
          why = 'dropped'
        }
        if (why === 'gave-up') throw new Error(`The download of ${name} kept stopping: ${o.maxStallReconnects + 1} connections in a row. Try again to resume.`, { cause: err })
      } finally {
        clearInterval(timer)
      }
      if (why === 'slow') slowN++
      else stallN++
      onReconnect({ why, have, best: watch.best })
    }
  } finally {
    if (out) await new Promise((r) => out.end(r))
  }
  return finish(have)
}

/** Whether a model's name may go on a command line: one that starts like a switch, or holds a control character, is none (PLAN SEC-6). */
export const isModelName = (id) => typeof id === 'string' && id.trim() !== '' && !id.trim().startsWith('-') && !/[\u0000-\u001f]/.test(id)

/**
 * When a download's connection is given up for another (downloadVerified): its rate over windowMs below slowShare
 * of the best this download has had (a connection to the CDN stuck at 1.5 MB/s where a new one gets 80), up to
 * maxSlowReconnects times; or nothing at all over a window (once something has come) or for idleMs (before), up to
 * maxStallReconnects times before giving up. A line that
 * is slow throughout is never slow by this: it is measured against itself.
 */
export const STALL = { windowMs: 20_000, slowShare: 0.15, idleMs: 60_000, maxSlowReconnects: 10, maxStallReconnects: 5 }

/** A connection's progress, sampled: check(now, bytes) → 'ok', 'slow' or 'stalled'. best (bytes/s) carries over connections. */
export class SpeedWatch {
  constructor(opts = {}) {
    this.o = { ...STALL, ...opts }
    this.best = 0
    this.samples = []
    this.since = 0
  }

  connected(now, have) {
    this.since = now
    this.start = { t: now, have }
    this.judged = false
    this.samples = [this.start]
  }

  check(now, have) {
    const { windowMs, slowShare, idleMs } = this.o
    this.samples.push({ t: now, have })
    // Kept: the samples within the longer span, and the last one before it.
    const horizon = now - Math.max(windowMs, idleMs)
    while (this.samples.length > 2 && this.samples[1].t <= horizon) this.samples.shift()
    const at = (ms) => this.samples.findLast((s) => s.t <= now - ms) ?? this.samples[0]
    if (now - this.since >= idleMs && have === at(idleMs).have) return 'stalled'
    if (now - this.since < windowMs) return 'ok'
    // The first time: all of this connection. A check that comes late would otherwise miss what came at once, take the
    // trickle after it for the best this download has had, and never call it slow.
    const w = this.judged ? at(windowMs) : this.start
    this.judged = true
    const rate = (have - w.have) / Math.max(0.001, (now - w.t) / 1000)
    // Nothing over a whole window, where something came before: stopped, not merely slow.
    if (this.best > 0 && rate === 0) return 'stalled'
    if (this.best > 0 && rate < this.best * slowShare) return 'slow'
    this.best = Math.max(this.best, rate)
    return 'ok'
  }
}

// ---------------------------------------------------------------- built in (llama-server)

const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'

/**
 * llama-server --list-devices: the devices the runner can put a model on,
 * as "  Vulkan0: NVIDIA GeForce RTX 5070 Ti (15995 MiB, 15227 MiB free)".
 * The CPU is not listed: it is always there.
 */
export function parseListDevices(text) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z]+)(\d+):\s*(.+?)\s*\((\d+) MiB,\s*(\d+) MiB free\)/.exec(line)
    if (m) out.push({ backend: m[1], index: Number(m[2]), name: m[3], totalBytes: Number(m[4]) * 1024 * 1024, freeBytes: Number(m[5]) * 1024 * 1024 })
  }
  return out
}

/** Where each vendor's current driver is, which brings Vulkan with it. */
export const DRIVER_PAGES = {
  nvidia: 'https://www.nvidia.com/en-us/drivers/',
  amd: 'https://www.amd.com/en/support/download/drivers.html',
  intel: 'https://www.intel.com/content/www/us/en/support/detect.html',
}

/**
 * The local runner as installed: whether it is there, its build, the devices
 * it can use, and whether the GPU this computer has is among them. A GPU the
 * runner cannot see is the GPU part missing: its driver offers no Vulkan (an
 * old or a basic driver), so models run on the CPU until the driver is
 * updated — the runner's CPU backends need nothing.
 */
export function runnerReport(hw, { present, build, listed }) {
  const gpu = hw.usable?.gpu ?? null
  const devices = parseListDevices(listed)
  const gpuDevices = devices.filter((d) => !/^cpu$/i.test(d.backend))
  const gpuReady = !gpu ? false : gpu.unified ? true : gpuDevices.length > 0
  const missing =
    present && gpu && !gpu.unified && !gpuReady
      ? {
          vendor: gpu.vendor,
          gpu: gpu.name,
          why: `The runner cannot use the ${gpu.name}: its driver offers no Vulkan. Models run on the CPU, much slower, until the driver is updated.`,
          driverUrl: DRIVER_PAGES[gpu.vendor] ?? null,
        }
      : null
  return { present, build, devices: gpuDevices, gpu: gpu ? { name: gpu.name, vendor: gpu.vendor, vramBytes: gpu.vramBytes } : null, gpuReady, missing }
}

/** Ask the installed runner what it can use; see runnerReport. */
export async function runnerCheck(hw, { binDir = LLAMA_DIR } = {}) {
  const bin = path.join(binDir, EXE)
  if (!fs.existsSync(bin)) return { ...runnerReport(hw, { present: false, build: null, listed: '' }), present: false }
  let build = null
  try {
    build = JSON.parse(fs.readFileSync(path.join(binDir, 'BUILD.json'), 'utf8')).build ?? null
  } catch {
    /* a checkout's runner without its build file */
  }
  const r = await run(bin, ['--list-devices'], 30000)
  return runnerReport(hw, { present: true, build, listed: `${r.out}\n${r.err}` })
}

/** GGUF files under a folder, two levels deep (LM Studio: publisher/repo/file). */
function findGgufs(dir, depth = 3) {
  const out = []
  if (!dir || !fs.existsSync(dir) || depth < 0) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...findGgufs(p, depth - 1))
    else if (e.isFile() && /\.gguf$/i.test(e.name) && !/\.part$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * The longest a model may take to load, by its size: 5 minutes at least, and
 * time to read the file at 40 MB/s — a hard disk at its slowest — beside the
 * 2 minutes the runner itself may take. 63 GB: about 29 minutes.
 */
export function loadTimeoutMs(bytes = 0) {
  return Math.round(Math.max(5 * 60_000, 2 * 60_000 + ((bytes || 0) / (40 * 1024 * 1024)) * 1000))
}

/** Minutes a loaded model may sit unused, no job running, before it is unloaded and its GPU memory given back. */
export const IDLE_UNLOAD_MIN = 10

/** Whether a process is alive (signal 0 tests without signalling; EPERM: alive, someone else's). */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

/** The program a process runs, by its file name, lower case; null when it cannot be told. */
async function imageOf(pid) {
  if (process.platform === 'win32') {
    const r = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], 10000)
    const m = /^"([^"]+)","(\d+)"/m.exec(r.out)
    return m && Number(m[2]) === pid ? m[1].toLowerCase() : null
  }
  const r = await run('ps', ['-p', String(pid), '-o', 'comm='], 10000)
  return r.ok ? path.basename(r.out.trim()).toLowerCase() || null : null
}

export class BuiltIn {
  constructor({ binDir = LLAMA_DIR, modelsDir = MODELS_DIR, extraDirs = [path.join(os.homedir(), '.lmstudio', 'models')], logFile = path.join(CONFIG_DIR, 'llama-server.log'), pidFile = path.join(path.dirname(logFile), 'llama-server.pid'), spawnRunner = spawn } = {}) {
    this.id = 'builtin'
    this.label = 'Built in'
    this.binDir = binDir
    this.modelsDir = modelsDir
    this.extraDirs = extraDirs
    this.logFile = logFile
    /** The runner this app started, { pid, owner, port }: a runner left by an app that was killed is found from it at the next start (reapLeftover). */
    this.pidFile = pidFile
    this.spawnRunner = spawnRunner
    this.proc = null
    this.current = null // { id, contextTokens, port }
    this.apiKey = null
    this.lastUsed = 0
    this.idleTimer = null
    this.factsCache = new Map()
    /** The load under way or last made (ensureLoaded): the next waits for it. */
    this.loading = null
  }

  /** The model was used just now: the idle clock starts again. */
  touch(now = Date.now()) {
    this.lastUsed = now
  }

  /**
   * Unload the model when it has sat unused for minutes() with no job running
   * (busy()), giving its GPU memory back; the next job starts it again.
   * Returns whether it unloaded. Called each minute by watchIdle.
   */
  async checkIdle({ minutes = IDLE_UNLOAD_MIN, busy = () => false, now = Date.now(), onUnload = () => {} } = {}) {
    if (!this.proc || !this.current) return false
    if (busy()) {
      this.touch(now)
      return false
    }
    if (now - this.lastUsed < minutes * 60_000) return false
    const name = this.current.name
    await this.stop()
    onUnload(name)
    return true
  }

  /** Check for an idle model every minute (checkIdle), until stopWatching. */
  watchIdle(opts = {}, every = 60_000) {
    this.stopWatching()
    this.idleTimer = setInterval(() => this.checkIdle(opts).catch(() => {}), every)
    this.idleTimer.unref?.()
  }

  stopWatching() {
    if (this.idleTimer) clearInterval(this.idleTimer)
    this.idleTimer = null
  }

  /**
   * A runner left by this app when it was killed keeps its model in GPU
   * memory: stopped at the next start. Only when the app that started it is
   * gone and the process is still llama-server — never another program's.
   * Returns the pid stopped, or null.
   */
  async reapLeftover({ image = imageOf } = {}) {
    let rec
    try {
      rec = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'))
    } catch {
      return null
    }
    const pid = Number(rec?.pid)
    const owner = Number(rec?.owner)
    // Its app still running (another copy, or this one): its runner is its own.
    if (owner === process.pid || alive(owner)) return null
    let stopped = null
    if (pid !== this.proc?.pid && alive(pid) && (await image(pid)) === EXE.toLowerCase()) {
      try {
        process.kill(pid)
        stopped = pid
      } catch {
        /* gone meanwhile */
      }
    }
    fs.rmSync(this.pidFile, { force: true })
    return stopped
  }

  binary() {
    const p = path.join(this.binDir, EXE)
    return fs.existsSync(p) ? p : null
  }

  baseUrl() {
    return this.current ? `http://127.0.0.1:${this.current.port}/v1` : null
  }

  async status() {
    const running = Boolean(this.current && (await getJson(`http://127.0.0.1:${this.current.port}/health`))?.status === 'ok')
    return { installed: Boolean(this.binary()), running, version: null, loaded: running ? this.current : null }
  }

  #facts(file) {
    const st = fs.statSync(file)
    const key = `${file}:${st.size}:${st.mtimeMs}`
    if (!this.factsCache.has(key)) {
      try {
        const r = readGgufMeta(file)
        this.factsCache.set(key, modelFacts(r.meta, r.tensors))
      } catch {
        this.factsCache.set(key, null)
      }
    }
    return this.factsCache.get(key)
  }

  /** Models on disk: our downloads (by catalogue id) and GGUFs found in LM Studio's folder. */
  async models() {
    const out = []
    const seen = new Set()
    const add = (file, id, source) => {
      const facts = this.#facts(file)
      if (!facts || facts.arch === 'clip' || /mmproj/i.test(path.basename(file))) return
      const dir = path.dirname(file)
      const mmproj = fs.readdirSync(dir).map((n) => path.join(dir, n)).find((p) => /mmproj.*\.gguf$/i.test(p))
      const size = fs.statSync(file).size + (mmproj ? fs.statSync(mmproj).size : 0)
      const known = CATALOGUE.find((c) => c.id === id || c.hf?.file.toLowerCase() === path.basename(file).toLowerCase())
      const key = known?.id ?? id
      if (seen.has(key)) return
      seen.add(key)
      out.push({
        runtime: 'builtin', id: key, name: known?.label ?? facts.name ?? path.basename(file, '.gguf'), source,
        file, mmproj: mmproj ?? null, sizeBytes: size, params: facts.sizeLabel, quant: null,
        tools: facts.tools, vision: Boolean(mmproj), maxContext: facts.contextLength,
        kvKB: facts.kvKB ?? known?.kvKB ?? guessKvKB(facts.sizeLabel), swaBytes: facts.swaBytes ?? 0, layers: facts.layers,
        mmprojBytes: mmproj ? fs.statSync(mmproj).size : 0, activeShare: known?.active ?? facts.activeShare ?? 1,
        experts: facts.experts, expertsUsed: facts.expertsUsed, expertBytes: facts.expertBytes, expertLayers: facts.expertLayers,
        catalogue: known?.id ?? null,
      })
    }
    for (const f of findGgufs(this.modelsDir, 1)) add(f, path.basename(path.dirname(f)), 'downloaded')
    for (const d of this.extraDirs) for (const f of findGgufs(d, 3)) add(f, `found:${path.relative(d, f).replace(/\\/g, '/')}`, 'LM Studio')
    return out
  }

  estimate(model, ctx) {
    return estimateBytes(model, ctx)
  }

  /**
   * Download a catalogue model (and its vision file) into the models folder,
   * first checking the disk has room for what is still to come.
   */
  async pull(catalogueId, onProgress = () => {}, signal, { free } = {}) {
    const c = CATALOGUE.find((x) => x.id === catalogueId)
    if (!c?.hf) throw new Error(`Unknown model ${catalogueId}.`)
    const parts = [{ file: c.hf.file, size: c.hf.size, sha256: c.hf.sha256 }, ...(c.hf.mmproj ? [c.hf.mmproj] : [])]
    const total = parts.reduce((n, p) => n + p.size, 0)
    const dir = path.join(this.modelsDir, c.id)
    const sizeOf = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0)
    const still = parts.reduce((n, p) => {
      const dest = path.join(dir, p.file)
      return n + (sizeOf(dest) === p.size ? 0 : Math.max(0, p.size - sizeOf(`${dest}.part`)))
    }, 0)
    checkRoom(dir, still, { what: c.label, free })
    let done = 0
    for (const p of parts) {
      await downloadVerified(hfUrl(c.hf, p.file), path.join(dir, p.file), {
        size: p.size,
        sha256: p.sha256,
        signal,
        free,
        // Said on the download's line: a connection given up for another, and why.
        onReconnect: ({ why }) => onProgress({ status: `${c.label}: the connection ${why === 'slow' ? 'slowed to a crawl' : why === 'dropped' ? 'dropped' : 'stopped'}; reconnecting…` }),
        onBytes: (n) => onProgress({ percent: Math.floor((100 * (done + n)) / total), status: `${c.label}: ${((done + n) / GB).toFixed(1)} of ${(total / GB).toFixed(1)} GB` }),
      })
      done += p.size
    }
    onProgress({ percent: 100, status: `${c.label} downloaded and checked` })
    return true
  }

  async remove(id) {
    // A model's own folder, directly in the models folder: never the models folder itself ("."), the one above it ("..") or any other.
    const name = String(id ?? '')
    const root = path.resolve(this.modelsDir)
    const dir = path.resolve(root, name)
    if (!/^[\w.-]+$/.test(name) || /^\.+$/.test(name) || path.dirname(dir) !== root || !fs.existsSync(dir)) throw new Error('Only models downloaded by this app can be removed here.')
    if (this.current?.id === id) await this.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }

  /**
   * Start llama-server with this model at this context, or keep the one running if it matches. One load at a time:
   * two at once (Settings → Test while a job starts) each stopped the other's runner, and the first one's failure
   * stopped the runner the second had started (AUDIT-2026-11-30 L6). The second now waits, then finds the first's
   * runner and keeps it if it matches.
   */
  ensureLoaded(modelId, contextTokens, opts = {}) {
    const turn = (this.loading ?? Promise.resolve()).catch(() => {}).then(() => this.#load(modelId, contextTokens, opts))
    this.loading = turn
    return turn
  }

  async #load(modelId, contextTokens, { gpuShare = 1, device = 'gpu', cpuMoe = null } = {}) {
    const cpu = device === 'cpu'
    if (this.current?.id === modelId && this.current.contextTokens >= contextTokens && this.current.cpu === cpu && (this.current.gpuShare ?? 1) === gpuShare && (this.current.cpuMoe ?? null) === cpuMoe && (await this.status()).running) {
      this.touch()
      return { baseUrl: this.baseUrl(), model: modelId, apiKey: this.apiKey }
    }
    const bin = this.binary()
    if (!bin) throw new Error('The built-in model runner is missing from this installation.')
    const model = (await this.models()).find((m) => m.id === modelId)
    if (!model) throw new Error(`Model ${modelId} is not on this computer. Download it under Settings → AI model.`)
    await this.stop()
    const port = await freePort(8475)
    // A mixture of experts too large for the GPU: every layer there, the experts of the first cpuMoe layers in RAM.
    const layers = cpu ? 0 : cpuMoe != null || gpuShare >= 1 || !model.layers ? 999 : Math.max(0, Math.floor(model.layers * gpuShare * 0.95))
    const args = ['-m', model.file, '-c', String(contextTokens), '-ngl', String(layers), '--jinja', '--host', '127.0.0.1', '--port', String(port), '--alias', modelId, '--no-webui']
    if (!cpu && cpuMoe != null) args.push('--n-cpu-moe', String(cpuMoe))
    // On the CPU alone: no GPU device at all, so nothing is put on one.
    if (cpu) args.push('--device', 'none')
    if (model.mmproj) args.push('--mmproj', model.mmproj)
    fs.mkdirSync(path.dirname(this.logFile), { recursive: true })
    const log = fs.openSync(this.logFile, 'w')
    // A key made at each launch: the runner answers only calls that carry it — this app's (runnerKeys.js) —
    // not any program on the computer. Given in its environment, not on its command line, which others can read.
    const apiKey = crypto.randomBytes(32).toString('hex')
    const proc = this.spawnRunner(bin, args, { cwd: this.binDir, stdio: ['ignore', log, log], windowsHide: true, env: { ...process.env, LLAMA_API_KEY: apiKey } })
    this.proc = proc
    this.apiKey = apiKey
    this.current = { id: modelId, contextTokens, port, name: model.name, vision: model.vision, cpu, gpuShare, cpuMoe }
    const baseUrl = this.baseUrl()
    setRunnerKey(baseUrl, apiKey)
    this.touch()
    try {
      fs.writeFileSync(this.pidFile, JSON.stringify({ pid: proc.pid, owner: process.pid, port }))
    } catch {
      /* found by hand then, if the app is killed */
    }
    let exited = null
    proc.on('exit', (code) => {
      exited = code ?? 'signal'
      // Only this launch's key: a later runner may answer on the same port.
      if (runnerKeyFor(baseUrl) === apiKey) setRunnerKey(baseUrl, null)
      if (this.proc === proc) {
        this.proc = null
        this.current = null
        this.apiKey = null
        fs.rmSync(this.pidFile, { force: true })
      }
    })
    // A large model on a slow disk takes a while to read: the limit grows with its size.
    const deadline = Date.now() + loadTimeoutMs(model.sizeBytes)
    while (exited === null && Date.now() < deadline) {
      if ((await getJson(`http://127.0.0.1:${port}/health`, {}, 1500))?.status === 'ok') {
        this.touch()
        return { baseUrl, model: modelId, apiKey }
      }
      await sleep(500)
    }
    const tail = fs.existsSync(this.logFile) ? fs.readFileSync(this.logFile, 'utf8').trim().split(/\r?\n/).slice(-3).join(' | ') : ''
    // This launch's runner stopped, never one started after it (AUDIT-2026-11-30 L6).
    if (this.proc === proc) await this.stop()
    else if (proc.exitCode === null) proc.kill()
    throw new Error(`The model runner could not start ${model.name}${exited !== null ? ` (exit ${exited})` : ` within ${Math.round(loadTimeoutMs(model.sizeBytes) / 60_000)} minutes`}: ${tail.slice(-400)}`)
  }

  async start() {
    return this.binary() ? true : Promise.reject(new Error('The built-in model runner is missing from this installation.'))
  }

  async stop() {
    const p = this.proc
    const baseUrl = this.baseUrl()
    this.proc = null
    this.current = null
    this.apiKey = null
    if (baseUrl) setRunnerKey(baseUrl, null)
    if (!p) return
    p.kill()
    for (let i = 0; i < 30 && p.exitCode === null; i++) await sleep(100)
    if (p.exitCode === null) p.kill('SIGKILL')
    fs.rmSync(this.pidFile, { force: true })
  }
}

// ---------------------------------------------------------------- Ollama

export class Ollama {
  constructor(baseUrl = 'http://127.0.0.1:11434') {
    this.id = 'ollama'
    this.label = 'Ollama'
    this.base = baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '')
  }

  binary() {
    const cands = process.platform === 'win32' ? [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe')] : ['/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama']
    return cands.find((p) => p && fs.existsSync(p)) ?? null
  }

  baseUrl() {
    return `${this.base}/v1`
  }

  async status() {
    const v = await getJson(`${this.base}/api/version`)
    return { installed: Boolean(v) || Boolean(this.binary()), running: Boolean(v), version: v?.version ?? null }
  }

  async models() {
    const tags = await getJson(`${this.base}/api/tags`)
    const out = []
    // Not the context variants this app made of them (ensureLoaded): those are the same weights again.
    for (const m of (tags?.models ?? []).filter((x) => !isOllamaAlias(x.name))) {
      const show = await getJson(`${this.base}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m.name }) }, 5000)
      const info = show?.model_info ?? {}
      const ctxKey = Object.keys(info).find((k) => k.endsWith('.context_length'))
      const caps = show?.capabilities ?? []
      const known = CATALOGUE.find((c) => c.ollama === m.name)
      out.push({
        runtime: 'ollama', id: m.name, name: m.name, sizeBytes: m.size, params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null,
        tools: caps.length ? caps.includes('tools') : null, vision: caps.includes('vision'), maxContext: ctxKey ? Number(info[ctxKey]) : null,
        kvKB: known?.kvKB ?? guessKvKB(m.details?.parameter_size), swaBytes: 0, catalogue: known?.id ?? null,
        // Run on Ollama's servers, only asked for here: by its name, or as Ollama says itself.
        ...(isCloudModel(this.id, m.name) || m.remote_host ? { cloud: true } : {}),
      })
    }
    return out
  }

  estimate(model, ctx) {
    return estimateBytes(model, ctx)
  }

  async start() {
    if ((await this.status()).running) return true
    const bin = this.binary()
    if (!bin) throw new Error('Ollama is not installed.')
    spawn(bin, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    for (let i = 0; i < 30; i++) {
      await sleep(500)
      if ((await this.status()).running) return true
    }
    throw new Error('Ollama did not start.')
  }

  async pull(catalogueId, onProgress = () => {}, signal) {
    const model = CATALOGUE.find((c) => c.id === catalogueId)?.ollama ?? catalogueId
    await this.start()
    const res = await fetch(`${this.base}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal })
    if (!res.ok || !res.body) throw new Error(`Ollama refused the download (${res.status}).`)
    let buf = ''
    const dec = new TextDecoder()
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        const j = JSON.parse(line)
        if (j.error) throw new Error(`Ollama: ${j.error}`)
        onProgress({ status: j.status, percent: j.total ? Math.round((100 * (j.completed ?? 0)) / j.total) : null })
      }
    }
    return true
  }

  /**
   * Ollama's OpenAI-style API takes no context size, so a variant of the model
   * is made with num_ctx set (it shares the weights: no copy) and used by name.
   */
  async ensureLoaded(model, contextTokens, { device = 'gpu' } = {}) {
    await this.start()
    // One on Ollama's servers is not loaded here, and has its context set there.
    if (isCloudModel(this.id, model)) return { baseUrl: this.baseUrl(), model }
    const cpu = device === 'cpu'
    const alias = ollamaAlias(model, contextTokens, cpu)
    const have = await getJson(`${this.base}/api/tags`)
    if (!(have?.models ?? []).some((m) => m.name === alias || m.name === `${alias}:latest`)) {
      const r = await fetch(`${this.base}/api/create`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: alias, from: model, parameters: { num_ctx: contextTokens, ...(cpu ? { num_gpu: 0 } : {}) }, stream: false }) })
      if (!r.ok) throw new Error(`Ollama could not set a ${contextTokens}-token context for ${model}: ${(await r.text()).slice(0, 200)}`)
    }
    return { baseUrl: this.baseUrl(), model: alias }
  }
}

/**
 * The name of this app's variant of an Ollama model at a context size: the model's whole name, tag and all, so two
 * sizes of one model (qwen3:14b, qwen3:8b) get variants of their own — qwen3-14b-s2c32k — and never share one.
 * ":latest" is left out, as Ollama does, which keeps the names made before.
 */
export function ollamaAlias(model, contextTokens, cpu = false) {
  const base = String(model).replace(/:latest$/, '').replace(/[^\w.-]+/g, '-')
  return `${base}-s2c${Math.round(contextTokens / 1024)}k${cpu ? '-cpu' : ''}`
}

/** A variant ollamaAlias made, as Ollama lists it. */
export function isOllamaAlias(name) {
  return /-s2c\d+k(-cpu)?(:latest)?$/.test(String(name))
}

// ---------------------------------------------------------------- LM Studio

export class LmStudio {
  constructor(baseUrl = 'http://127.0.0.1:1234') {
    this.id = 'lmstudio'
    this.label = 'LM Studio'
    this.base = baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '')
    this.estimates = new Map()
  }

  binary() {
    const p = path.join(os.homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms')
    return fs.existsSync(p) ? p : null
  }

  baseUrl() {
    return `${this.base}/v1`
  }

  async status() {
    const v = await getJson(`${this.base}/v1/models`)
    return { installed: Boolean(this.binary()) || Boolean(v), running: Boolean(v), version: null }
  }

  async models() {
    const bin = this.binary()
    if (!bin) return []
    const r = await run(bin, ['ls', '--json'])
    let list
    try {
      list = JSON.parse(r.out)
    } catch {
      return []
    }
    return list
      .filter((m) => m.type === 'llm')
      .map((m) => {
        const known = CATALOGUE.find((c) => c.lmstudio && (c.lmstudio === m.modelKey || m.modelKey.startsWith(`${c.lmstudio}@`)))
        return {
          runtime: 'lmstudio', id: m.modelKey, name: m.displayName ?? m.modelKey, sizeBytes: m.sizeBytes, params: m.paramsString ?? null, quant: m.quantization?.name ?? null,
          tools: m.trainedForToolUse ?? null, vision: Boolean(m.vision), maxContext: m.maxContextLength ?? null,
          kvKB: known?.kvKB ?? guessKvKB(m.paramsString), swaBytes: 0, catalogue: known?.id ?? null,
        }
      })
  }

  /** LM Studio's own memory estimate in bytes, or the formula's. Kept: each costs a CLI run. */
  async estimate(model, ctx) {
    const bin = this.binary()
    const key = `${model.id}@${ctx}`
    if (!this.estimates.has(key)) {
      let bytes = null
      if (bin) {
        const r = await run(bin, ['load', model.id, '-c', String(ctx), '--gpu', 'max', '--estimate-only', '-y'], 30000)
        // Not on a terminal, lms writes the estimate to stderr.
        const m = strip(`${r.out}\n${r.err}`).match(/Estimated (?:Total|GPU) Memory:\s*([\d.]+)\s*(GiB|MiB|GB|MB)/i)
        if (m) bytes = /^(GiB|GB)$/i.test(m[2]) ? Number(m[1]) * GB : Number(m[1]) * 1024 * 1024
      }
      this.estimates.set(key, bytes)
    }
    return this.estimates.get(key) ?? estimateBytes(model, ctx)
  }

  async start() {
    if ((await this.status()).running) return true
    const bin = this.binary()
    if (!bin) throw new Error('LM Studio is not installed.')
    await run(bin, ['server', 'start'], 60000)
    for (let i = 0; i < 40; i++) {
      if ((await this.status()).running) return true
      await sleep(500)
    }
    throw new Error('The LM Studio server did not start.')
  }

  pull(catalogueId, onProgress = () => {}, signal) {
    const bin = this.binary()
    const key = CATALOGUE.find((c) => c.id === catalogueId)?.lmstudio ?? catalogueId
    if (!isModelName(key)) return Promise.reject(new Error('Not a model name.'))
    if (!bin) return Promise.reject(new Error('LM Studio is not installed.'))
    return new Promise((resolve, reject) => {
      const p = spawn(bin, ['get', key, '-y'], { windowsHide: true, signal })
      let tail = ''
      const onData = (b) => {
        const s = strip(String(b))
        tail = (tail + s).slice(-2000)
        const pct = [...s.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].pop()
        onProgress({ status: s.trim().split(/\r|\n/).filter(Boolean).pop()?.slice(0, 120) ?? '', percent: pct ? Math.min(100, Math.round(Number(pct[1]))) : null })
      }
      p.stdout.on('data', onData)
      p.stderr.on('data', onData)
      p.on('error', reject)
      p.on('exit', (code) => (code === 0 ? resolve(true) : reject(new Error(`LM Studio could not download ${key}: ${tail.trim().split(/\n/).pop() ?? `exit ${code}`}`))))
    })
  }

  /** Load the model under its own key with at least this context. */
  async ensureLoaded(modelKey, contextTokens, { gpuShare = 1, device = 'gpu' } = {}) {
    if (!isModelName(modelKey)) throw new Error('Not a model name.')
    await this.start()
    const bin = this.binary()
    // On the CPU alone, under an identifier of its own, so a GPU copy is not taken for it.
    const cpu = device === 'cpu'
    const ident = cpu ? `${modelKey}-cpu` : modelKey
    const ps = await run(bin, ['ps', '--json'])
    let loaded = []
    try {
      loaded = JSON.parse(ps.out)
    } catch {
      /* none */
    }
    const mine = loaded.find((m) => m.identifier === ident)
    if (mine && (mine.contextLength ?? 0) >= contextTokens) return { baseUrl: this.baseUrl(), model: ident }
    if (mine) await run(bin, ['unload', mine.identifier])
    const args = ['load', modelKey, '-c', String(contextTokens), '--identifier', ident, '-y']
    if (cpu) args.push('--gpu', 'off')
    else if (gpuShare >= 1) args.push('--gpu', 'max')
    const r = await run(bin, args, 300000)
    if (!r.ok) throw new Error(`LM Studio could not load ${modelKey}: ${strip(r.err || r.out).trim().split(/\n/).pop()}`)
    return { baseUrl: this.baseUrl(), model: ident }
  }
}

export const RUNTIMES = { builtin: new BuiltIn(), ollama: new Ollama(), lmstudio: new LmStudio() }
export const PROVIDER_RUNTIME = { local: 'builtin', ollama: 'ollama', lmstudio: 'lmstudio' }

/** Words for where a plan runs. */
export function placeOf(plan) {
  if (!plan || plan.fit === 'no') return 'does not fit'
  if (plan.fit === 'cpu') return 'on the CPU'
  if (plan.fit === 'partial') return 'on the GPU and in RAM'
  if (plan.fit === 'experts') return plan.cpuMoe ? `on the GPU, the experts of ${plan.cpuMoe} layers in RAM` : 'on the GPU, some experts in RAM'
  return 'on the GPU'
}

/** How good a model is for this work: its strength, and 1.5 more for reading
 *  pictures — the agent works from rendered views of the part. */
export const scoreOf = (s) => (s.strength ?? 5) + (s.vision ? 1.5 : 0)

/**
 * The model to recommend among planned suggestions: the best (scoreOf) whose
 * typical part takes no more than PART_BUDGET_MIN — the quicker of two as
 * good; failing that, the quickest that fits at all.
 */
export function pickModel(suggestions) {
  const within = suggestions.filter((s) => s.plan.fit !== 'no' && s.plan.minutesPerPart <= PART_BUDGET_MIN)
  const pick = within.sort((a, b) => scoreOf(b) - scoreOf(a) || a.plan.minutesPerPart - b.plan.minutesPerPart)[0]
  if (pick) return pick
  return [...suggestions].filter((s) => s.plan.fit !== 'no').sort((a, b) => a.plan.minutesPerPart - b.plan.minutesPerPart)[0] ?? null
}

/**
 * Why auto picked what it picked, against the best the other device could
 * run: { device, id, text }. A stronger model the other way that is slower
 * is named, so the trade is plain.
 */
export function explainPick(byDevice, chosen) {
  if (!chosen) return null
  const p = chosen.plan
  let text = `${chosen.label} ${placeOf(p)}: about ${p.tokensPerSecond} tokens a second, about ${p.minutesPerPart} minutes for a typical part.`
  const same = Object.entries(byDevice).find(([device, s]) => s && device !== p.device && s.id === chosen.id)
  if (same) text += ` ${same[0] === 'cpu' ? 'On the CPU alone' : 'All on the GPU'} it would take about ${same[1].plan.minutesPerPart} minutes.`
  const other = Object.entries(byDevice).find(([device, s]) => s && device !== p.device && s.id !== chosen.id)
  if (other) {
    const [device, s] = other
    const q = s.plan
    if (scoreOf(s) > scoreOf(chosen)) text += ` A better pick for this work, ${s.label}${s.vision && !chosen.vision ? " (it reads pictures)" : ""}, would run ${placeOf(q)} at about ${q.tokensPerSecond} tokens a second — about ${q.minutesPerPart} minutes a part${s.vision || !chosen.vision ? '' : ', and without reading pictures'}.`
    else text += ` ${device === 'cpu' ? 'On the CPU alone' : 'On the GPU'}, the best would be ${s.label}, about ${q.minutesPerPart} minutes a part.`
  }
  return { device: p.device, id: chosen.id, text }
}

/** Everything the local-models panel shows, planned for the device chosen (settings llm.device). */
export async function localOverview(hw, { runtimes = RUNTIMES, device = 'auto' } = {}) {
  const result = { hardware: hw, device, devices: devicesOf(hw), budgetMinutes: PART_BUDGET_MIN, unloadAfterMin: IDLE_UNLOAD_MIN, runtimes: {}, installed: [], suggestions: [] }
  for (const [id, rt] of Object.entries(runtimes)) {
    const st = await rt.status()
    result.runtimes[id] = { id, label: rt.label, ...st }
    if (!st.installed) continue
    for (const m of await rt.models()) {
      const shape = { ...m, sizeBytes: m.sizeBytes ?? 8 * GB }
      const planned = await planWays(shape, hw, (ctx) => rt.estimate(shape, ctx))
      result.installed.push({ ...m, file: undefined, mmproj: undefined, ways: planned.ways, plan: planOn(planned, device) })
    }
  }
  for (const c of CATALOGUE) {
    const shape = { id: c.id, thinks: Boolean(c.thinks), sizeBytes: catalogueSize(c), kvKB: c.kvKB, mmprojBytes: c.hf?.mmproj?.size ?? 0, activeShare: c.active ?? 1, ...catalogueExperts(c) }
    const planned = await planWays(shape, hw)
    const installed = result.installed.some((m) => m.catalogue === c.id)
    result.suggestions.push({ ...c, sizeBytes: catalogueSize(c), ways: planned.ways, plan: planOn(planned, device), installed })
  }
  // The pick for the device chosen, and the pick each device alone would make,
  // so the page can say why: a larger model on the CPU, slow, or a smaller one
  // on the GPU, fast.
  const on = (d) => result.suggestions.map((s) => ({ ...s, plan: planOn({ ways: s.ways, faster: d }, d) }))
  const byDevice = Object.fromEntries(result.devices.map((d) => [d, pickModel(on(d))]))
  const chosen = pickModel(result.suggestions)
  result.recommended = chosen?.id ?? null
  result.recommendation = explainPick(byDevice, chosen)
  return result
}

/** Free GPU memory right now, where the driver says (NVIDIA); null elsewhere. */
async function defaultFreeNow() {
  const { detectHardware } = await import('./hardware.js')
  const hw = await detectHardware({ refresh: true })
  return hw.usable?.gpu?.freeBytes ?? null
}

/**
 * Before a job: make sure the chosen local model is running at its planned
 * context, on the device chosen (auto: the faster way for this model).
 * Returns { baseUrl, contextTokens } for the LLM client, or null for a cloud
 * provider.
 */
export async function prepareLocalModel(settings, hw, log = () => {}, { runtimes = RUNTIMES, freeNow = defaultFreeNow, freeRam = () => os.freemem() } = {}) {
  const s = settings.get()
  const rtId = PROVIDER_RUNTIME[s.llm.provider]
  if (!rtId) return null
  const rt = runtimes[rtId]
  const models = await rt.models()
  const model = models.find((m) => m.id === s.llm.model)
  if (!model) throw new Error(`${s.llm.model || 'No model'} is not available in ${rt.label}. Choose one under Settings → AI model.`)
  const shape = { ...model, sizeBytes: model.sizeBytes ?? 8 * GB }
  const estimate = (ctx) => rt.estimate(model, ctx)
  const device = DEVICES.includes(s.llm.device) ? s.llm.device : 'auto'
  // Whether the runner can use the GPU, when nothing has asked yet.
  if (rtId === 'builtin' && hw.gpuReady === undefined && hw.usable?.gpu && !hw.usable.gpu.unified && rt.binary?.()) {
    const r = await runnerCheck(hw, { binDir: rt.binDir })
    if (r.present) hw.gpuReady = r.gpuReady
    if (r.missing) log(r.missing.why)
  }
  let plan = planOn(await planWays(shape, hw, estimate), device)
  if (!plan || plan.fit === 'no') {
    const where = plan?.device === 'cpu' ? 'in the RAM the CPU may use' : "in this computer's memory"
    throw new Error(`${model.name} does not fit ${where}, even at a 16k context. Choose a smaller model${device !== 'auto' ? ', or let the app choose where it runs (Auto)' : ''}.`)
  }
  // Other programs may hold GPU memory right now (a game, a browser, another model):
  // plan against what is free at this moment, unless this model is already running.
  if (rtId === 'builtin' && (plan.fit === 'gpu' || plan.fit === 'experts') && rt.current?.id !== model.id && freeNow) {
    // The runner's last model gives its memory back when this one starts: unload it before reading what is free, or
    // that memory reads as other programs' and the new model is planned onto the CPU (Gemma 4 12B after Qwen3 30B,
    // 30 Nov: "Other programs are using 15.0 GB", 4 of 48 layers on the GPU, 1.7 tokens a second).
    let stopped = false
    if (rt.current && typeof rt.stop === 'function') {
      await rt.loading?.catch(() => {})
      if (rt.current && rt.current.id !== model.id) {
        await rt.stop()
        stopped = true
      }
    }
    let free = await freeNow()
    // The driver may take a moment to count it free.
    if (stopped && free != null && free < hw.usable.bytes) {
      await sleep(1500)
      free = Math.max(free, (await freeNow()) ?? 0)
    }
    if (free != null && free < hw.usable.bytes) {
      const nowPlan = await planFit(shape, { ...hw, usable: { ...hw.usable, bytes: Math.floor(free * 0.95) } }, estimate)
      if (nowPlan.fit !== 'no' && (nowPlan.fit !== plan.fit || nowPlan.contextTokens !== plan.contextTokens || nowPlan.cpuMoe !== plan.cpuMoe)) {
        const where = nowPlan.fit === 'partial' ? ', partly on the CPU' : nowPlan.fit === 'experts' ? `, the experts of ${nowPlan.cpuMoe ?? 'some'} layers in RAM` : ''
        log(`Other programs are using ${((hw.usable.gpu?.vramBytes ?? 0) / GB - free / GB).toFixed(1)} GB of GPU memory; using a ${Math.round(nowPlan.contextTokens / 1024)}k context${where}`)
        plan = { ...nowPlan, device: 'gpu' }
      }
    }
  }
  if (plan.device === 'cpu' && rt.current?.id !== model.id) {
    const free = freeRam()
    if (free < plan.needBytes) log(`Only ${(free / GB).toFixed(1)} GB of RAM is free now and ${model.name} needs about ${(plan.needBytes / GB).toFixed(1)} GB: close other programs, or it will run slower still`)
  }
  const contextTokens = Math.min(s.llm.contextTokens || plan.contextTokens, plan.contextTokens)
  const speed = plan.tokensPerSecond ? `, about ${plan.tokensPerSecond} tokens a second` : ''
  log(`Starting ${model.name} on ${rt.label} ${placeOf(plan)} at a ${Math.round(contextTokens / 1024)}k context${speed}${plan.fit !== 'gpu' ? ' (slower than all on the GPU)' : ''}`)
  const loaded = await rt.ensureLoaded(model.id, contextTokens, { gpuShare: plan.fit === 'cpu' ? 0 : (plan.gpuShare ?? 1), device: plan.device, cpuMoe: plan.fit === 'experts' ? plan.cpuMoe : null })
  return { baseUrl: loaded.baseUrl, model: loaded.model, apiKey: loaded.apiKey ?? null, contextTokens, vision: Boolean(model.vision), name: model.name, runtime: rtId, device: plan.device }
}
