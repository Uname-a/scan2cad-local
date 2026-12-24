// SPDX-License-Identifier: AGPL-3.0-only
// A textured scan's picture carried onto the cleaned mesh (CLEANUP.md K63).
// The cleanup works on points: a scan's triangles, its UVs and its picture are
// left behind when it comes in, and the mesh is made again or changed by its
// steps. So the texture is put back at the end, from the scans as they came:
// - a triangle of the mesh that is one of a scan's own, its three corners on
//   the very same numbers (the mesh "as scanned", K24, a step that moved no
//   triangle), keeps its own UVs in the scan's own picture;
// - any other is laid on again: given a small square of a new picture of its
//   own, each pixel the colour of the scan's surface nearest it.
// One picture comes out: the scans' pictures side by side, the new squares
// under them. Brightness and contrast are set on it last. The points' colour
// stays as it is (K2, K53).

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { applyPose, readState } from './clean.js'
import { readMesh, plyTexture } from './meshread.js'
import { sampleAt } from './picturefile.js'
import { scanTriangles } from '../scanfile.js'
import { stlCorners } from '../verify.js'
import { MM_PER } from '../units.js'

/** The widest or tallest the scans' pictures are put together at, and the pixels the squares laid on again take at most. */
export const MAX_SIDE = 8192
export const MAX_BAKED = 4096 * 4096
/** The widest or tallest the picture is shown at in the cleanup page's view: an 8192 one at half, a quarter of the memory. */
export const VIEW_SIDE = 4096

// ---------------------------------------------------------------- a picture written

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function pngChunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
  return Buffer.concat([head, data, crc])
}

/**
 * A picture ({ width, height, data: RGB, a row after the last, top first }) as PNG bytes: 8-bit RGB, each row its "up"
 * filter. level: zlib's, 1 quicker and larger.
 */
export function writePng(pic, { level = 6 } = {}) {
  const { width: w, height: h, data } = pic
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = 3 * w
  const raw = Buffer.alloc(h * (row + 1))
  for (let y = 0; y < h; y++) {
    const o = y * (row + 1)
    raw[o] = y ? 2 : 0
    const at = y * row
    if (!y) raw.set(data.subarray(at, at + row), o + 1)
    else for (let i = 0; i < row; i++) raw[o + 1 + i] = (data[at + i] - data[at - row + i]) & 255
  }
  return Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level })), pngChunk('IEND', Buffer.alloc(0))])
}

/** Brightness and contrast (each −100 to 100, 0 leaves it) set on a picture's pixels, in place. */
export function toneOf(pic, { brightness = 0, contrast = 0 } = {}) {
  if (!brightness && !contrast) return pic
  const k = 1 + contrast / 100
  const shift = brightness * 1.275
  const lut = new Uint8Array(256)
  for (let c = 0; c < 256; c++) lut[c] = Math.max(0, Math.min(255, Math.round((c - 127.5) * k + 127.5 + shift)))
  const d = pic.data
  for (let i = 0; i < d.length; i++) d[i] = lut[d[i]]
  return pic
}

// ---------------------------------------------------------------- the scans' textures

/** Whether a scan's file names a picture, looked for cheaply (its head, or its bytes for glTF and FBX). */
export function namesPicture(file) {
  const e = path.extname(file).slice(1).toLowerCase()
  if (!['obj', 'ply', 'gltf', 'glb', 'fbx'].includes(e) || !fs.existsSync(file)) return false
  if (e === 'gltf' || e === 'glb' || e === 'fbx') {
    const b = fs.readFileSync(file)
    return e === 'fbx' ? b.includes('Texture') : b.includes('"images"')
  }
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(1 << 20)
    const n = fs.readSync(fd, head, 0, head.length, 0)
    const text = head.toString('latin1', 0, n)
    return e === 'obj' ? /^mtllib\s/m.test(text) : /^comment\s+TextureFile\s/im.test(text.split('end_header')[0])
  } finally {
    fs.closeSync(fd)
  }
}

/** A scan's triangles with their texture: { positions, triangles, tex: { uv, page, pictures } }, or null where it has none. */
export function meshTexture(file) {
  const e = path.extname(file).slice(1).toLowerCase()
  if (e === 'ply') {
    const tex = plyTexture(file)
    if (!tex) return null
    const t = scanTriangles(file)
    return t && t.triangles.length / 3 === tex.page.length ? { positions: t.positions, triangles: t.triangles, tex } : null
  }
  if (!['obj', 'gltf', 'glb', 'fbx'].includes(e)) return null
  const m = readMesh(file, { uv: true })
  return m.tex && m.triangles.length / 3 === m.tex.page.length ? { positions: m.positions, triangles: m.triangles, tex: m.tex } : null
}

