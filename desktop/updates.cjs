// SPDX-License-Identifier: AGPL-3.0-only
// Updates in the app (AUDIT F1), that clients can trust (L8): apart from Electron so they can be tested
// (server/test/updates.test.js); main.cjs hands in Electron's net.fetch and starts the installer.
//
// The release feed is one file, the signed manifest (scripts/update-manifest.mjs makes it):
//   { "format": "scan2cad-update/1", "payload": "<JSON text>", "signatures": [{ "keyId": "…", "sig": "<base64>" }] }
// The payload names the version, its changelog section and, for each kind of installer, its file's name, size and
// SHA-512; its "beta" section, when there is one, names a pre-release the same way, for copies that ask for betas
// (pickRelease). The signature is Ed25519 over SIGN_CONTEXT + the payload's exact text, by a private key the publisher holds;
// the app carries the public keys (desktop/update-keys.json: the one in use and a spare, licensing plan decision 11).
// A manifest no built-in key signed is refused before anything is downloaded; a file whose size or SHA-512 differs
// from the signed one is deleted, never run. Code signing of the installer (L1) would be a second check on top:
// verifyInstaller below is where it goes.
// The payload says when it was signed and until when it holds ("signed", "expires"; AUDIT-2026-11-30 S14): past that
// day a list that offers nothing newer is not taken for "you have the latest", as an old one served again would have
// it. A newer version it does offer is taken all the same: signed is signed. Lists without the two read as before, and
// copies made before them do not read them.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const FORMAT = 'scan2cad-update/1'
const APP_ID = 'scan2cad-local'
/** Signed with the payload, so a signature made for anything else (a licence file, say) is never a manifest's. */
const SIGN_CONTEXT = 'scan2cad-local update manifest v1\n'
/** At start (after a short wait, so the window comes first) and once a day after. */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
/** How long a signed list holds, unless the signing says otherwise: longer than from one release to the next. */
const LIST_HOLDS_DAYS = 90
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

/** The channel a manifest's release belongs to: 'beta' when marked so, and any pre-release version, marked or not. */
const releaseChannel = (r) => (r?.channel === 'beta' || parseVersion(r?.version)?.pre.length ? 'beta' : 'stable')

/**
 * The release of a checked manifest this copy takes, with its channel (PLAN PRO-4). The manifest's own fields are the
 * stable release; its "beta" section is a pre-release beside it, which copies made before there were channels do not
 * read. 'stable' takes the stable one only; 'beta' the newer of the two, so a tester moves on to the release once it
 * is out. null when the manifest has none for the channel.
 */
