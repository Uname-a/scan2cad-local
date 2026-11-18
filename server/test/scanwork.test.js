// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan's readings in a worker (AUDIT O11): the same answers as on the
// service's thread, from another thread; cancelling stops it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { threadId } from 'node:worker_threads'
import { openScanApart, doubledSkinsApart, signedDistancesApart, deviationSampleApart } from '../src/scanwork.js'
import { faceExtents, turnedAxis, profileAngle, sketchSamples } from '../src/profile.js'
import { scanHoles } from '../src/scanholes.js'
import { readCloudPly, doubledSkins } from '../src/scancheck.js'
import { chainPolygons, signedDistances } from '../src/sections.js'
import { readDeviationPly } from '../src/deviation.js'
import { evenSample } from '../src/provenance.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-scanwork-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

function writeCloud(file, pts) {
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nend_header\n`
  const body = Buffer.alloc(pts.length * 24)
  pts.forEach((p, i) => p.forEach((v, k) => body.writeFloatLE(v, i * 24 + 4 * k)))
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'latin1'), body]))
}

/** A turned part: a Ø20 shaft 30 long with a Ø6.6 cross hole, its ends flat. */
function shaft() {
  const pts = []
  for (let z = 0; z <= 30; z += 0.8) {
    for (let a = 0; a < 360; a += 6) {
      const t = (a * Math.PI) / 180
      const [x, y] = [10 * Math.cos(t), 10 * Math.sin(t)]
      if (Math.hypot(y, z - 15) < 3.3) continue
      pts.push([x, y, z, Math.cos(t), Math.sin(t), 0])
    }
  }
  for (let r = 0; r < 10; r += 1) for (let a = 0; a < 360; a += 12) {
    const t = (a * Math.PI) / 180
    pts.push([r * Math.cos(t), r * Math.sin(t), 0, 0, 0, -1], [r * Math.cos(t), r * Math.sin(t), 30, 0, 0, 1])
  }
  // The cross hole's wall, along x, normals toward its axis.
  for (let x = -9.5; x <= 9.5; x += 0.5) for (let a = 0; a < 360; a += 8) {
    const t = (a * Math.PI) / 180
    pts.push([x, 3.3 * Math.cos(t), 15 + 3.3 * Math.sin(t), 0, -Math.cos(t), -Math.sin(t)])
  }
  return pts
}

test('the built-in route\'s readings: the same in the worker as on this thread, from another thread', async () => {
  const file = path.join(tmp, 'scan-points.ply')
  writeCloud(file, shaft())
  const cloud = readCloudPly(file)
  const bounds = { min: [-10, -10, 0], max: [10, 10, 30] }
  const scan = await openScanApart(file)
  try {
    assert.equal(scan.read, true)
    assert.equal(scan.count, cloud.count)
    assert.notEqual(await scan.thread(), threadId)
    assert.deepEqual(await scan.faceExtents(bounds), faceExtents(cloud, bounds))
    const turn = turnedAxis(cloud)
    assert.ok(turn, 'a turned part')
    assert.deepEqual(await scan.turnedAxis(), turn)
    assert.deepEqual(await scan.profileAngle(turn, 0, 30), profileAngle(cloud, turn, 0, 30))
    const frame = { origin: [0, 0, 15], normal: [0, 1, 0], basisU: [1, 0, 0], basisV: [0, 0, 1] }
    assert.deepEqual(await scan.sketchSamples(frame, { minU: 0 }), sketchSamples(cloud, frame, { minU: 0 }))
    const holes = scanHoles(cloud)
    assert.ok(holes.length >= 1, 'the cross hole')
    assert.deepEqual(await scan.scanHoles(), holes)
  } finally {
    scan.close()
  }
})

test('no file, or one that is no cloud: nothing read, the readings as with no cloud', async () => {
  const bad = path.join(tmp, 'bad.ply')
  fs.writeFileSync(bad, 'not a ply')
  for (const file of [null, bad]) {
    const scan = await openScanApart(file)
    try {
      assert.equal(scan.read, false)
      const bounds = { min: [0, 0, 0], max: [1, 2, 3] }
      assert.deepEqual(await scan.faceExtents(bounds), faceExtents(null, bounds))
      assert.equal(await scan.turnedAxis(), null)
      assert.deepEqual(await scan.sketchSamples({ origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }), [])
    } finally {
      scan.close()
    }
  }
})

test('cancelled: the worker stops and its calls are refused as cancelled; closed: refused', async () => {
  const file = path.join(tmp, 'scan-points.ply')
  const ctl = new AbortController()
  const scan = await openScanApart(file, { signal: ctl.signal })
  const out = scan.scanHoles()
  ctl.abort()
  await assert.rejects(out, (e) => e.code === 'cancelled')
  await assert.rejects(scan.turnedAxis(), (e) => e.code === 'cancelled')
  const closed = await openScanApart(file)
  closed.close()
  await assert.rejects(closed.turnedAxis(), /closed/)
})

test('a doubled skin, the sections\' distances and the deviation sample: the same as on this thread', async () => {
  const file = path.join(tmp, 'scan-points.ply')
  assert.deepEqual(await doubledSkinsApart(file, { noiseMm: 0.01 }), doubledSkins(readCloudPly(file), { noiseMm: 0.01 }))
  await assert.rejects(doubledSkinsApart(path.join(tmp, 'none.ply')))

  const part = [{ closed: true, pieces: [{ kind: 'line', a: [0, 0], b: [10, 0] }, { kind: 'line', a: [10, 0], b: [10, 5] }, { kind: 'arc', center: [5, 5], radius: 5, start: 0, sweep: Math.PI }, { kind: 'line', a: [0, 5], b: [0, 0] }] }]
  const points = Array.from({ length: 500 }, (_, i) => [-1 + (i % 25) * 0.5, -1 + Math.floor(i / 25) * 0.6])
  assert.deepEqual(await signedDistancesApart([{ points, part }, { points: points.slice(0, 7), part }]), [signedDistances(points, chainPolygons(part)), signedDistances(points.slice(0, 7), chainPolygons(part))])
  assert.deepEqual(await signedDistancesApart([]), [])

  // A deviation PLY: x y z d (float) and a measured flag, 17 bytes a reading.
  const dev = path.join(tmp, 'deviation-reference.ply')
  const n = 1234
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const body = Buffer.alloc(17 * n)
  for (let i = 0; i < n; i++) {
    ;[i * 0.1, Math.sin(i), -i / 7, Math.cos(i) / 3].forEach((v, k) => body.writeFloatLE(v, 17 * i + 4 * k))
    body.writeUInt8(i % 5 ? 1 : 0, 17 * i + 16)
  }
  fs.writeFileSync(dev, Buffer.concat([Buffer.from(header, 'latin1'), body]))
  let r
  try {
    r = readDeviationPly(dev)
  } catch (err) {
    assert.fail(`the test's PLY: ${err.message}`)
  }
  const s = await deviationSampleApart(dev, 100)
  const picks = evenSample(r.count, 100)
  assert.equal(s.count, n)
  assert.deepEqual([...s.positions], picks.flatMap((k) => [...r.positions.subarray(3 * k, 3 * k + 3)]))
  assert.deepEqual([...s.values], picks.map((k) => r.values[k]))
})
