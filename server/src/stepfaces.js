// SPDX-License-Identifier: AGPL-3.0-only
// The faces of a STEP file, for the 3D view: each face of the solid with its
// own triangles, its kind and the faces it meets, and the edges between them —
// what a CAD program shows when it opens the file, where the STL is one skin of
// triangles that says nothing of faces.
//
// Read by OpenCascade (occt-wasm, the engine's own kernel; its version is the
// service's own, package.json), in a worker (scanwork.js stepFacesApart) and written beside the part
// as faces.bin, read again only when the STEP is another one.
//
// The file: "S2F1", the header's length (uint32), the header (JSON, padded to 4
// bytes), then positions (float32 xyz), normals (float32 xyz), triangles (uint32,
// three corners each) and edges (float32 xyz, two ends each segment). Each face
// has its corners to itself, so a face takes a colour of its own.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { makersOf, makersStamp, matchMakers } from './makers.js'

const MAGIC = 'S2F1'
/** How far the triangles may stand off the surface, mm, and how far they may turn from one to the next, radians. */
const CHORD = 0.05
const TURN = 0.3
/** The kinds told apart, as the engine names them (reverse.body.describe); the rest are 'other'. */
const KINDS = new Set(['plane', 'cylinder', 'cone', 'sphere', 'torus'])

let kernel = null
export const theKernel = () => (kernel ??= import('occt-wasm').then(({ OcctKernel }) => OcctKernel.init()))

const r4 = (v) => Math.round(v * 1e4) / 1e4
const round = (v) => v.map(r4)

/** A row-major 4×4 put on points (or, turned alone, on directions), in place. */
function place(xyz, m, turnOnly = false) {
  const t = turnOnly ? 0 : 1
  for (let i = 0; i < xyz.length; i += 3) {
    const [x, y, z] = [xyz[i], xyz[i + 1], xyz[i + 2]]
    for (let k = 0; k < 3; k++) xyz[i + k] = m[4 * k] * x + m[4 * k + 1] * y + m[4 * k + 2] * z + t * m[4 * k + 3]
  }
}

/** A face's area, its middle and which way it faces on the whole, from its triangles. */
function measure(positions, indices, normals, from, count) {
  let area = 0
  const mid = [0, 0, 0]
  const way = [0, 0, 0]
  for (let t = from; t < from + count; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[3 * t + k])
    const u = [0, 1, 2].map((k) => positions[b + k] - positions[a + k])
    const v = [0, 1, 2].map((k) => positions[c + k] - positions[a + k])
    const s = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    area += s
    for (let k = 0; k < 3; k++) {
      mid[k] += (s * (positions[a + k] + positions[b + k] + positions[c + k])) / 3
      way[k] += (s * (normals[a + k] + normals[b + k] + normals[c + k])) / 3
    }
  }
  const l = Math.hypot(...way)
  return { area: r4(area), at: area > 0 ? round(mid.map((v) => v / area)) : round([...positions.subarray(3 * indices[3 * from], 3 * indices[3 * from] + 3)]), way: l > 1e-9 ? round(way.map((v) => v / l)) : [0, 0, 0] }
}

/**
 * A shape's triangles and those of its faces that have some, in the order readStepFaces lists them: { mesh, handles (of every
 * face), groups: [{ i: its place among handles, from, count: its triangles }] }. A face the kernel could not mesh has no place.
 */
export function meshOf(k, shape) {
  const mesh = k.meshShape(shape, { linearDeflection: CHORD, angularDeflection: TURN })
  const { faceGroups, faceGroupsIndexed } = mesh
  if (!mesh.triangleCount || !faceGroups?.length) throw new Error('The STEP file holds no faces.')
  const groups = []
  const seen = new Set()
  for (let g = 0; g < faceGroupsIndexed.length; g++) {
    const i = faceGroupsIndexed[g]
    if (seen.has(i)) continue
    seen.add(i)
    // A group's start and length count corners, three to a triangle.
    if (faceGroups[3 * g + 1] > 0) groups.push({ i, from: faceGroups[3 * g] / 3, count: faceGroups[3 * g + 1] / 3 })
  }
  return { mesh, handles: k.getSubShapes(shape, 'face'), groups }
}

/**
 * The faces of a STEP (its text): { faces: [{ kind, area, at, way, radius?, meets: [indices], tris: [first, count] }],
 * positions, normals, indices, edges }. matrix: a row-major 4×4 the shape is put through (scanframe.js toRunMatrix).
 */
