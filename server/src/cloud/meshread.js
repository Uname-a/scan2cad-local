// SPDX-License-Identifier: AGPL-3.0-only
// Meshes read with what they carry (CLEANUP.md K61): OBJ (its vertex colours,
// its normals, and its MTL's picture), glTF and GLB, FBX (binary and text),
// and a textured PLY's picture. Each to { positions, triangles, normals,
// colors, count, format }: a vertex's normal the mean of its corners', its
// colour the file's own, or else the picture's under its corners, averaged.
// So a textured scan comes into a cleanup with its colour to the view. Read
// with { uv: true }, its UVs a triangle and its pictures too, which
// texture.js lays on the cleaned mesh when it is written (K63).
//
// Positions come out in the order scanPoints and scanTriangles (scanfile.js)
// read them, so a mesh's own triangles can be kept (K24).

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { readPicture, sampleAt } from './picturefile.js'

/** The mesh formats read here. */
export const MESH_READ_EXT = new Set(['obj', 'gltf', 'glb', 'fbx'])

/** The longest line a text mesh may have: one with no end was joined to all before it at each read (AUDIT-2026-11-30 F10). */
export const LINE_MAX = 1 << 20

/** Numbers pushed into a typed array that grows as it fills. */
class Grow {
  constructor(Type = Float64Array, n = 1024) {
    this.Type = Type
    this.a = new Type(n)
    this.n = 0
  }
  push(v) {
    if (this.n === this.a.length) {
      const b = new this.Type(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    this.a[this.n++] = v
  }
  done() {
    return this.a.slice(0, this.n)
  }
}

/** Each line of a file, read 16 MB at a time (an OBJ past 512 MB is no string). */
function eachLine(file, fn) {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(1 << 24)
    let rest = ''
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null)
      if (!n) break
      const text = rest + buf.toString('latin1', 0, n)
      const lines = text.split('\n')
      rest = lines.pop()
      if (rest.length > LINE_MAX) throw new Error('Not a mesh as text: a line runs past 1 MB')
      for (const l of lines) fn(l)
    }
    if (rest) fn(rest)
  } finally {
    fs.closeSync(fd)
  }
}

/** A file named by a mesh, looked for beside it: its own path where it is inside the mesh's folder, else its bare name there. */
function besideFile(meshFile, name) {
  const dir = path.dirname(meshFile)
  const clean = String(name).trim().replace(/^"|"$/g, '').replace(/\\/g, '/')
  if (!clean) return null
  const tries = [path.resolve(dir, clean), path.join(dir, path.posix.basename(clean))]
  for (const f of tries) {
    const rel = path.relative(dir, f)
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f
  }
  return null
}

/** A picture read, or null with why (note(why)) where it cannot be. */
function pictureOf(bytes, name, note) {
  try {
    return readPicture(bytes)
  } catch (err) {
    note(`its picture ${name} not read: ${err.message}`)
    return null
  }
}

/**
 * Per-vertex colour from a picture under each corner: the mean of the colours its corners see. corners: [vertex, u, v]
 * a corner at a time (v up from the bottom).
 */
class CornerColours {
  constructor(count) {
    this.sum = new Float64Array(3 * count)
    this.k = new Uint32Array(count)
    this.c = new Uint8Array(3)
  }
  add(pic, vertex, u, v) {
    if (!(vertex >= 0 && vertex < this.k.length) || !Number.isFinite(u) || !Number.isFinite(v)) return
    sampleAt(pic, u, v, this.c)
    this.sum[3 * vertex] += this.c[0]
    this.sum[3 * vertex + 1] += this.c[1]
    this.sum[3 * vertex + 2] += this.c[2]
    this.k[vertex]++
  }
  /** The colours, or null where no corner saw the picture; a vertex no corner reached grey. */
  done() {
    const n = this.k.length
    let any = false
    const out = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      if (!this.k[i]) {
        out[3 * i] = out[3 * i + 1] = out[3 * i + 2] = 128
        continue
      }
      any = true
      for (let a = 0; a < 3; a++) out[3 * i + a] = Math.round(this.sum[3 * i + a] / this.k[i])
    }
    return any ? out : null
  }
}

/**
 * A mesh's texture gathered a triangle at a time (CLEANUP.md K63): its corners' u v (v up from the bottom) and its
 * picture's number. done(pictures): { uv, page, pictures }, or null where no triangle has a picture.
 */
class TriangleUvs {
  constructor() {
    this.uv = new Grow(Float32Array)
    this.page = new Grow(Int32Array)
  }
  /** One triangle: page −1 for none; u0 v0 u1 v1 u2 v2 (NaN where a corner has none). */
  add(page, u0, v0, u1, v1, u2, v2) {
    this.page.push(page)
    for (const x of [u0, v0, u1, v1, u2, v2]) this.uv.push(Number.isFinite(x) ? x : NaN)
  }
  none() {
    this.add(-1, NaN, NaN, NaN, NaN, NaN, NaN)
  }
  done(pictures) {
    const page = this.page.done()
    if (!pictures.some(Boolean) || !page.some((p) => p >= 0 && pictures[p])) return null
    for (let t = 0; t < page.length; t++) if (page[t] >= 0 && !pictures[page[t]]) page[t] = -1
    return { uv: this.uv.done(), page, pictures }
  }
}

/** Normals summed a vertex at a time, then made unit; null where none was given. */
function unitNormals(sum, count) {
  if (!sum) return null
  const out = new Float32Array(3 * count)
  let any = false
  for (let i = 0; i < count; i++) {
    const l = Math.hypot(sum[3 * i], sum[3 * i + 1], sum[3 * i + 2])
    if (!(l > 0)) continue
    any = true
    for (let a = 0; a < 3; a++) out[3 * i + a] = sum[3 * i + a] / l
  }
  return any ? out : null
}

/**
 * A mesh file read: { positions (Float64Array, the file's units), triangles (Uint32Array), normals (Float32Array) |
 * null, colors (Uint8Array, r g b a vertex) | null, count, format, notes: [what was not read, in words] }. OBJ, glTF,
 * GLB, FBX; FBX in mm (its file says its unit), glTF in metres (its standard). With { uv: true }, its texture too
 * where it has one (CLEANUP.md K63): tex: { uv (Float32Array, u v of each triangle's three corners, v up from the
 * bottom, NaN where a corner has none), page (Int32Array, a triangle's picture among pictures, −1 for none), pictures:
 * [{ width, height, data } | null] }, else tex null.
 */
