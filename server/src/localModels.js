// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { LLAMA_DIR, MODELS_DIR, CONFIG_DIR } from './config.js'
import { readGgufMeta, modelFacts } from './gguf.js'

const GB = 1024 ** 3
export const CONTEXT_STEPS = [65536, 49152, 32768, 24576, 16384]
export const MIN_CONTEXT = 16384
const OVERHEAD = 0.8 * GB

/**
 * Suggested downloads, best first for this work (long tool-using runs, ideally
 * reading pictures). hf: the exact files on Hugging Face, sizes and SHA-256
 * from the Hub's API. kvKB: KV cache per token of context (sliding windows
 * counted), for planning before the file is here.
 */
export const CATALOGUE = [
  {
    id: 'gpt-oss-120b', label: 'gpt-oss 120B', params: '117B (MoE)', kvKB: 36, vision: false,
    hf: { repo: 'ggml-org/gpt-oss-120b-GGUF', file: 'gpt-oss-120b-MXFP4.gguf', size: 63387346208, sha256: '582bd40f6886200101f4c4ed9f25f3fe80cc14c86e9e2b37746cd8904a0c622d' },
    ollama: 'gpt-oss:120b', lmstudio: 'openai/gpt-oss-120b',
    note: 'The strongest open model here for long tool use; needs a workstation GPU or a 96 GB Mac.',
  },
  {
    id: 'qwen3-32b', label: 'Qwen3 32B', params: '32B', kvKB: 256, vision: false,
    hf: { repo: 'Qwen/Qwen3-32B-GGUF', file: 'Qwen3-32B-Q4_K_M.gguf', size: 19762149024, sha256: 'efd971561896866f0e910cce52761ca77b1b138090c7f15fe284676d57d1f689' },
    ollama: 'qwen3:32b', lmstudio: 'qwen/qwen3-32b',
    note: 'Strong reasoning and tool use; a 24 GB GPU.',
  },
  {
    id: 'mistral-small-3.2', label: 'Mistral Small 3.2 24B', params: '24B', kvKB: 160, vision: true,
    hf: {
      repo: 'unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF', file: 'Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf', size: 14333922848, sha256: 'a3cc56310807ed0d145eaf9f018ccda9ae7ad8edb41ec870aa2454b0d4700b3c',
      mmproj: { file: 'mmproj-F16.gguf', size: 878053568, sha256: 'd6af684ae9136398eaa0b59ea9e0b0b850bb6ac5084f1e8c5cb8f85251825eaf' },
    },
    ollama: 'mistral-small3.2:24b', lmstudio: 'mistralai/mistral-small-3.2',
    note: 'Reads pictures and calls tools; a 24 GB GPU for a long context.',
  },
  {
    id: 'qwen3-30b-a3b', label: 'Qwen3 30B A3B', params: '30B (MoE)', kvKB: 96, vision: false,
    hf: { repo: 'Qwen/Qwen3-30B-A3B-GGUF', file: 'Qwen3-30B-A3B-Q4_K_M.gguf', size: 18556685824, sha256: '0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5' },
    ollama: 'qwen3:30b', lmstudio: 'qwen/qwen3-30b-a3b',
    note: 'Fast for its size (3B active); runs partly on the CPU when the GPU is smaller.',
  },
  {
    id: 'gpt-oss-20b', label: 'gpt-oss 20B', params: '21B (MoE)', kvKB: 24, vision: false,
    hf: { repo: 'ggml-org/gpt-oss-20b-GGUF', file: 'gpt-oss-20b-MXFP4.gguf', size: 12109566624, sha256: '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901' },
    ollama: 'gpt-oss:20b', lmstudio: 'openai/gpt-oss-20b',
    note: 'The best text-only fit for a 16 GB GPU: long context, good tool use.',
  },
  {
    id: 'gemma-4-12b', label: 'Gemma 4 12B', params: '12B', kvKB: 16, vision: true,
    hf: {
      repo: 'lmstudio-community/gemma-4-12B-it-GGUF', file: 'gemma-4-12B-it-Q4_K_M.gguf', size: 7381382944, sha256: '95d83ba36642b1f385fb906b5962a71763361be3bac930a709945f72d97473f8',
      mmproj: { file: 'mmproj-gemma-4-12B-it-BF16.gguf', size: 175115296, sha256: '7fd884a5f7d9ee60f6b88e5b51287151e547454b2b60a4a6270bb5434310ad0e' },
    },
    ollama: null, lmstudio: 'google/gemma-4-12b',
    note: 'Reads pictures and calls tools; the best fit for a 12–16 GB GPU.',
  },
  {
    id: 'qwen3-14b', label: 'Qwen3 14B', params: '14B', kvKB: 160, vision: false,
    hf: { repo: 'Qwen/Qwen3-14B-GGUF', file: 'Qwen3-14B-Q4_K_M.gguf', size: 9001752960, sha256: '500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0' },
    ollama: 'qwen3:14b', lmstudio: 'qwen/qwen3-14b',
    note: 'Good tool use on a 12–16 GB GPU; no pictures.',
  },
  {
    id: 'qwen3-8b', label: 'Qwen3 8B', params: '8B', kvKB: 144, vision: false,
    hf: { repo: 'Qwen/Qwen3-8B-GGUF', file: 'Qwen3-8B-Q4_K_M.gguf', size: 5027783488, sha256: 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785' },
    ollama: 'qwen3:8b', lmstudio: 'qwen/qwen3-8b',
    note: 'For 8 GB GPUs. Expect simple parts only.',
  },
  {
    id: 'gemma-4-e4b', label: 'Gemma 4 E4B', params: '7.5B', kvKB: 28, vision: true,
    hf: {
      repo: 'lmstudio-community/gemma-4-E4B-it-GGUF', file: 'gemma-4-E4B-it-Q4_K_M.gguf', size: 5335291936, sha256: '0ffb122c8b6921f13cbc34186e052524d0b5803b17f4867b7197a561400b3770',
      mmproj: { file: 'mmproj-gemma-4-E4B-it-BF16.gguf', size: 991551840, sha256: 'bdfc4935857658dfdc8d1adebfa3897c2fec8b3323410f4f73ade36d6efa02be' },
    },
    ollama: null, lmstudio: 'google/gemma-4-e4b',
    note: 'Small, reads pictures; for 8 GB GPUs. Expect simple parts only.',
  },
]

const catalogueSize = (c) => (c.hf ? c.hf.size + (c.hf.mmproj?.size ?? 0) : 8 * GB)

/** Bytes a model needs at a context size, by formula. */
export function estimateBytes({ sizeBytes, kvKB = 150, swaBytes = 0 }, ctx) {
  return sizeBytes + ctx * kvKB * 1024 + swaBytes + OVERHEAD
}

/** kvKB for a model nothing describes: roughly 12 KB per billion parameters, 64–320. */
export function guessKvKB(paramsString) {
  const b = Number(String(paramsString ?? '').match(/[\d.]+/)?.[0])
  return Number.isFinite(b) && b > 0 ? Math.min(320, Math.max(64, Math.round(b * 12))) : 150
}

/**
 * The largest context step that fits. fit: "gpu" (all on the GPU), "partial"
 * (spills to system RAM: works, several times slower), "no".
 * estimate(ctx) → bytes overrides the formula.
 */
export async function planFit(model, hw, estimate) {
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

/** Download one file with resume and a SHA-256 check; onBytes(n) as it grows. */
export async function downloadVerified(url, dest, { size, sha256, onBytes = () => {}, signal } = {}) {
  if (fs.existsSync(dest) && (!size || fs.statSync(dest).size === size)) return dest
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const part = `${dest}.part`
  const hash = crypto.createHash('sha256')
  let have = 0
  if (fs.existsSync(part)) {
    // Resume: the bytes already here go through the hash first.
    for await (const chunk of fs.createReadStream(part)) hash.update(chunk)
    have = fs.statSync(part).size
    onBytes(have)
  }
  const res = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', signal })
  if (!(res.ok || res.status === 206)) throw new Error(`Download failed (${res.status}) for ${path.basename(dest)}.`)
  if (have && res.status !== 206) {
    // The server ignored the range: start over.
    await res.body?.cancel()
    fs.rmSync(part, { force: true })
    return downloadVerified(url, dest, { size, sha256, onBytes, signal })
  }
  const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' })
  try {
    for await (const chunk of res.body) {
      hash.update(chunk)
      have += chunk.length
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
      onBytes(have)
    }
  } finally {
    await new Promise((r) => out.end(r))
  }
  if (size && have !== size) throw new Error(`${path.basename(dest)} is ${have} bytes, expected ${size}. Try again to resume.`)
  const got = hash.digest('hex')
  if (sha256 && got !== sha256) {
    fs.rmSync(part, { force: true })
    throw new Error(`${path.basename(dest)} failed its SHA-256 check and was deleted.`)
  }
  fs.renameSync(part, dest)
  return dest
}

// ---------------------------------------------------------------- built in (llama-server)

const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'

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

export class BuiltIn {
  constructor({ binDir = LLAMA_DIR, modelsDir = MODELS_DIR, extraDirs = [path.join(os.homedir(), '.lmstudio', 'models')], logFile = path.join(CONFIG_DIR, 'llama-server.log') } = {}) {
    this.id = 'builtin'
    this.label = 'Built in'
    this.binDir = binDir
    this.modelsDir = modelsDir
    this.extraDirs = extraDirs
    this.logFile = logFile
    this.proc = null
    this.current = null // { id, contextTokens, port }
    this.factsCache = new Map()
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
        this.factsCache.set(key, modelFacts(readGgufMeta(file).meta))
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

  /** Download a catalogue model (and its vision file) into the models folder. */
  async pull(catalogueId, onProgress = () => {}, signal) {
    const c = CATALOGUE.find((x) => x.id === catalogueId)
    if (!c?.hf) throw new Error(`Unknown model ${catalogueId}.`)
    const parts = [{ file: c.hf.file, size: c.hf.size, sha256: c.hf.sha256 }, ...(c.hf.mmproj ? [c.hf.mmproj] : [])]
    const total = parts.reduce((n, p) => n + p.size, 0)
    let done = 0
    for (const p of parts) {
      const url = `https://huggingface.co/${c.hf.repo}/resolve/main/${encodeURIComponent(p.file)}`
      await downloadVerified(url, path.join(this.modelsDir, c.id, p.file), {
        size: p.size,
        sha256: p.sha256,
        signal,
        onBytes: (n) => onProgress({ percent: Math.floor((100 * (done + n)) / total), status: `${c.label}: ${((done + n) / GB).toFixed(1)} of ${(total / GB).toFixed(1)} GB` }),
      })
      done += p.size
    }
    onProgress({ percent: 100, status: `${c.label} downloaded and checked` })
    return true
  }

  async remove(id) {
    const dir = path.join(this.modelsDir, id)
    if (!/^[\w.-]+$/.test(id) || !fs.existsSync(dir)) throw new Error('Only models downloaded by this app can be removed here.')
    if (this.current?.id === id) await this.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }

  /** Start llama-server with this model at this context, or keep the one running if it matches. */
  async ensureLoaded(modelId, contextTokens, { gpuShare = 1 } = {}) {
    if (this.current?.id === modelId && this.current.contextTokens >= contextTokens && (await this.status()).running) return { baseUrl: this.baseUrl(), model: modelId }
    const bin = this.binary()
    if (!bin) throw new Error('The built-in model runner is missing from this installation.')
    const model = (await this.models()).find((m) => m.id === modelId)
    if (!model) throw new Error(`Model ${modelId} is not on this computer. Download it under Settings → AI model.`)
    await this.stop()
    const port = await freePort(8475)
    const layers = gpuShare >= 1 || !model.layers ? 999 : Math.max(0, Math.floor(model.layers * gpuShare * 0.95))
    const args = ['-m', model.file, '-c', String(contextTokens), '-ngl', String(layers), '--jinja', '--host', '127.0.0.1', '--port', String(port), '--alias', modelId, '--no-webui']
    if (model.mmproj) args.push('--mmproj', model.mmproj)
    fs.mkdirSync(path.dirname(this.logFile), { recursive: true })
    const log = fs.openSync(this.logFile, 'w')
    const proc = spawn(bin, args, { cwd: this.binDir, stdio: ['ignore', log, log], windowsHide: true })
    this.proc = proc
    this.current = { id: modelId, contextTokens, port, name: model.name, vision: model.vision }
    let exited = null
    proc.on('exit', (code) => {
      exited = code ?? 'signal'
      if (this.proc === proc) {
        this.proc = null
        this.current = null
      }
    })
    for (let i = 0; i < 600 && exited === null; i++) {
      if ((await getJson(`http://127.0.0.1:${port}/health`, {}, 1500))?.status === 'ok') return { baseUrl: this.baseUrl(), model: modelId }
      await sleep(500)
    }
    const tail = fs.existsSync(this.logFile) ? fs.readFileSync(this.logFile, 'utf8').trim().split(/\r?\n/).slice(-3).join(' | ') : ''
    await this.stop()
    throw new Error(`The model runner could not start ${model.name}${exited !== null ? ` (exit ${exited})` : ''}: ${tail.slice(-400)}`)
  }

  async start() {
    return this.binary() ? true : Promise.reject(new Error('The built-in model runner is missing from this installation.'))
  }

  async stop() {
    const p = this.proc
    this.proc = null
    this.current = null
    if (!p) return
    p.kill()
    for (let i = 0; i < 30 && p.exitCode === null; i++) await sleep(100)
    if (p.exitCode === null) p.kill('SIGKILL')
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
    for (const m of (tags?.models ?? []).filter((x) => !/-s2cd+k(:latest)?$/.test(x.name))) {
      const show = await getJson(`${this.base}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m.name }) }, 5000)
      const info = show?.model_info ?? {}
      const ctxKey = Object.keys(info).find((k) => k.endsWith('.context_length'))
      const caps = show?.capabilities ?? []
      const known = CATALOGUE.find((c) => c.ollama === m.name)
      out.push({
        runtime: 'ollama', id: m.name, name: m.name, sizeBytes: m.size, params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null,
        tools: caps.length ? caps.includes('tools') : null, vision: caps.includes('vision'), maxContext: ctxKey ? Number(info[ctxKey]) : null,
        kvKB: known?.kvKB ?? guessKvKB(m.details?.parameter_size), swaBytes: 0, catalogue: known?.id ?? null,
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
  async ensureLoaded(model, contextTokens) {
    await this.start()
    const alias = `${model.replace(/:.*$/, '')}-s2c${Math.round(contextTokens / 1024)}k`
    const have = await getJson(`${this.base}/api/tags`)
    if (!(have?.models ?? []).some((m) => m.name === alias || m.name === `${alias}:latest`)) {
      const r = await fetch(`${this.base}/api/create`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: alias, from: model, parameters: { num_ctx: contextTokens }, stream: false }) })
      if (!r.ok) throw new Error(`Ollama could not set a ${contextTokens}-token context for ${model}: ${(await r.text()).slice(0, 200)}`)
    }
    return { baseUrl: this.baseUrl(), model: alias }
  }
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
    let list = []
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
  async ensureLoaded(modelKey, contextTokens, { gpuShare = 1 } = {}) {
    await this.start()
    const bin = this.binary()
    const ps = await run(bin, ['ps', '--json'])
    let loaded = []
    try {
      loaded = JSON.parse(ps.out)
    } catch {
      /* none */
    }
    const mine = loaded.find((m) => m.identifier === modelKey || m.modelKey === modelKey)
    if (mine && (mine.contextLength ?? 0) >= contextTokens) return { baseUrl: this.baseUrl(), model: modelKey }
    if (mine) await run(bin, ['unload', mine.identifier])
    const args = ['load', modelKey, '-c', String(contextTokens), '--identifier', modelKey, '-y']
    if (gpuShare >= 1) args.push('--gpu', 'max')
    const r = await run(bin, args, 300000)
    if (!r.ok) throw new Error(`LM Studio could not load ${modelKey}: ${strip(r.err || r.out).trim().split(/\n/).pop()}`)
    return { baseUrl: this.baseUrl(), model: modelKey }
  }
}

export const RUNTIMES = { builtin: new BuiltIn(), ollama: new Ollama(), lmstudio: new LmStudio() }
export const PROVIDER_RUNTIME = { local: 'builtin', ollama: 'ollama', lmstudio: 'lmstudio' }

/** Everything the local-models panel shows. */
export async function localOverview(hw, { runtimes = RUNTIMES } = {}) {
  const result = { hardware: hw, runtimes: {}, installed: [], suggestions: [] }
  for (const [id, rt] of Object.entries(runtimes)) {
    const st = await rt.status()
    result.runtimes[id] = { id, label: rt.label, ...st }
    if (!st.installed) continue
    for (const m of await rt.models()) {
      const shape = { ...m, sizeBytes: m.sizeBytes ?? 8 * GB }
      result.installed.push({ ...m, file: undefined, mmproj: undefined, plan: await planFit(shape, hw, (ctx) => rt.estimate(shape, ctx)) })
    }
  }
  for (const c of CATALOGUE) {
    const plan = await planFit({ sizeBytes: catalogueSize(c), kvKB: c.kvKB }, hw)
    const installed = result.installed.some((m) => m.catalogue === c.id)
    result.suggestions.push({ ...c, sizeBytes: catalogueSize(c), plan, installed })
  }
  // The pick: the best catalogue model that fits fully on the GPU and reads pictures (the agent
  // works from rendered views of the part); else the best that fits; else one that runs partly on the CPU.
  const fits = result.suggestions.filter((s) => s.plan.fit === 'gpu')
  result.recommended = (fits.find((s) => s.vision) ?? fits[0] ?? result.suggestions.find((s) => s.plan.fit === 'partial'))?.id ?? null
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
 * context. Returns { baseUrl, contextTokens } for the LLM client, or null for
 * a cloud provider.
 */
export async function prepareLocalModel(settings, hw, log = () => {}, { runtimes = RUNTIMES, freeNow = defaultFreeNow } = {}) {
  const s = settings.get()
  const rtId = PROVIDER_RUNTIME[s.llm.provider]
  if (!rtId) return null
  const rt = runtimes[rtId]
  const models = await rt.models()
  const model = models.find((m) => m.id === s.llm.model)
  if (!model) throw new Error(`${s.llm.model || 'No model'} is not available in ${rt.label}. Choose one under Settings → AI model.`)
  const shape = { ...model, sizeBytes: model.sizeBytes ?? 8 * GB }
  let plan = await planFit(shape, hw, (ctx) => rt.estimate(model, ctx))
  if (plan.fit === 'no') throw new Error(`${model.name} does not fit in this computer's memory, even at a 16k context. Choose a smaller model.`)
  // Other programs may hold GPU memory right now (a game, a browser, another model):
  // plan against what is free at this moment, unless this model is already running.
  if (rtId === 'builtin' && plan.fit === 'gpu' && rt.current?.id !== model.id && freeNow) {
    const free = await freeNow()
    if (free != null && free < hw.usable.bytes) {
      const nowPlan = await planFit(shape, { ...hw, usable: { ...hw.usable, bytes: Math.floor(free * 0.95) } }, (ctx) => rt.estimate(model, ctx))
      if (nowPlan.fit !== 'no' && (nowPlan.fit !== plan.fit || nowPlan.contextTokens !== plan.contextTokens)) {
        log(`Other programs are using ${((hw.usable.gpu?.vramBytes ?? 0) / GB - free / GB).toFixed(1)} GB of GPU memory; using a ${Math.round(nowPlan.contextTokens / 1024)}k context${nowPlan.fit === 'partial' ? ', partly on the CPU' : ''}`)
        plan = nowPlan
      }
    }
  }
  const contextTokens = Math.min(s.llm.contextTokens || plan.contextTokens, plan.contextTokens)
  log(`Starting ${model.name} on ${rt.label} at a ${Math.round(contextTokens / 1024)}k context${plan.fit === 'partial' ? ' (partly on the CPU: slower)' : ''}`)
  const loaded = await rt.ensureLoaded(model.id, contextTokens, { gpuShare: plan.gpuShare ?? 1 })
  return { baseUrl: loaded.baseUrl, model: loaded.model, contextTokens, vision: Boolean(model.vision), name: model.name, runtime: rtId }
}