export async function readStepFaces(text, { matrix = null } = {}) {
  const k = await theKernel()
  try {
    const shape = k.importStep(text)
    const { mesh, handles, groups } = meshOf(k, shape)
    const { positions, normals, indices } = mesh
    if (matrix) {
      place(positions, matrix)
      place(normals, matrix, true)
    }
    // Which faces each edge lies between, by position; an edge with one face is a seam, or closes nothing.
    const { offsets, values } = k.ancestorsIndexed(shape, 'edge', 'face')
    const meets = handles.map(() => new Set())
    for (let e = 0; e + 1 < offsets.length; e++) {
      const on = Array.from(values.slice(offsets[e], offsets[e + 1]))
      for (const a of on) for (const b of on) if (a !== b) meets[a].add(b)
    }
    const place1 = new Map(groups.map(({ i }, n) => [i, n]))
    const faces = groups.map(({ i, from, count }) => {
      const type = k.surfaceType(handles[i])
      const kind = KINDS.has(type) ? type : 'other'
      const radius = kind === 'cylinder' ? k.getFaceCylinderData(handles[i])?.radius : undefined
      return { kind, ...measure(positions, indices, normals, from, count), ...(radius > 0 ? { radius: r4(radius) } : {}), meets: [...meets[i]].flatMap((j) => place1.get(j) ?? []).sort((a, b) => a - b), tris: [from, count] }
    })
    const wire = k.wireframe(shape, { source: 'triangulation' })
    const ends = []
    for (let g = 0; g < wire.edgeCount; g++) {
      const e = wire.edgeGroupsIndexed[g]
      if (offsets[e + 1] - offsets[e] < 2) continue
      // A group's start and length count numbers, not points.
      const [from, n] = [wire.edgeGroups[3 * g], wire.edgeGroups[3 * g + 1]]
      for (let i = from; i + 5 < from + n; i += 3) for (let c = 0; c < 6; c++) ends.push(wire.points[i + c])
    }
    const edges = Float32Array.from(ends)
    if (matrix) place(edges, matrix)
    return { faces, positions, normals, indices, edges }
  } finally {
    k.releaseAll()
  }
}

/** The faces as faces.bin holds them (see the top). */
export function packFaces({ faces, positions, normals, indices, edges }, more = {}) {
  let json = Buffer.from(JSON.stringify({ ...more, corners: positions.length / 3, triangles: indices.length / 3, segments: edges.length / 6, faces }))
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')])
  const head = Buffer.alloc(8)
  head.write(MAGIC, 'latin1')
  head.writeUInt32LE(json.length, 4)
  return Buffer.concat([head, json, ...[positions, normals, indices, edges].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))])
}

/** faces.bin's header alone, or null where the file is not one. */
export function facesHeader(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(8)
    if (fs.readSync(fd, head, 0, 8, 0) < 8 || head.toString('latin1', 0, 4) !== MAGIC) return null
    const json = Buffer.alloc(head.readUInt32LE(4))
    fs.readSync(fd, json, 0, json.length, 8)
    return JSON.parse(json.toString('utf8'))
  } catch {
    return null
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/**
 * Read a STEP file's faces into a file; stamp says which STEP they are of. Returns how many. Each face has the
 * feature that made it (by: its id) where that is known: from made (makers.js readMakers), or what the finished part's
 * folder keeps (dir). all: every face was asked for, so a feature with none has none.
 */
export async function writeStepFaces({ step, file, matrix = null, stamp = null, made = null, dir = null }) {
  const got = await readStepFaces(fs.readFileSync(step, 'utf8'), { matrix })
  const { by, all } = made ? { by: matchMakers(got.faces, made), all: true } : dir ? makersOf(dir, got.faces) : { by: null, all: false }
  by?.forEach((id, i) => id !== null && (got.faces[i].by = id))
  writeFileAtomic(file, packFaces(got, { stamp, all }))
  return { faces: got.faces.length }
}

/**
 * The STEP the 3D view shows of a result: the whole part's where a replacement piece was made of it; the person's own
 * CAD part, as it came with the scan, where the scan was checked against it (inspect.js). Null where there is none.
 */
export function shownStep(dir, result) {
  const theirs = result?.inspect?.reference
  const name = theirs ?? (result?.broken?.files ? result.broken.files.step : result?.step?.file)
  if (!name || path.basename(name) !== name) return null
  const f = path.join(dir, theirs ? 'input' : 'out', name)
  return fs.existsSync(f) ? f : null
}

const making = new Map()
/**
 * A finished part's faces.bin, read from its STEP when there is none yet or the STEP is another: its path, or null
 * where the part has no STEP. read: stepFacesApart (scanwork.js). Asked for twice at once, read once.
 */
export async function partFaces(dir, result, { read, matrix = null }) {
  const step = shownStep(dir, result)
  if (!step) return null
  const { size, mtimeMs } = fs.statSync(step)
  const stamp = `2 ${path.basename(step)} ${size} ${mtimeMs} ${matrix ? matrix.join(' ') : ''} ${makersStamp(dir)}`
  const file = path.join(dir, 'faces.bin')
  if (facesHeader(file)?.stamp === stamp) return file
  const key = `${dir} ${stamp}`
  if (!making.has(key)) making.set(key, read({ step, file, matrix, stamp, dir }).finally(() => making.delete(key)))
  await making.get(key)
  return file
}