export function readMesh(file, { uv = false } = {}) {
  const e = path.extname(file).slice(1).toLowerCase()
  if (e === 'obj') return readObj(file, { uv })
  if (e === 'gltf' || e === 'glb') return readGltf(file, { uv })
  if (e === 'fbx') return readFbx(file, { uv })
  throw new Error(`Not a mesh read here: ${path.basename(file)}`)
}

// ---------------------------------------------------------------- OBJ

/** An MTL's materials: Map(name → { picture: file | null }). */
function readMtl(file) {
  const out = new Map()
  let cur = null
  for (const line of fs.readFileSync(file, 'latin1').split(/\r?\n/)) {
    const t = line.trim()
    if (t.startsWith('newmtl')) {
      cur = { picture: null }
      out.set(t.slice(6).trim(), cur)
    } else if (cur && /^map_Kd\s/i.test(t)) {
      // Options (-s 1 1 1, -o ..., -bm 1) before the name; the name is what follows the last of them.
      const w = t.slice(6).trim().split(/\s+/)
      let i = 0
      while (i < w.length && w[i].startsWith('-')) i += { '-blendu': 2, '-blendv': 2, '-boost': 2, '-mm': 3, '-o': 4, '-s': 4, '-t': 4, '-texres': 2, '-clamp': 2, '-bm': 2, '-imfchan': 2 }[w[i].toLowerCase()] ?? 2
      cur.picture = w.slice(i).join(' ') || null
    }
  }
  return out
}

export function readObj(file, { uv = false } = {}) {
  const notes = []
  // With uv: each triangle's corners' uv numbers and its material's (CLEANUP.md K63).
  const TC = uv ? new Grow(Int32Array) : null
  const P = new Grow()
  const C = new Grow()
  let colours = true
  const VN = new Grow(Float32Array)
  const VT = new Grow(Float32Array)
  const T = new Grow(Uint32Array)
  // Each corner with what it names: vertex, its uv's number and its normal's (−1 for none), its material's number.
  const corners = new Grow(Int32Array)
  const materials = []
  let mats = new Map()
  let mat = -1
  eachLine(file, (raw) => {
    const l = raw.trim()
    if (l.startsWith('v ') || l.startsWith('v\t')) {
      const w = l.split(/\s+/)
      P.push(Number(w[1]))
      P.push(Number(w[2]))
      P.push(Number(w[3]))
      // Colour after the position (the extension MeshLab, Revo Scan and the others write), 0–1 or 0–255.
      if (colours && w.length >= 7) for (let a = 4; a < 7; a++) C.push(Number(w[a]))
      else colours = false
    } else if (l.startsWith('vn')) {
      const w = l.split(/\s+/)
      VN.push(Number(w[1]))
      VN.push(Number(w[2]))
      VN.push(Number(w[3]))
    } else if (l.startsWith('vt')) {
      const w = l.split(/\s+/)
      VT.push(Number(w[1]))
      VT.push(Number(w[2]) || 0)
    } else if (l.startsWith('f ') || l.startsWith('f\t')) {
      const count = P.n / 3
      const nt = VT.n / 2
      const nn = VN.n / 3
      const w = l.split(/\s+/)
      const idx = []
      for (let i = 1; i < w.length; i++) {
        const [a, b, c] = w[i].split('/')
        const k = parseInt(a, 10)
        const tv = b ? parseInt(b, 10) : NaN
        const nv = c ? parseInt(c, 10) : NaN
        idx.push([k < 0 ? count + k : k - 1, Number.isNaN(tv) ? -1 : tv < 0 ? nt + tv : tv - 1, Number.isNaN(nv) ? -1 : nv < 0 ? nn + nv : nv - 1])
      }
      for (let i = 1; i + 1 < idx.length; i++) {
        for (const c of [idx[0], idx[i], idx[i + 1]]) T.push(c[0])
        if (TC) {
          for (const c of [idx[0], idx[i], idx[i + 1]]) TC.push(c[1])
          TC.push(mat)
        }
      }
      for (const c of idx) {
        corners.push(c[0])
        corners.push(c[1])
        corners.push(c[2])
        corners.push(mat)
      }
    } else if (l.startsWith('usemtl')) {
      const name = l.slice(6).trim()
      mat = materials.indexOf(name)
      if (mat < 0) mat = materials.push(name) - 1
    } else if (l.startsWith('mtllib')) {
      const f = besideFile(file, l.slice(6).trim())
      if (f) for (const [k, v] of readMtl(f)) mats.set(k, v)
      else notes.push(`its material file ${l.slice(6).trim()} is not beside it`)
    }
  })
  const positions = P.done()
  const count = positions.length / 3
  const cn = corners.done()
  // Normals: each vertex's corners' summed.
  let normals = null
  if (VN.n) {
    const vn = VN.a
    const sum = new Float64Array(3 * count)
    for (let i = 0; i < cn.length; i += 4) {
      const v = cn[i]
      const n = cn[i + 2]
      if (n < 0 || v < 0 || v >= count || 3 * n + 2 >= VN.n) continue
      for (let a = 0; a < 3; a++) sum[3 * v + a] += vn[3 * n + a]
    }
    normals = unitNormals(sum, count)
  }
  let colors = null
  const ownColours = colours && C.n === 3 * count && count
  // The picture each material names, read once: for the vertices' colour where they have none, and for the texture.
  const pics =
    VT.n && materials.length && (!ownColours || TC)
      ? materials.map((name) => {
          const m = mats.get(name)
          if (!m?.picture) return null
          const f = besideFile(file, m.picture)
          if (!f) {
            notes.push(`its picture ${m.picture} is not beside it`)
            return null
          }
          return pictureOf(fs.readFileSync(f), path.basename(f), (w) => notes.push(w))
        })
      : []
  let tex = null
  if (TC && pics.some(Boolean)) {
    const tc = TC.done()
    const vt = VT.a
    const at = (t, a) => (t >= 0 && 2 * t + 1 < VT.n ? vt[2 * t + a] : NaN)
    const acc = new TriangleUvs()
    for (let i = 0; i < tc.length; i += 4) acc.add(tc[i + 3], at(tc[i], 0), at(tc[i], 1), at(tc[i + 1], 0), at(tc[i + 1], 1), at(tc[i + 2], 0), at(tc[i + 2], 1))
    tex = acc.done(pics)
  }
  if (ownColours) {
    const c = C.a
    let top = 0
    for (let i = 0; i < C.n; i++) if (c[i] > top) top = c[i]
    const k = top <= 1.0001 ? 255 : 1
    colors = new Uint8Array(3 * count)
    for (let i = 0; i < C.n; i++) colors[i] = Math.max(0, Math.min(255, Math.round(c[i] * k)))
  } else if (VT.n && materials.length) {
    if (pics.some(Boolean)) {
      const acc = new CornerColours(count)
      const vt = VT.a
      for (let i = 0; i < cn.length; i += 4) {
        const pic = cn[i + 3] >= 0 ? pics[cn[i + 3]] : null
        const t = cn[i + 1]
        if (pic && t >= 0 && 2 * t + 1 < VT.n) acc.add(pic, cn[i], vt[2 * t], vt[2 * t + 1])
      }
      colors = acc.done()
    }
  }
  mats = null
  return { positions, triangles: T.done(), normals, colors, count, format: `obj mesh${colors ? (colours ? ', vertex colour' : ', textured') : ''}`, notes, tex }
}

