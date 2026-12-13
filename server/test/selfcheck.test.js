// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The one click checking itself (CLEANUP.md K75): a step that took part of
// the part tried again a gentler way and the gentler kept; a piece left
// against the part said, with its place; the words in every language.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { addStep, importScans, readState, replay, writeState } from '../src/cloud/clean.js'
import { gentler, selfCheck } from '../src/cloud/selfcheck.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { BUILT_IN } from '../src/cloud/cleanpresets.js'
import { unsureText } from '../public/clean/unsure.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'selfcheck-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

function job(name, cloud) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const file = path.join(dir, 'input', 'scan.ply')
  writeCloudPly(file, cloud, { withNormals: true })
  return { dir, file }
}

test('a step that took part of the part is tried again gentler, and the gentler kept', () => {
  const { dir, file } = job('harsh', rawCloud(plate, { spacing: 0.5, seed: 31, table: null }))
  const scans = importScans(dir, [file])
  let state = { ...readState(dir), scans }
  // A box deleted over a quarter of the plate, as a wrong step would.
  state = addStep(state, { op: 'delete', params: { selection: { kind: 'box', min: [-1, -1, -1], max: [15, 41, 9] } }, by: 'app' }).state
  state.current = replay(dir, state)
  writeState(dir, state)
  const lines = []
  const r = selfCheck(dir, state, { log: (l) => lines.push(l) })
  assert.ok(r.tried.length >= 1, JSON.stringify(r))
  assert.ok(r.tried[0].was < 0.99 && r.tried[0].now > r.tried[0].was, JSON.stringify(r.tried))
  assert.equal(r.changes.length, r.tried.filter((x) => x.kept).length)
  assert.equal(r.changes[0].id, state.steps[0].id)
  assert.ok(r.partKept > r.tried[0].was)
  assert.ok(lines.some((l) => l.startsWith('Tried again: delete off') && l.endsWith(': kept')), lines.join('\n'))
})

test('gentler: each step a way softer, or none', () => {
  assert.equal(gentler({ op: 'strays', params: { strength: 'medium' } }).params.strength, 'light')
  // The strands (hair) go off first, the strength kept.
  assert.deepEqual(gentler({ op: 'strays', params: { strength: 'strong', hair: true } }).params, { strength: 'strong', hair: false })
  assert.equal(gentler({ op: 'strays', params: { strength: 'light' } }).enabled, false)
  assert.deepEqual(gentler({ op: 'isolate', params: { rate: 15, keep: [[0, 0, 0]], remove: [[1, 1, 1]] } }).params.remove, [])
  assert.equal(gentler({ op: 'isolate', params: { rate: 15, remove: [] } }).params.rate, 5)
  assert.equal(gentler({ op: 'base', params: {} }).enabled, false)
  assert.equal(gentler({ op: 'smooth', params: { strength: 0.5 } }), null)
})

test('the one click unattended: a piece standing apart kept is said unsure, with its place; the report says it', async () => {
  // The plate on a table, and beside it, 3 mm off its +x side, a block standing on the table, a quarter of the plate's
  // size: too large for isolation to take, and on the base, so not named as a piece apart to take.
  const a = rawCloud(plate, { spacing: 0.5, seed: 32, table: 'table' })
  const b = rawCloud(box([63, 5, 0], [75, 35, 10]), { spacing: 0.5, seed: 33, table: null })
  const cat = (k, per) => (a[k] && b[k] ? Float32Array.from([...a[k].subarray(0, a.count * per), ...b[k].subarray(0, b.count * per)]) : undefined)
  const both = { positions: cat('positions', 3), normals: cat('normals', 3), colors: Uint8Array.from([...a.colors.subarray(0, 3 * a.count), ...b.colors.subarray(0, 3 * b.count)]), labels: Uint8Array.from([...a.labels, ...b.labels]), count: a.count + b.count }
  const { dir } = job('against', both)
  const lines = []
  await runClean({ dir, name: 'against', cleanPreset: { ...BUILT_IN.find((p) => p.id === 'standard'), mesh: false } }, { log: (l) => lines.push(l), stage: () => {} })
  const st = readState(dir)
  assert.ok(st.preset.partKept >= 0.99, JSON.stringify(st.preset))
  const apart = st.preset.unsure.find((u) => u.why === 'apart')
  assert.ok(apart, JSON.stringify(st.preset.unsure))
  assert.ok(apart.at[0] > 62 && apart.at[0] < 76, JSON.stringify(apart))
  assert.ok(lines.some((l) => /^Unsure: a piece apart from the part kept/.test(l)), lines.join('\n'))
  const html = reportHtml(reportOf(st, { name: 'against' }), { lang: 'en' })
  assert.match(html, /Checked by itself/)
  assert.match(html, /a piece apart from the part kept, [\d.]+ % of its size/)
})

test('what hangs off the part, one piece with it (a strip, a stand), is said with its place; a part alone says nothing', () => {
  // A block seen from above, and a flat strip off one side of its foot, joined to it: no base (it runs out one side
  // only), so the cleanup's steps keep it, one piece with the block.
  const sample = (shape, seed) => rawCloud(shape, { spacing: 0.5, seed, table: null })
  const block = sample(box([-15, -10, 0], [15, 10, 15]), 41)
  const keepTop = (c) => {
    // The face it stands on unseen.
    const keep = []
    for (let i = 0; i < c.count; i++) if (!(c.normals[3 * i + 2] < -0.9 && c.positions[3 * i + 2] < 0.01)) keep.push(i)
    const pick = (a, per) => Float32Array.from(keep.flatMap((i) => Array.from(a.subarray(per * i, per * i + per))))
    return { positions: pick(c.positions, 3), normals: pick(c.normals, 3), count: keep.length }
  }
  const part = keepTop(block)
  const P = Array.from(part.positions)
  const N = Array.from(part.normals)
  for (let x = 15.25; x < 50; x += 0.5) for (let y = -8; y < 8; y += 0.5) {
    P.push(x, y, 0)
    N.push(0, 0, 1)
  }
  const run = (name, cloud) => {
    const { dir, file } = job(name, cloud)
    const state = { ...readState(dir), scans: importScans(dir, [file]) }
    state.current = replay(dir, state)
    writeState(dir, state)
    return selfCheck(dir, state)
  }
  const r = run('hangs', { positions: Float32Array.from(P), normals: Float32Array.from(N), count: P.length / 3 })
  const said = r.unsure.find((u) => u.why === 'against')
  assert.ok(said, JSON.stringify(r.unsure))
  assert.ok(said.at[0] > 15, `on the strip: ${JSON.stringify(said)}`)
  assert.ok(said.share > 0.1 && said.share < 1, JSON.stringify(said))
  const alone = run('alone', part)
  assert.equal(alone.unsure.filter((u) => u.why === 'against').length, 0, JSON.stringify(alone.unsure))
})

test('unsure words: each said, numbers as percentages', () => {
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
  assert.equal(unsureText({ why: 'lost', share: 0.0123 }, t), '1.2 % of the part went with the steps')
  assert.equal(unsureText({ why: 'taken', share: 0.611 }, t), 'a piece apart from the part, 61.1 % of its size, taken')
  assert.equal(unsureText({ why: 'which' }, t), 'the part told from another piece nearly its size')
})
