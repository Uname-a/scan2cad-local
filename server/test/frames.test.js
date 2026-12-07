// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan 6's saved frames (CAPTURE.md Y18): made-up projects written in the
// layout of docs/capture-frames-file.md, read back and placed. A known plane is
// put into each frame through the camera, so the frames read and placed by
// their poses must land on it again; the project folder must come out
// untouched and the work copy gone; and what is not Revo Scan's layout must be
// refused in plain words, not guessed at.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { openFrames, readCamera, decodeDepth, decodePoints, decodePose, placePoints } from '../src/capture/brands/revopoint/frames.js'
import { CAM, CAM_FULL, poseOf, poseBlob, offPlane, depthBlob, pointsBlob, makeProject, snapshot, tempDir, removeMade } from './revoproject.js'

after(removeMade)

const work = () => tempDir('s2c-frames-work-')
const POSES = [poseOf(0), poseOf(8, [3, -2, 1.5]), poseOf(-15, [-6, 4, -2])]

// ---------------------------------------------------------------- tests

test('depth frames, read and placed by their poses, land on the surface they saw', async () => {
  const project = makeProject({ frames: POSES.map((pose) => ({ pose, blob: depthBlob(pose, 1600, 1200) })) })
  const workDir = work()
  const before = snapshot(project)
  const r = await openFrames(project, { workDir })
  try {
    assert.equal(r.info.kind, 'depth')
    assert.equal(r.info.count, 3)
    assert.equal(r.info.lineType, 16)
    assert.equal(r.info.pointPitch, 0.14)
    let seen = 0
    for (const f of r.frames()) {
      assert.ok(f.points.length > 3000, 'a frame keeps its points')
      const w = placePoints(f.points, f.pose)
      let worst = 0
      for (let i = 0; i < w.length; i += 3) worst = Math.max(worst, offPlane([w[i], w[i + 1], w[i + 2]]))
      // Depth is kept to 0.01 mm and the points as float32: they land within a hundredth of a millimetre.
      assert.ok(worst < 0.012, `frame ${f.id} lands ${worst.toFixed(4)} mm off the plane`)
      seen++
    }
    assert.equal(seen, 3)
    assert.deepEqual(r.markers(1), [{ position: [10, 20, 300], normal: [0, 0, -1], quality: Math.fround(0.7), radius: 3 }])
  } finally {
    r.close()
  }
  assert.deepEqual(snapshot(project), before, 'the project folder is only read')
  assert.deepEqual(fs.readdirSync(workDir), [], 'the work copy is gone after close')
})

test('depth kept at half size uses the camera halved', async () => {
  const project = makeProject({ frames: POSES.map((pose) => ({ pose, blob: depthBlob(pose, 800, 600, 11) })), lineType: 64 })
  const r = await openFrames(project, { workDir: work() })
  try {
    for (const f of r.frames()) {
      assert.equal(f.width, 800)
      const w = placePoints(f.points, f.pose)
      let worst = 0
      for (let i = 0; i < w.length; i += 3) worst = Math.max(worst, offPlane([w[i], w[i + 1], w[i + 2]]))
      assert.ok(worst < 0.012, `frame ${f.id} lands ${worst.toFixed(4)} mm off the plane`)
    }
  } finally {
    r.close()
  }
})

test('laser frames come out as their points, weights and poses, one at a time', async () => {
  const globals = [
    [1, 2, 300],
    [40, -5, 301.5],
  ]
  const frames = POSES.map((pose) => ({ pose, blob: pointsBlob(pose) }))
  frames.push({ pose: poseOf(3, [1, 1, 1]), blob: null }) // a frame with a pose and no points, as Revo Scan keeps some
  const project = makeProject({ kind: 'points', frames, globals, lineType: 2 })
  const r = await openFrames(project, { workDir: work() })
  try {
    assert.equal(r.info.kind, 'points')
    assert.equal(r.info.count, 3)
    assert.equal(r.info.posed, 4)
    const got = [...r.frames({ every: 2 })].map((f) => f.id)
    assert.deepEqual(got, [0, 2])
    const f = r.frame(1)
    assert.equal(f.points.length, 150)
    assert.ok(f.weights.every((w) => w === 1))
    const w = placePoints(f.points, f.pose)
    for (let i = 0; i < w.length; i += 3) assert.ok(offPlane([w[i], w[i + 1], w[i + 2]]) < 0.001)
    assert.equal(r.frame(3), null)
    assert.deepEqual(r.globalMarkers(), globals)
  } finally {
    r.close()
  }
})

