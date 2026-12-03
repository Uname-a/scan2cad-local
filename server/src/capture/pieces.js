// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part scanned in pieces, taken from a scanner's program (CAPTURE.md Y14):
// several scans become one job. To make a part, the pieces are merged before
// it is modelled (pieces.js): each placed on the first by the markers its
// scan saw, where it shares three with the first or both fit a marker frame
// measured once (a global-marker frame, K27), else by the shape the two share,
// as any pieces job does. Scans of one project already stand in one frame and
// are left to their files' own placing.
//
// Only marker positions are used here, as the brand reads them
// (Brand.markersOf, Brand.frameOf): never a brand's file format.

import { compose, fitDots, invert } from '../cloud/register.js'

/** Markers a scan must share with a frame to be placed on it: among a frame's many, a few match by chance. */
export const FRAME_MIN = 6
/** Point pairs given for a piece: a pose needs three; more, spread over its markers, hold it as well. */
export const MOST_PAIRS = 12

/** A point moved by a 4×4 pose, column by column (register.js). */
const moved = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]].map((v) => +v.toFixed(4))

/** Up to MOST_PAIRS of a piece's markers, spread through its list. */
function spread(markers) {
  if (markers.length <= MOST_PAIRS) return markers
  const step = markers.length / MOST_PAIRS
  return Array.from({ length: MOST_PAIRS }, (_, i) => markers[Math.floor(i * step)])
}

/**
 * pieces: [{ name (its file's name in the job), project (the program's project it came from), markers: [[x, y, z]] |
 * null }], the first the one the others are placed on; frame: [[x, y, z]] | null, a marker frame they were scanned on.
 * Returns { pairs: { [name]: [{ other, mesh }] } | null (pieces.js checkPiecePairs), placed: [{ name, by: 'first' |
 * 'project' | 'markers' | 'frame' | 'shape', matched, rms }] }.
 */
export function piecePairsByMarkers(pieces, frame = null) {
  const [first, ...others] = pieces
  const ok = (f, least) => f && !f.ambiguous && f.matched >= least
  const has = (p) => Array.isArray(p.markers) && p.markers.length >= 3
  const onFrame = (p) => (frame?.length >= 3 && has(p) ? fitDots(p.markers, frame) : null)
  const firstOnFrame = onFrame(first)
  const pairs = {}
  const placed = [{ name: first.name, by: 'first', matched: null, rms: null }]
  for (const p of others) {
    if (p.project && p.project === first.project) {
      placed.push({ name: p.name, by: 'project', matched: null, rms: null })
      continue
    }
    let T = null
    let said = { by: 'shape', matched: null, rms: null }
    const direct = has(p) && has(first) ? fitDots(p.markers, first.markers) : null
    if (ok(direct, 3)) {
      T = direct.T
      said = { by: 'markers', matched: direct.matched, rms: +direct.rms.toFixed(4) }
    } else if (ok(firstOnFrame, FRAME_MIN)) {
      const f = onFrame(p)
      if (ok(f, FRAME_MIN)) {
        // The piece into the frame, then out of it into the first's.
        T = compose(invert(firstOnFrame.T), f.T)
        said = { by: 'frame', matched: f.matched, rms: +Math.max(f.rms, firstOnFrame.rms).toFixed(4) }
      }
    }
    if (T) pairs[p.name] = spread(p.markers).map((c) => ({ other: c.map((v) => +v.toFixed(4)), mesh: moved(T, c) }))
    placed.push({ name: p.name, ...said })
  }
  return { pairs: Object.keys(pairs).length ? pairs : null, placed }
}
