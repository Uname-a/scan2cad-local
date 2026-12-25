// SPDX-License-Identifier: AGPL-3.0-only
// Revo Scan's marker lists (K27), read for marker alignment. Revo Scan cuts the
// marker dots out of the points it fuses, so on its scans the dots cannot be
// found again: its own lists are what places them. Two files, one layout:
//
// - marker_framework.mkf, in each scan's project folder: the markers that scan
//   saw, in the frame of its points.
// - GlobalMarkers/<id>/fuse.mkf, in a global-marker project: every marker of a
//   mat or a part measured once, in a frame of its own. Scans made on it are
//   fitted onto it, so two scans need no markers in common with each other.
//
// The layout (not published; read off Revo Scan 6.1's files): int32 3, int32
// the count, then a record of 104 bytes for each marker. The record begins with
// its centre (three doubles, mm) and its normal (three doubles). The rest is
// not needed here.
//
// In a cleanup an .mkf goes with the scan of its own base name (cap2.mkf with
// cap2.ply). An .mkf of no scan's name is the frame (fuse.mkf); of several,
// the one with the most markers.
//
// The other makers' marker files are used the same way (CLEANUP.md K61):
//
// - Shining's .p3 (EXScan, EXStar, StarVision, FreeScan, Einstar): "marker
//   position", which "can also contain the cutting plane" (Shining's manuals).
//   Its layout is not published. Read here as text, a marker a line (x y z,
//   with a number before and a normal after where they are there), a line
//   naming a plane its plane; else as an .mkf's layout. A GUESS, waiting for
//   the user's samples.
// - A text list of markers: Shining also saves *_markers_project.asc and a
//   .txt, and Creality Scan exports "global marker points files" (its release
//   notes, 4.1.1.10) of a kind not stated. A .txt, .asc or .csv with "marker"
//   in its name is read as text, as above. Also a GUESS, for the same samples.
//
// A file's plane is read into the data only (markerFilesIn's planes): using it
// as a cutting plane is K66's.

import fs from 'node:fs'
import path from 'node:path'

const RECORD = 104
const HEAD = 8

/**
 * Markers a file may list. Revo's lists have 30 to 167, a frame round a car some hundreds; past this it is no scan's, and
 * the distances among them alone would fill the memory (AUDIT-2026-11-30 F5).
 */
export const MOST_MARKERS = 2000
const tooMany = (n) => Object.assign(new Error(`${n.toLocaleString('en')} markers, more than the ${MOST_MARKERS.toLocaleString('en')} a scan holds`), { code: 'many' })

/** A Revo marker file's markers with their normals: [{ centre: [x, y, z] (mm), normal: [x, y, z] | null }]. Throws on a file of another layout. */
export function readMarkers(buf) {
  if (buf.length < HEAD) throw new Error('Not a Revo Scan marker file: too short.')
  const n = buf.readInt32LE(4)
  if (n < 0 || buf.length !== HEAD + RECORD * n) throw new Error('Not a Revo Scan marker file: its length does not match its count.')
  if (n > MOST_MARKERS) throw tooMany(n)
  const out = []
  for (let i = 0; i < n; i++) {
    const c = [0, 1, 2].map((a) => buf.readDoubleLE(HEAD + RECORD * i + 8 * a))
    const m = [3, 4, 5].map((a) => buf.readDoubleLE(HEAD + RECORD * i + 8 * a))
    const len = Math.hypot(...m)
    if (c.every(Number.isFinite)) out.push({ centre: c, normal: m.every(Number.isFinite) && len > 0.5 ? m.map((x) => x / len) : null })
  }
  return out
}

/** A Revo marker file's markers: [[x, y, z], ...] in mm. Throws on a file of another layout. */
export function readMarkerFile(buf) {
  return readMarkers(buf).map((m) => m.centre)
}

/**
 * A Revo marker file's bytes for markers: [[x, y, z], ...] (normals up) or [{ centre, normal }] (CLEANUP.md K62: a
 * cleaned scan's markers back to Revo Scan). The rest of each record, not known, is left zero.
 */
export function writeMarkerFile(markers) {
  const buf = Buffer.alloc(HEAD + RECORD * markers.length)
  buf.writeInt32LE(3, 0)
  buf.writeInt32LE(markers.length, 4)
  markers.forEach((m, i) => {
    const c = Array.isArray(m) ? m : m.centre
    const n = Array.isArray(m) ? [0, 0, 1] : m.normal ?? [0, 0, 1]
    c.forEach((x, a) => buf.writeDoubleLE(x, HEAD + RECORD * i + 8 * a))
    n.forEach((x, a) => buf.writeDoubleLE(x, HEAD + RECORD * i + 24 + 8 * a))
  })
  return buf
}

const unit = (v) => {
  const l = Math.hypot(...v)
  return l > 0.5 ? v.map((x) => x / l) : null
}