// ---------------------------------------------------------------- glTF and GLB

const GL_TYPES = { 5120: [Int8Array, 1, 127], 5121: [Uint8Array, 1, 255], 5122: [Int16Array, 2, 32767], 5123: [Uint16Array, 2, 65535], 5125: [Uint32Array, 4, 0], 5126: [Float32Array, 4, 0] }
const GL_SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

/** A 4 × 4 column-major product a · b. */
function mul(a, b) {
  const o = new Array(16).fill(0)
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** glTF's Y up made Z up: y to z, z to −y. */
const Y_UP = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1]

/** A node's own matrix: its matrix, or T · R · S. */
function nodeMatrix(n) {
  if (Array.isArray(n.matrix) && n.matrix.length === 16) return n.matrix.map(Number)
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = n.scale ?? [1, 1, 1]
  const [tx, ty, tz] = n.translation ?? [0, 0, 0]
  const r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]
  for (let k = 0; k < 3; k++) {
    r[k] *= sx
    r[4 + k] *= sy
    r[8 + k] *= sz
  }
  r[12] = tx
  r[13] = ty
  r[14] = tz
  return r
}

export function readGltf(file, { uv: withUv = false } = {}) {
  const bytes = fs.readFileSync(file)
  let json
  let bin = null
  if (bytes.length >= 12 && bytes.readUInt32LE(0) === 0x46546c67) {
    // GLB: a 12-byte header, then chunks of JSON and BIN.
    let at = 12
    while (at + 8 <= bytes.length) {
      const len = bytes.readUInt32LE(at)
      const kind = bytes.readUInt32LE(at + 4)
      const body = bytes.subarray(at + 8, at + 8 + len)
      if (kind === 0x4e4f534a) json = JSON.parse(body.toString('utf8'))
      else if (kind === 0x004e4942 && !bin) bin = body
      at += 8 + len + ((4 - (len % 4)) % 4)
    }
    if (!json) throw new Error('GLB has no JSON chunk.')
  } else json = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  if (!String(json.asset?.version ?? '').startsWith('2')) throw new Error('Only glTF 2.0 is read.')
  const required = (json.extensionsRequired ?? []).filter((x) => !['KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_texture_transform'].includes(x))
  if (required.length) throw new Error(`This glTF needs ${required.join(', ')}, which is not read (compressed meshes): export it without compression.`)
  const notes = []
  const uriBytes = (uri, what) => {
    const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(uri)
    if (m) return m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'latin1')
    const f = besideFile(file, decodeURIComponent(uri))
    if (!f) throw new Error(`its ${what} ${uri} is not beside it`)
    return fs.readFileSync(f)
  }
  const buffers = (json.buffers ?? []).map((b, i) => (b.uri === undefined ? (i === 0 ? bin : null) : uriBytes(b.uri, 'buffer')))
  const viewBytes = (k) => {
    const v = json.bufferViews?.[k]
    const b = v && buffers[v.buffer]
    if (!b) throw new Error('glTF names a buffer it does not have.')
    const off = v.byteOffset ?? 0
    if (off + v.byteLength > b.length) throw new Error('glTF buffer is shorter than its views.')
    return { bytes: b.subarray(off, off + v.byteLength), stride: v.byteStride ?? 0 }
  }
  /** An accessor's numbers as floats (normalised where it says), count × size. */
  const accessor = (k) => {
    const a = json.accessors?.[k]
    if (!a) throw new Error('glTF names an accessor it does not have.')
    if (a.sparse) throw new Error('glTF sparse accessors are not read.')
    const [Type, size, norm] = GL_TYPES[a.componentType] ?? []
    const per = GL_SIZES[a.type]
    if (!Type || !per) throw new Error('glTF accessor of a type not read.')
    const out = new Float64Array(a.count * per)
    if (a.bufferView === undefined) return out
    const { bytes: b, stride } = viewBytes(a.bufferView)
    const step = stride || size * per
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const off = a.byteOffset ?? 0
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType]
    if (off + (a.count - 1) * step + size * per > b.length && a.count > 0) throw new Error('glTF accessor runs past its buffer.')
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < per; c++) {
        let v = dv[get](off + i * step + c * size, true)
        if (a.normalized && norm) v = Math.max(v / norm, -1)
        out[i * per + c] = v
      }
    return out
  }
  const pics = new Map()
  const pictureFor = (texIndex) => {
    if (pics.has(texIndex)) return pics.get(texIndex)
    let pic = null
    const src = json.textures?.[texIndex]?.source
    const img = json.images?.[src]
    if (img) {
      try {
        const b = img.bufferView !== undefined ? viewBytes(img.bufferView).bytes : uriBytes(img.uri, 'picture')
        pic = pictureOf(b, img.name ?? img.uri ?? `picture ${src}`, (w) => notes.push(w))
      } catch (err) {
        notes.push(err.message)
      }
    }
    pics.set(texIndex, pic)
    return pic
  }
  const P = new Grow()
  const N = new Grow(Float32Array)
  const C = new Grow(Uint8Array)
  const T = new Grow(Uint32Array)
  // With uv (CLEANUP.md K63): each triangle's corners' u v and its picture, a texture's picture a page.
  const TU = withUv ? new TriangleUvs() : null
  const pages = new Map()
  const pagePictures = []
  const pageOf = (texIndex) => {
    if (!pages.has(texIndex)) pages.set(texIndex, pagePictures.push(pictureFor(texIndex)) - 1)
    return pages.get(texIndex)
  }
  let anyNormals = false
  let anyColours = false
  // What each vertex so far had: normals, colours (so a primitive without can be filled to line up).
  const toSrgb = (x) => {
    const v = Math.max(0, Math.min(1, x))
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
  }
  const addPrimitive = (prim, m) => {
    const at = prim.attributes ?? {}
    if (at.POSITION === undefined) return
    const pos = accessor(at.POSITION)
    const n = pos.length / 3
    const base = P.n / 3
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]
      P.push(m[0] * x + m[4] * y + m[8] * z + m[12])
      P.push(m[1] * x + m[5] * y + m[9] * z + m[13])
      P.push(m[2] * x + m[6] * y + m[10] * z + m[14])
    }
    const nrm = at.NORMAL !== undefined ? accessor(at.NORMAL) : null
    for (let i = 0; i < n; i++) {
      if (!nrm) {
        N.push(0)
        N.push(0)
        N.push(0)
        continue
      }
      anyNormals = true
      const [x, y, z] = [nrm[3 * i], nrm[3 * i + 1], nrm[3 * i + 2]]
      const v = [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]
      const l = Math.hypot(...v) || 1
      for (const c of v) N.push(c / l)
    }
    // Colour: COLOR_0 (linear, as glTF keeps it), else the base colour picture under each vertex.
    let rgb = null
    if (at.COLOR_0 !== undefined) {
      const col = accessor(at.COLOR_0)
      const per = col.length / n
      rgb = new Uint8Array(3 * n)
      for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) rgb[3 * i + a] = toSrgb(col[per * i + a])
    } else {
      const tex = json.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorTexture
      const uvAt = at[`TEXCOORD_${tex?.texCoord ?? 0}`]
      const pic = tex && uvAt !== undefined ? pictureFor(tex.index) : null
      if (pic) {
        const uv = accessor(uvAt)
        rgb = new Uint8Array(3 * n)
        // glTF counts v down from the top.
        for (let i = 0; i < n; i++) sampleAt(pic, uv[2 * i], 1 - uv[2 * i + 1], rgb, 3 * i)
      }
    }
    for (let i = 0; i < 3 * n; i++) C.push(rgb ? rgb[i] : 128)
    if (rgb) anyColours = true
    // The texture's u v a vertex (glTF counts v down from the top: turned to count up) and its page.
    let triUv = null
    if (TU) {
      const tex = json.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorTexture
      const uvAt = at[`TEXCOORD_${tex?.texCoord ?? 0}`]
      const page = tex && uvAt !== undefined ? pageOf(tex.index) : -1
      const uvs = page >= 0 && pagePictures[page] ? accessor(uvAt) : null
      triUv = (a, b, c) => (uvs ? TU.add(page, uvs[2 * a], 1 - uvs[2 * a + 1], uvs[2 * b], 1 - uvs[2 * b + 1], uvs[2 * c], 1 - uvs[2 * c + 1]) : TU.none())
    }
    const tri = (a, b, c) => {
      T.push(base + a)
      T.push(base + b)
      T.push(base + c)
      if (triUv) triUv(a, b, c)
    }
    const mode = prim.mode ?? 4
    const idx = prim.indices !== undefined ? accessor(prim.indices) : Float64Array.from({ length: n }, (_, i) => i)
    if (mode === 4) for (let i = 0; i + 2 < idx.length; i += 3) tri(idx[i], idx[i + 1], idx[i + 2])
    else if (mode === 5) for (let i = 0; i + 2 < idx.length; i++) i % 2 ? tri(idx[i + 1], idx[i], idx[i + 2]) : tri(idx[i], idx[i + 1], idx[i + 2])
    else if (mode === 6) for (let i = 1; i + 1 < idx.length; i++) tri(idx[0], idx[i], idx[i + 1])
    // Points (mode 0) and lines: their vertices alone, a cloud.
  }
  const visit = (k, parent, seen) => {
    const node = json.nodes?.[k]
    if (!node || seen.has(k)) return
    seen.add(k)
    const m = mul(parent, nodeMatrix(node))
    if (node.mesh !== undefined) for (const prim of json.meshes?.[node.mesh]?.primitives ?? []) addPrimitive(prim, m)
    for (const c of node.children ?? []) visit(c, m, seen)
  }
  // glTF is Y up; a scan here stands on z: (x, y, z) to (x, −z, y), as Blender reads one.
  const scene = json.scenes?.[json.scene ?? 0]
  if (scene) for (const k of scene.nodes ?? []) visit(k, Y_UP, new Set())
  else for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives ?? []) addPrimitive(prim, Y_UP)
  const positions = P.done()
  const count = positions.length / 3
  if (!count) throw new Error('This glTF holds no mesh.')
  return {
    positions,
    triangles: T.done(),
    normals: anyNormals ? unitNormals(N.done(), count) : null,
    colors: anyColours ? C.done() : null,
    count,
    format: `${path.extname(file).slice(1).toLowerCase()} mesh${anyColours ? ', colour' : ''}`,
    notes,
    tex: TU ? TU.done(pagePictures) : null,
  }
}

