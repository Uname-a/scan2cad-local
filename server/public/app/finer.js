// SPDX-License-Identifier: AGPL-3.0-only
// Places of a scan fused again finer than the rest (CAPTURE.md Y21): kept in
// the window for each project, marked on the scan in the frames' view
// (frameview.js), each a step under the scan's row that can be unticked, and
// sent with "Fuse again" (server capture/fuse.js finerOf).

import { t } from '../i18n.js'
import { len, tu } from '../lengths.js'

/** As the service has them (capture/fuse.js). */
export const MAX_PLACES = 12
export const MAX_REACH = 200
export const FINEST = 0.05

/** Each project's places: key → { spacing, places: [{ at, r, off }] }. */
const kept = new Map()
/** A project's places, begun at half its scan's own point distance. */
export function placesOf(key, spacing) {
  if (!kept.has(key)) kept.set(key, { spacing: Math.max(FINEST, Number(((spacing || 0.1) / 2).toPrecision(2))), places: [] })
  return kept.get(key)
}

/** What a take is given of them (fuse.fine), the ones unticked left out; null for none. */
export function fineFor(key) {
  const f = kept.get(key)
  const on = f?.places.filter((p) => !p.off) ?? []
  return on.length ? { spacing: f.spacing, places: on.map(({ at, r }) => ({ at, r })) } : null
}

/** A place as its step under the row says it. */
export const placeWords = (f, p) => tu('Finer at {at}, {r} mm round it: {mm} mm apart', { at: p.at.map((v) => len(v, 1)).join(', '), r: len(p.r, 1), mm: len(f.spacing, 2) })

/** Why these places cannot be fused with the rest at spacing, in words, or null. */
export function fineWrong(fine, spacing) {
  if (!fine || (fine.spacing >= FINEST && fine.spacing < spacing)) return null
  return t('The places marked finer have to be finer than the rest of the scan.')
}

/** Of points (x, y, z each) seen through project(i) → { x, y, depth } in pixels, the one a click at x, y means: the nearest to the eye of those within reach pixels; -1 for none. */
export function pointAt(n, project, x, y, reach = 6) {
  let best = -1
  let near = Infinity
  for (let i = 0; i < n; i++) {
    const p = project(i)
    if (!p || (p.x - x) ** 2 + (p.y - y) ** 2 > reach * reach || p.depth >= near) continue
    near = p.depth
    best = i
  }
  return best
}
