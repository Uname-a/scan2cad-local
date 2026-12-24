// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's files (CLEANUP.md K22, K62): the cloud as PLY (clean.js), XYZ,
// ASC, PTS, PCD, E57, OBJ or LAS; the mesh as STL (the engine writes it) or
// 3MF, OBJ, PLY, GLB, glTF and FBX, made here from its STL with its corners
// joined; the markers as Shining's P3 or Revo Scan's .mkf. Each
// written beside the file whole or not at all.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { stlCorners } from '../verify.js'
import { writeE57 } from './e57write.js'
import { MADE_UP_RGB, SCANNED_RGB, madeUpVertices, nearestColours } from './madeup.js'
import { writeMarkerFile, writeP3 } from './markerfile.js'
import { write3mf } from './threemf.js'

/** The cloud formats a cleanup writes, and the mesh formats. */
export const CLOUD_FORMATS = ['ply', 'xyz', 'asc', 'pts', 'pcd', 'e57', 'obj', 'las']
export const MESH_FORMATS = ['stl', '3mf', 'obj', 'ply', 'glb', 'gltf', 'fbx']
/** The mesh formats that carry a texture (CLEANUP.md K63): all but the STL. */
export const TEXTURED_FORMATS = ['3mf', 'obj', 'ply', 'glb', 'gltf', 'fbx']
/** The markers' formats, written beside the cloud (CLEANUP.md K62): Shining's P3, Revo Scan's .mkf. */
export const MARKER_FORMATS = ['p3', 'mkf']