// ---------------------------------------------------------------- FBX

/**
 * An FBX file's node tree: [{ name, props: [...], children: [...] }]. Binary (Autodesk's "Kaydara FBX Binary", 7.x,
 * its arrays deflated or not) or text.
 */
export function readFbxTree(buf) {
  if (buf.subarray(0, 18).toString('latin1') === 'Kaydara FBX Binary') return readFbxBinary(buf)
  return readFbxText(buf.toString('utf8'))
}

function readFbxBinary(buf) {
  const version = buf.readUInt32LE(23)
  const wide = version >= 7500
  const head = wide ? 25 : 13
  const u = (at) => (wide ? Number(buf.readBigUInt64LE(at)) : buf.readUInt32LE(at))
  const array = (at, Type, size, get) => {
    const n = buf.readUInt32LE(at)
    const enc = buf.readUInt32LE(at + 4)
    const len = buf.readUInt32LE(at + 8)
    let data = buf.subarray(at + 12, at + 12 + len)
    if (enc === 1) data = zlib.inflateSync(data, { maxOutputLength: n * size + 1 })
    if (data.length < n * size) throw new Error('FBX array is cut short.')
    const out = new Type(n)
    for (let i = 0; i < n; i++) out[i] = get(data, i * size)
    return { value: out, end: at + 12 + len }
  }
  const prop = (at) => {
    const t = String.fromCharCode(buf[at])
    at++
    switch (t) {
      case 'Y': return { value: buf.readInt16LE(at), end: at + 2 }
      case 'C': return { value: buf[at] !== 0, end: at + 1 }
      case 'I': return { value: buf.readInt32LE(at), end: at + 4 }
      case 'F': return { value: buf.readFloatLE(at), end: at + 4 }
      case 'D': return { value: buf.readDoubleLE(at), end: at + 8 }
      case 'L': return { value: Number(buf.readBigInt64LE(at)), end: at + 8 }
      case 'f': return array(at, Float32Array, 4, (d, o) => d.readFloatLE(o))
      case 'd': return array(at, Float64Array, 8, (d, o) => d.readDoubleLE(o))
      case 'i': return array(at, Int32Array, 4, (d, o) => d.readInt32LE(o))
      case 'l': return array(at, Float64Array, 8, (d, o) => Number(d.readBigInt64LE(o)))
      case 'b': return array(at, Uint8Array, 1, (d, o) => d[o])
      case 'S': {
        const n = buf.readUInt32LE(at)
        return { value: buf.toString('utf8', at + 4, at + 4 + n), end: at + 4 + n }
      }
      case 'R': {
        const n = buf.readUInt32LE(at)
        return { value: buf.subarray(at + 4, at + 4 + n), end: at + 4 + n }
      }
      default:
        throw new Error(`FBX property of an unknown type ${t}.`)
    }
  }
  const node = (at) => {
    const end = u(at)
    if (end === 0) return { node: null, end: at + head }
    if (end > buf.length || end <= at) throw new Error('FBX node runs past the file.')
    const nprops = u(at + (wide ? 8 : 4))
    const nameLen = buf[at + (wide ? 24 : 12)]
    const name = buf.toString('latin1', at + head, at + head + nameLen)
    let p = at + head + nameLen
    const props = []
    for (let i = 0; i < nprops; i++) {
      const r = prop(p)
      props.push(r.value)
      p = r.end
    }
    const children = []
    while (p < end) {
      const r = node(p)
      p = r.end
      if (!r.node) break
      children.push(r.node)
    }
    return { node: { name, props, children }, end }
  }
  const out = []
  let at = 27
  while (at + head <= buf.length) {
    const r = node(at)
    if (!r.node) break
    out.push(r.node)
    at = r.end
  }
  return out
}

