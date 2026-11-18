// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Updates in the app (AUDIT F1), that clients can trust (L8): apart from Electron so they can be tested
// (server/test/updates.test.js); main.cjs hands in Electron's net.fetch and starts the installer.
//
// The release feed is one file, the signed manifest (scripts/update-manifest.mjs makes it):
//   { "format": "scan2cad-update/1", "payload": "<JSON text>", "signatures": [{ "keyId": "…", "sig": "<base64>" }] }
// The payload names the version, its changelog section and, for each kind of installer, its file's name, size and
// SHA-512. The signature is Ed25519 over SIGN_CONTEXT + the payload's exact text, by a private key the publisher holds;
// the app carries the public keys (desktop/update-keys.json: the one in use and a spare, licensing plan decision 11).
// A manifest no built-in key signed is refused before anything is downloaded; a file whose size or SHA-512 differs
// from the signed one is deleted, never run. Code signing of the installer (L1) would be a second check on top:
// verifyInstaller below is where it goes.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const FORMAT = 'scan2cad-update/1'
const APP_ID = 'scan2cad-local'
/** Signed with the payload, so a signature made for anything else (a licence file, say) is never a manifest's. */
const SIGN_CONTEXT = 'scan2cad-local update manifest v1\n'
/** At start (after a short wait, so the window comes first) and once a day after. */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
const MANIFEST_MAX_BYTES = 256 * 1024
const FILE_MAX_BYTES = 4 * 1024 ** 3
/** The kinds of installer a manifest may list, the file's ending each must have, and what the app does with it. */
const KINDS = {
  'win-nsis': { ext: '.exe', install: true },
  'linux-appimage': { ext: '.AppImage', install: true },
  'linux-deb': { ext: '.deb', install: false },
}

/** "1.2.3" or "1.2.3-beta.1" as numbers to compare; null for anything else. */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v ?? '').trim())
  if (!m) return null
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] }
}

