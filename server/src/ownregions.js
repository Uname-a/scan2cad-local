// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The plan's regions with a tolerance of their own (SCANRULER-0.15.md SR6):
// a nut seat, a lug or a clip held at ±0.3 on a form read at ±1, or tighter
// than the part. reverse_body_review reads the scan in each region's box at
// its own T, and its verdict (target.regions.ownT) says each one's share
// there against the share it is held to. The part's one share hardly moves
// when such a region is fixed, so the app reads them too: the best part a
// run keeps is ranked by them first, and the report says which fell short.

const num = (x) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : null)

/**
 * A review's regions at their own T: [{ name, tolerance, target, got, met }],
 * got null where its box held no scan; [] where the plan has none.
 */
export function ownRegions(review) {
  const own = review?.target?.regions?.ownT
  if (!Array.isArray(own)) return []
  return own
    .filter((r) => r && typeof r.name === 'string' && num(r.tolerance) !== null)
    .map((r) => ({ name: r.name, tolerance: num(r.tolerance), target: num(r.target), got: num(r.got), met: r.met === true }))
}

/** A review's score as a part is ranked by: { withinT, T, regions?: { met, of } }, or null with no share read. */
export function partScore(review) {
  const withinT = num(review?.score?.withinT)
  if (withinT === null) return null
  const own = ownRegions(review)
  return { withinT, T: num(review?.tolerance), ...(own.length ? { regions: { met: own.filter((r) => r.met).length, of: own.length } } : {}) }
}

/**
 * Whether part a is better than part b, both read at one T: more regions
 * meeting their own T first, then the larger share within T, by more than
 * margin points. A part with no region read counts none met.
 */
export function partBetter(a, b, margin = 0) {
  const ra = a?.regions?.met ?? 0
  const rb = b?.regions?.met ?? 0
  if (ra !== rb) return ra > rb
  return Number(a?.withinT) > Number(b?.withinT) + margin
}

/** The regions short of their share at their own T: for the report and the log. */
export function regionsShort(regions) {
  return (regions ?? []).filter((r) => !r.met)
}
