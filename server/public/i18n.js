// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app in the person's language. English is the source: a text is looked
// up by its English words in locales/<code>.json, and shown in English where a
// language has no entry. The page's own HTML is translated as it stands (its
// text, and its placeholders, titles and labels); what the scripts write goes
// through t() and tn(). src/i18nextract.js gathers every text into
// locales/en.json, and a test holds the other languages to it.
//
// Used by the page, and by the server and the desktop app (the inspection
// report, the tray menu): nothing here needs a browser until translatePage.

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'pl', name: 'Polski' },
  { code: 'ja', name: '日本語' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'ko', name: '한국어' },
]

/**
 * The language to show: the one chosen, else ('auto' or unknown) the first of
 * the person's preferred languages the app has (by its main part, so de-AT is
 * German and pt-PT Portuguese), else English.
 */
export function pickLanguage(chosen, preferred = []) {
  const codes = LANGUAGES.map((l) => l.code)
  if (chosen && chosen !== 'auto' && codes.includes(chosen)) return chosen
  for (const p of preferred) {
    if (!p) continue
    const exact = codes.find((c) => c.toLowerCase() === String(p).toLowerCase())
    if (exact) return exact
    const base = String(p).toLowerCase().split(/[-_]/)[0]
    const near = codes.find((c) => c.toLowerCase().split('-')[0] === base)
    if (near) return near
  }
  return 'en'
}

/** A text as looked up: its whitespace run together and trimmed. */
export const norm = (s) => String(s).replace(/\s+/g, ' ').trim()

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k]))) : s)

/**
 * The texts of one language (code, and its catalogue as read from
 * locales/<code>.json): t(english, vars), and tn(n, one, other, vars) for a
 * count, in the plural form the language takes for n (Polish has three).
 * {name} is filled from vars, {n} with the count.
 */
export function translator(code = 'en', texts = {}) {
  const rules = new Intl.PluralRules(code)
  return {
    lang: code,
    t(key, vars) {
      const v = texts[key]
      return fill(typeof v === 'string' && v ? v : key, vars)
    },
    tn(n, one, other, vars) {
      const v = texts[one]
      let s
      if (v && typeof v === 'object') s = v[rules.select(n)] ?? v.other
      else if (typeof v === 'string' && v) s = v
      if (!s) s = n === 1 ? one : other
      return fill(s, { n, ...vars })
    },
  }
}

// The page's language (one at a time).
let lang = 'en'
let catalog = {}
let current = translator()

/** Use this language's texts on the page. */
export function setCatalog(code, texts) {
  lang = code
  catalog = texts ?? {}
  current = translator(code, catalog)
}
export const language = () => lang
/** A text in the page's language: its English, {name} filled from vars. */
export const t = (key, vars) => current.t(key, vars)
/** A text with a count in the page's language: tn(n, one, other, vars). */
export const tn = (n, one, other, vars) => current.tn(n, one, other, vars)

/** A text kept in English where it is written and translated where it is shown (t(text) then). */
export const mark = (s) => s

// ---- the page

/** The attributes that carry words. */
export const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'label']

/**
 * Translate the page as it stands: each text, and the attributes with words.
 * An element marked data-i18n-html is translated whole, its markup with it (a
 * sentence with a bold word in it); data-i18n-skip leaves an element as it is.
 */
export function translatePage(root = document.body) {
  if (lang === 'en') return
  const has = (k) => typeof catalog[k] === 'string' && catalog[k] !== ''
  const walk = (el) => {
    if (el.hasAttribute('data-i18n-skip') || /^(SCRIPT|STYLE)$/.test(el.tagName)) return
    for (const a of ATTRS) {
      const v = el.getAttribute(a)
      if (v && has(norm(v))) el.setAttribute(a, catalog[norm(v)])
    }
    if (el.hasAttribute('data-i18n-html')) {
      const key = norm(el.textContent)
      if (has(key)) el.innerHTML = catalog[key]
      return
    }
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) {
        const key = norm(n.nodeValue)
        if (key && has(key)) {
          const lead = n.nodeValue.match(/^\s*/)[0]
          const trail = n.nodeValue.match(/\s*$/)[0]
          n.nodeValue = lead + catalog[key] + trail
        }
      } else if (n.nodeType === 1) walk(n)
    }
  }
  walk(root)
  if (has(norm(document.title))) document.title = catalog[norm(document.title)]
}

/** Read and use a language's texts (the page): English needs none. */
export async function loadLanguage(code) {
  let texts = {}
  if (code !== 'en') {
    try {
      const r = await fetch(`/locales/${code}.json`)
      if (r.ok) texts = await r.json()
    } catch {
      /* English then */
    }
  }
  setCatalog(code, texts)
  document.documentElement.lang = code
}
