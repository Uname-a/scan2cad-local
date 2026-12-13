// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A texture made from the colour pictures a scanner's project keeps
// (CLEANUP.md K63, its second part): Revo Scan's projects scanned in colour
// keep a picture a frame, taken by a colour camera beside the depth cameras.
// Each triangle of the mesh written is given a square of a new picture,
// coloured from the one frame that sees it best: facing it most squarely,
// and not hidden there (its depth at that place is the triangle's). A
// triangle no frame sees stays grey. The project is only read, from a copy
// its brand's reader makes; the take records which project and how its
// frames were placed (bridge.js, capture-source.json).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { brandOf } from './addons.js'
import { readState } from '../cloud/clean.js'
import { picturesOf, squareLayout, toneOf } from '../cloud/texture.js'
import { readPicture, sampleAt } from '../cloud/picturefile.js'
import { stlCorners } from '../verify.js'

/** Where a take records the project it came from, in its job's folder. */
export const SOURCE_FILE = 'capture-source.json'

/**
 * What a take records (bridge.js): { brand, dir (the project's folder), project (its name), file (the scan's name in the
 * job's input), stamp (its frames file's size and time then), skip: [frame ids left out], poses: [[id, pose]] (placed
 * again by the mending) }.
 */
export function writeCaptureSource(jobDir, source) {
  fs.writeFileSync(path.join(jobDir, SOURCE_FILE), JSON.stringify(source))
}

export function readCaptureSource(jobDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(jobDir, SOURCE_FILE), 'utf8'))
  } catch {
    return null
  }
}

/** A frames file's size and time: whether a project is as it was when it was taken. */
export function framesStamp(projectDir) {
  try {
    const st = fs.statSync(path.join(projectDir, 'cache', 'frames.dataset'))
    return `${st.size}/${Math.round(st.mtimeMs)}`
  } catch {
    return null
  }
}

/** A frame's colour picture decoded, red first (a camera whose pictures decode blue first, bgr, swapped back). */
function colourPicture(reader, id) {
  const pic = readPicture(reader.picture(id))
  if (reader.info.colourCamera?.bgr) {
    const d = pic.data
    for (let o = 0; o < d.length; o += 3) {
      const b = d[o]
      d[o] = d[o + 2]
      d[o + 2] = b
    }
  }
  return pic
}

/** A rigid 4 × 4's inverse, both row by row. */
function inverseRows(m) {
  const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]
  const t = [m[3], m[7], m[11]]
  return [r[0], r[1], r[2], -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), r[3], r[4], r[5], -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), r[6], r[7], r[8], -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]), 0, 0, 0, 1]
}

/** A frame's depth as a picture (mm, 0 where none), at its own size. */
function depthImage(f) {
  const img = new Float32Array(f.width * f.height)
  for (let j = 0; j < f.pixels.length; j++) img[f.pixels[j]] = f.points[3 * j + 2]
  return img
}

/** The most a picture's dots may lie from where its markers fall, at the median, for it to be used (pixels at 1600 wide). */
export const MAX_DOT_OFFSET = 6

/**
 * Where the markers fall in a colour picture placed by a pose, against the white dots there: the median distance in
 * pixels (at the colour camera's width), or null where fewer than 5 dots are in view. world: [[x, y, z]] markers in the
 * scan's frame.
 */
export function dotOffset(pic, cc, pose, world) {
  const inv = inverseRows(pose)
  const k = pic.width / cc.width
  const R = Math.round(22 * k)
  const lum = (x, y) => {
    const o = 3 * (y * pic.width + x)
    return pic.data[o] + pic.data[o + 1] + pic.data[o + 2]
  }
  const off = []
  for (const w of world) {
    const px = inv[0] * w[0] + inv[1] * w[1] + inv[2] * w[2] + inv[3]
    const py = inv[4] * w[0] + inv[5] * w[1] + inv[6] * w[2] + inv[7]
    const pz = inv[8] * w[0] + inv[9] * w[1] + inv[10] * w[2] + inv[11]
    const qx = cc.R[0] * px + cc.R[1] * py + cc.R[2] * pz + cc.t[0]
    const qy = cc.R[3] * px + cc.R[4] * py + cc.R[5] * pz + cc.t[1]
    const qz = cc.R[6] * px + cc.R[7] * py + cc.R[8] * pz + cc.t[2]
    if (!(qz > 1)) continue
    const u = Math.round(((cc.fx * qx) / qz + cc.cx) * k)
    const v = Math.round(((cc.fy * qy) / qz + cc.cy) * k)
    if (u < R || v < R || u >= pic.width - R || v >= pic.height - R) continue
    // The bright pixels' middle round it: a dot is white on black.
    let top = 0
    for (let y = v - R; y <= v + R; y++) for (let x = u - R; x <= u + R; x++) top = Math.max(top, lum(x, y))
    if (top < 300) continue
    let sx = 0
    let sy = 0
    let n = 0
    for (let y = v - R; y <= v + R; y++)
      for (let x = u - R; x <= u + R; x++)
        if (lum(x, y) > 0.6 * top) {
          sx += x
          sy += y
          n++
        }
    off.push(Math.hypot(sx / n - u, sy / n - v) / k)
  }
  if (off.length < 5) return null
  off.sort((a, b) => a - b)
  return off[Math.floor(off.length / 2)]
}

