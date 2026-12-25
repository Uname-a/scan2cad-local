// SPDX-License-Identifier: AGPL-3.0-only
// Settings, kept in config/settings.json beside the workspace (gitignored),
// readable by this user alone. API keys are kept encrypted by the system's
// secure store when the desktop app hands one in (the vault, below), and as
// they are only when the service runs on its own, which Settings says. A key
// is never sent back to the browser: the UI sees whether one is set, where it
// is kept, and its last four characters; and never to an address that would
// carry it unencrypted (keyAddressRefused).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { SETTINGS_FILE } from './config.js'
import { PROVIDERS, isLocalUrl } from './providers.js'
import { writeFileAtomic } from './atomic.js'
import { LANGUAGES } from '../public/i18n.js'
import { SIZES } from '../public/lengths.js'
import { DEFAULT_STYLE, styleName } from '../public/navstyles.js'
import { keptToolKeys } from '../public/toolkeys.js'
import { keptCalibrations } from './calibration.js'
import { keptLastFor, keptPresets } from './cloud/cleanpresets.js'
import { KINDS as PRINTER_KINDS, MAX_PRINTERS, cleanAddress, keptPrinters, newPrinterId } from './printers.js'
import { addonDefaults, scannerChoices, scannerDefaults } from './capture/addons.js'
import { COMPUTE } from './capture/compute.js'

/** A job's model turns: at most 70, which bounds what one part can cost. */
export const MAX_STEPS = 70
export function clampSteps(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 5), MAX_STEPS) : MAX_STEPS
}

/** The window's levels of detail (public/app/level.js): simple, or engineer with every tool. */
export const UI_LEVELS = ['simple', 'engineer']
/** The parts' list: a row a part, or a grid of their pictures (STUDIO.md W56). */
export const UI_LISTS = ['rows', 'pictures']

