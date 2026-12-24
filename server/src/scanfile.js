// SPDX-License-Identifier: AGPL-3.0-only
// A scan's file read for its points, and written again with each axis scaled
// (calibration.js): STL, PLY, OBJ and 3MF, in the format they came in, so
// colours and texture go along untouched.

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { stlCorners } from './verify.js'
import { readPointCloud } from './pointcloud.js'
import { zipFiles } from './zip.js'
import { ext } from './meshprep.js'
import { LINE_MAX, readMesh } from './cloud/meshread.js'

const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?'

/** The most a zip is unpacked to, all its files together (K49 F2: a few kB could unpack to gigabytes). */
export const UNZIP_MAX = 1 << 30

/**
 * The files of a zip, read whole: [{ name, data }]. Stored or deflated, no zip64. only: a test of the name, for the
 * files wanted (the others are not unpacked). Refused: two files on the same bytes, data past the file's end, and more
 * than max unpacked in all.
 */
export function unzip(buf, { only = null, max = UNZIP_MAX } = {}) {
  let e = buf.length - 22
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a zip')
  const n = buf.readUInt16LE(e + 10)
  let at = buf.readUInt32LE(e + 16)
  const out = []
  const seen = new Set()
  let left = max
  for (let i = 0; i < n; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip is damaged')
    const method = buf.readUInt16LE(at + 10)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen)
    const local = buf.readUInt32LE(at + 42)
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
    if (name.endsWith('/') || (only && !only(name))) continue
    if (seen.has(local)) throw new Error('The zip is damaged: two of its files on the same bytes')
    seen.add(local)
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('The zip is damaged')
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    if (from + size > buf.length) throw new Error('The zip is damaged: a file runs past its end')
    const raw = buf.subarray(from, from + size)
    if (method !== 0 && method !== 8) throw new Error(`${name} is packed in a way not read here`)
    let data
    try {
      data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) : Buffer.from(raw)
    } catch (err) {
      if (err?.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) throw new Error(`The zip unpacks to more than ${Math.round(max / 2 ** 20)} MB: not read`, { cause: err })
      throw err
    }
    left -= data.length
    if (left < 0) throw new Error(`The zip unpacks to more than ${Math.round(max / 2 ** 20)} MB: not read`)
    out.push({ name, data })
  }
  return out
}

function head(file, n) {
  const fd = fs.openSync(file, 'r')
  try {
    const b = Buffer.alloc(n)
    return b.subarray(0, fs.readSync(fd, b, 0, n, 0))
  } finally {
    fs.closeSync(fd)
  }
}

/** A number as text, without the last digits a product leaves. */
const text = (v) => String(Number(v.toPrecision(12)))

const isAsciiStl = (file) => {
  const b = head(file, 2048).toString('latin1')
  return b.slice(0, 5).toLowerCase() === 'solid' && /facet\s+normal/i.test(b)
}

/** A text file's lines, one at a time, however large it is. */
function eachLine(file, fn) {
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(1 << 20)
  let rest = ''
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) {
      const lines = (rest + buf.toString('latin1', 0, n)).split('\n')
      rest = lines.pop()
      if (rest.length > LINE_MAX) throw new Error('Not a mesh as text: a line runs past 1 MB')
      for (const l of lines) fn(l, '\n')
    }
    if (rest) fn(rest, '')
  } finally {
    fs.closeSync(fd)
  }
}

/** The file written again line by line, each as fn makes it. */
function rewriteLines(src, dst, fn) {
  const fd = fs.openSync(dst, 'w')
  let out = []
  let held = 0
  const flush = () => {
    fs.writeSync(fd, Buffer.from(out.join(''), 'latin1'))
    out = []
    held = 0
  }
  try {
    eachLine(src, (l, end) => {
      const s = fn(l) + end
      out.push(s)
      held += s.length
      if (held > 1 << 20) flush()
    })
    flush()
  } finally {
    fs.closeSync(fd)
  }
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
/** A 3MF's model files, refused where a part in it is turned or moved: its vertices are then not in the file's axes. */
function models3mf(entries) {
  const models = entries.filter((x) => /\.model$/i.test(x.name))
  if (!models.length) throw new Error('No model in the 3MF')
  for (const m of models) {
    for (const [, v] of m.data.toString('latin1').matchAll(/\stransform="([^"]*)"/g)) {
      const t = v.trim().split(/\s+/).map(Number)
      if (t.length !== 12 || t.some((x, i) => Math.abs(x - IDENTITY[i]) > 1e-9)) throw new Error('The parts of the 3MF are turned or moved inside it')
    }
  }
  return models
}

