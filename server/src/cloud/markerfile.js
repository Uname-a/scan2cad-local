// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

import fs from 'node:fs'
import path from 'node:path'

const RECORD = 104
const HEAD = 8

/** A Revo marker file's markers: [[x, y, z], ...] in mm. Throws on a file of another layout. */
export function readMarkerFile(buf) {
  if (buf.length < HEAD) throw new Error('Not a Revo Scan marker file: too short.')
  const n = buf.readInt32LE(4)
  if (n < 0 || buf.length !== HEAD + RECORD * n) throw new Error('Not a Revo Scan marker file: its length does not match its count.')
  const out = []
  for (let i = 0; i < n; i++) {
    const c = [0, 1, 2].map((a) => buf.readDoubleLE(HEAD + RECORD * i + 8 * a))
    if (c.every(Number.isFinite)) out.push(c)
  }
  return out
}

/** A Revo marker file's bytes for markers [[x, y, z], ...] (normals up): for tests, and for the bench. */
export function writeMarkerFile(markers) {
  const buf = Buffer.alloc(HEAD + RECORD * markers.length)
  buf.writeInt32LE(3, 0)
  buf.writeInt32LE(markers.length, 4)
  markers.forEach((c, i) => {
    c.forEach((x, a) => buf.writeDoubleLE(x, HEAD + RECORD * i + 8 * a))
    buf.writeDoubleLE(1, HEAD + RECORD * i + 40)
  })
  return buf
}

const baseOf = (name) => path.basename(String(name), path.extname(String(name))).toLowerCase()

/**
 * The marker files in a cleanup's input folder, sorted out: { byScan: Map(k → markers), frame: { name, markers } |
 * null, bad: [names not read] }. A file goes with the scan of its base name; any other is a frame, the one with the
 * most markers taken.
 */
export function markerFilesIn(jobDir, scans) {
  const dir = path.join(jobDir, 'input')
  const out = { byScan: new Map(), frame: null, bad: [] }
  let names
  try {
    names = fs.readdirSync(dir).filter((f) => /\.mkf$/i.test(f) && !f.startsWith('.'))
  } catch {
    return out
  }
  for (const name of names.sort()) {
    let markers
    try {
      markers = readMarkerFile(fs.readFileSync(path.join(dir, name)))
    } catch {
      out.bad.push(name)
      continue
    }
    const scan = scans.find((s) => baseOf(s.name) === baseOf(name))
    if (scan) out.byScan.set(scan.k, markers)
    else if (!out.frame || markers.length > out.frame.markers.length) out.frame = { name, markers }
  }
  return out
}
