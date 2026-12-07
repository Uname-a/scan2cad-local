// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan 6's saved frames (CAPTURE.md Y18; the layout in
// docs/capture-frames-file.md, found in Y6). A project's cache/frames.dataset
// is SQLite with its first 16 bytes renamed. It is never opened where it lies:
// it is copied into a work folder, with what still waits in its write-ahead log
// (frames.dataset-wal) moved in, the copy's header put back, and the copy
// opened read-only with Node's own SQLite. The project folder is only read.
// Frames come out one at a time, so a scan of 1.6 GB needs the memory of one
// frame, not of the scan.
//
// What a frame holds depends on the mode it was scanned in:
// - laser modes: points already worked out (Frame_Attr_points), in the frame's
//   camera, mm;
// - full-field and some others: depth (Frame_Attr_rgbd), a bit mask of the
//   pixels that have one and a 16-bit depth for each, in the left rectified
//   camera of param/Pl.bin. It is turned into points here, so every frame comes
//   out the same way.
// A frame's pose takes its points into the scan's frame: world = pose · p, in
// mm, the world being frame 0's camera. Where Revo Scan keeps optimised poses
// they are used; in every project read so far they equal the stored ones.
//
// Read for your own use (CAPTURE.md decision 1); nothing built on it goes to a
// client before the lawyer's read (Y2).

import fs from 'node:fs'
import path from 'node:path'
import { checkRoom } from '../../../disk.js'
import { readMarkerFile } from '../../../cloud/markerfile.js'

const OWN_HEADER = 'RPAlgo_file_sys\0'
const SQLITE_HEADER = 'SQLite format 3\0'
const FILE_VERSIONS = [2] // FrameVersion values read so far (Y17: anything else is said, not guessed)
const POSE_BYTES = 4 + 16 * 8
const MARKER_BYTES = 36
const FULL_WIDTH = 1600 // the width Pl.bin is written for; depth kept at 800 × 600 uses the camera halved

const fail = (msg) => Object.assign(new Error(msg), { code: 'frames-unreadable' })
const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength)

/** Whether a file begins as Revo Scan's frames file does. */
export const isFramesHead = (head) => head.length >= 16 && head.toString('latin1', 0, 16) === OWN_HEADER

/** SQLite's running checksum of a write-ahead log, over buf[off, off + len), from s = [s0, s1]. */
function walSum(buf, off, len, s, bigEndian) {
  let a = s[0]
  let b = s[1]
  for (let i = off; i < off + len; i += 8) {
    a = (a + (bigEndian ? buf.readUInt32BE(i) : buf.readUInt32LE(i)) + b) >>> 0
    b = (b + (bigEndian ? buf.readUInt32BE(i + 4) : buf.readUInt32LE(i + 4)) + a) >>> 0
  }
  return [a, b]
}

/**
 * Revo Scan keeps its frames file in SQLite's write-ahead mode, and what it wrote last can still sit in
 * frames.dataset-wal, not yet moved into the file: some projects keep every frame there and only an empty file
 * beside it. A copy of the file is brought up to date from a copy of the log here, as SQLite's own checkpoint would:
 * each page of the log up to its last commit, its salts and running checksum checked, written over its place, and
 * the file cut to the size that commit gave it. SQLite cannot be left to read the log itself, because the log's
 * page 1 carries Revo Scan's renamed header too. Returns the number of pages written (0: no usable log).
 */
