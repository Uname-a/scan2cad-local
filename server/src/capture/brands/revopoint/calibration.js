// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner's own calibration, as Revo Scan copies it into every project's
// param folder (CAPTURE.md Y111; the layout in docs/capture-frames-file.md,
// "The calibration files, read further"). One description of a calibration,
// shared by the calibration check (Y27), the line matching (Y29, Y106) and a
// calibration of our own (Y38): two cameras, the straightened pair, and for
// each laser line where a point seen in one camera lies in the other.
//
// The files are only read. The head of metroExtra.bin holds the scanner's
// serial: it is skipped, never kept or said.
//
// Read for your own use (CAPTURE.md decision 1); nothing built on it goes to a
// client before the lawyer's read (Y2).

import fs from 'node:fs'
import path from 'node:path'

const WIDTH = 1600
const HEIGHT = 1200
const SECTION_HEAD = 10
const LINE_HEAD = 34 // the serial (17 bytes), a 0, the calibration time as 14 digits, the file's version, the section count
// 7 is the factory's (one curve a line, others' notes); 8 is ours, after calibrating (five bands a line). 9 is said to
// follow 8's form but none has been read: like anything else, it is said, not guessed.
const VERSIONS = [8]
// A section's kind (byte 4 of its head): its lines, and the doubles a record has. Which frame family (byte 18 of a
// camera frame, camera.js LINES) it serves follows: the cross's two sections are families 0 and 1 in their order.
const KINDS = { 1: { lines: 'cross', doubles: 48 }, 2: { lines: 'parallel', doubles: 48, family: 4 }, 3: { lines: 'single', doubles: 14, family: 2 } }

const fail = (msg) => Object.assign(new Error(msg), { code: 'calibration-unreadable' })

function floats(dir, name, count) {
  let buf
  try {
    buf = fs.readFileSync(path.join(dir, name))
  } catch {
    throw fail(`This Revo Scan project has no ${name} in its param folder, so the scanner's calibration cannot be read.`)
  }
  if (buf.length !== 4 * count) throw fail(`param/${name} is ${buf.length} bytes, not the ${4 * count} this app knows: a Revo Scan version it has not seen yet.`)
  return { buf, f: (i) => buf.readFloatLE(4 * i), i: (k) => buf.readInt32LE(4 * k) }
}

/**
 * A camera as it is, from mapparamL.bin or mapparamR.bin (148 bytes): int32 1200, 1600, 5; float32 a 3 × 3 identity,
 * cx, cy, fx, fy, the five lens numbers (k1 k2 p1 p2 k3), seven zeros, then M, which takes a pixel of the straightened
 * picture (u, v, 1) to a ray of the camera as it is.
 */
function readLens(dir, name) {
  const { f, i } = floats(dir, name, 37)
  if (i(0) !== HEIGHT || i(1) !== WIDTH || i(2) !== 5) throw fail(`param/${name} is not for a 1600 × 1200 camera with five lens numbers.`)
  const lens = { cx: f(12), cy: f(13), fx: f(14), fy: f(15), k: [16, 17, 18, 19, 20].map(f), M: Array.from({ length: 9 }, (_, n) => f(28 + n)) }
  lens.Minv = inverse3(lens.M)
  if (!lens.Minv || ![lens.cx, lens.cy, lens.fx, lens.fy, ...lens.k, ...lens.M].every(Number.isFinite) || lens.fx <= 0 || lens.fy <= 0) {
    throw fail(`param/${name} does not hold a camera this app can read.`)
  }
  return lens
}

function inverse3(m) {
  const [a, b, c, d, e, f, g, h, k] = m
  const A = e * k - f * h, B = -(d * k - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!Number.isFinite(det) || Math.abs(det) < 1e-20) return null
  return [A, -(b * k - c * h), b * f - c * e, B, a * k - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det)
}

/** The straightened pair, from Pl.bin and Q.bin: one focal length f, one row centre cy, the two column centres, the baseline in mm. */
function readPair(dir) {
  const pl = floats(dir, 'Pl.bin', 10)
  const q = floats(dir, 'Q.bin', 16)
  const f = pl.f(1), cx = pl.f(3), cy = pl.f(6)
  const baseline = 1 / q.f(14)
  const pair = { f, cy, cxLeft: cx, cxRight: cx + q.f(15) * baseline, baseline, width: WIDTH, height: HEIGHT }
  if (![f, cx, cy, baseline, pair.cxRight].every(Number.isFinite) || f <= 0 || baseline <= 0 || pl.f(9) !== 1) {
    throw fail('param/Pl.bin and param/Q.bin do not hold a straightened pair this app can read.')
  }
  return pair
}

