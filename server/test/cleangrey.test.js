// SPDX-License-Identifier: AGPL-3.0-only
// The grey of a cleanup's points under Windows' contrast themes (public/clean/grey.js, STUDIO.md W66).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { greyNow } from '../public/clean/grey.js'

const page = (...on) => (globalThis.matchMedia = (q) => ({ matches: on.some((x) => q.includes(x)) }))
/** How far a colour stands out from white (WCAG): its parts are linear already. */
const onWhite = ([r, g, b]) => 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)

test('dark on a light contrast theme, as ever on the others and with none', () => {
  page('forced-colors', 'light')
  assert.ok(onWhite(greyNow()) > 4.5)
  const dark = greyNow()
  page('forced-colors')
  assert.notDeepEqual(greyNow(), dark, 'a dark contrast theme')
  page('light')
  assert.notDeepEqual(greyNow(), dark, 'no contrast theme')
})
