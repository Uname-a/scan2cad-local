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

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { readMarkerFile } from '../cloud/markerfile.js'

/** The .revox versions seen and read; another is read where it can be, and marked. */
export const KNOWN_VERSIONS = ['6.0', '6.1']

/**
 * How each line type's frames are kept, read off the 73 projects on 2 December 2026 (docs/capture-frames-file.md):
 * points worked out from the laser lines, or depth from the full-field projector. Which of Revo Scan's own mode names
 * each number is waits on Y5, with the scanner.
 */
const LINE_KIND = { 2: 'laser', 4: 'laser', 6: 'laser', 7: 'laser', 512: 'laser', 1024: 'laser', 16: 'full-field', 64: 'full-field', 4096: 'full-field', 16384: 'full-field' }

/**
 * The scanner a project was made with, as a key that cannot be turned back into its serial: the serial itself is
 * never kept, logged or shown by this app (CAPTURE.md Y13). null where the project names none.
 */
export function scannerKey(serial) {
  const sn = typeof serial === 'string' ? serial.trim() : ''
  return sn ? crypto.createHash('sha256').update(`revopoint-scanner:${sn}`).digest('hex').slice(0, 16) : null
}

/** A small whole number Revo Scan wrote, or null. */
const code = (v) => (Number.isInteger(v) && v >= 0 && v < 1e6 ? v : null)

/**
 * The marker size a project's marker list records (marker_framework.mkf): the median of the radius each marker
 * carries (a float at byte 92 of its record, 3 mm on the projects read), as the inner diameter the cleanup's marker
 * removal takes, mm. null where the file has none or another layout.
 */
export function markerSizeIn(file) {
  try {
    const buf = fs.readFileSync(file)
    const n = readMarkerFile(buf).length
    const r = []
    for (let i = 0; i < n; i++) {
      const v = buf.readFloatLE(8 + 104 * i + 92)
      if (Number.isFinite(v) && v >= 0.5 && v <= 5) r.push(v)
    }
    if (!r.length) return null
    r.sort((a, b) => a - b)
    return Math.round(2 * r[Math.floor(r.length / 2)] * 10) / 10
  } catch {
    return null
  }
}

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
    // What the scan was made with, for the cleanup and the report (Y13): Revo Scan's own numbers where their names
    // are not yet known, and the scanner only as a key.
    settings: {
      mode: LINE_KIND[code(j.scan?.used_line_type)] ?? null,
      lineType: code(j.scan?.used_line_type),
      halfDepth: code(j.scan?.depth_width) === 800,
      accuracy: code(j.param_template?.scanAccuracy),
      surface: code(j.scan?.surface_type ?? j.param_template?.surfaceType),
      globalMarkers: j.is_global_marker_based_scan === true,
    },
    scanner: scannerKey(j.scan?.scanner_sn),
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

const MODES = ['laser', 'full-field']
const mm = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)

/**
 * What a job keeps of the scan it was taken from (CAPTURE.md Y13), every field checked: { from: 'revo', version, kind,
 * spacing (a cloud's point distance, mm), edge (a mesh's edge length, mm), mode, lineType, halfDepth, accuracy,
 * surface (Revo Scan's own numbers), markers, globalMarkers, markerMm (the stickers' inner diameter), calibration
 * (how the scanner's calibration was chosen: 'kept' for the scanner, 'learnt', 'another' scanner's, left out) }.
 * Never the scanner's serial. null for anything else.
 */
export function keptCapture(c) {
  if (c === null || typeof c !== 'object' || c.from !== 'revo') return null
  return {
    from: 'revo',
    version: typeof c.version === 'string' && /^[\w.-]{1,12}$/.test(c.version) ? c.version : null,
    kind: c.kind === 'mesh' ? 'mesh' : 'cloud',
    spacing: mm(c.spacing, 0.005, 20),
    edge: mm(c.edge, 0.005, 20),
    mode: MODES.includes(c.mode) ? c.mode : null,
    lineType: code(c.lineType),
    halfDepth: c.halfDepth === true,
    accuracy: code(c.accuracy),
    surface: code(c.surface),
    markers: c.markers === true,
    globalMarkers: c.globalMarkers === true,
    markerMm: mm(c.markerMm, 1, 10),
    calibration: ['kept', 'learnt', 'another'].includes(c.calibration) ? c.calibration : null,
  }
}