/**
 * Each colour picture with the frame it is placed by (CLEANUP.md K63): [{ picture (the frame it is kept with), at (the
 * frame whose pose places it), off (its dots' median offset, px, or null) }]. The colour camera is slower than the depth:
 * a picture repeats over two or three frames, and was taken a frame or two after the first it is kept with (Revo, 7
 * December: dots 2 to 4 px from their markers by the next frame's pose, 10 to 14 by its own). So each is tried with its
 * frame's pose and the next three, its markers against its white dots, and placed by the closest; a picture none
 * places within MAX_DOT_OFFSET is left out. With no markers in view, the next frame's.
 */
export function placePictures(reader, ids, poseOf, { log = () => {} } = {}) {
  const cc = reader.info.colourCamera
  const groups = []
  let last = null
  for (const id of ids) {
    if (!poseOf(id)) continue
    const jpg = reader.picture(id)
    if (!jpg) continue
    const h = crypto.createHash('sha1').update(jpg).digest('hex')
    if (h !== last) groups.push(id)
    last = h
  }
  // The markers each frame saw, in the scan's frame, one where several lie within 2 mm.
  const world = []
  for (const id of ids) {
    const P = poseOf(id)
    if (!P) continue
    for (const m of reader.markers?.(id) ?? []) {
      const p = m.position
      const w = [0, 1, 2].map((k) => P[4 * k] * p[0] + P[4 * k + 1] * p[1] + P[4 * k + 2] * p[2] + P[4 * k + 3])
      if (!world.some((q) => Math.hypot(q[0] - w[0], q[1] - w[1], q[2] - w[2]) < 2)) world.push(w)
    }
  }
  const out = []
  let dropped = 0
  for (const id of groups) {
    const k = ids.indexOf(id)
    const tries = ids.slice(k, k + 4).filter((c) => poseOf(c))
    let at = tries[1] ?? tries[0]
    let off = null
    if (world.length) {
      let pic
      try {
        pic = colourPicture(reader, id)
      } catch {
        continue
      }
      for (const c of tries) {
        const o = dotOffset(pic, cc, poseOf(c), world)
        if (o !== null && (off === null || o < off)) {
          off = o
          at = c
        }
      }
      if (off !== null && off > MAX_DOT_OFFSET) {
        dropped++
        continue
      }
    }
    out.push({ picture: id, at, off })
  }
  const offs = out.filter((p) => p.off !== null).map((p) => p.off)
  log(`Colour pictures: ${out.length} placed${offs.length ? `, their dots ${Math.min(...offs).toFixed(1)} to ${Math.max(...offs).toFixed(1)} px from their markers` : ''}${dropped ? `; ${dropped} left out, no frame placing them within ${MAX_DOT_OFFSET} px` : ''}`)
  return out
}

/**
 * The texture for a mesh (an STL in mm, in the cleanup's frame) from a project's frames: reader, a brand's frame
 * reader as openFrames gives it (info.camera, info.colourCamera, frames ids, frame(id), picture(id), pose(id)).
 * scanPose: where the cleanup placed the scan (16, column by column); skip, poses: the frames left out and those placed
 * again, as the take fused them. Returns { uv, picture, seen (triangles coloured), unseen, frames (pictures used) },
 * or null where the project has no colour pictures.
 */
