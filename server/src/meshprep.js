// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What came in, and what Banana Scan can open. Revo Scan (the MetroY's
// software) exports meshes as STL, PLY, OBJ (with MTL and texture images) or
// 3MF, and point clouds as PLY or ASC. Banana Scan opens meshes only, so a
// point cloud is meshed first by tools/pointcloud_to_mesh.py (Open3D,
// Poisson), when that is installed.

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { ROOT, TOOLS_DIR, CONFIG_DIR } from './config.js'

export const MESH_EXT = new Set(['stl', 'ply', 'obj', '3mf', 'step', 'stp'])
export const CLOUD_EXT = new Set(['asc', 'xyz', 'pts', 'pcd', 'txt'])
export const SIDECAR_EXT = new Set(['mtl', 'png', 'jpg', 'jpeg', 'bmp', 'webp'])
export const ACCEPTED_EXT = new Set([...MESH_EXT, ...CLOUD_EXT, ...SIDECAR_EXT])

export const ext = (f) => path.extname(f).slice(1).toLowerCase()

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
    return { vertices: count('vertex'), faces: count('face'), format: (header.match(/format\s+(\S+)/) || [])[1] }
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
    if (e === 'ply') {
      const h = plyHeader(f)
      if (h && h.faces === 0) clouds.push(f)
      else meshes.push(f)
    } else if (MESH_EXT.has(e)) meshes.push(f)
    else if (CLOUD_EXT.has(e)) clouds.push(f)
  }
  // Prefer the richest mesh format when Revo Scan exported several of one scan.
  const rank = { '3mf': 0, ply: 1, obj: 2, stl: 3, step: 4, stp: 4 }
  meshes.sort((a, b) => (rank[ext(a)] ?? 9) - (rank[ext(b)] ?? 9) || fs.statSync(b).size - fs.statSync(a).size)
  return { mesh: meshes[0] ?? null, cloud: meshes.length ? null : clouds[0] ?? null, meshes, clouds }
}

export function findPython(preferred) {
  const candidates = [
    preferred,
    path.join(ROOT, '.venv-pointcloud', 'Scripts', 'python.exe'),
    path.join(ROOT, '.venv-pointcloud', 'bin', 'python'),
    path.join(CONFIG_DIR, 'venv-pointcloud', 'Scripts', 'python.exe'),
    path.join(CONFIG_DIR, 'venv-pointcloud', 'bin', 'python'),
  ].filter(Boolean)
  return candidates.find((p) => fs.existsSync(p)) || null
}

/** Mesh a point cloud; resolves to the new mesh's path. */
export function meshPointCloud(input, outFile, { python, log = () => {}, signal } = {}) {
  const py = findPython(python)
  if (!py) {
    return Promise.reject(
      new Error('This file is a point cloud (no triangles). Export a mesh from Revo Scan (Mesh → Export as STL/PLY/OBJ), or run setup.ps1 -PointClouds once to install the point-cloud mesher.'),
    )
  }
  return new Promise((resolve, reject) => {
    const p = spawn(py, [path.join(TOOLS_DIR, 'pointcloud_to_mesh.py'), input, outFile], { cwd: TOOLS_DIR, windowsHide: true, signal })
    let err = ''
    p.stdout.on('data', (b) => String(b).split(/\r?\n/).filter(Boolean).forEach((l) => log(`[mesher] ${l}`)))
    p.stderr.on('data', (b) => (err += b))
    p.on('error', reject)
    p.on('exit', (code) => (code === 0 && fs.existsSync(outFile) ? resolve(outFile) : reject(new Error(`Point-cloud meshing failed: ${err.trim().slice(-500) || `exit ${code}`}`))))
  })
}
