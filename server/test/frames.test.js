// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan 6's saved frames (CAPTURE.md Y18): made-up projects written in the
// layout of docs/capture-frames-file.md, read back and placed. A known plane is
// put into each frame through the camera, so the frames read and placed by
// their poses must land on it again; the project folder must come out
// untouched and the work copy gone; and what is not Revo Scan's layout must be
// refused in plain words, not guessed at.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openFrames, readCamera, decodeDepth, decodePoints, placePoints } from '../src/capture/frames.js'

const CAM = { fx: 1820.9845, fy: 1820.9845, cx: 384.6, cy: 599.5188 }
const CAM_FULL = { ...CAM, width: 1600, height: 1200 }

const made = []
/** A temporary folder, removed when the tests end. */
function tempDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  made.push(d)
  return d
}
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

// ---------------------------------------------------------------- a made-up project

/** A pose as a 4 × 4 row-major array: a turn of `deg` about z, then a shift. */
function poseOf(deg = 0, t = [0, 0, 0]) {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), -Math.sin(a), 0, t[0], Math.sin(a), Math.cos(a), 0, t[1], 0, 0, 1, t[2], 0, 0, 0, 1]
}
/** The inverse of a rigid pose. */
function inverse(m) {
  const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]
  const t = [m[3], m[7], m[11]]
  const ti = [0, 1, 2].map((i) => -(r[3 * i] * t[0] + r[3 * i + 1] * t[1] + r[3 * i + 2] * t[2]))
  return [r[0], r[1], r[2], ti[0], r[3], r[4], r[5], ti[1], r[6], r[7], r[8], ti[2], 0, 0, 0, 1]
}
const apply = (m, p) => [0, 1, 2].map((i) => m[4 * i] * p[0] + m[4 * i + 1] * p[1] + m[4 * i + 2] * p[2] + m[4 * i + 3])

/** The plane every frame sees, in the scan's frame: z = 300 + 0.05 x − 0.02 y. */
const PLANE = (x, y) => 300 + 0.05 * x - 0.02 * y
const offPlane = (p) => Math.abs(p[2] - PLANE(p[0], p[1])) / Math.hypot(1, 0.05, 0.02)

function poseBlob(m) {
  const b = Buffer.alloc(4 + 128)
  b.writeInt32LE(1, 0)
  m.forEach((v, i) => b.writeDoubleLE(v, 4 + 8 * i))
  return b
}

/** A depth frame of w × h that sees the plane through its pose, every `step`-th pixel. */
function depthBlob(pose, w, h, step = 37) {
  const k = w / 1600
  const fx = CAM.fx * k
  const cx = (CAM.cx + 0.5) * k - 0.5
  const cy = (CAM.cy + 0.5) * k - 0.5
  const mask = Buffer.alloc(Math.ceil((w * h) / 8))
  const depths = []
  for (let px = 0; px < w * h; px += step) {
    const x = px % w
    const y = (px - x) / w
    // The ray through the pixel, in the camera, met with the plane in the scan's frame (by halving).
    const dir = [(x - cx) / fx, (y - cy) / fx, 1]
    let lo = 100
    let hi = 500
    for (let i = 0; i < 60; i++) {
      const z = (lo + hi) / 2
      const p = apply(pose, dir.map((d) => d * z))
      if (p[2] - PLANE(p[0], p[1]) > 0) hi = z
      else lo = z
    }
    const z = (lo + hi) / 2
    if (z < 150 || z > 450) continue
    mask[px >> 3] |= 0x80 >> (px & 7)
    depths.push(Math.round(z / 0.01))
  }
  const head = Buffer.alloc(20)
  head.writeInt32LE(w, 0)
  head.writeInt32LE(h, 4)
  head.writeInt32LE(depths.length, 8)
  head.writeUInt32LE(262144, 12)
  head.writeFloatLE(0.01, 16)
  const d = Buffer.alloc(2 * depths.length)
  depths.forEach((v, i) => d.writeUInt16LE(v, 2 * i))
  return Buffer.concat([head, mask, d])
}

/** A laser frame: points on the plane, in the camera, with their weights and the closing 0. */
function pointsBlob(pose, n = 50) {
  const inv = inverse(pose)
  const pts = []
  for (let i = 0; i < n; i++) {
    const x = -40 + (80 * i) / n
    const y = 10 * Math.sin(i)
    pts.push(...apply(inv, [x, y, PLANE(x, y)]))
  }
  const b = Buffer.alloc(24 + 12 * n + 12 + 4 * n + 4)
  b.writeInt32LE(4, 0)
  b.writeInt32LE(n, 4)
  b.writeInt32LE(0, 8)
  b.writeInt32LE(8 + 12 * n, 12)
  b.writeInt32LE(1, 16)
  pts.forEach((v, i) => b.writeFloatLE(v, 24 + 4 * i))
  const w0 = 24 + 12 * n
  b.writeInt32LE(8 + 4 * n, w0)
  b.writeInt32LE(4, w0 + 4)
  for (let i = 0; i < n; i++) b.writeFloatLE(1, w0 + 12 + 4 * i)
  return b
}

