// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleanup's files (CLEANUP.md K22): the cloud as PLY (clean.js), XYZ, ASC,
// PTS or PCD, and the mesh as STL or 3MF (the engine writes those) or OBJ,
// PLY and GLB, made here from its STL with its corners joined. Each written
// beside the file whole or not at all.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { stlCorners } from '../verify.js'
import { writeE57 } from './e57write.js'
import { MADE_UP_RGB, SCANNED_RGB, madeUpVertices, nearestColours } from './madeup.js'

/** The cloud formats a cleanup writes, and the mesh formats. */
export const CLOUD_FORMATS = ['ply', 'xyz', 'asc', 'pts', 'pcd', 'e57', 'obj']
export const MESH_FORMATS = ['stl', '3mf', 'obj', 'ply', 'glb']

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
 * The mesh in an STL written as OBJ, PLY (binary) or GLB (binary glTF 2.0, millimetres as the file's metres say
 * nothing). madeUp: a flag a triangle, in the STL's order (madeup.js): each vertex then coloured, amber where made up
 * rather than scanned, grey elsewhere (CLEANUP.md K48). colours: { cloud, reach }, the cleaned points with their
 * colours: each vertex then takes the nearest one's, made up still amber (K53).
 */
export function writeMeshAs(stlFile, file, format, { madeUp = null, colours = null } = {}) {
  const m = indexedMesh(stlFile)
  const P = m.positions
  const T = m.triangles
  const faces = T.length / 3
  const flags = madeUp && madeUp.length === faces ? madeUpVertices(T, m.count, madeUp) : null
  const cols = colours ? nearestColours(P, m.count, colours.cloud, colours.reach) : null
  // Coloured where either is known; a vertex made up is amber, else its point's colour, else the scanned grey.
  const marked = flags || cols ? true : null
  const rgb = (i) => (flags?.[i] ? MADE_UP_RGB : cols ? [cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]] : SCANNED_RGB)
  if (format === 'obj') {
    writeBeside(file, (fd) => {
      fs.writeSync(fd, '# Scan2CAD Local: cleaned scan, mm\n')
      const per = 200_000
      for (let at = 0; at < m.count; at += per) {
        const lines = []
        // Colour after the position, as 0–1 (the extension MeshLab, Blender and CloudCompare read).
        for (let i = at; i < Math.min(m.count, at + per); i++) lines.push(`v ${f6(P[3 * i])} ${f6(P[3 * i + 1])} ${f6(P[3 * i + 2])}${marked ? ` ${rgb(i).map((x) => (x / 255).toFixed(3)).join(' ')}` : ''}`)
        fs.writeSync(fd, `${lines.join('\n')}\n`)
      }
      for (let at = 0; at < faces; at += per) {
        const lines = []
        for (let f = at; f < Math.min(faces, at + per); f++) lines.push(`f ${T[3 * f] + 1} ${T[3 * f + 1] + 1} ${T[3 * f + 2] + 1}`)
        fs.writeSync(fd, `${lines.join('\n')}\n`)
      }
    })
    return { vertices: m.count, triangles: faces }
  }
  if (format === 'ply') {
    const head = `ply\nformat binary_little_endian 1.0\ncomment Scan2CAD Local: cleaned scan, mm${marked ? `\ncomment ${cols ? 'the points\' colours, ' : ''}amber where made up rather than scanned` : ''}\nelement vertex ${m.count}\nproperty float x\nproperty float y\nproperty float z\n${marked ? 'property uchar red\nproperty uchar green\nproperty uchar blue\n' : ''}element face ${faces}\nproperty list uchar uint vertex_indices\nend_header\n`
    writeBeside(file, (fd) => {
      fs.writeSync(fd, head)
      if (marked) {
        const vb = Buffer.alloc(m.count * 15)
        for (let i = 0; i < m.count; i++) {
          for (let a = 0; a < 3; a++) vb.writeFloatLE(P[3 * i + a], 15 * i + 4 * a)
          const c = rgb(i)
          vb[15 * i + 12] = c[0]
          vb[15 * i + 13] = c[1]
          vb[15 * i + 14] = c[2]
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
  if (format === 'glb') {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < m.count; i++) for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], P[3 * i + a])
      max[a] = Math.max(max[a], P[3 * i + a])
    }
    const posBytes = P.byteLength
    const idxBytes = T.byteLength
    // COLOR_0 as floats, linear (glTF's colours are): the sRGB bytes turned back.
    const lin = (x) => {
      const s = x / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const col = marked ? new Float32Array(3 * m.count) : null
    if (col) for (let i = 0; i < m.count; i++) rgb(i).forEach((x, a) => (col[3 * i + a] = lin(x)))
    const colBytes = col ? col.byteLength : 0
    const json = {
      asset: { version: '2.0', generator: 'Scan2CAD Local' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      // glTF is in metres: the millimetres scaled down by the node.
      nodes: [{ mesh: 0, scale: [0.001, 0.001, 0.001] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, ...(col ? { COLOR_0: 2 } : {}) }, indices: 1 }] }],
      buffers: [{ byteLength: posBytes + idxBytes + colBytes }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
        { buffer: 0, byteOffset: posBytes, byteLength: idxBytes, target: 34963 },
        ...(col ? [{ buffer: 0, byteOffset: posBytes + idxBytes, byteLength: colBytes, target: 34962 }] : []),
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: m.count, type: 'VEC3', min, max },
        { bufferView: 1, componentType: 5125, count: T.length, type: 'SCALAR' },
        ...(col ? [{ bufferView: 2, componentType: 5126, count: m.count, type: 'VEC3' }] : []),
      ],
    }
    let text = Buffer.from(JSON.stringify(json), 'utf8')
    const pad = (4 - (text.length % 4)) % 4
    text = Buffer.concat([text, Buffer.alloc(pad, 0x20)])
    const binLen = posBytes + idxBytes + colBytes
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
      fs.writeSync(fd, Buffer.from(P.buffer, P.byteOffset, posBytes))
      fs.writeSync(fd, Buffer.from(T.buffer, T.byteOffset, idxBytes))
      if (col) fs.writeSync(fd, Buffer.from(col.buffer, col.byteOffset, colBytes))
    })
    return { vertices: m.count, triangles: faces }
  }
  throw new Error(`Not a mesh format written here: ${format}`)
}
