// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Engine updates without a new installer (docs/engine-updates.md): a newer Banana Scan engine, packed by
// scripts/engine-package.mjs, installed from a file into a folder of the user's own (never the app's install folder),
// chosen at start over the engine the installer bundled while it is the newer one, and dropped for it again when it
// fails to start.
//
// The package (.s2c-engine) is one gzip stream:
//   "S2C-ENGINE/1\n", the index's length as 4 bytes (big-endian), the index (JSON), then each file's bytes in the
//   index's order.
// The index is signed as an update manifest is (desktop/updates.cjs), under its own context, so a signature made for
// an app update is never an engine package's and the other way round:
//   { "format": "scan2cad-engine/1", "payload": "<JSON text>", "signatures": [{ "keyId": "…", "sig": "<base64>" }] }
// The payload names the engine's commit, its date, the oldest app it runs with, and every file with its size and
// SHA-512. A package signed by a key of the app (desktop/update-keys.json) installs at once; one with no signature,
// or signed by a key the app does not have, installs only when the person says so after a warning: Banana Scan is
// AGPL, and whoever has the app may run an engine they built. A signature that names a key of the app and does not
// match is refused whatever is said: the package claims to be the maker's and is not.
//
// Every package carries the engine's complete source for its commit (engine-source.zip, ENGINE-SOURCE.txt); one
// without them is refused.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { promisify } from 'node:util'

const gunzip = promisify(zlib.gunzip)
const gzip = promisify(zlib.gzip)

export const MAGIC = 'S2C-ENGINE/1\n'
export const FORMAT = 'scan2cad-engine/1'
export const APP_ID = 'scan2cad-local'
export const KIND = 'banana-scan-engine'
/** Signed with the payload: a signature made for an app update (or anything else) is never an engine package's. */
export const SIGN_CONTEXT = 'scan2cad-local engine package v1\n'
export const EXT = '.s2c-engine'
/** The engine unpacked is about 50 MB; anything far past that is not one. */
const MAX_UNPACKED = 1024 ** 3
const MAX_PACKED = 512 * 1024 ** 2
const INDEX_MAX = 16 * 1024 ** 2
/** What an engine folder must hold to run, and to give its source with it. */
export const REQUIRED = ['dist/index.html', 'mcp/bin/banana-scan-mcp.js', 'mcp/package.json', 'LICENSE', 'engine-source.zip', 'ENGINE-SOURCE.txt']
const SHA512_B64 = /^[A-Za-z0-9+/]{86}==$/
const COMMIT = /^[0-9a-f]{40}$/
const ACTIVE_FILE = 'active.json'
/** Written into each engine folder, at install (installed ones) or by after-pack.cjs (the bundled one). */
export const INFO_FILE = 'ENGINE.json'
/**
 * Written into each installed engine's folder: the package's signed index as it came. Checked again whenever the
 * engine is chosen, so a file changed after the install is caught and "signed" is worked out from the signature,
 * never read from ENGINE.json (AUDIT-2026-11-30 S9).
 */
export const INDEX_FILE = 'ENGINE-INDEX.json'

export class EnginePackageError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
const refuse = (code, message) => {
  throw new EnginePackageError(code, message)
}

// ---- keys and signatures ----------------------------------------------------------------------------------------

/** A public key's short name: the first 16 hex digits of the SHA-256 of its DER (as desktop/updates.cjs names it). */
export const keyId = (key) => crypto.createHash('sha256').update(key.export({ format: 'der', type: 'spki' })).digest('hex').slice(0, 16)

/**
 * The keys of desktop/update-keys.json's "keys" ({ current: "<base64 DER>", spare: … }) as [{ slot, id, key }]; a
 * slot that is empty or not an Ed25519 public key is left out.
 */
export function readKeys(keys) {
  const out = []
  for (const [slot, text] of Object.entries(keys ?? {})) {
    if (typeof text !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(text.trim())) continue
    try {
      const key = crypto.createPublicKey({ key: Buffer.from(text.trim(), 'base64'), format: 'der', type: 'spki' })
      if (key.asymmetricKeyType === 'ed25519') out.push({ slot, id: keyId(key), key })
    } catch {
      /* not a key */
    }
  }
  return out
}

