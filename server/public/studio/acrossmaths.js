// SPDX-License-Identifier: AGPL-3.0-only
// How thick the scan is across a line of a sketch (PARITY.md X19): a rib filled
// in the sketch's plane, or a wall pulled from it. From places along the line,
// ever deeper in, the scan's skins to both sides are looked for; what most of
// them agree on is the wall's thickness at the line, and how much it widens or
// narrows with the depth is its draft. Plain functions, for the scan's worker
// (scan.worker.js) and the tests; wallacross.js asks.

import { firstMet } from '../mesh/meshtree.js'
import { runsOf } from './thinmaths.js'
import { skinWay, wayOf } from './wallmaths.js'

/** Places along the lines, and the depths looked in at, mm: the first, and how much further each next one lies. */
const ALONG = 48
const FIRST = 0.4
const NEXT = 1.22
/** A skin looks away from the wall's middle within this, degrees: the most draft there is, and some noise. */
const LEAN_DEG = 25
/** Thicknesses within this of one straight run are one wall's, mm and a share of it. */
const AGREE = [0.1, 0.01]
/** A wall is one that at least so many of the places are on, and this share of those with a skin to both sides. */
const LEAST = 12
const LEAST_SHARE = 0.25
/** A draft less than this, degrees, or than so many of its own scatters, is none. */
const LEAST_DRAFT = 0.2
const SURE = 3

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]

/** So many places spread along the runs (thinmaths.js runsOf): [{ at, dir (the run's way there), side (square to the run's chord, to its left) }]. */
export function placesAlong(all, count = ALONG) {
  const runs = all.map((x) => x.run)
  const long = runs.map((run) => run.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - run[i][0], q[1] - run[i][1]), 0))
  const whole = long.reduce((a, b) => a + b, 0)
  if (!(whole > 0)) return []
  return runs.flatMap((run, r) => {
    const [a, b] = [run[0], run.at(-1)]
    const chord = [b[0] - a[0], b[1] - a[1]]
    const l = Math.hypot(...chord)
    const n = Math.max(1, Math.round((count * long[r]) / whole))
    const out = []
    let i = 1
    let gone = 0
    for (let k = 0; k < n; k++) {
      const want = (long[r] * (k + 0.5)) / n
      const piece = () => Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1])
      while (i < run.length - 1 && gone + piece() < want) gone += piece(), i++
      const dir = [0, 1].map((x) => (run[i][x] - run[i - 1][x]) / (piece() || 1))
      out.push({ at: [0, 1].map((x) => run[i - 1][x] + dir[x] * (want - gone)), dir, side: l > 1e-6 ? [-chord[1] / l, chord[0] / l] : [-dir[1], dir[0]] })
    }
    return out
  })
}

/**
 * The rays that look for the skins: { from, along (flat, three numbers each), d (each one's depth) }. how: 'rib', across the sketch's plane,
 * deeper to one side of the line in it (way 1: its left); 'wall', across the line in the plane, deeper along its normal (way 1). reach: the deepest, mm.
 */
export function looksOf({ frame, entities }, { how, way, reach }) {
  const { origin, basisU, basisV, normal } = frame
  const lift = ([u, v]) => [0, 1, 2].map((k) => u * basisU[k] + v * basisV[k])
  const [from, along, d] = [[], [], []]
  for (const { at, dir, side } of placesAlong(runsOf(entities))) {
    const place = lift(at).map((x, k) => x + origin[k])
    const across = how === 'rib' ? normal : lift([-dir[1], dir[0]])
    const down = (how === 'rib' ? lift(side) : normal).map((x) => way * x)
    for (let deep = FIRST; deep <= reach; deep *= NEXT) {
      from.push(...place.map((x, k) => x + deep * down[k]))
      along.push(...across)
      d.push(deep)
    }
  }
  return { from, along, d }
}

/** How far the scan's skin lies from places, along a way and against it: two numbers each, mm; NaN where the first thing met is not a wall's outside. */
export function acrossAt(scan, from, along) {
  const least = Math.cos((LEAN_DEG * Math.PI) / 180)
  const out = new Float32Array((2 * from.length) / 3)
  for (let i = 0; i < from.length; i += 3)
    for (const [k, s] of [[0, 1], [1, -1]]) {
      const dir = [s * along[i], s * along[i + 1], s * along[i + 2]]
      const hit = firstMet(scan.tree, scan.P, from.slice(i, i + 3), dir)
      out[(2 * i) / 3 + k] = hit && dot(wayOf(scan.P, 9 * hit.triangle), dir) > 0 && dot(skinWay(scan, hit), dir) > least ? hit.distance : NaN
    }
  return out
}

/** How the wall's middle lies off the rays' own places: { off (at the line), tiltDeg (how far the wall as a whole leans to one side; 0 where the scatter allows none) }. */
function middleOf(list) {
  const { t0, s, dd } = lineThrough(list.map((p) => [p[0], p[2]]))
  const scatter = 1.4826 * middle(list.map((p) => Math.abs(p[2] - t0 - s * p[0])))
  const tiltDeg = (Math.atan(s) * 180) / Math.PI
  const sure = (Math.atan(Math.max(scatter, 0.002) / Math.sqrt(Math.max(dd, 1e-9))) * 180) / Math.PI
  return Math.abs(tiltDeg) >= Math.max(LEAST_DRAFT, SURE * sure) ? { off: t0, tiltDeg } : { off: middle(list.map((p) => p[2])), tiltDeg: 0 }
}

