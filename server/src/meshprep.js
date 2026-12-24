// SPDX-License-Identifier: AGPL-3.0-only
// What came in, and what Banana Scan can open. Revo Scan (the MetroY's
// software) exports meshes as STL, PLY, OBJ (with MTL and texture images) or
// 3MF, and point clouds as PLY or ASC; a long-range laser scanner writes PTX.
// Banana Scan opens meshes only: a
// point cloud becomes a skin of small triangles (pointcloud.js) that Banana
// Scan wraps into one closed mesh (the pipeline).

import fs from 'node:fs'
import path from 'node:path'
import { isPointsList } from './points.js'

// glTF, GLB and FBX (CLEANUP.md K61): the engine does not open them, so the part's run writes each as a PLY first.
export const MESH_EXT = new Set(['stl', 'ply', 'obj', '3mf', 'step', 'stp', 'gltf', 'glb', 'fbx'])
export const CLOUD_EXT = new Set(['asc', 'xyz', 'pts', 'pcd', 'ptx', 'txt', 'csv', 'las', 'laz', 'e57'])
export const SIDECAR_EXT = new Set(['mtl', 'png', 'jpg', 'jpeg', 'bmp', 'webp', 'bin'])
export const ACCEPTED_EXT = new Set([...MESH_EXT, ...CLOUD_EXT, ...SIDECAR_EXT])
/**
 * Marker lists (cloud/markerfile.js): Revo Scan's .mkf, Shining's .p3, taken into a job beside its scans, for a
 * cleanup's marker alignment. A text list of markers (Shining's *_markers_project.asc, Creality's) is told by its name.
 */
export const MARKER_EXT = new Set(['mkf', 'p3'])
/** A text file that is a marker list, not a cloud: "marker" in its name (CLEANUP.md K61). */
export const isMarkerText = (f) => /^(txt|asc|csv)$/.test(ext(f)) && /marker/i.test(path.basename(f))

export const ext = (f) => path.extname(f).slice(1).toLowerCase()

/**
 * Whether a .txt is a point cloud — lines of three or more numbers (x y z, then perhaps normals or colours), split by
 * spaces, tabs, commas or semicolons — and not a README or notes that happen to sit in the inbox. Reads the start only.
 */
export function isPointText(file) {
  let text
  let whole
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(65536)
      const n = fs.readSync(fd, buf, 0, buf.length, 0)
      whole = n < buf.length
      text = buf.subarray(0, n).toString('latin1')
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
  // The last line read may be cut off part way, unless the whole file was read.
  const lines = text.split(/\r?\n/).slice(0, whole ? undefined : -1).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('//'))
  const sample = lines.slice(0, 50)
  if (sample.length < 3) return false
  const numeric = sample.filter((l) => {
    const parts = l.split(/[\s,;]+/)
    return parts.length >= 3 && parts.every((p) => p !== '' && Number.isFinite(Number(p)))
  })
  // A header line or two may be words (X Y Z); the rest numbers.
  return numeric.length >= 3 && numeric.length >= sample.length - 2
}

/** Read a PLY header: vertex and face counts. */
export function plyHeader(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(8192)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    const text = buf.subarray(0, n).toString('latin1')
    if (!text.startsWith('ply')) return null
    const end = text.indexOf('end_header')
    if (end < 0) return null
    const header = text.slice(0, end)
    const count = (name) => {
      const m = header.match(new RegExp(`element\\s+${name}\\s+(\\d+)`))
      return m ? Number(m[1]) : 0
    }
    return { vertices: count('vertex'), faces: count('face'), format: (header.match(/format\s+(\S+)/) || [])[1], comments: [...header.matchAll(/^comment\s+(.*?)\s*$/gm)].map((m) => m[1]) }
  } finally {
    fs.closeSync(fd)
  }
}

/** Sort a job's files: the scan to open, a point cloud to mesh first, or neither. */
export function classifyInputs(files) {
  const meshes = []
  const clouds = []
  for (const f of files) {
    const e = ext(f)
    // Not scans: a marker list, a list of named points (points.js).
    if (isMarkerText(f) || ((e === 'csv' || e === 'txt') && isPointsList(f))) continue
    if (e === 'ply') {
      const h = plyHeader(f)
      if (h && h.faces === 0) clouds.push(f)
      else meshes.push(f)
    } else if (MESH_EXT.has(e)) meshes.push(f)
    else if (CLOUD_EXT.has(e)) clouds.push(f)
  }
  // Prefer the richest mesh format when Revo Scan exported several of one scan.
  const rank = { '3mf': 0, ply: 1, glb: 2, gltf: 2, fbx: 2, obj: 2, stl: 3, step: 4, stp: 4 }
  meshes.sort((a, b) => (rank[ext(a)] ?? 9) - (rank[ext(b)] ?? 9) || fs.statSync(b).size - fs.statSync(a).size)
  return { mesh: meshes[0] ?? null, cloud: meshes.length ? null : clouds[0] ?? null, meshes, clouds }
}
