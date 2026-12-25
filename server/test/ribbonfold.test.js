// SPDX-License-Identifier: AGPL-3.0-only
// Studio's ribbon in a window it is wider than (public/studio/ribbonfold.js), and what turns while the engine works.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

globalThis.location ??= { hash: '#job=j1' }
const { toShut } = await import('../public/studio/ribbonfold.js')

const groups = [{ open: 500, shut: 70 }, { open: 400, shut: 70 }, { open: 60, shut: 70 }, { open: 200, shut: 70 }]

test('the last groups that do not fit are shut, as many as it takes', () => {
  assert.deepEqual([...toShut(groups, 1160)], [])
  assert.deepEqual([...toShut(groups, 1159)], [3])
  assert.deepEqual([...toShut(groups, 1000)], [3, 1], 'one of one tool saves nothing: it stays as it is')
  assert.deepEqual([...toShut(groups, 100)], [3, 1, 0], 'and with no room at all the rest is scrolled to')
})

test('what turns in Studio while the engine works turns in steps: at every frame it has the whole window drawn, 3D view and all', () => {
  const dir = path.join(import.meta.dirname, '..', 'public')
  for (const file of ['studio.css', ...fs.readdirSync(path.join(dir, 'studio')).filter((f) => f.endsWith('.css')).map((f) => `studio/${f}`)])
    for (const [rule] of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/animation:[^;}]*\binfinite\b[^;}]*/g)) assert.match(rule, /steps\(\d+\)/, `${file}: ${rule}`)
})