export function replayWal(dbFile, walFile) {
  const fd = fs.openSync(walFile, 'r')
  try {
    const head = Buffer.alloc(32)
    if (fs.readSync(fd, head, 0, 32, 0) < 32) return 0
    const magic = head.readUInt32BE(0)
    if (magic !== 0x377f0682 && magic !== 0x377f0683) return 0 // not a log: SQLite would pass it by as well
    const bigEndian = magic === 0x377f0683
    const pageSize = head.readUInt32BE(8)
    if (pageSize < 512 || pageSize > 65536 || pageSize & (pageSize - 1)) return 0
    let sum = walSum(head, 0, 24, [0, 0], bigEndian)
    if (sum[0] !== head.readUInt32BE(24) || sum[1] !== head.readUInt32BE(28)) return 0
    const salt = [head.readUInt32BE(16), head.readUInt32BE(20)]
    const frame = Buffer.alloc(24 + pageSize)
    const pending = new Map()
    const committed = new Map() // page → where its last committed image lies in the log
    let pages = 0
    for (let off = 32; fs.readSync(fd, frame, 0, frame.length, off) === frame.length; off += frame.length) {
      // A frame of an older round of the log, or one cut short, ends it.
      if (frame.readUInt32BE(8) !== salt[0] || frame.readUInt32BE(12) !== salt[1]) break
      sum = walSum(frame, 0, 8, sum, bigEndian)
      sum = walSum(frame, 24, pageSize, sum, bigEndian)
      if (sum[0] !== frame.readUInt32BE(16) || sum[1] !== frame.readUInt32BE(20)) break
      pending.set(frame.readUInt32BE(0), off + 24)
      if (frame.readUInt32BE(4)) {
        for (const [p, at] of pending) committed.set(p, at)
        pending.clear()
        pages = frame.readUInt32BE(4)
      }
    }
    if (!pages) return 0
    const dfd = fs.openSync(dbFile, 'r+')
    try {
      const h = Buffer.alloc(2)
      fs.readSync(dfd, h, 0, 2, 16)
      const filePageSize = h.readUInt16BE(0) === 1 ? 65536 : h.readUInt16BE(0)
      if (filePageSize !== pageSize) throw fail(`cache/frames.dataset-wal is written in pages of ${pageSize} bytes and the frames file in ${filePageSize}: the two do not belong together.`)
      const page = Buffer.alloc(pageSize)
      let written = 0
      for (const [p, at] of committed) {
        if (p < 1 || p > pages) continue
        fs.readSync(fd, page, 0, pageSize, at)
        fs.writeSync(dfd, page, 0, pageSize, (p - 1) * pageSize)
        written++
      }
      fs.ftruncateSync(dfd, pages * pageSize)
      return written
    } finally {
      fs.closeSync(dfd)
    }
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * The left rectified camera, from a project's param/Pl.bin: { fx, fy, cx, cy, width, height }, for 1600 × 1200.
 * Pl.bin is ten float32: a 0, then the 3 × 3 matrix fx 0 cx / 0 fy cy / 0 0 1, row by row.
 */
export function readCamera(projectDir) {
  const file = path.join(projectDir, 'param', 'Pl.bin')
  let buf
  try {
    buf = fs.readFileSync(file)
  } catch {
    throw fail('This Revo Scan project has no camera file (param/Pl.bin), so its depth frames cannot be placed.')
  }
  if (buf.length !== 40) throw fail(`param/Pl.bin is ${buf.length} bytes, not the 40 this app knows: a Revo Scan version it has not seen yet.`)
  const f = (i) => buf.readFloatLE(4 * i)
  const cam = { fx: f(1), cx: f(3), fy: f(5), cy: f(6), width: FULL_WIDTH, height: 1200 }
  if (![cam.fx, cam.fy, cam.cx, cam.cy].every((v) => Number.isFinite(v) && v > 0) || f(9) !== 1) throw fail('param/Pl.bin does not hold a camera this app can read.')
  return cam
}

/**
 * The colour camera, from a project's param/Prgb.bin and param/LC_RT.bin (CLEANUP.md K63): { fx, fy, cx, cy, width,
 * height, R (3 × 3, row by row), t (mm) }: a point p of the left rectified camera (a depth frame's) is at R · p + t in
 * it. Prgb.bin is laid out as Pl.bin; LC_RT.bin twelve float32, the rotation row by row, then the offset. Checked on
 * 7 December against the colours the frames store (docs/capture-frames-file.md): the lens numbers (Distort.bin) are
 * not used, the picture being straight already. Null where the project has no colour camera.
 */
export function readColourCamera(projectDir) {
  let k
  let rt
  try {
    k = fs.readFileSync(path.join(projectDir, 'param', 'Prgb.bin'))
    rt = fs.readFileSync(path.join(projectDir, 'param', 'LC_RT.bin'))
  } catch {
    return null
  }
  if (k.length !== 40 || rt.length !== 48) return null
  const f = (b, i) => b.readFloatLE(4 * i)
  const cam = { fx: f(k, 1), cx: f(k, 3), fy: f(k, 5), cy: f(k, 6), width: FULL_WIDTH, height: 1200, R: Array.from({ length: 9 }, (_, i) => f(rt, i)), t: [f(rt, 9), f(rt, 10), f(rt, 11)] }
  if (![cam.fx, cam.fy, cam.cx, cam.cy].every((v) => Number.isFinite(v) && v > 0) || ![...cam.R, ...cam.t].every(Number.isFinite)) return null
  return cam
}

/** A colour picture's blob: int32 1, int32 0, int32 the length, then the picture (a JPEG). Returns its bytes, or null. */
export function decodeColourPicture(u8) {
  if (u8.byteLength < 16) return null
  const v = view(u8)
  const len = v.getUint32(8, true)
  if (v.getInt32(0, true) !== 1 || len < 4 || 12 + len > u8.byteLength) return null
  return Buffer.from(u8.buffer, u8.byteOffset + 12, len)
}

/** A pose blob: int32 version 1, then a 4 × 4 matrix of doubles, row by row. */
export function decodePose(u8) {
  if (u8.byteLength !== POSE_BYTES) throw fail(`A pose is ${u8.byteLength} bytes, not ${POSE_BYTES}.`)
  const v = view(u8)
  if (v.getInt32(0, true) !== 1) throw fail(`A pose of version ${v.getInt32(0, true)}: a Revo Scan version this app has not seen yet.`)
  const m = new Float64Array(16)
  for (let i = 0; i < 16; i++) m[i] = v.getFloat64(4 + 8 * i, true)
  // A scan resumed in sections numbers its frames section · 2^32 + frame, and places the later sections by a product
  // of matrices: their corner keeps the product's round-off, 1 − a few 1e-15. That is still a placement.
  if (!m.every(Number.isFinite) || Math.abs(m[15] - 1) > 1e-9) throw fail('A pose that is not a placement.')
  m[15] = 1
  return m
}

/**
 * A laser frame's points: int32 version 4, int32 n; [int32 0][int32 8 + 12n][int32 1][int32 0] and n × float32 x y z;
 * then [int32 8 + 4n][int32 4][int32 0] and n × float32 weights; then an int32 0. Returns { points: Float32Array(3n), weights }.
 */
export function decodePoints(u8) {
  if (u8.byteLength < 8) throw fail('A laser frame too short to hold its count.')
  const v = view(u8)
  const version = v.getInt32(0, true)
  const n = v.getInt32(4, true)
  if (version !== 4) throw fail(`A laser frame of version ${version}: a Revo Scan version this app has not seen yet.`)
  if (n === 0) return { points: new Float32Array(0), weights: new Float32Array(0) }
  // Lengths from the file are checked against the blob before anything is made of them (AUDIT-2026-11-30 S11).
  if (!(n > 0) || u8.byteLength !== 24 + 12 * n + 12 + 4 * n + 4) throw fail('A laser frame whose length does not match its count.')
  if (v.getInt32(12, true) !== 8 + 12 * n || v.getInt32(24 + 12 * n, true) !== 8 + 4 * n) throw fail('A laser frame laid out in a way this app does not know.')
  const points = new Float32Array(3 * n)
  for (let i = 0; i < 3 * n; i++) points[i] = v.getFloat32(24 + 4 * i, true)
  const weights = new Float32Array(n)
  const w0 = 24 + 12 * n + 12
  for (let i = 0; i < n; i++) weights[i] = v.getFloat32(w0 + 4 * i, true)
  return { points, weights }
}

/**
 * A depth frame, turned into points in its camera: int32 width, height, n, a flag, float32 scale (mm a unit);
 * a mask of width × height bits, most significant first, row by row; n uint16 depths, one per set bit; and when
 * bit 0 of the flag is set (a scan in colour), n × three bytes of colour, one per point, blue, green, red: given
 * here red, green, blue (checked 7 December against the frame's colour picture, CLEANUP.md K63: 5.6 and 7.4 of 255
 * apart on two frames read so, 12 read the other way).
 * Returns { points: Float32Array(3n), width, height, pixels: Uint32Array(n), colors: Uint8Array(3n) | null }
 * (pixels: y · width + x).
 */
export function decodeDepth(u8, cam) {
  if (u8.byteLength < 20) throw fail('A depth frame too short to hold its size.')
  const v = view(u8)
  const w = v.getInt32(0, true)
  const h = v.getInt32(4, true)
  const n = v.getInt32(8, true)
  const colourBytes = v.getUint32(12, true) & 1 ? 3 : 0
  const scale = v.getFloat32(16, true)
  if (!(w > 0 && h > 0 && w <= 8192 && h <= 8192) || !(n >= 0 && n <= w * h) || !(scale > 0 && scale < 1)) throw fail('A depth frame whose size or scale cannot be right.')
  const maskBytes = Math.ceil((w * h) / 8)
  if (u8.byteLength !== 20 + maskBytes + (2 + colourBytes) * n) throw fail('A depth frame whose length does not match its count.')
  if (Math.abs(w / h - cam.width / cam.height) > 1e-6) throw fail(`A depth frame of ${w} × ${h}, not the shape of its camera.`)
  const k = w / cam.width
  const fx = cam.fx * k
  const fy = cam.fy * k
  const cx = (cam.cx + 0.5) * k - 0.5
  const cy = (cam.cy + 0.5) * k - 0.5
  const points = new Float32Array(3 * n)
  const pixels = new Uint32Array(n)
  let j = 0
  for (let b = 0; b < maskBytes; b++) {
    const byte = u8[20 + b]
    if (!byte) continue
    for (let bit = 0; bit < 8; bit++) {
      if (!(byte & (0x80 >> bit))) continue
      const px = 8 * b + bit
      if (px >= w * h || j >= n) throw fail('A depth frame whose mask does not match its count.')
      const x = px % w
      const y = (px - x) / w
      const z = v.getUint16(20 + maskBytes + 2 * j, true) * scale
      points[3 * j] = ((x - cx) * z) / fx
      points[3 * j + 1] = ((y - cy) * z) / fy
      points[3 * j + 2] = z
      pixels[j++] = px
    }
  }
  if (j !== n) throw fail('A depth frame whose mask does not match its count.')
  const c0 = 20 + maskBytes + 2 * n
  let colors = null
  if (colourBytes) {
    colors = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      colors[3 * i] = u8[c0 + 3 * i + 2]
      colors[3 * i + 1] = u8[c0 + 3 * i + 1]
      colors[3 * i + 2] = u8[c0 + 3 * i]
    }
  }
  return { points, width: w, height: h, pixels, colors }
}

/** A frame's markers: int32 version 2, int32 n, then n × nine float32: position, normal, quality (0 to 1), radius, 0. In the frame's camera. */
export function decodeMarkers(u8) {
  if (u8.byteLength < 8) throw fail('A marker list too short to hold its count.')
  const v = view(u8)
  const version = v.getInt32(0, true)
  const n = v.getInt32(4, true)
  if (version !== 2) throw fail(`A marker list of version ${version}: a Revo Scan version this app has not seen yet.`)
  if (!(n >= 0) || u8.byteLength !== 8 + MARKER_BYTES * n) throw fail('A marker list whose length does not match its count.')
  const out = []
  for (let i = 0; i < n; i++) {
    const f = (k) => v.getFloat32(8 + MARKER_BYTES * i + 4 * k, true)
    out.push({ position: [f(0), f(1), f(2)], normal: [f(3), f(4), f(5)], quality: f(6), radius: f(7) })
  }
  return out
}

/** Points in a frame's camera taken into the scan's frame by its pose (world = pose · p). A new array. */
export function placePoints(points, pose) {
  const out = new Float32Array(points.length)
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i]
    const y = points[i + 1]
    const z = points[i + 2]
    out[i] = pose[0] * x + pose[1] * y + pose[2] * z + pose[3]
    out[i + 1] = pose[4] * x + pose[5] * y + pose[6] * z + pose[7]
    out[i + 2] = pose[8] * x + pose[9] * y + pose[10] * z + pose[11]
  }
  return out
}