/**
 * A text list of markers (a P3 as text, Shining's *_markers_project.asc, a .txt): { markers: [{ centre, normal }],
 * plane: { point, normal } | null }. A line of numbers is a marker: x y z; a whole number before them (its number) is
 * dropped where every line has one, and three after them that make a unit vector are its normal. A line with "plane"
 * in it is the cutting plane: a point and a normal (six numbers), or a b c d of ax + by + cz = d (four). Separators:
 * spaces, tabs, commas or semicolons; a label first is dropped. A GUESS at layouts not published (CLEANUP.md K61).
 */
export function readMarkerText(text) {
  const rows = []
  let plane = null
  for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const whole = line.trim()
    if (!whole || whole.startsWith('#') || whole.startsWith('//')) continue
    // A label first ("M12", "T3:") is the marker's name, dropped.
    const t = /plane/i.test(whole) ? whole : whole.replace(/^"?[A-Za-z_][\w-]*"?\s*[,;:\t ]\s*/, '')
    const nums = (t.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number)
    if (/plane/i.test(t)) {
      if (nums.length >= 6) {
        const n = unit(nums.slice(nums.length - 3))
        if (n) plane = { point: nums.slice(nums.length - 6, nums.length - 3), normal: n }
      } else if (nums.length >= 4) {
        const [a, b, c, d] = nums.slice(nums.length - 4)
        const l = Math.hypot(a, b, c)
        if (l > 0) plane = { point: [(a * d) / (l * l), (b * d) / (l * l), (c * d) / (l * l)], normal: [a / l, b / l, c / l] }
      }
      continue
    }
    if (/[a-df-z]/i.test(t.replace(/\de[-+]?\d/gi, ''))) continue // a header, a word
    if (nums.length >= 3) rows.push(nums)
  }
  if (!rows.length) return { markers: [], plane }
  // A number first on every line, whole and counting (1, 2, 3 … or 0, 1, 2 …): the marker's, dropped.
  const numbered = rows.every((r) => r.length >= 4 && Number.isInteger(r[0])) && new Set(rows.map((r) => r[0])).size === rows.length && rows.every((r) => r.length !== 6 || !unit(r.slice(3, 6)))
  const markers = rows.map((r) => {
    const v = numbered ? r.slice(1) : r
    return { centre: v.slice(0, 3), normal: v.length >= 6 ? unit(v.slice(3, 6)) : null }
  })
  return { markers: markers.filter((m) => m.centre.every(Number.isFinite)), plane }
}

/**
 * A marker file's markers and plane, by its kind: an .mkf (Revo Scan), a .p3 (Shining: as text, else as an .mkf's
 * layout), or a text list. Throws where it is none of them.
 */
export function readMarkerList(name, buf) {
  const ext = path.extname(String(name)).toLowerCase()
  if (ext === '.mkf') return { markers: readMarkers(buf), plane: null }
  const head = buf.subarray(0, Math.min(buf.length, 4096))
  const text = head.length > 0 && head.every((b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127) || b >= 0xc0)
  if (text) {
    const r = readMarkerText(buf.toString('utf8'))
    if (r.markers.length > MOST_MARKERS) throw tooMany(r.markers.length)
    if (r.markers.length) return r
    throw new Error(`${name}: no marker in it.`)
  }
  if (ext === '.p3') {
    try {
      return { markers: readMarkers(buf), plane: null }
    } catch (err) {
      if (err.code === 'many') throw err
      throw new Error(`${name}: a P3 of a layout not yet read. Its layout is not published: a sample would let it be read.`, { cause: err })
    }
  }
  throw new Error(`${name}: not a marker list.`)
}

/** A marker file's name: an .mkf or a .p3, or a text list with "marker" in its name. */
export const isMarkerFile = (name) => /\.(mkf|p3)$/i.test(name) || (/\.(txt|asc|csv)$/i.test(name) && /marker/i.test(path.basename(name)))

/**
 * Markers as a P3 (CLEANUP.md K62): text, a marker a line, "x y z nx ny nz" in mm, the plane after them where there is
 * one as "plane" and its point and normal. Shining's own layout is not published: this is what its readers here take,
 * a GUESS at what Shining's programs take, waiting for a sample to check it by.
 */
export function writeP3(markers, plane = null) {
  const f = (v) => (Math.round(v * 1e6) / 1e6).toString()
  const lines = markers.map((m) => {
    const c = Array.isArray(m) ? m : m.centre
    const n = (Array.isArray(m) ? null : m.normal) ?? [0, 0, 1]
    return [...c, ...n].map(f).join(' ')
  })
  if (plane) lines.push(`plane ${[...plane.point, ...plane.normal].map(f).join(' ')}`)
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'latin1')
}

