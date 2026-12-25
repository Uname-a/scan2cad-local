// SPDX-License-Identifier: AGPL-3.0-only
// Point clouds into meshes, with nothing to install. Revo Scan can export a
// scan as points only (a PLY with no faces, or ASC/XYZ text); Banana Scan opens
// meshes. Here: read the points (and their normals, when the file has them),
// thin a very dense cloud, estimate normals where there are none (a plane
// fitted to each point's neighbours), and write each point as a small triangle
// lying in that plane. Banana Scan then opens the triangles and wraps one
// closed skin round them (mesh.wrap rolls a ball round anything that has
// triangles, and only their distance counts), which the pipeline measures and
// models like any scan.

import fs from 'node:fs'
import path from 'node:path'
import { isLasHead, readLas } from './las.js'
import { isE57Head, readE57 } from './e57.js'

// ---------------------------------------------------------------- reading
//
// A cloud is read a chunk at a time (16 MB), never whole: a file past 2 GB
// reads, and a text cloud's points go straight into typed arrays, with no
// array of lines or rows kept meanwhile.

let CHUNK = 1 << 24

/** For the tests: a small chunk, so lines and records cross chunk ends. Returns the size it was. */
export function setReadChunk(bytes) {
  const was = CHUNK
  CHUNK = bytes
  return was
}

/** The bytes of a file, read a chunk at a time; or of a Buffer already in memory. */
function sourceOf(fileOrBuf) {
  if (Buffer.isBuffer(fileOrBuf)) {
    const b = fileOrBuf
    return { size: b.length, read: (into, at, len, pos) => (pos >= b.length ? 0 : b.copy(into, at, pos, Math.min(b.length, pos + len))), close() {} }
  }
  const fd = fs.openSync(fileOrBuf, 'r')
  try {
    return { size: fs.fstatSync(fd).size, read: (into, at, len, pos) => fs.readSync(fd, into, at, len, pos), close: () => fs.closeSync(fd) }
  } catch (err) {
    fs.closeSync(fd)
    throw err
  }
}

/** The first bytes of a source: its header. */
function headOf(src, n = 65536) {
  const head = Buffer.alloc(Math.min(src.size, n))
  let got = 0
  while (got < head.length) {
    const k = src.read(head, got, head.length - got, got)
    if (!k) break
    got += k
  }
  return head.subarray(0, got)
}

/** Each line from byte `start` on, without its line end; fn returning false stops. */
function eachLine(src, start, fn, chunk = CHUNK) {
  const buf = Buffer.allocUnsafe(chunk)
  let pos = start
  let carry = ''
  for (;;) {
    const got = src.read(buf, 0, chunk, pos)
    pos += got
    const text = got ? carry + buf.toString('latin1', 0, got) : carry
    let at = 0
    for (let end; (end = text.indexOf('\n', at)) >= 0; at = end + 1) {
      if (fn(text.slice(at, end)) === false) return
    }
    carry = at ? text.slice(at) : text
    if (!got) {
      if (carry) fn(carry)
      return
    }
    if (carry.length > 1 << 20) throw new Error('Not a point cloud as text: a line runs past 1 MB')
  }
}

/** Bytes in order from `start`: need(k) makes k of them lie at buf[at…], false where the file ends first. */
function byteStream(src, start, chunk = CHUNK) {
  const s = { buf: Buffer.allocUnsafe(chunk), at: 0, len: 0, pos: start, view: null }
  s.view = new DataView(s.buf.buffer, s.buf.byteOffset, s.buf.byteLength)
  s.need = (k) => {
    if (s.len - s.at >= k) return true
    // More than the file has left: false at once, before room is made for it. A length read from the file (a PLY
    // list's count, a PCD's compressed size) asked for gigabytes of a 100-byte file (AUDIT-2026-11-30 S11).
    if (k > s.len - s.at + Math.max(0, src.size - s.pos)) return false
    s.buf.copy(s.buf, 0, s.at, s.len)
    s.len -= s.at
    s.at = 0
    if (k > s.buf.length) {
      const bigger = Buffer.allocUnsafe(k)
      s.buf.copy(bigger, 0, 0, s.len)
      s.buf = bigger
      s.view = new DataView(bigger.buffer, bigger.byteOffset, bigger.byteLength)
    }
    while (s.len < k) {
      const got = src.read(s.buf, s.len, s.buf.length - s.len, s.pos)
      if (!got) break
      s.len += got
      s.pos += got
    }
    return s.len - s.at >= k
  }
  return s
}

/**
 * About how many points a text file holds, from the lines in its head: room for them, allocated once. At most one for
 * each `columns` numbers it has room for, a digit and what parts it from the next: a file of line ends asked for twelve
 * times its size (AUDIT-2026-11-30 F7).
 */
export function linesIn(head, size, columns = 3) {
  let lines = 0
  for (let at = 0; (at = head.indexOf(10, at) + 1) > 0; ) lines++
  const most = Math.floor(size / (2 * columns)) + 1
  if (head.length >= size) return Math.min(lines + 1, most)
  return Math.min(Math.ceil(((size * Math.max(lines, 1)) / Math.max(head.length, 1)) * 1.02) + 1024, most)
}

/** Numbers pushed `per` at a time (three: a point's x y z, its normal or its colour; one: its intensity), the array grown as it fills. */
class Floats {
  constructor(points, Type = Float32Array, per = 3) {
    this.Type = Type
    this.per = per
    this.a = new Type(Math.max(per, points * per))
    this.n = 0
  }
  #room() {
    if (this.n + this.per > this.a.length) {
      const bigger = new this.Type(Math.ceil(this.a.length * 1.5) + this.per)
      bigger.set(this.a.subarray(0, this.n))
      this.a = bigger
    }
  }
  push(x, y, z) {
    this.#room()
    this.a[this.n] = x
    this.a[this.n + 1] = y
    this.a[this.n + 2] = z
    this.n += 3
  }
  push1(v) {
    this.#room()
    this.a[this.n++] = v
  }
  /** The points pushed: a view of the array where little of it is spare (a copy would double the peak), else a copy. */
  done() {
    return this.a.length - this.n <= this.a.length / 16 ? this.a.subarray(0, this.n) : this.a.slice(0, this.n)
  }
}

// ---------------------------------------------------------------- colour and intensity
//
// A cloud keeps its points' colour (colors: Uint8Array, r g b a point, 0–255) and intensity (intensity: Float32Array,
// as the file wrote it) where its file has them, for the cleanup's view, for finding marker dots by their brightness,
// and to write out again (CLEANUP.md K2). Neither is ever needed: null where the file has none.

/**
 * Colours read as numbers (r g b a point) made bytes: by the range of the type they were stored as, or, for floats and
 * where the type does not say, by their largest — under 1.0 they are fractions, under 256 bytes, else 16-bit values.
 */
export function colourBytes(raw, n, { bits = null } = {}) {
  if (!raw) return null
  let top = 0
  for (let i = 0; i < n * 3; i++) {
    const v = raw[i]
    if (!Number.isFinite(v)) return null
    if (v > top) top = v
  }
  const full = bits ? 2 ** bits - 1 : top <= 1.0001 ? 1 : top <= 255 ? 255 : 65535
  // A 16-bit field holding byte values (LAS writers often do): read as bytes.
  const scale = 255 / (bits === 16 && top <= 255 ? 255 : full)
  const out = new Uint8Array(n * 3)
  for (let i = 0; i < n * 3; i++) out[i] = Math.max(0, Math.min(255, Math.round(raw[i] * scale)))
  return out
}