export const DEFAULTS = {
  /** The model that drives the reverse engineering. */
  llm: { provider: 'openrouter', model: '', vision: true, maxSteps: 70, maxCostUsd: 5, maxMonthUsd: 0, maxRunMTokens: 0, effort: 'high', maxOutputTokens: 16000, contextTokens: null, device: 'auto' },
  /** What a model costs, US dollars per million tokens read and written, where its provider does not say (PLAN
   *  COST-1): [{ provider, model, input, output }]. With it the spend limits apply to that model too (llm.js). */
  prices: [],
  /** An optional second model that reviews the result and suggests fixes. */
  reviewer: { enabled: false, provider: 'openrouter', model: '', vision: true },
  /** A second model that carries on when the first fails for good: down, rate-limited, refusing, its key or name
   *  refused (agent.js, AUDIT F6). Never the built-in runner. cloudOk: one in the cloud may take over from a model on
   *  this computer, sending the part away (llm.js fallbackFor); off, it is not used then. */
  fallback: { enabled: false, provider: 'openrouter', model: '', vision: true, cloudOk: false },
  /** Per provider: { apiKey, baseUrl }. */
  keys: {},
  pipeline: {
    useLlm: true,
    /** The AI model's help in a cleanup (CLEANUP.md phase 4): its proposals, pictures of the scan sent to it. Off: none. */
    cleanAi: true,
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
    /** The STEP, STL and 3MF named by this pattern (pipeline.js outputBase): {name} the part, {date} the day it was
     *  added, {id} the job, {preset} the preset it came with. */
    fileNames: '{name}',
    /** An STL in inches beside the one in millimetres (pipeline.js stlInches), for a program that reads an STL as inches. */
    exportStlInches: false,
    /** The STEP's application protocol: AP214, which everything reads, or AP242, which newer CAD systems ask for (exportnames.js stepSchema). */
    stepSchema: 'AP214',
    /** The K-factor a bent sheet's flat pattern is laid out with (flatpattern.js); null: DIN 6935's, by each bend's radius. */
    kFactor: null,
    /** New scans ticked for the person's own AI agent (external.js) in New scan, More details; each scan can say otherwise. */
    ownAgent: false,
    /** The AI model starts from the built-in route's part, built first at no cost, rather than from an empty tree (pipeline.js seedFromRoute). */
    seedFromRoute: false,
    /** What the parts are for (ROADMAP C1), asked by the drop and remembered: cad (a STEP and the scripts to edit it), print (a 3MF first),
     *  inspect (checked against the CAD part dropped with the scan, inspect.js), sheet (the outline to cut, sections.js cutterDxf). */
    purpose: 'cad',
    /** A scan dropped on the window is shown as its file has it, and waits for the person to start it (look.js): what it is for, its
     *  units, a box to keep and what to leave out set first. Off: it runs as soon as it is in. The inbox, the command line and an
     *  agent's scans always run at once. */
    lookFirst: true,
  },
  engine: {
    showWindow: false,
    browserPath: '',
    /** What the engine's page draws with (GPU.md GP5, browser.js graphicsChoice): auto (the card, software where it
     *  fails), card (never moved to software by the app) or software. The desktop app takes a change at its next start. */
    graphics: 'auto',
    consent: false, // the person accepted that the agent's reads go to the chosen model
    token: '',
  },
  /** results: a folder each part the inbox made is copied to as it finishes, <results>/<scan name>/; '' for none (service.js). */
  inbox: { enabled: true, folder: '', results: '' },
  /** The watched folder (watched.js, CLEANUP.md K77): each scan that lands in folder cleaned and meshed with the cleanup
   *  preset named ('' for cleaning.preset, else Standard), its files only read. Off until switched on. results: a folder
   *  each cleanup is copied to as it finishes, as the inbox's are; '' for none. */
  watched: { enabled: false, folder: '', preset: '', results: '' },
  /** Add-ons, each off until switched on in Settings › Add-ons; while off, nothing of it is shown or run. One for each
   *  brand of scanner (capture/addons.js BRANDS): { revopoint: false, … }. */
  addons: addonDefaults(),
  /** Each scanner brand's program's projects (capture/bridge.js, CAPTURE.md Y11), with its add-on on: watch, on unless
   *  switched off; folder, '' for where its program keeps them (Revo Scan: %APPDATA%/Revopoint/RevoScan6/Projects).
   *  Only ever read. go: a scan waited for with "Scan with …" (Y12) shown to take ('offer') or taken straight in. */
  scanners: scannerDefaults(),
  /** What the scanner add-ons' fusion runs on (capture/compute.js, CAPTURE.md Y55): auto, the graphics card where an
   *  NVIDIA one can be used and the processor where not; gpu, the card or nothing; cpu, never the card. */
  capture: { compute: 'auto' },
  /** Details saved under a name (AUDIT F4), picked for the next scan, or by the inbox (a subfolder of the preset's
   *  name, or a details file naming it): [{ name, material, process, tolerance, description }] (presets.js). */
  presets: [],
  /** Cleaning a scan (CLEANUP.md K38, cloud/cleanpresets.js): preset, the cleanup preset a scan dropped for cleaning is
   *  cleaned with unattended ('' for by hand, step by step; a built-in id or one of yours); presets, your own; lastFor,
   *  the preset last used with each scanner, offered for it again: [{ scanner, preset }]; beforeRuns, a scan for CAD
   *  cleaned first (cloud/beforerun.js: the base, doubled layers and a cloud's specks taken away; a raw capture whole,
   *  cloud/wholeclean.js). */
  cleaning: { preset: '', presets: [], lastFor: [], beforeRuns: false },
  /** Scanner calibrations (calibration.js), each read off a scan of the printed calibration part, and the one new scans
   *  take unless they say otherwise (its id, '' for none). */
  calibration: { use: '', list: [] },
  /** Printers on the person's network (printers.js): [{ id, kind, name, address, slicer, machine, process, filament, plate, cert }],
   *  set by savePrinter alone; a printer's key is among the keys, as printer-<id>. */
  printers: [],
  /** Old parts' working files moved to the trash (jobs.js cleanJobs), once a day: off unless switched on. After `days` days,
   *  each kind switched on goes; the outputs, job.json and the log always stay. readings: the 3D view's deviation colours; versions: a part's earlier versions; inputs: the scans as given. */
  cleanup: { enabled: false, days: 30, transcripts: true, pictures: true, checkpoints: true, readings: false, versions: false, inputs: false },
  /** The AI model's setup (setup.html, run by the installer or on first start): done, and what was chosen. */
  setup: { done: false, choice: null, at: null },
  /** The app's language: auto (this computer's, else English) or one of public/i18n.js LANGUAGES.
   *  The 3D view's mouse and keys as a CAD program has them (public/navstyles.js MOUSE_STYLES): Fusion unless chosen.
   *  sizes: the unit lengths are shown and typed in, mm or in (public/lengths.js); all that is kept is in mm.
   *  flatView: the 3D views drawn without perspective (public/flatview.js), in Engineer and in Studio.
   *  The level of detail the window shows: simple (the default: the part, its files, asking for a change) or engineer (every tool).
   *  toolKeys: the keys the person gave Studio's tools (public/toolkeys.js).
   *  tour: the first look round (public/app/tour.js) seen, for each path: Scan to CAD, Clean a scan.
   *  The sketch editor (public/sketchscan.js): what it shows under the sketch, the scan's cut or the scan itself; of the
   *  scan, what lies within so many millimetres of the sheet (0: all of it), and how strongly, in percent. */
  ui: { language: 'auto', sizes: 'mm', mouseStyle: DEFAULT_STYLE, toolKeys: {}, flatView: false, level: 'simple', list: 'rows', onClose: 'ask', sketchShow: 'cut', sketchWithin: 0, sketchStrength: 60, tour: { cad: false, clean: false } },
  /** What the AI model reads (AUDIT F9): hideNames, the part's and its files' names kept out of what is sent — the part
   *  called "part", its scans "part.stl" and the like (agent.js nameHider). A job can say otherwise. */
  privacy: { hideNames: false },
  /** The reports under the client's name (AUDIT F13): the company on the inspection PDF and the report, and its logo,
   *  a file in the config folder (Settings.setLogo) named here; only setLogo and clearLogo set it. */
  report: { company: '', logo: '' },
  /** Updates in the desktop app (AUDIT F1, desktop/updates.cjs): check the signed feed at start and once a day, or not
   *  at all; feed: the manifest's address, '' for the one built into the app (desktop/update-keys.json);
   *  channel: stable, or beta to take pre-release versions too (PLAN PRO-4). */
  updates: { check: true, feed: '', channel: 'stable' },
}

