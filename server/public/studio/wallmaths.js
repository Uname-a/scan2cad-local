// SPDX-License-Identifier: AGPL-3.0-only
// The walls a scan has, read off it where both their skins were scanned
// (PARITY.md X22): from places spread over the scan straight in to the skin
// behind, and of all those thicknesses the ones many places agree on. Plain
// functions, for the scan's worker (scan.worker.js) and the tests.

import { eachNear, firstMet } from '../mesh/meshtree.js'
import { offersFor } from './asmeantmaths.js'

/** How many places are looked in from. */
const PLACES = 12000
/** The two skins of a wall look opposite ways within this, degrees. */
const SKINS_DEG = 15
/** Places that agree lie within this of one another: a share of the wall, and mm. */
const AGREE = [0.04, 0.05]
/** A wall is one that this share of the places is on, and at most so many are given. */
const LEAST_SHARE = 0.04
const MOST_WALLS = 3
/** A round value is offered where it lies no further from the wall than this many of its spreads. */
const OFFER = 2

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => {
  const n = Math.hypot(...a) || 1
  return a.map((x) => x / n)
}
/** A triangle's way, as long as twice its area. */
export const wayOf = (P, o) => {
  const [ux, uy, uz, vx, vy, vz] = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2], P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
}

/** The way the skin looks about a place, its noise evened out: the triangles within reach that look about its way. */
function smooth({ tree, P }, at, way, reach) {
  const sum = [0, 0, 0]
  eachNear(tree, ...at, reach, (t) => {
    const w = wayOf(P, 9 * t)
    if (dot(w, way) > 0.8 * Math.hypot(...w)) for (let k = 0; k < 3; k++) sum[k] += w[k]
  })
  return Math.hypot(...sum) > 0 ? unit(sum) : way
}

/** The way the skin looks where a ray met it, its noise evened out. */
export function skinWay(scan, { triangle, point }) {
  scan.reach ??= reachOf(scan.P)
  return smooth(scan, point, unit(wayOf(scan.P, 9 * triangle)), scan.reach)
}
/** As far as noise reaches: about the size of the scan's own triangles, three times over. */
function reachOf(P) {
  const n = Math.floor(P.length / 9)
  let [all, some] = [0, 0]
  for (let t = 0; t < n; t++) {
    const a = Math.hypot(...wayOf(P, 9 * t)) / 2
    all += a
    some += a > 0
  }
  return 3 * Math.sqrt((2 * all) / Math.max(1, some))
}

/**
 * How thick the scan is at places spread evenly over its skin: mm each, NaN where no skin lies behind that looks the other way.
 * near: only places within this of those points (flat, three numbers each) are looked in from: { P, within }; with N, the ways the part looks there, only the skin that looks about that way.
 */
export function thicknesses(scan, { near = null, places = PLACES } = {}) {
  const { P } = scan
  const n = Math.floor(P.length / 9)
  const areas = new Float64Array(n)
  let all = 0
  for (let t = 0; t < n; t++) all += areas[t] = close(P, 9 * t, near) ? Math.hypot(...wayOf(P, 9 * t)) / 2 : 0
  if (!all) return new Float32Array(0)
  const step = all / places
  // As far as noise reaches: about the size of the scan's own triangles, three times over.
  const reach = 3 * Math.sqrt((2 * all) / areas.reduce((m, a) => m + (a > 0), 0))
  const out = []
  let next = step / 2
  let sum = 0
  for (let t = 0; t < n; t++) {
    sum += areas[t]
    if (sum < next) continue
    // A triangle larger than a step is looked in from once for each step on it.
    const many = Math.floor((sum - next) / step) + 1
    next += many * step
    for (let i = 0; i < many; i++) out.push(through(scan, 9 * t, i, many, reach))
  }
  return Float32Array.from(out)
}
function through(scan, o, i, many, reach) {
  const { P } = scan
  // Spread over the triangle, the same each time.
  const [u, v] = many === 1 ? [2 / 3, 0.5] : [Math.sqrt((i + 0.5) / many), (0.5 + i * 0.618034) % 1]
  const at = [0, 1, 2].map((k) => (1 - u) * P[o + k] + u * (1 - v) * P[o + 3 + k] + u * v * P[o + 6 + k])
  const way = smooth(scan, at, unit(wayOf(P, o)), reach)
  const dir = way.map((x) => -x)
  // From as far out as the noise is deep: the place's own triangle and those beside it look the same way and are passed by.
  const hit = firstMet(scan.tree, P, at.map((x, k) => x + 1e-3 * dir[k]), dir)
  if (!hit) return NaN
  const facing = unit(wayOf(P, 9 * hit.triangle))
  if (dot(facing, way) > 0) return NaN
  const other = smooth(scan, hit.point, facing, reach)
  const lean = -dot(other, way)
  if (lean < Math.cos((SKINS_DEG * Math.PI) / 180)) return NaN
  // Square to the wall's middle, between its two skins.
  return hit.distance * dot(dir, unit(dir.map((x, k) => x + other[k])))
}
/** Whether a triangle lies by one of the places. */
function close(P, o, near) {
  if (!near) return true
  const [x, y, z] = [0, 1, 2].map((k) => (P[o + k] + P[o + 3 + k] + P[o + 6 + k]) / 3)
  const { P: Q, N } = near
  near.box ??= [0, 1, 2].map((k) => {
    let [low, high] = [Infinity, -Infinity]
    for (let i = k; i < Q.length; i += 3) (low = Math.min(low, Q[i])), (high = Math.max(high, Q[i]))
    return [low - near.within, high + near.within]
  })
  if ([x, y, z].some((v, k) => v < near.box[k][0] || v > near.box[k][1])) return false
  const r2 = near.within ** 2
  const w = N && wayOf(P, o)
  const long = N && Math.hypot(...w)
  for (let i = 0; i < Q.length; i += 3) if ((Q[i] - x) ** 2 + (Q[i + 1] - y) ** 2 + (Q[i + 2] - z) ** 2 <= r2 && (!N || w[0] * N[i] + w[1] * N[i + 1] + w[2] * N[i + 2] > 0.7 * long)) return true
  return false
}

