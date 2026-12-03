// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// How sure the scan itself is (CAPTURE.md Y20): a fused cloud's frames and
// scatter read into its own scatter, the share one frame alone saw, and where
// the frames disagree by more than a third of the tolerance; the tolerance
// reading taking that scatter in place of a guess; the scan check's warnings
// and the reports' line; the reading off the service's thread from a fused
// PLY; and the cleanup view given it with its points.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { surenessOf, surenessWarnings, surenessWords, unsureLimit, unsurePlaces } from '../src/sureness.js'
import { keepsSureness, openSurenessApart } from '../src/scanwork.js'
import { fusedPly } from '../src/capture/fuse.js'
import { packPoints } from '../src/cloud/cleanjobs.js'
import { writePly } from '../src/cloud/clean.js'
import { chooseTolerance } from '../src/pipeline.js'
import { renderReport } from '../src/report.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)

const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))

/**
 * A plate 100 × 50 mm, a point a millimetre: every point seen by three frames that disagree by 0.01 mm, but a corner
 * of 10 × 5 mm where they disagree by 0.2 mm and a strip of 100 × 5 mm seen by one frame only.
 */
function plate() {
  const pts = []
  for (let x = 0; x < 100; x++) for (let y = 0; y < 50; y++) pts.push([x, y])
  const n = pts.length
  const positions = new Float32Array(3 * n)
  const normals = new Float32Array(3 * n)
  const frames = new Uint16Array(n)
  const angle = new Float32Array(n)
  const scatter = new Float32Array(n)
  pts.forEach(([x, y], i) => {
    positions.set([x, y, 0], 3 * i)
    normals.set([0, 0, 1], 3 * i)
    const corner = x >= 90 && y >= 45
    const strip = y < 5
    frames[i] = strip ? 1 : 3
    scatter[i] = strip ? 0 : corner ? 0.2 : 0.01
    angle[i] = 10
  })
  return { count: n, positions, normals, frames, angle, scatter }
}

test('a fused cloud read: its own scatter, what one frame alone saw, and where its frames disagree', () => {
  const c = plate()
  const s = surenessOf(c)
  assert.deepEqual(s, { points: 5000, onePct: 10, checked: 4500, medianMm: 0.01, p95Mm: 0.01 })
  // A third of ±0.1 mm: the corner, its 50 points of the 4,500 seen twice or more, in one place.
  assert.equal(unsureLimit(0.1), 0.033)
  const u = unsurePlaces(c, unsureLimit(0.1))
  assert.equal(u.pct, 1.1)
  assert.equal(u.places.length, 1)
  assert.deepEqual(u.places[0].at, [94.5, 47, 0])
  assert.deepEqual([u.places[0].mm, u.places[0].pct], [0.2, 100])
  // At ±1 mm nothing is unsure; a cloud without them is none of this.
  assert.deepEqual(unsurePlaces(c, unsureLimit(1)), { limitMm: 0.333, pct: 0, places: [] })
  assert.equal(surenessOf({ count: 3, positions: new Float32Array(9) }), null)
  // Every point seen once: nothing read, said so.
  assert.equal(surenessOf({ ...c, frames: new Uint16Array(c.count).fill(1) }).medianMm, null)
})

test('the tolerance reading takes the scatter the frames read over a guess from the mesh', () => {
  const qa = { noise: { median: 0.01 } }
  // The mesh's roughness says 0.01 mm; the frames say 0.05: ±0.15 mm, and why.
  const t = chooseTolerance({ qa, sureness: { medianMm: 0.05 } })
  assert.deepEqual([t.T, t.widened, t.fromFrames], [0.15, true, true])
  assert.match(t.why, /as the frames that saw each point disagreed, is 0\.05 mm \(3 σ = 0\.15 mm\)/)
  const ideal = chooseTolerance({ qa: { noise: { median: 0.08 } }, sureness: { medianMm: 0.012 } })
  assert.deepEqual([ideal.T, ideal.fromFrames], [0.1, true])
  // No frames' reading, or none of a point seen twice: the mesh's, as before. A tolerance given stands.
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.05 } } }).fromFrames, undefined)
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.05 } }, sureness: { medianMm: null } }).T, 0.15)
  assert.equal(chooseTolerance({ jobTolerance: 0.2, qa, sureness: { medianMm: 0.05 } }).T, 0.2)
})

