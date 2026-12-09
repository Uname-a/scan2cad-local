// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A clamp joined to the part (CLEANUP.md K75, src/cloud/fixture.js): a box
// standing on the base against the part, sharing no face with it, found by its
// shape; taken where the scan tells it apart (its colour), else kept and said
// as unsure; a part's own foot that shares its faces never taken.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LABEL, rawCloud } from '../bench/rawclouds.js'
import { box, cyl, diff, union } from '../bench/shapes.js'
import { keptOf, oneClick, sharesByLabel, writeScene } from '../bench/autoclean.js'
import { scorePieces } from '../src/cloud/clusters.js'
import { fixtureMask, joinedFixtures } from '../src/cloud/fixture.js'
import { selectionMask } from '../src/cloud/select.js'
import { stepsFor } from '../src/cloud/cleanpresets.js'
import { unsureText } from '../public/clean/unsure.js'

const bracket = union(box([0, 0, 0], [40, 30, 4]), box([0, 0, 0], [4, 30, 30]))
const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const found = (cloud) => joinedFixtures(cloud, scorePieces(cloud))

test('a box standing against the part: found by its shape, cut where its colour tells it apart', () => {
  const c = rawCloud(bracket, { spacing: 0.5, seed: 12, table: 'turntable', clamp: true })
  const f = found(c)
  assert.equal(f.length, 1, JSON.stringify(f))
  // On the clamp's top: x 40–48, 18 mm up.
  assert.ok(f[0].at[0] > 40 && f[0].at[0] < 48 && Math.abs(f[0].at[2] - 18) < 0.5, JSON.stringify(f[0].at))
  assert.deepEqual(f[0].apart, ['colour'])
  assert.equal(f[0].cut, true)
  assert.deepEqual(f[0].sides, { free: 3, contact: 1 })
  // The box takes the clamp, nothing of the part.
  const mask = fixtureMask(c, f)
  let part = 0
  let clamp = 0
  let clamps = 0
  for (let i = 0; i < c.count; i++) {
    if (c.labels[i] === LABEL.part) part += mask[i]
    if (c.labels[i] === LABEL.clamp) {
      clamps++
      clamp += mask[i]
    }
  }
  assert.equal(part, 0)
  assert.ok(clamp / clamps > 0.95, `${clamp} of ${clamps}`)
  // The same points select.js takes for the selection a delete step carries.
  assert.deepEqual(Array.from(selectionMask(f[0].selection, c)), Array.from(mask))
  // The same clamp with no colours: found, but kept.
  const grey = found({ ...c, colors: null })
  assert.equal(grey.length, 1)
  assert.equal(grey[0].cut, false)
  assert.deepEqual(grey[0].apart, [])
})

test('a lower clamp against a plate is found too; the parts alone give nothing', () => {
  const f = found(rawCloud(plate, { spacing: 0.5, seed: 3, table: 'table', clamp: true }))
  assert.equal(f.length, 1)
  assert.ok(f[0].at[0] > 60, JSON.stringify(f[0]))
  // An L bracket's foot and upright share their side faces; a stepped block its front and back; a plate, a boss.
  const stepped = union(box([0, 0, 0], [30, 20, 25]), box([30, 0, 0], [45, 20, 8]))
  const boss = union(box([-20, -15, 0], [20, 15, 6]), cyl('z', [0, 0, 0], 8, 0, 20))
  for (const [name, part] of Object.entries({ bracket, stepped, plate, boss })) {
    assert.deepEqual(found(rawCloud(part, { spacing: 0.5, seed: 5, table: 'table' })), [], name)
  }
  // With no base, nothing.
  assert.deepEqual(found(rawCloud(bracket, { spacing: 0.5, seed: 5, table: null })), [])
})

test("a part's own foot that shares no face reads as one by shape: found, never cut on shape alone", () => {
  const footed = union(cyl('z', [0, 0, 0], 10, 0, 30), box([8, -4, 0], [18, 4, 6]))
  const f = found(rawCloud(footed, { spacing: 0.5, seed: 6, table: 'table' }))
  assert.equal(f.length, 1)
  assert.equal(f[0].cut, false)
})

test('the one click takes a clamp told apart, and says so; a grey one it keeps and says it is unsure', async () => {
  const raw = rawCloud(bracket, { spacing: 0.5, seed: 12, table: 'turntable', clamp: true })
  const file = path.join(tmp, 'clamp.ply')
  writeScene(file, raw)
  const r = await oneClick(file)
  const by = sharesByLabel(raw, keptOf(raw, r.cleaned, 0.5))
  assert.ok(by.part.kept >= 0.995, JSON.stringify(by))
  assert.ok(by.clamp.kept < 0.05, JSON.stringify(by))
  assert.ok(r.log.some((l) => /a clamp against the part/.test(l)), r.log.join('\n'))
  assert.ok(r.log.some((l) => /^Unsure: a block against the part, [\d.]+ % of its size, taken as a clamp \(at 4\d\./.test(l)), r.log.join('\n'))
  // No colours: the clamp kept, said as a piece against the part, at the clamp.
  const greyFile = path.join(tmp, 'grey.ply')
  writeScene(greyFile, { ...raw, colors: null })
  const g = await oneClick(greyFile)
  const gby = sharesByLabel(raw, keptOf(raw, g.cleaned, 0.5))
  assert.ok(gby.part.kept >= 0.995 && gby.clamp.kept > 0.9, JSON.stringify(gby))
  assert.ok(g.log.some((l) => /^Unsure: a piece against the part kept, [\d.]+ % of its size: a clamp or a stand\? \(at 4\d\./.test(l)), g.log.join('\n'))
})

test('the clamp step goes with the base in a preset, and its words are said', () => {
  const step = { op: 'delete', params: { selection: { kind: 'all' }, fixture: true } }
  const check = { steps: [{ op: 'base', params: {} }, step, { op: 'strays', params: { strength: 'light' } }] }
  assert.deepEqual(stepsFor(check, { base: true, strays: 'auto' }).map((s) => s.op), ['base', 'delete', 'strays'])
  assert.deepEqual(stepsFor(check, { base: false, strays: 'auto' }).map((s) => s.op), ['strays'])
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
  assert.equal(unsureText({ why: 'clamp', share: 0.134 }, t), 'a block against the part, 13.4 % of its size, taken as a clamp')
})
