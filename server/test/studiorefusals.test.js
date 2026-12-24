// SPDX-License-Identifier: AGPL-3.0-only
// What the engine would not do in Studio, kept and counted (PARITY.md X2):
// what of a call's answer is a failure, the file beside the part, the report
// and its CSV over several parts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { failuresOf, keepRefusals, readRefusals, REFUSALS_FILE, refusalsCsv, refusalsReport } from '../src/studiorefusals.js'

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-refusals-'))

test('a refusal, a feature that does not build and one it broke are failures; a stop and a good answer are none', () => {
  const features = [{ id: 4, name: 'Shell 1', kind: 'shell' }]
  assert.deepEqual(failuresOf('reverse_feature_add', { feature: { kind: 'fillet' } }, { ok: true, json: { feature: { id: 9, status: 'ok' } } }, features), [])
  assert.deepEqual(failuresOf('reverse_feature_add', {}, { ok: false, stopped: true, error: 'Stopped.' }), [])
  const no = failuresOf('reverse_feature_update', { feature: 4 }, { ok: false, error: 'Wall too thick.' }, features)
  assert.deepEqual(no.map((x) => [x.outcome, x.kind, x.words]), [['refused', 'shell', 'Wall too thick.']])
  const bad = failuresOf('reverse_feature_add', { feature: { kind: 'fillet' } }, { ok: true, json: { feature: { id: 9, name: 'Round 1', kind: 'fillet' }, result: { status: 'failed', message: 'Too large.' }, failed: [{ id: 9, name: 'Round 1', message: 'Too large.' }, { id: 4, name: 'Shell 1', message: 'No face.' }] } }, features)
  assert.deepEqual(bad.map((x) => [x.outcome, x.kind, x.name, x.words]), [['failed', 'fillet', 'Round 1', 'Too large.'], ['broke', 'shell', 'Shell 1', 'No face.']])
  assert.equal(failuresOf('reverse_feature_add', {}, { ok: false, lost: true, error: 'x' })[0].outcome, 'lost')
})

test('each is a line beside the part, its long lists cut short; a line spoilt loses only itself', () => {
  const d = dir()
  keepRefusals(d, [{ outcome: 'refused', tool: 'element_fit_marked', kind: null, name: null, words: 'No.' }], { at: '2026-12-24T10:00:00Z', ms: 1200, args: { vertices: Array.from({ length: 5000 }, (_, i) => i) } })
  fs.appendFileSync(path.join(d, REFUSALS_FILE), '{"at":\n')
  keepRefusals(d, [{ outcome: 'failed', tool: 'reverse_feature_add', kind: 'shell', name: 'Shell 1', words: '=1+1, “no”' }], { at: '2026-12-24T11:00:00Z', ms: 5, by: 'AI model' })
  keepRefusals(d, [], {})
  const got = readRefusals(d)
  assert.equal(got.length, 2)
  assert.deepEqual(got[0].fields.vertices, [0, 1, 2, 3, 4, 5, '… 5000 in all'])
  assert.deepEqual([got[1].by, got[1].ms], ['AI model', 5])
  // A folder that is gone loses the line, not the step.
  keepRefusals(path.join(d, 'gone'), [{ outcome: 'refused', words: '' }], { at: 'x' })
})

test('the report counts by operation over all the parts, the most first; the CSV holds each', () => {
  const [a, b, none] = [dir(), dir(), dir()]
  const add = (d, kind, at) => keepRefusals(d, [{ outcome: 'failed', tool: 'reverse_feature_add', kind, name: `${kind} 1`, words: 'It did not build.' }], { at, ms: 100 })
  add(a, 'fillet', '2026-12-24T10:00:00Z')
  add(b, 'fillet', '2026-12-24T12:00:00Z')
  add(b, 'shell', '2026-12-24T11:00:00Z')
  const parts = [{ id: 'j1', name: 'Bracket', dir: a }, { id: 'j2', name: 'Cover', dir: b }, { id: 'j3', name: 'New', dir: none }]
  const r = refusalsReport(parts)
  assert.equal(r.total, 3)
  assert.deepEqual(r.operations.map((o) => [o.operation, o.count, o.parts, o.last]), [['fillet', 2, 2, '2026-12-24T12:00:00Z'], ['shell', 1, 1, '2026-12-24T11:00:00Z']])
  assert.deepEqual(r.refusals.map((x) => [x.part, x.feature]), [['Cover', 'fillet 1'], ['Cover', 'shell 1'], ['Bracket', 'fillet 1']])
  const csv = refusalsCsv(parts).trim().split('\r\n')
  assert.equal(csv.length, 4)
  assert.match(csv[1], /^2026-12-24T12:00:00Z,Cover,fillet,reverse_feature_add,failed,fillet 1,It did not build\.,100,by hand/)
})