const VERTEX = /<(?:\w+:)?vertex\b[^>]*>/g
const attr = (tag, k) => Number(tag.match(new RegExp(`\\s${k}="\\s*(${NUMBER})`))?.[1])
const UNIT_MM = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }

/** A scan file's points, x y z in turn, in the file's units (a 3MF's in mm); at most about max of them. */
export function scanPoints(file, max = 600_000) {
  const e = ext(file)
  let P
  if (e === 'stl') P = stlCorners(fs.readFileSync(file))
  else if (e === 'obj') {
    const nums = []
    eachLine(file, (l) => {
      if (!/^v[ \t]/.test(l)) return
      const w = l.trim().split(/\s+/)
      nums.push(Number(w[1]), Number(w[2]), Number(w[3]))
    })
    P = Float64Array.from(nums)
  } else if (e === '3mf') {
    const nums = []
    for (const m of models3mf(unzip(fs.readFileSync(file), { only: (n) => /\.model$/i.test(n) }))) {
      const text = m.data.toString('latin1')
      const unit = UNIT_MM[text.match(/<(?:\w+:)?model\b[^>]*\sunit="(\w+)"/)?.[1] ?? 'millimeter'] ?? 1
      for (const [tag] of text.matchAll(VERTEX)) nums.push(attr(tag, 'x') * unit, attr(tag, 'y') * unit, attr(tag, 'z') * unit)
    }
    P = Float64Array.from(nums)
  } else if (e === 'gltf' || e === 'glb' || e === 'fbx') P = readMesh(file).positions
  else if (e === 'step' || e === 'stp') throw new Error('A STEP is a drawing, not a scan.')
  else {
    const c = readPointCloud(file)
    P = c.positions.subarray(0, 3 * c.count)
  }
  const n = Math.floor(P.length / 3)
  const step = Math.ceil(n / max)
  if (step <= 1) return P
  const out = new Float64Array(3 * Math.ceil(n / step))
  for (let i = 0, o = 0; i < n; i += step, o += 3) for (let a = 0; a < 3; a++) out[o + a] = P[3 * i + a]
  return out
}

/**
 * A mesh scan's triangles, its corners in the order scanPoints reads them (CLEANUP.md K24: a cleanup keeping a mesh's
 * own triangles): { positions (as scanPoints, all of them), triangles (three corner numbers each) }. STL: each corner
 * its own, triangle i the corners 3i to 3i+2. OBJ: its vertices, its faces fanned into triangles. 3MF: each model's
 * vertices after the last's, its triangles. Null for a file that is not a mesh.
 */
export function scanTriangles(file) {
  const e = ext(file)
  if (e === 'stl') {
    const P = stlCorners(fs.readFileSync(file))
    const n = P.length / 3
    const T = new Uint32Array(n - (n % 3))
    for (let i = 0; i < T.length; i++) T[i] = i
    return { positions: P, triangles: T }
  }
  if (e === 'gltf' || e === 'glb' || e === 'fbx') {
    const m = readMesh(file)
    return { positions: m.positions, triangles: m.triangles }
  }
  if (e === 'obj') {
    const nums = []
    const tri = []
    eachLine(file, (l) => {
      if (/^v[ \t]/.test(l)) {
        const w = l.trim().split(/\s+/)
        nums.push(Number(w[1]), Number(w[2]), Number(w[3]))
      } else if (/^f[ \t]/.test(l)) {
        const count = nums.length / 3
        const idx = l.trim().split(/\s+/).slice(1).map((w) => {
          const k = parseInt(w, 10)
          return k < 0 ? count + k : k - 1
        })
        for (let i = 1; i + 1 < idx.length; i++) tri.push(idx[0], idx[i], idx[i + 1])
      }
    })
    return { positions: Float64Array.from(nums), triangles: Uint32Array.from(tri) }
  }
  if (e === '3mf') {
    const nums = []
    const tri = []
    for (const m of models3mf(unzip(fs.readFileSync(file), { only: (n) => /\.model$/i.test(n) }))) {
      const text = m.data.toString('latin1')
      const unit = UNIT_MM[text.match(/<(?:\w+:)?model\b[^>]*\sunit="(\w+)"/)?.[1] ?? 'millimeter'] ?? 1
      const base = nums.length / 3
      for (const [tag] of text.matchAll(VERTEX)) nums.push(attr(tag, 'x') * unit, attr(tag, 'y') * unit, attr(tag, 'z') * unit)
      for (const [tag] of text.matchAll(/<(?:\w+:)?triangle\b[^>]*>/g)) tri.push(base + attr(tag, 'v1'), base + attr(tag, 'v2'), base + attr(tag, 'v3'))
    }
    return { positions: Float64Array.from(nums), triangles: Uint32Array.from(tri) }
  }
  if (e === 'ply') return plyTriangles(file)
  return null
}

