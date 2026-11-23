// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// An answer past the engine's answer limit, written to a file (spilled.js):
// read whole, the file taken away; the script tree reads a long tree whole.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { whole, wholeAnswer } from '../src/spilled.js'
import { readTree } from '../src/cadscript.js'

test('a spilled answer read whole and its file removed; any other answer as it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spilled-'))
  const file = path.join(dir, 'reverse_feature_list-1.json')
  fs.writeFileSync(file, JSON.stringify({ features: [{ id: 1 }, { id: 2 }] }))
  assert.deepEqual(wholeAnswer({ truncated: true, file, bytes: 40001, keys: ['features'] }), { features: [{ id: 1 }, { id: 2 }] })
  assert.equal(fs.existsSync(file), false)
  assert.equal(wholeAnswer({ truncated: true, file }), null, 'gone: nothing to read')
  const small = { features: [] }
  assert.equal(wholeAnswer(small), small)
  assert.equal(wholeAnswer(null), null)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a tool’s result with its answer whole: a section of 160 holes lists past the limit, and its regions are all there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spilled-'))
  const file = path.join(dir, 'reverse_feature_list-2.json')
  const regions = Array.from({ length: 161 }, (_, i) => ({ key: `${i}`, area: i ? 12.5 : 9000, holes: i ? 0 : 160 }))
  fs.writeFileSync(file, JSON.stringify({ id: 1, regions }))
  const r = whole({ json: { truncated: true, file, bytes: 90000 }, images: ['x'] })
  assert.equal(r.json.regions.length, 161)
  assert.deepEqual(r.images, ['x'])
  for (const other of [null, undefined, { json: null }, { json: { truncated: true } }, { json: { regions } }]) assert.equal(whole(other), other)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('the script tree reads a feature list written to a file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spilled-'))
  const file = path.join(dir, 'list.json')
  fs.writeFileSync(file, JSON.stringify({ features: [{ id: 1, kind: 'sketch', name: 'S' }] }))
  const call = async (name) => (name === 'reverse_feature_list' ? { json: { truncated: true, file } } : { json: name === 'reverse_parameter_list' ? { parameters: [] } : { elements: [] } })
  const tree = await readTree(call)
  assert.deepEqual(tree.features, [{ id: 1, kind: 'sketch', name: 'S' }])
  fs.rmSync(dir, { recursive: true, force: true })
})