test('what is not Revo Scan 6 frames as known is refused in plain words', async () => {
  const ok = [{ pose: POSES[0], blob: pointsBlob(POSES[0]) }]
  const refused = async (project, pattern) => {
    const workDir = work()
    await assert.rejects(openFrames(project, { workDir }), (e) => e.code === 'frames-unreadable' && pattern.test(e.message))
    assert.deepEqual(fs.readdirSync(workDir), [], 'nothing is left in the work folder')
  }
  await refused(makeProject({ kind: 'points', frames: ok, header: 'SQLite format 3\0' }), /does not begin as Revo Scan 6 writes it/)
  await refused(makeProject({ kind: 'points', frames: ok, version: 3 }), /version 3, which this app does not know yet/)
  const empty = tempDir('s2c-frames-')
  await refused(empty, /no saved frames/)

  // A frame whose blob is cut short is refused when it is read, not trusted with memory.
  const cut = pointsBlob(POSES[0]).subarray(0, 100)
  const r = await openFrames(makeProject({ kind: 'points', frames: [{ pose: POSES[0], blob: cut }] }), { workDir: work() })
  try {
    assert.throws(() => r.frame(0), /length does not match its count/)
  } finally {
    r.close()
  }
  assert.throws(() => decodePoints(Buffer.from([4, 0, 0, 0, 255, 255, 255, 127])), /length does not match/)
  const depth = depthBlob(POSES[0], 1600, 1200)
  depth.writeInt32LE(depth.readInt32LE(8) + 1, 8)
  assert.throws(() => decodeDepth(depth, CAM_FULL), /length does not match its count/)
})

test('a later section\'s pose, its corner a few 1e-15 short of 1, is still a placement', () => {
  const m = poseOf(8, [3, -2, 1.5])
  m[15] = 1 - 2.7e-15 // as Revo Scan writes the poses of a scan resumed in sections
  const pose = decodePose(poseBlob(m))
  assert.equal(pose[15], 1)
  assert.equal(pose[3], 3)
  m[15] = 0.5
  assert.throws(() => decodePose(poseBlob(m)), /not a placement/)
  m[15] = 1
  m[7] = NaN
  assert.throws(() => decodePose(poseBlob(m)), /not a placement/)
})

test('a depth frame scanned in colour carries three bytes a point after its depths', () => {
  const plain = depthBlob(POSES[1], 800, 600, 11)
  const n = plain.readInt32LE(8)
  const colours = Buffer.alloc(3 * n)
  for (let i = 0; i < colours.length; i++) colours[i] = (7 * i) & 255
  const coloured = Buffer.concat([plain, colours])
  coloured.writeUInt32LE(262145, 12) // flag bit 0: colour
  const a = decodeDepth(plain, CAM_FULL)
  const b = decodeDepth(coloured, CAM_FULL)
  assert.equal(a.colors, null)
  assert.deepEqual(b.points, a.points)
  // Kept blue, green, red; given red, green, blue.
  assert.deepEqual([...b.colors.subarray(0, 6)], [14, 7, 0, 35, 28, 21])
  assert.equal(b.colors.length, 3 * n)
  // The flag without its colours is a frame cut short.
  assert.throws(() => decodeDepth(Buffer.concat([plain]).fill(1, 12, 13), CAM_FULL), /length does not match its count/)
})