/**
 * A PLY mesh's triangles: its vertices as the point reader reads them (readPointCloud, in the file's order), its faces
 * fanned into triangles. ASCII or binary, either byte order; elements other than vertex and face skipped. Null for a
 * PLY with no faces (a point cloud).
 */
/** The most corners a PLY face is read with: a scan's are three or four. */
const MAX_CORNERS = 64

function plyTriangles(file) {
  const buf = fs.readFileSync(file)
  const headEnd = buf.indexOf('end_header')
  if (headEnd < 0) return null
  const dataAt = buf.indexOf(10, headEnd) + 1
  const lines = buf.subarray(0, headEnd).toString('latin1').split(/\r?\n/)
  const format = lines.find((l) => l.startsWith('format '))?.split(/\s+/)[1]
  const elements = []
  for (const l of lines) {
    const w = l.trim().split(/\s+/)
    if (w[0] === 'element') elements.push({ name: w[1], count: Number(w[2]), props: [] })
    else if (w[0] === 'property' && elements.length) elements.at(-1).props.push(w[1] === 'list' ? { list: true, countType: w[2], type: w[3], name: w[4] } : { type: w[1], name: w[2] })
  }
  const face = elements.find((x) => x.name === 'face')
  if (!face || !face.count) return null
  // Each count a whole number the file has room for (K49 F1: one too large looped for ever, on the service's thread).
  for (const el of elements) {
    if (!Number.isSafeInteger(el.count) || el.count < 0) throw new Error(`The PLY's ${el.name} count is not a count`)
    if (el.props.length && el.count > buf.length - dataAt) throw new Error(`The PLY says ${el.count} ${el.name}s, more than it has room for`)
  }
  const vertex = elements.find((x) => x.name === 'vertex')
  const positions = readPointCloud(file).positions
  // A point not read (not a number) shifts every later one: the faces would land on the wrong corners (K49 F4).
  if (vertex && positions.length !== 3 * vertex.count) throw new Error('Some of the PLY\'s vertices are not numbers: its triangles are not read')
  const nV = positions.length / 3
  let tri = new Uint32Array(1 << 16)
  let nT = 0
  const idx = new Float64Array(MAX_CORNERS)
  const fan = (n) => {
    // A scan's faces are triangles and quads; one of hundreds of corners would fan into millions (K49 F3).
    for (let q = 0; q < n; q++) if (!(idx[q] >= 0 && idx[q] < nV)) throw new Error('A PLY face names a vertex it does not have')
    for (let k = 1; k + 1 < n; k++) {
      if (nT + 3 > tri.length) {
        const more = new Uint32Array(2 * tri.length)
        more.set(tri)
        tri = more
      }
      tri[nT++] = idx[0]
      tri[nT++] = idx[k]
      tri[nT++] = idx[k + 1]
    }
  }
  const corners = (n) => {
    if (n > MAX_CORNERS) throw new Error(`A PLY face of ${n} corners: not read (at most ${MAX_CORNERS})`)
  }
  if (format === 'ascii') {
    const rows = buf.subarray(dataAt).toString('latin1').split(/\r?\n/)
    let r = 0
    for (const el of elements) {
      if (el !== face) {
        r += el.props.length ? el.count : 0
        continue
      }
      if (r + el.count > rows.length) throw new Error('The PLY ends before its faces do')
      for (let k = 0; k < el.count; k++, r++) {
        const w = rows[r].trim().split(/\s+/).map(Number)
        const n = w[0]
        if (!Number.isInteger(n) || n < 0 || n + 1 > w.length) throw new Error('A PLY face could not be read')
        corners(n)
        for (let q = 0; q < n; q++) idx[q] = w[1 + q]
        fan(n)
      }
    }
    return { positions, triangles: tri.slice(0, nT) }
  }
  const le = format !== 'binary_big_endian'
  const SIZE = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }
  const read = (type, at) => {
    switch (type) {
      case 'char':
      case 'int8':
        return buf.readInt8(at)
      case 'uchar':
      case 'uint8':
        return buf.readUInt8(at)
      case 'short':
      case 'int16':
        return le ? buf.readInt16LE(at) : buf.readInt16BE(at)
      case 'ushort':
      case 'uint16':
        return le ? buf.readUInt16LE(at) : buf.readUInt16BE(at)
      case 'int':
      case 'int32':
        return le ? buf.readInt32LE(at) : buf.readInt32BE(at)
      case 'uint':
      case 'uint32':
        return le ? buf.readUInt32LE(at) : buf.readUInt32BE(at)
      default:
        throw new Error(`A PLY face's numbers as ${type}: not read`)
    }
  }
  let at = dataAt
  const short = () => new Error('The PLY ends before its elements do')
  for (const el of elements) {
    if (!el.props.length) continue
    for (const pr of el.props) if (!SIZE[pr.type] || (pr.list && !SIZE[pr.countType])) throw new Error(`A PLY property of type ${pr.list ? `${pr.countType} ${pr.type}` : pr.type}: not read`)
    // An element of fixed size passed over at once; one with lists row by row, each row at least a byte.
    if (!el.props.some((pr) => pr.list)) {
      at += el.count * el.props.reduce((n, pr) => n + SIZE[pr.type], 0)
      if (at > buf.length) throw short()
      continue
    }
    for (let k = 0; k < el.count; k++) {
      for (const pr of el.props) {
        if (!pr.list) {
          at += SIZE[pr.type]
          continue
        }
        if (at + SIZE[pr.countType] > buf.length) throw short()
        const n = read(pr.countType, at)
        at += SIZE[pr.countType]
        if (n < 0 || at + n * SIZE[pr.type] > buf.length) throw short()
        if (el === face && (pr.name === 'vertex_indices' || pr.name === 'vertex_index')) {
          corners(n)
          for (let q = 0; q < n; q++) idx[q] = read(pr.type, at + q * SIZE[pr.type])
          fan(n)
        }
        at += n * SIZE[pr.type]
      }
      if (at > buf.length) throw short()
    }
  }
  return { positions, triangles: tri.slice(0, nT) }
}