const COLOUR_NAMES = [['red', 'green', 'blue'], ['r', 'g', 'b'], ['diffuse_red', 'diffuse_green', 'diffuse_blue']]
/** A cloud fused from a scanner's frames (capture/fuse.js fusedPly, CAPTURE.md Y19): its sureness, a number a point. */
const SURENESS = [
  ['frames', Uint16Array],
  ['angle', Float32Array],
  ['scatter', Float32Array],
]
const INTENSITY_NAMES = ['intensity', 'scalar_intensity', 'scalar_Intensity', 'Intensity', 'reflectance', 'scalar_Reflectance']

const PLY_TYPES = {
  char: ['getInt8', 1], int8: ['getInt8', 1], uchar: ['getUint8', 1], uint8: ['getUint8', 1],
  short: ['getInt16', 2], int16: ['getInt16', 2], ushort: ['getUint16', 2], uint16: ['getUint16', 2],
  int: ['getInt32', 4], int32: ['getInt32', 4], uint: ['getUint32', 4], uint32: ['getUint32', 4],
  float: ['getFloat32', 4], float32: ['getFloat32', 4], double: ['getFloat64', 8], float64: ['getFloat64', 8],
}
const NORMAL_NAMES = [['nx', 'ny', 'nz'], ['normal_x', 'normal_y', 'normal_z']]

function plyHeaderOf(buf) {
  const head = buf.subarray(0, Math.min(buf.length, 65536)).toString('latin1')
  if (!head.startsWith('ply')) throw new Error('Not a PLY file')
  const m = head.match(/end_header\r?\n/)
  if (!m) throw new Error('PLY header has no end_header')
  const lines = head.slice(0, m.index).split(/\r?\n/)
  let format = null
  const elements = []
  for (const line of lines) {
    const p = line.trim().split(/\s+/)
    if (p[0] === 'format') format = p[1]
    else if (p[0] === 'element') elements.push({ name: p[1], count: Number(p[2]), props: [] })
    else if (p[0] === 'property') {
      const el = elements[elements.length - 1]
      if (!el) throw new Error('PLY property before any element')
      if (p[1] === 'list') el.props.push({ list: true, countType: p[2], type: p[3], name: p[4] })
      else el.props.push({ type: p[1], name: p[2] })
    }
  }
  return { format, elements, dataStart: m.index + m[0].length }
}

function readPly(src, head) {
  const { format, elements, dataStart } = plyHeaderOf(head)
  const vi = elements.findIndex((e) => e.name === 'vertex')
  if (vi < 0) throw new Error('PLY has no vertex element')
  const v = elements[vi]
  const idx = (n) => v.props.findIndex((p) => p.name === n)
  const ix = ['x', 'y', 'z'].map(idx)
  if (ix.some((i) => i < 0)) throw new Error('PLY vertices have no x, y, z')
  const nset = NORMAL_NAMES.map((names) => names.map(idx)).find((s) => s.every((i) => i >= 0)) ?? null
  const cset = COLOUR_NAMES.map((names) => names.map(idx)).find((s) => s.every((i) => i >= 0)) ?? null
  const iat = INTENSITY_NAMES.map(idx).find((i) => i >= 0) ?? -1
  const n = v.count
  const short = () => new Error('PLY file is shorter than its header says')
  if (!elements.slice(0, vi + 1).every((e) => Number.isSafeInteger(e.count) && e.count >= 0)) throw new Error('PLY header gives a count that is not one')
  // Room is made for what the file can hold, not for what its header says (PLAN SEC-6): a point of text is three numbers
  // at least, with a space or a line's end after each but the last; a binary one its properties.
  const least = format === 'ascii' ? 6 * n - 1 : n * v.props.reduce((s, p) => s + (PLY_TYPES[p.list ? p.countType : p.type]?.[1] ?? 1), 0)
  if (n > 0 && dataStart + least > src.size) throw short()
  const positions = new Float32Array(n * 3)
  const normals = nset ? new Float32Array(n * 3) : null
  const colours = cset ? new Float32Array(n * 3) : null
  const intensity = iat >= 0 ? new Float32Array(n) : null
  // The sureness, where the file is a fused cloud: [name, its property's place, its array].
  const sure = SURENESS.map(([name, Type]) => [name, idx(name), Type]).filter(([, at]) => at >= 0).map(([name, at, Type]) => [name, at, new Type(n)])
  // An integer colour type says its range (uchar 0–255, ushort 0–65535); a float's is read off its values.
  const ctype = cset ? PLY_TYPES[v.props[cset[0]].type] : null
  const cbits = ctype && !/Float/.test(ctype[0]) ? ctype[1] * 8 : null

  if (format === 'ascii') {
    // Elements before the vertices (rare) are skipped line by line.
    let skip = 0
    for (let e = 0; e < vi; e++) skip += elements[e].count
    let i = 0
    if (n > 0) {
      eachLine(src, dataStart, (line) => {
        if (skip > 0) {
          skip--
          return
        }
        const f = line.trim().split(/\s+/)
        for (let a = 0; a < 3; a++) positions[i * 3 + a] = Number(f[ix[a]])
        if (normals) for (let a = 0; a < 3; a++) normals[i * 3 + a] = Number(f[nset[a]])
        if (colours) for (let a = 0; a < 3; a++) colours[i * 3 + a] = Number(f[cset[a]])
        if (intensity) intensity[i] = Number(f[iat])
        for (const [, at, a] of sure) a[i] = Number(f[at])
        return ++i < n
      })
    }
    if (i < n) throw short()
  } else if (format === 'binary_little_endian' || format === 'binary_big_endian') {
    const little = format === 'binary_little_endian'
    const s = byteStream(src, dataStart)
    for (let e = 0; e < vi; e++) {
      if (!elements[e].props.length) continue // nothing of it in the file, whatever its count
      for (let k = 0; k < elements[e].count; k++) {
        for (const p of elements[e].props) {
          if (p.list) {
            const [cg, cs] = PLY_TYPES[p.countType]
            if (!s.need(cs)) throw short()
            const c = s.view[cg](s.at, little)
            s.at += cs
            if (!(c >= 0)) throw short()
            const bytes = c * PLY_TYPES[p.type][1]
            if (!s.need(bytes)) throw short()
            s.at += bytes
          } else {
            if (!s.need(PLY_TYPES[p.type][1])) throw short()
            s.at += PLY_TYPES[p.type][1]
          }
        }
      }
    }
    if (v.props.some((p) => p.list)) throw new Error('PLY vertices carry lists; not a point cloud this reads')
    const offs = []
    let stride = 0
    for (const p of v.props) {
      if (!PLY_TYPES[p.type]) throw new Error(`Unsupported PLY type ${p.type}`)
      offs.push(stride)
      stride += PLY_TYPES[p.type][1]
    }
    const getter = (i) => PLY_TYPES[v.props[i].type][0]
    const g = ix.map(getter)
    const gn = nset?.map(getter)
    const gc = cset?.map(getter)
    const gi = iat >= 0 ? getter(iat) : null
    const gs = sure.map(([, at]) => [getter(at), offs[at]])
    for (let i = 0; i < n; ) {
      if (!s.need(stride)) throw short()
      const dv = s.view
      const m = Math.min(n - i, Math.floor((s.len - s.at) / stride))
      for (let k = 0, off = s.at; k < m; k++, i++, off += stride) {
        for (let a = 0; a < 3; a++) positions[i * 3 + a] = dv[g[a]](off + offs[ix[a]], little)
        if (normals) for (let a = 0; a < 3; a++) normals[i * 3 + a] = dv[gn[a]](off + offs[nset[a]], little)
        if (colours) for (let a = 0; a < 3; a++) colours[i * 3 + a] = dv[gc[a]](off + offs[cset[a]], little)
        if (intensity) intensity[i] = dv[gi](off + offs[iat], little)
        for (let k = 0; k < sure.length; k++) sure[k][2][i] = dv[gs[k][0]](off + gs[k][1], little)
      }
      s.at += m * stride
    }
  } else throw new Error(`Unsupported PLY format ${format}`)
  return { positions, normals: usableNormals(normals, n), colors: colourBytes(colours, n, { bits: cbits }), intensity, ...Object.fromEntries(sure.map(([name, , a]) => [name, a])), count: n, format: `ply ${format}` }
}

