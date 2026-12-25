// SPDX-License-Identifier: AGPL-3.0-only
// Where a cut comes out of the part, and how far past it the cut runs. A
// hole that goes through goes through with room to spare: its tool ended on
// the face it comes out at, by a level read off the scan, and any rounding
// after it — the level made a parameter to 0.01 mm, the tool's end to 0.1 µm
// — left a skin over the hole (the bench flange's six on 24 Dec, 1.1 µm
// thick: the STEP and the STL closed there). A blind hole keeps its depth.
// Read off the body itself, by the engine's own rays along the hole, before
// it is cut.

import { FIN_HAIR_MM, FIN_MM } from './fins.js'
import { wholeAnswer } from './spilled.js'

/** How far a cut runs past the face it comes out at, mm. */
export const ROOM = 0.5
/** And where it is blind, or follows the very number the face does: flush, a skin could be left. */
export const PAST_END = 0.001
/** And where a wall stands beside its mouth: past what the face can still move by, made a parameter to 0.01 mm. */
export const BESIDE = 0.02
/** Rays a call takes, and the holes of one cut read, at most. */
const RAYS_MOST = 200
const PLACES_MOST = 30
/** Where the rays start before the cut, mm: outside any part. */
const BEFORE = 2000
/** The rays of a hole: its axis, a ring half way out, one just inside its wall, by its radius; and each of that ring's own just outside it, mm. */
const HALF = 0.5
const RIM = 0.97
const OUTSIDE = 0.1
const AROUND = 8
/** Material that begins no further past the end of a hole's wall than this, mm, is what the hole goes through; further on it is another wall. */
const BEGINS = 0.05
/** A face beside the hole's mouth higher than on its rim by no more than this times the way between them is one that slopes: 60° and a little. */
const STEEP = 2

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
 * Where one hole comes out, one way along it. wall: where its wall ends, as the scan shows it or the extrude it is of;
 * guess: how far past that its cut would run unasked, 0 where wall is exact; floor: where the scan shows its floor, or
 * null — just at the wall's end where it shows the part whole under the hole and no floor (scanholes.js holeFloors). lines: the stretches of material, [[in, out], …] rising, on each ray inside the hole. Returns the outs, one a line
 * (null where nothing is there), or null where the hole ends in the part: more left past it than a floor can be thin.
 */
export function outsOf(lines, { wall, guess = 0, floor = null }) {
  // A floor seen is one however thin; none seen, what is left past the cut is one from FIN_MM on.
  const seen = floor !== null && Math.abs(floor - wall) > 1e-6
  const most = seen ? floor + FIN_HAIR_MM : floor !== null ? floor + FIN_MM : guess ? wall + guess + FIN_MM : wall + FIN_HAIR_MM
  const outs = lines.map((spans) => spans.filter(([a]) => a < wall + BEGINS).at(-1)?.[1] ?? null)
  return outs.some((out) => out > most) ? null : outs
}

/**
 * How far a cut may run where its holes come out, together: each hole its outs (outsOf), its lines, and rim, the last of
 * them that have their own ray just outside the wall, in beside, gapMm from it. Returns { exit, room, clash } — the
 * furthest face they come out at, how far past it the cut may run: ROOM, or half way to what stands there; and clash, how
 * far it runs into something behind one of them to come out at another, mm — or null with no material on any line.
 */
export function comesOut(holes, { gapMm = OUTSIDE, room = ROOM } = {}) {
  let exit = Math.max(...holes.flatMap((h) => h.outs.filter((v) => v !== null)))
  if (!Number.isFinite(exit)) return null
  let walled = false
  // A face that slopes, or is rounded, comes out higher beside the hole: past that too. Higher than a slope would be, it is a wall.
  for (const { outs, beside = [] } of holes) {
    beside.forEach((spans, k) => {
      const out = outs[outs.length - beside.length + k]
      const on = out === null ? null : spans.find(([a, b]) => a < out + 1e-6 && b > out + 1e-6)
      if (on && on[1] - out <= Math.max(FIN_MM, STEEP * gapMm)) exit = Math.max(exit, on[1])
      else if (on && on[1] > exit) walled = true
    })
  }
  let gap = Infinity
  let clash = 0
  for (const { outs, lines, beside = [] } of holes) {
    lines.forEach((spans, k) => {
      const next = spans.find(([a]) => a > (outs[k] ?? -Infinity) + 1e-6)
      if (!next) return
      gap = Math.min(gap, Math.max(0, next[0] - exit))
      clash = Math.max(clash, exit - next[0])
    })
    for (const spans of beside) {
      const next = spans.find(([a]) => a > exit + 1e-6)
      if (next) gap = Math.min(gap, next[0] - exit)
    }
  }
  return { exit, room: Math.max(PAST_END, Math.min(room, gap / 2, walled ? BESIDE : Infinity)), clash }
}