/** The straight line through places [[d, t], …] that lies best: { t0, s }. */
function lineThrough(list) {
  const n = list.length
  const [md, mt] = [0, 1].map((k) => list.reduce((a, p) => a + p[k], 0) / n)
  const dd = list.reduce((a, p) => a + (p[0] - md) ** 2, 0)
  const s = dd > 1e-9 ? list.reduce((a, p) => a + (p[0] - md) * (p[1] - mt), 0) / dd : 0
  return { t0: mt - s * md, s, dd }
}

/**
 * The wall off what was met: { mm (at the line), spread (one standard deviation), draftDeg (each side's lean; more than 0 where it is thicker
 * deeper in), off (how far the line lies from the wall's middle, along the rays), tiltDeg (how
 * far that middle leans to one side: no draft makes that), share (of the places with a skin to both sides), n }; null where no thickness is agreed on.
 * under: no thicker than this, mm.
 */
export function wallAcross(d, met, { under = Infinity } = {}) {
  const all = d.map((deep, i) => [deep, met[2 * i] + met[2 * i + 1], (met[2 * i] - met[2 * i + 1]) / 2]).filter((p) => p[1] > 0 && p[1] <= under)
  if (all.length < LEAST) return null
  const near = ({ t0, s }, by) => all.filter((p) => Math.abs(p[1] - t0 - s * p[0]) <= (by ?? AGREE[0] + AGREE[1] * p[1]))
  const steepest = 2 * Math.tan((LEAN_DEG * Math.PI) / 180)
  let best = { list: [], line: null }
  const look = (line) => {
    const list = near(line)
    if (list.length > best.list.length) best = { list, line }
  }
  // Each thickness as it is, and lines through two of them, the same ones each time.
  const step = Math.max(1, Math.floor(all.length / 120))
  for (let i = 0; i < all.length; i += step) look({ t0: all[i][1], s: 0 })
  for (let i = 0, seed = 7; i < 500; i++) {
    seed = (seed * 48271) % 2147483647
    const p = all[seed % all.length]
    seed = (seed * 48271) % 2147483647
    const q = all[seed % all.length]
    const s = (p[1] - q[1]) / (p[0] - q[0])
    if (Math.abs(p[0] - q[0]) > 1 && Math.abs(s) <= steepest) look({ t0: p[1] - s * p[0], s })
  }
  let { list } = best
  if (list.length < LEAST) return null
  let line = lineThrough(list)
  let spread = 0
  for (let k = 0; k < 5; k++) {
    spread = 1.4826 * middle(list.map((p) => Math.abs(p[1] - line.t0 - line.s * p[0])))
    const next = near(line, Math.min(Math.max(3 * spread, 0.01), 2 * AGREE[0]))
    if (next.length < LEAST) break
    list = next
    line = lineThrough(list)
  }
  if (list.length < LEAST_SHARE * all.length) return null
  const lean = (s) => (Math.atan(s / 2) * 180) / Math.PI
  const sure = lean(Math.max(spread, 0.002) / Math.sqrt(Math.max(line.dd, 1e-9)))
  const drafted = Math.abs(lean(line.s)) >= Math.max(LEAST_DRAFT, SURE * sure)
  const mm = drafted ? line.t0 : middle(list.map((p) => p[1]))
  return mm > 0 ? { mm, spread, draftDeg: drafted ? lean(line.s) : 0, ...middleOf(list), share: list.length / all.length, n: list.length } : null
}

/** The way a pulled wall goes for its middle to lean as the scan's does (an extrusion's direction), from wallAcross's tiltDeg and the way looked in; null where its lines do not all run one way. */
export function leaningWay({ frame, entities }, { tiltDeg, way }) {
  const dirs = runsOf(entities).flatMap(({ run }) => run.slice(1).map((q, i) => [q[0] - run[i][0], q[1] - run[i][1]])).filter((d) => Math.hypot(...d) > 1e-6).map((d) => d.map((x) => x / Math.hypot(...d)))
  const [d] = dirs
  if (!d || !tiltDeg || dirs.some((x) => x[0] * d[0] + x[1] * d[1] < 0.9999)) return null
  const by = way * Math.tan((tiltDeg * Math.PI) / 180)
  const to = [0, 1, 2].map((k) => frame.normal[k] + by * (-d[1] * frame.basisU[k] + d[0] * frame.basisV[k]))
  const l = Math.hypot(...to)
  return to.map((x) => Number((x / l).toFixed(6)))
}

/** The draft offered for one read: to the half degree where it lies that near, else to the tenth. */
export function draftOffer(deg) {
  const half = Math.round(deg * 2) / 2
  return half > 0 && Math.abs(half - deg) <= 0.15 ? half : Number(deg.toFixed(1))
}