const TEXT_SEP = /[\s,;]+/

/**
 * What a text cloud's columns after x y z hold, from its first 200 points' rows: { normals, colors, intensity }, each
 * the column it starts at, or -1. Normals are unit vectors on every row; colours three whole numbers 0–255, or three
 * fractions 0–1 that are not unit vectors; one column alone is intensity, as is one between x y z and a colour (PTS
 * writes x y z i r g b).
 */
export function textColumns(rows) {
  const none = { normals: -1, colors: -1, intensity: -1 }
  if (!rows.length) return none
  const c = Math.min(...rows.map((r) => r.length))
  const all = (fn) => rows.every(fn)
  const unit = (i) => c >= i + 3 && all((r) => Math.abs(Math.hypot(r[i], r[i + 1], r[i + 2]) - 1) < 0.05)
  const bytes = (i) => c >= i + 3 && all((r) => [r[i], r[i + 1], r[i + 2]].every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
  const fractions = (i) => c >= i + 3 && all((r) => [r[i], r[i + 1], r[i + 2]].every((v) => v >= 0 && v <= 1)) && !unit(i)
  const colour = (i) => bytes(i) || fractions(i)
  const out = { ...none }
  let at = 3
  if (unit(3)) {
    out.normals = 3
    at = 6
  }
  if (colour(at)) out.colors = at
  else if (c >= at + 4 && colour(at + 1)) {
    out.intensity = at
    out.colors = at + 1
  } else if (c === at + 1) out.intensity = at
  return out
}

// The names a header line gives its columns (CLEANUP.md K61), lower case, units in brackets and spaces taken off.
const HEADER_NAMES = {
  x: ['x', 'posx', 'pointx', 'coordx', 'xcoord', 'px'],
  y: ['y', 'posy', 'pointy', 'coordy', 'ycoord', 'py'],
  z: ['z', 'posz', 'pointz', 'coordz', 'zcoord', 'pz'],
  nx: ['nx', 'normalx', 'normx', 'nrmx'],
  ny: ['ny', 'normaly', 'normy', 'nrmy'],
  nz: ['nz', 'normalz', 'normz', 'nrmz'],
  r: ['r', 'red', 'colorr', 'colourr', 'diffusered', 'scalarr'],
  g: ['g', 'green', 'colorg', 'colourg', 'diffusegreen', 'scalarg'],
  b: ['b', 'blue', 'colorb', 'colourb', 'diffuseblue', 'scalarb'],
  i: ['i', 'intensity', 'scalarintensity', 'reflectance', 'scalarreflectance', 'amplitude'],
}

/**
 * How a text cloud's lines are split, from its first lines (CLEANUP.md K61): { split(line) → fields as numbers, header:
 * { x, y, z, normals, colors, intensity } (column numbers, −1 for none) | null }. The separator is whichever of tab,
 * semicolon, bar, comma or spaces gives every number line three numbers or more alike; a comma inside numbers split by
 * another is a decimal comma. A header line before the numbers names the columns, in any order.
 */
export function textLayout(lines) {
  const rows = lines.map((l) => l.replace(/^\uFEFF/, '').trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('//'))
  // Quotes taken off only where there are any; an empty field is no number (Number('') is 0).
  const quoted = rows.some((l) => l.includes('"'))
  const num = quoted ? (s) => Number(s.trim().replace(/^"(.*)"$/, '$1') || NaN) : (s) => Number(s || NaN)
  const decimal = rows.some((l) => /\d,\d/.test(l))
  const splitters = [
    ['\t', (l) => l.split('\t'), true],
    [';', (l) => l.split(';'), true],
    ['|', (l) => l.split('|'), true],
    // Spaces between numbers with decimal commas: "1,5 2,25 3".
    ...(decimal ? [['  ', (l) => l.trim().split(/\s+/), true]] : []),
    [',', (l) => l.split(','), false],
    [' ', (l) => l.trim().split(TEXT_SEP), false],
  ]
  let best = null
  for (const [sep, cut, commas] of splitters) {
    if (sep.trim() && !rows.some((l) => l.includes(sep))) continue
    const comma = commas && decimal
    const fields = comma ? (l) => cut(l).map((f) => num(f.replace(',', '.'))) : (l) => cut(l).map(num)
    const numeric = rows.map(fields).filter((f) => f.length >= 3 && f.slice(0, 3).every(Number.isFinite))
    if (numeric.length < Math.min(3, rows.length)) continue
    const widths = new Set(numeric.map((f) => f.length))
    // The most rows read, then the fewest widths: spaces read "1,5;2;3" as one number, a comma split reads it alike.
    if (!best || numeric.length > best.n || (numeric.length === best.n && widths.size < best.widths)) best = { sep, n: numeric.length, widths: widths.size, split: fields, cut }
  }
  if (!best) return { split: (l) => l.trim().split(TEXT_SEP).map(Number), header: null }
  // A header: the last line before the first row of numbers whose fields are words.
  let header = null
  for (const l of rows) {
    const f = best.split(l)
    if (f.length >= 3 && f.slice(0, 3).every(Number.isFinite)) break
    const names = best.cut(l).map((w) => w.trim().replace(/^["']|["']$/g, '').toLowerCase().replace(/[[(].*?[\])]/g, '').replace(/[\s_\-.:/]/g, ''))
    const at = (k) => names.findIndex((n) => HEADER_NAMES[k].includes(n))
    const [x, y, z] = ['x', 'y', 'z'].map(at)
    if (x < 0 || y < 0 || z < 0) continue
    const three = (ks) => {
      const c = ks.map(at)
      return c.every((v) => v >= 0) ? c : null
    }
    header = { x, y, z, normals: three(['nx', 'ny', 'nz']), colors: three(['r', 'g', 'b']), intensity: at('i') }
  }
  return { split: best.split, header }
}

/**
 * ASC, XYZ, PTS, TXT, CSV: a point a line, split by spaces, tabs, commas, semicolons or bars, decimal commas where the
 * separator is another (textLayout). With a header naming the columns they are read by their names; else x y z first,
 * then normals, colour and intensity where textColumns finds them.
 */
function readText(src, head) {
  const layout = textLayout(head.toString('latin1').split('\n').slice(0, 400))
  const h = layout.header
  const split = layout.split
  // The columns: by the header's names, else x y z first and the rest read off the first 200 points' rows.
  let X = [0, 1, 2]
  let cols
  if (h) {
    X = [h.x, h.y, h.z]
    cols = { normals: h.normals, colors: h.colors, intensity: h.intensity }
  } else {
    const sample = []
    for (const line of head.toString('latin1').split('\n')) {
      if (sample.length >= 200) break
      const f = split(line)
      if (f.length >= 3 && f.every(Number.isFinite)) sample.push(f)
    }
    const c = textColumns(sample)
    const three = (at) => (at >= 0 ? [at, at + 1, at + 2] : null)
    cols = { normals: three(c.normals), colors: three(c.colors), intensity: c.intensity }
  }
  const width = Math.max(...X) + 1
  // Every column a point is read from is on its line.
  const room = linesIn(head, src.size, Math.max(width, ...(cols.normals ?? []).map((c) => c + 1), ...(cols.colors ?? []).map((c) => c + 1), cols.intensity + 1))
  const pos = new Floats(room)
  const nrm = cols.normals ? new Floats(room) : null
  const col = cols.colors ? new Floats(room) : null
  const ins = cols.intensity >= 0 ? new Floats(room, Float32Array, 1) : null
  let rows = 0
  let bad = false
  eachLine(src, 0, (line) => {
    const f = split(line)
    if (f.length < width) return // PTS's count line, blank lines
    const x = f[X[0]]
    const y = f[X[1]]
    const z = f[X[2]]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return // a header line
    pos.push(x, y, z)
    if (nrm) nrm.push(f[cols.normals[0]], f[cols.normals[1]], f[cols.normals[2]])
    if (col) col.push(f[cols.colors[0]], f[cols.colors[1]], f[cols.colors[2]])
    if (ins) {
      const v = f[cols.intensity]
      if (!Number.isFinite(v)) bad = true
      ins.push1(v)
    }
    rows++
  })
  return {
    positions: pos.done(),
    normals: rows > 0 && nrm ? usableNormals(nrm.done(), rows) : null,
    colors: rows > 0 && col ? colourBytes(col.done(), rows) : null,
    intensity: rows > 0 && ins && !bad ? ins.done() : null,
    count: rows,
    format: h ? 'text, its header naming the columns' : 'text',
  }
}

/**
 * PTX, a long-range laser scanner's export (Leica Cyclone, FARO SCENE, Trimble
 * RealWorks): one scan or several, each its columns, its rows, the scanner's
 * position, its three axes and a 4 × 4 transform (a point [x y z 1] times it,
 * the translation on the last row), then columns × rows points of x y z
 * intensity [r g b] in the scanner's frame. A point the beam got nothing back
 * for is 0 0 0. The points come out through their scan's transform, in metres
 * as written: chooseUnits (units.js) opens a PTX in metres. Read a line at a
 * time, off a file or a Buffer.
 */
export function readPtx(input, head) {
  const src = Buffer.isBuffer(input) ? sourceOf(input) : input
  const first = head ?? headOf(src)
  const room = linesIn(first, src.size, 4)
  const pos = new Floats(room)
  // Its intensity (0–1) and colour, while every point read has them.
  let ins = new Floats(room, Float32Array, 1)
  let col = new Floats(linesIn(first, src.size, 7))
  let header = []
  let scan = null
  let scans = 0
  let lineNo = 0
  const fail = (why) => {
    throw new Error(`Not a PTX file this reads: ${why} (line ${lineNo})`)
  }
  eachLine(src, 0, (raw) => {
    const line = raw.trim()
    lineNo++
    if (scan === null) {
      if (line === '' && header.length === 0) return
      const nums = line.split(/\s+/).map(Number)
      if (header.length < 2 && !(nums.length === 1 && Number.isInteger(nums[0]) && nums[0] > 0)) fail('a scan does not start with its columns and rows')
      header.push(nums)
      if (header.length === 10) {
        const shape = [1, 1, 3, 3, 3, 3, 4, 4, 4, 4]
        if (header.some((h, i) => h.length < shape[i] || h.slice(0, shape[i]).some((v) => !Number.isFinite(v)))) fail('a scan’s header is not its position, axes and transform')
        scan = { points: header[0][0] * header[1][0], read: 0, m: header.slice(6, 10).flatMap((r) => r.slice(0, 4)) }
        header = []
      }
      return
    }
    const f = line.split(/\s+/)
    const x = Number(f[0])
    const y = Number(f[1])
    const z = Number(f[2])
    if (f.length < 3 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) fail('a point is not x y z')
    if (x !== 0 || y !== 0 || z !== 0) {
      const m = scan.m
      pos.push(x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14])
      if (ins) {
        const v = Number(f[3])
        if (f.length >= 4 && Number.isFinite(v)) ins.push1(v)
        else ins = null
      }
      if (col) {
        if (f.length >= 7) col.push(Number(f[4]), Number(f[5]), Number(f[6]))
        else col = null
      }
    }
    if (++scan.read === scan.points) {
      scan = null
      scans++
    }
  })
  if (scan !== null) throw new Error(`PTX file ends partway through scan ${scans + 1}: ${scan.read} of its ${scan.points} points are there`)
  if (header.length > 0) throw new Error(`PTX file ends partway through the header of scan ${scans + 1}`)
  const count = pos.n / 3
  return { positions: pos.done(), normals: null, colors: count && col ? colourBytes(col.done(), count, { bits: 8 }) : null, intensity: count && ins ? ins.done() : null, count, format: `ptx, ${scans} scan${scans === 1 ? '' : 's'}` }
}

// PCD (the Point Cloud Library's): a header of FIELDS, SIZE, TYPE, COUNT,
// WIDTH, HEIGHT, POINTS, ending with its DATA line, then the points as text
// (ascii), as packed little-endian records (binary), or LZF-compressed a field
// at a time (binary_compressed). A point of an organised cloud the camera got
// nothing back for is NaN: left out.
const PCD_TYPES = {
  F4: 'getFloat32', F8: 'getFloat64', I1: 'getInt8', I2: 'getInt16', I4: 'getInt32', U1: 'getUint8', U2: 'getUint16', U4: 'getUint32',
}

const isPcdHead = (head) => /^(\s*#[^\n]*\n)*\s*(VERSION|FIELDS)\s/.test(head.subarray(0, 4096).toString('latin1'))

function pcdHeaderOf(head) {
  const text = head.toString('latin1')
  const h = {}
  let at = 0
  for (;;) {
    const end = text.indexOf('\n', at)
    if (end < 0) throw new Error('PCD header has no DATA line')
    const line = text.slice(at, end).trim()
    at = end + 1
    if (!line || line.startsWith('#')) continue
    const [key, ...rest] = line.split(/\s+/)
    h[key.toUpperCase()] = rest
    if (key.toUpperCase() === 'DATA') break
  }
  const fields = h.FIELDS ?? []
  const n = fields.length
  const size = (h.SIZE ?? []).map(Number)
  const type = h.TYPE ?? []
  const count = h.COUNT ? h.COUNT.map(Number) : fields.map(() => 1)
  if (!n || size.length !== n || type.length !== n || count.length !== n) throw new Error('PCD header: FIELDS, SIZE, TYPE and COUNT do not match')
  // A field of no bytes would make points from nothing (AUDIT-2026-11-30 S11).
  if (![...size, ...count].every((v) => Number.isSafeInteger(v) && v >= 1 && v <= 1 << 16)) throw new Error('PCD header: a SIZE or COUNT is not a count')
  const width = Number(h.WIDTH?.[0] ?? 0)
  const height = Number(h.HEIGHT?.[0] ?? 1)
  const points = h.POINTS ? Number(h.POINTS[0]) : width * height
  if (!Number.isInteger(points) || points < 0) throw new Error('PCD header: POINTS is not a count')
  const layout = []
  let offset = 0
  let column = 0
  for (let i = 0; i < n; i++) {
    layout.push({ name: fields[i], size: size[i], type: type[i].toUpperCase(), count: count[i], offset, column })
    offset += size[i] * count[i]
    column += count[i]
  }
  return { layout, stride: offset, points, data: (h.DATA[0] ?? '').toLowerCase(), dataStart: at }
}

/** LZF, as PCL's binary_compressed writes it (liblzf's format). */
export function lzfDecompress(input, outLength) {
  const out = Buffer.alloc(outLength)
  let ip = 0
  let op = 0
  const bad = () => new Error('PCD file: its compressed points do not decompress')
  while (ip < input.length) {
    let ctrl = input[ip++]
    if (ctrl < 32) {
      ctrl++
      if (op + ctrl > outLength || ip + ctrl > input.length) throw bad()
      input.copy(out, op, ip, ip + ctrl)
      op += ctrl
      ip += ctrl
    } else {
      let len = ctrl >> 5
      let ref = op - ((ctrl & 0x1f) << 8) - 1
      if (len === 7) len += input[ip++]
      ref -= input[ip++]
      len += 2
      if (ref < 0 || op + len > outLength || ip > input.length) throw bad()
      for (let k = 0; k < len; k++) out[op++] = out[ref++]
    }
  }
  if (op !== outLength) throw bad()
  return out
}

function readPcd(src, head) {
  const { layout, stride, points: n, data, dataStart } = pcdHeaderOf(head)
  const field = (name) => layout.find((f) => f.name === name)
  const xyz = ['x', 'y', 'z'].map(field)
  if (xyz.some((f) => !f)) throw new Error('PCD points have no x, y, z')
  const nf = ['normal_x', 'normal_y', 'normal_z'].map(field)
  const withNormals = nf.every(Boolean)
  const want = withNormals ? [...xyz, ...nf] : xyz
  // Colour packed in one 4-byte field (0x00RRGGBB, written as a float's or an integer's bits); intensity a number.
  const rgbField = [field('rgb'), field('rgba')].find((f) => f && f.size === 4) ?? null
  const inField = field('intensity') ?? null
  if (inField && !PCD_TYPES[`${inField.type}${inField.size}`]) throw new Error(`PCD field intensity is ${inField.type}${inField.size}: not a type this reads`)
  // Room made for what the file can hold, not for what its header says (AUDIT-2026-11-30 S11): a 103-byte file asked
  // for 480 MB. A point as text is three numbers at least, a space or a line's end after each but the last; as binary
  // its record; compressed, liblzf gives at most 264 bytes for 3 of its own. A file cut short still fails below,
  // saying where.
  const left = Math.max(0, src.size - dataStart)
  const fits = data === 'ascii' ? Math.ceil((left + 1) / 6) : data === 'binary' ? Math.floor(left / stride) : Math.ceil((88 * left + 64) / stride)
  const pos = new Floats(Math.min(n, fits))
  const nrm = withNormals ? new Floats(Math.min(n, fits)) : null
  const rgb = rgbField ? new Uint8Array(Math.min(n, fits) * 3) : null
  const ins = inField ? new Floats(Math.min(n, fits), Float32Array, 1) : null
  // put's last two: the colour's 32 bits, the intensity.
  const put = (x, y, z, a, b, c, bits, inten) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    const at = pos.n
    pos.push(x, y, z)
    if (nrm) nrm.push(a, b, c)
    if (rgb && at + 3 <= rgb.length) {
      rgb[at] = (bits >>> 16) & 255
      rgb[at + 1] = (bits >>> 8) & 255
      rgb[at + 2] = bits & 255
    }
    if (ins) ins.push1(inten)
  }
  const bitsOfFloat = new DataView(new ArrayBuffer(4))
  if (data === 'ascii') {
    const col = want.map((f) => f.column)
    const floatRgb = rgbField?.type === 'F'
    let i = 0
    if (n > 0) {
      eachLine(src, dataStart, (line) => {
        const t = line.trim()
        if (!t) return
        const f = t.split(/\s+/)
        const v = col.map((c) => Number(f[c]))
        let bits = 0
        if (rgbField) {
          const r = Number(f[rgbField.column])
          if (floatRgb) {
            bitsOfFloat.setFloat32(0, r)
            bits = bitsOfFloat.getUint32(0)
          } else bits = r >>> 0
        }
        put(v[0], v[1], v[2], v[3], v[4], v[5], bits, inField ? Number(f[inField.column]) : 0)
        return ++i < n
      })
    }
    if (i < n) throw new Error(`PCD file ends after ${i} of its ${n} points`)
  } else if (data === 'binary' || data === 'binary_compressed') {
    for (const f of want) {
      if (!PCD_TYPES[`${f.type}${f.size}`]) throw new Error(`PCD field ${f.name} is ${f.type}${f.size}: not a type this reads`)
    }
    const get = want.map((f) => PCD_TYPES[`${f.type}${f.size}`])
    const v = new Float64Array(6)
    const s = byteStream(src, dataStart)
    const getIn = inField ? PCD_TYPES[`${inField.type}${inField.size}`] : null
    if (data === 'binary') {
      const off = want.map((f) => f.offset)
      for (let i = 0; i < n; ) {
        if (!s.need(stride)) throw new Error(`PCD file ends after ${i} of its ${n} points`)
        const dv = s.view
        const m = Math.min(n - i, Math.floor((s.len - s.at) / stride))
        for (let k = 0, at = s.at; k < m; k++, i++, at += stride) {
          for (let a = 0; a < want.length; a++) v[a] = dv[get[a]](at + off[a], true)
          put(v[0], v[1], v[2], v[3], v[4], v[5], rgbField ? dv.getUint32(at + rgbField.offset, true) : 0, getIn ? dv[getIn](at + inField.offset, true) : 0)
        }
        s.at += m * stride
      }
    } else {
      // One block: its compressed and whole lengths, then the fields one after another, each for every point.
      if (!s.need(8)) throw new Error('PCD file ends before its compressed points')
      const packed = s.view.getUint32(s.at, true)
      const whole = s.view.getUint32(s.at + 4, true)
      s.at += 8
      if (whole !== stride * n) throw new Error('PCD file: its compressed points are not the size its header says')
      // More than LZF can make of what is there: refused before room is made for it (AUDIT-2026-11-30 S11).
      if (whole > 88 * packed + 64) throw new Error('PCD file: its compressed points do not decompress')
      if (!s.need(packed)) throw new Error('PCD file ends partway through its compressed points')
      const raw = lzfDecompress(s.buf.subarray(s.at, s.at + packed), whole)
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
      // Field f's values for all points start at its offset × n, each point's after the one before.
      const base = want.map((f) => f.offset * n)
      const step = want.map((f) => f.size * f.count)
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < want.length; a++) v[a] = dv[get[a]](base[a] + i * step[a], true)
        put(v[0], v[1], v[2], v[3], v[4], v[5], rgbField ? dv.getUint32(rgbField.offset * n + i * 4, true) : 0, getIn ? dv[getIn](inField.offset * n + i * inField.size * inField.count, true) : 0)
      }
    }
  } else throw new Error(`PCD DATA ${data || '(none)'}: not a format this reads (ascii, binary and binary_compressed are)`)
  const count = pos.n / 3
  return { positions: pos.done(), normals: usableNormals(nrm?.done() ?? null, count), colors: rgb && count ? rgb.slice(0, count * 3) : null, intensity: ins && count ? ins.done() : null, count, format: `pcd ${data}` }
}

/** Normals all zero (or missing) are no normals; nor are they where any is not a number. */
function usableNormals(normals, n) {
  if (!normals) return null
  for (let i = 0; i < n * 3; i++) if (!Number.isFinite(normals[i])) return null
  let ok = 0
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 1000))) {
    if (Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) > 0.5) ok++
  }
  return ok > 0 ? normals : null
}