/** SQLite's write-ahead log of `pages` (Buffers of one page each, numbered from 1), committed at the last; then `after` frames. */
function walOf(pages, pageSize, after = []) {
  const sum = (buf, s) => {
    let [a, b] = s
    for (let i = 0; i < buf.length; i += 8) {
      a = (a + buf.readUInt32LE(i) + b) >>> 0
      b = (b + buf.readUInt32LE(i + 4) + a) >>> 0
    }
    return [a, b]
  }
  const head = Buffer.alloc(32)
  head.writeUInt32BE(0x377f0682, 0)
  head.writeUInt32BE(3007000, 4)
  head.writeUInt32BE(pageSize, 8)
  head.writeUInt32BE(0x1234, 16)
  head.writeUInt32BE(0x5678, 20)
  let s = sum(head.subarray(0, 24), [0, 0])
  head.writeUInt32BE(s[0], 24)
  head.writeUInt32BE(s[1], 28)
  const frames = [...pages.map((data, i) => ({ no: i + 1, data, commit: i === pages.length - 1 ? pages.length : 0 })), ...after]
  const out = [head]
  for (const f of frames) {
    const fh = Buffer.alloc(24)
    fh.writeUInt32BE(f.no, 0)
    fh.writeUInt32BE(f.commit ?? 0, 4)
    fh.writeUInt32BE(f.salt ?? 0x1234, 8)
    fh.writeUInt32BE(0x5678, 12)
    s = sum(f.data, sum(fh.subarray(0, 8), s))
    fh.writeUInt32BE(s[0], 16)
    fh.writeUInt32BE(s[1], 20)
    out.push(fh, f.data)
  }
  return Buffer.concat(out)
}

test('frames still waiting in the write-ahead log are read, up to its last commit', async () => {
  const project = makeProject({ kind: 'points', frames: POSES.map((pose) => ({ pose, blob: pointsBlob(pose) })) })
  const file = path.join(project, 'cache', 'frames.dataset')
  const whole = fs.readFileSync(file)
  const pageSize = whole.readUInt16BE(16)
  const pages = []
  for (let o = 0; o < whole.length; o += pageSize) pages.push(whole.subarray(o, o + pageSize))
  // As Revo Scan leaves some projects: the file one page long, everything in the log, page 1 there renamed as well.
  // After the commit, a frame never committed and one of an older round of the log: neither may be read.
  const zeros = Buffer.alloc(pageSize)
  fs.writeFileSync(file, whole.subarray(0, pageSize))
  fs.writeFileSync(`${file}-wal`, walOf(pages, pageSize, [{ no: 2, data: zeros }, { no: 3, data: zeros, commit: pages.length, salt: 1 }]))
  const before = snapshot(project)
  const r = await openFrames(project, { workDir: work() })
  try {
    assert.equal(r.info.count, 3)
    assert.deepEqual([...r.frames()].map((f) => f.points.length), [150, 150, 150])
  } finally {
    r.close()
  }
  assert.deepEqual(snapshot(project), before, 'the project folder and its log are only read')

  // A log of nothing usable is passed by, as SQLite would.
  fs.writeFileSync(file, whole)
  fs.writeFileSync(`${file}-wal`, Buffer.alloc(4096))
  const r2 = await openFrames(project, { workDir: work() })
  try {
    assert.equal(r2.info.count, 3)
  } finally {
    r2.close()
  }
})

test('a disk too full for the copy is said before anything is copied', async () => {
  const project = makeProject({ kind: 'points', frames: [{ pose: POSES[0], blob: pointsBlob(POSES[0]) }] })
  const workDir = work()
  const full = () => {
    throw Object.assign(new Error('Not enough disk space for a copy of the scan\'s frames.'), { code: 'disk-full' })
  }
  await assert.rejects(openFrames(project, { workDir, checkDisk: full }), { code: 'disk-full' })
  assert.deepEqual(fs.readdirSync(workDir), [])
})

test('the camera is read from param/Pl.bin, and a strange one refused', () => {
  const project = makeProject({ kind: 'points', frames: [] })
  const cam = readCamera(project)
  assert.ok(Math.abs(cam.fx - CAM.fx) < 1e-3 && Math.abs(cam.cy - CAM.cy) < 1e-3)
  fs.writeFileSync(path.join(project, 'param', 'Pl.bin'), Buffer.alloc(36))
  assert.throws(() => readCamera(project), /not the 40 this app knows/)
})