/** A picture made another size, bilinear (a picture made smaller loses its finest detail, as any texture shown smaller does). */
function resized(pic, w, h) {
  if (pic.width === w && pic.height === h) return pic
  const data = new Uint8Array(3 * w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sampleAt(pic, (x + 0.5) / w, 1 - (y + 0.5) / h, data, 3 * (y * w + x))
  return { width: w, height: h, data }
}

/**
 * Pictures put together in a grid, each in a cell the size of the largest, made smaller where the whole would pass
 * MAX_SIDE: { atlas, cells: [{ x, y, w, h }] } in the atlas's pixels, from its top left.
 */
export function packPictures(pictures, maxSide = MAX_SIDE) {
  const n = pictures.length
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)
  const cw = Math.max(...pictures.map((p) => p.width))
  const ch = Math.max(...pictures.map((p) => p.height))
  const k = Math.min(1, maxSide / (cols * cw), maxSide / (rows * ch))
  const cells = pictures.map((p, i) => ({ x: (i % cols) * Math.floor(cw * k), y: Math.floor(i / cols) * Math.floor(ch * k), w: Math.max(1, Math.floor(p.width * k)), h: Math.max(1, Math.floor(p.height * k)) }))
  const W = cols * Math.floor(cw * k)
  const H = rows * Math.floor(ch * k)
  const data = new Uint8Array(3 * W * H).fill(128)
  pictures.forEach((p, i) => {
    const c = cells[i]
    const r = resized(p, c.w, c.h)
    for (let y = 0; y < c.h; y++) data.set(r.data.subarray(3 * y * c.w, 3 * (y + 1) * c.w), 3 * ((c.y + y) * W + c.x))
  })
  return { atlas: { width: W, height: H, data }, cells }
}

/**
 * The textured scans of a cleanup, placed as the cleanup places them (in mm, by their poses, as float32: so a corner
 * kept lands on the very numbers of its point, as kept.js matches them), their pictures in one: { positions
 * (Float32Array), triangles, uv (Float32Array, a triangle's corners' u v in the atlas, v up from the bottom, NaN for a
 * triangle with no picture), atlas, scans: [names] }, or null where no scan has a picture. scans: [{ name, units,
 * pose }]; fileOf(scan): its file.
 */
export function textureSource({ scans, fileOf, log = () => {} }) {
  const parts = []
  const pictures = []
  for (const s of scans) {
    const file = fileOf(s)
    if (!namesPicture(file)) continue
    let m
    try {
      m = meshTexture(file)
    } catch (err) {
      log(`${s.name}: its texture not read (${err.message})`)
      continue
    }
    if (!m) continue
    const P = Float32Array.from(m.positions)
    const k = MM_PER[s.units] ?? 1
    if (k !== 1) for (let i = 0; i < P.length; i++) P[i] *= k
    applyPose({ positions: P, count: P.length / 3, normals: null }, s.pose)
    const first = pictures.length
    // Only the pictures a triangle uses.
    const used = new Map()
    for (const p of m.tex.page) if (p >= 0 && !used.has(p)) used.set(p, pictures.push(m.tex.pictures[p]) - 1)
    parts.push({ name: s.name, P, T: m.triangles, uv: m.tex.uv, page: Int32Array.from(m.tex.page, (p) => (p >= 0 ? used.get(p) : -1)), first })
  }
  if (!parts.length) return null
  const { atlas, cells } = packPictures(pictures)
  const count = parts.reduce((a, p) => a + p.P.length / 3, 0)
  const tris = parts.reduce((a, p) => a + p.T.length / 3, 0)
  const positions = new Float32Array(3 * count)
  const triangles = new Uint32Array(3 * tris)
  const uv = new Float32Array(6 * tris)
  let vAt = 0
  let tAt = 0
  for (const part of parts) {
    positions.set(part.P, 3 * vAt)
    const nt = part.T.length / 3
    for (let t = 0; t < nt; t++, tAt++) {
      for (let c = 0; c < 3; c++) triangles[3 * tAt + c] = vAt + part.T[3 * t + c]
      const p = part.page[t]
      const u = part.uv.subarray(6 * t, 6 * t + 6)
      if (p < 0 || u.some((x) => Number.isNaN(x))) {
        uv.fill(NaN, 6 * tAt, 6 * tAt + 6)
        continue
      }
      // Into its cell: a triangle repeated past 0–1 brought back whole, then clamped.
      const fu = Math.floor((u[0] + u[2] + u[4]) / 3)
      const fv = Math.floor((u[1] + u[3] + u[5]) / 3)
      const cell = cells[p]
      for (let c = 0; c < 3; c++) {
        const x = cell.x + Math.min(1, Math.max(0, u[2 * c] - fu)) * cell.w
        const y = cell.y + (1 - Math.min(1, Math.max(0, u[2 * c + 1] - fv))) * cell.h
        uv[6 * tAt + 2 * c] = x / atlas.width
        uv[6 * tAt + 2 * c + 1] = 1 - y / atlas.height
      }
    }
    vAt += part.P.length / 3
  }
  return { positions, triangles, uv, atlas, scans: parts.map((p) => p.name) }
}

