#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Makes the Ed25519 key pairs that sign the app's updates (AUDIT F1 L8, docs/updates.md): the one in use and a spare
// (docs/licensing-plan.md decision 11). Each private key is written encrypted with a passphrase you choose, to a
// folder outside this repository; the public keys go into desktop/update-keys.json, which is committed. Run it once.
//
//   node scripts/make-update-key.mjs [--out <folder>] [--slot current|spare|both]
//
// --out      where the private keys go (default: ~/Scan2CAD-update-keys). Refused inside the repository.
// --slot     which to make (default both). A slot already filled in is never replaced: empty it by hand first
//            (only when replacing a leaked key, docs/updates.md).
// The passphrase is asked for twice, not shown; UPDATE_KEY_PASSPHRASE gives it instead (a script, not by hand).
// Nothing secret is printed: only the public keys and where the private ones were written.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { askSecret } from './update-secret.mjs'

const require = createRequire(import.meta.url)
const { publicKeyText, keyId } = require('../desktop/updates.cjs')

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// SCANLOCAL_UPDATE_KEYS_FILE: another keys file, for a test.
const keysFile = process.env.SCANLOCAL_UPDATE_KEYS_FILE || path.join(repo, 'desktop', 'update-keys.json')

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const out = path.resolve(arg('out', path.join(os.homedir(), 'Scan2CAD-update-keys')))
const which = arg('slot', 'both')
const slots = which === 'both' ? ['current', 'spare'] : [which]
if (!slots.every((s) => s === 'current' || s === 'spare')) {
  console.error('--slot is current, spare or both')
  process.exit(2)
}
const inside = path.relative(repo, out)
if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
  console.error(`Refused: ${out} is inside the repository. Private keys go elsewhere (--out).`)
  process.exit(2)
}

const config = JSON.parse(fs.readFileSync(keysFile, 'utf8'))
config.keys ??= {}
const filled = slots.filter((s) => config.keys[s])
if (filled.length) {
  console.error(`Refused: desktop/update-keys.json already has a ${filled.join(' and a ')} key. Empty the slot first, only to replace a leaked key (docs/updates.md).`)
  process.exit(2)
}
for (const s of slots) {
  const f = path.join(out, `scan2cad-update-${s}.pem`)
  if (fs.existsSync(f)) {
    console.error(`Refused: ${f} exists. Move it away first; a private key is never overwritten.`)
    process.exit(2)
  }
}

let passphrase = process.env.UPDATE_KEY_PASSPHRASE
if (!passphrase) {
  passphrase = await askSecret('Passphrase for the private keys (12 characters or more): ')
  if ((await askSecret('Again: ')) !== passphrase) {
    console.error('The two passphrases differ; nothing was made.')
    process.exit(1)
  }
}
if (passphrase.length < 12) {
  console.error('The passphrase is shorter than 12 characters; nothing was made.')
  process.exit(1)
}

fs.mkdirSync(out, { recursive: true, mode: 0o700 })
for (const s of slots) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase })
  const f = path.join(out, `scan2cad-update-${s}.pem`)
  fs.writeFileSync(f, pem, { mode: 0o600, flag: 'wx' })
  config.keys[s] = publicKeyText(publicKey)
  console.log(`${s}: private key written to ${f} (encrypted); public key ${keyId(publicKey)}:\n  ${config.keys[s]}`)
}
fs.writeFileSync(keysFile, `${JSON.stringify(config, null, 2)}\n`)
console.log(`\nThe public keys are in desktop/update-keys.json: commit it, and set its "feed" (docs/updates.md).`)
console.log(`Now: keep the private keys and the passphrase in your password manager, with one offline backup.`)
if (slots.includes('spare')) console.log(`Move the spare's file off this computer: it is used only if the current key leaks.`)
