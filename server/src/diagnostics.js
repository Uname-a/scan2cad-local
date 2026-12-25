// SPDX-License-Identifier: AGPL-3.0-only
// A diagnostics bundle (AUDIT F8, L12): one zip a client can send for support.
// It holds a job's record, log, agent transcript and pictures, the app's logs
// (scan2cad.log and the one rotated before it), the versions, the hardware
// and the settings — and no API key, encrypted key,
// token or secret of any kind. The settings go in as publicView has them, less
// even the keys' last four characters; then every text in the bundle, the logs
// and the transcript too, is scrubbed of what looks like a key or a token: the
// keys and tokens this app knows by value, and the shapes of the providers'
// keys, Bearer and Authorization headers, x-scan2cad-token, ?t= and ?key= in
// addresses. MANIFEST.json says what is in it and how much was scrubbed of
// each kind, never the values. The part's own files (STEP, STL, the scans) are
// listed by name and size, not included: they are the client's design.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zipFiles } from './zip.js'
import { ENV_KEYS } from './settings.js'
import { ROOT } from './config.js'

/** At most this much of each text file: its end, where a failure is. */
const MAX_TEXT_BYTES = 16 * 1024 ** 2
const MAX_APP_LOG_BYTES = 4 * 1024 ** 2
const PICTURE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
/** A secret known by value shorter than this is not looked for: it would match ordinary words. */
const MIN_SECRET = 8

const MARK = (kind) => `[scrubbed:${kind}]`

/** Names whose value is a secret, as a JSON field, an option or a header: apiKey, apiKeyEnc, token, engineToken, clientSecret, password… */
const SECRET_NAME = String.raw`(?:[\w-]*?(?:token|secret|password|passwd)|[\w-]*?api[_-]?key(?:enc)?|x-goog-api-key)`
const Q = String.raw`(?:\\*["'])?` // a quote, maybe escaped (JSON inside JSON)

/**
 * The shapes looked for, in order: [kind, regex, replace]. Headers and fields
 * first (they keep their name and lose their value), then the bare key shapes.
 */
