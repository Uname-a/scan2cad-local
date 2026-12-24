// SPDX-License-Identifier: AGPL-3.0-only
// The Align box without the page (PARITY.md X7): its three rows as
// align_datum takes them, and what the engine's answer says of the origin.

/** The kinds of fitted element each row takes. */
export const TAKES = { face: ['plane'], line: ['line', 'cylinder', 'cone', 'plane'], zero: ['point', 'sphere', 'circle', 'plane', 'cylinder', 'cone', 'line'] }
/** How many points stand for one in each row. */
export const POINTS = { face: 3, line: 2, zero: 1 }
export const WAYS = ['z-', 'z+', 'y-', 'y+', 'x-', 'x+']

/** A row that holds enough: an element, all its points, or a flat region's plane. */
export const filled = (row, which) => row?.element !== undefined || row?.plane !== undefined || row?.points?.length === POINTS[which]
const slot = (row, which) => (row.element !== undefined ? { element: row.element } : row.plane ? { plane: row.plane } : which === 'zero' ? { point: row.points[0] } : { points: row.points })

/**
 * What align_datum is asked for the rows as they stand, or null: nothing filled, or a line with no face to lie by. rows:
 * { face, line, zero }, each null or { element } | { points } | { plane }, the first two with way ('z-', …).
 */
export function datumArgs({ face, line, zero }) {
  const [f, l, z] = [filled(face, 'face'), filled(line, 'line'), filled(zero, 'zero')]
  if (!f && !z) return null
  return {
    ...(f ? { primary: slot(face, 'face'), primaryAxis: face.way } : {}),
    ...(f && l ? { secondary: slot(line, 'line'), secondaryAxis: line.way } : {}),
    ...(z ? { origin: slot(zero, 'zero') } : {}),
  }
}

/** The ways left for the line: not along the axis the face looks along. */
export const waysLeft = (way) => WAYS.filter((w) => w[0] !== way?.[0])

/** What the answer says beyond the turn: [{ kind: 'held', set: 'Y', at: [x, y, z] } | { kind: 'middle', axes: 'X, Y' } | { kind: 'larger', offset, times }]. */
export function notesOf(json) {
  const names = (list) => (list ?? []).map((a) => a.toUpperCase()).join(', ')
  const out = []
  if (json?.origin?.note && json.origin.at) out.push({ kind: 'held', set: names(json.origin.set), at: json.origin.at })
  if (json?.centred?.length) out.push({ kind: 'middle', axes: names(json.centred) })
  if (json?.parallelFace) out.push({ kind: 'larger', offset: json.parallelFace.offset, times: json.parallelFace.times })
  return out
}
