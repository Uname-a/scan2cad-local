// SPDX-License-Identifier: AGPL-3.0-only
// Two parts in two live views (STUDIO.md W57; app/twoviews.js draws them): what
// each side loads, how the two lie to each other, where each is drawn, and the
// scale both are coloured on. Apart from three.js, so it can be tested in Node.
//
// Both are drawn by one camera on one canvas, so there is no second camera to
// keep in step: turning over either half turns both. Side by side, each has a
// half of one size, so the camera sees both alike. One over the other, each has
// the whole view and is cut off at the line between them.

/** What a side loads, by its part and version ({ job, n }; n 'now' or a number): the service's addresses (server versions.js versionSide). */
export function sideFiles({ job, n }, facts = null) {
  const at = `/api/jobs/${encodeURIComponent(job)}/versions/${encodeURIComponent(n)}`
  return { facts: `${at}/side`, part: `${at}/stl`, readings: facts && !facts.readings ? null : `${at}/reference` }
}

const flat = (m) => [...m.rotation, ...m.translation]

/**
 * How the second part lies to the first, from their facts:
 * - 'same': one scan, laid in the same axes. Drawn as they are.
 * - 'moved': one scan, laid in other axes. matrix (4×4, by rows) brings the second to the first's axes by way of the scan.
 * - 'other': built on other scans, or on one scan read in other units: each in its own axes, which need not be the same.
 * - 'unknown': an older part, whose record does not say.
 */
export function howTheyLie(a, b) {
  // A part's own versions are of its own scan, where an older record does not name it.
  const named = a.scan && b.scan
  if (named ? a.scan !== b.scan : a.job !== b.job) return { kind: named ? 'other' : 'unknown', matrix: null }
  if (!a.frame || !b.frame) return { kind: 'unknown', matrix: null }
  if ((a.frame.mmPerUnit ?? 1) !== (b.frame.mmPerUnit ?? 1)) return { kind: 'other', matrix: null }
  const [fa, fb] = [flat(a.frame), flat(b.frame)]
  if (fa.every((v, i) => Math.abs(v - fb[i]) < (i < 9 ? 1e-5 : 1e-3))) return { kind: 'same', matrix: null }
  // Into the scan's own coordinates by the second's frame turned back, then by the first's: p = Ra·Rbᵀ·(q − tb) + ta.
  const [A, B, ta, tb] = [a.frame.rotation, b.frame.rotation, a.frame.translation, b.frame.translation]
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[3 * i] * B[3 * j] + A[3 * i + 1] * B[3 * j + 1] + A[3 * i + 2] * B[3 * j + 2]))
  const rows = R.map((r, i) => [...r, ta[i] - (r[0] * tb[0] + r[1] * tb[1] + r[2] * tb[2])])
  return { kind: 'moved', matrix: [...rows.flat(), 0, 0, 0, 1] }
}

/** The line, as a share of the width: never so near an edge that it cannot be taken hold of again. */
export const holdLine = (at) => Math.min(0.98, Math.max(0.02, Number.isFinite(at) ? at : 0.5))

/**
 * Where each part is drawn in a view w × h (px, from its top left), and what of it is shown: { a, b, aspect }, each
 * { view: [x, y, w, h], shown: [x, y, w, h] }. mode 'beside' or 'over', the line at a share of the width (over only).
 */
export function panes(mode, w, h, line = 0.5) {
  if (mode === 'over') {
    const cut = Math.round(holdLine(line) * w)
    const view = [0, 0, w, h]
    return { a: { view, shown: [0, 0, cut, h] }, b: { view, shown: [cut, 0, w - cut, h] }, aspect: w / h }
  }
  // Two halves of one size, the odd pixel left between them.
  const half = Math.max(1, Math.floor(w / 2))
  const [l, r] = [[0, 0, half, h], [w - half, 0, half, h]]
  return { a: { view: l, shown: l }, b: { view: r, shown: r }, aspect: half / h }
}

/** How far across the camera's picture a pointer at x is, 0 to 1: the same in either half, side by side. */
export function acrossView(mode, w, x) {
  const { a, b } = panes(mode, w, 1)
  const [from, , wide] = (mode === 'over' || x < w / 2 ? a : b).view
  return (x - from) / wide
}

/**
 * One scale for both: { T, R, sameT }. T the tighter of the two tolerances, so that green says the same of each; R the
 * wider of the ranges that show each one's spread (deviation.js defaultRange, given as rangeOf(values, T)). Null where
 * neither has readings or a tolerance.
 */
export function oneScale(a, b, rangeOf) {
  const both = [a, b].filter((s) => s.values?.length && s.T > 0)
  if (!both.length) return null
  const T = Math.min(...both.map((s) => s.T))
  return { T, R: Math.max(...both.map((s) => rangeOf(s.values, T))), sameT: both.every((s) => s.T === T) }
}
