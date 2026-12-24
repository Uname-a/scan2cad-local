// SPDX-License-Identifier: AGPL-3.0-only
// A broken part made whole (broken.js, mirror.js wholeByMirror) stands out past
// its scan on purpose: the scan ends at the break, and the part was carried on.
// Held against the scan the review finds that end as material extra, and the
// break's own surface, which no whole part has, as scan off the part. Here the
// places that are so are told from those that are faults, and the share within
// tolerance is read again without the scan at the break. The review's own share
// stays as it is: this one is said beside it, never in its place.

/** A place this near the end of what the mirror matched is still at the break, mm: the review's boxes are cells across. */
const SLACK = 0.5
/** How far round a place a point named in it may lie, mm. */
const NEAR = 1

const AXES = ['x', 'y', 'z']
const inside = (p, box, pad) => [0, 1, 2].every((k) => p[k] >= box.min[k] - pad && p[k] <= box.max[k] + pad)

/**
 * Whether a place of the review (the engine's: { kind, box }) is the part carried on past the break. Only on a part
 * said to be broken, and only material the part has more than the scan: what the built-in route's mirror made, further
 * out than the scan of that side matched (profile.whole); or where the model said it inferred the missing piece
 * (finish.inferred, a point in each region).
 */
export function pastBreak(place, { broken, route, profile, agent } = {}) {
  if (!broken || place?.kind !== 'excess' || !place.box) return false
  const w = route === 'agent' ? null : profile?.whole
  if (w) {
    const i = AXES.indexOf(w.axis)
    const end = w.at - w.keep * w.matched
    return w.keep > 0 ? place.box.max[i] <= end + SLACK : place.box.min[i] >= end - SLACK
  }
  return route === 'agent' && (agent?.finish?.inferred ?? []).some((r) => Array.isArray(r.at) && r.at.length === 3 && inside(r.at, place.box, NEAR))
}

/**
 * The share within ±T of the scan outside the boxes given, from its deviation readings (deviation.js readDeviationPly):
 * { withinT, leftOutPct (of the scan, the share inside them) }, or null with nothing left. A reading with none of the
 * part near counts as off, as the review counts it.
 */
export function shareOutside({ positions, values }, boxes, T) {
  let left = 0
  let hits = 0
  for (let i = 0; i < values.length; i++) {
    const p = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]
    if (boxes.some((b) => inside(p, b, SLACK))) continue
    left++
    if (Math.abs(values[i]) <= T) hits++
  }
  if (!left) return null
  const r1 = (v) => Math.round(v * 10) / 10
  return { withinT: r1((100 * hits) / left), leftOutPct: r1((100 * (values.length - left)) / values.length) }
}