const PLY_BYTES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }

function stretchPly(src, dst, k) {
  const start = head(src, 65536).toString('latin1')
  const m = /end_header\r?\n/.exec(start)
  if (!m) throw new Error('The PLY header could not be read')
  const lines = start.slice(0, m.index).split(/\r?\n/)
  const format = lines.find((l) => l.startsWith('format '))?.split(/\s+/)[1]
  const elements = []
  for (const l of lines) {
    const w = l.trim().split(/\s+/)
    if (w[0] === 'element') elements.push({ name: w[1], count: Number(w[2]), props: [] })
    else if (w[0] === 'property' && elements.length) elements.at(-1).props.push(w[1] === 'list' ? { list: true, name: w[4] } : { type: w[1], name: w[2] })
  }
  const v = elements[0]
  if (v?.name !== 'vertex' || v.props.some((p) => p.list)) throw new Error('The PLY does not start with its vertices')
  const at = ['x', 'y', 'z'].map((a) => v.props.findIndex((p) => p.name === a))
  if (at.some((i) => i < 0)) throw new Error('The PLY has no x, y and z')
  if (format === 'ascii') {
    let body = false
    let seen = 0
    rewriteLines(src, dst, (l) => {
      if (!body) {
        body = l.trim() === 'end_header'
        return l
      }
      if (seen >= v.count || !l.trim()) return l
      seen++
      const w = l.trim().split(/\s+/)
      for (let a = 0; a < 3; a++) w[at[a]] = text(Number(w[at[a]]) * k[a])
      return w.join(' ')
    })
    return
  }
  const le = format === 'binary_little_endian'
  if (!le && format !== 'binary_big_endian') throw new Error(`A PLY in ${format}`)
  let stride = 0
  const offsets = v.props.map((p) => {
    const o = stride
    stride += PLY_BYTES[p.type] ?? NaN
    return o
  })
  if (!Number.isFinite(stride)) throw new Error('A PLY property of a type not known')
  const places = at.map((i, a) => {
    if (!/^(float|double)/.test(v.props[i].type)) throw new Error('The PLY holds its points as whole numbers')
    return { o: offsets[i], double: PLY_BYTES[v.props[i].type] === 8, k: k[a] }
  })
  patchRecords(src, dst, m.index + m[0].length, v.count, stride, (b, o) => {
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
    for (const p of places) {
      if (p.double) d.setFloat64(o + p.o, d.getFloat64(o + p.o, le) * p.k, le)
      else d.setFloat32(o + p.o, d.getFloat32(o + p.o, le) * p.k, le)
    }
  })
}

