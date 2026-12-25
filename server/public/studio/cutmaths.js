// SPDX-License-Identifier: AGPL-3.0-only
// "Sketch from the scan's cut" without the page (PARITY.md X12): where the cut
// lies as its plane is dragged or turned, what the engine is asked to fit, and
// what it is asked to make.

import { turned } from './handlemath.js'

/** Ends of the cut's lines nearer than this are joined before the fit, mm: a scan has holes. */
export const CLOSE_GAPS = 0.5
/** What the engine fits by where it is told nothing. */
export const DETAIL = 0.5
/** A half profile's sheet, from the axis out: farther than any part goes. */
const FAR = 100000

const along = (p, d, k) => p.map((x, i) => x + d[i] * k)

/** The frame of a plane, moved along its normal; a frame through an axis (its own V) turned about it instead, from the angle it is known at. */
export function frameAt(frame, { at = 0, turn = 0 } = {}) {
  if (!turn) return { ...frame, origin: along(frame.origin, frame.normal, at) }
  const about = { centre: [0, 0, 0], axis: frame.basisV }
  const way = (d) => turned(d, about, turn)
  return { origin: frame.origin, basisU: way(frame.basisU), basisV: frame.basisV, normal: way(frame.normal) }
}

/** The corners of a box as they lie along a direction from a place: { least, most }. */
export function reachAlong({ min, max }, origin, dir) {
  const k = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => dir.reduce((s, d, i) => s + d * ((n & (1 << i) ? max[i] : min[i]) - origin[i]), 0))
  return { least: Math.min(...k), most: Math.max(...k) }
}

/** The levels as they are cut: each once, the lowest first; the plane where none is kept. */
export const levelsOf = (levels, at) => [...new Set((levels.length ? levels : [at]).map((v) => Math.round(v * 1000) / 1000 + 0))].sort((a, b) => a - b)

/**
 * What the engine is asked for to show what would be fitted. how: { plane, at (each level), detail, tolerance }. Not for
 * a band, which it reads only into a sketch.
 */
export const askFit = ({ plane, offsets, detail = DETAIL, tolerance }) => ({ plane, offsets, pieces: true, tolerance, closeGaps: CLOSE_GAPS, ...(detail === DETAIL ? {} : { detail }) })

/**
 * The calls that make the sketch, the first the feature, the others its further levels: [{ tool, args }], sketch: filled in
 * with the feature's number. how: { plane, offsets (from the plane, the lowest first), inside (mm the scan is read off the
 * first), band (mm either side) or null, half, detail, tolerance, accept }.
 */
export function makeCalls({ plane, offsets, inside = 0, band = null, half = false, detail = DETAIL, tolerance, accept = false }) {
  const fit = {
    chains: 'all',
    closeGaps: CLOSE_GAPS,
    tolerance,
    ...(detail === DETAIL ? {} : { detail }),
    ...(band ? { through: { depth: [-band, band] } } : {}),
    ...(half ? { within: { min: [0, -FAR], max: [FAR, FAR] } } : {}),
    ...(accept ? { accept: { sigmas: 3 } } : {}),
  }
  const [first, ...rest] = offsets
  // A coordinate plane is named by its coordinate, another by how far off it the sketch stands: both its offset.
  const at = { ...plane, ...(first ? { offset: first } : {}) }
  return [
    { tool: 'reverse_feature_add', args: { feature: { kind: 'sketch', plane: at, sketch: { fit: { ...fit, ...(inside && !band ? { level: inside } : {}) } } } } },
    // A wall that stands straight up through both levels is one line: what lies on it goes to it.
    ...rest.map((v) => ({ tool: 'reverse_sketch_edit', args: { add: { fit: { ...fit, level: Math.round((v - first) * 1000) / 1000, share: tolerance } } } })),
  ]
}

/** What of a sketch (the engine's, whole) is not the scan's own: { fitted, drawn: pieces, sized: relations and dimensions but joined ends }. */
export function ownWork({ sketch, fitted = {} }) {
  const all = sketch?.entities ?? []
  const of = all.filter((e) => fitted[e.id] !== undefined).length
  return { fitted: of, drawn: all.length - of, sized: (sketch?.constraints ?? []).filter((c) => c.kind !== 'coincident').length }
}

/** A fitted piece as places on its sheet; half: only what lies on the side u is counted to. */
export function piecePlaces(p, half = false) {
  const c = p.center ?? p.c
  const r = p.radius ?? p.r
  const pts = p.kind === 'line' ? [p.a, p.b] : c ? Array.from({ length: 49 }, (_, i) => (p.start ?? 0) + ((p.sweep ?? 2 * Math.PI) * i) / 48).map((a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]) : []
  if (!half) return [pts]
  const runs = []
  let run = null
  pts.forEach((q, i) => {
    const was = pts[i - 1]
    if (was && was[0] < 0 !== q[0] < 0) {
      const k = was[0] / (was[0] - q[0])
      const on = [0, was[1] + (q[1] - was[1]) * k]
      if (run) run.push(on), (run = null)
      else runs.push((run = [on]))
    }
    if (q[0] < 0) return
    if (!run) runs.push((run = []))
    run.push(q)
  })
  return runs.filter((x) => x.length > 1)
}
