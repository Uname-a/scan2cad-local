// SPDX-License-Identifier: AGPL-3.0-only
// Fusion at any point distance (CAPTURE.md Y19), on the processor: the binning
// sums checked by hand, a known plane fused back from made-up Revo Scan frames
// at several distances, the scatter of two frames that disagree, and what is
// refused (a distance out of range, a distance too fine for the memory, a
// cancel) with the project untouched and the work folder empty.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Cells, cellsToCloud, fuseFrames, fusedPly, writeFused, MIN_SPACING } from '../src/capture/fuse.js'
import { openFrames } from '../src/capture/brands/revopoint/frames.js'
import { readCloud } from '../src/cloud/store.js'
import { writePly } from '../src/cloud/clean.js'
import { readPointCloud } from '../src/pointcloud.js'
import { poseOf, offPlane, depthBlob, pointsBlob, makeProject, snapshot, tempDir, removeMade } from './revoproject.js'

after(removeMade)

const POSES = [poseOf(0), poseOf(8, [3, -2, 1.5]), poseOf(-15, [-6, 4, -2])]
const PLANE_NORMAL = (() => {
  const l = Math.hypot(0.05, -0.02, -1)
  return [0.05 / l, -0.02 / l, -1 / l] // z = 300 + 0.05x − 0.02y, turned toward cameras near z = 0
})()

test('the binning sums are what the points make, cell by cell', () => {
  const cells = new Cells(1)
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  // Two points in cell (0, 0, 10), one in (−1, 0, 10); a second frame adds to the first cell.
  cells.add(new Float32Array([0.25, 0.5, 10.5, 0.75, 0.5, 10.5, -0.5, 0.5, 10.5]), null, I, 0)
  cells.add(new Float32Array([0.5, 0.5, 10.75]), new Float32Array([2]), I, 1)
  const s = cells.sums()
  assert.equal(s.count, 2)
  const c = [...s.key].findIndex((_, i) => i % 3 === 0 && s.key[i] === 0 && s.key[i + 2] === 10) / 3
  assert.equal(s.w[c], 4)
  assert.equal(s.frames[c], 2)
  // Offsets from the cell's centre (0.5, 0.5, 10.5): x −0.25 and +0.25, then z +0.25 twice over.
  assert.deepEqual([...s.sum.subarray(3 * c, 3 * c + 3)], [0, 0, 0.5])
  assert.deepEqual([...s.q.subarray(6 * c, 6 * c + 6)], [0.125, 0, 0, 0, 0, 0.125])
  // Every point is seen from the origin: the view sums point down the z axis.
  assert.ok(s.v[3 * c + 2] < -2.9) // three points, each a unit vector
})

test('a plane fused from depth frames lies on the plane at the distance asked', async () => {
  const project = makeProject({ frames: POSES.map((pose) => ({ pose, blob: depthBlob(pose, 1600, 1200, 7) })) })
  const workDir = tempDir('s2c-fuse-work-')
  const before = snapshot(project)
  for (const spacing of [0.5, 2]) {
    const seen = []
    const { cloud, info } = await fuseFrames(project, { open: openFrames, spacing, workDir, onProgress: (p) => seen.push(p.done) })
    assert.deepEqual(seen, [1, 2, 3])
    assert.equal(info.frames, 3)
    assert.equal(info.kind, 'depth')
    assert.deepEqual(info.warnings, [])
    assert.equal(cloud.count, info.cells)
    let worst = 0
    let tilted = 0
    let several = 0
    for (let i = 0; i < cloud.count; i++) {
      const p = [cloud.positions[3 * i], cloud.positions[3 * i + 1], cloud.positions[3 * i + 2]]
      worst = Math.max(worst, offPlane(p))
      const dot = PLANE_NORMAL.reduce((a, v, k) => a + v * cloud.normals[3 * i + k], 0)
      if (dot < Math.cos((1 * Math.PI) / 180)) tilted++
      if (cloud.frames[i] > 1) several++
      assert.ok(cloud.angle[i] >= 0 && cloud.angle[i] < 45)
      assert.ok(cloud.scatter[i] < 0.02, `scatter ${cloud.scatter[i]} on a flat, agreed plane`)
    }
    // Each point is a mean of points on the plane (as float32, depth to 0.01 mm).
    assert.ok(worst < 0.012, `at ${spacing} mm a point lies ${worst.toFixed(4)} mm off the plane`)
    assert.ok(tilted / cloud.count < 0.02, `${tilted} of ${cloud.count} normals off the plane's by over 1°`)
    assert.ok(several / cloud.count > 0.5, 'the frames overlap, so most points were seen by more than one')
    // One point a cell: no two nearer than the cells allow along the plane, about one a spacing² of it.
    const area = cloud.count * spacing * spacing
    assert.ok(area > 1000, `the frames cover ${area.toFixed(0)} mm²`)
  }
  assert.deepEqual(snapshot(project), before, 'the project folder is only read')
  assert.deepEqual(fs.readdirSync(workDir), [], 'the work copy is gone')
})

