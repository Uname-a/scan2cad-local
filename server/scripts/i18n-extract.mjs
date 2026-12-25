#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Gather the app's English texts into public/locales/en.json (src/i18nextract.js),
// and say which texts each other language still lacks or no longer uses.
//   node scripts/i18n-extract.mjs          write en.json, report the languages
//   node scripts/i18n-extract.mjs --check  write nothing; fail if en.json is stale
import fs from 'node:fs'
import path from 'node:path'
import { extract, LOCALES_DIR } from '../src/i18nextract.js'
import { LANGUAGES } from '../public/i18n.js'
import { writeStudioTools } from './studio-tool-list.mjs'

const check = process.argv.includes('--check')
const { catalog, bad } = extract()
if (bad.length) {
  console.error('Texts that cannot be looked up (a template with ${} in t()):\n' + bad.join('\n'))
  process.exit(1)
}
const enFile = path.join(LOCALES_DIR, 'en.json')
const text = JSON.stringify(catalog, null, 2) + '\n'
const old = fs.existsSync(enFile) ? fs.readFileSync(enFile, 'utf8') : ''
if (check) {
  if (old.replace(/\r\n/g, '\n') !== text) {
    console.error('public/locales/en.json is out of date: run node scripts/i18n-extract.mjs')
    process.exit(1)
  }
} else {
  fs.mkdirSync(LOCALES_DIR, { recursive: true })
  fs.writeFileSync(enFile, text)
  await writeStudioTools()
}
const keys = Object.keys(catalog)
console.log(`${keys.length} texts`)
for (const { code } of LANGUAGES) {
  if (code === 'en') continue
  const f = path.join(LOCALES_DIR, `${code}.json`)
  const have = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
  const missing = keys.filter((k) => !(k in have))
  const unused = Object.keys(have).filter((k) => !(k in catalog))
  console.log(`${code}: ${missing.length} missing, ${unused.length} no longer used`)
}