/**
 * A point-cloud file's points (and normals, where it has them): PLY, PCD, PTX,
 * LAS, LAZ and E57 (las.js, laz.js, e57.js), or text (ASC, XYZ, PTS, TXT). Read a chunk at a time, so its size is bound
 * by the memory its points take, not by the longest Buffer or string.
 */
export function readPointCloud(file) {
  const src = sourceOf(file)
  let cloud
  try {
    const head = headOf(src)
    const ext = path.extname(file).toLowerCase()
    if (head.subarray(0, 3).toString('latin1') === 'ply') cloud = readPly(src, head)
    else if (isLasHead(head) || ext === '.las' || ext === '.laz') cloud = readLas(src, head)
    else if (isE57Head(head) || ext === '.e57') cloud = readE57(src, head)
    else if (ext === '.ptx') cloud = readPtx(src, head)
    else if (ext === '.pcd' || isPcdHead(head)) cloud = readPcd(src, head)
    else cloud = readText(src, head)
  } finally {
    src.close()
  }
  cloud = finiteOnly(cloud)
  if (cloud.count < 100) throw new Error(`${path.basename(file)} has only ${cloud.count} points: not a scan`)
  return cloud
}

/**
 * The points whose x, y and z are numbers, whatever the reader (AUDIT-2026-11-30 S11): one NaN or infinite point
 * made the box, and with it every neighbour search's grid, meaningless. The cloud itself when all are.
 */