/** fn(fd) writing to a name beside file, then renamed over it. */
function writeBeside(file, fn) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`)
  const fd = fs.openSync(tmp, 'w')
  try {
    fn(fd)
    fs.closeSync(fd)
    fs.renameSync(tmp, file)
  } catch (err) {
    try {
      fs.closeSync(fd)
    } catch {
      /* closed */
    }
    fs.rmSync(tmp, { force: true })
    throw err
  }
}

/** Text lines written a block at a time, after a first line where given. */
function writeLines(file, count, line, first = null) {
  writeBeside(file, (fd) => {
    if (first !== null) fs.writeSync(fd, `${first}\n`)
    const per = 200_000
    for (let at = 0; at < count; at += per) {
      const parts = []
      for (let i = at; i < Math.min(count, at + per); i++) parts.push(line(i))
      fs.writeSync(fd, `${parts.join('\n')}\n`)
    }
  })
}

const f6 = (v) => (Math.round(v * 1e6) / 1e6).toString()

/**
 * The cloud as a text or PCD file: xyz and asc (x y z, then r g b where it has colour), pts (its count, then x y z
 * intensity r g b, as long-range scanners write it), pcd (binary: x y z, and rgb packed where it has colour).
 */
export function writeCloudAs(file, c, format) {
  const P = c.positions
  const C = c.colors
  if (format === 'xyz' || format === 'asc') {
    writeLines(file, c.count, (i) => `${f6(P[3 * i])} ${f6(P[3 * i + 1])} ${f6(P[3 * i + 2])}${C ? ` ${C[3 * i]} ${C[3 * i + 1]} ${C[3 * i + 2]}` : ''}`)
    return
  }
  if (format === 'obj') {
    // OBJ, as Revo Scan writes a cloud (CLEANUP.md K55): its vertices only, the colour after each as 0–1.
    const c3 = (x) => (x / 255).toFixed(3)
    writeLines(file, c.count, (i) => `v ${f6(P[3 * i])} ${f6(P[3 * i + 1])} ${f6(P[3 * i + 2])}${C ? ` ${c3(C[3 * i])} ${c3(C[3 * i + 1])} ${c3(C[3 * i + 2])}` : ''}`, '# Scan2CAD Local: cleaned scan, mm, points only')
    return
  }
  if (format === 'pts') {
    // PTS: intensity before the colour; 0 where there is none.
    const I = c.intensity
    writeLines(file, c.count, (i) => `${f6(P[3 * i])} ${f6(P[3 * i + 1])} ${f6(P[3 * i + 2])} ${I ? f6(I[i]) : 0}${C ? ` ${C[3 * i]} ${C[3 * i + 1]} ${C[3 * i + 2]}` : ''}`, String(c.count))
    return
  }
  if (format === 'pcd') {
    const fields = C ? 'x y z rgb' : 'x y z'
    const head = `# .PCD v0.7 - Scan2CAD Local, cleaned scan, mm\nVERSION 0.7\nFIELDS ${fields}\nSIZE 4 4 4${C ? ' 4' : ''}\nTYPE F F F${C ? ' U' : ''}\nCOUNT 1 1 1${C ? ' 1' : ''}\nWIDTH ${c.count}\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS ${c.count}\nDATA binary\n`
    const stride = C ? 16 : 12
    writeBeside(file, (fd) => {
      fs.writeSync(fd, head)
      const per = 1_000_000
      const buf = Buffer.alloc(Math.min(per, Math.max(1, c.count)) * stride)
      for (let at = 0; at < c.count; at += per) {
        const m = Math.min(per, c.count - at)
        for (let j = 0; j < m; j++) {
          const i = at + j
          const o = j * stride
          buf.writeFloatLE(P[3 * i], o)
          buf.writeFloatLE(P[3 * i + 1], o + 4)
          buf.writeFloatLE(P[3 * i + 2], o + 8)
          if (C) buf.writeUInt32LE(((C[3 * i] << 16) | (C[3 * i + 1] << 8) | C[3 * i + 2]) >>> 0, o + 12)
        }
        fs.writeSync(fd, buf, 0, m * stride)
      }
    })
    return
  }
  if (format === 'las') {
    writeLas(file, c)
    return
  }
  if (format === 'e57') {
    // E57 (CLEANUP.md K22): written beside and moved in place, as the others are.
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`)
    try {
      writeE57(tmp, c, { name: path.basename(file, '.e57') })
      fs.renameSync(tmp, file)
    } catch (err) {
      fs.rmSync(tmp, { force: true })
      throw err
    }
    return
  }
  throw new Error(`Not a cloud format this writes: ${format}`)
}

/** An STL's surface area, mm². */
export function stlArea(stlFile) {
  return stlMeasures(stlFile).area
}

/**
 * An STL's area (mm²), the volume it closes (mm³: the sum over its triangles of the cone each makes with the
 * origin, as its triangles face; only a closed mesh's means anything) and its box ({ min, max, size }, mm)
 * (CLEANUP.md K73).
 */
export function stlMeasures(stlFile) {
  const c = stlCorners(fs.readFileSync(stlFile))
  let area = 0
  let six = 0
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 8 < c.length; i += 9) {
    const u = [c[i + 3] - c[i], c[i + 4] - c[i + 1], c[i + 5] - c[i + 2]]
    const v = [c[i + 6] - c[i], c[i + 7] - c[i + 1], c[i + 8] - c[i + 2]]
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    // a · (b × c): six times the cone's volume, signed by the way the triangle faces.
    six += c[i] * (c[i + 4] * c[i + 8] - c[i + 5] * c[i + 7]) - c[i + 1] * (c[i + 3] * c[i + 8] - c[i + 5] * c[i + 6]) + c[i + 2] * (c[i + 3] * c[i + 7] - c[i + 4] * c[i + 6])
    for (let k = 0; k < 9; k++) {
      const a = k % 3
      if (c[i + k] < min[a]) min[a] = c[i + k]
      if (c[i + k] > max[a]) max[a] = c[i + k]
    }
  }
  if (!(c.length >= 9)) return { area: 0, volume: 0, box: { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] } }
  return { area, volume: six / 6, box: { min, max, size: max.map((v, a) => v - min[a]) } }
}

/** An STL's triangles with their corners joined: { positions (Float32Array), triangles (Uint32Array), count }. */
export function indexedMesh(stlFile) {
  const corners = stlCorners(fs.readFileSync(stlFile))
  const n = corners.length / 3
  const key = new Map()
  const pos = []
  const tri = new Uint32Array(n)
  const bits = new Float32Array(3)
  const u = new Uint32Array(bits.buffer)
  for (let i = 0; i < n; i++) {
    bits[0] = corners[3 * i]
    bits[1] = corners[3 * i + 1]
    bits[2] = corners[3 * i + 2]
    const k = `${u[0]},${u[1]},${u[2]}`
    let v = key.get(k)
    if (v === undefined) {
      v = pos.length / 3
      key.set(k, v)
      pos.push(bits[0], bits[1], bits[2])
    }
    tri[i] = v
  }
  return { positions: Float32Array.from(pos), triangles: tri, count: pos.length / 3 }
}

/**
 * An STL's triangles with their corners joined where both the place and the texture's u v are the same (CLEANUP.md
 * K63): uv a triangle's corners' u v, in the STL's order. { positions, triangles, count, uv (two a vertex), group (the
 * vertex's place's number: vertices split at a seam of the picture share one) }.
 */
export function texturedMesh(stlFile, uv) {
  const corners = stlCorners(fs.readFileSync(stlFile))
  const n = Math.floor(corners.length / 9) * 3
  if (uv.length !== 2 * n) throw new Error('The texture does not fit the mesh: its triangles have changed.')
  const key = new Map()
  const place = new Map()
  const pos = []
  const uvs = []
  const group = []
  const tri = new Uint32Array(n)
  const bits = new Float32Array(5)
  const u = new Uint32Array(bits.buffer)
  for (let i = 0; i < n; i++) {
    bits[0] = corners[3 * i]
    bits[1] = corners[3 * i + 1]
    bits[2] = corners[3 * i + 2]
    bits[3] = uv[2 * i]
    bits[4] = uv[2 * i + 1]
    const pk = `${u[0]},${u[1]},${u[2]}`
    const k = `${pk},${u[3]},${u[4]}`
    let v = key.get(k)
    if (v === undefined) {
      v = pos.length / 3
      key.set(k, v)
      pos.push(bits[0], bits[1], bits[2])
      uvs.push(bits[3], bits[4])
      let g = place.get(pk)
      if (g === undefined) place.set(pk, (g = place.size))
      group.push(g)
    }
    tri[i] = v
  }
  return { positions: Float32Array.from(pos), triangles: tri, count: pos.length / 3, uv: Float32Array.from(uvs), group: Int32Array.from(group) }
}

/** A textured mesh (texturedMesh) with its vertices one a place again, whatever the picture's seams: { positions, triangles }. */
function joinedByPlace({ positions, triangles, group }) {
  const places = group.reduce((a, g) => Math.max(a, g + 1), 0)
  const P = new Float32Array(3 * places)
  for (let i = 0; i < group.length; i++) for (let a = 0; a < 3; a++) P[3 * group[i] + a] = positions[3 * i + a]
  return { positions: P, triangles: triangles.map((v) => group[v]) }
}

/** Normals of vertices split at the texture's seams made one again: each the mean of its place's (so no seam shows in the shading). */
function joinedNormals(n, group) {
  const places = group.reduce((a, g) => Math.max(a, g + 1), 0)
  const sum = new Float64Array(3 * places)
  for (let i = 0; i < group.length; i++) for (let a = 0; a < 3; a++) sum[3 * group[i] + a] += n[3 * i + a]
  for (let i = 0; i < group.length; i++) {
    const g = group[i]
    const l = Math.hypot(sum[3 * g], sum[3 * g + 1], sum[3 * g + 2]) || 1
    for (let a = 0; a < 3; a++) n[3 * i + a] = sum[3 * g + a] / l
  }
  return n
}

/**
 * The mesh in an STL written as OBJ, PLY (binary), GLB or glTF (glTF 2.0, in metres by a scale on its node, each vertex
 * with its normal; a glTF's buffer in the file) or FBX (binary, in mm, its normals and colour a vertex). madeUp: a flag a triangle, in the STL's order (madeup.js): each vertex then coloured, amber where made up
 * rather than scanned, grey elsewhere (CLEANUP.md K48). colours: { cloud, reach }, the cleaned points with their
 * colours: each vertex then takes the nearest one's, made up still amber (K53). texture: { uv (a triangle's corners' u v,
 * in the STL's order, v up from the bottom), png (the picture's bytes), picture (its file's name, beside file) }
 * (texture.js, K63): OBJ then with its MTL naming the picture (written beside it: returned in extra), PLY naming it,
 * glTF, GLB and 3MF with it inside, FBX with it inside and named. A 3MF (threemf.js) has a triangle's colour, not a
 * vertex's: one made up is amber to its edges, the scanned beside it as they are; textured, it has the picture alone. Returns { vertices, triangles, extra: [files written
 * beside], where there are any }.
 */
export function writeMeshAs(stlFile, file, format, { madeUp = null, colours = null, texture = null } = {}) {
  const m = texture ? texturedMesh(stlFile, texture.uv) : indexedMesh(stlFile)
  const UV = texture ? m.uv : null
  const normalsOf = () => (UV ? joinedNormals(vertexNormals(m.positions, m.triangles, m.count), m.group) : vertexNormals(m.positions, m.triangles, m.count))
  const P = m.positions
  const T = m.triangles
  const faces = T.length / 3
  const flags = madeUp && madeUp.length === faces ? madeUpVertices(T, m.count, madeUp) : null
  const cols = colours ? nearestColours(P, m.count, colours.cloud, colours.reach) : null
  // Coloured where either is known; a vertex made up is amber, else its point's colour, else the scanned grey.
  const marked = flags || cols ? true : null
  const rgb = (i) => (flags?.[i] ? MADE_UP_RGB : cols ? [cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]] : SCANNED_RGB)
  if (format === '3mf') {
    const packed = (c) => (c[0] << 16) | (c[1] << 8) | c[2]
    const made = madeUp && madeUp.length === faces ? madeUp : null
    const colour = made || cols ? (f, v) => packed(made?.[f] ? MADE_UP_RGB : cols ? [cols[3 * v], cols[3 * v + 1], cols[3 * v + 2]] : SCANNED_RGB) : null
    const mesh = UV ? joinedByPlace(m) : { positions: P, triangles: T }
    let written = 0
    writeBeside(file, (fd) => {
      written = write3mf(fd, { ...mesh, colour, texture: UV ? { png: texture.png, uv: UV, corners: T } : null })
    })
    return { vertices: mesh.positions.length / 3, triangles: written }
  }
  if (format === 'obj') {
    // Textured: its MTL beside it, naming the picture (K63).
    const mtl = UV ? `${path.basename(file, path.extname(file))}.mtl` : null
    if (mtl) writeBeside(path.join(path.dirname(file), mtl), (fd) => fs.writeSync(fd, `# Scan2CAD Local: the cleaned scan's texture\nnewmtl texture\nKa 1 1 1\nKd 1 1 1\nKs 0 0 0\nillum 1\nmap_Kd ${texture.picture}\n`))
    writeBeside(file, (fd) => {
      fs.writeSync(fd, `# Scan2CAD Local: cleaned scan, mm\n${mtl ? `mtllib ${mtl}\n` : ''}`)
      const per = 200_000
      for (let at = 0; at < m.count; at += per) {
        const lines = []
        // Colour after the position, as 0–1 (the extension MeshLab, Blender and CloudCompare read).
        for (let i = at; i < Math.min(m.count, at + per); i++) lines.push(`v ${f6(P[3 * i])} ${f6(P[3 * i + 1])} ${f6(P[3 * i + 2])}${marked ? ` ${rgb(i).map((x) => (x / 255).toFixed(3)).join(' ')}` : ''}`)
        fs.writeSync(fd, `${lines.join('\n')}\n`)
      }
      if (UV) {
        for (let at = 0; at < m.count; at += per) {
          const lines = []
          for (let i = at; i < Math.min(m.count, at + per); i++) lines.push(`vt ${UV[2 * i].toFixed(6)} ${UV[2 * i + 1].toFixed(6)}`)
          fs.writeSync(fd, `${lines.join('\n')}\n`)
        }
        fs.writeSync(fd, 'usemtl texture\n')
      }
      for (let at = 0; at < faces; at += per) {
        const lines = []
        for (let f = at; f < Math.min(faces, at + per); f++) {
          const [a, b, c] = [T[3 * f] + 1, T[3 * f + 1] + 1, T[3 * f + 2] + 1]
          lines.push(UV ? `f ${a}/${a} ${b}/${b} ${c}/${c}` : `f ${a} ${b} ${c}`)
        }
        fs.writeSync(fd, `${lines.join('\n')}\n`)
      }
    })
    return { vertices: m.count, triangles: faces, ...(mtl ? { extra: [mtl] } : {}) }
  }
  if (format === 'ply') {
    // Textured (K63): its picture named, as MeshLab and Blender read it, and each vertex's s t.
    const head = `ply\nformat binary_little_endian 1.0\ncomment Scan2CAD Local: cleaned scan, mm${UV ? `\ncomment TextureFile ${texture.picture}` : ''}${marked ? `\ncomment ${cols ? 'the points\' colours, ' : ''}amber where made up rather than scanned` : ''}\nelement vertex ${m.count}\nproperty float x\nproperty float y\nproperty float z\n${marked ? 'property uchar red\nproperty uchar green\nproperty uchar blue\n' : ''}${UV ? 'property float s\nproperty float t\n' : ''}element face ${faces}\nproperty list uchar uint vertex_indices\nend_header\n`
    writeBeside(file, (fd) => {
      fs.writeSync(fd, head)
      if (marked || UV) {
        const stride = 12 + (marked ? 3 : 0) + (UV ? 8 : 0)
        const vb = Buffer.alloc(m.count * stride)
        for (let i = 0; i < m.count; i++) {
          let o = stride * i
          for (let a = 0; a < 3; a++, o += 4) vb.writeFloatLE(P[3 * i + a], o)
          if (marked) {
            const c = rgb(i)
            vb[o++] = c[0]
            vb[o++] = c[1]
            vb[o++] = c[2]
          }
          if (UV) {
            vb.writeFloatLE(UV[2 * i], o)
            vb.writeFloatLE(UV[2 * i + 1], o + 4)
          }
        }
        fs.writeSync(fd, vb)
      } else fs.writeSync(fd, Buffer.from(P.buffer, P.byteOffset, P.byteLength))
      const buf = Buffer.alloc(faces * 13)
      for (let f = 0; f < faces; f++) {
        buf[13 * f] = 3
        buf.writeUInt32LE(T[3 * f], 13 * f + 1)
        buf.writeUInt32LE(T[3 * f + 1], 13 * f + 5)
        buf.writeUInt32LE(T[3 * f + 2], 13 * f + 9)
      }
      fs.writeSync(fd, buf)
    })
    return { vertices: m.count, triangles: faces }
  }
  if (format === 'glb' || format === 'gltf') {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < m.count; i++) for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], P[3 * i + a])
      max[a] = Math.max(max[a], P[3 * i + a])
    }
    // COLOR_0 as floats, linear (glTF's colours are): the sRGB bytes turned back.
    const lin = (x) => {
      const s = x / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    // Not with a texture, which a viewer multiplies by COLOR_0 (K63).
    const col = marked && !UV ? new Float32Array(3 * m.count) : null
    if (col) for (let i = 0; i < m.count; i++) rgb(i).forEach((x, a) => (col[3 * i + a] = lin(x)))
    // Each vertex's normal (CLEANUP.md K62): what a viewer shades by, and what a cleanup reads back.
    const nrm = normalsOf()
    // The texture (K63): TEXCOORD_0, v counted down from the top as glTF counts it, and the picture in the buffer.
    const tc = UV ? Float32Array.from(UV, (x, i) => (i % 2 ? 1 - x : x)) : null
    const png = UV ? Buffer.from(texture.png.buffer, texture.png.byteOffset, texture.png.byteLength) : null
    // The binary parts in turn: positions, indices, normals, colours or UVs, the picture (each from a multiple of 4).
    const parts = [P, T, nrm, ...(col ? [col] : []), ...(tc ? [tc] : []), ...(png ? [Buffer.concat([png, Buffer.alloc((4 - (png.length % 4)) % 4)])] : [])]
    const offsets = []
    let at = 0
    for (const p of parts) {
      offsets.push(at)
      at += p.byteLength
    }
    const binLen = at
    const extraAccessor = col || tc ? { bufferView: 3, componentType: 5126, count: m.count, type: col ? 'VEC3' : 'VEC2' } : null
    const json = {
      asset: { version: '2.0', generator: 'Scan2CAD Local' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      // glTF is in metres, Y up: the millimetres scaled down by the node, and turned a quarter about x, so a scan
      // standing on z stands up in a viewer (CLEANUP.md K62).
      nodes: [{ mesh: 0, rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], scale: [0.001, 0.001, 0.001] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 2, ...(col ? { COLOR_0: 3 } : {}), ...(tc ? { TEXCOORD_0: 3 } : {}) }, indices: 1, ...(png ? { material: 0 } : {}) }] }],
      buffers: [{ byteLength: binLen, ...(format === 'gltf' ? { uri: DATA_MARK } : {}) }],
      bufferViews: parts.map((p, k) => (png && k === parts.length - 1 ? { buffer: 0, byteOffset: offsets[k], byteLength: png.length } : { buffer: 0, byteOffset: offsets[k], byteLength: p.byteLength, target: k === 1 ? 34963 : 34962 })),
      accessors: [
        { bufferView: 0, componentType: 5126, count: m.count, type: 'VEC3', min, max },
        { bufferView: 1, componentType: 5125, count: T.length, type: 'SCALAR' },
        { bufferView: 2, componentType: 5126, count: m.count, type: 'VEC3' },
        ...(extraAccessor ? [extraAccessor] : []),
      ],
      ...(png
        ? {
            materials: [{ name: 'texture', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true }],
            textures: [{ source: 0, sampler: 0 }],
            samplers: [{ magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071 }],
            images: [{ bufferView: parts.length - 1, mimeType: 'image/png', name: texture.picture }],
          }
        : {}),
    }
    const bytesOf = (p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)
    if (format === 'gltf') {
      // One file, its buffer in a data URI, written in pieces: base64 of 3 MB at a time, no string of it whole.
      const [before, after] = JSON.stringify(json).split(DATA_MARK)
      writeBeside(file, (fd) => {
        fs.writeSync(fd, `${before}data:application/octet-stream;base64,`)
        let carry = Buffer.alloc(0)
        for (const p of parts) {
          const b = Buffer.concat([carry, bytesOf(p)])
          const whole = b.length - (b.length % 3)
          for (let i = 0; i < whole; i += 3 << 20) fs.writeSync(fd, b.subarray(i, Math.min(whole, i + (3 << 20))).toString('base64'))
          carry = Buffer.from(b.subarray(whole))
        }
        if (carry.length) fs.writeSync(fd, carry.toString('base64'))
        fs.writeSync(fd, after)
      })
      return { vertices: m.count, triangles: faces }
    }
    let text = Buffer.from(JSON.stringify(json), 'utf8')
    const pad = (4 - (text.length % 4)) % 4
    text = Buffer.concat([text, Buffer.alloc(pad, 0x20)])
    const total = 12 + 8 + text.length + 8 + binLen
    writeBeside(file, (fd) => {
      const h = Buffer.alloc(12)
      h.writeUInt32LE(0x46546c67, 0)
      h.writeUInt32LE(2, 4)
      h.writeUInt32LE(total, 8)
      const jh = Buffer.alloc(8)
      jh.writeUInt32LE(text.length, 0)
      jh.writeUInt32LE(0x4e4f534a, 4)
      const bh = Buffer.alloc(8)
      bh.writeUInt32LE(binLen, 0)
      bh.writeUInt32LE(0x004e4942, 4)
      fs.writeSync(fd, h)
      fs.writeSync(fd, jh)
      fs.writeSync(fd, text)
      fs.writeSync(fd, bh)
      for (const p of parts) fs.writeSync(fd, bytesOf(p))
    })
    return { vertices: m.count, triangles: faces }
  }
  if (format === 'fbx') {
    const nrm = normalsOf()
    const col = marked ? new Float64Array(4 * m.count) : null
    if (col)
      for (let i = 0; i < m.count; i++) {
        const c = rgb(i)
        for (let a = 0; a < 3; a++) col[4 * i + a] = c[a] / 255
        col[4 * i + 3] = 1
      }
    const tex = UV ? { uv: Float64Array.from(UV), png: texture.png, picture: texture.picture } : null
    writeBeside(file, (fd) => fs.writeSync(fd, fbxBytes({ positions: P, triangles: T, normals: nrm, colours: col, texture: tex, name: path.basename(file, path.extname(file)) })))
    return { vertices: m.count, triangles: faces }
  }
  throw new Error(`Not a mesh format written here: ${format}`)
}

