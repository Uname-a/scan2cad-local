// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scan check warnings: a doubled skin found, and a thin wall, a step and a
// single skin not taken for one; faces out of parallel; a bowed face.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readCloudPly, doubledSkins, scanWarnings, checkScan } from '../src/scancheck.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-check-'))

/** Points on a grid in z = h, every `step` mm over w × d, facing nz. */
function sheet(w, d, h, nz = 1, step = 0.3, x0 = 0) {
  const pts = []
  for (let x = 0; x <= w; x += step) for (let y = 0; y <= d; y += step) pts.push([x0 + x, y, h, 0, 0, nz])
  return pts
}
const cloud = (pts) => ({ count: pts.length, positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))) })

function writeCloud(file, pts) {
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nend_header\n`
  const body = Buffer.alloc(pts.length * 24)
  pts.forEach((p, i) => p.forEach((v, k) => body.writeFloatLE(v, i * 24 + 4 * k)))
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'latin1'), body]))
}

test('a point cloud with normals reads back', () => {
  const f = path.join(tmp, 'c.ply')
  writeCloud(f, [[1, 2, 3, 0, 0, 1], [4, 5, 6, 1, 0, 0]])
  const c = readCloudPly(f)
  assert.equal(c.count, 2)
  assert.deepEqual([...c.positions], [1, 2, 3, 4, 5, 6])
  assert.deepEqual([...c.normals], [0, 0, 1, 1, 0, 0])
})

test('a doubled skin is found; a single skin, a thin wall and a step are not', () => {
  assert.equal(doubledSkins(cloud(sheet(20, 20, 0))).share, 0, 'one skin')
  // A 1 mm wall: its two faces face away from each other.
  assert.equal(doubledSkins(cloud([...sheet(20, 20, 0, -1), ...sheet(20, 20, 1, 1)])).share, 0, 'a thin wall')
  // A step: two levels 0.5 mm apart, side by side, not one over the other.
  assert.equal(doubledSkins(cloud([...sheet(10, 20, 0), ...sheet(10, 20, 0.5, 1, 0.3, 10.3)])).share, 0, 'a step')
  // Half the plate scanned twice, the second pass 0.4 mm out.
  const r = doubledSkins(cloud([...sheet(20, 20, 0), ...sheet(10, 20, 0.4)]))
  assert.ok(r.share > 0.3, `share ${r.share}`)
  assert.equal(r.offsetMm, 0.4)
  assert.ok(r.box.max[0] <= 10.1, 'where it is doubled')
})

test('the warnings, in plain words, only past their thresholds', () => {
  assert.deepEqual(scanWarnings({ doubled: { share: 0.01, offsetMm: 0.4 } }), [], 'a trace of twin points is scan noise')
  const d = scanWarnings({ doubled: { share: 0.3, offsetMm: 0.4, box: { min: [0, 0, 0], max: [10, 20, 0.4] } } })
  assert.equal(d[0].kind, 'doubled')
  assert.match(d[0].text, /Two layers of scan facing the same way, about 0\.4 mm apart, over 30 % of the surface between \(0, 0, 0\) and \(10, 20, 0\.4\) mm/)
  const note = 'Faces across [0, 0, 1] that should be parallel are 0.8° apart: the part thickens from 2.0 to 2.3 mm over 40 mm.'
  assert.deepEqual(scanWarnings({ qa: { thickness: { tiltDeg: 0.8, run: [2.0, 2.3] }, notes: [note] }, T: 0.1 }).map((w) => w.text), [note])
  assert.deepEqual(scanWarnings({ qa: { thickness: { tiltDeg: 0.2, run: [1.32, 1.36] }, notes: [note] }, T: 0.1 }), [], 'within half of T: not worth a warning')
  assert.match(scanWarnings({ warp: { bow: 0.6, rise: 0.4 }, T: 0.1 })[0].text, /bows 0\.6 mm \(rises 0\.4 mm\)/)
  assert.deepEqual(scanWarnings({ warp: { bow: 0.05 }, T: 0.1 }), [])
})

test('the check on the engine: points written and read, the heightmap asked', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push(tool)
    if (tool === 'export_cloud') writeCloud(args.path, [...sheet(20, 20, 0), ...sheet(10, 20, 0.4)])
    if (tool === 'scan_heightmap') return { json: { warp: { bow: 0.5, rise: 0.3 } } }
    return { json: {} }
  }
  const out = await checkScan({ dir, qa: { noise: { median: 0.005 } }, T: 0.1, tryCall })
  assert.deepEqual(calls, ['export_cloud', 'scan_heightmap'])
  assert.deepEqual(out.map((w) => w.kind), ['doubled', 'warp'])
})

test('a thread\'s flanks, a pitch apart, are not taken for a doubled skin; a side scanned twice is', async () => {
  const { thread, box } = await import('../bench/shapes.js')
  const { makeScan } = await import('../bench/parts.js')
  const pose = { rotate: [0, 0, 0], move: [0, 0, 0] }
  const cloud = (s) => ({ count: s.positions.length / 3, positions: Float32Array.from(s.positions), normals: Float32Array.from(s.normals) })
  const threaded = makeScan({ part: thread('z', [0, 0, 0], { from: 0, to: 12, major: 10, pitch: 1.5 }), bounds: [[-5, -5, 0], [5, 5, 12]], cell: 0.2, hidden: [], markers: [], pose, seed: 3 })
  assert.ok(doubledSkins(cloud(threaded), { noiseMm: 0.015 }).share < 0.03)
  const twice = makeScan({ part: box([-10, -5, 0], [10, 5, 4]), bounds: [[-10, -5, 0], [10, 5, 4]], cell: 0.3, hidden: [], markers: [], pose, seed: 4, doubled: { region: { box: { min: [-11, -6, 3.5], max: [11, 6, 5] } }, offset: 0.35 } })
  const d = doubledSkins(cloud(twice), { noiseMm: 0.015 })
  assert.ok(d.share > 0.1, `${d.share}`)
  assert.ok(Math.abs(d.offsetMm - 0.35) < 0.05, `${d.offsetMm}`)
})