// ---------------------------------------------------------------- onto the mesh

const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)
/** A float32's bits, as a key's part. */
const bitsOf = (x) => {
  f32[0] = x
  return u32[0]
}

/** The closest point of triangle abc to p: its weights on a, b and c (Ericson, Real-Time Collision Detection 5.1.5). */
function closestWeights(px, py, pz, P, a, b, c, out) {
  const ax = P[3 * a]
  const ay = P[3 * a + 1]
  const az = P[3 * a + 2]
  const abx = P[3 * b] - ax
  const aby = P[3 * b + 1] - ay
  const abz = P[3 * b + 2] - az
  const acx = P[3 * c] - ax
  const acy = P[3 * c + 1] - ay
  const acz = P[3 * c + 2] - az
  const apx = px - ax
  const apy = py - ay
  const apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  const set = (wa, wb, wc) => {
    out[0] = wa
    out[1] = wb
    out[2] = wc
    const qx = ax + wb * abx + wc * acx - px
    const qy = ay + wb * aby + wc * acy - py
    const qz = az + wb * abz + wc * acz - pz
    return qx * qx + qy * qy + qz * qz
  }
  if (d1 <= 0 && d2 <= 0) return set(1, 0, 0)
  const bpx = px - P[3 * b]
  const bpy = py - P[3 * b + 1]
  const bpz = pz - P[3 * b + 2]
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return set(0, 1, 0)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return set(1 - v, v, 0)
  }
  const cpx = px - P[3 * c]
  const cpy = py - P[3 * c + 1]
  const cpz = pz - P[3 * c + 2]
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return set(0, 0, 1)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return set(1 - w, 0, w)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return set(0, 1 - w, w)
  }
  const den = 1 / (va + vb + vc)
  const v = vb * den
  const w = vc * den
  return set(1 - v - w, v, w)
}

/** The scans' triangles in a grid of cells, each listed in the cells its box meets: near(box) the ones in cells a box meets. */
function triangleGrid(P, T) {
  const nt = T.length / 3
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i += 3)
    for (let a = 0; a < 3; a++) {
      if (P[i + a] < min[a]) min[a] = P[i + a]
      if (P[i + a] > max[a]) max[a] = P[i + a]
    }
  // A cell about two triangles' edges across, no more than 1024 a side.
  let edge = 0
  const step = Math.max(1, Math.floor(nt / 2000))
  let k = 0
  for (let t = 0; t < nt; t += step, k++) edge += Math.hypot(P[3 * T[3 * t]] - P[3 * T[3 * t + 1]], P[3 * T[3 * t] + 1] - P[3 * T[3 * t + 1] + 1], P[3 * T[3 * t] + 2] - P[3 * T[3 * t + 1] + 2])
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6)
  const h = Math.max(2 * (edge / Math.max(1, k)), span / 1024, 1e-6)
  const n = [0, 1, 2].map((a) => Math.max(1, Math.ceil((max[a] - min[a]) / h) + 1))
  const cellOf = (v, a) => Math.min(n[a] - 1, Math.max(0, Math.floor((v - min[a]) / h)))
  const key = (x, y, z) => x + n[0] * (y + n[1] * z)
  const cells = new Map()
  for (let t = 0; t < nt; t++) {
    const lo = [0, 1, 2].map((a) => cellOf(Math.min(P[3 * T[3 * t] + a], P[3 * T[3 * t + 1] + a], P[3 * T[3 * t + 2] + a]), a))
    const hi = [0, 1, 2].map((a) => cellOf(Math.max(P[3 * T[3 * t] + a], P[3 * T[3 * t + 1] + a], P[3 * T[3 * t + 2] + a]), a))
    for (let z = lo[2]; z <= hi[2]; z++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let x = lo[0]; x <= hi[0]; x++) {
          const kk = key(x, y, z)
          const list = cells.get(kk)
          if (list) list.push(t)
          else cells.set(kk, [t])
        }
  }
  const stamp = new Int32Array(nt).fill(-1)
  let mark = 0
  return {
    h,
    /** The triangles listed in the cells a box (lo, hi in mm) meets, each once. */
    near(lo, hi) {
      mark++
      const out = []
      const a = [0, 1, 2].map((i) => cellOf(lo[i], i))
      const b = [0, 1, 2].map((i) => cellOf(hi[i], i))
      for (let z = a[2]; z <= b[2]; z++)
        for (let y = a[1]; y <= b[1]; y++)
          for (let x = a[0]; x <= b[0]; x++) {
            const list = cells.get(key(x, y, z))
            if (list)
              for (const t of list)
                if (stamp[t] !== mark) {
                  stamp[t] = mark
                  out.push(t)
                }
          }
      return out
    },
  }
}