export function textureFromFrames(stlFile, reader, { scanPose = null, skip = [], poses = [], maxBaked, brightness = 0, contrast = 0, log = () => {} } = {}) {
  const cam = reader.info.camera
  const cc = reader.info.colourCamera
  if (!cam || !cc) return null
  const corners = stlCorners(fs.readFileSync(stlFile))
  const faces = Math.floor(corners.length / 9)
  // The cleanup's frame back to the scan's (the frames' world): the inverse of its pose.
  const P = new Float64Array(corners.length)
  const sp = scanPose ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const back = inverseRows([sp[0], sp[4], sp[8], sp[12], sp[1], sp[5], sp[9], sp[13], sp[2], sp[6], sp[10], sp[14], 0, 0, 0, 1])
  for (let i = 0; i < corners.length; i += 3) {
    const [x, y, z] = [corners[i], corners[i + 1], corners[i + 2]]
    P[i] = back[0] * x + back[1] * y + back[2] * z + back[3]
    P[i + 1] = back[4] * x + back[5] * y + back[6] * z + back[7]
    P[i + 2] = back[8] * x + back[9] * y + back[10] * z + back[11]
  }
  // Each triangle's middle, its unit normal, and how far its corners reach from the middle.
  const mid = new Float64Array(3 * faces)
  const nrm = new Float64Array(3 * faces)
  for (let f = 0; f < faces; f++) {
    const o = 9 * f
    for (let a = 0; a < 3; a++) mid[3 * f + a] = (P[o + a] + P[o + 3 + a] + P[o + 6 + a]) / 3
    const u = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]]
    const v = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    for (let a = 0; a < 3; a++) nrm[3 * f + a] = n[a] / l
  }
  const left = new Set(skip.map(Number))
  const placed = new Map(poses.map(([id, m]) => [Number(id), m]))
  const ids = reader.info.ids.filter((id) => !left.has(Number(id)))
  // First, each triangle's best frame: the one that sees its middle most squarely and finds its depth there.
  const best = new Float32Array(faces)
  const bestFrame = new Int32Array(faces).fill(-1)
  const withPicture = []
  const lc = { R: cc.R, t: cc.t }
  const poseOf = (id) => placed.get(Number(id)) ?? reader.pose(id)
  // Each picture with the frame that places it, and that frame's depth to tell what it hides.
  for (const { picture, at } of placePictures(reader, ids, poseOf, { log })) {
    const pose = poseOf(at)
    const f = reader.frame(at)
    if (!f?.pixels?.length) continue
    withPicture.push({ picture, at })
    const k = withPicture.length - 1
    const inv = inverseRows(pose)
    const depth = depthImage(f)
    const s = f.width / cam.width
    const fx = cam.fx * s
    const fy = cam.fy * s
    const cx = (cam.cx + 0.5) * s - 0.5
    const cy = (cam.cy + 0.5) * s - 0.5
    const eye = [pose[3], pose[7], pose[11]]
    for (let t = 0; t < faces; t++) {
      const [mx, my, mz] = [mid[3 * t], mid[3 * t + 1], mid[3 * t + 2]]
      const px = inv[0] * mx + inv[1] * my + inv[2] * mz + inv[3]
      const py = inv[4] * mx + inv[5] * my + inv[6] * mz + inv[7]
      const pz = inv[8] * mx + inv[9] * my + inv[10] * mz + inv[11]
      if (!(pz > 1)) continue
      // Facing: either side of the triangle (an open mesh's may be turned either way); the hidden are told by depth.
      const dx = eye[0] - mx
      const dy = eye[1] - my
      const dz = eye[2] - mz
      const dl = Math.hypot(dx, dy, dz)
      const facing = Math.abs((dx * nrm[3 * t] + dy * nrm[3 * t + 1] + dz * nrm[3 * t + 2]) / dl)
      if (facing <= best[t] || facing < 0.2) continue
      // In the colour picture.
      const qx = lc.R[0] * px + lc.R[1] * py + lc.R[2] * pz + lc.t[0]
      const qy = lc.R[3] * px + lc.R[4] * py + lc.R[5] * pz + lc.t[1]
      const qz = lc.R[6] * px + lc.R[7] * py + lc.R[8] * pz + lc.t[2]
      if (!(qz > 1)) continue
      const u = (cc.fx * qx) / qz + cc.cx
      const v = (cc.fy * qy) / qz + cc.cy
      if (u < 2 || v < 2 || u > cc.width - 3 || v > cc.height - 3) continue
      // Seen there: the frame's depth near its place is its own (within 1.5 mm, or 1 % of the distance).
      const x = Math.round((fx * px) / pz + cx)
      const y = Math.round((fy * py) / pz + cy)
      if (x < 1 || y < 1 || x >= f.width - 1 || y >= f.height - 1) continue
      let near = Infinity
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const d = depth[(y + j) * f.width + x + i]
          if (d > 0) near = Math.min(near, Math.abs(d - pz))
        }
      if (!(near <= Math.max(1.5, 0.01 * pz))) continue
      best[t] = facing
      bestFrame[t] = k
    }
  }
  if (!withPicture.length) return null
  // Then each frame's picture read once, and its triangles' squares filled from it.
  const layout = squareLayout(faces, { maxBaked })
  const { s, W, H } = layout
  const data = new Uint8Array(3 * W * H).fill(128)
  const uv = new Float32Array(6 * faces)
  for (let q = 0; q < faces; q++)
    for (let c = 0; c < 3; c++) {
      const [x, y] = layout.corner(q, c)
      uv[6 * q + 2 * c] = x / W
      uv[6 * q + 2 * c + 1] = 1 - y / H
    }
  const byFrame = withPicture.map(() => [])
  for (let t = 0; t < faces; t++) if (bestFrame[t] >= 0) byFrame[bestFrame[t]].push(t)
  const lw = new Float64Array(3)
  const rgb = new Uint8Array(3)
  let used = 0
  let seen = 0
  for (let k = 0; k < withPicture.length; k++) {
    if (!byFrame[k].length) continue
    const { picture, at } = withPicture[k]
    let pic
    try {
      pic = colourPicture(reader, picture)
    } catch (err) {
      log(`Frame ${picture}'s colour picture not read: ${err.message}`)
      continue
    }
    used++
    seen += byFrame[k].length
    const inv = inverseRows(poseOf(at))
    const ks = pic.width / cc.width
    for (const t of byFrame[k]) {
      const x0 = (t % layout.cols) * s
      const y0 = Math.floor(t / layout.cols) * s
      const o = 9 * t
      for (let j = 0; j < s; j++)
        for (let i = 0; i < s; i++) {
          const [l0, l1, l2] = layout.weightsAt(i, j, lw)
          const mx = l0 * P[o] + l1 * P[o + 3] + l2 * P[o + 6]
          const my = l0 * P[o + 1] + l1 * P[o + 4] + l2 * P[o + 7]
          const mz = l0 * P[o + 2] + l1 * P[o + 5] + l2 * P[o + 8]
          const px = inv[0] * mx + inv[1] * my + inv[2] * mz + inv[3]
          const py = inv[4] * mx + inv[5] * my + inv[6] * mz + inv[7]
          const pz = inv[8] * mx + inv[9] * my + inv[10] * mz + inv[11]
          const qx = lc.R[0] * px + lc.R[1] * py + lc.R[2] * pz + lc.t[0]
          const qy = lc.R[3] * px + lc.R[4] * py + lc.R[5] * pz + lc.t[1]
          const qz = lc.R[6] * px + lc.R[7] * py + lc.R[8] * pz + lc.t[2]
          const u = ((cc.fx * qx) / qz + cc.cx) * ks
          const v = ((cc.fy * qy) / qz + cc.cy) * ks
          sampleAt(pic, (u + 0.5) / pic.width, 1 - (v + 0.5) / pic.height, rgb)
          const at = 3 * ((y0 + j) * W + x0 + i)
          data[at] = rgb[0]
          data[at + 1] = rgb[1]
          data[at + 2] = rgb[2]
        }
    }
  }
  return { uv, picture: toneOf({ width: W, height: H, data }, { brightness, contrast }), seen, unseen: faces - seen, frames: used }
}

