// SPDX-License-Identifier: AGPL-3.0-only
// What the page says to a screen reader (public/say.js, STUDIO.md W66): a text is said once, however often it is drawn.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { write } from '../public/say.js'

test('a text is written only where it is another one', () => {
  let text = 'Paused'
  const written = []
  const el = { get textContent() { return text }, set textContent(v) { written.push((text = v)) } }
  write(el, 'Paused')
  write(el, 'Paused · 1 waiting')
  write(el, 'Paused · 1 waiting')
  assert.deepEqual(written, ['Paused · 1 waiting'])
})

test('the queue strip is said without its buttons, whose words changed with it', () => {
  const page = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const strip = page.slice(page.indexOf('id="q-strip"'), page.indexOf('class="list-top"'))
  assert.doesNotMatch(strip.slice(0, strip.indexOf('>')), /role=/)
  assert.match(strip, /<span class="q-text" role="status">/)
  assert.doesNotMatch(strip.slice(strip.indexOf('role="status"'), strip.indexOf('q-acts')), /<button/)
})
