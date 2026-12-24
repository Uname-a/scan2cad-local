// SPDX-License-Identifier: AGPL-3.0-only
// The Revopoint add-on's reader (brands/revopoint, docs/scanner-addons.md).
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
import { readMarkerFile, readMarkers } from '../../../cloud/markerfile.js'
import { code, inside, scannerKey } from '../../capture.js'

/** The add-on's id, shared by everything of it (settings, captures, routes, the scanner's key). */
export const ID = 'revopoint'

/** The .revox versions seen and read; another is read where it can be, and marked. */
export const KNOWN_VERSIONS = ['6.0', '6.1']

/**
 * How each line type's frames are kept, read off the 73 projects on 2 December 2026 (docs/capture-frames-file.md):
 * points worked out from the laser lines, or depth from the full-field projector. Which of Revo Scan's own mode names
 * each number is waits on Y5, with the scanner.
 */
const LINE_KIND = { 2: 'laser', 4: 'laser', 6: 'laser', 7: 'laser', 512: 'laser', 1024: 'laser', 16: 'full-field', 64: 'full-field', 4096: 'full-field', 16384: 'full-field' }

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

/** The points as scanned, before Revo Scan fuses them (Y15): beside the project file, not named in it. */
const RAW = 'raw_preview.ply'

/**
 * What the reader needs of a .revox and does not find as every version so far writes it (Y17), [field names]; none for
 * a project it can read whole. The rest is passed over where it is not there.
 */
export function lacksIn(j) {
  const lists = (k) => Array.isArray(j[k]) && j[k].every((e) => e && typeof e === 'object' && typeof e.file === 'string')
  return [
    ...(typeof j.version === 'string' ? [] : ['version']),
    ...['point_clouds', 'meshes'].filter((k) => !lists(k)),
    ...(j.scan && typeof j.scan === 'object' && !Array.isArray(j.scan) ? [] : ['scan']),
  ]
}

/**
 * The scanner's temperature at the ball plate check a project was made for, and at its calibration (Y88): { scanner,
 * calibrated } in °C, or null. The program writes both as 0 where no check was made, as in every project seen so far.
 */
function plateTemperature(m) {
  const c = (v) => (typeof v === 'number' && v > 0 && v < 100 ? v : null)
  return m && c(m.scan_temp) !== null ? { scanner: c(m.scan_temp), calibrated: c(m.cal_temp) } : null
}

/**
 * One project, read: { id, dir, name, version, known, created, edited, preview, markers, scanMode, lineType,
 * lacks (lacksIn), scans: [{ kind: 'cloud' | 'mesh', name, rel, file, count, faces, spacing, bytes, mtime }],
 * raw: the points as scanned, a scan of the same shape with raw: true, or null }, the scans whose file is there, newest first. null when the folder has no .revox or one that is not JSON.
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
  const rawStat = stat(path.join(dir, RAW))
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
    // The frames Revo Scan saved (Y18), for this app's own fusion (Y19): their file's size, or null where none were kept.
    framesBytes: framesIn(dir),
    scanMode: j.scan?.scan_mode ?? null,
    lineType: j.scan?.used_line_type ?? null,
    // What the scan was made with, for the cleanup and the report (Y13): Revo Scan's own numbers where their names
    // are not yet known, and the scanner only as a key.
    settings: {
      mode: LINE_KIND[code(j.scan?.used_line_type)] ?? null,
      modeCode: code(j.scan?.used_line_type),
      halfDepth: code(j.scan?.depth_width) === 800,
      own: { accuracy: code(j.param_template?.scanAccuracy), surface: code(j.scan?.surface_type ?? j.param_template?.surfaceType) },
      globalMarkers: j.is_global_marker_based_scan === true,
    },
    scanner: scannerKey(ID, j.scan?.scanner_sn),
    temperature: plateTemperature(j.measurement),
    lacks: lacksIn(j),
    scans,
    raw: rawStat?.isFile() && rawStat.size > 1024 ? { kind: 'cloud', raw: true, name: 'points as scanned', rel: RAW, file: path.join(dir, RAW), count: null, faces: null, spacing: null, bytes: rawStat.size, mtime: rawStat.mtimeMs } : null,
  }
}

/**
 * The size of the frames file Revo Scan saved in a project (cache/frames.dataset), or null where there is none or it
 * holds only its empty tables: a merged project (Merge_XX) keeps one of 20 KB with no frame in it.
 */
export function framesIn(dir) {
  const st = stat(path.join(dir, 'cache', 'frames.dataset'))
  return st?.isFile() && st.size > 64 * 1024 ? st.size : null
}

/**
 * A global-marker project's marker frame (K27: GlobalMarkers/<id>/fuse.mkf, every marker of a mat or a part measured
 * once), where there is one in it: its path, or null. Not yet seen in a project here; read only when it is there.
 */
export function globalFrameIn(dir) {
  let ids
  try {
    ids = fs.readdirSync(path.join(dir, 'GlobalMarkers')).sort()
  } catch {
    return null
  }
  for (const id of ids) {
    const file = inside(dir, `GlobalMarkers/${id}/fuse.mkf`)
    if (file && stat(file)?.isFile()) return file
  }
  return null
}

/** A marker file's markers with their normals, [{ p: [x, y, z] (mm), n: [x, y, z] | null }], or null: as markerList. */
export function markerDots(file) {
  if (!file) return null
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size > 4 * 1024 * 1024) return null
    return readMarkers(fs.readFileSync(file)).map((m) => ({ p: m.centre, n: m.normal }))
  } catch {
    return null
  }
}

/** A marker file's markers, [[x, y, z]] in mm, or null where there is none or it is not one. */
export function markerList(file) {
  if (!file) return null
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size > 4 * 1024 * 1024) return null
    return readMarkerFile(fs.readFileSync(file))
  } catch {
    return null
  }
}

/** The scanner's serial number as a project has it, or null: for a fault report the person ticked it for, never kept. */
export function serialIn(dir) {
  try {
    const sn = JSON.parse(fs.readFileSync(path.join(dir, revoxIn(dir)), 'utf8')).scan?.scanner_sn
    return typeof sn === 'string' && sn.trim() ? sn.trim().slice(0, 60) : null
  } catch {
    return null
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