/** Text FBX: `Name: prop, prop {` children `}`; an array as `*n { a: 1,2,3 }`; `;` starts a comment. */
function readFbxText(text) {
  const re = /\s*(?:(;[^\n]*)|("(?:[^"\\]|\\.)*")|([A-Za-z_][\w|.\- ]*?)\s*:|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|(\*\d+)|([{}],?)|(,)|([A-Za-z_]\w*)|(\n))/gy
  const root = { name: '', props: [], children: [] }
  const stack = [root]
  let cur = null
  let open = false
  let m
  re.lastIndex = 0
  while (re.lastIndex < text.length && (m = re.exec(text))) {
    if (m[1]) continue
    if (m[3] !== undefined) {
      const parent = stack[stack.length - 1]
      // "a:" inside an array: its numbers are the parent's.
      if (m[3] === 'a' && cur?.isArray) {
        cur.target = cur
        continue
      }
      cur = { name: m[3].trim(), props: [], children: [] }
      parent.children.push(cur)
      open = true
    } else if (m[2] !== undefined) {
      if (cur && open) cur.props.push(m[2].slice(1, -1).replace(/\\(.)/g, '$1'))
    } else if (m[4] !== undefined) {
      if (cur?.target) cur.target.values.push(Number(m[4]))
      else if (cur && open) cur.props.push(Number(m[4]))
    } else if (m[5] !== undefined) {
      if (cur) {
        cur.isArray = true
        cur.values = []
      }
    } else if (m[6] !== undefined) {
      if (m[6][0] === '{') {
        if (cur?.isArray) continue
        if (cur) stack.push(cur)
        open = false
      } else {
        if (cur?.target) {
          cur.props.push(Float64Array.from(cur.values))
          delete cur.target
          delete cur.values
          delete cur.isArray
          cur = stack[stack.length - 1]
          open = false
          continue
        }
        if (stack.length > 1) cur = stack.pop()
        open = false
      }
    } else if (m[8] !== undefined) {
      if (cur && open) cur.props.push(m[8])
    } else if (m[9] !== undefined) {
      // A line's end closes the props, unless the line ends in a comma.
      if (!/,\s*$/.test(text.slice(Math.max(0, m.index - 80), m.index))) open = false
    } else if (m[7] === undefined && !m[0].trim()) break
  }
  return root.children
}

const child = (n, name) => n?.children.find((c) => c.name === name)
const kids = (n, name) => n?.children.filter((c) => c.name === name) ?? []
/** A Properties70's P rows: Map(name → [values]). */
function props70(n) {
  const out = new Map()
  for (const p of kids(child(n, 'Properties70'), 'P')) out.set(p.props[0], p.props.slice(4))
  return out
}

/** A model's local matrix (column-major): T · Rz · Ry · Rx · S, its rotation in degrees, XYZ order. */
function modelMatrix(model) {
  const p = props70(model)
  const t = p.get('Lcl Translation') ?? [0, 0, 0]
  const r = (p.get('Lcl Rotation') ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180)
  const s = p.get('Lcl Scaling') ?? [1, 1, 1]
  const rx = [1, 0, 0, 0, 0, Math.cos(r[0]), Math.sin(r[0]), 0, 0, -Math.sin(r[0]), Math.cos(r[0]), 0, 0, 0, 0, 1]
  const ry = [Math.cos(r[1]), 0, -Math.sin(r[1]), 0, 0, 1, 0, 0, Math.sin(r[1]), 0, Math.cos(r[1]), 0, 0, 0, 0, 1]
  const rz = [Math.cos(r[2]), Math.sin(r[2]), 0, 0, -Math.sin(r[2]), Math.cos(r[2]), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const S = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1]
  const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]
  return mul(T, mul(rz, mul(ry, mul(rx, S))))
}

