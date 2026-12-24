// SPDX-License-Identifier: AGPL-3.0-only
// A scan's frames mended (CAPTURE.md Y71): made-up laser frames of a curved
// part, one stored placed wrongly and two of something else; the check finds
// them, places the first again where it belongs and leaves the others out,
// as steps; fusion with the steps on lies on the part again, with them off as
// before; and the project is only read.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { checkFrames, mendingOf, placeAgain } from '../src/capture/mend.js'
import { fuseFrames } from '../src/capture/fuse.js'
import { openFrames } from '../src/capture/brands/revopoint/frames.js'
import { apply, depthBlob, inverse, makeProject, poseOf, snapshot, tempDir, removeMade } from './revoproject.js'

after(removeMade)

/** The part every good frame sees, in the scan's frame: a gentle dome over a tilted plane. */
const SURFACE = (x, y) => 300 + 0.05 * x - 0.02 * y - 6 * Math.cos(x / 18) * Math.cos(y / 18)
/** How far a point lies off it, along z (the surface is near flat to z). */
const offSurface = (p) => Math.abs(p[2] - SURFACE(p[0], p[1]))

/** A seeded random number, −0.5 … 0.5. */
function noise(seed) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647 - 0.5
  }
}

/** A laser frame's blob (as Revo Scan stores one): points in its camera, each weight 1. */
function laserBlob(points) {
  const n = points.length / 3
  const b = Buffer.alloc(24 + 12 * n + 12 + 4 * n + 4)
  b.writeInt32LE(4, 0)
  b.writeInt32LE(n, 4)
  b.writeInt32LE(0, 8)
  b.writeInt32LE(8 + 12 * n, 12)
  b.writeInt32LE(1, 16)
  points.forEach((v, i) => b.writeFloatLE(v, 24 + 4 * i))
  const w0 = 24 + 12 * n
  b.writeInt32LE(8 + 4 * n, w0)
  b.writeInt32LE(4, w0 + 4)
  for (let i = 0; i < n; i++) b.writeFloatLE(1, w0 + 12 + 4 * i)
  return b
}

/** What a camera at pose sees of a surface: a 1 mm grid over the part, ±0.01 mm of noise, in the camera. */
function sees(pose, surface = SURFACE, seed = 1) {
  const r = noise(seed)
  const inv = inverse(pose)
  const pts = []
  for (let x = -30; x <= 30; x += 1) for (let y = -30; y <= 30; y += 1) pts.push(...apply(inv, [x + 0.3 * r(), y + 0.3 * r(), surface(x, y) + 0.02 * r()]))
  return pts
}

/** The made-up scan: twelve frames; frame 5 stored shifted 0.6 mm and turned 0.4°; frames 9 and 10 of a board 40 mm off. */
function scan() {
  const poses = Array.from({ length: 12 }, (_, i) => poseOf(-15 + 2.5 * i, [Math.sin(i) * 4, Math.cos(i) * 3, -2 + 0.3 * i]))
  const wrong = poseOf(-15 + 2.5 * 5 + 0.4, [Math.sin(5) * 4 + 0.25, Math.cos(5) * 3 - 0.15, -2 + 1.5 + 0.6])
  const board = (x, y) => 260 + 0.1 * x + 0 * y
  const frames = poses.map((pose, i) => {
    if (i === 5) return { pose: wrong, blob: laserBlob(sees(pose, SURFACE, 6)) }
    if (i === 9 || i === 10) return { pose, blob: laserBlob(sees(pose, board, i + 1).map((v, k) => (k % 3 === 0 ? v + 200 : v))) }
    return { pose, blob: laserBlob(sees(pose, SURFACE, i + 1)) }
  })
  return { project: makeProject({ kind: 'points', frames, lineType: 2, markers: false }), truth: poses[5] }
}