/**
 * n triangles each given a square of a picture (CLEANUP.md K63), under `top` rows kept for another, at least `width`
 * wide: { s (the square's side, 3 to 32 pixels), cols, W, H, corner(q, c) → [x, y] (pixels from the picture's top
 * left: the square's (1, 1), (s − 1, 1), (1, s − 1) for corners 0, 1, 2) }, at most maxBaked pixels in the squares.
 * A pixel (i, j) of square q, at weights l0 l1 l2 on its triangle's corners: weightsAt(i, j) (clamped onto the
 * triangle at the square's margins, which a picture shown smoothed reads).
 */
export function squareLayout(n, { maxBaked = MAX_BAKED, top = 0, width = 0 } = {}) {
  const s = n ? Math.max(3, Math.min(32, Math.floor(Math.sqrt(maxBaked / n)))) : 0
  const cols = n ? Math.min(Math.ceil(Math.sqrt(n)), Math.floor(16384 / s)) : 0
  const rows = n ? Math.ceil(n / cols) : 0
  const W = Math.max(width, cols * s, 1)
  const H = Math.max(top + rows * s, 1)
  if (H > 16384) throw new Error(`Too many triangles to lay the texture on (${n.toLocaleString('en')}): fewer triangles, or the mesh as scanned.`)
  const corner = (q, c) => [(q % cols) * s + (c === 1 ? s - 1 : 1), top + Math.floor(q / cols) * s + (c === 2 ? s - 1 : 1)]
  const weightsAt = (i, j, out) => {
    let l1 = Math.max(0, (i + 0.5 - 1) / (s - 2))
    let l2 = Math.max(0, (j + 0.5 - 1) / (s - 2))
    if (l1 + l2 > 1) {
      const k = l1 + l2
      l1 /= k
      l2 /= k
    }
    out[0] = 1 - l1 - l2
    out[1] = l1
    out[2] = l2
    return out
  }
  return { s, cols, W, H, corner, weightsAt }
}

/**
 * The texture for a mesh (an STL in mm, as the cleanup writes it) from its scans' (textureSource): { uv (Float32Array,
 * u v of each of the STL's triangles' corners in the picture, v up from the bottom), picture ({ width, height, data
 * RGB }), kept (triangles with their own UVs), baked (laid on again) }. maxBaked: the most pixels the squares laid on
 * again take; brightness, contrast: −100 to 100.
 */
