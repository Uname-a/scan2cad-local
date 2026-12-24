// SPDX-License-Identifier: AGPL-3.0-only
// The count under the cleanup's view (public/clean/countline.js, STUDIO.md W75).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { countWords } from '../public/clean/countline.js'

const n = (x) => Number(x).toLocaleString()

test('the points are counted, and the triangles while the tools act on the mesh', () => {
  assert.equal(countWords({ sample: { count: 1200, total: 1200 } }), `${n(1200)} points`)
  assert.equal(countWords({ sample: { count: 600000, total: 2200000 } }), `${n(600000)} of ${n(2200000)} points shown`)
  assert.equal(countWords({ sample: { count: 600000, total: 700000 }, place: true }), `${n(600000)} of the ${n(700000)} points here`)
  assert.equal(countWords({ mesh: 45210, sample: { count: 600000, total: 2200000 } }), `${n(45210)} triangles`)
  assert.equal(countWords({ mesh: 1 }), '1 triangle')
  assert.equal(countWords({}), '')
})

test('the line is written again when the tools turn to the mesh, and when another mesh is shown', () => {
  const page = fs.readFileSync(new URL('../public/clean/workspace.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const fn = (name) => page.match(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\{\\n[\\s\\S]*?^\\}`, 'm'))[0]
  assert.match(fn('setTarget'), /\n {2}status\(\)\n\}$/)
  assert.match(fn('loadMesh'), /targetShown\(\)\n {2}status\(\)\n\}$/)
})
