// SPDX-License-Identifier: AGPL-3.0-only
// The app's language on the server's side (the inspection report, the AI
// model's notes): the one chosen in Settings, else this computer's — the
// desktop app says which (SCANLOCAL_LOCALE, Electron's app.getLocale()), else
// the system's — else English. The texts are the page's (public/locales).

import fs from 'node:fs'
import path from 'node:path'
import { translator, pickLanguage, LANGUAGES } from '../public/i18n.js'
import { PUBLIC_DIR } from './config.js'

const cache = new Map()

/** This computer's languages, most wanted first. */
export function systemLanguages() {
  let intl = null
  try {
    intl = Intl.DateTimeFormat().resolvedOptions().locale
  } catch {
    /* none */
  }
  return [process.env.SCANLOCAL_LOCALE, intl, process.env.LANG?.split('.')[0]].filter(Boolean)
}

/** The language code to use, from the settings (ui.language: auto or a code). */
export function languageOf(settings) {
  return pickLanguage(settings?.ui?.language, systemLanguages())
}

/** The unit lengths are shown in, from the settings (ui.sizes): 'mm' or 'in' (public/lengths.js). */
export const sizesOf = (settings) => (settings?.ui?.sizes === 'in' ? 'in' : 'mm')

/** The English name of a language, for the AI model (it writes its notes in it). */
export function languageName(code) {
  const names = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', 'pt-BR': 'Brazilian Portuguese', pl: 'Polish', ja: 'Japanese', 'zh-CN': 'Simplified Chinese', ko: 'Korean' }
  return names[code] ?? LANGUAGES.find((l) => l.code === code)?.name ?? 'English'
}

/** t and tn in a language (public/i18n.js translator), its texts read once. */
export function translatorFor(code) {
  if (!cache.has(code)) {
    let texts = {}
    if (code !== 'en') {
      try {
        texts = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'locales', `${code}.json`), 'utf8'))
      } catch {
        /* English then */
      }
    }
    cache.set(code, translator(code, texts))
  }
  return cache.get(code)
}