const middle = (sorted) => sorted[sorted.length >> 1]
/**
 * The walls many places agree on, the widest first: [{ mm, spread (one standard deviation, mm), share: of all the places looked in from }].
 * under: a wall no thicker than this, mm.
 */
export function wallsOf(all, { under = Infinity } = {}) {
  const good = [...all].filter((x) => x > 0 && x <= under).sort((a, b) => a - b)
  let left = good
  const out = []
  for (let tries = 0; tries < 3 * MOST_WALLS && out.length < MOST_WALLS && left.length; tries++) {
    let [best, from] = [0, 0]
    for (let i = 0, j = 0; i < left.length; i++) {
      while (j < left.length && left[j] <= left[i] * (1 + AGREE[0]) + AGREE[1]) j++
      if (j - i > best) [best, from] = [j - i, i]
    }
    if (best < LEAST_SHARE * all.length) break
    // Its middle, and those about it as far as they are its own noise.
    let mine = left.slice(from, from + best)
    for (let k = 0; k < 5; k++) {
      const mm = middle(mine)
      const off = mine.map((x) => Math.abs(x - mm)).sort((a, b) => a - b)
      const s = Math.max(1.4826 * middle(off), 1e-3)
      // No further than places that agree lie apart, or a wall that thickens along the part would take in all of it.
      const reach = Math.min(3 * s, AGREE[0] * mm + AGREE[1])
      mine = left.filter((x) => Math.abs(x - mm) <= reach)
    }
    const mm = middle(mine)
    const spread = 1.4826 * middle(mine.map((x) => Math.abs(x - mm)).sort((a, b) => a - b))
    // It stands out from what lies on either side of it: along a wedge every thickness is as common as the next.
    const r = Math.max(mm - mine[0], mine.at(-1) - mm, 1e-3)
    const beside = good.filter((x) => Math.abs(x - mm) > r && Math.abs(x - mm) <= 3 * r).length / 2
    if (mine.length > 2 * beside) out.push({ mm, spread, share: mine.length / all.length })
    const room = Math.max(4 * spread, AGREE[0] * mm + AGREE[1])
    left = left.filter((x) => Math.abs(x - mm) > room)
  }
  return out.sort((a, b) => b.share - a.share)
}

/** How thick it is where no thickness is agreed on: { low, mid, high }, mm, but for the outer tenths; null where too few places have a skin behind. */
export function rangeOf(all, { under = Infinity } = {}) {
  const got = [...all].filter((x) => x > 0 && x <= under).sort((a, b) => a - b)
  if (!got.length || got.length < 0.2 * all.length) return null
  const at = (q) => got[Math.min(got.length - 1, Math.floor(q * got.length))]
  return { low: at(0.1), mid: at(0.5), high: at(0.9) }
}

/** What a wall is offered as: the round values no further from it than its spread allows, the roundest first, then as it was read (round: false): [{ v, round }]. */
export function wallOffers({ mm, spread }) {
  const round = offersFor(mm, Math.max(spread, 0.01), { steps: [1, 0.5, 0.1, 0.05] }).filter((o) => o.off <= OFFER)
  // The roundest is enough: the finer ones beside it say no more.
  const out = round.slice(0, 1).map((o) => ({ v: o.v, round: true }))
  const read = Number(mm.toFixed(3))
  return out[0]?.v === read ? out : [...out, { v: read, round: false }]
}