export function finiteOnly(cloud) {
  const { positions: p, normals: q, colors: c, intensity: s, count: n } = cloud
  let bad = 0
  for (let i = 0; i < n; i++) if (!(Number.isFinite(p[3 * i]) && Number.isFinite(p[3 * i + 1]) && Number.isFinite(p[3 * i + 2]))) bad++
  if (!bad) return cloud
  const m = n - bad
  const P = new Float32Array(m * 3)
  const Q = q ? new Float32Array(m * 3) : null
  const C = c ? new Uint8Array(m * 3) : null
  const S = s ? new Float32Array(m) : null
  const more = SURENESS.filter(([name]) => cloud[name]).map(([name, Type]) => [name, new Type(m)])
  let j = 0
  for (let i = 0; i < n; i++) {
    if (!(Number.isFinite(p[3 * i]) && Number.isFinite(p[3 * i + 1]) && Number.isFinite(p[3 * i + 2]))) continue
    for (let a = 0; a < 3; a++) {
      P[3 * j + a] = p[3 * i + a]
      if (Q) Q[3 * j + a] = q[3 * i + a]
      if (C) C[3 * j + a] = c[3 * i + a]
    }
    if (S) S[j] = s[i]
    for (const [name, a] of more) a[j] = cloud[name][i]
    j++
  }
  return { ...cloud, positions: P, normals: Q, colors: C, intensity: S, ...Object.fromEntries(more), count: m }
}

