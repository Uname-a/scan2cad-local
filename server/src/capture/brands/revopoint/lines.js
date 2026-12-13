// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Points from the scanner's own pictures (CAPTURE.md Y106, Y29): a laser
// frame's line centres in the left picture, each paired with its partner in
// the right by the scanner's own curves (calibration.js), and the point worked
// out from where the line is seen in both. The curve only names the line: the
// point comes from the two measured places, which is how Revo Scan's points fit
// the curves to half a pixel and not exactly (docs/capture-frames-file.md).
// The single line needs no partner: its sheet is known, so one camera places
// the point; the right picture only confirms it.
//
// A laser frame (camera.js, the laser type) is two 8-bit pictures of 1600 ×
// 1200, the left above the right; byte 18 of the first row says which lines
// were lit.
//
// Read for your own use (CAPTURE.md decision 1); nothing built on it goes to a
// client before the lawyer's read (Y2).

import { lineCentres, centreAt } from '../../centres.js'
import { sectionFor, toStraight, toRaw, partnerOf, pointOfPair, pointOnSheet } from './calibration.js'

const SINGLE = 2
const median = (xs) => { const s = Float64Array.from(xs).sort(); return s[s.length >> 1] }

const BORNE = 0.5 // the share of a frame's centres an offset read from it must fit to be taken
const SHIFT_SPREAD = 0.35 // pixels: the most the lone partners' offsets may scatter (median distance) to be read

/** The offset the lone partners agree on, or null when too few or they scatter. */
function readShift(lone) {
  if (lone.length < 20) return null
  const off = median(lone.map((h) => h.off)), back = median(lone.map((h) => h.back))
  const spread = median(lone.map((h) => Math.abs(h.off - off)))
  return spread <= SHIFT_SPREAD ? { off, back } : null
}

/**
 * The point on a sheet X = q(Y, Z) seen at (uL, v) in the left picture and at uR in the right: the least squares of
 * the three pixel misses over the sheet's (Y, Z), from `start`, by a few Gauss-Newton steps.
 */
function onSheetSeenTwice(pair, s, uL, v, uR, start) {
  const { f, cxLeft, cxRight, cy, baseline } = pair
  let Y = start[1], Z = start[2]
  for (let it = 0; it < 6; it++) {
    const X = s[0] * Y * Y + s[1] * Y * Z + s[2] * Z * Z + s[3] * Y + s[4] * Z + s[5]
    const dXdY = 2 * s[0] * Y + s[1] * Z + s[3], dXdZ = s[1] * Y + 2 * s[2] * Z + s[4]
    // misses, and their slopes in Y and Z
    const r = [(f * X) / Z + cxLeft - uL, (f * Y) / Z + cy - v, (f * (X - baseline)) / Z + cxRight - uR]
    const J = [
      [(f * dXdY) / Z, (f * dXdZ) / Z - (f * X) / (Z * Z)],
      [f / Z, (-f * Y) / (Z * Z)],
      [(f * dXdY) / Z, (f * dXdZ) / Z - (f * (X - baseline)) / (Z * Z)],
    ]
    let a = 0, b = 0, c = 0, g0 = 0, g1 = 0
    for (let i = 0; i < 3; i++) { a += J[i][0] ** 2; b += J[i][0] * J[i][1]; c += J[i][1] ** 2; g0 += J[i][0] * r[i]; g1 += J[i][1] * r[i] }
    const det = a * c - b * b
    if (!(Math.abs(det) > 1e-18)) return null
    const dY = (c * g0 - b * g1) / det, dZ = (a * g1 - b * g0) / det
    Y -= dY
    Z -= dZ
    if (Math.abs(dY) + Math.abs(dZ) < 1e-9) break
  }
  const X = s[0] * Y * Y + s[1] * Y * Z + s[2] * Z * Z + s[3] * Y + s[4] * Z + s[5]
  return Number.isFinite(X + Y + Z) && Z > 0 ? [X, Y, Z] : null
}

/** A laser frame's two pictures and its line family: { left, right, width, height, family }. */
export function laserPictures(frame, width = 1600, height = 1200) {
  const n = width * height
  if (frame.length < 2 * n) throw Object.assign(new Error(`A laser frame of ${frame.length} bytes, not ${2 * n}.`), { code: 'frame-short' })
  return { left: frame.subarray(0, n), right: frame.subarray(n, 2 * n), width, height, family: frame[18] }
}

