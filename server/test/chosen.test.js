// SPDX-License-Identifier: AGPL-3.0-only
// The sizes a sketch was given that no scan said, kept and told (PARITY.md X14, src/chosen.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chosenIn, chosenWords, noteChosen } from '../src/chosen.js'

const t = (s, a = {}) => s.replace(/\{(\w+)\}/g, (_, k) => a[k])

test('kept a sketch at a time; only what the part still has is told, each in a line', async (ctx) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chosen-'))
  ctx.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.deepEqual(await chosenIn(dir, () => assert.fail('nothing to ask')), [])
  noteChosen(dir, { sketch: 4, chosen: [{ id: 20, kind: 'length', how: 'round', v: 48, was: 48.03 }, { id: 21, kind: 'horizontal', how: 'relation', was: 0.01 }, { id: 22, kind: 'diameter', how: 'standard', v: 6.6, was: 6.55, label: 'M6 clearance, medium (ISO 273)' }] })
  noteChosen(dir, { sketch: 4, chosen: [{ id: 20, kind: 'length', how: 'round', v: 48.5, was: 48.03 }] })
  noteChosen(dir, { sketch: 9, chosen: [{ id: 1, kind: 'radius', how: 'round', v: 5, was: 5.01 }] })
  const part = { 4: { kind: 'sketch', name: 'Outline', sketch: { constraints: [{ id: 20, kind: 'length', value: 48.5 }, { id: 21, kind: 'horizontal' }, { id: 22, kind: 'diameter', value: 7 }] } } }
  const got = await chosenIn(dir, async (_, { feature }) => (part[feature] ? { json: part[feature] } : null))
  assert.deepEqual(got.map((c) => [c.sketch, c.id]), [['Outline', 21], ['Outline', 20]], 'one given another size since, and a sketch that is gone, are not')
  assert.deepEqual(chosenWords([...got, { sketch: 'A', kind: 'diameter', how: 'standard', v: 6.6, was: 6.55, label: 'M6' }], t), ['Outline: a length taken as 48.5 mm, the round size; the scan reads 48.03 mm.', 'A: a diameter taken as 6.6 mm, M6; the scan reads 6.55 mm.', 'Outline: held level, upright, square or on a plane of the part where the scan cannot tell it from that, 1 times.'])
  assert.throws(() => noteChosen(dir, { sketch: 4, chosen: [{ id: 'x', how: 'round', kind: 'length' }] }), /number/)
})