// ---------------------------------------------------------------- geometry

function bounds(positions, n) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i * 3 + a]
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  }
  return { min, max, size: max.map((m, a) => m - min[a]) }
}

/** Typical spacing between neighbouring points on the surface. */
function spacingOf(b, n) {
  const [x, y, z] = b.size.map((s) => Math.max(s, 1e-6))
  const area = 2 * (x * y + y * z + z * x) // the box's skin: a rough upper bound on the surface
  return Math.sqrt(area / n)
}

/** Average the points (and normals) in each cell of a grid fine enough to keep ≤ maxPoints. */
export function thin(cloud, maxPoints) {
  const { positions, normals, colors, intensity, count: n } = cloud
  if (n <= maxPoints) return cloud
  const b = bounds(positions, n)
  let cell = spacingOf(b, maxPoints)
  for (;;) {
    const K = 2 ** 20
    const cells = new Map()
    for (let i = 0; i < n; i++) {
      const key = Math.floor((positions[i * 3] - b.min[0]) / cell) + Math.floor((positions[i * 3 + 1] - b.min[1]) / cell) * K + Math.floor((positions[i * 3 + 2] - b.min[2]) / cell) * K * K
      let c = cells.get(key)
      // x y z, normal, count, colour, intensity: summed.
      if (!c) cells.set(key, (c = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
      c[0] += positions[i * 3]
      c[1] += positions[i * 3 + 1]
      c[2] += positions[i * 3 + 2]
      if (normals) {
        c[3] += normals[i * 3]
        c[4] += normals[i * 3 + 1]
        c[5] += normals[i * 3 + 2]
      }
      c[6]++
      if (colors) {
        c[7] += colors[i * 3]
        c[8] += colors[i * 3 + 1]
        c[9] += colors[i * 3 + 2]
      }
      if (intensity) c[10] += intensity[i]
    }
    if (cells.size > maxPoints) {
      cell *= 1.25
      continue
    }
    const m = cells.size
    const p = new Float32Array(m * 3)
    const q = normals ? new Float32Array(m * 3) : null
    const rgb = colors ? new Uint8Array(m * 3) : null
    const s = intensity ? new Float32Array(m) : null
    let j = 0
    for (const c of cells.values()) {
      p[j * 3] = c[0] / c[6]
      p[j * 3 + 1] = c[1] / c[6]
      p[j * 3 + 2] = c[2] / c[6]
      if (q) {
        const l = Math.hypot(c[3], c[4], c[5]) || 1
        q[j * 3] = c[3] / l
        q[j * 3 + 1] = c[4] / l
        q[j * 3 + 2] = c[5] / l
      }
      if (rgb) for (let a = 0; a < 3; a++) rgb[j * 3 + a] = Math.round(c[7 + a] / c[6])
      if (s) s[j] = c[10] / c[6]
      j++
    }
    return { ...cloud, positions: p, normals: q, colors: rgb, intensity: s, count: m, thinnedFrom: n }
  }
}

/**
 * The box the grid of a neighbour search is sized by: each axis's extent, but no wider than where the bulk of the
 * points lie (from the 0.5th to the 99.5th percentile of a sample, and a tenth of that again each side). One stray
 * point far off made the cells so large that all the rest fell in a few, and the search went as the square of the
 * points (20,000 points: 57 ms became 2 s) (AUDIT-2026-11-30 S11). A cloud with no strays keeps its whole box.
 */
export function bulkBounds(positions, n) {
  const whole = bounds(positions, n)
  const step = Math.max(1, Math.floor(n / 20000))
  const min = [...whole.min]
  const max = [...whole.max]
  for (let a = 0; a < 3; a++) {
    const v = []
    for (let i = 0; i < n; i += step) if (Number.isFinite(positions[i * 3 + a])) v.push(positions[i * 3 + a])
    if (v.length < 20) continue
    v.sort((x, y) => x - y)
    const lo = v[Math.floor(v.length * 0.005)]
    const hi = v[Math.ceil(v.length * 0.995) - 1]
    const margin = (hi - lo) * 0.1
    min[a] = Math.max(min[a], lo - margin)
    max[a] = Math.min(max[a], hi + margin)
  }
  return { min, max, size: max.map((m, a) => Math.max(0, m - min[a])) }
}

/**
 * The k nearest neighbours of every point, or of every step-th, through a uniform grid. Returns Int32Array(n*k), -1
 * where fewer (and for the points between).
 */
export function nearest(positions, n, k, step = 1) {
  const b = bulkBounds(positions, n)
  const cell = spacingOf(b, n) * 2
  const dims = b.size.map((s) => Math.max(1, Math.floor(s / cell) + 1))
  // A point outside the bulk (or not a number) goes in the cell at the grid's edge nearest it.
  const cellAt = (v, a) => {
    const c = Math.floor((v - b.min[a]) / cell)
    return c > 0 ? Math.min(dims[a] - 1, c) : 0
  }
  // The cells that hold points, numbered as they are met, found through a hashed table: twice as many places as points.
  let size = 1024
  while (size < n * 2) size *= 2
  const table = new Int32Array(size).fill(-1)
  const keys = new Float64Array(n)
  const placeOf = (kk) => {
    let s = (Math.imul(kk | 0, 0x9e3779b1) ^ Math.imul((kk / 4294967296) | 0, 0x85ebca6b)) >>> 0
    s = (s ^ (s >>> 15)) & (size - 1)
    while (table[s] >= 0 && keys[table[s]] !== kk) s = (s + 1) & (size - 1)
    return s
  }
  let cells = 0
  const cellOf = new Int32Array(n)
  const len = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const kk = cellAt(positions[i * 3], 0) + cellAt(positions[i * 3 + 1], 1) * dims[0] + cellAt(positions[i * 3 + 2], 2) * dims[0] * dims[1]
    const s = placeOf(kk)
    if (table[s] < 0) {
      keys[cells] = kk
      table[s] = cells++
    }
    cellOf[i] = table[s]
    len[table[s]]++
  }
  // Points sorted by cell: each cell a [start, start + len) range.
  const start = new Int32Array(cells + 1)
  for (let c = 0; c < cells; c++) start[c + 1] = start[c] + len[c]
  const fill = start.slice(0, cells)
  const order = new Int32Array(n)
  for (let i = 0; i < n; i++) order[fill[cellOf[i]]++] = i
  const out = new Int32Array(n * k).fill(-1)
  const bestD = new Float64Array(k)
  const bestI = new Int32Array(k)
  /** The cells round one, itself among them, that hold points: 3×3×3 (r 1) or 5×5×5 (r 2), looked up once for all its points. */
  const round = [null, { of: -1, count: 0, at: new Int32Array(27) }, { of: -1, count: 0, at: new Int32Array(125) }]
  const cellsRound = (c, r) => {
    const o = round[r]
    if (o.of === c) return o
    o.of = c
    o.count = 0
    const kk = keys[c]
    const cx = kk % dims[0]
    const cy = Math.floor(kk / dims[0]) % dims[1]
    const cz = Math.floor(kk / (dims[0] * dims[1]))
    for (let dz = -r; dz <= r; dz++) {
      if (cz + dz < 0 || cz + dz >= dims[2]) continue
      for (let dy = -r; dy <= r; dy++) {
        if (cy + dy < 0 || cy + dy >= dims[1]) continue
        for (let dx = -r; dx <= r; dx++) {
          if (cx + dx < 0 || cx + dx >= dims[0]) continue
          const q = table[placeOf(cx + dx + (cy + dy) * dims[0] + (cz + dz) * dims[0] * dims[1])]
          if (q >= 0) o.at[o.count++] = q
        }
      }
    }
    return o
  }
  // Cell by cell, not in the cloud's own order: the points read round one are those just read.
  for (let u = 0; u < n; u++) {
    const i = order[u]
    if (step > 1 && i % step) continue
    const px = positions[i * 3]
    const py = positions[i * 3 + 1]
    const pz = positions[i * 3 + 2]
    let found = 0
    // 3×3×3 cells first; widen to 5×5×5 where that holds too few.
    for (let r = 1; r <= 2 && found < k; r++) {
      found = 0
      bestD.fill(Infinity)
      const near = cellsRound(cellOf[i], r)
      for (let a = 0; a < near.count; a++) {
        const en = start[near.at[a] + 1]
        for (let t = start[near.at[a]]; t < en; t++) {
          const j = order[t]
          if (j === i) continue
          const dx = positions[j * 3] - px
          const dy = positions[j * 3 + 1] - py
          const dz = positions[j * 3 + 2] - pz
          const d = dx * dx + dy * dy + dz * dz
          if (d >= bestD[k - 1]) continue
          // Insert into the sorted top-k.
          let p = k - 1
          while (p > 0 && bestD[p - 1] > d) {
            bestD[p] = bestD[p - 1]
            bestI[p] = bestI[p - 1]
            p--
          }
          bestD[p] = d
          bestI[p] = j
          if (found < k) found++
        }
      }
    }
    for (let a = 0; a < found; a++) out[i * k + a] = bestI[a]
  }
  return out
}

/** The eigenvector of the smallest eigenvalue of a symmetric 3×3 (Jacobi). */
export function smallestEigenvector(c) {
  const a = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]]
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 12; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-14) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const cs = 1 / Math.sqrt(t * t + 1)
      const sn = t * cs
      for (let r = 0; r < 3; r++) {
        const arp = a[r][p]
        const arq = a[r][q]
        a[r][p] = cs * arp - sn * arq
        a[r][q] = sn * arp + cs * arq
      }
      for (let r = 0; r < 3; r++) {
        const apr = a[p][r]
        const aqr = a[q][r]
        a[p][r] = cs * apr - sn * aqr
        a[q][r] = sn * apr + cs * aqr
      }
      for (let r = 0; r < 3; r++) {
        const vrp = v[r][p]
        const vrq = v[r][q]
        v[r][p] = cs * vrp - sn * vrq
        v[r][q] = sn * vrp + cs * vrq
      }
    }
  }
  const m = [0, 1, 2].reduce((best, i) => (a[i][i] < a[best][best] ? i : best), 0)
  return [v[0][m], v[1][m], v[2][m]]
}

