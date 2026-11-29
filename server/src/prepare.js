// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Prepare the scan before modelling: keep only what lies inside a box (a
// turntable, putty or the table cut away), smooth the scan's scatter, and
// fill its holes up to a size. Set in the 3D view while a job waits for its
// axes, and shown at once by running to that wait again.
//
// The box is drawn in the axes the run left the part in, but kept as its
// eight corners in the scan file's own coordinates (as hints are), so it
// stays on the same stretch of scan when the part is run in other axes or
// units: each run cuts at the box its corners make in that run's axes.

import { toFile, toRun } from './hints.js'

/** The texture smoothing: bumps up to this across (mm) go, a knurl's or a lettering's strokes… */
const TEXTURE_SIZE = 3
/** …and no point moves further than this (mm): a moulded logo stands 0.3 to 0.7 mm. */
const TEXTURE_LIMIT = 0.8

export const SMOOTH = {
  none: null,
  // mesh_smooth: the scatter evened out, sharp edges kept, no point moved further than limit (mm).
  light: { keepEdges: true, limit: 0.05 },
  medium: { keepEdges: true, limit: 0.15 },
  // A textured or lettered surface (a grip's stipple, a moulded logo): bumps up to size across taken down to the surface
  // under them, which the part is drawn without. Edges are not kept: kept, a logo's steep sides are edges and the
  // texture stays (on the toy grip of 2026-11-29 its worst tenth read as rough as before); so the part's own sharp
  // edges round off by up to the limit too.
  texture: { keepEdges: false, limit: TEXTURE_LIMIT, size: TEXTURE_SIZE },
}

/** What a smoothing did, for the run's preparation steps: { step, note }. */
export function smoothWords(level) {
  const s = SMOOTH[level]
  if (!s) return null
  if (level === 'texture') {
    return {
      step: `smoothed the scan's texture away (bumps up to ${s.size} mm across, no point moved more than ${s.limit} mm)`,
      note: 'texture and moulded lettering taken down to the surface under them; sharp edges rounded off by up to as much',
    }
  }
  return { step: `smoothed the scan (${level}: no point moved more than ${s.limit} mm)`, note: 'scatter evened out; sharp edges kept as scanned' }
}

const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(Number(x)))
const corners = ({ min, max }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]])
const round = (v) => v.map((x) => Number(x.toFixed(4)))

/**
 * The prepare settings as the page sends them — { box: { min, max } (the
 * run's axes, mm) or null, smooth: none | light | medium | texture, fillHolesMm } —
 * checked and kept: the box as corners in the file's coordinates.
 */
export function makePrepare(input, frame) {
  const out = { box: null, smooth: 'none', fillHolesMm: null }
  if (input?.box) {
    const { min, max } = input.box
    if (!finite3(min) || !finite3(max)) throw new Error('The box needs its lowest and highest corners.')
    const lo = min.map(Number)
    const hi = max.map(Number)
    if (lo.some((x, i) => !(hi[i] - x > 0.1))) throw new Error('The box has to be more than 0.1 mm across every way.')
    out.box = corners({ min: lo, max: hi }).map((c) => round(toFile(c, frame)))
  }
  const s = String(input?.smooth ?? 'none')
  if (!(s in SMOOTH)) throw new Error(`Smoothing is one of ${Object.keys(SMOOTH).join(', ')}.`)
  out.smooth = s
  if (input?.fillHolesMm !== null && input?.fillHolesMm !== undefined && input?.fillHolesMm !== '') {
    const f = Number(input.fillHolesMm)
    if (!(f >= 0 && f <= 100)) throw new Error('Fill holes up to 0 to 100 mm across.')
    out.fillHolesMm = f
  }
  return out
}

/** The box in a run's axes: the box its kept corners make there. Null without one. */
export function boxInRun(prep, frame) {
  if (!prep?.box?.length || !frame) return null
  const pts = prep.box.map((c) => toRun(c, frame))
  return {
    min: round([0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k])))),
    max: round([0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])))),
  }
}

/** The settings as the page shows them, in a run's axes. */
export function prepareInRun(prep, frame) {
  if (!prep) return null
  return { box: boxInRun(prep, frame), smooth: prep.smooth ?? 'none', fillHolesMm: prep.fillHolesMm ?? null, marks: prep.marks ? { marked: prep.marks.marked, of: prep.marks.of } : null }
}

const PLANE = ['YZ', 'XZ', 'XY'] // the plane square to x, y, z

/**
 * The cuts that keep only what lies inside box, for a scan within bounds:
 * one mesh_cut per side of the box that falls inside the scan.
 */
export function boxCuts(box, bounds) {
  if (!box || !bounds) return []
  const cuts = []
  for (let k = 0; k < 3; k++) {
    if (box.min[k] > bounds.min[k]) cuts.push({ plane: PLANE[k], offset: box.min[k], keep: 'plus', cap: false })
    if (box.max[k] < bounds.max[k]) cuts.push({ plane: PLANE[k], offset: box.max[k], keep: 'minus', cap: false })
  }
  return cuts
}

const xyz = (v) => `(${v.map((x) => x.toFixed(1)).join(', ')})`

/** The box as words, for the report and the log. */
export function describeBox(box) {
  return `${xyz(box.min)} to ${xyz(box.max)} mm`
}