function markerBlob(list) {
  const b = Buffer.alloc(8 + 36 * list.length)
  b.writeInt32LE(2, 0)
  b.writeInt32LE(list.length, 4)
  list.forEach((m, i) => [...m.position, ...m.normal, m.quality, m.radius, 0].forEach((v, k) => b.writeFloatLE(v, 8 + 36 * i + 4 * k)))
  return b
}

function globalBlob(list) {
  const b = Buffer.alloc(8 + 104 * list.length)
  b.writeInt32LE(3, 0)
  b.writeInt32LE(list.length, 4)
  list.forEach((p, i) => [...p, 0, 0, 1].forEach((v, k) => b.writeDoubleLE(v, 8 + 104 * i + 8 * k)))
  return b
}

/**
 * A Revo Scan 6 project folder: <name>.revox, param/Pl.bin and cache/frames.dataset, its frames from `frames`
 * ([{ pose, blob }]) in a table of `kind`. Options let a test break it.
 */
function makeProject({ kind = 'depth', frames, version = 2, header = 'RPAlgo_file_sys\0', markers = true, globals = null, lineType = 16 } = {}) {
  const dir = tempDir('s2c-frames-')
  fs.mkdirSync(path.join(dir, 'param'))
  fs.mkdirSync(path.join(dir, 'cache'))
  const pl = Buffer.alloc(40)
  ;[0, CAM.fx, 0, CAM.cx, 0, CAM.fy, CAM.cy, 0, 0, 1].forEach((v, i) => pl.writeFloatLE(v, 4 * i))
  fs.writeFileSync(path.join(dir, 'param', 'Pl.bin'), pl)
  fs.writeFileSync(path.join(dir, '20261203120000.revox'), JSON.stringify({ version: '6.1', is_global_marker_based_scan: false, scan: { scan_mode: 1, used_line_type: lineType, depth_width: 1600, depth_height: 1200 }, param_template: { postProcessParam: { pointPitch: 0.14 } } }))
  const file = path.join(dir, 'cache', 'frames.dataset')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE FrameVersion (version INTEGER PRIMARY KEY)')
  db.prepare('INSERT INTO FrameVersion VALUES (?)').run(version)
  const table = kind === 'depth' ? 'Frame_Attr_rgbd' : 'Frame_Attr_points'
  for (const t of ['Frame_Attr_info', 'Frame_Attr_pose', table, 'Frame_Attr_marker', 'table_pose_optimized']) db.exec(`CREATE TABLE ${t} (id INTEGER PRIMARY KEY, version INT, data BLOB)`)
  db.exec('CREATE TABLE table_global_markers (id INTEGER PRIMARY KEY, version INT, count INT, data BLOB)')
  frames.forEach((f, id) => {
    db.prepare('INSERT INTO Frame_Attr_pose VALUES (?, 1, ?)').run(id, poseBlob(f.pose))
    db.prepare('INSERT INTO table_pose_optimized VALUES (?, 1, ?)').run(id, poseBlob(f.pose))
    if (f.blob) db.prepare(`INSERT INTO ${table} VALUES (?, 1, ?)`).run(id, f.blob)
    if (markers) db.prepare('INSERT INTO Frame_Attr_marker VALUES (?, 1, ?)').run(id, markerBlob([{ position: [10, 20, 300], normal: [0, 0, -1], quality: 0.7, radius: 3 }]))
  })
  if (globals) db.prepare('INSERT INTO table_global_markers VALUES (1, 2, ?, ?)').run(globals.length, globalBlob(globals))
  db.close()
  const fd = fs.openSync(file, 'r+')
  fs.writeSync(fd, Buffer.from(header, 'latin1'), 0, 16, 0)
  fs.closeSync(fd)
  return dir
}

/** Every file under dir with its hash and time, to show a folder came out untouched. */
function snapshot(dir) {
  const out = {}
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue
    const f = path.join(e.parentPath, e.name)
    const s = fs.statSync(f)
    out[path.relative(dir, f)] = `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')} ${s.mtimeMs}`
  }
  return out
}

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