/** A layer element's value a corner: by its mapping and reference, the index into its values (×per), or −1. */
function layerIndex(layer, valuesName, indexName) {
  if (!layer) return null
  const values = child(layer, valuesName)?.props[0]
  if (!values) return null
  const mapping = String(child(layer, 'MappingInformationType')?.props[0] ?? 'ByPolygonVertex')
  const ref = String(child(layer, 'ReferenceInformationType')?.props[0] ?? 'Direct')
  const index = /Index/.test(ref) ? child(layer, indexName)?.props[0] : null
  return { values, mapping, index }
}

export function readFbx(file, { uv: withUv = false } = {}) {
  const tree = readFbxTree(fs.readFileSync(file))
  const notes = []
  // Its unit: UnitScaleFactor centimetres to a unit (1, centimetres, by default).
  const g = props70(tree.find((n) => n.name === 'GlobalSettings'))
  const cmPerUnit = Number(g.get('UnitScaleFactor')?.[0]) || 1
  const objects = tree.find((n) => n.name === 'Objects')
  if (!objects) throw new Error('This FBX holds no objects.')
  const byId = new Map()
  for (const o of objects.children) byId.set(Number(o.props[0]), o)
  // Connections: child → parents; parent → children.
  const up = new Map()
  const down = new Map()
  for (const c of kids(tree.find((n) => n.name === 'Connections'), 'C')) {
    const [kind, from, to, what] = c.props
    if (kind !== 'OO' && kind !== 'OP') continue
    const a = Number(from)
    const b = Number(to)
    if (!up.has(a)) up.set(a, [])
    up.get(a).push(b)
    if (!down.has(b)) down.set(b, [])
    down.get(b).push({ id: a, what })
  }
  const worldOf = (id, seen = new Set()) => {
    const node = byId.get(id)
    if (!node || node.name !== 'Model' || seen.has(id)) return IDENTITY
    seen.add(id)
    const parent = (up.get(id) ?? []).find((p) => byId.get(p)?.name === 'Model')
    return mul(parent === undefined ? IDENTITY : worldOf(parent, seen), modelMatrix(node))
  }
  // A model's picture: a texture on a material on it (its Video's bytes, else its file beside the FBX).
  const pictures = new Map()
  const pictureOfModel = (modelId) => {
    const textures = []
    for (const m of down.get(modelId) ?? []) if (byId.get(m.id)?.name === 'Material') for (const t of down.get(m.id) ?? []) if (byId.get(t.id)?.name === 'Texture') textures.push(t)
    const pick = textures.find((t) => /Diffuse|Base/i.test(String(t.what ?? ''))) ?? textures[0]
    if (!pick) return null
    if (pictures.has(pick.id)) return pictures.get(pick.id)
    const tex = byId.get(pick.id)
    let bytes = null
    let name = ''
    for (const v of down.get(pick.id) ?? []) {
      const video = byId.get(v.id)
      const content = child(video, 'Content')?.props[0]
      if (video?.name === 'Video' && content?.length > 8) {
        bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'base64')
        name = String(child(video, 'RelativeFilename')?.props[0] ?? 'embedded')
      }
    }
    if (!bytes) {
      for (const key of ['RelativeFilename', 'FileName']) {
        const n = child(tex, key)?.props[0]
        const f = n ? besideFile(file, n) : null
        if (f) {
          bytes = fs.readFileSync(f)
          name = path.basename(f)
          break
        }
      }
      if (!bytes) notes.push(`its picture ${child(tex, 'RelativeFilename')?.props[0] ?? child(tex, 'FileName')?.props[0] ?? ''} is not beside it`)
    }
    const pic = bytes ? pictureOf(bytes, name, (w) => notes.push(w)) : null
    pictures.set(pick.id, pic)
    return pic
  }
  const P = new Grow()
  const N = new Grow(Float32Array)
  const T = new Grow(Uint32Array)
  // With uv (CLEANUP.md K63): each triangle's corners' u v and its picture, a texture's picture a page.
  const TU = withUv ? new TriangleUvs() : null
  const pagePictures = []
  const pages = new Map()
  const parts = []
  let anyNormals = false
  for (const geo of objects.children) {
    if (geo.name !== 'Geometry') continue
    const verts = child(geo, 'Vertices')?.props[0]
    const poly = child(geo, 'PolygonVertexIndex')?.props[0]
    if (!verts?.length) continue
    const id = Number(geo.props[0])
    const model = (up.get(id) ?? []).find((p) => byId.get(p)?.name === 'Model')
    const m = model === undefined ? IDENTITY : worldOf(model)
    const base = P.n / 3
    const n = Math.floor(verts.length / 3)
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [verts[3 * i], verts[3 * i + 1], verts[3 * i + 2]]
      P.push(m[0] * x + m[4] * y + m[8] * z + m[12])
      P.push(m[1] * x + m[5] * y + m[9] * z + m[13])
      P.push(m[2] * x + m[6] * y + m[10] * z + m[14])
    }
    // Polygons: a negative index ends one (its vertex the index's bitwise not). Fanned into triangles.
    const cornerVertex = new Int32Array(poly?.length ?? 0)
    const cornerPolygon = new Int32Array(poly?.length ?? 0)
    let start = 0
    let pnum = 0
    // With uv, each triangle's corners (their numbers among the polygons' corners).
    const triCorners = TU ? new Grow(Int32Array) : null
    for (let c = 0; c < cornerVertex.length; c++) {
      const v = poly[c]
      cornerVertex[c] = v < 0 ? ~v : v
      cornerPolygon[c] = pnum
      if (v < 0) {
        for (let k = start + 1; k + 1 <= c; k++) if (k + 1 <= c) {
          T.push(base + cornerVertex[start])
          T.push(base + cornerVertex[k])
          T.push(base + cornerVertex[k + 1])
          if (triCorners) for (const q of [start, k, k + 1]) triCorners.push(q)
        }
        start = c + 1
        pnum++
      }
    }
    // The value of a layer at corner c (its number among the values, or −1).
    const valueAt = (L, c) => {
      const byCorner = /ByPolygonVertex/i.test(L.mapping)
      const byVertex = /ByVert|ByControl/i.test(L.mapping)
      const byPolygon = /ByPolygon$/i.test(L.mapping)
      const k = byCorner ? c : byVertex ? cornerVertex[c] : byPolygon ? cornerPolygon[c] : 0
      return L.index ? (k < L.index.length ? L.index[k] : -1) : k
    }
    const ln = layerIndex(child(geo, 'LayerElementNormal'), 'Normals', 'NormalsIndex')
    const sum = new Float64Array(3 * n)
    if (ln) {
      anyNormals = true
      for (let c = 0; c < cornerVertex.length; c++) {
        const k = valueAt(ln, c)
        if (k < 0 || 3 * k + 2 >= ln.values.length) continue
        const v = cornerVertex[c]
        for (let a = 0; a < 3; a++) sum[3 * v + a] += ln.values[3 * k + a]
      }
      // Turned with the model (its scale taken off by making them unit after).
      for (let v = 0; v < n; v++) {
        const [x, y, z] = [sum[3 * v], sum[3 * v + 1], sum[3 * v + 2]]
        sum[3 * v] = m[0] * x + m[4] * y + m[8] * z
        sum[3 * v + 1] = m[1] * x + m[5] * y + m[9] * z
        sum[3 * v + 2] = m[2] * x + m[6] * y + m[10] * z
      }
    }
    for (let i = 0; i < 3 * n; i++) N.push(sum[i])
    if (triCorners) {
      const lu = layerIndex(child(geo, 'LayerElementUV'), 'UV', 'UVIndex')
      const pic = lu && model !== undefined ? pictureOfModel(model) : null
      if (pic && !pages.has(pic)) pages.set(pic, pagePictures.push(pic) - 1)
      const page = pic ? pages.get(pic) : -1
      const tc = triCorners.done()
      const at = (c, a) => {
        const j = valueAt(lu, c)
        return j >= 0 && 2 * j + 1 < lu.values.length ? lu.values[2 * j + a] : NaN
      }
      for (let i = 0; i < tc.length; i += 3) {
        if (page < 0) TU.none()
        else TU.add(page, at(tc[i], 0), at(tc[i], 1), at(tc[i + 1], 0), at(tc[i + 1], 1), at(tc[i + 2], 0), at(tc[i + 2], 1))
      }
    }
    // Colour: the vertex colour layer (0–1, four a value), else the picture under the UVs.
    const lc = layerIndex(child(geo, 'LayerElementColor'), 'Colors', 'ColorIndex')
    let rgb = null
    if (lc) {
      const s = new Float64Array(3 * n)
      const k = new Uint32Array(n)
      for (let c = 0; c < cornerVertex.length; c++) {
        const j = valueAt(lc, c)
        if (j < 0 || 4 * j + 2 >= lc.values.length) continue
        const v = cornerVertex[c]
        for (let a = 0; a < 3; a++) s[3 * v + a] += lc.values[4 * j + a]
        k[v]++
      }
      rgb = new Uint8Array(3 * n)
      for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) rgb[3 * v + a] = k[v] ? Math.max(0, Math.min(255, Math.round((255 * s[3 * v + a]) / k[v]))) : 128
    } else {
      const lu = layerIndex(child(geo, 'LayerElementUV'), 'UV', 'UVIndex')
      const pic = lu && model !== undefined ? pictureOfModel(model) : null
      if (pic) {
        const acc = new CornerColours(n)
        for (let c = 0; c < cornerVertex.length; c++) {
          const j = valueAt(lu, c)
          if (j >= 0 && 2 * j + 1 < lu.values.length) acc.add(pic, cornerVertex[c], lu.values[2 * j], lu.values[2 * j + 1])
        }
        rgb = acc.done()
      }
    }
    parts.push({ n, rgb })
  }
  const positions = P.done()
  const count = positions.length / 3
  if (!count) throw new Error('This FBX holds no mesh.')
  // Into millimetres: the file's unit is cmPerUnit centimetres.
  const k = cmPerUnit * 10
  if (k !== 1) for (let i = 0; i < positions.length; i++) positions[i] *= k
  let colors = null
  if (parts.some((p) => p.rgb)) {
    colors = new Uint8Array(3 * count)
    let at = 0
    for (const p of parts) {
      if (p.rgb) colors.set(p.rgb, at)
      else colors.fill(128, at, at + 3 * p.n)
      at += 3 * p.n
    }
  }
  return { positions, triangles: T.done(), normals: anyNormals ? unitNormals(N.done(), count) : null, colors, count, format: `fbx mesh${colors ? ', colour' : ''}`, notes, tex: TU ? TU.done(pagePictures) : null }
}