/** Names a patch may not set: they reach past the settings into the object's own make (AUDIT S12). */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function deepMerge(base, over) {
  if (over === undefined) return structuredClone(base)
  if (base === null || typeof base !== 'object' || Array.isArray(base)) return over
  const out = structuredClone(base)
  for (const [k, v] of Object.entries(over ?? {})) {
    if (UNSAFE_KEYS.has(k)) continue
    out[k] = Object.hasOwn(base, k) ? deepMerge(base[k], v) : v
  }
  return out
}

/**
 * The keys as read from the file: an object of objects, their parts text. An entry that is anything else (`null`, a
 * bare word) is left out rather than stopping the start (PLAN SEC-6).
 */
function keptKeys(keys) {
  const out = {}
  if (keys === null || typeof keys !== 'object' || Array.isArray(keys)) return out
  for (const [id, k] of Object.entries(keys)) {
    if (UNSAFE_KEYS.has(id) || k === null || typeof k !== 'object' || Array.isArray(k)) continue
    out[id] = { ...k }
    for (const part of ['apiKey', 'apiKeyEnc', 'baseUrl']) if (part in k && typeof k[part] !== 'string') delete out[id][part]
  }
  return out
}

/** The bounds of the settings that are counts or sizes; one outside them goes back to its default. */
const RANGES = {
  'llm.maxOutputTokens': [256, 1_000_000],
  'llm.contextTokens': [1024, 10_000_000],
  'pipeline.maxTriangles': [20_000, 50_000_000],
  'pipeline.fillHolesUnderMm': [0, 1000],
  'pipeline.defaultTolerance': [0.001, 100],
  'pipeline.kFactor': [0.1, 0.5],
  'cleanup.days': [1, 3650],
  'llm.maxMonthUsd': [0, 100_000],
  // Millions of tokens a run may read and write together, whatever they cost; 0 for none (agent.js).
  'llm.maxRunMTokens': [0, 1000],
  'presets[].tolerance': [0.001, 100],
  'ui.sketchWithin': [0, 10_000],
  'ui.sketchStrength': [5, 100],
}
/** The settings that are one of a few words. */
const CHOICES = {
  'llm.effort': ['low', 'medium', 'high', 'xhigh', 'max'],
  'llm.provider': Object.keys(PROVIDERS),
  'reviewer.provider': Object.keys(PROVIDERS),
  'fallback.provider': Object.keys(PROVIDERS).filter((p) => p !== 'local'),
  // Closing the desktop app's window while the inbox is on (PLAN UX-8): ask, keep running in the tray, or quit.
  'ui.onClose': ['ask', 'tray', 'quit'],
  'ui.sketchShow': ['cut', 'scan'],
  'pipeline.purpose': ['cad', 'print', 'inspect', 'sheet', 'clean'],
  'pipeline.stepSchema': ['AP214', 'AP242'],
  'engine.graphics': ['auto', 'card', 'software'],
  'updates.channel': ['stable', 'beta'],
  // A scan waited for with "Scan with …" (capture/bridge.js, CAPTURE.md Y12): shown, or taken straight in.
  ...scannerChoices(),
  'capture.compute': COMPUTE,
}
/** The settings that are text of a set form, or a set length at most. */
const PATTERNS = {
  'report.logo': /^(report-logo\.(png|jpg|webp))?$/,
  // https, or http on this computer alone (a test feed), as desktop/updates.cjs feedAllowed takes it.
  'updates.feed': /^(https:\/\/[^\s@]+|http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/[^\s@]*)?$/,
}
const LENGTHS = {
  'report.company': 120,
  'cleaning.preset': 60,
  'watched.preset': 60,
  'updates.feed': 500,
}