function pickRelease(payload, channel = 'stable') {
  const all = [payload, payload.beta].filter(Boolean).map((r) => ({ ...r, channel: releaseChannel(r) }))
  const mine = all.filter((r) => channel === 'beta' || r.channel === 'stable')
  return mine.sort((a, b) => compareVersions(b.version, a.version))[0] ?? null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** A day as the list writes it (UTC): "2027-03-24"; nothing else, nor one the calendar does not have. */
const isDay = (s) => typeof s === 'string' && DAY.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

/** A payload with the day it is signed and the day until which it holds, in place of any it had. */
function dated(payload, { now = Date.now(), days = LIST_HOLDS_DAYS } = {}) {
  const day = (ms) => new Date(ms).toISOString().slice(0, 10)
  return { ...payload, signed: day(now), expires: day(now + days * 864e5) }
}

/** Whether a checked list is past the day until which it holds (that day still counts); never for one without it. */
const listExpired = (payload, now = Date.now()) => isDay(payload?.expires) && now >= Date.parse(payload.expires) + 864e5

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

/** The payload's fields, each checked (its beta section's too); a list of what is wrong, empty when it is right. */
function payloadProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['not an object']
  if (p.channel !== undefined && !['stable', 'beta'].includes(p.channel)) bad.push('channel')
  // A release marked beta has a pre-release version, so the release that follows it is newer.
  else if (p.channel === 'beta' && !parseVersion(p.version)?.pre.length) bad.push('version')
  if (p.beta !== undefined) {
    if (p.beta?.channel !== 'beta') bad.push('beta.channel')
    if (p.beta?.beta !== undefined) bad.push('beta.beta')
    else bad.push(...payloadProblems(p.beta).map((x) => `beta.${x}`))
  }
  if (!parseVersion(p.version)) bad.push('version')
  for (const k of ['signed', 'expires']) if (p[k] !== undefined && !isDay(p[k])) bad.push(k)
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

/** Whether a check is due: switched on, and none in the last day (or none yet, or the channel changed since). */
function checkDue({ enabled, lastCheck, changed = false, now = Date.now(), every = CHECK_EVERY_MS }) {
  if (!enabled) return false
  return changed || !Number.isFinite(lastCheck) || now - lastCheck >= every || now < lastCheck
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
 *   status  'not-set-up' | 'off' | 'idle' | 'checking' | 'current' | 'stale' | 'available' | 'downloading' | 'ready' | 'refused' | 'error'
 *   signed, until              stale: nothing newer in a list past its end date, when it was signed and until when it held
 *   version, notes, link       the newer version, when there is one; channel, 'stable' or 'beta', the one it came from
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
    /** The channel of the last check. */
    this.channel = null
    this.busy = null
    this.file = null
    /** Told of every change too, beside onChange: "Check for updates…" while it waits (manualCheck). */
    this.watchers = new Set()
    this.state = { status: config.setUp ? 'idle' : 'not-set-up' }
  }

  set(change) {
    this.state = { ...change, checkedAt: this.lastCheck }
    this.tell()
  }

  tell() {
    const v = this.view()
    this.onChange(v)
    for (const w of this.watchers) w(v)
  }

  /** The state as the page shows it. */
  view() {
    return { current: this.current, kind: this.kind, setUp: this.config.setUp, ...this.state, checkedAt: this.lastCheck }
  }

  get ready() {
    return this.state.status === 'ready' && Boolean(this.file)
  }

  /**
   * Check now (or join the check under way): the feed's address from Settings or built in, the channel from Settings.
   * A check of another address or channel under way is let finish first, then this one is made.
   */
  check(feed, channel = 'stable') {
    const what = `${channel} ${feed}`
    if (this.busy && this.busyWith === what) return this.busy
    const work = this.busy ? this.busy.catch(() => {}).then(() => this.run(feed, channel)) : this.run(feed, channel)
    const mine = work.finally(() => {
      if (this.busy === mine) this.busy = null
    })
    this.busy = mine
    this.busyWith = what
    return mine
  }

  /** The channel as Settings has it now: a beta found or downloaded before it went back to stable is let go, never installed. */
  keepChannel(channel) {
    if (channel === 'beta' || this.state.channel !== 'beta' || !['ready', 'available'].includes(this.state.status)) return
    this.log(`Update ${this.state.version} let go: the beta channel was switched off`)
    if (this.file) fs.rmSync(this.file.path, { force: true })
    this.file = null
    this.set({ status: 'idle' })
  }

  async run(feed, channel = 'stable') {
    this.keepChannel(channel)
    if (!this.config.setUp) return this.set({ status: 'not-set-up' })
    if (!feed) return this.set({ status: 'not-set-up', missing: 'feed' })
    // A downloaded update waits as it is: checked again only when it is no longer the newest.
    const was = this.ready ? this.state : null
    this.lastCheck = this.now()
    this.channel = channel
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
    const p = pickRelease(v.payload, channel)
    if (!p || compareVersions(p.version, this.current) <= 0) {
      if (listExpired(v.payload, this.now())) {
        this.log(`Update check: the list at ${feed}, signed ${v.payload.signed ?? 'on a day it does not say'}, held until ${v.payload.expires}: it cannot say whether ${this.current} is still the latest`)
        return this.set({ status: 'stale', signed: v.payload.signed ?? null, until: v.payload.expires, latest: p?.version ?? null })
      }
      this.log(`Update check: ${p?.version ?? `no ${channel} version`} at ${feed}, signed by the ${v.slot} key; this is ${this.current}: up to date`)
      return this.set({ status: 'current', latest: p?.version ?? null })
    }
    if (was && was.version === p.version) return this.set(was)
    const about = { version: p.version, channel: p.channel, notes: p.notes ?? '', link: p.link ?? null, released: p.released ?? null }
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
        this.tell()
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

/** The changelog section as a message box can hold it: its first lines, without the marks of its Markdown. */
function notesBrief(notes, { chars = 1200, lines = 20 } = {}) {
  const all = String(notes ?? '').replace(/\*\*|`/g, '').trim().split(/\r?\n/)
  const out = []
  let n = 0
  for (const l of all) {
    n += l.length + 1
    if (out.length >= lines || n > chars) break
    out.push(l)
  }
  // One line longer than the box: cut.
  if (!out.length && all[0]) out.push(all[0].slice(0, chars))
  const text = out.join('\n').trimEnd()
  return { text, cut: text.length < all.join('\n').length }
}

const refusedFile = (s, t) => t('Version {version} refused: the downloaded file is not the one the signed list names (its size or SHA-512 differs). It was deleted, not installed.', { version: s.version ?? '?' })
/** What a list past its end date means, in words (the page's updateText says the same). */
const staleText = (s, t) => t('The update list has no newer version, but it was only good until {until}: a newer one may be out that the update address does not show. Look at the app’s releases page, or ask whoever gave you the app. If this computer’s date is wrong, set it right and check again.', { until: s.until })
/** Why an update was refused, in words (the page's updateRefused says the same). */
function refusedText(s, t) {
  // A version named: its list was good and its file was not.
  if (s.version) return refusedFile(s, t)
  switch (s.reason) {
    case 'signature':
      return t('Refused: the update list is not signed by the app’s maker, or it was changed after it was signed. Nothing was downloaded.')
    case 'format':
      return t('Refused: the update address did not give an update list.')
    case 'app':
      return t('Refused: the update list is for another app.')
    case 'damaged':
      return t('Refused: the signed update list is damaged.')
    default:
      return refusedFile(s, t)
  }
}

/**
 * What Help → "Check for updates…" says of the updater's state (PLAN PRO-4): { type, message, detail, action }, the
 * action 'restart' (a ready update), 'link' (a copy that is only told) or null. t: the app's language. The state is
 * the updater's own, so the answer is the same with the daily check switched off.
 */
function manualMessage(s, t, { active = 0 } = {}) {
  const v = { version: s.version ?? '?' }
  const news = (first) => {
    const { text, cut } = notesBrief(s.notes)
    return [first, text, cut ? t('Everything that changed is under Settings → Updates.') : ''].filter(Boolean).join('\n\n')
  }
  switch (s.status) {
    case 'ready':
      return {
        type: 'info',
        message: t('Version {version} is ready', v),
        detail: news(active ? t('It installs when you restart the app, once no scan is running or waiting.') : t('It installs when you restart the app.')),
        action: 'restart',
      }
    case 'available':
      return {
        type: 'info',
        message: t('Version {version} is out', v),
        detail: news(t('This copy of the app cannot update itself: download the new version and install it.')),
        action: s.link ? 'link' : null,
      }
    case 'downloading':
      return { type: 'info', message: t('Version {version} is out', v), detail: t('It is being downloaded. You will be told when it is ready; you can go on working.'), action: null }
    case 'current':
      return { type: 'info', message: t('You have the latest version ({version}).', { version: s.current }), detail: '', action: null }
    case 'stale':
      return { type: 'warning', message: t('It is not certain that this is the latest version ({version}).', { version: s.current }), detail: staleText(s, t), action: null }
    case 'not-set-up':
      return {
        type: 'info',
        message: t('This is version {version}.', { version: s.current }),
        detail: s.missing === 'feed' ? t('No update address: set one under Settings → Updates, or ask whoever gave you the app for it.') : t('Updates are not set up in this copy of the app, so it checks nothing. Ask whoever gave you the app for new versions.'),
        action: null,
      }
    case 'refused':
      return { type: 'warning', message: t('The update was refused'), detail: refusedText(s, t), action: null }
    default:
      // The version is known when its list was read and the file itself could not be had.
      return {
        type: 'warning',
        message: s.version ? t('Version {version} could not be downloaded', v) : t('The update address could not be reached'),
        detail: [t('Check the internet connection, and try again later.'), s.error].filter(Boolean).join('\n\n'),
        action: null,
      }
  }
}

/**
 * Help → "Check for updates…": the check made at start, made now, and its answer said. show(message, signal) puts a
 * message up and gives what was chosen ('restart', 'link' or null); a newer version that has to be downloaded first is
 * said as the download starts (that message is taken down by the signal when the download ends), then as it is ready.
 */
async function manualCheck({ updater, feed, channel = 'stable', active = () => 0, show, t }) {
  const gone = new AbortController()
  let told = false
  const watch = (s) => {
    if (s.status !== 'downloading' || told) return
    told = true
    Promise.resolve(show(manualMessage(s, t), gone.signal)).catch(() => {})
  }
  updater.watchers.add(watch)
  try {
    // A check under way already downloads: said at once.
    watch(updater.view())
    await updater.check(feed, channel)
  } finally {
    updater.watchers.delete(watch)
    gone.abort()
  }
  return show(manualMessage(updater.view(), t, { active: active() }))
}

module.exports = {
  FORMAT,
  APP_ID,
  SIGN_CONTEXT,
  CHECK_EVERY_MS,
  LIST_HOLDS_DAYS,
  dated,
  listExpired,
  KINDS,
  parseVersion,
  compareVersions,
  releaseChannel,
  pickRelease,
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
  notesBrief,
  manualMessage,
  manualCheck,
  Updater,
}