test('the check finds the frame placed wrongly and the frames of nothing, as steps; the project only read', async () => {
  const { project, truth } = scan()
  const before = snapshot(project)
  const workDir = tempDir('s2c-mend-work-')
  const seen = []
  const r = await checkFrames(project, { open: openFrames, workDir, onProgress: (p) => seen.push(p.stage) })
  assert.equal(r.frames, 12)
  assert.ok(r.spreadMm < 0.05, `the good frames lie on each other (${r.spreadMm} mm)`)
  assert.deepEqual(
    r.steps.map((s) => [s.id, s.kind, s.frames]),
    [
      ['place-again:5-5', 'place-again', [5]],
      ['leave-out:9-10', 'leave-out', [9, 10]],
    ],
  )
  assert.match(r.steps[0].why, /^Frame 5 lay 0\.\d+ mm off the other frames’ surface: placed again on it, 0\.0\d+ mm\.$/)
  assert.equal(r.steps[1].why, '2 frames from 9 to 10 left out: they land on nothing the other frames saw.')
  assert.equal(r.steps[1].say.key.replace(/\{(\w+)\}/g, (_, k) => String(r.steps[1].say.vars[k])), r.steps[1].why)
  // Placed again where it belongs: its points within a few hundredths of the part.
  const pose = r.steps[0].poses[5]
  const pts = sees(truth, SURFACE, 6)
  const off = []
  for (let i = 0; i < pts.length; i += 3) off.push(offSurface(apply(pose, pts.slice(i, i + 3))))
  off.sort((a, b) => a - b)
  assert.ok(off[Math.floor(off.length / 2)] < 0.05, `median ${off[Math.floor(off.length / 2)]} mm off the part`)
  assert.ok(seen.includes('checking'))
  assert.deepEqual(snapshot(project), before)
})

test('fused with the steps on, the scan lies on the part again; with them off, as it was', async () => {
  const { project } = scan()
  const workDir = tempDir('s2c-mend-work-')
  const { steps } = await checkFrames(project, { open: openFrames, workDir })
  const share = (cloud) => {
    let on = 0
    for (let i = 0; i < cloud.count; i++) if (offSurface(cloud.positions.subarray(3 * i, 3 * i + 3)) < 0.1) on++
    return on / cloud.count
  }
  const as = await fuseFrames(project, { open: openFrames, spacing: 0.5, workDir })
  const mended = await fuseFrames(project, { open: openFrames, spacing: 0.5, workDir, ...mendingOf(steps) })
  assert.equal(as.info.frames, 12)
  assert.equal(mended.info.frames, 10, 'two frames left out')
  assert.ok(share(as.cloud) < 0.85, `as it was: ${share(as.cloud)}`)
  assert.ok(share(mended.cloud) > 0.97, `mended: ${share(mended.cloud)}`)
  // One step switched off: that frame comes back as it was.
  const some = await fuseFrames(project, { open: openFrames, spacing: 0.5, workDir, ...mendingOf(steps.filter((s) => s.kind !== 'leave-out')) })
  assert.equal(some.info.frames, 12)
})

test('with the markers the frames kept: a frame stored 8 mm off, left out by the surface, is placed again by its markers', async () => {
  // Marker dots on the part, about 11 mm apart; each frame sees them all, in its camera, from its true place.
  const r = noise(41)
  const dots = []
  for (let x = -27; x <= 27; x += 11) for (let y = -27; y <= 27; y += 11) {
    const px = x + 3 * r()
    const py = y + 3 * r()
    dots.push([px, py, SURFACE(px, py)])
  }
  const poses = Array.from({ length: 14 }, (_, i) => poseOf(-15 + 2.5 * i, [Math.sin(i) * 4, Math.cos(i) * 3, -2 + 0.3 * i]))
  const seen = (pose, i) => dots.map((d) => ({ position: apply(inverse(pose), d).map((v) => v + 0.01 * r()), normal: [0, 0, -1], quality: 0.9, radius: 3 }))
  // Frame 5 stored 8 mm above where it was: its points land on nothing the others saw.
  const wrong = (pose) => pose.map((v, k) => (k === 11 ? v + 8 : v))
  const make = (markers) => makeProject({ kind: 'points', lineType: 2, markers: false, frames: poses.map((pose, i) => ({ pose: i === 5 ? wrong(pose) : pose, blob: laserBlob(sees(pose, SURFACE, i + 1)), ...(markers ? { markers: seen(pose, i) } : {}) })) })
  const workDir = tempDir('s2c-mend-work-')
  const without = await checkFrames(make(false), { open: openFrames, workDir })
  assert.equal(without.markers, null)
  assert.deepEqual(without.steps.map((s) => s.id), ['leave-out:5-5'])
  const withMarkers = await checkFrames(make(true), { open: openFrames, workDir })
  assert.equal(withMarkers.markers.placed, 14)
  assert.ok(withMarkers.markers.apartMm < 0.05, `the good frames placed alike: ${withMarkers.markers.apartMm} mm`)
  assert.deepEqual(withMarkers.steps.map((s) => [s.id, s.kind, s.by]), [['place-again-by-markers:5-5', 'place-again', 'markers']])
  assert.match(withMarkers.steps[0].why, /^Frame 5 placed again by its markers: it now lies 0\.0\d+ mm off the other frames’ surface\.$/)
  // Where it belongs.
  const pts = sees(poses[5], SURFACE, 6)
  const off = []
  for (let i = 0; i < pts.length; i += 3) off.push(offSurface(apply(withMarkers.steps[0].poses[5], pts.slice(i, i + 3))))
  off.sort((a, b) => a - b)
  assert.ok(off[off.length >> 1] < 0.05, `median ${off[off.length >> 1]} mm off the part`)
  // Fused with it on, the frame is in.
  const fused = await fuseFrames(make(true), { open: openFrames, spacing: 0.5, workDir, ...mendingOf(withMarkers.steps) })
  assert.equal(fused.info.frames, 14)
})