/** Where a glTF's data URI goes in its JSON, written in pieces after. */
const DATA_MARK = '@@scan2cad-data@@'

/** Each vertex's normal: the sum of its triangles' (by their area), made unit; straight up where it has none. */
export function vertexNormals(P, T, count) {
  const n = new Float32Array(3 * count)
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]]
    const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
    const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
    const x = u[1] * v[2] - u[2] * v[1]
    const y = u[2] * v[0] - u[0] * v[2]
    const z = u[0] * v[1] - u[1] * v[0]
    for (const k of [a, b, c]) {
      n[3 * k] += x
      n[3 * k + 1] += y
      n[3 * k + 2] += z
    }
  }
  for (let i = 0; i < count; i++) {
    const l = Math.hypot(n[3 * i], n[3 * i + 1], n[3 * i + 2])
    if (l > 0) for (let a = 0; a < 3; a++) n[3 * i + a] /= l
    else n[3 * i + 2] = 1
  }
  return n
}

// ---------------------------------------------------------------- FBX (CLEANUP.md K62)
//
// Binary FBX 7.4, as Autodesk's SDK and Blender read it: a tree of nodes, each
// its end's offset, its properties (typed: I int32, D double, L int64, S
// string, R bytes, C bool; arrays i and d, deflated), its children, and 13
// zero bytes after a node with children. Its FileId, CreationTime and footer
// are the fixed values Blender's exporter writes (io_scene_fbx/encode_bin.py):
// the SDK checks them against each other. One mesh, in mm (UnitScaleFactor
// 0.1: a unit is 0.1 cm), Z up, its normals and colour a vertex.

