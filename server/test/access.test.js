// SPDX-License-Identifier: AGPL-3.0-only
// The window for everyone (PLAN UX-10), as far as its files tell: the colours text is written in are read easily on what
// they are written on, in both themes; every dialog and every button of a picture alone has a name; no id is used twice.
// Studio's window (studio.html; STUDIO.md W39) is held to the same.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const css = fs.readFileSync(path.join(PUBLIC, 'style.css'), 'utf8')
const PAGES = ['index.html', 'studio.html'].map((name) => ({ name, page: fs.readFileSync(path.join(PUBLIC, name), 'utf8').replace(/<!--[\s\S]*?-->/g, '') }))

/** The colours a block of :root sets. */
const tokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
const roots = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => tokens(m[1]))
const THEMES = { light: roots[0], dark: { ...roots[0], ...roots[1] } }
function colour(theme, name) {
  let v = THEMES[theme][name]
  for (let m; (m = v?.match(/^var\(--([\w-]+)\)$/)); ) v = THEMES[theme][m[1]]
  assert.match(v ?? '', /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, `--${name} in ${theme}`)
  const h = v.length === 4 ? [...v.slice(1)].map((c) => c + c).join('') : v.slice(1)
  return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16))
}
const lum = (c) => {
  const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

test('text is read easily on what it is written on: 4.5 to 1, in both themes', () => {
  const on = {
    ink: ['bg', 'panel', 'soft', 'ok-soft', 'warn-soft', 'bad-soft'],
    dim: ['bg', 'panel'],
    link: ['bg', 'panel', 'soft'],
    ok: ['panel', 'bg'],
    warn: ['panel', 'bg', 'soft', 'warn-soft'],
    bad: ['panel', 'bg', 'bad-soft'],
    'accent-ink': ['accent'],
  }
  const low = []
  for (const theme of Object.keys(THEMES))
    for (const [text, grounds] of Object.entries(on))
      for (const g of grounds) {
        const r = ratio(colour(theme, text), colour(theme, g))
        if (r < 4.5) low.push(`${theme}: --${text} on --${g} ${r.toFixed(2)}`)
      }
  assert.deepEqual(low, [])
})

test('Studio’s own styles: every colour is one of the app’s, and text in it is read as easily, on whatever of the grounds it stands', () => {
  let read = 0
  const wrong = []
  for (const file of ['studio.css', 'studio/tools.css', 'studio/form.css']) {
    // But the contrast themes' rules, last in each: the system's colours, held to by names.test.js.
    const own = fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('@media (forced-colors: active)')[0]
    for (const [, sel, body] of own.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const rule = Object.fromEntries(body.split(';').map((d) => d.split(/:(.*)/s).map((x) => x?.trim())).filter((d) => d[1]))
      for (const [k, v] of Object.entries(rule)) if (k !== 'box-shadow' && /#[0-9a-f]{3}|\brgba?\(|\bhsla?\(/i.test(v)) wrong.push(`${file} ${sel.trim()}: ${k} ${v} is of one theme alone`)
      const text = rule.color?.match(/^var\(--([\w-]+)\)$/)?.[1]
      if (rule.color && !text && rule.color !== 'inherit') wrong.push(`${file} ${sel.trim()}: color ${rule.color}`)
      if (!text) continue
      read++
      const ground = rule.background?.match(/^var\(--([\w-]+)\)$/)?.[1]
      // Where the rule sets no ground of its own: the window, a panel, a row picked.
      for (const theme of Object.keys(THEMES))
        for (const g of ground ? [ground] : ['bg', 'panel', 'soft']) {
          const r = ratio(colour(theme, text), colour(theme, g))
          if (r < 4.5) wrong.push(`${file} ${sel.trim()}: ${theme}: --${text} on --${g} ${r.toFixed(2)}`)
        }
    }
  }
  assert.deepEqual(wrong, [])
  assert.ok(read > 30, 'the colours were read')
})

for (const { name, page } of PAGES)
  test(`${name}: every dialog has a name, and so has every button without words; no id is used twice`, () => {
    const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    assert.deepEqual([...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))], [])
    const dialogs = [...page.matchAll(/<dialog\b[^>]*>/g)].map((m) => m[0])
    assert.ok(dialogs.length >= (name === 'index.html' ? 9 : 3))
    for (const d of dialogs) {
      const by = d.match(/aria-labelledby="([^"]+)"/)?.[1]
      // Studio's search is a field alone, with no heading to be named by.
      assert.ok(by ? ids.includes(by) : name === 'studio.html' && /aria-label="[^"]+"/.test(d), `${d}: no name`)
    }
    const buttons = [...page.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g)]
    assert.ok(buttons.length > 15)
    // An empty one with no icon has its words from a script.
    const drawn = buttons.filter(([, tag, words]) => /\sdata-icon=/.test(tag) || words.trim())
    const mute = drawn.filter(([, tag, words]) => !/[\p{L}\p{N}]/u.test(words.replace(/<[^>]*>/g, '')) && !/\s(aria-label|aria-labelledby|title)="[^"]+"/.test(tag)).map((m) => m[1])
    assert.deepEqual(mute, [], 'a button that is only a picture says what it does')
  })