test('full field: a frame moved half a millimetre along a flat plate is found by the edges it sees, and placed by its markers where it kept them', async () => {
  // A flat plate with raised blocks on it: most of every frame is flat, and says nothing of a move along it.
  const ramp = (v) => Math.min(1, Math.max(0, v / 2))
  const block = (v, from, last) => ramp(7 - Math.abs(v - from - 24 * Math.min(last, Math.max(0, Math.round((v - from) / 24)))))
  const plate = (x, y) => 300 - 5 * block(x, -36, 3) * block(y, -24, 2)
  const r = noise(17)
  const dots = []
  for (let x = -40; x <= 40; x += 16) for (let y = -30; y <= 30; y += 15) dots.push([x + 5 * r(), y + 5 * r(), 0])
  for (const d of dots) d[2] = plate(d[0], d[1])
  const poses = Array.from({ length: 12 }, (_, i) => poseOf(-15 + 2.5 * i, [Math.sin(i) * 4, Math.cos(i) * 3, -2 + 0.3 * i]))
  const moved = (pose) => pose.map((v, k) => (k === 3 ? v + 0.5 : v))
  const blobs = poses.map((pose) => depthBlob(pose, 1600, 1200, 29, plate))
  const make = (markers, still = false) =>
    makeProject({
      markers: false,
      frames: poses.map((pose, i) => ({
        pose: i === 5 && !still ? moved(pose) : pose,
        blob: blobs[i],
        ...(markers ? { markers: dots.map((d) => ({ position: apply(inverse(pose), d).map((v) => v + 0.01 * r()), normal: [0, 0, -1], quality: 0.9, radius: 3 })) } : {}),
      })),
    })
  const workDir = tempDir('s2c-mend-work-')
  // As it should be: nothing is proposed, with markers or without.
  for (const markers of [false, true]) assert.deepEqual((await checkFrames(make(markers, true), { open: openFrames, workDir })).steps, [])
  const middle = apply(inverse(poses[5]), [0, 0, 300])
  const from = (s) => Math.hypot(...apply(s.poses[5], middle).map((v, k) => v - [0, 0, 300][k]))
  const without = await checkFrames(make(false), { open: openFrames, workDir })
  assert.deepEqual(without.steps.map((s) => s.id), ['place-again:5-5'])
  assert.ok(from(without.steps[0]) < 0.2, `${from(without.steps[0])} mm from its true place`)
  const by = await checkFrames(make(true), { open: openFrames, workDir })
  assert.deepEqual(by.steps.map((s) => s.id), ['place-again-by-markers:5-5'])
  assert.ok(from(by.steps[0]) < 0.05, `${from(by.steps[0])} mm from its true place`)
})

test('a flat face does not move a frame along itself', () => {
  // The surface only fixes its normal: placed again from where it is, a frame on a plane moves along the normal alone.
  const cells = { near: (x, y, z) => ({ q: [x, y, 300], n: [0, 0, 1] }) }
  const sample = new Float32Array(3 * 400)
  for (let i = 0; i < 400; i++) sample.set([(i % 20) - 10, Math.floor(i / 20) - 10, 300.4], 3 * i)
  const r = placeAgain(sample, poseOf(0), cells)
  assert.ok(r)
  assert.ok(Math.abs(r.pose[11] + 0.4) < 0.01, `along the normal: ${r.pose[11]}`)
  assert.ok(Math.abs(r.pose[3]) < 1e-3 && Math.abs(r.pose[7]) < 1e-3, 'not along the face')
})