/**
 * The points of one laser frame, in mm in the left straightened camera.
 * pictures: { left, right, width, height, family } (laserPictures). Options:
 * - near, far: the depths a point may lie between (180 and 440 mm: the scanner's range, a little either side);
 * - tol: how far, in pixels, the right picture's centre may lie from where the curve puts it, once the frame's own
 *   offset from the curves is allowed for (1.5);
 * - search: how far partners are first looked for, to read that offset (4 pixels);
 * - shift: that offset as known from frames before, { off, back } in pixels (forward and back): used when this
 *   frame cannot read its own (too few centres, or a reading most of them do not bear out); none at first. The
 *   offset used is returned as `shift`, for the next frame of the same family;
 * - single: how a single-line point is placed: 'stereo' (the default), from the two pictures alone, the sheet only
 *   finding the partner; 'sheet', where the left camera's ray meets the line's sheet, as Revo Scan's points show it
 *   does; or 'both', on the sheet where both cameras' views agree best. The left camera and the laser are only some
 *   48 mm apart, so on the sheet a drift of 0.03 mm in the laser moves a point a few tenths along its ray; and in two
 *   saved scans Revo Scan's single-line points lay a steady 0.12 to 0.13 mm beyond the surface its other lines made
 *   (CAPTURE.md Y106). From both pictures, the single line agrees with the other lines;
 * - link: how far, in pixels, a centre may lie from one on the row before to be the same line (2);
 * - gap: how many rows with no centre a line may cross and stay one run (3);
 * - minRun: the fewest centres of a run that must fit its line (8: a shorter run, as where a step hides a line from
 *   the right camera, can fit a wrong line throughout);
 * - jump: the most a point's depth may change from one centre of a run to the next, in mm (2);
 * - centres: options for lineCentres (a header row or two is skipped by default);
 * - found: the two pictures' centres when already found (on the graphics card, compute.js cardCentres), as
 *   lineCentres gives them, with the same options.
 * Returns { points: Float32Array (x y z …), lines: Int16Array (which line of the section each came from),
 * counts: { left (centres in the left picture), placed, none (no partner, or a run too few of whose centres fit a
 * line), several (a run that fits two lines alike) } }.
 */