/** A preset as held: its fields' types and lengths, its tolerance in range (presets.js PRESET_FIELDS). */
const PRESET = { name: '', material: '', process: '', tolerance: null, description: '' }
const PRESET_LENGTHS = { name: 60, material: 80, process: 80, description: 4000 }
export const MAX_PRESETS = 50
/** The settings that are lists, each held item by item: a preset without a name, or named twice, is dropped. */
const LISTS = {
  // A price per provider and model: dollars per million tokens, 0 to 10 000; the last given for a model wins.
  prices: (v) => {
    const out = new Map()
    for (const item of Array.isArray(v) ? v : []) {
      if (item === null || typeof item !== 'object' || !PROVIDERS[item.provider] || PROVIDERS[item.provider].local) continue
      const model = typeof item.model === 'string' ? item.model.replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 200) : ''
      const input = Number(item.input)
      const output = Number(item.output)
      if (!(input >= 0 && input <= 10_000 && output >= 0 && output <= 10_000)) continue
      out.set(`${item.provider}|${model}`, { provider: item.provider, model, input, output })
    }
    return [...out.values()].slice(-100)
  },
  'calibration.list': keptCalibrations,
  'cleaning.presets': keptPresets,
  'cleaning.lastFor': keptLastFor,
  printers: keptPrinters,
  presets: (v) => {
    const seen = new Set()
    const out = []
    for (const item of Array.isArray(v) ? v : []) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
      const p = checkValues(Object.fromEntries(Object.keys(PRESET).map((f) => [f, item[f] ?? PRESET[f]])), PRESET, 'presets[]')
      for (const [f, n] of Object.entries(PRESET_LENGTHS)) p[f] = p[f].replace(f === 'description' ? /[\u0000-\u0008\u000b-\u001f\u007f]+/g : /[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n)
      if (!p.name || seen.has(p.name.toLowerCase()) || out.length >= MAX_PRESETS) continue
      seen.add(p.name.toLowerCase())
      out.push(p)
    }
    return out
  },
}
/** The settings that are text of a form: held to it, else the default. */
const TEXTS = {
  // A naming pattern: text with no folder in it, 120 characters at most; empty, the part's name.
  'pipeline.fileNames': (v, def) => (typeof v === 'string' && v.trim() && !/[\\/\u0000-\u001f]/.test(v) ? v.trim().slice(0, 120) : def),
}