/** Below 0 when a is older than b, 0 the same, above 0 newer; a release is newer than its pre-releases. */
function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`)
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i]
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p)
    const qn = /^\d+$/.test(q)
    if (pn && qn && Number(p) !== Number(q)) return Number(p) - Number(q)
    if (pn !== qn) return pn ? -1 : 1
    if (p !== q) return p < q ? -1 : 1
  }
  return 0
}

/** A public key's short name: the first 16 hex digits of the SHA-256 of its DER. */
const keyId = (key) => crypto.createHash('sha256').update(key.export({ format: 'der', type: 'spki' })).digest('hex').slice(0, 16)

/** An Ed25519 public key from its base64 DER (SPKI, "MCowBQYDK2VwAyEA…"); null when it is not one. */
function publicKeyFrom(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(text.trim())) return null
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(text.trim(), 'base64'), format: 'der', type: 'spki' })
    return key.asymmetricKeyType === 'ed25519' ? key : null
  } catch {
    return null
  }
}

/** A public key as update-keys.json holds it. */
const publicKeyText = (key) => (key?.type === 'public' ? key : crypto.createPublicKey(key)).export({ format: 'der', type: 'spki' }).toString('base64')

/**
 * desktop/update-keys.json read: the feed's built-in address and the public keys filled in. setUp is false until at
 * least one key is: the app then checks nothing and says updates are not set up. A slot that holds something that is
 * not an Ed25519 public key is named in `problems`, never used.
 */
function readUpdateConfig(json) {
  const out = { feed: '', keys: [], problems: [] }
  if (!json || typeof json !== 'object') return { ...out, setUp: false }
  out.feed = typeof json.feed === 'string' ? json.feed.trim() : ''
  for (const [slot, text] of Object.entries(json.keys ?? {})) {
    if (!text) continue
    const key = publicKeyFrom(text)
    if (key) out.keys.push({ slot, id: keyId(key), key })
    else out.problems.push(`${slot}: not an Ed25519 public key`)
  }
  return { ...out, setUp: out.keys.length > 0 }
}

/** An address the app may fetch updates from: https, or http on this computer alone (a test feed). */
function feedAllowed(url) {
  try {
    const u = new URL(url)
    if (u.username || u.password) return false
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
  } catch {
    return false
  }
}

/** The feed in use: the one set in Settings, else the one built in; '' when neither is a usable address. */
function feedUrl(setting, builtIn) {
  for (const u of [setting, builtIn]) if (typeof u === 'string' && u.trim() && feedAllowed(u.trim())) return u.trim()
  return ''
}

/** The signed manifest for a payload: what the release script writes. `keys`: private KeyObjects or PEM texts. */
function signManifest(payload, keys) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
  const signatures = keys.map((k) => {
    const priv = typeof k === 'string' ? crypto.createPrivateKey(k) : k
    return { keyId: keyId(crypto.createPublicKey(priv)), sig: crypto.sign(null, Buffer.from(SIGN_CONTEXT + text, 'utf8'), priv).toString('base64') }
  })
  return { format: FORMAT, payload: text, signatures }
}

const SHA512_B64 = /^[A-Za-z0-9+/]{86}==$/
const FILE_NAME = /^[\w][\w.+-]*$/

/** The payload's fields, each checked; a list of what is wrong, empty when it is right. */
function payloadProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['not an object']
  if (!parseVersion(p.version)) bad.push('version')
  if (p.notes !== undefined && typeof p.notes !== 'string') bad.push('notes')
  if (p.link !== undefined && !(typeof p.link === 'string' && /^https:\/\//.test(p.link))) bad.push('link')
  if (!p.files || typeof p.files !== 'object' || Array.isArray(p.files)) bad.push('files')
  else
    for (const [kind, f] of Object.entries(p.files)) {
      if (!KINDS[kind]) continue
      if (!f || typeof f.name !== 'string' || !FILE_NAME.test(f.name) || !f.name.endsWith(KINDS[kind].ext)) bad.push(`${kind}.name`)
      if (!Number.isSafeInteger(f?.size) || f.size <= 0 || f.size > FILE_MAX_BYTES) bad.push(`${kind}.size`)
      if (typeof f?.sha512 !== 'string' || !SHA512_B64.test(f.sha512)) bad.push(`${kind}.sha512`)
      if (f?.url !== undefined && typeof f.url !== 'string') bad.push(`${kind}.url`)
    }
  return bad
}

/**
 * A manifest's text checked: { ok: true, payload, keyId } when a built-in key signed it, else { ok: false, reason }:
 * 'format' (not a manifest), 'signature' (no built-in key signed this text: changed, or someone else's),
 * 'app' (another app's), 'damaged' (signed, but its fields are wrong).
 */
function verifyManifest(text, keys, { app = APP_ID } = {}) {
  let outer
  try {
    outer = JSON.parse(String(text))
  } catch {
    return { ok: false, reason: 'format' }
  }
  if (!outer || outer.format !== FORMAT || typeof outer.payload !== 'string' || !Array.isArray(outer.signatures)) return { ok: false, reason: 'format' }
  const message = Buffer.from(SIGN_CONTEXT + outer.payload, 'utf8')
  let signer = null
  for (const s of outer.signatures) {
    const k = keys.find((x) => x.id === s?.keyId)
    if (!k || typeof s.sig !== 'string') continue
    try {
      if (crypto.verify(null, message, k.key, Buffer.from(s.sig, 'base64'))) {
        signer = k
        break
      }
    } catch {
      /* a signature of the wrong length: not this key's */
    }
  }
  if (!signer) return { ok: false, reason: 'signature' }
  let payload
  try {
    payload = JSON.parse(outer.payload)
  } catch {
    return { ok: false, reason: 'damaged' }
  }
  if (payload?.app !== app) return { ok: false, reason: 'app' }
  const bad = payloadProblems(payload)
  if (bad.length) return { ok: false, reason: 'damaged', detail: bad.join(', ') }
  return { ok: true, payload, keyId: signer.id, slot: signer.slot }
}

/**
 * How this copy of the app is updated: 'win-nsis' (installed on Windows), 'linux-appimage' (run as an AppImage),
 * 'linux-deb' (installed from the .deb: told, with a link, as the system's package manager owns its files), or null
 * (run from the sources, or a system with no installer here: told only).
 */
function installKind({ platform, packaged, env = {} }) {
  if (!packaged) return null
  if (platform === 'win32') return 'win-nsis'
  if (platform === 'linux') return env.APPIMAGE ? 'linux-appimage' : 'linux-deb'
  return null
}

/** The file of the manifest for this kind, with the address to download it from (relative to the manifest's). */
function pickFile(payload, kind, manifestUrl) {
  const f = kind ? payload.files?.[kind] : null
  if (!f) return null
  return { ...f, kind, url: new URL(f.url ?? f.name, manifestUrl).href, install: KINDS[kind].install }
}

/** Whether a check is due: switched on, and none in the last day (or none yet). */
function checkDue({ enabled, lastCheck, now = Date.now(), every = CHECK_EVERY_MS }) {
  if (!enabled) return false
  return !Number.isFinite(lastCheck) || now - lastCheck >= every || now < lastCheck
}

/**
 * What a ready update does now (never mid-run): 'install' when nothing runs or waits in the queue, 'wait' while
 * something does (it is installed once the queue is idle, or at the next quit that finds it so), 'none' with no
 * update ready.
 */
function installAction({ ready, active }) {
  if (!ready) return 'none'
  return active > 0 ? 'wait' : 'install'
}

/**
 * How the installer is run: NSIS silently over the installed app (--updated: electron-builder's update mode;
 * --force-run: it starts the app again when done, for "Restart now"), or the AppImage swapped for the new one.
 */
function installPlan({ kind, file, target, relaunch }) {
  if (kind === 'win-nsis') return { run: file, args: ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])] }
  if (kind === 'linux-appimage' && target) return { replace: target, from: file, relaunch }
  return null
}

/** The section of the changelog under "## <version>", without its heading; '' when there is none. */
function changelogSection(text, version) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}(?![\\w.-])`).test(l))
  if (start < 0) return ''
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l))
  if (end < 0) end = lines.length
  return lines.slice(start + 1, end).join('\n').trim()
}

