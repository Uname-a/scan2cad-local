// SPDX-License-Identifier: AGPL-3.0-only
// Made-up Revo Scan 6 projects for the tests (CAPTURE.md Y18, Y19): a folder in
// the layout of docs/capture-frames-file.md whose frames see a known plane
// through known poses. Shared by frames.test.js and fuse.test.js.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const made = []
/** A temporary folder; removeMade() deletes every one made. */
export function tempDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  made.push(d)
  return d
}
export const removeMade = () => made.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true }))

export const CAM = { fx: 1820.9845, fy: 1820.9845, cx: 384.6, cy: 599.5188 }
export const CAM_FULL = { ...CAM, width: 1600, height: 1200 }

// ---------------------------------------------------------------- a made-up project

/** A pose as a 4 × 4 row-major array: a turn of `deg` about z, then a shift. */
export function poseOf(deg = 0, t = [0, 0, 0]) {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), -Math.sin(a), 0, t[0], Math.sin(a), Math.cos(a), 0, t[1], 0, 0, 1, t[2], 0, 0, 0, 1]
}
/** The inverse of a rigid pose. */
export function inverse(m) {
  const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]
  const t = [m[3], m[7], m[11]]
  const ti = [0, 1, 2].map((i) => -(r[3 * i] * t[0] + r[3 * i + 1] * t[1] + r[3 * i + 2] * t[2]))
  return [r[0], r[1], r[2], ti[0], r[3], r[4], r[5], ti[1], r[6], r[7], r[8], ti[2], 0, 0, 0, 1]
}
export const apply = (m, p) => [0, 1, 2].map((i) => m[4 * i] * p[0] + m[4 * i + 1] * p[1] + m[4 * i + 2] * p[2] + m[4 * i + 3])

/** The plane every frame sees, in the scan's frame: z = 300 + 0.05 x − 0.02 y. */
export const PLANE = (x, y) => 300 + 0.05 * x - 0.02 * y
export const offPlane = (p) => Math.abs(p[2] - PLANE(p[0], p[1])) / Math.hypot(1, 0.05, 0.02)

export function poseBlob(m) {
  const b = Buffer.alloc(4 + 128)
  b.writeInt32LE(1, 0)
  m.forEach((v, i) => b.writeDoubleLE(v, 4 + 8 * i))
  return b
}

/** A depth frame of w × h that sees the plane (or another surface z(x, y)) through its pose, every `step`-th pixel. */
export function depthBlob(pose, w, h, step = 37, surface = PLANE) {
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
    const u = (x - cx) / fx
    const v = (y - cy) / fx
    const [dx, dy, dz] = [pose[0] * u + pose[1] * v + pose[2], pose[4] * u + pose[5] * v + pose[6], pose[8] * u + pose[9] * v + pose[10]]
    let lo = 100
    let hi = 500
    // To a thousandth of the 0.01 mm a depth is kept to.
    for (let i = 0; i < 26; i++) {
      const z = (lo + hi) / 2
      if (dz * z + pose[11] - surface(dx * z + pose[3], dy * z + pose[7]) > 0) hi = z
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
export function pointsBlob(pose, n = 50) {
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

export function markerBlob(list) {
  const b = Buffer.alloc(8 + 36 * list.length)
  b.writeInt32LE(2, 0)
  b.writeInt32LE(list.length, 4)
  list.forEach((m, i) => [...m.position, ...m.normal, m.quality, m.radius, 0].forEach((v, k) => b.writeFloatLE(v, 8 + 36 * i + 4 * k)))
  return b
}

export function globalBlob(list) {
  const b = Buffer.alloc(8 + 104 * list.length)
  b.writeInt32LE(3, 0)
  b.writeInt32LE(list.length, 4)
  list.forEach((p, i) => [...p, 0, 0, 1].forEach((v, k) => b.writeDoubleLE(v, 8 + 104 * i + 8 * k)))
  return b
}

/**
 * A Revo Scan 6 project folder: <name>.revox, param/Pl.bin and cache/frames.dataset, its frames from `frames`
 * ([{ pose, blob, markers? }], markers [{ position, normal, quality, radius }] in its camera) in a table of `kind`.
 * Options let a test break it.
 */
export function makeProject({ kind = 'depth', frames, version = 2, header = 'RPAlgo_file_sys\0', markers = true, globals = null, lineType = 16, colour = null } = {}) {
  const dir = tempDir('s2c-frames-')
  fs.mkdirSync(path.join(dir, 'param'))
  fs.mkdirSync(path.join(dir, 'cache'))
  const pl = Buffer.alloc(40)
  ;[0, CAM.fx, 0, CAM.cx, 0, CAM.fy, CAM.cy, 0, 0, 1].forEach((v, i) => pl.writeFloatLE(v, 4 * i))
  fs.writeFileSync(path.join(dir, 'param', 'Pl.bin'), pl)
  // Scanned in colour: the colour camera (param/Prgb.bin, param/LC_RT.bin) and a picture blob for each frame that has one.
  if (colour) {
    const k = Buffer.alloc(40)
    ;[0, colour.fx, 0, colour.cx, 0, colour.fy, colour.cy, 0, 0, 1].forEach((v, i) => k.writeFloatLE(v, 4 * i))
    fs.writeFileSync(path.join(dir, 'param', 'Prgb.bin'), k)
    const rt = Buffer.alloc(48)
    ;[...colour.R, ...colour.t].forEach((v, i) => rt.writeFloatLE(v, 4 * i))
    fs.writeFileSync(path.join(dir, 'param', 'LC_RT.bin'), rt)
  }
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
    if (f.markers) db.prepare('INSERT INTO Frame_Attr_marker VALUES (?, 1, ?)').run(id, markerBlob(f.markers))
    else if (markers) db.prepare('INSERT INTO Frame_Attr_marker VALUES (?, 1, ?)').run(id, markerBlob([{ position: [10, 20, 300], normal: [0, 0, -1], quality: 0.7, radius: 3 }]))
  })
  if (globals) db.prepare('INSERT INTO table_global_markers VALUES (1, 2, ?, ?)').run(globals.length, globalBlob(globals))
  if (colour) {
    db.exec('CREATE TABLE Frame_Attr_rgb (id INTEGER PRIMARY KEY, version INT, data BLOB)')
    frames.forEach((f, id) => {
      if (f.picture) db.prepare('INSERT INTO Frame_Attr_rgb VALUES (?, 1, ?)').run(id, f.picture)
    })
  }
  db.close()
  const fd = fs.openSync(file, 'r+')
  fs.writeSync(fd, Buffer.from(header, 'latin1'), 0, 16, 0)
  fs.closeSync(fd)
  return dir
}

/** Every file under dir with its hash and time, to show a folder came out untouched. */
export function snapshot(dir) {
  const out = {}
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue
    const f = path.join(e.parentPath, e.name)
    const s = fs.statSync(f)
    out[path.relative(dir, f)] = `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')} ${s.mtimeMs}`
  }
  return out
}
