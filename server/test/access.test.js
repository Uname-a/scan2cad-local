// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The window for everyone (PLAN UX-10), as far as its files tell: the colours text is written in are read easily on what
// they are written on, in both themes; every dialog has a name; no id is used twice.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const css = fs.readFileSync(path.join(PUBLIC, 'style.css'), 'utf8')
const page = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')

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

test('every dialog has a name, and no id is used twice', () => {
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual([...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))], [])
  const dialogs = [...page.matchAll(/<dialog\b[^>]*>/g)].map((m) => m[0])
  assert.ok(dialogs.length >= 9)
  for (const d of dialogs) {
    const by = d.match(/aria-labelledby="([^"]+)"/)?.[1]
    assert.ok(by && ids.includes(by), `${d}: no name`)
  }
})