/**
 * Every setting the defaults have, held to its default's type — a number a
 * finite number, a switch true or false, a folder text — and to its range or
 * its choices; anything else back to the default (AUDIT A18). Saved from the
 * page or read from the file at start: `maxTriangles: "lots"` or a folder
 * that is a number would otherwise be kept, and could stop the next start.
 * Keys are held by update itself; what the defaults do not name is left.
 */
export function checkValues(data, defaults = DEFAULTS, at = '') {
  for (const [k, def] of Object.entries(defaults)) {
    if (k === 'keys' && !at) continue
    const key = at ? `${at}.${k}` : k
    const v = data[k]
    // A list of a kind (the presets): each item held as one object is, the list to its length.
    if (LISTS[key]) {
      data[k] = LISTS[key](v)
      continue
    }
    if (TEXTS[key]) {
      data[k] = TEXTS[key](v, def)
      continue
    }
    if (def !== null && typeof def === 'object' && !Array.isArray(def)) {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) data[k] = structuredClone(def)
      else checkValues(v, def, key)
      continue
    }
    const range = RANGES[key]
    if (def === null) {
      // Not set, or a number (a tolerance, a context) or a text (a choice made at setup).
      if (v !== null && !(typeof v === 'number' && Number.isFinite(v)) && !(typeof v === 'string' && !range)) data[k] = null
    } else if (typeof v !== typeof def || (typeof def === 'number' && !Number.isFinite(v))) data[k] = def
    if (range && typeof data[k] === 'number' && (data[k] < range[0] || data[k] > range[1])) data[k] = def
    if (CHOICES[key] && !CHOICES[key].includes(data[k])) data[k] = def
    if (PATTERNS[key] && !PATTERNS[key].test(data[k])) data[k] = def
    if (LENGTHS[key] && typeof data[k] === 'string') data[k] = data[k].replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, LENGTHS[key])
  }
  // The calibration new scans take is one there is.
  if (at === 'calibration' && !data.list.some((c) => c.id === data.use)) data.use = ''
  return data
}

/** A logo for the reports (AUDIT F13): PNG, JPEG or WebP, read by its first bytes, never its name; 512 KB at most. */
export const LOGO_MAX_BYTES = 512 * 1024
const LOGO_KINDS = [
  { ext: 'png', mime: 'image/png', is: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', mime: 'image/jpeg', is: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'webp', mime: 'image/webp', is: (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
]

/** What kind of logo these bytes are ({ ext, mime }), or why they are refused (an Error with code 'logo'). */
export function logoKind(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? [])
  const refuse = (msg) => Object.assign(new Error(msg), { code: 'logo' })
  if (!b.length) throw refuse('The logo file is empty.')
  if (b.length > LOGO_MAX_BYTES) throw refuse(`The logo is ${Math.ceil(b.length / 1024)} KB: ${LOGO_MAX_BYTES / 1024} KB at most. Save it smaller (a few hundred pixels wide is plenty).`)
  const kind = LOGO_KINDS.find((k) => k.is(b))
  if (!kind) throw refuse('The logo must be a PNG, JPEG or WebP picture.')
  return { ext: kind.ext, mime: kind.mime }
}