/** The project's .revox (plain JSON), or null when it has none. */
function readRevox(projectDir) {
  const name = fs.readdirSync(projectDir).find((f) => f.toLowerCase().endsWith('.revox'))
  if (!name) return null
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, name), 'utf8'))
  } catch {
    return null
  }
}

/**
 * Open a Revo Scan 6 project's frames, read-only, through a copy made in workDir.
 * Returns a reader; call close() when done, which deletes the copy.
 *
 *   const r = await openFrames(project, { workDir })
 *   r.info                       // { kind: 'points' | 'depth' | null, count, lineType, scanMode, pointPitch, … }
 *   for (const f of r.frames())  // { id, pose, points (in its camera), weights | pixels, … }, one at a time
 *   r.pose(id); r.markers(id); r.globalMarkers(); r.close()
 */
export async function openFrames(projectDir, { workDir, checkDisk = checkRoom } = {}) {
  if (!workDir) throw new Error('openFrames needs a work folder for its copy.')
  const source = path.join(projectDir, 'cache', 'frames.dataset')
  let stat
  try {
    stat = fs.statSync(source)
  } catch {
    throw fail('This Revo Scan project has no saved frames (cache/frames.dataset).')
  }
  const head = Buffer.alloc(16)
  const fd = fs.openSync(source, 'r')
  try {
    fs.readSync(fd, head, 0, 16, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (!isFramesHead(head)) throw fail('cache/frames.dataset does not begin as Revo Scan 6 writes it: a version this app has not seen yet.')

  const walSource = `${source}-wal`
  let walSize = 0
  try {
    walSize = fs.statSync(walSource).size
  } catch {
    /* no log beside it: everything is in the file */
  }

  fs.mkdirSync(workDir, { recursive: true })
  checkDisk(workDir, stat.size + walSize, { what: 'a copy of the scan\'s frames' })
  const dir = fs.mkdtempSync(path.join(workDir, 'frames-'))
  const copy = path.join(dir, 'frames.sqlite')
  let db
  try {
    // Off the service's thread: the file runs to gigabytes.
    await fs.promises.copyFile(source, copy)
    if (walSize > 32) {
      const wal = path.join(dir, 'frames.log')
      try {
        await fs.promises.copyFile(walSource, wal)
      } catch (e) {
        if (e.code !== 'ENOENT') throw e // gone since: Revo Scan has moved it into the file
      }
      if (fs.existsSync(wal)) {
        replayWal(copy, wal)
        fs.rmSync(wal, { force: true })
      }
    }
    const cfd = fs.openSync(copy, 'r+')
    try {
      fs.writeSync(cfd, Buffer.from(SQLITE_HEADER, 'latin1'), 0, 16, 0)
      // The copy holds everything now and never has a log beside it: marked as a file without one (bytes 18 and 19).
      fs.writeSync(cfd, Buffer.from([1, 1]), 0, 2, 18)
    } finally {
      fs.closeSync(cfd)
    }
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(copy, { readOnly: true })
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw e.code === 'frames-unreadable' ? e : fail(`The saved frames could not be opened: ${e.message}`)
  }

  const close = () => {
    try {
      db.close()
    } catch {
      /* already closed */
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
  try {
    return makeReader(db, projectDir, close)
  } catch (e) {
    close()
    throw e
  }
}

function makeReader(db, projectDir, close) {
  const tables = new Set(db.prepare("select name from sqlite_master where type = 'table'").all().map((r) => r.name))
  const version = tables.has('FrameVersion') ? db.prepare('select version from FrameVersion').get()?.version : undefined
  if (!FILE_VERSIONS.includes(version)) throw fail(`These saved frames are of version ${version ?? 'unknown'}, which this app does not know yet (it knows ${FILE_VERSIONS.join(', ')}).`)

  const kind = tables.has('Frame_Attr_points') ? 'points' : tables.has('Frame_Attr_rgbd') ? 'depth' : null
  const table = kind === 'points' ? 'Frame_Attr_points' : kind === 'depth' ? 'Frame_Attr_rgbd' : null
  const poseTable = tables.has('table_pose_optimized') ? 'table_pose_optimized' : tables.has('Frame_Attr_pose') ? 'Frame_Attr_pose' : null
  const cam = kind === 'depth' ? readCamera(projectDir) : null
  const revox = readRevox(projectDir)
  const scan = revox?.scan || {}

  const ids = table ? db.prepare(`select id from "${table}" order by id`).all().map((r) => r.id) : []
  const poseOf = poseTable ? db.prepare(`select data from "${poseTable}" where id = ?`) : null
  const blobOf = table ? db.prepare(`select data from "${table}" where id = ?`) : null
  const markerOf = tables.has('Frame_Attr_marker') ? db.prepare('select data from Frame_Attr_marker where id = ?') : null
  // Scanned in colour (CLEANUP.md K63): a picture a frame, and the colour camera that took them.
  const colourCam = kind === 'depth' && tables.has('Frame_Attr_rgb') ? readColourCamera(projectDir) : null
  const pictureOf = colourCam ? db.prepare('select data from Frame_Attr_rgb where id = ?') : null
  const posed = poseTable ? db.prepare(`select count(*) as n from "${poseTable}"`).get().n : 0

  const frame = (id) => {
    const row = blobOf?.get(id)
    if (!row) return null
    const p = poseOf.get(id)
    if (!p) return { id, pose: null, points: new Float32Array(0) }
    const pose = decodePose(p.data)
    if (kind === 'points') {
      const { points, weights } = decodePoints(row.data)
      return { id, pose, points, weights }
    }
    const { points, width, height, pixels, colors } = decodeDepth(row.data, cam)
    return { id, pose, points, width, height, pixels, colors }
  }

  return {
    info: {
      version,
      kind,
      count: ids.length,
      posed,
      ids,
      camera: cam,
      // From the project file: which mode is which number is not yet known (Y5); they are carried, not named.
      lineType: scan.used_line_type ?? null,
      scanMode: scan.scan_mode ?? null,
      depthSize: scan.depth_width ? [scan.depth_width, scan.depth_height] : null,
      pointPitch: revox?.param_template?.postProcessParam?.pointPitch ?? null,
      globalMarkerScan: !!revox?.is_global_marker_based_scan,
      revoVersion: revox?.version ?? null,
      colourCamera: colourCam,
    },
    /** One frame by id, or null when it has no points or depth. */
    frame,
    /** The frames one at a time, in order: every `every`-th, from `from` (an index into info.ids). Frames with no pose are left out. */
    *frames({ from = 0, every = 1 } = {}) {
      for (let i = from; i < ids.length; i += Math.max(1, every | 0)) {
        const f = frame(ids[i])
        if (f?.pose) yield f
      }
    },
    /** The markers a frame saw, in its camera, or [] when it kept none. */
    /** A frame's place alone, or null: without its points (the marker layout check, CAPTURE.md Y66). */
    pose(id) {
      const p = poseOf?.get(id)
      return p ? decodePose(p.data) : null
    },
    markers(id) {
      const row = markerOf?.get(id)
      return row ? decodeMarkers(row.data) : []
    },
    /** A frame's colour picture (a JPEG's bytes, taken by info.colourCamera), or null where it has none. */
    picture(id) {
      const row = pictureOf?.get(id)
      return row ? decodeColourPicture(row.data) : null
    },
    /** The scan's global markers, [[x, y, z], ...] in the scan's frame: the same layout as a marker_framework.mkf (K27). */
    globalMarkers() {
      if (!tables.has('table_global_markers')) return []
      const row = db.prepare('select data from table_global_markers order by id limit 1').get()
      return row ? readMarkerFile(Buffer.from(row.data)) : []
    },
    close,
  }
}
