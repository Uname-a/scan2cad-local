// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scan taken from Revo Scan, cleaned (CAPTURE.md Y13): the scan check looks
// for marker dots at the size Revo Scan's marker list records, says where the
// points read otherwise than the distance Revo Scan fused at, and the
// cleanup's report says what the scan was made with.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkCloud } from '../src/cloud/analyse.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { readState } from '../src/cloud/clean.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'
import { renderReport } from '../src/report.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-revoclean-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const capture = { from: 'revopoint', software: 'Revo Scan', version: '6.1', kind: 'cloud', spacing: 0.2, edge: null, mode: 'laser', modeCode: 2, halfDepth: false, own: { accuracy: 1, surface: 2 }, markers: true, globalMarkers: false, markerMm: 6, calibration: null }

async function job(name, withCapture) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  if (withCapture) fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ id: name, name, capture }))
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), rawCloud(box([0, 0, 0], [60, 40, 8]), { spacing: 0.4, seed: 5, table: 'table', markers: [{ d: 6, n: 2 }, { d: 3, n: 2 }] }))
  await runClean({ dir, name, capture: withCapture ? capture : null }, { log: () => {}, stage: () => {} })
  return dir
}

test("the check takes Revo Scan's marker size and point distance; the report says what the scan was made with", async () => {
  const plain = checkCloud(await job('plain', false))
  const fromRevo = checkCloud(await job('revo', true))
  const sizes = (c) => c.steps.find((s) => s.op === 'markers')?.params.sizes ?? []
  assert.ok(sizes(plain).includes(3), JSON.stringify(plain.steps))
  assert.deepEqual(sizes(fromRevo), [6])
  assert.equal(plain.stated, null)
  assert.equal(fromRevo.stated, 0.2)
  assert.equal(fromRevo.markerMm, 6)
  assert.ok(fromRevo.words.some((w) => /^fused by Revo Scan at 0\.2 mm, its points now about 0\.\d+ mm apart$/.test(w)), fromRevo.words.join(' | '))
  assert.ok(!plain.words.some((w) => w.startsWith('fused by Revo Scan')))

  const r = reportOf(readState(path.join(tmp, 'revo')), { name: 'revo', capture })
  assert.equal(r.capture.markerMm, 6)
  assert.match(reportHtml(r), /Scanned with Revo Scan 6\.1; laser lines \(line type 2\); on markers of 6 mm; fused at 0\.2 mm/)
  assert.doesNotMatch(reportHtml(reportOf(readState(path.join(tmp, 'plain')), { name: 'plain' })), /Scanned with/)

  // The part's report, a row of its own.
  const part = { name: 'bracket', status: 'done', route: 'profile', scanFile: 'bracket.stl', tolerance: { T: 0.2, why: 'x' }, review: { withinT: 99 }, prep: [], warnings: [], finished: '2026-11-17T10:00:00Z' }
  assert.match(renderReport({ ...part, capture }), /\| Scanned with \| Revo Scan 6\.1; laser lines \(line type 2\); on markers of 6 mm; fused at 0\.2 mm; Revo Scan's own settings: accuracy 1, surface 2 \|/)
  assert.doesNotMatch(renderReport(part), /Scanned with/)
})