/** A copy of the file with fn run on each of `count` records of `stride` bytes from `from`. */
function patchRecords(src, dst, from, count, stride, fn) {
  if (from + count * stride > fs.statSync(src).size) throw new Error('The file is shorter than it says')
  fs.copyFileSync(src, dst)
  const fd = fs.openSync(dst, 'r+')
  try {
    const per = Math.max(1, Math.floor((4 << 20) / stride))
    const buf = Buffer.alloc(per * stride)
    for (let i = 0; i < count; i += per) {
      const n = Math.min(per, count - i)
      const at = from + i * stride
      for (let got = 0; got < n * stride; ) {
        const r = fs.readSync(fd, buf, got, n * stride - got, at + got)
        if (!r) throw new Error('The file ended early')
        got += r
      }
      for (let j = 0; j < n; j++) fn(buf, j * stride)
      fs.writeSync(fd, buf, 0, n * stride, at)
    }
  } finally {
    fs.closeSync(fd)
  }
}

/** The scan written again at dst with x, y and z scaled by k (three factors), in the format it came in. */
export function stretchScan(src, dst, k) {
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  const e = ext(src)
  const scaled = (a, n) => text(Number(n) * k[a])
  if (e === 'ply') stretchPly(src, dst, k)
  else if (e === 'obj') {
    rewriteLines(src, dst, (l) => {
      if (!/^v[ \t]/.test(l)) return l
      const w = l.trim().split(/\s+/)
      for (let a = 0; a < 3; a++) w[1 + a] = scaled(a, w[1 + a])
      return w.join(' ')
    })
  } else if (e === 'stl' && isAsciiStl(src)) {
    const re = new RegExp(`^(\\s*vertex\\s+)(${NUMBER})\\s+(${NUMBER})\\s+(${NUMBER})`, 'i')
    rewriteLines(src, dst, (l) => l.replace(re, (_, v, x, y, z) => `${v}${scaled(0, x)} ${scaled(1, y)} ${scaled(2, z)}`))
  } else if (e === 'stl') {
    const h = head(src, 84)
    if (h.length < 84) throw new Error('STL file too short')
    patchRecords(src, dst, 84, h.readUInt32LE(80), 50, (b, o) => {
      for (let i = 0; i < 9; i++) b.writeFloatLE(b.readFloatLE(o + 12 + 4 * i) * k[i % 3], o + 12 + 4 * i)
    })
  } else if (e === '3mf') {
    const entries = unzip(fs.readFileSync(src))
    const res = ['x', 'y', 'z'].map((a) => new RegExp(`(\\s${a}="\\s*)(${NUMBER})`))
    for (const m of models3mf(entries)) {
      m.data = Buffer.from(
        m.data.toString('latin1').replace(VERTEX, (tag) => res.reduce((s, re, i) => s.replace(re, (_, p, n) => p + scaled(i, n)), tag)),
        'latin1',
      )
    }
    fs.writeFileSync(dst, zipFiles(entries))
  } else throw new Error(`A ${e.toUpperCase()} cannot be scaled along one axis here`)
}

/**
 * A point cloud held in memory ({ positions, normals, count }) scaled the same way, its normals turned with it. How far
 * apart its points were (spacing, radii: pointcloud.js cloudToSplats) is so no more: taken off, to be worked out again.
 */
export function stretchCloud(cloud, k) {
  const { positions: P, normals: N, count } = cloud
  delete cloud.spacing
  delete cloud.radii
  for (let i = 0; i < count; i++) {
    const o = 3 * i
    for (let a = 0; a < 3; a++) P[o + a] *= k[a]
    if (!N) continue
    const v = [N[o] / k[0], N[o + 1] / k[1], N[o + 2] / k[2]]
    const l = Math.hypot(...v) || 1
    for (let a = 0; a < 3; a++) N[o + a] = v[a] / l
  }
}