test('laser frames fuse too, and two frames that disagree show it as scatter', async () => {
  const project = makeProject({ kind: 'points', frames: POSES.map((pose) => ({ pose, blob: pointsBlob(pose, 400) })), lineType: 2 })
  const { cloud, info } = await fuseFrames(project, { open: openFrames, spacing: MIN_SPACING, workDir: tempDir('s2c-fuse-work-') })
  assert.equal(info.kind, 'points')
  assert.equal(info.points, 1200)
  for (let i = 0; i < cloud.count; i++) assert.ok(offPlane([cloud.positions[3 * i], cloud.positions[3 * i + 1], cloud.positions[3 * i + 2]]) < 0.001)

  // Two frames of the same grid, the second 0.1 mm higher: each cell holds one point of each, 0.05 mm either side.
  const cells = new Cells(1)
  const grid = []
  for (let x = 0; x < 20; x++) for (let y = 0; y < 20; y++) grid.push(x + 0.5, y + 0.5, 100.4)
  const a = new Float32Array(grid)
  const b = a.map((v, i) => (i % 3 === 2 ? v + 0.1 : v))
  const up = poseOf(0, [0, 0, -100]) // the camera 100 mm below, looking up at it
  cells.add(a, null, up, 0)
  cells.add(b, null, up, 1)
  const fused = cellsToCloud(cells.sums())
  assert.equal(fused.count, 400)
  for (let i = 0; i < fused.count; i++) {
    assert.equal(fused.frames[i], 2)
    assert.ok(Math.abs(fused.scatter[i] - 0.05) < 1e-5, `scatter ${fused.scatter[i]}`)
    assert.ok(Math.abs(fused.positions[3 * i + 2] - 0.45) < 1e-5)
    assert.ok(fused.normals[3 * i + 2] < -0.999, 'the normal turned toward the camera below')
  }
})

test('half-size depth: frames stored tenths of a millimetre off are placed on each other first, and the cloud lies nearer the part', async () => {
  // A dome, so that the shape holds a frame every way; ten frames, each stored off by up to 0.4 mm.
  const dome = (x, y) => 300 + 0.05 * x - 8 * Math.cos(x / 16) * Math.cos(y / 14)
  let s = 5
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5
  const frames = Array.from({ length: 10 }, (_, i) => {
    const pose = poseOf(-20 + 4 * i, [5 * Math.sin(i), 5 * Math.cos(i), 0.4 * i])
    return { pose: pose.map((v, k) => ([3, 7, 11].includes(k) ? v + 0.8 * r() : v)), blob: depthBlob(pose, 800, 600, 17, dome) }
  })
  const project = makeProject({ frames, lineType: 64 })
  const workDir = tempDir('s2c-fuse-work-')
  const before = snapshot(project)
  // How far the points the frames share lie from the dome's shape: off by one move of the whole, which is taken out.
  const off = ({ cloud }) => {
    const e = []
    for (let i = 0; i < cloud.count; i++) if (cloud.frames[i] >= 4) e.push(cloud.positions[3 * i + 2] - dome(cloud.positions[3 * i], cloud.positions[3 * i + 1]))
    const mean = e.reduce((a, b) => a + b, 0) / e.length
    return Math.sqrt(e.reduce((a, b) => a + (b - mean) ** 2, 0) / e.length)
  }
  const stored = await fuseFrames(project, { open: openFrames, spacing: 1, workDir, settle: false })
  const settled = await fuseFrames(project, { open: openFrames, spacing: 1, workDir })
  assert.match(settled.info.warnings[0], /placed on each other first, 0\.\d\d mm at the median, and now lie 0\.0\d+ mm apart instead of 0\.\d+/)
  assert.ok(off(settled) < 0.5 * off(stored), `${off(settled)} mm, stored ${off(stored)}`)
  // A frame left out by the mending stays out, and one placed again starts from there.
  const mended = await fuseFrames(project, { open: openFrames, spacing: 1, workDir, skip: new Set([5]) })
  assert.equal(mended.info.frames, 9)
  assert.deepEqual(snapshot(project), before)
  assert.deepEqual(fs.readdirSync(workDir), [])
})

