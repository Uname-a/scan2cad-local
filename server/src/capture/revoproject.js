// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan 6's projects, read (CAPTURE.md Y11, the bridge): each project is a
// folder in Revo Scan's Projects folder holding <name>.revox (plain JSON),
// its fused clouds in pointclouds/, its meshes in meshs/, preview.png and,
// for a marker scan, marker_framework.mkf. This file only reads them: nothing
// here writes, renames or deletes anything in a project, ever.
//
// What .revox holds was read on 2 December 2026 from the 73 projects on the
// user's computer (versions 6.0 and 6.1, from Revo Scan 6.4.5). A project of
// another version is still read where its fields are plainly there, and marked
// as not known (Y17 says so in the window).

import fs from 'node:fs'
import path from 'node:path'

/** The .revox versions seen and read; another is read where it can be, and marked. */
export const KNOWN_VERSIONS = ['6.0', '6.1']

/** Revo Scan 6's Projects folder where its installer puts it, or null off Windows or without one. */
export function defaultProjectsFolder(env = process.env, platform = process.platform) {
  if (platform !== 'win32' || !env.APPDATA) return null
  return path.join(env.APPDATA, 'Revopoint', 'RevoScan6', 'Projects')
}

/** rel taken inside dir, or null where it would lead out of it (an absolute path, a "..") or is not text. */
export function inside(dir, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null
  const base = path.resolve(dir)
  const full = path.resolve(base, rel)
  return full.startsWith(base + path.sep) ? full : null
}

/** The point distance a Revo Scan name carries, "Fused 1119_1 (0.30mm)" → 0.3, else null. */
export function spacingInName(name) {
  const m = /\((\d+(?:\.\d+)?)\s*mm\)/i.exec(String(name ?? ''))
  return m ? Number(m[1]) : null
}

/** Revo Scan's time (seconds since 1970, as text or number) in ms, or null. */
const revoTime = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n * 1000 : null
}

function stat(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

/** The project's .revox file name, or null when there is none (a project still being made, or not Revo Scan's). */
export function revoxIn(dir) {
  let names
  try {
    names = fs.readdirSync(dir)
  } catch {
    return null
  }
  const revox = names.filter((n) => n.toLowerCase().endsWith('.revox')).sort()
  return revox[0] ?? null
}

/**
 * One project, read: { id, dir, name, version, known, created, edited, preview, markers, scanMode, lineType,
 * scans: [{ kind: 'cloud' | 'mesh', name, rel, file, count, faces, spacing, bytes, mtime }] }, the scans
 * whose file is there, newest first. null when the folder has no .revox or one that is not JSON.
 */
export function readProject(dir) {
  const revoxName = revoxIn(dir)
  if (!revoxName) return null
  let j
  try {
    j = JSON.parse(fs.readFileSync(path.join(dir, revoxName), 'utf8'))
  } catch {
    return null
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  const version = typeof j.version === 'string' ? j.version : ''
  const post = j.param_template?.postProcessParam ?? {}
  const scans = []
  const take = (entry, kind) => {
    if (!entry || typeof entry !== 'object') return
    const file = inside(dir, String(entry.file ?? '').replace(/\\/g, '/'))
    if (!file || !/\.ply$/i.test(file)) return
    const st = stat(file)
    if (!st?.isFile()) return
    const name = String(entry.name || '').trim() || path.basename(file, path.extname(file))
    const count = Number(kind === 'cloud' ? entry.point_count : entry.vertex_count)
    scans.push({
      kind,
      name,
      rel: path.relative(dir, file).split(path.sep).join('/'),
      file,
      count: Number.isFinite(count) && count > 0 ? count : null,
      faces: kind === 'mesh' && Number(entry.face_count) > 0 ? Number(entry.face_count) : null,
      spacing: spacingInName(name) ?? spacingInName(path.basename(file)) ?? (kind === 'cloud' ? Number(post.pointPitch) || null : Number(post.meshEdgeLength) || null),
      bytes: st.size,
      mtime: st.mtimeMs,
    })
  }
  for (const c of Array.isArray(j.point_clouds) ? j.point_clouds : []) take(c, 'cloud')
  for (const m of Array.isArray(j.meshes) ? j.meshes : []) take(m, 'mesh')
  scans.sort((a, b) => b.mtime - a.mtime)
  const preview = path.join(dir, 'preview.png')
  const markers = path.join(dir, 'marker_framework.mkf')
  const revoxStat = stat(path.join(dir, revoxName))
  return {
    id: path.basename(dir),
    dir,
    name: path.basename(revoxName, path.extname(revoxName)),
    version,
    known: KNOWN_VERSIONS.includes(version),
    created: revoTime(j.create_time),
    edited: revoTime(j.edit_time) ?? revoxStat?.mtimeMs ?? null,
    preview: stat(preview)?.isFile() ? preview : null,
    markers: stat(markers)?.isFile() ? markers : null,
    scanMode: j.scan?.scan_mode ?? null,
    lineType: j.scan?.used_line_type ?? null,
    scans,
  }
}

/** Every project in folder: { projects (newest edit first), unreadable (folders with a .revox that could not be read) }. */
export function listProjects(folder) {
  let dirs
  try {
    dirs = fs.readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory())
  } catch {
    return { projects: [], unreadable: 0 }
  }
  const projects = []
  let unreadable = 0
  for (const d of dirs) {
    const dir = path.join(folder, d.name)
    const p = readProject(dir)
    if (p) projects.push(p)
    else if (revoxIn(dir)) unreadable++
  }
  projects.sort((a, b) => (b.edited ?? 0) - (a.edited ?? 0))
  return { projects, unreadable }
}
