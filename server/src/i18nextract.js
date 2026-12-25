// SPDX-License-Identifier: AGPL-3.0-only
// Every English text the app shows, gathered from its sources into the
// catalogue the translations follow (public/locales/en.json): the page's HTML
// as public/i18n.js translatePage reads it, and the texts the code passes to
// t(), tn() and mark(). Run by scripts/i18n-extract.mjs; a test checks the
// catalogue is up to date and every language has every text.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { norm, ATTRS } from '../public/i18n.js'

const here = path.dirname(fileURLToPath(import.meta.url))
export const SERVER_DIR = path.resolve(here, '..')
export const LOCALES_DIR = path.join(SERVER_DIR, 'public', 'locales')

/** The files read: the pages, the page's scripts, and the server's and desktop's that show text. */
export function sources() {
  const pub = path.join(SERVER_DIR, 'public')
  // The window's parts are in folders of their own (app.js).
  // Studio's window (studio.html, studio/) is a page of its own, read where it is there.
  const js = ['.', 'app', 'tools', 'clean', 'studio'].filter((dir) => fs.existsSync(path.join(pub, dir))).flatMap((dir) =>
    fs
      .readdirSync(path.join(pub, dir))
      .filter((f) => f.endsWith('.js') && f !== 'i18n.js')
      .map((f) => path.join(pub, dir, f)),
  )
  // The scanner add-ons (src/capture): the core's words and each brand's own, wherever its files are.
  const capture = fs.readdirSync(path.join(SERVER_DIR, 'src', 'capture'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => path.join(SERVER_DIR, 'src', 'capture', f))
  const more = [...['inspection.js', 'drawing.js', 'sendcopy.js', 'report.js', 'scancheck.js', 'sureness.js', 'points.js', 'parttemp.js', 'cloud/cleanreport.js'].map((f) => path.join(SERVER_DIR, 'src', f)), ...capture, ...['main.cjs', 'updates.cjs', 'textmenu.cjs'].map((f) => path.join(SERVER_DIR, '..', 'desktop', f))].filter((f) => fs.existsSync(f))
  return { html: ['index.html', 'setup.html', 'studio.html'].map((f) => path.join(pub, f)).filter((f) => fs.existsSync(f)), js: [...js, ...more] }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: '\u00a0' }
const decode = (s) => s.replace(/&(#?\w+);/g, (m, e) => ENTITIES[e] ?? (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : m))
const VOID = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'source', 'wbr', 'area', 'col', 'embed', 'track'])
const wordy = (s) => /\p{L}{2,}/u.test(s)

/** The texts of a page: { text: html } (html only where an element is translated whole). */
export function htmlTexts(src) {
  const out = new Map()
  const add = (k, v = null) => {
    const key = norm(k)
    if (key && wordy(key) && !out.has(key)) out.set(key, v ?? key)
  }
  src = src.replace(/<!--[\s\S]*?-->/g, '')
  const title = src.match(/<title>([\s\S]*?)<\/title>/)
  if (title) add(decode(title[1]))
  const body = src.slice(src.search(/<body[\s>]/))
  const re = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g
  const stack = [] // { tag, skip, whole }
  let m
  const skipping = () => stack.some((s) => s.skip || s.whole)
  while ((m = re.exec(body))) {
    if (m[4] !== undefined) {
      if (!skipping()) add(decode(m[4]))
      continue
    }
    const [, close, rawTag, attrs] = m
    const tag = rawTag.toLowerCase()
    if (close) {
      // Close back to the matching tag.
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue
        const el = stack[i]
        stack.length = i
        if (el.whole && !skipping()) {
          const inner = body.slice(el.from, m.index)
          add(decode(inner.replace(/<[^>]+>/g, '')), norm(inner))
        }
        break
      }
      continue
    }
    const skip = /\sdata-i18n-skip\b/.test(attrs) || tag === 'script' || tag === 'style'
    if (!skip && !skipping()) {
      for (const a of ATTRS) {
        const v = attrs.match(new RegExp(`\\s${a}="([^"]*)"`))
        if (v) add(decode(v[1]))
      }
    }
    if (VOID.has(tag) || attrs.trim().endsWith('/')) continue
    stack.push({ tag, skip, whole: /\sdata-i18n-html\b/.test(attrs), from: m.index + m[0].length })
  }
  return out
}

const unescapeJs = (s) => s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (m, e) => (e[0] === 'u' ? String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16)) : { n: '\n', t: '\t' }[e] ?? e))
const STR = String.raw`(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|\`((?:\\.|[^\`\\])*)\`)`

/** The texts of a script: t('…'), mark('…') and tn(n, 'one', 'other'); the one form carries both. */
export function jsTexts(src) {
  const out = new Map()
  const bad = []
  const lit = (a, b, c) => {
    const s = a ?? b ?? c
    if (c !== undefined && c.includes('${')) bad.push(c)
    return unescapeJs(s)
  }
  for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])(?:tu?|mark)\(\s*${STR}`, 'g'))) {
    const s = lit(m[1], m[2], m[3])
    if (!out.has(s)) out.set(s, s)
  }
  for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])tnu?\([^,]+,\s*${STR}\s*,\s*${STR}`, 'g'))) {
    const one = lit(m[1], m[2], m[3])
    const other = lit(m[4], m[5], m[6])
    out.set(one, { one, other })
  }
  return { texts: out, bad }
}

/** The whole catalogue: { text: english }, sorted; and any text written so it cannot be looked up. */
export function extract() {
  const { html, js } = sources()
  const all = new Map()
  const bad = []
  for (const f of html) for (const [k, v] of htmlTexts(fs.readFileSync(f, 'utf8'))) if (!all.has(k)) all.set(k, v)
  for (const f of js) {
    const r = jsTexts(fs.readFileSync(f, 'utf8'))
    bad.push(...r.bad.map((b) => `${path.basename(f)}: \`${b.slice(0, 60)}\``))
    for (const [k, v] of r.texts) if (!all.has(k) || typeof v === 'object') all.set(k, v)
  }
  const catalog = Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  return { catalog, bad }
}

/** The {names} a text fills in. */
export const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
/** The tags a text carries (a sentence translated whole). */
export const tags = (s) => [...String(s).matchAll(/<\/?([a-z][\w-]*)/gi)].map((m) => m[0].toLowerCase()).sort()
