// SPDX-License-Identifier: AGPL-3.0-only
// A broken part made whole (broken.js, mirror.js wholeByMirror) stands out past
// its scan on purpose: the scan ends at the break, and the part was carried on.
// Held against the scan the review finds that end as material extra, and the
// break's own surface, which no whole part has, as scan off the part. Here the
// places that are so are told from those that are faults, and the share within
// tolerance is read again without the scan at the break. The review's own share
// stays as it is: this one is said beside it, never in its place. The run and
// Studio's Review (studio.js) both mark by markCarried.

import { snappedTeeth } from './gears.js'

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
 * (finish.inferred, a point in each region). A gear's teeth that had snapped off are whole on the gear, made of the
 * others (gears.js): there too, whichever way the rest was made.
 */
export function pastBreak(place, { broken, route, profile, agent } = {}) {
  if (!broken || place?.kind !== 'excess' || !place.box) return false
  if (route !== 'agent' && (profile?.gears ?? []).some((g) => onSnapped(g, place))) return true
  const w = route === 'agent' ? null : profile?.whole
  if (w) {
    const i = AXES.indexOf(w.axis)
    const end = w.at - w.keep * w.matched
    return w.keep > 0 ? place.box.max[i] <= end + SLACK : place.box.min[i] >= end - SLACK
  }
  return route === 'agent' && (agent?.finish?.inferred ?? []).some((r) => Array.isArray(r.at) && r.at.length === 3 && inside(r.at, place.box, NEAR))
}

/** Whether a place lies where a gear's snapped teeth stand: its point out past the root circle, all of its box within them. */
function onSnapped(gear, { at, box }) {
  if (!gear.at || !Array.isArray(at)) return false
  const rel = at.map((v, k) => v - gear.at.origin[k])
  const h = rel.reduce((s, v, k) => s + v * gear.at.dir[k], 0)
  const out = Math.sqrt(Math.max(0, rel.reduce((s, v) => s + v * v, 0) - h * h))
  return out >= gear.rootDiameter / 2 - SLACK && snappedTeeth(gear).some((t) => [0, 1, 2].every((k) => box.min[k] >= t.min[k] - NEAR && box.max[k] <= t.max[k] + NEAR))
}

/** The places of a review, those where a broken part was carried on past its scan marked pastBreak; result: the run's (result.json). */
export const markCarried = (places, result) => (places ?? []).map((p) => (pastBreak(p, result ?? {}) ? { ...p, pastBreak: true } : p))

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
  return shares(hits, left, values.length)
}

const r1 = (v) => Math.round(v * 10) / 10
const shares = (hits, left, all) => (left > 0 ? { withinT: r1((100 * hits) / left), leftOutPct: r1((100 * (all - left)) / all) } : null)

/** More counts than this are not asked for: the share is then not said. */
const COUNTS_MOST = 12

/**
 * shareOutside of the part as the engine has it now, the scan counted by it: count(box) answers { hits, all } of the scan in
 * a box, or of all of it (null), as compareScore counts; or null where it cannot, and so is the share. What lies in two of
 * the boxes is left out once.
 */
export async function shareCounted(count, boxes) {
  const padded = boxes.map((b) => ({ min: b.min.map((v) => v - SLACK), max: b.max.map((v) => v + SLACK) }))
  const parts = []
  for (const b of padded) {
    const both = parts.flatMap(([c, sign]) => {
      const box = { min: c.min.map((v, k) => Math.max(v, b.min[k])), max: c.max.map((v, k) => Math.min(v, b.max[k])) }
      return box.min.every((v, k) => v < box.max[k]) ? [[box, -sign]] : []
    })
    parts.push([b, 1], ...both)
  }
  if (parts.length > COUNTS_MOST) return null
  const whole = await count(null)
  if (!whole) return null
  let [hits, left] = [whole.hits, whole.all]
  for (const [box, sign] of parts) {
    const c = await count(box)
    if (!c) return null
    hits -= sign * c.hits
    left -= sign * c.all
  }
  return shares(hits, left, whole.all)
}