/**
 * The company and logo the reports carry (inspection.js, report.js), read from the settings as saved:
 * { company, logo: { mime, data } | null }, or null when neither is set. A logo file gone or no longer
 * a picture is left out, never a reason for the report to fail.
 */
export function reportBrand(file = SETTINGS_FILE) {
  let report
  try {
    report = checkValues(deepMerge(DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8')))).report
  } catch {
    return null
  }
  let logo = null
  if (report.logo) {
    try {
      const data = fs.readFileSync(path.join(path.dirname(file), report.logo))
      logo = { mime: logoKind(data).mime, data: data.toString('base64') }
    } catch {
      logo = null
    }
  }
  return report.company || logo ? { company: report.company, logo } : null
}

/**
 * Why a provider's key may not go to this address, or null when it may: never
 * as plain text over the network — http:// is for this computer only, where a
 * model runs locally (AUDIT S9).
 */
export function keyAddressRefused(provider, baseUrl) {
  if (!baseUrl) return null
  let u
  try {
    u = new URL(baseUrl)
  } catch {
    return `"${baseUrl}" is not an address.`
  }
  if (u.protocol === 'https:') return null
  if (u.protocol === 'http:' && isLocalUrl(baseUrl)) return null
  return `${PROVIDERS[provider]?.label ?? provider}'s key would be sent unencrypted to ${u.host}: give an https:// address, or one on this computer.`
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
    this.data.ui.toolKeys = keptToolKeys(this.data.ui.toolKeys)
    // The engine's token: one for this launch, in memory alone (PLAN SEC-6). One kept on disk by an earlier version is
    // taken off it; a file not there yet is written.
    const kept = Boolean(this.data.engine.token)
    this.data.engine.token = crypto.randomBytes(18).toString('base64url')
    if (kept || !fs.existsSync(this.file)) this.save()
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
      const merged = checkValues(deepMerge(DEFAULTS, data))
      merged.keys = keptKeys(data.keys)
      return merged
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
    delete d.engine.token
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
    return this.#envKeyHere(provider) ? 'env' : 'none'
  }

  /** The key in the environment, for the provider's own address alone: never to an address set in its place (PLAN SEC-2). */
  #envKeyHere(provider) {
    const own = PROVIDERS[provider]?.baseUrl
    return own && this.baseUrlFor(provider) === own ? envKey(provider) : ''
  }

  /** Written for this user alone, the folder too: keys may be in it as text (AUDIT S6). Windows keeps a profile's folders to its user already. */
  save() {
    const dir = path.dirname(this.file)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(dir, 0o700)
      } catch {
        /* a folder not ours to change: the file is still 0600 */
      }
    }
    writeFileAtomic(this.file, JSON.stringify(this.#onDisk(), null, 2), { mode: 0o600 })
    this.onSaved?.()
  }

  get() {
    return this.data
  }

  /**
   * The price you gave for a model ({ input, output }, dollars per million tokens), or null: by provider and model, the
   * provider's default model standing in for none named (PLAN COST-1).
   */
  priceFor(provider, model) {
    const id = model || PROVIDERS[provider]?.defaultModel || ''
    const p = (this.data.prices ?? []).find((x) => x.provider === provider && x.model === id)
    return p ? { input: p.input, output: p.output } : null
  }

  keyFor(provider) {
    return this.data.keys[provider]?.apiKey || this.#envKeyHere(provider) || ''
  }

  baseUrlFor(provider) {
    return this.data.keys[provider]?.baseUrl || PROVIDERS[provider]?.baseUrl || ''
  }

  /** A patch from the UI. A key given as "" or left out is kept; null removes it. */
  update(patch) {
    const p = structuredClone(patch ?? {})
    this.keyDropped = null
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
        // A key goes only to the address it was saved for (PLAN SEC-2): the address changed and no key given with
        // it, the saved key is dropped, and the page asks for one for the new address.
        const was = cur.baseUrl || PROVIDERS[prov].baseUrl || ''
        const now = next.baseUrl || PROVIDERS[prov].baseUrl || ''
        const givenKey = typeof v?.apiKey === 'string' && v.apiKey.trim()
        if (was !== now && !givenKey && (next.apiKey || next.apiKeyEnc || next.locked)) {
          delete next.apiKey
          delete next.apiKeyEnc
          delete next.locked
          this.keyDropped = { provider: prov, address: now }
        }
        // A key never follows an address it would travel to in the clear (AUDIT S9).
        // A key from the environment goes to the provider's own address alone (#envKeyHere), which is https.
        const keyed = next.apiKey || next.apiKeyEnc || next.locked
        const refused = keyed ? keyAddressRefused(prov, next.baseUrl ?? PROVIDERS[prov].baseUrl) : null
        if (refused) throw new Error(refused)
        this.data.keys[prov] = next
      }
      delete p.keys
    }
    if (p.engine) delete p.engine.token
    // A printer is saved by its own call (savePrinter), its address with its key.
    delete p.printers
    // The logo is set by its own call (setLogo), checked; never by naming a file.
    if (p.report && typeof p.report === 'object') delete p.report.logo
    this.data = checkValues(deepMerge(this.data, p))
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
    this.data.ui.toolKeys = keptToolKeys(this.data.ui.toolKeys)
    this.data.ui.flatView = this.data.ui.flatView === true
    if (!SIZES.includes(this.data.ui.sizes)) this.data.ui.sizes = 'mm'
    if (!UI_LEVELS.includes(this.data.ui.level)) this.data.ui.level = 'simple'
    if (!UI_LISTS.includes(this.data.ui.list)) this.data.ui.list = 'rows'
    this.save()
    // keyDropped: this save changed a keyed provider's address without a key for it, so the key was dropped.
    return { ...this.publicView(), keyDropped: this.keyDropped }
  }

  /**
   * Settings back to how the app came (PLAN UX-9), but for what the person set up and would have to do again: the
   * keys and their addresses, the AI model chosen and where it runs, whether one is used, the engine's consent, the
   * inbox, the watched folder, the add-ons and each scanner program's projects folder, the presets, the scanner calibrations, the report's name and logo, the language, the unit and level, and the setup. Returns the public view.
   */
  reset() {
    const d = this.data
    const kept = {
      keys: d.keys,
      llm: { provider: d.llm.provider, model: d.llm.model, contextTokens: d.llm.contextTokens, device: d.llm.device },
      pipeline: { useLlm: d.pipeline.useLlm, ownAgent: d.pipeline.ownAgent },
      engine: { consent: d.engine.consent, token: d.engine.token },
      inbox: d.inbox,
      watched: d.watched,
      addons: d.addons,
      scanners: d.scanners,
      presets: d.presets,
      cleaning: d.cleaning,
      calibration: d.calibration,
      printers: d.printers,
      report: d.report,
      setup: d.setup,
      ui: { language: d.ui.language, sizes: d.ui.sizes, level: d.ui.level, list: d.ui.list, tour: d.ui.tour },
    }
    this.data = checkValues(deepMerge(DEFAULTS, structuredClone(kept)))
    this.save()
    return this.publicView()
  }

  /**
   * A printer added, or changed (by its id): its address checked (printers.js), its key kept as the others are. A key left
   * out stays; null removes it; one whose printer's address or kind changed goes, as a key is for one address alone.
   */
  savePrinter(given) {
    const g = given ?? {}
    const was = g.id ? this.data.printers.find((x) => x.id === g.id) : null
    if (g.id && !was) throw Object.assign(new Error('There is no such printer.'), { status: 404 })
    if (!was && this.data.printers.length >= MAX_PRINTERS) throw new Error(`At most ${MAX_PRINTERS} printers.`)
    const kind = g.kind ?? was?.kind
    if (!PRINTER_KINDS[kind]) throw new Error('Say what kind of printer it is.')
    const address = cleanAddress(kind, g.address ?? was?.address)
    const moved = !was || was.address !== address || was.kind !== kind
    const id = was?.id ?? newPrinterId()
    const [next] = keptPrinters([{ ...was, ...g, id, kind, address, cert: moved ? '' : was.cert }])
    if (!next) throw new Error('Give the printer a name.')
    const key = `printer-${id}`
    const k = typeof g.key === 'string' ? g.key.trim() : ''
    if (k) this.data.keys[key] = { apiKey: k }
    else if (moved || g.key === null) delete this.data.keys[key]
    this.data.printers = was ? this.data.printers.map((x) => (x.id === id ? next : x)) : [...this.data.printers, next]
    this.save()
    return next
  }

  /** The certificate a printer was last seen with: kept, so another is refused. */
  keepPrinterCert(id, cert) {
    const p = this.data.printers.find((x) => x.id === id)
    if (!p || !cert || p.cert === cert) return
    p.cert = cert
    this.save()
  }

  removePrinter(id) {
    this.data.printers = this.data.printers.filter((x) => x.id !== id)
    delete this.data.keys[`printer-${id}`]
    this.save()
  }

  /** A printer as kept, or null. */
  printer(id) {
    return this.data.printers.find((x) => x.id === id) ?? null
  }

  /** The reports' logo saved in the config folder, checked first (logoKind); the one before replaced. Returns the public view. */
  setLogo(bytes) {
    const { ext } = logoKind(bytes)
    const dir = path.dirname(this.file)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const name = `report-logo.${ext}`
    writeFileAtomic(path.join(dir, name), Buffer.from(bytes))
    for (const k of LOGO_KINDS) if (k.ext !== ext) fs.rmSync(path.join(dir, `report-logo.${k.ext}`), { force: true })
    this.data.report.logo = name
    this.save()
    return this.publicView()
  }

  /** The reports' logo removed. */
  clearLogo() {
    const dir = path.dirname(this.file)
    for (const k of LOGO_KINDS) fs.rmSync(path.join(dir, `report-logo.${k.ext}`), { force: true })
    this.data.report.logo = ''
    this.save()
    return this.publicView()
  }

  /** The logo's file and type, or null. */
  logo() {
    if (!this.data.report.logo) return null
    try {
      const data = fs.readFileSync(path.join(path.dirname(this.file), this.data.report.logo))
      return { data, mime: logoKind(data).mime }
    } catch {
      return null
    }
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
        // A keyed provider sent somewhere other than its own address: said in Settings (AUDIT S9).
        addressNotOwn: Boolean(k) && Boolean(PROVIDERS[id].baseUrl) && this.baseUrlFor(id) !== PROVIDERS[id].baseUrl,
      }
    }
    d.keys = keys
    d.printers = this.data.printers.map(({ cert, ...p }) => ({ ...p, tested: Boolean(cert), hasKey: Boolean(this.data.keys[`printer-${p.id}`]?.apiKey), keyLocked: Boolean(this.data.keys[`printer-${p.id}`]?.locked) }))
    d.vault = this.vault?.kind ?? null
    // Settings found damaged at this start: moved aside, the defaults in their place (#load).
    d.damaged = this.damaged ? { file: this.damaged.file, at: this.damaged.at } : null
    return d
  }
}

/** Each provider's key as an environment variable: read when Settings has none, and scrubbed from a diagnostics bundle (diagnostics.js). */
export const ENV_KEYS = {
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
