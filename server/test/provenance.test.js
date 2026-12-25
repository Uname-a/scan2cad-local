// SPDX-License-Identifier: AGPL-3.0-only
// Where the part comes from: each face measured, partial or inferred from the
// part-side readings, summed by feature; what was omitted from the scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { evenSample, classOf, tally, omittedOf, partProvenance } from '../src/provenance.js'
import { packFaces } from '../src/stepfaces.js'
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

/** A square in the plane z, 0 to 100 along x and y, as one face of a part's faces.bin. */
const square = (z, n) => ({ positions: [0, 0, z, 100, 0, z, 100, 100, z, 0, 100, z], indices: [0, 1, 2, 0, 2, 3].map((i) => i + 4 * n), face: { kind: 'plane', area: 1e4, at: [50, 50, z], way: [0, 0, 1], meets: [], tris: [2 * n, 2] } })
const facesFile = (dir, by) => {
  const s = [square(0, 0), square(8, 1)]
  const file = path.join(dir, 'faces.bin')
  fs.writeFileSync(file, packFaces({ faces: s.map((x, i) => ({ ...x.face, ...(by[i] === null ? {} : { by: by[i] }) })), positions: Float32Array.from(s.flatMap((x) => x.positions)), normals: new Float32Array(24), indices: Uint32Array.from(s.flatMap((x) => x.indices)), edges: new Float32Array(0) }))
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ features: [{ id: 3, name: 'Underside' }, { id: 4, name: 'Top' }] }))
  return file
}

test('the faces read off the part’s own STEP, the engine asked only for a feature it does not name', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  // The top scanned, the underside not; the readings a few hundredths off the faces, as the engine's triangles are.
  writePly(path.join(dir, 'deviation-reference.ply'), Array.from({ length: 300 }, (_, i) => [(i % 100) + 0.5, 40, i % 3 ? 7.97 : 0.02, i % 3 ? 0.02 : NaN]))
  const calls = []
  const tryCall = async (tool, { points }) => {
    calls.push(points.length)
    return { json: { points: points.map((p) => ({ body: { id: 2 }, face: { index: 0, kind: 'plane', madeBy: { name: p[2] > 4 ? 'Top' : 'Underside' } } })) } }
  }
  const pv = await partProvenance({ dir, T: 0.1, result: {}, tryCall, faces: async () => facesFile(dir, [3, 4]) })
  assert.deepEqual(calls, [], 'no point asked of the engine')
  assert.deepEqual(pv.byFeature.map((g) => [g.feature, g.measured, g.inferred, g.backedPct]), [['Underside', 0, 1, 0], ['Top', 1, 0, 100]])
  assert.equal(pv.samples, 300)
  const named = await partProvenance({ dir, T: 0.1, result: {}, tryCall, faces: async () => facesFile(dir, [3, null]) })
  assert.deepEqual(calls, [1], 'one point of the face with no feature known')
  assert.deepEqual(named.byFeature, pv.byFeature)
  // A STEP of another part (moved, or changed since): the engine is asked, as without one.
  calls.length = 0
  writePly(path.join(dir, 'deviation-reference.ply'), Array.from({ length: 300 }, (_, i) => [i % 100, 40, i % 3 ? 9 : 1, 0.02]))
  assert.equal((await partProvenance({ dir, T: 0.1, result: {}, tryCall, faces: async () => facesFile(dir, [3, 4]) })).samples, 300)
  assert.deepEqual(calls, [100, 100, 100])
  const failed = await partProvenance({ dir, T: 0.1, result: {}, tryCall, faces: async () => Promise.reject(new Error('no STEP')) })
  assert.equal(failed.samples, 300)
})

test('a part whose points the engine is slow to read: stopped at a minute, what was read spread over it, and said', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  writePly(path.join(dir, 'deviation-reference.ply'), Array.from({ length: 2500 }, (_, i) => [i, 0, 0, 0.01]))
  let clock = 0
  const seen = []
  const logs = []
  const tryCall = async (tool, { points }) => {
    clock += 150 * points.length
    seen.push(...points.map((p) => p[0]))
    return { json: { points: points.map(() => ({ body: { id: 2 }, face: { index: 0, kind: 'plane', madeBy: { name: 'Thread' } } })) } }
  }
  const pv = await partProvenance({ dir, T: 0.1, result: {}, tryCall, log: (m) => logs.push(m), now: () => clock })
  assert.equal(pv.samples, 500)
  assert.ok(Math.min(...seen) < 25 && Math.max(...seen) > 2450)
  assert.ok(Array.from({ length: 25 }, (_, k) => seen.filter((x) => x >= 100 * k && x < 100 * (k + 1)).length).every((c) => c === 20), 'as many from every part of it')
  assert.match(logs[0], /read at 500 of 2500 points.*0\.15 s a point/)
})