const FBX_VERSION = 7400
const FBX_HEAD = Buffer.concat([Buffer.from('Kaydara FBX Binary  ', 'latin1'), Buffer.from([0x00, 0x1a, 0x00])])
const FBX_FILE_ID = Buffer.from([0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1])
const FBX_FOOT_ID = Buffer.from([0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e])
const FBX_FOOT_MAGIC = Buffer.from([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b])
const FBX_TIME_ID = '1970-01-01 10:00:00:000'

/** A property's bytes: its type letter, then its value. */
const fbxProp = {
  I: (v) => {
    const b = Buffer.alloc(5)
    b.write('I', 0, 'latin1')
    b.writeInt32LE(v, 1)
    return b
  },
  D: (v) => {
    const b = Buffer.alloc(9)
    b.write('D', 0, 'latin1')
    b.writeDoubleLE(v, 1)
    return b
  },
  L: (v) => {
    const b = Buffer.alloc(9)
    b.write('L', 0, 'latin1')
    b.writeBigInt64LE(BigInt(v), 1)
    return b
  },
  C: (v) => Buffer.from([0x43, v ? 1 : 0]),
  S: (s) => {
    const t = Buffer.from(String(s), 'utf8')
    const b = Buffer.alloc(5)
    b.write('S', 0, 'latin1')
    b.writeUInt32LE(t.length, 1)
    return Buffer.concat([b, t])
  },
  R: (raw) => {
    const b = Buffer.alloc(5)
    b.write('R', 0, 'latin1')
    b.writeUInt32LE(raw.length, 1)
    return Buffer.concat([b, raw])
  },
  /** An array of int32 (i) or double (d), deflated. */
  array: (letter, typed) => {
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength)
    const z = zlib.deflateSync(raw)
    const b = Buffer.alloc(13)
    b.write(letter, 0, 'latin1')
    b.writeUInt32LE(typed.length, 1)
    b.writeUInt32LE(1, 5)
    b.writeUInt32LE(z.length, 9)
    return Buffer.concat([b, z])
  },
}
const I = fbxProp.I
const D = fbxProp.D
const L = fbxProp.L
const S = fbxProp.S
/** A node: its name, its properties' bytes, its children. */
const N = (name, props = [], children = []) => ({ name, props, children })
/** A Properties70 row: P: name, type, label, flags, value(s). */
const P70 = (name, type, label, flags, ...values) => N('P', [S(name), S(type), S(label), S(flags), ...values])
/** An object's name as FBX keeps it: name, then 0x00 0x01, then its class. */
const fbxName = (name, cls) => Buffer.concat([Buffer.from(name, 'utf8'), Buffer.from([0x00, 0x01]), Buffer.from(cls, 'latin1')])
/** A name as an S property: the same bytes as an R, its letter S. */
const SN = (name, cls) => {
  const b = fbxProp.R(fbxName(name, cls))
  b[0] = 0x53
  return b
}

