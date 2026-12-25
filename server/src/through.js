// SPDX-License-Identifier: AGPL-3.0-only
// Where a cut comes out of the part, and how far past it the cut runs. A
// hole that goes through goes through with room to spare: its tool ended on
// the face it comes out at, by a level read off the scan, and any rounding
// after it — the level made a parameter to 0.01 mm, the tool's end to 0.1 µm
// — left a skin over the hole (the bench flange's six on 24 Dec, 1.1 µm
// thick: the STEP and the STL closed there). A blind hole keeps its depth.
// Read off the body itself, by the engine's own rays along the hole, before
// it is cut.

import { FIN_MM } from './fins.js'
import { wholeAnswer } from './spilled.js'

/** How far a cut runs past the face it comes out at, mm. */
export const ROOM = 0.5
/** And where something stands there — the hole goes on in another slab, a wall is beside it — or it is blind: flush, a skin could be left. */
export const PAST_END = 0.001
/** Rays a call takes, and the holes of one cut read, at most. */
const RAYS_MOST = 200
const PLACES_MOST = 30
/** Where the rays start before the cut, mm: outside any part. */
const BEFORE = 2000
/** The rays of a hole: its axis, four inside its wall, eight just outside it, by its radius. */
const INSIDE = 0.8
const OUTSIDE = 0.1

const add = (p, d, t) => p.map((v, k) => v + t * d[k])
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a) || 1
  return a.map((v) => v / l)
}

/** The stretches of a ray inside the part, [[in, out], …] in mm along the cut: the engine's crossings. */
function insideOf(ray) {
  const out = []
  let from = ray?.startsInside ? -Infinity : null
  for (const h of ray?.hits ?? []) {
    if (h.way === 'enter') from = h.t - BEFORE
    else if (h.way === 'leave' && from !== null) {
      out.push([from, h.t - BEFORE])
      from = null
    }
  }
  return out
}

/**
 * Where a cut that ends at `end` comes out, one way along it: spans, the stretches of material on the rays inside the
 * hole (inner) and just outside its wall (outer), each [[in, out], …] rising. Returns { exit, room } — the face it comes out
 * at, and how far past it the cut may run: ROOM, or half way to what stands there — or null where it ends in the part.
 */
export function comesOut(inner, outer, end, { floor = FIN_MM, room = ROOM } = {}) {
  // Out where nothing is left under it but less than a floor can be: a wall read a little short of its mouth.
  let exit = -Infinity
  for (const spans of inner) {
    const last = spans.filter(([a]) => a < end - 1e-6).at(-1)
    if (!last) continue
    if (last[1] > end + floor) return null
    exit = Math.max(exit, last[1])
  }
  if (!Number.isFinite(exit)) return null
  let gap = Infinity
  // A face that slopes, or is rounded, comes out higher beside the hole: past that too.
  for (const spans of outer) {
    const on = spans.find(([a, b]) => a < exit + 1e-6 && b > exit + 1e-6)
    if (on && on[1] <= exit + floor) exit = on[1]
    else if (on) gap = 0
  }
  for (const spans of [...inner, ...outer]) {
    const next = spans.find(([a, b]) => b > exit + 1e-6 && a > exit - 1e-6)
    if (next) gap = Math.min(gap, next[0] - exit)
  }
  return { exit, room: Math.max(PAST_END, Math.min(room, Math.max(0, gap) / 2)) }
}

/**
 * A round cut's two ends, from and to mm along dir from each of places (the same hole at each: a pattern's), as far as it
 * must run on the body as it stands: past the face it comes out at (comesOut), as given where it ends in the part. blind:
 * [from, to] true where the scan shows the hole's floor. Returns { from, to }, as given where the engine does not say.
 */
export async function cutEnds({ tryCall, body, places, dir, r, from, to, blind = [false, false] }) {
  const same = { from, to }
  if (blind[0] && blind[1]) return same
  const d = unit(dir)
  const u = unit(cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const v = cross(d, u)
  const ring = (n, radius) => Array.from({ length: n }, (_, k) => [radius * Math.cos((2 * Math.PI * k) / n), radius * Math.sin((2 * Math.PI * k) / n)])
  const inside = [[0, 0], ...ring(4, INSIDE * r)]
  const offs = [...inside, ...ring(8, r + OUTSIDE)]
  const step = Math.max(1, places.length / PLACES_MOST)
  const read = Array.from({ length: Math.min(places.length, PLACES_MOST) }, (_, k) => places[Math.floor(k * step)])
  const rays = read.flatMap((p) => offs.map(([a, b]) => ({ from: add(add(add(p, d, -BEFORE), u, a), v, b), dir: d })))
  const answers = []
  for (let k = 0; k < rays.length; k += RAYS_MOST) {
    const got = wholeAnswer((await tryCall('reverse_body_probe', { rays: rays.slice(k, k + RAYS_MOST), bodies: [body] }, { quiet: true }))?.json)?.rays
    if (!Array.isArray(got)) return same
    answers.push(...got)
  }
  if (answers.length !== rays.length) return same
  const spans = answers.map(insideOf)
  const inner = spans.filter((_, k) => k % offs.length < inside.length)
  const outer = spans.filter((_, k) => k % offs.length >= inside.length)
  // The other end is the same looked at from behind.
  const turned = (list) => list.map((s) => s.map(([a, b]) => [-b, -a]).reverse())
  const last = blind[1] ? null : comesOut(inner, outer, to)
  const first = blind[0] ? null : comesOut(turned(inner), turned(outer), -from)
  return { from: first ? -(first.exit + first.room) : from, to: last ? last.exit + last.room : to }
}
