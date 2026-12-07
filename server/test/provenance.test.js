// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Where the part comes from: each face measured, partial or inferred from the
// part-side readings, summed by feature; what was omitted from the scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { evenSample, classOf, tally, omittedOf, partProvenance } from '../src/provenance.js'
import { renderReport } from '../src/report.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-prov-'))

/** A part-side deviation PLY as Banana Scan writes it; NaN rows not measured. */
function writePly(file, rows) {
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const body = Buffer.alloc(rows.length * 17)
  rows.forEach(([x, y, z, d], i) => {
    body.writeFloatLE(x, i * 17)
    body.writeFloatLE(y, i * 17 + 4)
    body.writeFloatLE(z, i * 17 + 8)
    body.writeFloatLE(Number.isNaN(d) ? 0 : d, i * 17 + 12)
    body.writeUInt8(Number.isNaN(d) ? 0 : 1, i * 17 + 16)
  })
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'latin1'), body]))
}

test('an even sample, and each face’s class from its share within T and its share with scan near', () => {
  assert.deepEqual(evenSample(3, 10), [0, 1, 2])
  assert.deepEqual(evenSample(10, 4), [0, 2, 5, 7])
  assert.equal(classOf({ n: 10, seen: 10, backed: 8 }), 'measured')
  assert.equal(classOf({ n: 10, seen: 1, backed: 1 }), 'inferred')
  assert.equal(classOf({ n: 10, seen: 10, backed: 3 }), 'partial', 'scanned, but off by more than T')
  assert.equal(classOf({ n: 10, seen: 5, backed: 5 }), 'partial', 'half scanned')
  assert.equal(classOf({ n: 0, seen: 0, backed: 0 }), 'unread')
})

test('faces summed by feature', () => {
  const face = (key, feature) => ({ key, index: Number(key.split('/')[1]), kind: 'plane', feature })
  const s = (value, f) => ({ value, face: f })
  const top = face('2/0', 'Body'), bottom = face('2/1', 'Body'), bore = face('2/2', 'Bore')
  const samples = [
    ...Array(9).fill(s(0.01, top)), s(0.5, top), // top: 9 of 10 within T → measured
    ...Array(10).fill(s(NaN, bottom)), // bottom: unseen → inferred
    ...Array(5).fill(s(0.05, bore)), ...Array(5).fill(s(NaN, bore)), // bore: half → partial
    s(0.01, null), // a point the probe found no face for: left out
  ]
  const t = tally(samples, 0.1)
  assert.deepEqual(t.faces, { measured: 1, partial: 1, inferred: 1 })
  assert.equal(t.samples, 30)
  assert.equal(t.backedPct, 46.7)
  assert.equal(t.inferredPct, 50)
  const body = t.byFeature.find((g) => g.feature === 'Body')
  assert.deepEqual(body, { feature: 'Body', faces: 2, measured: 1, partial: 0, inferred: 1, backedPct: 45, inferredPct: 50 })
})

test('omitted: the model’s skipped regions, marker dots, areas marked to ignore', () => {
  const o = omittedOf({
    agent: { finish: { skipped: [{ region: 'Recycling mark', reason: 'lettering' }] } },
    markers: [{}, {}],
    hints: [{ kind: 'ignore', used: true, radius: 5, point: [1, 2, 3], text: 'putty' }, { kind: 'ignore', used: false, radius: 2, point: [0, 0, 0] }, { kind: 'feature', point: [0, 0, 0] }],
  })
  assert.deepEqual(o.map((x) => x.what), ['Recycling mark', '2 marker dots', 'the scan within 5 mm of (1.0, 2.0, 3.0)'])
})

test('the part probed in batches, written to provenance.json and reported', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  // 300 readings: x < 100 on the top (scanned), the rest the underside (no scan).
  writePly(path.join(dir, 'deviation-reference.ply'), Array.from({ length: 300 }, (_, i) => [i, 0, 0, i < 100 ? 0.02 : NaN]))
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push(args.points.length)
    return { json: { points: args.points.map((p) => ({ body: { id: 2 }, face: { index: p[0] < 100 ? 0 : 1, kind: 'plane', madeBy: { name: p[0] < 100 ? 'Top' : 'Underside' } } })) } }
  }
  const pv = await partProvenance({ dir, T: 0.1, result: {}, tryCall })
  assert.deepEqual(calls, [100, 100, 100], 'at most 100 points a probe')
  assert.deepEqual(pv.faces, { measured: 1, partial: 0, inferred: 1 })
  assert.equal(pv.inferredPct, 66.7)
  assert.ok(fs.existsSync(path.join(dir, 'provenance.json')))
  assert.equal(await partProvenance({ dir: tmp, T: 0.1, result: {}, tryCall }), null, 'no readings: none')
  const md = renderReport({ name: 'p', status: 'done', route: 'agent', prep: [], warnings: [], tolerance: { T: 0.1 }, review: {}, provenance: pv })
  assert.match(md, /## Where the part comes from/)
  assert.match(md, /33\.3 % of the part’s surface lies within ±0\.1 mm of the scan, and 66\.7 % has no scan near it/)
  assert.match(md, /\| Underside \| 1 \| 0 \| 0 \| 1 \| 0 % \| 100 % \|/)
})

test('a probe the agent server cut short is asked again in halves', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  writePly(path.join(dir, 'deviation-reference.ply'), Array.from({ length: 100 }, (_, i) => [i, 0, 0, 0.01]))
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push(args.points.length)
    if (args.points.length > 50) {
      const spilled = path.join(dir, 'out', 'banana-scan-work', 'reverse_body_probe-1.json')
      fs.mkdirSync(path.dirname(spilled), { recursive: true })
      fs.writeFileSync(spilled, '{}')
      return { json: { truncated: true, file: spilled } }
    }
    return { json: { points: args.points.map(() => ({ body: { id: 2 }, face: { index: 0, kind: 'plane', madeBy: { name: 'Top' } } })) } }
  }
  const pv = await partProvenance({ dir, T: 0.1, result: {}, tryCall })
  assert.deepEqual(calls, [100, 50, 50])
  assert.ok(!fs.existsSync(path.join(dir, 'out', 'banana-scan-work', 'reverse_body_probe-1.json')), 'the cut answer saved beside the part is taken away')
  assert.equal(pv.samples, 100)
})