/** A file's SHA-512, base64, as the manifest says it. */
async function sha512File(file) {
  const h = crypto.createHash('sha512')
  for await (const chunk of fs.createReadStream(file)) h.update(chunk)
  return h.digest('base64')
}

/** A downloaded file against the signed manifest: { ok } or { ok: false, reason: 'size' | 'hash' | 'missing' }. */
async function checkFile(file, want) {
  let size
  try {
    size = fs.statSync(file).size
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (size !== want.size) return { ok: false, reason: 'size' }
  const got = Buffer.from(await sha512File(file), 'base64')
  const exp = Buffer.from(want.sha512, 'base64')
  return got.length === exp.length && crypto.timingSafeEqual(got, exp) ? { ok: true } : { ok: false, reason: 'hash' }
}

/**
 * The installer's own signature (AUDIT L1, on hold): when the installers are code-signed, check the publisher here
 * as well, before it runs. Until then the signed manifest's SHA-512 is the check, and this accepts.
 */
async function verifyInstaller() {
  return { ok: true }
}

/**
 * The update's state and its work: check the feed, download in the background, keep it until it can be installed.
 * Everything outside it is handed in (fetch, the folder for downloads, the clock), so a test runs it against a feed of
 * its own. Its state, for the page:
 *   status  'not-set-up' | 'off' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'refused' | 'error'
 *   version, notes, link       the newer version, when there is one
 *   reason                     'signature' | 'hash' | 'size' | 'format' | 'app' | 'damaged' (refused); error: the network's words
 */
class Updater {
  constructor({ current, config, kind, dir, fetch, log = () => {}, now = () => Date.now(), onChange = () => {}, app = APP_ID }) {
    this.current = current
    this.config = config
    this.kind = kind
    this.dir = dir
    this.fetch = fetch
    this.log = log
    this.now = now
    this.onChange = onChange
    this.app = app
    this.lastCheck = null
    this.busy = null
    this.file = null
    this.state = { status: config.setUp ? 'idle' : 'not-set-up' }
  }

  set(change) {
    this.state = { ...change, checkedAt: this.lastCheck }
    this.onChange(this.view())
  }

  /** The state as the page shows it. */
  view() {
    return { current: this.current, kind: this.kind, setUp: this.config.setUp, ...this.state, checkedAt: this.lastCheck }
  }

  get ready() {
    return this.state.status === 'ready' && Boolean(this.file)
  }

  /** Check now (or join the check under way): the feed's address from Settings or built in. */
  check(feed) {
    this.busy ??= this.run(feed).finally(() => {
      this.busy = null
    })
    return this.busy
  }

  async run(feed) {
    if (!this.config.setUp) return this.set({ status: 'not-set-up' })
    if (!feed) return this.set({ status: 'not-set-up', missing: 'feed' })
    // A downloaded update waits as it is: checked again only when it is no longer the newest.
    const was = this.ready ? this.state : null
    this.lastCheck = this.now()
    this.set({ status: 'checking' })
    let text
    try {
      text = await this.get(feed, MANIFEST_MAX_BYTES)
    } catch (err) {
      this.log(`Update check: could not read ${feed}: ${err.message}`)
      return this.set(was ?? { status: 'error', error: err.message })
    }
    const v = verifyManifest(text, this.config.keys, { app: this.app })
    if (!v.ok) {
      this.log(`Update refused: the manifest at ${feed}: ${v.reason}${v.detail ? ` (${v.detail})` : ''}`)
      return this.set({ status: 'refused', reason: v.reason })
    }
    const p = v.payload
    if (compareVersions(p.version, this.current) <= 0) {
      this.log(`Update check: ${p.version} at ${feed}, signed by the ${v.slot} key; this is ${this.current}: up to date`)
      return this.set({ status: 'current', latest: p.version })
    }
    if (was && was.version === p.version) return this.set(was)
    const about = { version: p.version, notes: p.notes ?? '', link: p.link ?? null, released: p.released ?? null }
    const f = pickFile(p, this.kind, feed)
    if (!f || !f.install) {
      this.log(`Update check: ${p.version} is out (signed by the ${v.slot} key); this copy is told, not updated`)
      return this.set({ status: 'available', ...about, link: p.link ?? f?.url ?? null })
    }
    return this.download(f, about)
  }

  /** The installer fetched beside the old ones, checked, and kept as ready; refused and deleted if it is not the signed one. */
  async download(f, about) {
    fs.mkdirSync(this.dir, { recursive: true })
    const final = path.join(this.dir, f.name)
    // Fetched before, in an earlier launch: used again if it still is the signed file.
    if (fs.existsSync(final) && (await checkFile(final, f)).ok) return this.keep(final, f, about)
    this.set({ status: 'downloading', ...about, done: 0, size: f.size })
    const part = `${final}.part`
    try {
      await this.save(f.url, part, f.size, (done) => {
        this.state = { ...this.state, done }
        this.onChange(this.view())
      })
    } catch (err) {
      fs.rmSync(part, { force: true })
      this.log(`Update ${about.version}: download failed: ${err.message}`)
      return this.set({ status: 'error', error: err.message, ...about })
    }
    const c = await checkFile(part, f)
    if (!c.ok) {
      fs.rmSync(part, { force: true })
      this.log(`Update ${about.version} refused: ${f.name}'s ${c.reason === 'size' ? 'size' : 'SHA-512'} is not the signed manifest's; deleted`)
      return this.set({ status: 'refused', reason: c.reason, version: about.version })
    }
    fs.rmSync(final, { force: true })
    fs.renameSync(part, final)
    this.removeOld(f.name)
    return this.keep(final, f, about)
  }

  keep(file, f, about) {
    this.file = { path: file, ...f }
    this.log(`Update ${about.version} downloaded and checked (${f.name}, SHA-512 as signed); installed when nothing runs`)
    return this.set({ status: 'ready', ...about })
  }

  /** Installers of older updates left in the folder: deleted. */
  removeOld(keep) {
    for (const name of fs.readdirSync(this.dir)) if (name !== keep) fs.rmSync(path.join(this.dir, name), { force: true, recursive: true })
  }

  /** The file ready to install, checked once more just before (it lay on disk meanwhile); null and refused if it changed. */
  async readyFile() {
    if (!this.ready) return null
    const c = await checkFile(this.file.path, this.file)
    const signed = c.ok ? await verifyInstaller(this.file.path, this.kind) : { ok: false, reason: 'signature' }
    if (c.ok && signed.ok) return this.file
    this.log(`Update ${this.state.version}: the downloaded file changed on disk (${c.reason ?? signed.reason}); deleted, not installed`)
    fs.rmSync(this.file.path, { force: true })
    this.file = null
    this.set({ status: 'refused', reason: c.reason ?? signed.reason, version: this.state.version })
    return null
  }

  /** A small text from the feed, no larger than `max`. */
  async get(url, max) {
    const res = await this.fetch(url, { signal: AbortSignal.timeout(30_000), cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const parts = []
    let n = 0
    for await (const chunk of res.body) {
      n += chunk.length
      if (n > max) throw new Error(`larger than ${max} bytes`)
      parts.push(Buffer.from(chunk))
    }
    return Buffer.concat(parts).toString('utf8')
  }

  /** A file from the feed into `to`, no larger than the signed size; onProgress(bytes) a few times a second at most. */
  async save(url, to, size, onProgress) {
    const res = await this.fetch(url, { signal: AbortSignal.timeout(60 * 60_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const out = fs.createWriteStream(to)
    let n = 0
    let told = 0
    try {
      for await (const chunk of res.body) {
        n += chunk.length
        if (n > size) throw new Error('larger than the signed manifest says')
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
        if (this.now() - told > 250) {
          told = this.now()
          onProgress(n)
        }
      }
    } finally {
      await new Promise((r) => out.end(r))
    }
    onProgress(n)
  }
}

module.exports = {
  FORMAT,
  APP_ID,
  SIGN_CONTEXT,
  CHECK_EVERY_MS,
  KINDS,
  parseVersion,
  compareVersions,
  keyId,
  publicKeyFrom,
  publicKeyText,
  readUpdateConfig,
  feedAllowed,
  feedUrl,
  signManifest,
  payloadProblems,
  verifyManifest,
  installKind,
  pickFile,
  checkDue,
  installAction,
  installPlan,
  changelogSection,
  sha512File,
  checkFile,
  verifyInstaller,
  Updater,
}
