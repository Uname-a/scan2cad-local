#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// An engine update (docs/engine-updates.md): the Banana Scan engine engine.json pins, packed into one file that
// Scan2CAD Local installs from Settings → Updates without a new installer. server/src/enginepack.js defines the format
// and is used here, so the two agree.
//
//   node scripts/engine-package.mjs build  --key <private.pem> [--key …] [--out <folder>] [--min-app 0.12.0]
//   node scripts/engine-package.mjs build  --unsigned [--out <folder>]
//   node scripts/engine-package.mjs verify --in <file.s2c-engine>
//
// build    engine/ checked as the installer build checks it (desktop/build/after-pack.cjs): no uncommitted changes, at the
//          commit engine.json pins, built (scripts/setup.ps1). Its built page, its agent server with the packages it
//          runs with (as the installer filters them), its licence, and its complete source for that commit
//          (engine-source.zip, ENGINE-SOURCE.txt) go in, signed with the update key (the passphrase asked for, or
//          UPDATE_KEY_PASSPHRASE). A key that is not one of desktop/update-keys.json's is refused: the app would take
//          the package for someone else's. --min-app: the oldest app it runs with (default: desktop/package.json's
//          version). --out: default dist-desktop/. --unsigned: for a test; the app warns before installing it.
// verify   a package read and checked as the app reads it: its signature against desktop/update-keys.json, and each file.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const P = await import(pathToFileURL(path.join(repo, 'server', 'src', 'enginepack.js')).href)
const { keep } = require('../desktop/build/after-pack.cjs')
// SCANLOCAL_UPDATE_KEYS_FILE / SCANLOCAL_ENGINE_SRC: other keys and another engine checkout, for a test.
const keysFile = process.env.SCANLOCAL_UPDATE_KEYS_FILE || path.join(repo, 'desktop', 'update-keys.json')
const engine = process.env.SCANLOCAL_ENGINE_SRC || path.join(repo, 'engine')
const pinFile = process.env.SCANLOCAL_ENGINE_PIN || path.join(repo, 'engine.json')
const appKeys = () => P.readKeys(JSON.parse(fs.readFileSync(keysFile, 'utf8')).keys)

function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) out._.push(a)
    else if (a === '--unsigned') out.unsigned = [true]
    else (out[a.slice(2)] ??= []).push(argv[++i])
  }
  return { cmd: out._[0], one: (k) => out[k]?.at(-1), all: (k) => out[k] ?? [] }
}

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

const git = (...a) => execFileSync('git', ['-C', engine, ...a], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 })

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
    fail(`build: could not open ${file}: a wrong passphrase, or not a private key`)
  }
}

/** Every file under `from` that `keep` lets through, copied to `to`. */
function copyTree(from, to, filter = () => true) {
  if (!fs.existsSync(from)) fail(`build: ${from} is missing: run scripts/setup.ps1 first`)
  fs.cpSync(from, to, { recursive: true, dereference: true, filter: (p) => filter(p) })
}

async function build(a) {
  const unsigned = Boolean(a.one('unsigned'))
  const keyFiles = a.all('key')
  if (!unsigned && !keyFiles.length) fail('build: --key <private.pem> (or --unsigned, for a test)')
  const keys = unsigned ? [] : await Promise.all(keyFiles.map(privateKey))
  const known = appKeys().map((k) => k.id)
  for (const [i, k] of keys.entries()) {
    const id = P.keyId(crypto.createPublicKey(k))
    if (!known.includes(id)) fail(`build: ${keyFiles[i]} (${id}) is not a key in desktop/update-keys.json; the app would take the package for someone else's`)
  }

  // As the installer build checks it: the source bundled must be the source of what ships.
  const dirty = git('status', '--porcelain', '--untracked-files=no').toString().trim()
  if (dirty) fail(`build: engine/ has uncommitted changes; commit them first, or the bundled source would not match:\n${dirty}`)
  const commit = git('rev-parse', 'HEAD').toString().trim()
  const pin = JSON.parse(fs.readFileSync(pinFile, 'utf8'))
  if (commit !== pin.commit) fail(`build: engine/ is at ${commit}, but engine.json pins ${pin.commit}. Run scripts/setup.ps1, or move the pin on purpose and test.`)
  if (!fs.existsSync(path.join(engine, 'dist', 'index.html'))) fail('build: engine/dist is not built: run scripts/setup.ps1 first')
  const date = git('show', '-s', '--format=%cI', 'HEAD').toString().trim()
  const minApp = a.one('min-app') ?? JSON.parse(fs.readFileSync(path.join(repo, 'desktop', 'package.json'), 'utf8')).version

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-engine-'))
  try {
    copyTree(path.join(engine, 'dist'), path.join(stage, 'dist'))
    const mcp = path.join(engine, 'mcp')
    for (const part of ['bin', 'src']) copyTree(path.join(mcp, part), path.join(stage, 'mcp', part))
    for (const f of ['package.json', 'LICENSE']) if (fs.existsSync(path.join(mcp, f))) fs.copyFileSync(path.join(mcp, f), path.join(stage, 'mcp', f))
    copyTree(path.join(mcp, 'node_modules'), path.join(stage, 'mcp', 'node_modules'), keep)
    fs.copyFileSync(path.join(engine, 'LICENSE'), path.join(stage, 'LICENSE'))
    fs.writeFileSync(path.join(stage, 'engine-source.zip'), git('archive', '--format=zip', `--prefix=banana-scan-${commit.slice(0, 7)}/`, 'HEAD'))
    fs.writeFileSync(
      path.join(stage, 'ENGINE-SOURCE.txt'),
      [
        'Banana Scan — the engine Scan2CAD Local runs as a separate program — is free software',
        'under the GNU Affero General Public License v3 (LICENSE, beside this file).',
        '',
        `Version of this engine update: commit ${commit}`,
        'Complete corresponding source: engine-source.zip, beside this file, and',
        `${String(pin.repository).replace(/\.git$/, '')}/tree/${commit}`,
        '',
      ].join('\n'),
    )
    const { bytes, payload } = await P.packFolder(stage, { commit, date, minApp, repository: pin.repository }, { keys })
    const outDir = path.resolve(a.one('out') ?? path.join(repo, 'dist-desktop'))
    fs.mkdirSync(outDir, { recursive: true })
    const out = path.join(outDir, `Banana-Scan-${commit.slice(0, 7)}${P.EXT}`)
    fs.writeFileSync(out, bytes)
    console.log(`${unsigned ? 'Unsigned' : 'Signed'} engine package: ${out}`)
    console.log(`  Banana Scan ${commit} (${date}), ${payload.files.length} files, ${(bytes.length / 1024 ** 2).toFixed(1)} MB; runs with Scan2CAD Local ${minApp} and newer`)
    await verify(out)
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

async function verify(file) {
  try {
    const { payload, signer } = await P.readPackage(fs.readFileSync(file), appKeys())
    console.log(`Checked: ${signer ? `signed by the ${signer.slot} key (${signer.id})` : "NOT signed by a key of the app: it warns before installing it"}; every file as its index says.`)
    return payload
  } catch (err) {
    fail(`verify: refused (${err.code ?? 'error'}): ${err.message}`)
  }
}

const a = args(process.argv.slice(2))
if (a.cmd === 'build') await build(a)
else if (a.cmd === 'verify') await verify(a.one('in') ?? fail('verify: --in <file.s2c-engine>'))
else {
  console.error('node scripts/engine-package.mjs build|verify … (see the top of this file)')
  process.exit(2)
}
