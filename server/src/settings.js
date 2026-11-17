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
import { writeFileAtomic } from './atomic.js'
import { LANGUAGES } from '../public/i18n.js'
import { DEFAULT_STYLE, styleName } from '../public/navstyles.js'

/** A job's model turns: at most 70, which bounds what one part can cost. */
export const MAX_STEPS = 70
export function clampSteps(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 5), MAX_STEPS) : MAX_STEPS
}

/** The window's levels of detail (public/app.js): simple, or engineer with every tool. */
export const UI_LEVELS = ['simple', 'engineer']

export const DEFAULTS = {
  /** The model that drives the reverse engineering. */
  llm: { provider: 'openrouter', model: '', vision: true, maxSteps: 70, maxCostUsd: 5, effort: 'high', maxOutputTokens: 16000, contextTokens: null, device: 'auto' },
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
    /** A 3MF beside the STL: the part in millimetres, said in the file, each body an object of its own. */
    export3mf: true,
    /** Export parts in the scan's own coordinates (scanframe.js), so an assembly's parts line up; a job can say otherwise. */
    keepScanFrame: false,
    /** mm: threads in the STL and 3MF are made this much looser to print (the STEP keeps them nominal); 0 leaves them as built. */
    printClearanceMm: 0.15,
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
  /** The app's language: auto (this computer's, else English) or one of public/i18n.js LANGUAGES.
   *  The 3D view's mouse and keys as a CAD program has them (public/navstyles.js MOUSE_STYLES): Fusion unless chosen.
   *  The level of detail the window shows: simple (the default: the part, its files, asking for a change) or engineer (every tool). */
  ui: { language: 'auto', mouseStyle: DEFAULT_STYLE, level: 'simple' },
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

/**
 * API keys at rest. With a vault — the system's secure store, which the
 * desktop app hands in (Electron safeStorage: DPAPI on Windows, the keyring
 * on Linux, the Keychain on macOS) — settings.json holds each key only
 * encrypted (apiKeyEnc), readable by this user on this computer alone; keys
 * saved in plain text before are moved over on the first start. Without one
 * (the service run on its own) a key is written as it is, and Settings says
 * so. A key the vault cannot read — saved by the desktop app, read by the
 * service alone — is kept, locked, never lost.
 *
 * vault: { kind, encrypt(text) → base64, decrypt(base64) → text }.
 */
export class Settings {
  constructor(file = SETTINGS_FILE, { vault = null } = {}) {
    this.file = file
    this.vault = vault
    this.data = this.#load()
    if (this.#unlockKeys()) this.save()
    // Settings saved before the cap (120 was the default) are held to it too.
    this.data.llm.maxSteps = clampSteps(this.data.llm.maxSteps)
    // A mouse style not (or no longer) known: the default.
    this.data.ui.mouseStyle = styleName(this.data.ui.mouseStyle)
    if (!this.data.engine.token) {
      this.data.engine.token = crypto.randomBytes(18).toString('base64url')
      this.save()
    }
  }

  /** The settings on disk merged over the defaults. None yet: the defaults. A file that cannot be read as settings is
   *  moved aside (settings.damaged-<time>.json), keys and all, before the defaults are saved over it; this.damaged says where. */
  #load() {
    let text
    try {
      text = fs.readFileSync(this.file, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') return structuredClone(DEFAULTS)
      throw err // there but not readable: stop, rather than save the defaults over it
    }
    try {
      const data = JSON.parse(text)
      if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object')
      return deepMerge(DEFAULTS, data)
    } catch (err) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const aside = path.join(path.dirname(this.file), `${path.basename(this.file, '.json')}.damaged-${stamp}.json`)
      fs.renameSync(this.file, aside)
      this.damaged = { file: aside, error: err.message, at: new Date().toISOString() }
      console.error(`Settings: ${this.file} could not be read (${err.message}). It was moved to ${aside}; the defaults are used.`)
      return structuredClone(DEFAULTS)
    }
  }

  /** Keys read from disk: encrypted ones decrypted into memory. Returns whether plain ones need moving into the vault. */
  #unlockKeys() {
    let migrate = false
    for (const k of Object.values(this.data.keys ?? {})) {
      if (k.apiKeyEnc && !k.apiKey && this.vault) {
        try {
          k.apiKey = this.vault.decrypt(k.apiKeyEnc)
          delete k.apiKeyEnc
        } catch {
          k.locked = true // another user's or computer's: kept as it is
        }
      } else if (k.apiKeyEnc && !this.vault) k.locked = true
      if (k.apiKey && this.vault) migrate = true
    }
    return migrate
  }

  /** The settings as written: each key encrypted when there is a vault. */
  #onDisk() {
    const d = structuredClone(this.data)
    for (const k of Object.values(d.keys ?? {})) {
      delete k.locked
      if (k.apiKey && this.vault) {
        k.apiKeyEnc = this.vault.encrypt(k.apiKey)
        delete k.apiKey
      }
    }
    return d
  }

  /** Where a provider's key is kept: system (encrypted), plain (a file, as it is), env, locked, or none. */
  keyStorage(provider) {
    const k = this.data.keys[provider]
    if (k?.apiKey) return this.vault ? 'system' : 'plain'
    if (k?.locked) return 'locked'
    return envKey(provider) ? 'env' : 'none'
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    writeFileAtomic(this.file, JSON.stringify(this.#onDisk(), null, 2))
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
          if (v.apiKey === null) {
            delete next.apiKey
            delete next.apiKeyEnc
            delete next.locked
          } else if (typeof v.apiKey === 'string' && v.apiKey.trim()) {
            next.apiKey = v.apiKey.trim()
            delete next.apiKeyEnc
            delete next.locked
          }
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
    // The spend limit per run, US dollars: 0 for none; anything not a number back to the default.
    const mc = Number(this.data.llm.maxCostUsd)
    this.data.llm.maxCostUsd = Number.isFinite(mc) && mc >= 0 ? Math.min(mc, 1000) : 5
    // A print clearance from 0 to 1 mm; anything else back to the default.
    const pc = Number(this.data.pipeline.printClearanceMm)
    this.data.pipeline.printClearanceMm = Number.isFinite(pc) && pc >= 0 && pc <= 1 ? pc : 0.15
    if (this.data.ui.language !== 'auto' && !LANGUAGES.some((l) => l.code === this.data.ui.language)) this.data.ui.language = 'auto'
    this.data.ui.mouseStyle = styleName(this.data.ui.mouseStyle)
    if (!UI_LEVELS.includes(this.data.ui.level)) this.data.ui.level = 'simple'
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
      const storage = this.keyStorage(id)
      keys[id] = {
        hasKey: Boolean(k),
        last4: k ? k.slice(-4) : '',
        fromEnv: storage === 'env',
        storage,
        baseUrl: this.baseUrlFor(id),
      }
    }
    d.keys = keys
    d.vault = this.vault?.kind ?? null
    // Settings found damaged at this start: moved aside, the defaults in their place (#load).
    d.damaged = this.damaged ? { file: this.damaged.file, at: this.damaged.at } : null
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