export function textureFor(stlFile, source, { maxBaked = MAX_BAKED, brightness = 0, contrast = 0 } = {}) {
  const corners = stlCorners(fs.readFileSync(stlFile))
  const faces = Math.floor(corners.length / 9)
  const SP = source.positions
  const ST = source.triangles
  // The scans' vertices by their exact numbers; their textured triangles by their three vertices, any order.
  const vid = new Map()
  const vOf = (x, y, z) => `${bitsOf(x)},${bitsOf(y)},${bitsOf(z)}`
  const sv = new Int32Array(SP.length / 3)
  for (let i = 0; i < sv.length; i++) {
    const k = vOf(SP[3 * i], SP[3 * i + 1], SP[3 * i + 2])
    let id = vid.get(k)
    if (id === undefined) vid.set(k, (id = vid.size))
    sv[i] = id
  }
  const triKey = (a, b, c) => (a < b ? (b < c ? `${a},${b},${c}` : a < c ? `${a},${c},${b}` : `${c},${a},${b}`) : a < c ? `${b},${a},${c}` : b < c ? `${b},${c},${a}` : `${c},${b},${a}`)
  const byTri = new Map()
  for (let t = 0; t < ST.length / 3; t++) {
    if (Number.isNaN(source.uv[6 * t])) continue
    const [a, b, c] = [sv[ST[3 * t]], sv[ST[3 * t + 1]], sv[ST[3 * t + 2]]]
    if (a === b || b === c || a === c) continue
    const k = triKey(a, b, c)
    if (!byTri.has(k)) byTri.set(k, t)
  }
  // Each of the mesh's triangles: its own UVs where it is one of the scans', else laid on again.
  const uv = new Float32Array(6 * faces)
  const from = new Int32Array(faces).fill(-1)
  const baked = []
  for (let f = 0; f < faces; f++) {
    const ids = [0, 1, 2].map((c) => vid.get(vOf(corners[9 * f + 3 * c], corners[9 * f + 3 * c + 1], corners[9 * f + 3 * c + 2])))
    const t = ids.every((x) => x !== undefined) ? byTri.get(triKey(ids[0], ids[1], ids[2])) : undefined
    if (t === undefined) {
      baked.push(f)
      continue
    }
    from[f] = t
    for (let c = 0; c < 3; c++) {
      const k = [0, 1, 2].find((q) => sv[ST[3 * t + q]] === ids[c])
      uv[6 * f + 2 * c] = source.uv[6 * t + 2 * k]
      uv[6 * f + 2 * c + 1] = source.uv[6 * t + 2 * k + 1]
    }
  }
  const kept = faces - baked.length
  // The picture: the scans' at the top where a triangle keeps its UVs, the squares laid on again under them.
  const src = source.atlas
  const topH = kept ? src.height : 0
  const layout = squareLayout(baked.length, { maxBaked, top: topH, width: kept ? src.width : 0 })
  const { s, cols, W, H } = layout
  const data = new Uint8Array(3 * W * H).fill(128)
  if (kept) {
    for (let y = 0; y < src.height; y++) data.set(src.data.subarray(3 * y * src.width, 3 * (y + 1) * src.width), 3 * y * W)
    // The UVs kept, into the larger picture.
    for (let f = 0; f < faces; f++) {
      if (from[f] < 0) continue
      for (let c = 0; c < 3; c++) {
        uv[6 * f + 2 * c] = (uv[6 * f + 2 * c] * src.width) / W
        uv[6 * f + 2 * c + 1] = 1 - ((1 - uv[6 * f + 2 * c + 1]) * src.height) / H
      }
    }
  }
  if (baked.length) {
    const grid = triangleGrid(SP, ST)
    const wts = new Float64Array(3)
    const lw = new Float64Array(3)
    const best = new Float64Array(3)
    const rgb = new Uint8Array(3)
    for (let q = 0; q < baked.length; q++) {
      const f = baked[q]
      const x0 = (q % cols) * s
      const y0 = topH + Math.floor(q / cols) * s
      const c0 = corners.subarray(9 * f, 9 * f + 9)
      for (let c = 0; c < 3; c++) {
        const [x, y] = layout.corner(q, c)
        uv[6 * f + 2 * c] = x / W
        uv[6 * f + 2 * c + 1] = 1 - y / H
      }
      // The scans' triangles near it: in the cells its box meets, grown till some are found.
      const lo = [0, 1, 2].map((a) => Math.min(c0[a], c0[3 + a], c0[6 + a]))
      const hi = [0, 1, 2].map((a) => Math.max(c0[a], c0[3 + a], c0[6 + a]))
      let near = []
      for (let grow = grid.h; !near.length && grow <= 16 * grid.h; grow *= 2) near = grid.near(lo.map((v) => v - grow), hi.map((v) => v + grow))
      // Only those that can be nearest to some point of it: a point of it lies within r of its middle, so a triangle
      // further than the middle's nearest by more than 2r is never nearest (a remeshed surface lies on its scan's,
      // and this leaves a few of the dozens round it).
      if (near.length > 1) {
        const mx = (c0[0] + c0[3] + c0[6]) / 3
        const my = (c0[1] + c0[4] + c0[7]) / 3
        const mz = (c0[2] + c0[5] + c0[8]) / 3
        let r = 0
        for (let c = 0; c < 3; c++) r = Math.max(r, Math.hypot(c0[3 * c] - mx, c0[3 * c + 1] - my, c0[3 * c + 2] - mz))
        const ds = near.map((t) => Math.sqrt(closestWeights(mx, my, mz, SP, ST[3 * t], ST[3 * t + 1], ST[3 * t + 2], wts)))
        const reach = Math.min(...ds) + 2 * r
        near = near.filter((_, k) => ds[k] <= reach)
      }
      for (let j = 0; j < s; j++)
        for (let i = 0; i < s; i++) {
          // The pixel's centre on the triangle (clamped to it at the square's margins).
          const [l0, l1, l2] = layout.weightsAt(i, j, lw)
          const px = l0 * c0[0] + l1 * c0[3] + l2 * c0[6]
          const py = l0 * c0[1] + l1 * c0[4] + l2 * c0[7]
          const pz = l0 * c0[2] + l1 * c0[5] + l2 * c0[8]
          let bestD = Infinity
          let bt = -1
          for (const t of near) {
            const d = closestWeights(px, py, pz, SP, ST[3 * t], ST[3 * t + 1], ST[3 * t + 2], wts)
            if (d < bestD) {
              bestD = d
              bt = t
              best.set(wts)
            }
          }
          const o = 3 * ((y0 + j) * W + x0 + i)
          if (bt < 0 || Number.isNaN(source.uv[6 * bt])) continue
          const su = source.uv
          const u = best[0] * su[6 * bt] + best[1] * su[6 * bt + 2] + best[2] * su[6 * bt + 4]
          const v = best[0] * su[6 * bt + 1] + best[1] * su[6 * bt + 3] + best[2] * su[6 * bt + 5]
          sampleAt(src, u, v, rgb)
          data[o] = rgb[0]
          data[o + 1] = rgb[1]
          data[o + 2] = rgb[2]
        }
    }
  }
  const picture = toneOf({ width: W, height: H, data }, { brightness, contrast })
  return { uv, picture, kept, baked: baked.length }
}