// ---------------------------------------------------------------- a textured PLY

/**
 * A PLY's picture (its header's "comment TextureFile name") and a walk through its records: { pic, notes, pair (the
 * vertex's u v names) | null, tcProp (the face's corner list) | null, walk(onVertex(i, rec), onFace(rec)) }; null where
 * the PLY names no picture, { pic: null, notes } where it is not read or nothing in the PLY places it.
 */
function plyPicture(file, count = null) {
  const buf = fs.readFileSync(file)
  const headEnd = buf.indexOf('end_header')
  if (headEnd < 0) return null
  const head = buf.toString('latin1', 0, headEnd)
  const named = /^comment\s+TextureFile\s+(.+?)\s*$/im.exec(head)
  if (!named) return null
  const notes = []
  const f = besideFile(file, named[1])
  if (!f) return { pic: null, notes: [`its picture ${named[1]} is not beside it`] }
  const pic = pictureOf(fs.readFileSync(f), path.basename(f), (w) => notes.push(w))
  if (!pic) return { pic: null, notes }
  const lines = head.split(/\r?\n/)
  const format = /^format\s+(\S+)/m.exec(head)?.[1]
  const elements = []
  for (const l of lines) {
    const p = l.trim().split(/\s+/)
    if (p[0] === 'element') elements.push({ name: p[1], count: Number(p[2]), props: [] })
    else if (p[0] === 'property') elements.at(-1)?.props.push(p[1] === 'list' ? { list: true, ct: p[2], t: p[3], name: p[4] } : { t: p[1], name: p[2] })
  }
  const vert = elements.find((e) => e.name === 'vertex')
  if (!vert || (count !== null && vert.count !== count)) return { pic: null, notes }
  const pair = [['s', 't'], ['u', 'v'], ['texture_u', 'texture_v']].find(([a, b]) => vert.props.some((p) => p.name === a) && vert.props.some((p) => p.name === b)) ?? null
  const face = elements.find((e) => e.name === 'face')
  const tcProp = face?.props.find((p) => p.list && /^tex/.test(p.name)) ?? null
  if (!pair && !tcProp) return { pic: null, notes }
  const size = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }
  const getter = { char: 'getInt8', int8: 'getInt8', uchar: 'getUint8', uint8: 'getUint8', short: 'getInt16', int16: 'getInt16', ushort: 'getUint16', uint16: 'getUint16', int: 'getInt32', int32: 'getInt32', uint: 'getUint32', uint32: 'getUint32', float: 'getFloat32', float32: 'getFloat32', double: 'getFloat64', float64: 'getFloat64' }
  const dataStart = headEnd + buf.subarray(headEnd).indexOf(10) + 1
  /** Each vertex's record (where it has u v) and each face's, in the file's order. */
  const walk = (onVertex, onFace) => {
    if (format === 'ascii') {
      const rows = buf.toString('latin1', dataStart).split(/\r?\n/)
      let r = 0
      for (const el of elements) {
        for (let i = 0; i < el.count; i++, r++) {
          if ((el !== vert || !pair || !onVertex) && (el !== face || !onFace)) continue
          const w = (rows[r] ?? '').trim().split(/\s+/).map(Number)
          const rec = {}
          let at = 0
          for (const p of el.props) {
            if (p.list) {
              const n = w[at++]
              rec[p.name] = w.slice(at, at + n)
              at += n
            } else rec[p.name] = w[at++]
          }
          if (el === vert) onVertex(i, rec)
          else onFace(rec)
        }
      }
      return
    }
    const little = format === 'binary_little_endian'
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    let at = dataStart
    for (const el of elements) {
      const want = (el === vert && pair && onVertex) || (el === face && onFace)
      for (let i = 0; i < el.count; i++) {
        const rec = want ? {} : null
        for (const p of el.props) {
          if (at > buf.length) throw new Error('PLY is shorter than its header says.')
          if (p.list) {
            const n = dv[getter[p.ct]](at, little)
            at += size[p.ct]
            if (rec) {
              const a = new Array(n)
              for (let k = 0; k < n; k++) a[k] = dv[getter[p.t]](at + k * size[p.t], little)
              rec[p.name] = a
            }
            at += n * size[p.t]
          } else {
            if (rec) rec[p.name] = dv[getter[p.t]](at, little)
            at += size[p.t]
          }
        }
        if (rec) {
          if (el === vert) onVertex(i, rec)
          else onFace(rec)
        }
      }
    }
  }
  return { pic, notes, pair, tcProp, walk }
}