/**
 * The laser lines, from metroExtra.bin. Each section: 10 bytes (0a 00, u16 its records' bytes, kind, lines, doubles a
 * record, its number, directions, 4), then lines × directions records of doubles, the lines left to right, then the
 * same lines the other way round (right picture to left).
 * - 48 doubles (cross, parallel): five bands of rows, each two limits and six numbers a–f, so that a point of that line
 *   at (x, y) in one straightened picture is at a·x² + b·x·y + c·y² + d·x + e·y + f in the other, on the same row;
 *   then four corners (x, y) in pixels bounding where the line is seen between the far and near ends of the range.
 * - 14 doubles (the single line): a sheet in mm in that direction's camera, X = a·Y² + b·Y·Z + c·Z² + d·Y + e·Z + f
 *   (the second record is the same sheet in the right camera, X less the baseline); then its four corners.
 */
function readLines(dir) {
  let b
  try {
    b = fs.readFileSync(path.join(dir, 'metroExtra.bin'))
  } catch {
    throw fail("This Revo Scan project has no metroExtra.bin in its param folder, so the laser lines' calibration cannot be read.")
  }
  if (b.length < LINE_HEAD) throw fail("param/metroExtra.bin is too short to be the laser lines' calibration.")
  if (!VERSIONS.includes(b[32])) throw fail(`param/metroExtra.bin is version ${b[32]} of the laser lines' calibration, which this app has not seen (it reads 8).`)
  const stamp = b.toString('latin1', 18, 32)
  if (!/^\d{14}$/.test(stamp)) throw fail('param/metroExtra.bin carries no calibration time this app can read.')
  const calibratedAt = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}`
  const count = b[33]
  const sections = []
  let o = LINE_HEAD
  for (let s = 0; s < count; s++) {
    if (o + SECTION_HEAD > b.length || b[o] !== SECTION_HEAD || b[o + 1] !== 0) throw fail(`param/metroExtra.bin: section ${s} does not begin where it should.`)
    const bytes = b.readUInt16LE(o + 2), kind = b[o + 4], lines = b[o + 5], doubles = b[o + 6], number = b[o + 7], dirs = b[o + 8]
    if (number !== s || dirs !== 2 || KINDS[kind]?.doubles !== doubles || bytes !== lines * dirs * doubles * 8 || o + SECTION_HEAD + bytes > b.length) {
      throw fail(`param/metroExtra.bin: section ${s} is laid out in a way this app has not seen.`)
    }
    const at = o + SECTION_HEAD
    const d = (r, n) => b.readDoubleLE(at + 8 * (r * doubles + n))
    const corners = (r, from) => [0, 1, 2, 3].map((c) => [d(r, from + 2 * c), d(r, from + 2 * c + 1)])
    const record = (r) => doubles === 48
      ? { bands: [0, 1, 2, 3, 4].map((k) => ({ lo: d(r, 8 * k), hi: d(r, 8 * k + 1), c: [2, 3, 4, 5, 6, 7].map((n) => d(r, 8 * k + n)) })), corners: corners(r, 40) }
      : { sheet: [0, 1, 2, 3, 4, 5].map((n) => d(r, n)), corners: corners(r, 6) }
    const all = Array.from({ length: lines * dirs }, (_, r) => record(r))
    for (const r of all) {
      const nums = r.sheet ?? r.bands.flatMap((band) => [band.lo, band.hi, ...band.c])
      if (!nums.every(Number.isFinite)) throw fail(`param/metroExtra.bin: section ${s} holds numbers that are not.`)
    }
    const crossBefore = sections.filter((x) => x.kind === 1).length
    if (kind === 1 && crossBefore > 1) throw fail('param/metroExtra.bin holds more than two cross sections, which this app has not seen.')
    sections.push({
      number: s,
      kind,
      lines: KINDS[kind].lines,
      family: kind === 1 ? crossBefore : KINDS[kind].family,
      forward: all.slice(0, lines),
      backward: all.slice(lines),
    })
    o = at + bytes
  }
  if (o !== b.length) throw fail('param/metroExtra.bin is longer than its sections: a Revo Scan version this app has not seen yet.')
  return { calibratedAt, sections }
}

/**
 * The calibration in a Revo Scan project folder (its param folder is read): { calibratedAt (local time as written,
 * 'YYYY-MM-DDThh:mm:ss'), pair, left, right, sections, single }. single is the single line's sheet: { left, right,
 * corners } or null when the scanner has none.
 */
export function readCalibration(projectDir) {
  const dir = path.join(projectDir, 'param')
  const pair = readPair(dir)
  const left = readLens(dir, 'mapparamL.bin')
  const right = readLens(dir, 'mapparamR.bin')
  const { calibratedAt, sections } = readLines(dir)
  const sheet = sections.find((s) => s.forward[0]?.sheet)
  const single = sheet ? { left: sheet.forward[0].sheet, right: sheet.backward[0]?.sheet ?? null, corners: sheet.forward[0].corners } : null
  return { calibratedAt, pair, left, right, sections, single }
}

/** The section for a frame's line family (byte 18), or null. */
export const sectionFor = (cal, family) => cal.sections.find((s) => s.family === family && s.forward[0]?.bands) ?? null

function distort(k, a, b) {
  const [k1, k2, p1, p2, k3] = k
  const r2 = a * a + b * b
  const rad = 1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2
  return [a * rad + 2 * p1 * a * b + p2 * (r2 + 2 * a * a), b * rad + p1 * (r2 + 2 * b * b) + 2 * p2 * a * b]
}

/** A pixel of the camera as it is (x, y) to the straightened picture (u, v); pair.cxLeft or pair.cxRight goes with the lens. */
export function toStraight(lens, x, y) {
  const xd = (x - lens.cx) / lens.fx, yd = (y - lens.cy) / lens.fy
  let a = xd, b = yd
  for (let n = 0; n < 20; n++) {
    const [dx, dy] = distort(lens.k, a, b)
    const ea = xd - dx, eb = yd - dy
    a += ea
    b += eb
    if (Math.abs(ea) + Math.abs(eb) < 1e-12) break
  }
  const m = lens.Minv
  const w = m[6] * a + m[7] * b + m[8]
  return [(m[0] * a + m[1] * b + m[2]) / w, (m[3] * a + m[4] * b + m[5]) / w]
}

/** A pixel of the straightened picture (u, v) to the camera as it is (x, y). */
export function toRaw(lens, u, v) {
  const m = lens.M
  const z = m[6] * u + m[7] * v + m[8]
  const [dx, dy] = distort(lens.k, (m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z)
  return [lens.fx * dx + lens.cx, lens.fy * dy + lens.cy]
}

const quad = (c, x, y) => c[0] * x * x + c[1] * x * y + c[2] * y * y + c[3] * x + c[4] * y + c[5]

/** Where a line's record puts the partner of (u, v): the other picture's column on the same row. */
export function partnerOf(record, u, v) {
  const bands = record.bands
  let k = -1
  for (let i = 0; i < bands.length; i++) if (v >= bands[i].lo && v < bands[i].hi) { k = i; break }
  if (k < 0) k = v < bands[0].lo ? 0 : bands.length - 1
  return quad(bands[k].c, u, v)
}

/** The point (mm, left straightened camera) of a left column uLeft and right column uRight on row v; null when behind. */
export function pointOfPair(pair, uLeft, uRight, v) {
  const disparity = uLeft - pair.cxLeft - (uRight - pair.cxRight)
  if (!(disparity > 0)) return null
  const Z = (pair.f * pair.baseline) / disparity
  return [((uLeft - pair.cxLeft) * Z) / pair.f, ((v - pair.cy) * Z) / pair.f, Z]
}

/**
 * The single line's point seen at (u, v) in the left straightened picture: where that pixel's ray meets the sheet,
 * nearest in front of the camera. One camera is enough. null when the ray misses the sheet in front.
 */
export function pointOnSheet(pair, sheet, u, v) {
  const al = (u - pair.cxLeft) / pair.f, be = (v - pair.cy) / pair.f
  const [a, b, c, d, e, f] = sheet
  const A = a * be * be + b * be + c, B = d * be + e - al, C = f
  let Z
  if (Math.abs(A) < 1e-15) Z = -C / B
  else {
    const disc = B * B - 4 * A * C
    if (disc < 0) return null
    const s = Math.sqrt(disc)
    // The stable pair of roots; the nearest positive one is the sheet in front.
    const q = -0.5 * (B + Math.sign(B || 1) * s)
    Z = Math.min(...[q / A, C / q].filter((z) => Number.isFinite(z) && z > 0))
  }
  if (!(Z > 0) || !Number.isFinite(Z)) return null
  return [al * Z, be * Z, Z]
}