/** A node's size in bytes, its children's and the 13 zero bytes after them included. */
function fbxSize(node) {
  const props = node.props.reduce((s, p) => s + p.length, 0)
  const kids = node.children.reduce((s, c) => s + fbxSize(c), 0)
  return 13 + Buffer.byteLength(node.name, 'latin1') + props + (node.children.length || !node.props.length ? kids + 13 : 0)
}

/** A node written at offset `at` into parts (each node's end offset is absolute). Returns where it ends. */
function fbxWrite(node, at, parts) {
  const end = at + fbxSize(node)
  const head = Buffer.alloc(13)
  head.writeUInt32LE(end, 0)
  head.writeUInt32LE(node.props.length, 4)
  head.writeUInt32LE(node.props.reduce((s, p) => s + p.length, 0), 8)
  head.writeUInt8(Buffer.byteLength(node.name, 'latin1'), 12)
  parts.push(head, Buffer.from(node.name, 'latin1'), ...node.props)
  let p = at + 13 + Buffer.byteLength(node.name, 'latin1') + node.props.reduce((s, q) => s + q.length, 0)
  for (const c of node.children) p = fbxWrite(c, p, parts)
  if (node.children.length || !node.props.length) {
    parts.push(Buffer.alloc(13))
    p += 13
  }
  return p
}