/** The signed index for a payload. `keys`: private KeyObjects (none: an unsigned package, for a test or a build of one's own). */
export function signIndex(payload, keys = []) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
  const signatures = keys.map((priv) => ({ keyId: keyId(crypto.createPublicKey(priv)), sig: crypto.sign(null, Buffer.from(SIGN_CONTEXT + text, 'utf8'), priv).toString('base64') }))
  return { format: FORMAT, payload: text, signatures }
}

// ---- versions -----------------------------------------------------------------------------------------------------

function versionNums(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(String(v ?? '').trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
/** Whether app version `app` is at least `min` (a pre-release counts as its release: 0.12.0-beta.1 runs a 0.12.0 engine). */
export function appAtLeast(app, min) {
  const a = versionNums(app)
  const b = versionNums(min)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

// ---- the payload ---------------------------------------------------------------------------------------------------

/** A path inside the engine folder: forward slashes, no empty, '.' or '..' parts, nothing absolute, no drive, no odd characters. */
export function safeRelPath(p) {
  if (typeof p !== 'string' || !p || p.length > 400) return false
  if (p.startsWith('/') || p.includes('\\') || /^[A-Za-z]:/.test(p)) return false
  // Characters Windows refuses or treats specially, and control characters.
  if (/[<>:"|?*\x00-\x1f]/.test(p)) return false
  return p.split('/').every((part) => part && part !== '.' && part !== '..' && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(part))
}

/** What is wrong with a payload, as a list; empty when it is right. */
export function payloadProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['not an object']
  if (p.app !== APP_ID) bad.push('app')
  if (p.kind !== KIND) bad.push('kind')
  if (typeof p.commit !== 'string' || !COMMIT.test(p.commit)) bad.push('commit')
  if (typeof p.date !== 'string' || Number.isNaN(Date.parse(p.date))) bad.push('date')
  if (!versionNums(p.minApp)) bad.push('minApp')
  if (p.repository !== undefined && !(typeof p.repository === 'string' && /^https:\/\//.test(p.repository))) bad.push('repository')
  if (!Array.isArray(p.files) || !p.files.length) return [...bad, 'files']
  const seen = new Set()
  let total = 0
  for (const [i, f] of p.files.entries()) {
    if (!f || !safeRelPath(f.path)) bad.push(`files[${i}].path`)
    // The two files the install writes beside the engine's own: a package does not bring its own.
    else if ([INFO_FILE, INDEX_FILE].some((r) => r.toLowerCase() === f.path.toLowerCase())) bad.push(`files[${i}].path (${f.path} is written at install)`)
    else if (seen.has(f.path.toLowerCase())) bad.push(`files[${i}].path (twice)`)
    else seen.add(f.path.toLowerCase())
    if (!Number.isSafeInteger(f?.size) || f.size < 0) bad.push(`files[${i}].size`)
    else total += f.size
    if (typeof f?.sha512 !== 'string' || !SHA512_B64.test(f.sha512)) bad.push(`files[${i}].sha512`)
  }
  if (total > MAX_UNPACKED) bad.push('files (too large)')
  // A path that is another's folder ("dist" and "dist/index.html") could not be written.
  for (const f of p.files) {
    const parts = String(f?.path ?? '').toLowerCase().split('/')
    for (let k = 1; k < parts.length; k++) if (seen.has(parts.slice(0, k).join('/'))) bad.push(`${f.path} (inside a file)`)
  }
  const missing = REQUIRED.filter((r) => !seen.has(r.toLowerCase()))
  if (missing.length) bad.push(`missing ${missing.join(', ')}`)
  return bad
}

const sha512 = (buf) => crypto.createHash('sha512').update(buf).digest('base64')

const isIndex = (outer) => Boolean(outer) && outer.format === FORMAT && typeof outer.payload === 'string' && Array.isArray(outer.signatures)

/**
 * The app's key that signed a signed index, as { slot, id }; null when none of the app's keys did (unsigned, or
 * another's). EnginePackageError 'signature' when it names a key of the app whose signature does not match.
 */
function signerOf(outer, keys) {
  const message = Buffer.from(SIGN_CONTEXT + outer.payload, 'utf8')
  let claimed = false
  for (const s of outer.signatures) {
    const k = keys.find((x) => x.id === s?.keyId)
    if (!k) continue
    claimed = true
    let ok = false
    try {
      ok = typeof s.sig === 'string' && crypto.verify(null, message, k.key, Buffer.from(s.sig, 'base64'))
    } catch {
      /* a signature of the wrong length */
    }
    if (ok) return { slot: k.slot, id: k.id }
  }
  if (claimed) refuse('signature', "The engine package says it is signed by the app's maker, but the signature does not match: it was changed after it was signed.")
  return null
}

/**
 * A package's bytes (gzip) read and checked: { payload, signer, body, offsets } or EnginePackageError:
 *   'format'     not an engine package, or cut short
 *   'signature'  it names a key of this app and that key did not sign it (changed after signing, or forged)
 *   'damaged'    its index or a file is not as its index says
 * signer: { slot, id } of the app's key that signed it, or null when none of the app's did (unsigned, or another's).
 */
export async function readPackage(bytes, keys) {
  if (bytes.length > MAX_PACKED) refuse('format', 'The file is too large to be an engine package.')
  let raw
  try {
    raw = await gunzip(bytes, { maxOutputLength: MAX_UNPACKED + INDEX_MAX })
  } catch {
    refuse('format', 'The file is not an engine package.')
  }
  const magic = Buffer.from(MAGIC, 'utf8')
  if (raw.length < magic.length + 4 || !raw.subarray(0, magic.length).equals(magic)) refuse('format', 'The file is not an engine package.')
  const n = raw.readUInt32BE(magic.length)
  const at = magic.length + 4
  if (n > INDEX_MAX || at + n > raw.length) refuse('format', 'The engine package is cut short.')
  let outer
  try {
    outer = JSON.parse(raw.subarray(at, at + n).toString('utf8'))
  } catch {
    refuse('format', 'The engine package has no index.')
  }
  if (!isIndex(outer)) refuse('format', 'The engine package has no index.')
  const signer = signerOf(outer, keys)
  let payload
  try {
    payload = JSON.parse(outer.payload)
  } catch {
    refuse('damaged', 'The engine package’s index is damaged.')
  }
  const bad = payloadProblems(payload)
  if (bad.length) refuse('damaged', `The engine package’s index is wrong: ${bad.join(', ')}.`)
  const body = raw.subarray(at + n)
  const total = payload.files.reduce((s, f) => s + f.size, 0)
  if (body.length !== total) refuse('damaged', 'The engine package’s files are not the size its index says.')
  const offsets = []
  let o = 0
  for (const f of payload.files) {
    if (!sameHash(body.subarray(o, o + f.size), f.sha512)) refuse('damaged', `${f.path} in the engine package is not the file its index names.`)
    offsets.push(o)
    o += f.size
  }
  return { payload, signer, body, offsets, index: raw.subarray(at, at + n) }
}

function sameHash(buf, want64) {
  const got = Buffer.from(sha512(buf), 'base64')
  const want = Buffer.from(want64, 'base64')
  return got.length === want.length && crypto.timingSafeEqual(got, want)
}

/** A package's bytes for a folder: every file under `dir` (or those of `files`, relative paths), with `meta` beside. */
export async function packFolder(dir, meta, { keys = [], files = null } = {}) {
  const walk = (d, rel = '') =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isSymbolicLink()) throw new Error(`${r} is a link: an engine package holds files only`)
      return e.isDirectory() ? walk(path.join(d, e.name), r) : e.isFile() ? [r] : []
    })
  const list = (files ?? walk(dir)).slice().sort()
  const bodies = list.map((r) => fs.readFileSync(path.join(dir, ...r.split('/'))))
  const payload = { app: APP_ID, kind: KIND, ...meta, files: list.map((r, i) => ({ path: r, size: bodies[i].length, sha512: sha512(bodies[i]) })) }
  const bad = payloadProblems(payload)
  if (bad.length) throw new Error(`The package would be refused: ${bad.join(', ')}`)
  const index = Buffer.from(JSON.stringify(signIndex(payload, keys)), 'utf8')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(index.length)
  return { bytes: await gzip(Buffer.concat([Buffer.from(MAGIC, 'utf8'), len, index, ...bodies]), { level: 9 }), payload }
}

// ---- the engines kept ---------------------------------------------------------------------------------------------

/** engines/active.json: { active, previous, proven, failed: { <commit>: reason } }. */
export function readActive(enginesDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(enginesDir, ACTIVE_FILE), 'utf8'))
    return {
      active: COMMIT.test(j?.active ?? '') ? j.active : null,
      previous: COMMIT.test(j?.previous ?? '') ? j.previous : null,
      proven: j?.proven === true,
      failed: j?.failed && typeof j.failed === 'object' ? j.failed : {},
    }
  } catch {
    return { active: null, previous: null, proven: false, failed: {} }
  }
}
function writeActive(enginesDir, a) {
  fs.mkdirSync(enginesDir, { recursive: true })
  const file = path.join(enginesDir, ACTIVE_FILE)
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(a, null, 2)}\n`)
  fs.renameSync(`${file}.tmp`, file)
}

/** An engine folder's ENGINE.json: { commit, date, repository, minApp, signed }, or null. */
export function readInfo(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, INFO_FILE), 'utf8'))
    return j && typeof j === 'object' ? j : null
  } catch {
    return null
  }
}

/** Whether an installed engine's folder still holds what it needs (a file deleted by hand, a cleaner run). */
export function complete(dir) {
  return REQUIRED.every((r) => fs.existsSync(path.join(dir, ...r.split('/')))) && Boolean(readInfo(dir))
}

/** Where the complete source of the engine in `dir` is: its own (an installed one), else beside it (the bundled one, resources/). */
export function sourceOf(dir) {
  for (const d of [dir, path.dirname(dir)]) {
    const zip = path.join(d, 'engine-source.zip')
    if (fs.existsSync(zip)) return { zip, text: path.join(d, 'ENGINE-SOURCE.txt') }
  }
  return null
}

/**
 * A package installed: read and checked, unpacked into <enginesDir>/<commit>.part, every file written as its index
 * names it, renamed to <enginesDir>/<commit>, and made the active engine, not yet proven (it is dropped for the one
 * before it if it does not start). The engine running is not touched: the caller switches to it.
 *   allowUnsigned  install a package no key of this app signed (the person said yes to the warning)
 * EnginePackageError codes beyond readPackage's: 'unsigned' (not allowed), 'app' (needs a newer app), 'older'
 * (not newer than the bundled engine, which would be chosen over it, or than the installed engine in use).
 */
export async function installPackage({ file, keys, enginesDir, appVersion, bundled = null, allowUnsigned = false, now = () => new Date() }) {
  // Its size before it is read: a huge file is refused, not read whole into memory (AUDIT-2026-11-30 S2).
  if (fs.statSync(file).size > MAX_PACKED) refuse('format', 'The file is too large to be an engine package.')
  const bytes = fs.readFileSync(file)
  const { payload, signer, body, offsets, index } = await readPackage(bytes, keys)
  const about = { commit: payload.commit, date: payload.date, minApp: payload.minApp, signed: signer?.slot ?? null }
  if (!signer && !allowUnsigned) refuse('unsigned', "The engine package is not signed by the app's maker.")
  if (!appAtLeast(appVersion, payload.minApp)) refuse('app', `This engine needs Scan2CAD Local ${payload.minApp} or newer; this is ${appVersion}.`)
  if (bundled?.date && !(Date.parse(payload.date) > Date.parse(bundled.date))) {
    refuse('older', `This engine (${payload.commit.slice(0, 7)}, ${payload.date.slice(0, 10)}) is not newer than the one built into the app (${String(bundled.commit ?? '').slice(0, 7)}, ${bundled.date.slice(0, 10)}).`)
  }
  // Nor older than the installed engine in use: a signed old package would otherwise take a fix back out
  // (AUDIT-2026-11-30 S9). The same engine installed again (to repair its folder) is let through; "Use the built-in
  // engine" is the way back.
  const was = readActive(enginesDir)
  // Its date from its own signed index, as at start: one that would not be chosen is not compared with.
  if (was.active && was.active !== payload.commit && !was.failed[was.active] && complete(path.join(enginesDir, was.active))) {
    const inUse = checkFolder(path.join(enginesDir, was.active), was.active, keys).payload
    if (inUse && !(Date.parse(payload.date) > Date.parse(inUse.date))) {
      refuse('older', `This engine (${payload.commit.slice(0, 7)}, ${payload.date.slice(0, 10)}) is not newer than the engine update installed (${was.active.slice(0, 7)}, ${inUse.date.slice(0, 10)}).`)
    }
  }
  fs.mkdirSync(enginesDir, { recursive: true })
  const final = path.join(enginesDir, payload.commit)
  const part = `${final}.part`
  fs.rmSync(part, { recursive: true, force: true })
  try {
    for (const [i, f] of payload.files.entries()) {
      const to = path.join(part, ...f.path.split('/'))
      // Checked once more where it lands: inside the folder, whatever the path said.
      const rel = path.relative(part, to)
      if (rel.startsWith('..') || path.isAbsolute(rel)) refuse('damaged', `${f.path} would be written outside the engine folder.`)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.writeFileSync(to, body.subarray(offsets[i], offsets[i] + f.size))
    }
    fs.writeFileSync(path.join(part, INFO_FILE), `${JSON.stringify({ ...about, repository: payload.repository ?? null, installed: now().toISOString() }, null, 2)}\n`)
    fs.writeFileSync(path.join(part, INDEX_FILE), index)
    fs.rmSync(final, { recursive: true, force: true })
    fs.renameSync(part, final)
  } catch (err) {
    fs.rmSync(part, { recursive: true, force: true })
    throw err
  }
  const a = readActive(enginesDir)
  const failed = { ...a.failed }
  delete failed[payload.commit]
  const previous = a.active && a.active !== payload.commit && complete(path.join(enginesDir, a.active)) && !a.failed[a.active] ? a.active : a.previous !== payload.commit ? a.previous : null
  writeActive(enginesDir, { active: payload.commit, previous, proven: false, failed })
  prune(enginesDir)
  return { ...about, dir: final }
}

/** Engine folders other than the active and the previous one, and unpacking left half done, deleted. */
export function prune(enginesDir) {
  const a = readActive(enginesDir)
  let names
  try {
    names = fs.readdirSync(enginesDir)
  } catch {
    return
  }
  for (const name of names) {
    if (name === ACTIVE_FILE || name === a.active || name === a.previous) continue
    if (!COMMIT.test(name) && !/^[0-9a-f]{40}\.part$/.test(name)) continue
    try {
      fs.rmSync(path.join(enginesDir, name), { recursive: true, force: true })
    } catch {
      /* in use: next time */
    }
  }
}

/**
 * An installed engine's folder against the signed index kept in it (INDEX_FILE): the index is for this commit, its
 * signature is checked with the app's keys, and every file it names is there with its size and SHA-512. { payload,
 * signer } or { problem } (a few words for the log). A file the index does not name is not looked for.
 */
export function checkFolder(dir, commit, keys = []) {
  let outer
  try {
    outer = JSON.parse(fs.readFileSync(path.join(dir, INDEX_FILE), 'utf8'))
  } catch {
    return { problem: 'no signed index' }
  }
  if (!isIndex(outer)) return { problem: 'no signed index' }
  let signer
  try {
    signer = signerOf(outer, keys)
  } catch {
    return { problem: 'the signature does not match' }
  }
  let payload
  try {
    payload = JSON.parse(outer.payload)
  } catch {
    return { problem: 'the index is damaged' }
  }
  if (payloadProblems(payload).length || payload.commit !== commit) return { problem: 'the index is not this engine’s' }
  for (const f of payload.files) {
    const file = path.join(dir, ...f.path.split('/'))
    let size
    try {
      size = fs.statSync(file).size
    } catch {
      return { problem: `${f.path} is missing` }
    }
    // The size first: a file grown huge is not read.
    if (size !== f.size || !sameHash(fs.readFileSync(file), f.sha512)) return { problem: `${f.path} was changed` }
  }
  return { payload, signer }
}

/**
 * The engine to run: { dir, which: 'installed' | 'bundled', info, proven, reason }. The installed one when active.json
 * names one that did not fail, whose folder is complete, that runs with this app, and that is newer than the bundled
 * engine (an app update with a newer engine than the one downloaded uses its own), and whose files are still those of
 * the signed index kept beside them. Else the bundled engine, with the reason the installed one was passed over:
 * 'none', 'failed', 'incomplete', 'changed' (with `problem`), 'app', 'older'.
 *   keys  the app's keys (readKeys): an installed engine is "signed" only when one of them signed its index
 */
export function chooseEngine({ enginesDir, bundledDir, appVersion, keys = [] }) {
  const bundled = { dir: bundledDir, which: 'bundled', info: readInfo(bundledDir), proven: true }
  const a = readActive(enginesDir)
  if (!a.active) return { ...bundled, reason: 'none' }
  if (a.failed[a.active]) return { ...bundled, reason: 'failed', passedOver: a.active }
  const dir = path.join(enginesDir, a.active)
  if (!complete(dir)) return { ...bundled, reason: 'incomplete', passedOver: a.active }
  const checked = checkFolder(dir, a.active, keys)
  if (checked.problem) return { ...bundled, reason: 'changed', problem: checked.problem, passedOver: a.active }
  // Commit, date, oldest app and signer from the signed index; ENGINE.json only for when it was installed.
  const { payload, signer } = checked
  const info = { ...readInfo(dir), commit: payload.commit, date: payload.date, minApp: payload.minApp, repository: payload.repository ?? null, signed: signer?.slot ?? null }
  if (!appAtLeast(appVersion, info.minApp)) return { ...bundled, reason: 'app', passedOver: a.active }
  if (bundled.info?.date && !(Date.parse(info.date) > Date.parse(bundled.info.date))) return { ...bundled, reason: 'older', passedOver: a.active }
  return { dir, which: 'installed', info, proven: a.proven, reason: null }
}

/** The active engine started and paired: kept from now on, not dropped at the next failure to start. */
export function markProven(enginesDir, commit) {
  const a = readActive(enginesDir)
  if (a.active !== commit || a.proven) return
  writeActive(enginesDir, { ...a, proven: true })
}

/**
 * The active engine failed to start: marked so (it is not chosen again until installed again), and the one before it
 * made active when it is still there and did not fail; else none, so the bundled engine runs. The new active commit.
 */
export function markFailed(enginesDir, commit, reason) {
  const a = readActive(enginesDir)
  if (a.active !== commit) return a.active
  const failed = { ...a.failed, [commit]: String(reason ?? 'failed').slice(0, 300) }
  const back = a.previous && !failed[a.previous] && complete(path.join(enginesDir, a.previous)) ? a.previous : null
  // The one before was proven when it was replaced: it ran.
  writeActive(enginesDir, { active: back, previous: null, proven: Boolean(back), failed })
  return back
}

/** "Use the built-in engine": no engine active; the installed ones stay until the next install replaces them. */
export function useBundled(enginesDir) {
  const a = readActive(enginesDir)
  if (!a.active) return
  writeActive(enginesDir, { active: null, previous: a.active, proven: false, failed: a.failed })
}
