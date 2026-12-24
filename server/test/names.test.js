// SPDX-License-Identifier: AGPL-3.0-only
// Every control says what it is to who hears the window (STUDIO.md W66), as far as the files tell: the fields, lists,
// toolbars and pictures of both pages, the markup the modules write, what the arrow keys do in a row of tools, and that
// the contrast themes' rules come last in each style sheet, where they win.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = (name) => fs.readFileSync(path.join(PUBLIC, name), 'utf8').replace(/\r\n/g, '\n')
const NAMED = /\s(aria-label|aria-labelledby|title)="[^"]/
const idOf = (tag) => tag.match(/\sid="([^"]+)"/)?.[1]
const words = (html) => /[\p{L}\p{N}]/u.test(html.replace(/<[^>]*>/g, ''))

/** Whether the place at is inside a <label>: opened before it and not closed. */
const inLabel = (html, at) => html.lastIndexOf('<label', at) > html.lastIndexOf('</label>', at)

for (const name of ['index.html', 'studio.html']) {
  const page = read(name).replace(/<!--[\s\S]*?-->/g, '')
  const ids = new Set([...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
  const labelled = new Set([...page.matchAll(/<label\b[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]))
  test(`${name}: every field, toolbar, group and picture of a canvas has a name; what names or describes one is there`, () => {
    const mute = []
    for (const m of page.matchAll(/<(input|select|textarea)\b[^>]*>/g)) if (!/type="(hidden|file)"/.test(m[0]) && !NAMED.test(m[0]) && !inLabel(page, m.index) && !labelled.has(idOf(m[0]))) mute.push(m[0])
    for (const [tag] of page.matchAll(/<\w+\b[^>]*\srole="(toolbar|tablist|group|listbox|img|dialog|region)"[^>]*>/g)) if (!NAMED.test(tag)) mute.push(tag)
    assert.deepEqual(mute, [])
    // Those a script sets the id of are its own to check: s-tab-… and d-tab-….
    const lost = [...page.matchAll(/\saria-(?:labelledby|describedby|controls)="([^"]+)"/g)].flatMap((m) => m[1].split(' ')).filter((id) => !ids.has(id))
    assert.deepEqual(lost, [])
  })
}

/** The page's modules but what is not ours. */
const modules = fs.readdirSync(PUBLIC, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.js') && !/^(vendor|locales)\//.test(f))

test('the markup the modules write: no field without a name, no button that is a sign alone', () => {
  const mute = []
  let seen = 0
  for (const file of modules) {
    // What ${…} puts in counts as words, unless it is only a condition's attribute.
    const src = read(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')
    for (const m of src.matchAll(/<(input|select|textarea)\b(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^>$]|\$(?!\{))*>/g)) {
      seen++
      if (!/type="(hidden|file)"/.test(m[0]) && !NAMED.test(m[0]) && !inLabel(src, m.index) && !/\sid="/.test(m[0])) mute.push(`${file}: ${m[0].slice(0, 120)}`)
    }
    for (const m of src.matchAll(/(<button\b(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^>$]|\$(?!\{))*>)([^<$]*)<\/button>/g)) {
      seen++
      if (!NAMED.test(m[1]) && !words(m[2])) mute.push(`${file}: ${m[0].slice(0, 120)}`)
    }
  }
  assert.ok(seen > 30, `${seen} seen`)
  assert.deepEqual(mute, [])
})

test('the arrow keys in a row of tools: to the next and round at the ends, Home and End to the first and last', async () => {
  globalThis.document = { addEventListener() {} }
  globalThis.MutationObserver = class {}
  const { stepTo } = await import('../public/toolbarkeys.js')
  assert.equal(stepTo('ArrowRight', 0, 3), 1)
  assert.equal(stepTo('ArrowRight', 2, 3), 0)
  assert.equal(stepTo('ArrowLeft', 0, 3), 2)
  assert.equal(stepTo('Home', 2, 3), 0)
  assert.equal(stepTo('End', 0, 3), 2)
  assert.equal(stepTo('a', 0, 3), null)
  assert.equal(stepTo('End', 0, 0), null)
})

test('the contrast themes: one block, last in each style sheet, in the system’s colours alone', () => {
  for (const file of ['style.css', 'studio.css', 'studio/tools.css', 'studio/form.css', 'setup.css']) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    const parts = css.split('@media (forced-colors: active) {')
    assert.equal(parts.length, 2, `${file}: one block`)
    let deep = 1
    let end = 0
    while (deep) deep += { '{': 1, '}': -1 }[parts[1][end++]] ?? 0
    assert.equal(parts[1].slice(end).trim(), '', `${file}: nothing after it`)
    assert.doesNotMatch(parts[1], /#[0-9a-f]{3}\b|rgba?\(/i, file)
  }
})
