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
const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s[s.length >> 1] }

const BORNE = 0.5 // the share of a frame's centres an offset read from it must fit to be taken
const SHIFT_SPREAD = 0.35 // pixels: the most the lone partners' offsets may scatter (median distance) to be read

/** The offset the lone partners agree on, or null when too few or they scatter. */
function readShift(lone) {
  if (lone.length < 20) return null
  const off = median(lone.map((h) => h.off)), back = median(lone.map((h) => h.back))
  const spread = median(lone.map((h) => Math.abs(h.off - off)))
  return spread <= SHIFT_SPREAD ? { off, back } : null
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
 * - link: how far, in pixels, a centre may lie from one on the row before to be the same line (2);
 * - gap: how many rows with no centre a line may cross and stay one run (3);
 * - minRun: the fewest centres of a run that must fit its line (8: a shorter run, as where a step hides a line from
 *   the right camera, can fit a wrong line throughout);
 * - jump: the most a point's depth may change from one centre of a run to the next, in mm (2);
 * - centres: options for lineCentres (a header row or two is skipped by default).
 * Returns { points: Float32Array (x y z …), lines: Int16Array (which line of the section each came from),
 * counts: { left (centres in the left picture), placed, none (no partner, or a run too few of whose centres fit a
 * line), several (a run that fits two lines alike) } }.
 */
export function pointsOfFrame(cal, pictures, { near = 180, far = 440, tol = 1.5, search = 4, shift = null, link = 2, gap = 3, minRun = 8, jump = 2, centres = {} } = {}) {
  const { left, right, width, height, family } = pictures
  const opts = { rowFrom: 2, ...centres }
  const L = lineCentres(left, width, height, opts)
  const R = lineCentres(right, width, height, opts)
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
    for (let y = 0; y < height; y++) {
      const row = L[y]
      if (!row) continue
      for (const x of row) {
        counts.left++
        const [uL, v] = toStraight(cal.left, x, y)
        const p = pointOnSheet(pair, cal.single.left, uL, v)
        if (!p || p[2] < near || p[2] > far) { counts.none++; continue }
        // Confirmed where the right camera sees the same point on its line.
        const uR = (pair.f * (p[0] - pair.baseline)) / p[2] + pair.cxRight
        if (!measuredRight(uR, v)) { counts.none++; continue }
        out.push(p[0], p[1], p[2])
        which.push(0)
        counts.placed++
      }
    }
    return { points: Float32Array.from(out), lines: Int16Array.from(which), counts, family }
  }

  // Each left centre: every line of the section whose curve leads to a centre in the right picture, within the
  // depths, and back again by that line's own curve near this centre. The lines sit a steady fraction of a pixel to
  // a pixel or more off their curves, the same through a scan but not from scan to scan (CAPTURE.md Y106): so the
  // partners are first looked for within `search`, how far off they sit is read from the centres with only one, and
  // only then are they held to tol around that.
  const candidates = (uL, v) => {
    const hits = []
    section.forward.forEach((record, k) => {
      const uR = partnerOf(record, uL, v)
      const guess = pointOfPair(pair, uL, uR, v)
      if (!guess || guess[2] < near || guess[2] > far) return
      const m = measuredRight(uR, v, search)
      if (!m) return
      const back = partnerOf(section.backward[k], m[0], v) - uL
      if (Math.abs(back) > search) return
      hits.push({ k, uR: m[0], off: uR - m[0], back })
    })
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