/**
 * Normals for a cloud without: the direction of least spread among each
 * point's k nearest neighbours — the normal of the plane fitted there. The
 * sign is left as it falls: the triangles made from them lie in that plane
 * either way, and the wrap reads only their distance.
 */
export function estimateNormals(positions, n, { k = 16 } = {}) {
  const nb = nearest(positions, n, k)
  const normals = new Float32Array(n * 3)
  const cov = new Float64Array(6)
  for (let i = 0; i < n; i++) {
    let cnt = 1
    let mx = positions[i * 3]
    let my = positions[i * 3 + 1]
    let mz = positions[i * 3 + 2]
    for (let a = 0; a < k; a++) {
      const j = nb[i * k + a]
      if (j < 0) break
      mx += positions[j * 3]
      my += positions[j * 3 + 1]
      mz += positions[j * 3 + 2]
      cnt++
    }
    mx /= cnt
    my /= cnt
    mz /= cnt
    cov.fill(0)
    for (let a = -1; a < k; a++) {
      const j = a < 0 ? i : nb[i * k + a]
      if (j < 0) break
      const dx = positions[j * 3] - mx
      const dy = positions[j * 3 + 1] - my
      const dz = positions[j * 3 + 2] - mz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    const e = cnt >= 3 ? smallestEigenvector(cov) : [0, 0, 1]
    const l = Math.hypot(e[0], e[1], e[2]) || 1
    normals[i * 3] = e[0] / l
    normals[i * 3 + 1] = e[1] / l
    normals[i * 3 + 2] = e[2] / l
  }
  return normals
}

/**
 * Estimated normals turned to face one way, outward (Hoppe et al., "Surface reconstruction from unorganized points",
 * 1992): a plane's normal has no side of its own, so each is turned to agree with its neighbours, spreading from the
 * topmost point (whose outward normal faces up) along the neighbours whose planes agree best first — a tree across the
 * points' k nearest that crosses a sharp edge last. Each piece of the cloud the neighbours do not join starts again
 * from its own topmost point. In place; returns the normals.
 */
export function orientNormals(positions, normals, n, { k = 12 } = {}) {
  const nb = nearest(positions, n, k)
  const seen = new Uint8Array(n)
  // A binary heap of [cost, point, from], least cost first: cost 1 − |n_from · n_point|.
  const heap = []
  const pushH = (c, i, f) => {
    heap.push([c, i, f])
    let j = heap.length - 1
    while (j > 0) {
      const p = (j - 1) >> 1
      if (heap[p][0] <= heap[j][0]) break
      ;[heap[p], heap[j]] = [heap[j], heap[p]]
      j = p
    }
  }
  const popH = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      let j = 0
      for (;;) {
        const l = 2 * j + 1
        const r = l + 1
        let m = j
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === j) break
        ;[heap[m], heap[j]] = [heap[j], heap[m]]
        j = m
      }
    }
    return top
  }
  const dot = (i, j) => normals[3 * i] * normals[3 * j] + normals[3 * i + 1] * normals[3 * j + 1] + normals[3 * i + 2] * normals[3 * j + 2]
  // The points by height, highest first: each new piece starts from its topmost point not yet reached.
  const order = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => positions[3 * b + 2] - positions[3 * a + 2])
  for (const seed of order) {
    if (seen[seed]) continue
    if (normals[3 * seed + 2] < 0) for (let c = 0; c < 3; c++) normals[3 * seed + c] *= -1
    seen[seed] = 1
    for (let a = 0; a < k; a++) {
      const j = nb[seed * k + a]
      if (j >= 0 && !seen[j]) pushH(1 - Math.abs(dot(seed, j)), j, seed)
    }
    while (heap.length) {
      const [, i, from] = popH()
      if (seen[i]) continue
      seen[i] = 1
      if (dot(i, from) < 0) for (let c = 0; c < 3; c++) normals[3 * i + c] *= -1
      for (let a = 0; a < k; a++) {
        const j = nb[i * k + a]
        if (j >= 0 && !seen[j]) pushH(1 - Math.abs(dot(i, j)), j, i)
      }
    }
  }
  return normals
}