const PATTERNS = [
  ['authorization header', new RegExp(String.raw`(authorization${Q}\s*[:=]\s*${Q})(?:(?:bearer|basic|token)\s+)?[^\s"'\\,;}]+`, 'gi'), (m, name) => `${name}${MARK('authorization')}`],
  ['service token header', new RegExp(String.raw`(x-scan2cad-token${Q}\s*[:=]\s*${Q})[^\s"'\\,;}]+`, 'gi'), (m, name) => `${name}${MARK('token')}`],
  ['token cookie', /(s2c_token_\d+=)[^\s;"'\\,]+/gi, (m, name) => `${name}${MARK('token')}`],
  ['address token', /([?&#](?:t|token|key|api_key|apikey|access_token|auth)=)[^&#\s"'\\]+/gi, (m, name) => `${name}${MARK('token')}`],
  ['bearer token', /\b(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, (m, name) => `${name}${MARK('token')}`],
  ['secret field', new RegExp(String.raw`(?<![\w-])(${SECRET_NAME}${Q}\s*[:=]\s*${Q})([^\s"'\\,;}&]{8,})`, 'gi'), (m, name) => `${name}${MARK('secret')}`],
  ['anthropic key', /\bsk-ant-[A-Za-z0-9_-]{10,}/g, () => MARK('anthropic-key')],
  ['openrouter key', /\bsk-or-[A-Za-z0-9_-]{10,}/g, () => MARK('openrouter-key')],
  ['openai key', /\bsk-[A-Za-z0-9_-]{16,}/g, () => MARK('openai-key')],
  ['google key', /\bAIza[0-9A-Za-z_-]{30,}/g, () => MARK('google-key')],
  ['xai key', /\bxai-[A-Za-z0-9]{20,}/g, () => MARK('xai-key')],
  ['groq key', /\bgsk_[A-Za-z0-9]{20,}/g, () => MARK('groq-key')],
]

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A scrubber: scrub(text) takes out every secret in `secrets` (known by value)
 * and every shape in PATTERNS; counts says how many of each kind were taken
 * out, over every text it scrubbed. `home` (this user's folder) becomes ~.
 */
export function makeScrubber({ secrets = [], home = os.homedir() } = {}) {
  const known = [...new Set(secrets.filter((s) => typeof s === 'string' && s.trim().length >= MIN_SECRET).map((s) => s.trim()))].sort((a, b) => b.length - a.length)
  // A known secret as it is, and as JSON or a URL would have written it.
  const forms = [...new Set(known.flatMap((s) => [s, JSON.stringify(s).slice(1, -1), encodeURIComponent(s)]))].sort((a, b) => b.length - a.length)
  const knownRe = forms.length ? new RegExp(forms.map(escapeRe).join('|'), 'g') : null
  const homes = home && home.length > 3 ? [...new Set([home, home.replace(/\\/g, '\\\\'), home.replace(/\\/g, '/')])].sort((a, b) => b.length - a.length) : []
  const homeRe = homes.length ? new RegExp(`(?:${homes.map(escapeRe).join('|')})(?![\\w.-])`, process.platform === 'win32' ? 'gi' : 'g') : null
  const counts = {}
  const add = (kind, n) => {
    if (n) counts[kind] = (counts[kind] ?? 0) + n
  }
  return {
    counts,
    /** text → { text, n } with n the secrets taken out of this text. */
    scrub(text) {
      let out = String(text)
      let n = 0
      if (knownRe) {
        out = out.replace(knownRe, () => {
          n++
          add('known key or token', 1)
          return MARK('secret')
        })
      }
      for (const [kind, re, replace] of PATTERNS) {
        out = out.replace(re, (...m) => {
          // A value already scrubbed (a known secret inside a header) is not counted twice.
          if (m[0].endsWith(']') && m[0].includes('[scrubbed:')) return m[0]
          n++
          add(kind, 1)
          return replace(...m)
        })
      }
      if (homeRe) out = out.replace(homeRe, '~')
      return { text: out, n }
    },
  }
}

/**
 * The settings with no key, token or secret: publicView (a Settings), or the
 * file as it is on disk (the command line, with the app not running), keys
 * cut to whether one is set and where it is kept. `removed` counts what was taken.
 */
export function safeSettings(settings) {
  let removed = 0
  const isStore = typeof settings?.publicView === 'function'
  const view = isStore ? settings.publicView() : structuredClone(settings ?? {})
  if (isStore) {
    // What publicView itself leaves out is counted too: the engine's token, each key kept, and each key's last four.
    const data = settings.get()
    if (data.engine?.token) removed++
    for (const k of Object.values(data.keys ?? {})) if (k?.apiKey || k?.apiKeyEnc) removed++
    for (const k of Object.values(view.keys ?? {})) if (k?.last4) removed++
  }
  const keys = {}
  for (const [id, k] of Object.entries(view.keys ?? {})) {
    if (k === null || typeof k !== 'object') continue
    const raw = Boolean(k.apiKey || k.apiKeyEnc)
    if (k.apiKey) removed++
    if (k.apiKeyEnc) removed++
    keys[id] = {
      hasKey: Boolean(k.hasKey ?? raw),
      storage: k.storage ?? (k.apiKeyEnc ? 'system' : k.apiKey ? 'plain' : 'none'),
      ...(k.fromEnv !== undefined ? { fromEnv: k.fromEnv } : {}),
      ...(k.baseUrl ? { baseUrl: k.baseUrl } : {}),
      ...(k.addressNotOwn !== undefined ? { addressNotOwn: k.addressNotOwn } : {}),
    }
  }
  view.keys = keys
  // Anything else named like a secret, anywhere, goes (engine.token among them).
  const strip = (o) => {
    if (o === null || typeof o !== 'object') return
    for (const name of Object.keys(o)) {
      if (name !== 'keys' && /(token|secret|password|passwd|api[_-]?key(enc)?)$/i.test(name) && typeof o[name] !== 'boolean' && o[name] !== null) {
        delete o[name]
        removed++
      } else strip(o[name])
    }
  }
  strip(view)
  return { settings: view, removed }
}

/** Every key a Settings knows (decrypted) and every key in the environment: scrubbed by value. */
export function knownSecrets({ settings = null, rawSettings = null, extra = [], env = process.env } = {}) {
  const out = [...extra]
  for (const name of Object.values(ENV_KEYS)) if (env[name]) out.push(env[name])
  for (const name of ['SCANLOCAL_API_TOKEN']) if (env[name]) out.push(env[name])
  const data = settings?.get?.() ?? rawSettings
  for (const k of Object.values(data?.keys ?? {})) {
    if (k?.apiKey) out.push(k.apiKey)
    if (k?.apiKeyEnc) out.push(k.apiKeyEnc)
  }
  if (data?.engine?.token) out.push(data.engine.token)
  if (typeof settings?.keyFor === 'function') for (const id of Object.keys(data?.keys ?? {})) out.push(settings.keyFor(id))
  return out
}

/** A file's text, its last `max` bytes when longer; null when it is not there. */
export function readTail(file, max) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const len = Math.min(size, max)
    const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, size - len)
    let text = buf.toString('utf8')
    // Cut at a line, so the first line kept is whole.
    if (size > max) text = text.slice(text.indexOf('\n') + 1)
    return { text, truncated: size > max, size }
  } catch {
    return null
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

function listFiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => ({ name: d.name, bytes: fs.statSync(path.join(dir, d.name)).size }))
  } catch {
    return []
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The app's version, the engine's pin and what runs it: Electron, Node, the system. */
export function versions({ root = null, engine = null } = {}) {
  const serverPkg = readJson(new URL('../package.json', import.meta.url))
  const pin = root ? readJson(path.join(root, 'engine.json')) : null
  return {
    app: serverPkg?.version ?? null,
    // graphics: what the page draws with and the contexts it lost (GPU.md GP4); the setting is in the bundle's settings.
    engine: { pin: pin?.commit ?? null, repository: pin?.repository ?? null, running: engine?.version ?? null, connected: engine?.connected ?? null, inUse: engine?.inUse ?? null, graphics: engine?.graphics ?? null },
    electron: process.versions.electron ?? null,
    node: process.version,
    chrome: process.versions.chrome ?? null,
    os: { platform: process.platform, arch: process.arch, type: os.type(), release: os.release(), version: typeof os.version === 'function' ? os.version() : null },
  }
}

/**
 * The bundle: { zip (a Buffer), manifest, name }.
 *
 *   job: { id, dir } — the job's folder (jobs.js), or null for the app alone
 *   settings: a Settings, or rawSettings: settings.json as read (the command line, app not running)
 *   configDir: where scan2cad.log and llama-server.log are
 *   secrets: keys and tokens known by value (the service token; Settings' own are added)
 *   engineLog: [{ t, msg }], the engine's lines kept in memory by the service
 *   engine: the engine's status, hardware: detectHardware()'s answer
 *   pictures: false leaves the agent's pictures out; photos: true puts the person's reference photos (photos.js) in, with
 *   pictures
 */
export async function buildDiagnostics({ job = null, settings = null, rawSettings = null, configDir = null, root = ROOT, secrets = [], engineLog = null, engine = null, hardware = null, pictures = true, photos = false, env = process.env, home = os.homedir(), now = new Date() } = {}) {
  const scrubber = makeScrubber({ secrets: knownSecrets({ settings, rawSettings, extra: secrets, env }), home })
  const entries = []
  const files = []
  const omitted = []
  const addText = (name, text, extra = {}) => {
    const { text: clean, n } = scrubber.scrub(text)
    entries.push({ name, data: Buffer.from(clean, 'utf8') })
    files.push({ name, bytes: Buffer.byteLength(clean), scrubbed: n, ...extra })
  }
  const addFile = (name, file, max = MAX_TEXT_BYTES) => {
    const t = readTail(file, max)
    if (!t) return false
    addText(name, t.text, t.truncated ? { truncated: true, originalBytes: t.size } : {})
    return true
  }

  if (job) {
    const dir = job.dir
    addFile('job/job.json', path.join(dir, 'job.json'))
    addFile('job/log.jsonl', path.join(dir, 'log.jsonl'))
    addFile('job/result.json', path.join(dir, 'result.json'))
    addFile('job/checkpoint.json', path.join(dir, 'checkpoint.json'))
    const agentDir = path.join(dir, 'agent')
    for (const f of listFiles(agentDir)) {
      const ext = path.extname(f.name).toLowerCase()
      if (PICTURE_EXT.has(ext)) {
        const photo = f.name.startsWith('photo-')
        if (!pictures || (photo && !photos)) {
          omitted.push({ name: `job/agent/${f.name}`, bytes: f.bytes, why: photo ? 'one of the person’s own photos: put in only when asked for' : 'pictures left out' })
          continue
        }
        entries.push({ name: `job/agent/${f.name}`, data: fs.readFileSync(path.join(agentDir, f.name)) })
        files.push({ name: `job/agent/${f.name}`, bytes: f.bytes, scrubbed: null })
      } else if (['.jsonl', '.json', '.txt', '.log', '.md'].includes(ext)) addFile(`job/agent/${f.name}`, path.join(agentDir, f.name))
    }
    // The part's own files and the scans: named, not sent.
    const listing = { input: listFiles(path.join(dir, 'input')), out: listFiles(path.join(dir, 'out')), photos: listFiles(path.join(dir, 'photos')) }
    addText('job/files.json', JSON.stringify(listing, null, 2))
  }

  if (configDir) {
    addFile('app/scan2cad.log', path.join(configDir, 'scan2cad.log'), MAX_APP_LOG_BYTES)
    // The log is rotated at 5 MB (desktop/logfile.cjs): just after, what went wrong is in the one before.
    addFile('app/scan2cad.log.1', path.join(configDir, 'scan2cad.log.1'), MAX_APP_LOG_BYTES)
    addFile('app/llama-server.log', path.join(configDir, 'llama-server.log'), MAX_APP_LOG_BYTES)
  }
  if (engineLog?.length) addText('app/engine.log', engineLog.map((l) => `${l.t} ${l.msg}`).join('\n'))

  const safe = settings || rawSettings ? safeSettings(settings ?? rawSettings) : null
  if (safe) addText('app/settings.json', JSON.stringify(safe.settings, null, 2))
  const vers = versions({ root, engine })
  addText('app/versions.json', JSON.stringify(vers, null, 2))
  if (hardware) addText('app/hardware.json', JSON.stringify(hardware, null, 2))

  const manifest = {
    kind: 'scan2cad-diagnostics',
    format: 1,
    created: now.toISOString(),
    job: job ? { id: job.id } : null,
    versions: vers,
    pictures: Boolean(pictures),
    files,
    omitted,
    notIncluded: job ? "The part's files and the scans (job/files.json lists them by name and size)." : null,
    scrubbed: {
      total: Object.values(scrubber.counts).reduce((a, b) => a + b, 0) + (safe?.removed ?? 0),
      settingsFields: safe?.removed ?? 0,
      byKind: { ...scrubber.counts },
      note: 'Counts only: no key, token or secret, nor any part of one, is in this bundle. Your home folder is written as ~.',
    },
  }
  // The manifest goes through the scrubber too (versions and names hold no secret, but nothing goes out unscrubbed); its counts are taken first.
  const manifestText = scrubber.scrub(JSON.stringify(manifest, null, 2)).text
  const zip = zipFiles([{ name: 'MANIFEST.json', data: Buffer.from(manifestText, 'utf8'), mtime: now }, ...entries.map((e) => ({ ...e, mtime: now }))])
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
  return { zip, manifest, name: `scan2cad-diagnostics-${job ? job.id : 'app'}-${stamp}.zip` }
}