/**
 * A round cut's two ends along dir, as far as it must run on the body as it stands. holes: each place it is cut at, { at,
 * from, to (its wall's ends, mm along dir from at), floors: [the floor the scan shows at each end, or null] }: one, or a
 * pattern's, cut by one tool. guess: mm the cut runs on past a wall read off a scan where the part does not say, 0 where
 * the ends are an extrude's own. Past the face it comes out at (comesOut); to the floor, or as given, where it ends in the
 * part. Returns { from, to, apart }: apart, mm, where one tool does not do for all of them — some end in the part and
 * some do not, or their floors, or what stands behind them, lie that far off each other.
 */
export async function cutEnds({ tryCall, body, holes, dir, r, guess = 0 }) {
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length
  const spread = (list) => Math.max(...list) - Math.min(...list)
  // Each end by itself, the first looked at from behind: positive on along the way it is looked at.
  const wallsOf = (e) => holes.map((h) => (e ? h.to : -h.from))
  const floorsOf = (e) => holes.map((h) => (Number.isFinite(h.floors?.[e]) ? (e ? 1 : -1) * h.floors[e] : null))
  const given = (e) => mean(wallsOf(e).map((w, k) => floorsOf(e)[k] ?? w + guess))
  const same = { from: -given(0), to: given(1), apart: 0 }
  const d = unit(dir)
  const u = unit(cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const v = cross(d, u)
  const ring = (n, radius) => Array.from({ length: n }, (_, k) => [radius * Math.cos((2 * Math.PI * k) / n), radius * Math.sin((2 * Math.PI * k) / n)])
  const inside = [[0, 0], ...ring(AROUND / 2, HALF * r), ...ring(AROUND, RIM * r)]
  const offs = [...inside, ...ring(AROUND, r + OUTSIDE)]
  const step = Math.max(1, holes.length / PLACES_MOST)
  const read = Array.from({ length: Math.min(holes.length, PLACES_MOST) }, (_, k) => Math.floor(k * step))
  const rays = read.flatMap((i) => offs.map(([a, b]) => ({ from: add(add(add(holes[i].at, d, -BEFORE), u, a), v, b), dir: d })))
  const answers = []
  for (let k = 0; k < rays.length; k += RAYS_MOST) {
    const got = wholeAnswer((await tryCall('reverse_body_probe', { rays: rays.slice(k, k + RAYS_MOST), bodies: [body] }, { quiet: true }))?.json)?.rays
    if (!Array.isArray(got)) return same
    answers.push(...got)
  }
  if (answers.length !== rays.length) return same
  const spans = answers.map(insideOf)
  const end = (e) => {
    const looked = read.map((i, k) => {
      const all = spans.slice(k * offs.length, (k + 1) * offs.length).map((s) => (e ? s : s.map(([a, b]) => [-b, -a]).reverse()))
      const lines = all.slice(0, inside.length)
      const at = { wall: wallsOf(e)[i], guess, floor: floorsOf(e)[i] }
      return { lines, beside: all.slice(inside.length), outs: outsOf(lines, at), ends: at.floor ?? at.wall + guess }
    })
    const blind = looked.filter((h) => !h.outs)
    if (blind.length) return { at: blind.length === looked.length ? given(e) : guess ? mean(blind.map((h) => h.ends)) : given(e), apart: blind.length < looked.length && guess ? Infinity : spread(blind.map((h) => h.ends)) }
    const out = comesOut(looked, { gapMm: OUTSIDE + (1 - RIM) * r })
    return out ? { at: out.exit + out.room, apart: out.clash } : { at: given(e), apart: 0 }
  }
  const [first, last] = [end(0), end(1)]
  return { from: -first.at, to: last.at, apart: Math.max(first.apart, last.apart) }
}