/**
 * A cleanup's mesh's texture from the project its scan was taken from (in the worker, work.js), where the take
 * recorded one, the project is as it was, and it kept colour pictures: { uv, png, width, height, kept: 0, baked,
 * seen, unseen, frames, from: 'frames', view (picturesOf) }, or null.
 */
export async function framesTextureOfJob(jobDir, stl, { brightness = 0, contrast = 0, log = () => {} } = {}) {
  const src = readCaptureSource(jobDir)
  if (!src) return null
  const brand = brandOf(src.brand)
  if (!brand?.openFrames) return null
  const scan = readState(jobDir).scans.find((s) => s.name === src.file)
  if (!scan) return null
  if (!fs.existsSync(src.dir) || framesStamp(src.dir) !== src.stamp) {
    log(`The texture from ${src.project}'s colour pictures: the project is gone or has changed since the scan was taken`)
    return null
  }
  const workDir = path.join(jobDir, 'texturing')
  const reader = await brand.openFrames(src.dir, { workDir })
  try {
    if (!reader.info.colourCamera) return null
    const t = textureFromFrames(stl, reader, { scanPose: scan.pose, skip: src.skip ?? [], poses: src.poses ?? [], log })
    if (!t) return null
    const { png, view } = picturesOf(t.picture, { brightness, contrast })
    return { uv: t.uv, png, width: t.picture.width, height: t.picture.height, kept: 0, baked: t.seen + t.unseen, seen: t.seen, unseen: t.unseen, frames: t.frames, from: 'frames', view }
  } finally {
    reader.close()
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}