/**
 * A PLY's picture (its header's "comment TextureFile name") laid on its vertices: from per-vertex UVs (s t, u v,
 * texture_u texture_v), or the faces' per-corner texcoord lists. Returns { colors, notes } or null where the PLY names
 * no picture or it has its own vertex colours.
 */
export function plyTextureColours(file, count) {
  const p = plyPicture(file, count)
  if (!p) return null
  if (!p.pic) return { colors: null, notes: p.notes }
  const acc = new CornerColours(count)
  const { pic, pair, tcProp } = p
  p.walk(
    pair ? (i, rec) => acc.add(pic, i, rec[pair[0]], rec[pair[1]]) : null,
    tcProp
      ? (rec) => {
          const vi = rec.vertex_indices ?? rec.vertex_index
          const tc = rec[tcProp.name]
          if (!vi || !tc || tc.length < 2 * vi.length) return
          for (let k = 0; k < vi.length; k++) acc.add(pic, vi[k], tc[2 * k], tc[2 * k + 1])
        }
      : null,
  )
  return { colors: acc.done(), notes: p.notes }
}

/**
 * A PLY's texture a triangle at a time (CLEANUP.md K63), its faces fanned as scanTriangles fans them (scanfile.js):
 * { uv, page, pictures } as readMesh's tex, or null where it has no picture read.
 */
export function plyTexture(file) {
  const p = plyPicture(file)
  if (!p?.pic) return null
  const { pair, tcProp } = p
  // Per-vertex u v, where the vertices carry them.
  const vuv = pair ? new Grow(Float32Array) : null
  const acc = new TriangleUvs()
  p.walk(
    pair
      ? (i, rec) => {
          vuv.push(rec[pair[0]])
          vuv.push(rec[pair[1]])
        }
      : null,
    (rec) => {
      const vi = rec.vertex_indices ?? rec.vertex_index
      if (!vi || vi.length < 3) return
      const tc = tcProp ? rec[tcProp.name] : null
      const byCorner = tc && tc.length >= 2 * vi.length
      const u = (k, a) => (byCorner ? tc[2 * k + a] : vuv && 2 * vi[k] + a < vuv.n ? vuv.a[2 * vi[k] + a] : NaN)
      for (let k = 1; k + 1 < vi.length; k++) acc.add(0, u(0, 0), u(0, 1), u(k, 0), u(k, 1), u(k + 1, 0), u(k + 1, 1))
    },
  )
  return acc.done([p.pic])
}

// ---------------------------------------------------------------- for the engine

/** The mesh formats the engine does not open: written as a PLY for it first (meshAsPly). */
export const ENGINE_UNREAD = new Set(['gltf', 'glb', 'fbx'])

/**
 * A mesh read here written as a binary PLY, its colour and normals kept, its positions in the units given (the
 * header's comment says them, for units.js): for the engine, which opens PLY. Returns out.
 */
export function meshAsPly(file, out, units) {
  const m = readMesh(file)
  const n = m.count
  const tris = m.triangles.length / 3
  const head = `ply\nformat binary_little_endian 1.0\ncomment Scan2CAD Local: ${path.basename(file)} read, units ${units}\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\n${m.normals ? 'property float nx\nproperty float ny\nproperty float nz\n' : ''}${m.colors ? 'property uchar red\nproperty uchar green\nproperty uchar blue\n' : ''}element face ${tris}\nproperty list uchar uint vertex_indices\nend_header\n`
  const stride = 12 + (m.normals ? 12 : 0) + (m.colors ? 3 : 0)
  const body = Buffer.alloc(n * stride + tris * 13)
  for (let i = 0; i < n; i++) {
    let o = i * stride
    for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(m.positions[3 * i + a], o)
    if (m.normals) for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(m.normals[3 * i + a], o)
    if (m.colors) for (let a = 0; a < 3; a++) body[o++] = m.colors[3 * i + a]
  }
  for (let t = 0, o = n * stride; t < tris; t++, o += 13) {
    body[o] = 3
    for (let k = 0; k < 3; k++) body.writeUInt32LE(m.triangles[3 * t + k], o + 1 + 4 * k)
  }
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.concat([Buffer.from(head, 'latin1'), body]))
  return out
}