/**
 * A cleanup's mesh's texture, in the worker (work.js): textureFor from its scans, or null where none has a picture.
 * Returns { uv, png (Uint8Array), width, height, kept, baked, view: { png, width, height } (picturesOf) }.
 */
export function textureOf({ scans, fileOf, stl, brightness = 0, contrast = 0, log = () => {} }) {
  const source = textureSource({ scans, fileOf, log })
  if (!source) return null
  const t = textureFor(stl, source)
  const { png, view } = picturesOf(t.picture, { brightness, contrast })
  return { uv: t.uv, png, width: t.picture.width, height: t.picture.height, kept: t.kept, baked: t.baked, view }
}

/**
 * A texture's picture as the file takes it and as the cleanup page's view does (CLEANUP.md K63): { png, view: { png,
 * width, height } }. The file's has the brightness and contrast set on it; the view's is at most maxSide a side and
 * has neither, the view setting them as they stand, so a change shows before the mesh is made again. pic, untoned, is
 * toned in place.
 */
export function picturesOf(pic, { brightness = 0, contrast = 0, maxSide = VIEW_SIDE } = {}) {
  const f = Math.min(1, maxSide / Math.max(pic.width, pic.height))
  const small = f < 1 ? resized(pic, Math.max(1, Math.round(pic.width * f)), Math.max(1, Math.round(pic.height * f))) : null
  // Copied out of the buffer they were made in: a small one shares Node's pool, which must not be handed to another
  // thread. Where the file's is the view's (small enough, untoned), it is written once.
  const viewPng = small || brightness || contrast ? new Uint8Array(writePng(small ?? pic, { level: 1 })) : null
  const png = new Uint8Array(writePng(toneOf(pic, { brightness, contrast })))
  return { png, view: { png: viewPng ?? png.slice(), width: (small ?? pic).width, height: (small ?? pic).height } }
}

/** textureOf for a cleanup's job folder: its scans as its state lists them, their files in its input folder (as kept.js reads them). */
export function textureOfJob(jobDir, stl, { brightness = 0, contrast = 0, log = () => {} } = {}) {
  return textureOf({ scans: readState(jobDir).scans.filter((s) => !s.made), fileOf: (s) => path.join(jobDir, 'input', s.name), stl, brightness, contrast, log })
}