test('the scan check warns where the frames disagree or one alone saw it; the reports say how sure the scan is', () => {
  const c = plate()
  const sure = { ...surenessOf(c), unsure: unsurePlaces(c, unsureLimit(0.1)) }
  // 1.1 % unsure and 10 % by one frame: under both lines, no warning.
  assert.deepEqual(surenessWarnings(sure), [])
  const worse = { ...sure, onePct: 60, unsure: { ...sure.unsure, pct: 12 } }
  const w = surenessWarnings(worse)
  assert.deepEqual(
    w.map((x) => x.kind),
    ['unsure', 'one-frame'],
  )
  assert.equal(w[0].text, 'The frames that saw the scan disagree by more than 0.033 mm over 12 % of it, most at (94.5, 47, 0) mm: the scan is least sure there, and so is anything read there.')
  assert.equal(en(w[0].say.key, w[0].say.vars), w[0].text)
  assert.equal(surenessWarnings(null).length, 0)
  assert.equal(surenessWords(sure, en), 'The frames that saw each point disagreed by 0.01 mm at the median, 0.01 mm at the 95th percentile; 10 % of it was seen by one frame only. More than 0.033 mm, a third of the tolerance, over 1.1 % of it: (94.5, 47, 0) mm, 0.2 mm.')
  // In the part's report, under the scan check.
  const md = renderReport({ name: 'plate', status: 'done', route: 'built-in', scanFile: 'plate.ply', tolerance: { T: 0.1 }, review: { withinT: 99 }, qa: { noise: { median: 0.01, p90: 0.02 } }, sureness: sure, warnings: [] })
  assert.match(md, /- How sure the scan is: The frames that saw each point disagreed by 0\.01 mm at the median/)
})

test("read off the service's thread from a fused PLY; any other file is left alone", async () => {
  const dir = tempDir('s2c-sure-')
  const c = plate()
  const fused = path.join(dir, 'plate again (1mm).ply')
  fs.writeFileSync(fused, fusedPly(c))
  const plain = path.join(dir, 'plate.ply')
  writePly(plain, { count: c.count, positions: c.positions, normals: c.normals })
  assert.equal(keepsSureness(fused), true)
  assert.equal(keepsSureness(plain), false)
  assert.equal(keepsSureness(path.join(dir, 'gone.ply')), false)
  assert.equal(await openSurenessApart(plain), null)
  const sure = await openSurenessApart(fused)
  try {
    assert.deepEqual({ ...sure, places: undefined, close: undefined }, { ...surenessOf(c), places: undefined, close: undefined })
    assert.deepEqual(await sure.places(unsureLimit(0.1)), unsurePlaces(c, unsureLimit(0.1)))
  } finally {
    sure.close()
  }
  // The cleanup's PLY keeps it too, and so is read the same.
  const cleaned = path.join(dir, 'cleaned.ply')
  writePly(cleaned, c)
  const again = await openSurenessApart(cleaned)
  again.close()
  assert.equal(again.medianMm, 0.01)
})

test('the cleanup view is given how sure each point is with its points', () => {
  const c = plate()
  const n = 6
  const buf = packPoints({ count: n, total: c.count, positions: c.positions, colors: null, scan: new Uint8Array(n), frames: c.frames, scatter: c.scatter })
  assert.equal(buf.readUInt32LE(8), 2 | 4, 'scan and sureness')
  const o = 12 + n * 12 + 8 // the scan's six bytes padded to eight
  assert.equal(buf.length, o + n * 4 + 12)
  assert.ok(Math.abs(buf.readFloatLE(o) - c.scatter[0]) < 1e-9)
  assert.equal(buf.readUInt16LE(o + n * 4), c.frames[0])
  // Without them, as before.
  assert.equal(packPoints({ count: n, total: n, positions: c.positions, colors: null, scan: null }).readUInt32LE(8), 0)
})
