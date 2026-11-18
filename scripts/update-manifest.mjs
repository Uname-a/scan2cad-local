#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The update feed's manifest (AUDIT F1 L8, docs/updates.md): built from the installers, signed with the update key,
// and checked as the app will check it. desktop/updates.cjs defines the format and is used here, so the two agree.
//
//   node scripts/update-manifest.mjs build  --dir <installers> --out latest.unsigned.json [--version 0.6.0]
//                                           [--changelog CHANGELOG.md] [--base-url <url>] [--link <url>]
//   node scripts/update-manifest.mjs sign   --in latest.unsigned.json --key <private.pem> --out latest.json
//   node scripts/update-manifest.mjs verify --in latest.json [--dir <installers>]
//
// build    each installer's name, size and SHA-512, the version (desktop/package.json's unless given), and that
//          version's section of CHANGELOG.md as the notes. --base-url: where the installers will be downloaded from,
//          when not beside the manifest (a GitHub release's .../releases/download/v0.6.0/, say). --link: the page a
//          .deb install is sent to (and anyone else who wants to read more).
// sign     the payload signed with a private key (the passphrase asked for, or UPDATE_KEY_PASSPHRASE). Refused unless
//          the key is one of desktop/update-keys.json's: an app would refuse what it signs.
// verify   the signature against desktop/update-keys.json's keys and, with --dir, each installer's size and SHA-512.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const U = require('../desktop/updates.cjs')

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// SCANLOCAL_UPDATE_KEYS_FILE: another keys file, for a test.
const keysFile = process.env.SCANLOCAL_UPDATE_KEYS_FILE || path.join(repo, 'desktop', 'update-keys.json')
const builtIn = () => U.readUpdateConfig(JSON.parse(fs.readFileSync(keysFile, 'utf8')))

function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) out._.push(a)
    else {
      const k = a.slice(2)
      const v = argv[i + 1]
      ;(out[k] ??= []).push(v)
      i++
    }
  }
  const one = (k) => out[k]?.[out[k].length - 1]
  return { cmd: out._[0], one, all: (k) => out[k] ?? [] }
}

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

/** Which kind of installer a file is, by its name, for this version; null for any other file. */
function kindOf(name, version) {
  if (!name.includes(version)) return null
  if (/\.exe$/i.test(name) && !/\.blockmap$/i.test(name)) return 'win-nsis'
  if (/\.AppImage$/.test(name)) return 'linux-appimage'
  if (/\.deb$/.test(name)) return 'linux-deb'
  return null
}

async function build(a) {
  const dir = a.one('dir') ?? fail('build: --dir <the folder with the installers>')
  const version = a.one('version') ?? JSON.parse(fs.readFileSync(path.join(repo, 'desktop', 'package.json'), 'utf8')).version
  if (!U.parseVersion(version)) fail(`build: "${version}" is not a version`)
  const files = {}
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
  for (const f of walk(dir)) {
    const kind = kindOf(path.basename(f), version)
    if (!kind) continue
    if (files[kind]) fail(`build: two ${kind} installers for ${version}: ${files[kind].name} and ${path.basename(f)}`)
    const base = a.one('base-url')
    files[kind] = {
      name: path.basename(f),
      size: fs.statSync(f).size,
      sha512: await U.sha512File(f),
      ...(base ? { url: new URL(path.basename(f), base.endsWith('/') ? base : `${base}/`).href } : {}),
    }
  }
  if (!Object.keys(files).length) fail(`build: no installer for ${version} in ${dir}`)
  const changelog = a.one('changelog') ?? path.join(repo, 'CHANGELOG.md')
  const notes = fs.existsSync(changelog) ? U.changelogSection(fs.readFileSync(changelog, 'utf8'), version) : ''
  if (!notes) console.warn(`build: no "## ${version}" section in ${changelog}; the app will show no notes`)
  const payload = { app: U.APP_ID, version, released: new Date().toISOString().slice(0, 10), notes, ...(a.one('link') ? { link: a.one('link') } : {}), files }
  const bad = U.payloadProblems(payload)
  if (bad.length) fail(`build: the manifest would be refused: ${bad.join(', ')}`)
  return payload
}

async function privateKey(file) {
  const pem = fs.readFileSync(file, 'utf8')
  let passphrase = process.env.UPDATE_KEY_PASSPHRASE
  if (!passphrase && pem.includes('ENCRYPTED')) {
    const { askSecret } = await import('./update-secret.mjs')
    passphrase = await askSecret(`Passphrase for ${path.basename(file)}: `)
  }
  try {
    return crypto.createPrivateKey({ key: pem, passphrase })
  } catch {
    fail(`sign: could not open ${file}: a wrong passphrase, or not a private key`)
  }
}

async function sign(payloadText, keyFiles) {
  if (!keyFiles.length) fail('sign: --key <private.pem>')
  const keys = await Promise.all(keyFiles.map(privateKey))
  const known = builtIn().keys.map((k) => k.id)
  for (const [i, k] of keys.entries()) {
    const id = U.keyId(crypto.createPublicKey(k))
    if (!known.includes(id)) fail(`sign: ${keyFiles[i]} (${id}) is not a key in desktop/update-keys.json; the app would refuse what it signs`)
  }
  return U.signManifest(payloadText, keys)
}

async function verify(text, dir) {
  const v = U.verifyManifest(text, builtIn().keys)
  if (!v.ok) fail(`verify: refused (${v.reason}${v.detail ? `: ${v.detail}` : ''})`)
  console.log(`Signed by the ${v.slot} key (${v.keyId}): ${v.payload.app} ${v.payload.version}, ${Object.keys(v.payload.files).join(', ')}`)
  if (dir) {
    for (const [kind, f] of Object.entries(v.payload.files)) {
      const c = await U.checkFile(path.join(dir, f.name), f)
      if (!c.ok) fail(`verify: ${kind} ${f.name}: ${c.reason}`)
      console.log(`  ${f.name}: size and SHA-512 as signed`)
    }
  }
}

const a = args(process.argv.slice(2))
if (a.cmd === 'build') {
  const payload = await build(a)
  const out = a.one('out') ?? fail('build: --out <file>')
  const text = JSON.stringify(payload, null, 2)
  if (a.all('key').length) fs.writeFileSync(out, `${JSON.stringify(await sign(text, a.all('key')), null, 2)}\n`)
  else fs.writeFileSync(out, `${text}\n`)
  console.log(`${a.all('key').length ? 'Signed manifest' : 'Unsigned payload'} for ${payload.version}: ${out} (${Object.keys(payload.files).join(', ')})`)
} else if (a.cmd === 'sign') {
  const input = a.one('in') ?? fail('sign: --in <unsigned payload>')
  const out = a.one('out') ?? fail('sign: --out <file>')
  const text = fs.readFileSync(input, 'utf8').trim()
  const bad = U.payloadProblems(JSON.parse(text))
  if (bad.length) fail(`sign: the payload would be refused: ${bad.join(', ')}`)
  const m = await sign(text, a.all('key'))
  fs.writeFileSync(out, `${JSON.stringify(m, null, 2)}\n`)
  await verify(JSON.stringify(m), a.one('dir'))
  console.log(`Wrote ${out}`)
} else if (a.cmd === 'verify') {
  await verify(fs.readFileSync(a.one('in') ?? fail('verify: --in <manifest>'), 'utf8'), a.one('dir'))
} else {
  console.error('node scripts/update-manifest.mjs build|sign|verify … (see the top of this file)')
  process.exit(2)
}