export function pointsOfFrame(cal, pictures, { near = 180, far = 440, tol = 1.5, search = 4, shift = null, single = 'stereo', link = 2, gap = 3, minRun = 8, jump = 2, centres = {}, found = null } = {}) {
  const { left, right, width, height, family } = pictures
  const opts = { rowFrom: 2, ...centres }
  const [L, R] = found ?? [lineCentres(left, width, height, opts), lineCentres(right, width, height, opts)]
  const pair = cal.pair
  const out = [], which = []
  const counts = { left: 0, placed: 0, none: 0, several: 0 }
  const section = family === SINGLE ? null : sectionFor(cal, family)
  if (family !== SINGLE && !section) return { points: new Float32Array(0), lines: new Int16Array(0), counts, family, unknown: true }
  if (family === SINGLE && !cal.single) return { points: new Float32Array(0), lines: new Int16Array(0), counts, family, unknown: true }

  // Where (uRight, v) of the right straightened picture is measured: the right picture's own line crossing there.
  const measuredRight = (uR, v, within = tol) => {
    const [xr, yr] = toRaw(cal.right, uR, v)
    if (!(yr >= 0 && yr < height - 1 && xr >= 0 && xr < width)) return null
    const x = centreAt(R, xr, yr, within)
    if (x === null) return null
    return toStraight(cal.right, x, yr)
  }

  if (family === SINGLE) {
    // Each left centre placed on the sheet; its partner looked for where the right camera sees that point, within
    // `search`, and held to tol around the frame's own offset (read as for the other lines).
    const found = []
    for (let y = 0; y < height; y++) {
      const row = L[y]
      if (!row) continue
      for (const x of row) {
        counts.left++
        const [uL, v] = toStraight(cal.left, x, y)
        const p = pointOnSheet(pair, cal.single.left, uL, v)
        if (!p || p[2] < near || p[2] > far) { counts.none++; continue }
        const uR = (pair.f * (p[0] - pair.baseline)) / p[2] + pair.cxRight
        const m = measuredRight(uR, v, search)
        if (!m) { counts.none++; continue }
        found.push({ uL, v, p, uRm: m[0], off: uR - m[0], back: 0 })
      }
    }
    const known = shift ?? { off: 0, back: 0 }
    const read = readShift(found)
    const sits = read && found.filter((c) => Math.abs(c.off - read.off) <= tol).length >= BORNE * counts.left ? read : known
    for (const c of found) {
      if (Math.abs(c.off - sits.off) > tol) { counts.none++; continue }
      const q = single === 'sheet' ? c.p : single === 'stereo' ? pointOfPair(pair, c.uL, c.uRm, c.v) : onSheetSeenTwice(pair, cal.single.left, c.uL, c.v, c.uRm, c.p)
      if (!q || q[2] < near || q[2] > far) { counts.none++; continue }
      out.push(q[0], q[1], q[2])
      which.push(0)
      counts.placed++
    }
    return { points: Float32Array.from(out), lines: Int16Array.from(which), counts, family, shift: sits }
  }

  // Each left centre: every line of the section whose curve leads to a centre in the right picture, within the
  // depths, and back again by that line's own curve near this centre. The lines sit a steady fraction of a pixel to
  // a pixel or more off their curves, the same through a scan but not from scan to scan (CAPTURE.md Y106): so the
  // partners are first looked for within `search`, how far off they sit is read from the centres with only one, and
  // only then are they held to tol around that.
  const nearDisparity = (pair.f * pair.baseline) / far, farDisparity = (pair.f * pair.baseline) / near
  const candidates = (uL, v) => {
    const hits = []
    const forward = section.forward
    for (let k = 0; k < forward.length; k++) {
      const uR = partnerOf(forward[k], uL, v)
      // In the depth window: the disparity between its two ends (the same test as the point's depth, with no point made).
      const disparity = uL - pair.cxLeft - (uR - pair.cxRight)
      if (!(disparity >= nearDisparity && disparity <= farDisparity)) continue
      const m = measuredRight(uR, v, search)
      if (!m) continue
      const back = partnerOf(section.backward[k], m[0], v) - uL
      if (Math.abs(back) > search) continue
      hits.push({ k, uR: m[0], off: uR - m[0], back })
    }
    return hits
  }
  // A line in the left picture is a run of centres from row to row. One centre alone may fit two lines; the run is
  // named by its centres' vote, so a stray fit does not name it, and a run few of whose centres fit any line (a
  // surface out of range, a reflection) is dropped.
  // A run carries on over a few rows with no centre (a dark spot, a missed row), by its last place.
  const runs = []
  let open = []
  for (let y = 0; y < height; y++) {
    const row = L[y]
    if (!row) continue
    open = open.filter((run) => y - run.last <= gap + 1)
    row.forEach((x, i) => {
      counts.left++
      const [uL, v] = toStraight(cal.left, x, y)
      let run = null, best = Infinity
      for (const r of open) {
        const d = Math.abs(r.x - x)
        if (r.last !== y && d <= link * (y - r.last) && d < best) { best = d; run = r }
      }
      if (!run) { run = { centres: [], last: -1, x }; runs.push(run); open.push(run) }
      run.last = y
      run.x = x
      run.centres.push({ uL, v, width: L.widths[y][i], hits: candidates(uL, v) })
    })
  }
  // How far off the lines sit in this frame: given, or read from the centres with a single partner. A true offset is
  // the same for all of them; partners found by chance (a surface out of range) scatter over the whole search, and
  // then none is taken.
  const known = shift ?? { off: 0, back: 0 }
  let sits = readShift(runs.flatMap((run) => run.centres.filter((c) => c.hits.length === 1).map((c) => c.hits[0]))) ?? known
  // And a line has a stand-in some lines away (the lines are evenly spaced and meet near the cameras' plane): a
  // surface out of range pairs whole lines with their stand-ins, all at one false offset. A true offset is borne out
  // by most of the frame's centres, a false one by a third or so: one read here that half do not bear out is not taken.
  const fits = (h) => Math.abs(h.off - sits.off) <= tol && Math.abs(h.back - sits.back) <= tol
  if (sits !== known) {
    let borne = 0
    for (const run of runs) for (const c of run.centres) if (c.hits.some(fits)) borne++
    if (borne < BORNE * counts.left) sits = known
  }
  for (const run of runs) for (const c of run.centres) c.hits = c.hits.filter((h) => Math.abs(h.off - sits.off) <= tol && Math.abs(h.back - sits.back) <= tol)
  for (const run of runs) {
    const votes = new Map()
    for (const c of run.centres) for (const h of c.hits) votes.set(h.k, (votes.get(h.k) ?? 0) + 1)
    const ranked = [...votes].sort((a, b) => b[1] - a[1])
    const [k, n] = ranked[0] ?? [-1, 0]
    const second = ranked[1]?.[1] ?? 0
    if (n < minRun || n < run.centres.length / 2) { counts.none += run.centres.length; continue }
    if (second > n / 2) { counts.several += run.centres.length; continue }
    // A centre much wider than its run's own (another line fallen on the same pixels, as at a step) is a blend of the
    // two: dropped.
    const usual = median(run.centres.map((c) => c.width))
    const placed = []
    for (const c of run.centres) {
      if (c.width > Math.max(usual + 1, 1.25 * usual)) { counts.none++; continue }
      const h = c.hits.find((hit) => hit.k === k)
      const p = h && pointOfPair(pair, c.uL, h.uR, c.v)
      if (!p || p[2] < near || p[2] > far) counts.none++
      else placed.push(p)
    }
    // Where the run strays onto another line for a few rows (a step in the surface lines the two up), its depth
    // jumps: the run is cut there, and a piece shorter than minRun is dropped.
    for (let i = 0; i < placed.length;) {
      let j = i + 1
      while (j < placed.length && Math.abs(placed[j][2] - placed[j - 1][2]) <= jump) j++
      if (j - i < minRun) counts.none += j - i
      else for (let m = i; m < j; m++) {
        out.push(placed[m][0], placed[m][1], placed[m][2])
        which.push(k)
        counts.placed++
      }
      i = j
    }
  }
  return { points: Float32Array.from(out), lines: Int16Array.from(which), counts, family, shift: sits }
}