/**
 * A mesh as binary FBX bytes: { positions (mm), triangles, normals, colours (r g b a, 0–1) | null, texture: { uv (u v a
 * vertex, v up), png (the picture's bytes), picture (its name beside the FBX) } | null (CLEANUP.md K63), name }. The
 * picture goes inside (its Video's Content, as Blender and the SDK embed it) and is named, as Blender writes both.
 */
export function fbxBytes({ positions, triangles, normals, colours, texture = null, name = 'scan' }) {
  const now = new Date()
  const poly = new Int32Array(triangles.length)
  for (let i = 0; i < triangles.length; i++) poly[i] = i % 3 === 2 ? ~triangles[i] : triangles[i]
  const GEO = 1000001
  const MODEL = 1000002
  const MATERIAL = 1000003
  const TEXTURE = 1000004
  const VIDEO = 1000005
  const layer = (type) => N('LayerElement', [], [N('Type', [S(type)]), N('TypedIndex', [I(0)])])
  const pic = texture ? String(texture.picture) : ''
  // The texture's objects: a material, its diffuse picture, the picture's bytes.
  const textureObjects = texture
    ? [
        N('Material', [L(MATERIAL), SN('texture', 'Material'), S('')], [
          N('Version', [I(102)]),
          N('ShadingModel', [S('lambert')]),
          N('MultiLayer', [I(0)]),
          N('Properties70', [], [P70('DiffuseColor', 'Color', '', 'A', D(1), D(1), D(1)), P70('DiffuseFactor', 'Number', '', 'A', D(1))]),
        ]),
        N('Texture', [L(TEXTURE), SN('texture', 'Texture'), S('')], [
          N('Type', [S('TextureVideoClip')]),
          N('Version', [I(202)]),
          N('TextureName', [SN('texture', 'Texture')]),
          N('Properties70', [], [P70('UseMaterial', 'bool', '', '', I(1))]),
          N('Media', [SN('texture', 'Video')]),
          N('FileName', [S(pic)]),
          N('RelativeFilename', [S(pic)]),
          N('ModelUVTranslation', [D(0), D(0)]),
          N('ModelUVScaling', [D(1), D(1)]),
          N('Texture_Alpha_Source', [S('None')]),
          N('Cropping', [I(0), I(0), I(0), I(0)]),
        ]),
        N('Video', [L(VIDEO), SN('texture', 'Video'), S('Clip')], [
          N('Type', [S('Clip')]),
          N('Properties70', [], [P70('Path', 'KString', 'XRefUrl', '', S(pic))]),
          N('UseMipMap', [I(0)]),
          N('Filename', [S(pic)]),
          N('RelativeFilename', [S(pic)]),
          N('Content', [fbxProp.R(Buffer.from(texture.png.buffer, texture.png.byteOffset, texture.png.byteLength))]),
        ]),
      ]
    : []
  const tree = [
    N('FBXHeaderExtension', [], [
      N('FBXHeaderVersion', [I(1003)]),
      N('FBXVersion', [I(FBX_VERSION)]),
      N('EncryptionType', [I(0)]),
      N('CreationTimeStamp', [], [N('Version', [I(1000)]), ...[['Year', now.getFullYear()], ['Month', now.getMonth() + 1], ['Day', now.getDate()], ['Hour', now.getHours()], ['Minute', now.getMinutes()], ['Second', now.getSeconds()], ['Millisecond', 0]].map(([k, v]) => N(k, [I(v)]))]),
      N('Creator', [S('Scan2CAD Local')]),
    ]),
    N('FileId', [fbxProp.R(FBX_FILE_ID)]),
    N('CreationTime', [S(FBX_TIME_ID)]),
    N('Creator', [S('Scan2CAD Local')]),
    N('GlobalSettings', [], [
      N('Version', [I(1000)]),
      N('Properties70', [], [
        P70('UpAxis', 'int', 'Integer', '', I(2)),
        P70('UpAxisSign', 'int', 'Integer', '', I(1)),
        P70('FrontAxis', 'int', 'Integer', '', I(1)),
        P70('FrontAxisSign', 'int', 'Integer', '', I(-1)),
        P70('CoordAxis', 'int', 'Integer', '', I(0)),
        P70('CoordAxisSign', 'int', 'Integer', '', I(1)),
        P70('OriginalUpAxis', 'int', 'Integer', '', I(2)),
        P70('OriginalUpAxisSign', 'int', 'Integer', '', I(1)),
        // A unit is 0.1 cm: millimetres.
        P70('UnitScaleFactor', 'double', 'Number', '', D(0.1)),
        P70('OriginalUnitScaleFactor', 'double', 'Number', '', D(0.1)),
      ]),
    ]),
    N('Documents', [], [N('Count', [I(1)]), N('Document', [L(1000000), S(''), S('Scene')], [N('RootNode', [L(0)])])]),
    N('References'),
    N('Definitions', [], [
      N('Version', [I(100)]),
      N('Count', [I(texture ? 6 : 3)]),
      N('ObjectType', [S('GlobalSettings')], [N('Count', [I(1)])]),
      N('ObjectType', [S('Model')], [N('Count', [I(1)])]),
      N('ObjectType', [S('Geometry')], [N('Count', [I(1)])]),
      ...(texture ? ['Material', 'Texture', 'Video'].map((t) => N('ObjectType', [S(t)], [N('Count', [I(1)])])) : []),
    ]),
    N('Objects', [], [
      N('Geometry', [L(GEO), SN(name, 'Geometry'), S('Mesh')], [
        N('Vertices', [fbxProp.array('d', Float64Array.from(positions))]),
        N('PolygonVertexIndex', [fbxProp.array('i', poly)]),
        N('GeometryVersion', [I(124)]),
        N('LayerElementNormal', [I(0)], [
          N('Version', [I(101)]),
          N('Name', [S('')]),
          N('MappingInformationType', [S('ByVertice')]),
          N('ReferenceInformationType', [S('Direct')]),
          N('Normals', [fbxProp.array('d', Float64Array.from(normals))]),
        ]),
        ...(colours
          ? [
              N('LayerElementColor', [I(0)], [
                N('Version', [I(101)]),
                N('Name', [S('Col')]),
                N('MappingInformationType', [S('ByVertice')]),
                N('ReferenceInformationType', [S('Direct')]),
                N('Colors', [fbxProp.array('d', colours)]),
              ]),
            ]
          : []),
        ...(texture
          ? [
              // Each corner's u v by its vertex's, and the one material over the whole.
              N('LayerElementUV', [I(0)], [
                N('Version', [I(101)]),
                N('Name', [S('UVMap')]),
                N('MappingInformationType', [S('ByPolygonVertex')]),
                N('ReferenceInformationType', [S('IndexToDirect')]),
                N('UV', [fbxProp.array('d', texture.uv)]),
                N('UVIndex', [fbxProp.array('i', Int32Array.from(triangles))]),
              ]),
              N('LayerElementMaterial', [I(0)], [
                N('Version', [I(101)]),
                N('Name', [S('')]),
                N('MappingInformationType', [S('AllSame')]),
                N('ReferenceInformationType', [S('IndexToDirect')]),
                N('Materials', [fbxProp.array('i', Int32Array.of(0))]),
              ]),
            ]
          : []),
        N('Layer', [I(0)], [N('Version', [I(100)]), layer('LayerElementNormal'), ...(colours ? [layer('LayerElementColor')] : []), ...(texture ? [layer('LayerElementUV'), layer('LayerElementMaterial')] : [])]),
      ]),
      N('Model', [L(MODEL), SN(name, 'Model'), S('Mesh')], [N('Version', [I(232)]), N('Shading', [fbxProp.C(true)]), N('Culling', [S('CullingOff')])]),
      ...textureObjects,
    ]),
    N('Connections', [], [
      N('C', [S('OO'), L(GEO), L(MODEL)]),
      N('C', [S('OO'), L(MODEL), L(0)]),
      ...(texture ? [N('C', [S('OO'), L(MATERIAL), L(MODEL)]), N('C', [S('OP'), L(TEXTURE), L(MATERIAL), S('DiffuseColor')]), N('C', [S('OO'), L(VIDEO), L(TEXTURE)])] : []),
    ]),
  ]
  const parts = [FBX_HEAD, Buffer.alloc(4)]
  parts[1].writeUInt32LE(FBX_VERSION, 0)
  let at = FBX_HEAD.length + 4
  for (const node of tree) at = fbxWrite(node, at, parts)
  // The end: a zero node, the footer's id, four zeros, padding to 16 bytes (16 where none is needed), the version, 120
  // zeros, the footer's magic.
  parts.push(Buffer.alloc(13), FBX_FOOT_ID, Buffer.alloc(4))
  at += 13 + 16 + 4
  const pad = ((at + 15) & ~15) - at || 16
  const ver = Buffer.alloc(4)
  ver.writeUInt32LE(FBX_VERSION, 0)
  parts.push(Buffer.alloc(pad), ver, Buffer.alloc(120), FBX_FOOT_MAGIC)
  return Buffer.concat(parts)
}

