// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings, kept in config/settings.json beside the workspace (gitignored).
// API keys are stored here in plain text on this computer only, and never
// sent back to the browser: the UI sees whether a key is set and its last
// four characters.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { SETTINGS_FILE } from './config.js'
import { PROVIDERS } from './providers.js'

/** A job's model turns: at most 70, which bounds what one part can cost. */
export const MAX_STEPS = 70
export function clampSteps(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 5), MAX_STEPS) : MAX_STEPS
}

export const DEFAULTS = {
  /** The model that drives the reverse engineering. */
  llm: { provider: 'openrouter', model: '', vision: true, maxSteps: 70, effort: 'high', maxOutputTokens: 16000, contextTokens: null, device: 'auto' },
  /** An optional second model that reviews the result and suggests fixes. */
  reviewer: { enabled: false, provider: 'openrouter', model: '', vision: true },
  /** Per provider: { apiKey, baseUrl }. */
  keys: {},
  pipeline: {
    useLlm: true,
    maxTriangles: 400000,
    fillHolesUnderMm: 8,
    removeIslands: true,
    /** Marker dots — 6 mm Revopoint and 3 mm aftermarket — found, cut out and filled (markers.js). */
    removeMarkers: true,
    exportStl: true,
    defaultTolerance: null, // null: decided from the part's process
  },
  engine: {
    showWindow: false,
    browserPath: '',
    consent: false, // the person accepted that the agent's reads go to the chosen model
    token: '',
  },
  inbox: { enabled: true, folder: '' },
  /** The AI model's setup (setup.html, run by the installer or on first start): done, and what was chosen. */
  setup: { done: false, choice: null, at: null },
}

function deepMerge(base, over) {
  if (over === undefined) return structuredClone(base)
  if (base === null || typeof base !== 'object' || Array.isArray(base)) return over
  const out = structuredClone(base)
  for (const [k, v] of Object.entries(over ?? {})) {
    out[k] = k in base ? deepMerge(base[k], v) : v
  }
  return out
}

export class Settings {
  constructor(file = SETTINGS_FILE) {
    this.file = file
    this.data = this.#load()
    // Settings saved before the cap (120 was the default) are held to it too.
    this.data.llm.maxSteps = clampSteps(this.data.llm.maxSteps)
    if (!this.data.engine.token) {
      this.data.engine.token = crypto.randomBytes(18).toString('base64url')
      this.save()
    }
  }

  #load() {
    try {
      return deepMerge(DEFAULTS, JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } catch {
      return structuredClone(DEFAULTS)
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2))
    fs.renameSync(tmp, this.file)
  }

  get() {
    return this.data
  }

  keyFor(provider) {
    return this.data.keys[provider]?.apiKey || envKey(provider) || ''
  }

  baseUrlFor(provider) {
    return this.data.keys[provider]?.baseUrl || PROVIDERS[provider]?.baseUrl || ''
  }

  /** A patch from the UI. A key given as "" or left out is kept; null removes it. */
  update(patch) {
    const p = structuredClone(patch ?? {})
    if (p.keys) {
      for (const [prov, v] of Object.entries(p.keys)) {
        if (!PROVIDERS[prov]) throw new Error(`Unknown provider "${prov}".`)
        const cur = this.data.keys[prov] ?? {}
        const next = { ...cur }
        if (v && 'apiKey' in v) {
          if (v.apiKey === null) delete next.apiKey
          else if (typeof v.apiKey === 'string' && v.apiKey.trim()) next.apiKey = v.apiKey.trim()
        }
        if (v && 'baseUrl' in v) {
          if (!v.baseUrl) delete next.baseUrl
          else next.baseUrl = String(v.baseUrl).trim().replace(/\/+$/, '')
        }
        this.data.keys[prov] = next
      }
      delete p.keys
    }
    if (p.engine) delete p.engine.token
    this.data = deepMerge(this.data, p)
    const steps = Number(this.data.llm.maxSteps)
    this.data.llm.maxSteps = clampSteps(steps)
    // Where a local model runs: auto (this computer decides), gpu or cpu.
    if (!['auto', 'gpu', 'cpu'].includes(this.data.llm.device)) this.data.llm.device = 'auto'
    this.save()
    return this.publicView()
  }

  /** What the browser may see: no keys, no token. */
  publicView() {
    const d = structuredClone(this.data)
    delete d.engine.token
    const keys = {}
    for (const id of Object.keys(PROVIDERS)) {
      const k = this.keyFor(id)
      keys[id] = {
        hasKey: Boolean(k),
        last4: k ? k.slice(-4) : '',
        fromEnv: !this.data.keys[id]?.apiKey && Boolean(envKey(id)),
        baseUrl: this.baseUrlFor(id),
      }
    }
    d.keys = keys
    return d
  }
}

const ENV_KEYS = {
  openrouter: 'OPENROUTER_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  xai: 'XAI_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  groq: 'GROQ_API_KEY',
}

function envKey(provider) {
  const name = ENV_KEYS[provider]
  return name ? process.env[name] || '' : ''
}