/** The median distance from a point to its nearest neighbour (a sample of points). */
export function medianSpacing(positions, n) {
  const step = Math.max(1, Math.floor(n / 20000))
  const nb = nearest(positions, n, 1, step)
  const d = []
  for (let i = 0; i < n; i += step) {
    const j = nb[i]
    if (j >= 0) d.push(Math.hypot(positions[j * 3] - positions[i * 3], positions[j * 3 + 1] - positions[i * 3 + 1], positions[j * 3 + 2] - positions[i * 3 + 2]))
  }
  d.sort((a, b) => a - b)
  return d.length ? d[Math.floor(d.length / 2)] : 0
}

/** Per point: the distance to its k-th nearest neighbour, at least the median spacing (med, where the caller has it). */
export function localRadii(positions, n, k, med = medianSpacing(positions, n)) {
  const nb = nearest(positions, n, k)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let far = 0
    for (let a = k - 1; a >= 0; a--) {
      const j = nb[i * k + a]
      if (j < 0) continue
      far = Math.hypot(positions[j * 3] - positions[i * 3], positions[j * 3 + 1] - positions[i * 3 + 1], positions[j * 3 + 2] - positions[i * 3 + 2])
      break
    }
    out[i] = Math.max(med * 1.2, far)
  }
  return out
}

/** Which neighbour a point's splat reaches to, and its share of the surface goes by (closecloud.js). */
export const SPLAT_NEIGHBOURS = 6

/** Each point as an equilateral triangle in its tangent plane, circumradius r (a number, or one per point), as a binary STL. */
export function writeSplatStl(file, positions, normals, n, r) {
  const radiusOf = typeof r === 'number' ? () => r : (i) => r[i]
  const buf = Buffer.alloc(84 + n * 50)
  buf.write('Scan2CAD Local: point cloud as tangent triangles', 0, 'latin1')
  buf.writeUInt32LE(n, 80)
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2]
    const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2]
    // u, v: an orthonormal pair in the tangent plane.
    const ax = Math.abs(nx) < 0.9 ? 1 : 0
    const ay = ax ? 0 : 1
    let ux = ny * 0 - nz * ay, uy = nz * ax - nx * 0, uz = nx * ay - ny * ax
    const lu = Math.hypot(ux, uy, uz) || 1
    ux /= lu; uy /= lu; uz /= lu
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux
    const o = 84 + i * 50
    buf.writeFloatLE(nx, o); buf.writeFloatLE(ny, o + 4); buf.writeFloatLE(nz, o + 8)
    for (let t = 0; t < 3; t++) {
      const ri = radiusOf(i)
      const c = Math.cos((2 * Math.PI * t) / 3) * ri, sn = Math.sin((2 * Math.PI * t) / 3) * ri
      buf.writeFloatLE(px + c * ux + sn * vx, o + 12 + t * 12)
      buf.writeFloatLE(py + c * uy + sn * vy, o + 16 + t * 12)
      buf.writeFloatLE(pz + c * uz + sn * vz, o + 20 + t * 12)
    }
  }
  fs.writeFileSync(file, buf)
}

/**
 * A point-cloud file as an STL of tangent triangles, for Banana Scan to wrap.
 * Returns what the pipeline reports: points read and kept, where the normals
 * came from, the spacing, the triangles' size, the cloud's bounds.
 */
export function cloudToSplats(input, outFile, { maxPoints = 1_500_000, log = () => {} } = {}) {
  let cloud = readPointCloud(input)
  log(`Point cloud: ${cloud.count.toLocaleString('en')} points (${cloud.format})${cloud.normals ? ', with normals' : ', no normals'}`)
  cloud = thin(cloud, maxPoints)
  if (cloud.thinnedFrom) log(`Thinned to ${cloud.count.toLocaleString('en')} points`)
  let normalsFrom = 'file'
  if (!cloud.normals) {
    log('Estimating normals')
    // Turned to face out (orientNormals): the splats then face one way, and a cloud left open where it stood can be closed by them.
    cloud = { ...cloud, normals: orientNormals(cloud.positions, estimateNormals(cloud.positions, cloud.count), cloud.count) }
    normalsFrom = 'estimated'
  }
  const spacing = medianSpacing(cloud.positions, cloud.count)
  // Each triangle as wide as the distance to its sixth-nearest neighbour, so it
  // reaches its neighbours' triangles wherever the points lie: a cloud taken
  // from a simplified mesh is dense at curves and millimetres apart on flats,
  // and one size for all leaves the flats full of holes the wrap falls through.
  const radii = localRadii(cloud.positions, cloud.count, SPLAT_NEIGHBOURS, spacing)
  writeSplatStl(outFile, cloud.positions, cloud.normals, cloud.count, radii)
  // The points themselves too, with their spacing and reach: closecloud.js closes them here when the engine's wrap cannot.
  return { file: outFile, points: cloud.count, read: cloud.thinnedFrom ?? cloud.count, normals: normalsFrom, spacing, bounds: bounds(cloud.positions, cloud.count), data: { positions: cloud.positions, normals: cloud.normals, count: cloud.count, spacing, radii } }
}