// ---------------------------------------------------------------- LAS (CLEANUP.md K62)

/**
 * The cloud as LAS 1.2 (ASPRS's), in metres as its readers take it: point format 2 with colour (16 bits a channel) or
 * 0 without, x y z as whole numbers of a micrometre from an offset at the cloud's corner, intensity 0–65535.
 */
function writeLas(file, c) {
  const n = c.count
  const P = c.positions
  const C = c.colors
  const In = c.intensity
  const fmt = C ? 2 : 0
  const rec = C ? 26 : 20
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++)
    for (let a = 0; a < 3; a++) {
      const v = P[3 * i + a] / 1000
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  if (!n) {
    min.fill(0)
    max.fill(0)
  }
  const offset = min.map((v) => Math.floor(v * 1000) / 1000)
  // A micrometre a step, or ten where the cloud is over 2 km across.
  const span = Math.max(...max.map((v, a) => v - offset[a]))
  const scale = span < 2000 ? 1e-6 : 1e-5
  let topI = 0
  if (In) for (let i = 0; i < n; i++) if (In[i] > topI) topI = In[i]
  const iScale = topI > 0 && topI <= 1 ? 65535 : 1
  const h = Buffer.alloc(227)
  h.write('LASF', 0, 'latin1')
  h.writeUInt8(1, 24)
  h.writeUInt8(2, 25)
  h.write('Scan2CAD Local', 26, 'latin1')
  h.write('Scan2CAD Local', 58, 'latin1')
  const now = new Date()
  h.writeUInt16LE(Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000), 90)
  h.writeUInt16LE(now.getFullYear(), 92)
  h.writeUInt16LE(227, 94)
  h.writeUInt32LE(227, 96)
  h.writeUInt32LE(0, 100)
  h.writeUInt8(fmt, 104)
  h.writeUInt16LE(rec, 105)
  h.writeUInt32LE(n, 107)
  h.writeUInt32LE(n, 111)
  for (let a = 0; a < 3; a++) {
    h.writeDoubleLE(scale, 131 + 8 * a)
    h.writeDoubleLE(offset[a], 155 + 8 * a)
    h.writeDoubleLE(max[a], 179 + 16 * a)
    h.writeDoubleLE(min[a], 187 + 16 * a)
  }
  writeBeside(file, (fd) => {
    fs.writeSync(fd, h)
    const per = 1_000_000
    const buf = Buffer.alloc(Math.min(per, Math.max(1, n)) * rec)
    for (let at = 0; at < n; at += per) {
      const m = Math.min(per, n - at)
      buf.fill(0)
      for (let j = 0; j < m; j++) {
        const i = at + j
        const o = j * rec
        for (let a = 0; a < 3; a++) buf.writeInt32LE(Math.round((P[3 * i + a] / 1000 - offset[a]) / scale), o + 4 * a)
        if (In) buf.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(In[i] * iScale))), o + 12)
        // Return 1 of 1.
        buf.writeUInt8(0b00001001, o + 14)
        if (C) for (let a = 0; a < 3; a++) buf.writeUInt16LE(C[3 * i + a] * 257, o + 20 + 2 * a)
      }
      fs.writeSync(fd, buf, 0, m * rec)
    }
  })
}

// ---------------------------------------------------------------- markers (CLEANUP.md K62)

/**
 * Markers written as Shining's P3 or Revo Scan's .mkf (markerfile.js), beside the cloud: [{ centre, normal }] in the
 * cleaned scan's frame. Returns how many.
 */
export function writeMarkersAs(file, markers, format) {
  if (format === 'p3') writeBeside(file, (fd) => fs.writeSync(fd, writeP3(markers)))
  else if (format === 'mkf') writeBeside(file, (fd) => fs.writeSync(fd, writeMarkerFile(markers)))
  else throw new Error(`Not a marker format written here: ${format}`)
  return markers.length
}