test('half-size depth that cannot be placed nearer is fused with a warning that its places disagree', async () => {
  const project = makeProject({ frames: POSES.map((pose) => ({ pose, blob: depthBlob(pose, 800, 600, 11) })), lineType: 64 })
  const { info } = await fuseFrames(project, { open: openFrames, spacing: 1, workDir: tempDir('s2c-fuse-work-') })
  assert.equal(info.warnings.length, 1)
  assert.match(info.warnings[0], /800 × 600.*could not be placed nearer/)
})

test('a distance out of range, one too fine for the memory, and a cancel are refused, leaving nothing behind', async () => {
  const project = makeProject({ frames: POSES.map((pose) => ({ pose, blob: depthBlob(pose, 1600, 1200, 37) })) })
  const workDir = tempDir('s2c-fuse-work-')
  await assert.rejects(fuseFrames(project, { open: openFrames, spacing: 0.01, workDir }), (e) => e.code === 'fuse-refused' && /0.05 to 10 mm/.test(e.message))
  await assert.rejects(fuseFrames(project, { open: openFrames, spacing: 0.1, workDir, maxCells: 1000 }), (e) => e.code === 'fuse-too-fine' && /larger point distance/.test(e.message))
  const stop = new AbortController()
  await assert.rejects(fuseFrames(project, { open: openFrames, spacing: 1, workDir, signal: stop.signal, onProgress: () => stop.abort() }), { code: 'cancelled' })
  assert.deepEqual(fs.readdirSync(workDir), [])
})

test('a fused cloud is written as a cleanup cloud and a PLY, keeping frames, angle and scatter', async () => {
  const project = makeProject({ kind: 'points', frames: POSES.map((pose) => ({ pose, blob: pointsBlob(pose, 300) })), lineType: 2 })
  const { cloud } = await fuseFrames(project, { open: openFrames, spacing: 0.2, workDir: tempDir('s2c-fuse-work-') })
  const out = tempDir('s2c-fuse-out-')
  const file = path.join(out, 'fused.s2cc')
  writeFused(file, cloud, { spacing: 0.2 })
  const back = readCloud(file)
  assert.equal(back.count, cloud.count)
  assert.equal(back.header.fused, true)
  assert.equal(back.header.spacing, 0.2)
  for (const k of ['positions', 'normals', 'frames', 'angle', 'scatter']) assert.ok(back[k], `${k} kept`)
  const sum = (a) => a.reduce((s, v) => s + v, 0)
  assert.equal(sum(back.frames), sum(cloud.frames), 'the same points, in another order')

  const ply = fusedPly(cloud)
  const end = ply.indexOf('end_header\n') + 11
  assert.match(ply.subarray(0, end).toString('latin1'), new RegExp(`element vertex ${cloud.count}\n[\\s\\S]*property ushort frames\nproperty float angle\nproperty float scatter\nend_header`))
  assert.equal(ply.length - end, cloud.count * 34)
  assert.equal(ply.readUInt16LE(end + 24), cloud.frames[0])

  // Read back as any scan is (pointcloud.js), the sureness comes with it, and the cleanup writes it on (Y20).
  fs.writeFileSync(path.join(out, 'fused.ply'), ply)
  const read = readPointCloud(path.join(out, 'fused.ply'))
  for (const k of ['frames', 'angle', 'scatter']) assert.deepEqual([...read[k]], [...cloud[k]], `${k} read back`)
  writePly(path.join(out, 'cleaned.ply'), { ...read, colors: null })
  const again = readPointCloud(path.join(out, 'cleaned.ply'))
  for (const k of ['frames', 'angle', 'scatter']) assert.deepEqual([...again[k]], [...cloud[k]], `${k} written on by the cleanup`)
  assert.deepEqual([...again.positions], [...read.positions])
  // A cloud without it: none made up.
  assert.equal(readPointCloud(path.join(out, 'fused.ply')).intensity, null)
  writePly(path.join(out, 'plain.ply'), { count: read.count, positions: read.positions })
  assert.equal(readPointCloud(path.join(out, 'plain.ply')).scatter, undefined)
})