/** A file's base name, lower case; a marker list's "_markers_project" or "_markers" taken off (Shining's names). */
const baseOf = (name) =>
  path
    .basename(String(name), path.extname(String(name)))
    .toLowerCase()
    .replace(/[_\- ]?markers?([_\- ]?project)?$/, '')

/**
 * The marker files in a cleanup's input folder (.mkf, .p3, a text list: isMarkerFile), sorted out: { byScan: Map(k →
 * markers), frame: { name, markers } | null, planes: Map(k → { point, normal }), framePlane, bad: [names not read] }. A
 * file goes with the scan of its base name; any other is a frame, the one with the most markers taken. A P3's plane is
 * kept here, in the data only (CLEANUP.md K61; cutting by it is K66's).
 */
export function markerFilesIn(jobDir, scans) {
  const dir = path.join(jobDir, 'input')
  const out = { byScan: new Map(), frame: null, planes: new Map(), framePlane: null, bad: [] }
  let names
  try {
    names = fs.readdirSync(dir).filter((f) => isMarkerFile(f) && !f.startsWith('.'))
  } catch {
    return out
  }
  for (const name of names.sort()) {
    let read
    try {
      read = readMarkerList(name, fs.readFileSync(path.join(dir, name)))
    } catch (err) {
      // Too many markers is said with the name: the file is one, and the person can cut it down.
      out.bad.push(err.code === 'many' ? `${name} (${err.message})` : name)
      continue
    }
    const markers = read.markers.map((m) => m.centre)
    const scan = scans.find((s) => baseOf(s.name) === baseOf(name))
    if (scan) {
      out.byScan.set(scan.k, markers)
      if (read.plane) out.planes.set(scan.k, read.plane)
    } else if (!out.frame || markers.length > out.frame.markers.length) {
      out.frame = { name, markers }
      out.framePlane = read.plane
    }
  }
  return out
}

/**
 * The markers the scans' own marker files list, for telling a mesh's holes apart (holeclass.js, K52): { markers (as
 * markersPlaced), every (each scan has a file) }, or null where none has one.
 */
export function markersListed(jobDir, scans) {
  const markers = markersPlaced(jobDir, scans)
  return markers.length ? { markers, every: scans.every((s) => markers.some((m) => m.k === s.k)) } : null
}

/**
 * The cutting planes the scans' own marker files hold (a P3's, CLEANUP.md K61), where each stands with its scan's pose:
 * [{ k, name (the file), point, normal }], for the cutting plane (K66). A frame's plane is left out: it is in the
 * frame's own place, which no scan's pose says.
 */
export function planesPlaced(jobDir, scans) {
  const dir = path.join(jobDir, 'input')
  let names
  try {
    names = fs.readdirSync(dir).filter((f) => isMarkerFile(f) && !f.startsWith('.'))
  } catch {
    return []
  }
  const out = []
  for (const name of names.sort()) {
    const scan = scans.find((s) => baseOf(s.name) === baseOf(name))
    if (!scan) continue
    let plane
    try {
      plane = readMarkerList(name, fs.readFileSync(path.join(dir, name))).plane
    } catch {
      continue
    }
    if (!plane) continue
    const m = scan.pose
    const [x, y, z] = plane.point
    const n = plane.normal
    const point = m ? [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] : [x, y, z]
    const normal = m ? [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]] : [...n]
    const l = Math.hypot(...normal)
    if (!(l > 0) || ![...point, ...normal].every(Number.isFinite)) continue
    out.push({ k: scan.k, name, point, normal: normal.map((v) => v / l) })
  }
  return out
}

/**
 * Every marker the scans' own marker files list (not a frame's), where it stands with its scan's pose: [{ k, centre,
 * normal }]. Revo Scan cuts its markers out of its points and lays a flat disc in their place (CLEANUP.md K52); these
 * say where each disc is.
 */
export function markersPlaced(jobDir, scans) {
  const dir = path.join(jobDir, 'input')
  let names
  try {
    names = fs.readdirSync(dir).filter((f) => isMarkerFile(f) && !f.startsWith('.'))
  } catch {
    return []
  }
  const out = []
  for (const name of names) {
    const scan = scans.find((s) => baseOf(s.name) === baseOf(name))
    if (!scan) continue
    let markers
    try {
      markers = readMarkerList(name, fs.readFileSync(path.join(dir, name))).markers
    } catch {
      continue
    }
    const m = scan.pose
    for (const { centre: [x, y, z], normal } of markers) {
      const centre = m ? [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] : [x, y, z]
      const turned = normal && m ? [m[0] * normal[0] + m[4] * normal[1] + m[8] * normal[2], m[1] * normal[0] + m[5] * normal[1] + m[9] * normal[2], m[2] * normal[0] + m[6] * normal[1] + m[10] * normal[2]] : normal
      out.push({ k: scan.k, centre, normal: turned })
    }
  }
  return out
}
