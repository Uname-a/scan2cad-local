// SPDX-License-Identifier: AGPL-3.0-only
// Whether a scan lies askew in its axes, or some of its faces only lean
// (STUDIO.md W44). A scan that lies askew leans whole: every face and every
// bore by the same turn. A draft leans the walls of a part each its own way,
// those across from one another opposite ways, and leaves its top, its ribs
// and its bores square; one sloping face leans alone. So the turn is read off
// all of them, and counts only where most of their area agrees on it. Where
// it does not, walls drafted by more than the scan leans say so by standing
// evenly about the turn, with something that has no draft standing at it.

/** A face or an axis this near one of the part's axes is meant along it, degrees: the most a draft or a scan laid down by hand leans. */
const MEANT_DEG = 12
/** The share of all the faces' area that says a turn, at least: a shaft's cross hole, drilled whichever way round, does not. */
const ENOUGH = 0.2
/** What the area between these two shares of it all reads has to agree: walls drafted both ways stand near half and half. */
const AGREE = [0.4, 0.6]

/** Readings this near are one, degrees: what a scan's faces scatter, and more. */
const NEAR_DEG = 0.35
/** A turn under this is not looked for by the walls: too near what square faces scatter to be told from them. */
const LEAST_DEG = 1
/** The share of all the area what has no draft must have to be heard beside drafted walls: a boss's axis; a rim or a floor; a rib; and the walls, to say that it lies square. */
const HEARD = { axis: 0.005, rib: 0.05, walls: 0.05 }

const r6 = (v) => v.map((x) => Number(x.toFixed(6)) + 0)

const deg = (v) => `${Number(v.toFixed(v < 0.01 ? 3 : 2))}°`

/**
 * What the engine said of its own alignment, said again of the part as the run turned it after (axes.js): { note,
 * largestTiltDeg }, read from its flat faces in the axes it was built in (regions.js). words: the turn (axes.js describe).
 * Without faces only the turn is said, and no tilt.
 */
export function turnedAlign(regions, words) {
  const said = `Aligned by the app, then laid by the person's choice of axes: ${words}.`
  const flat = (regions?.faces ?? []).flatMap(({ normal: n, area }) => {
    if (!Array.isArray(n) || n.length !== 3 || !(area > 0) || !(Math.hypot(...n) > 0)) return []
    const i = [0, 1, 2].reduce((b, k) => (Math.abs(n[k]) > Math.abs(n[b]) ? k : b), 0)
    return [{ i, area, tilt: (Math.acos(Math.min(1, Math.abs(n[i]) / Math.hypot(...n))) * 180) / Math.PI }]
  })
  if (!flat.length) return { note: said }
  const largest = flat.reduce((b, f) => (f.area > b.area ? f : b))
  const each = [0, 1, 2].flatMap((i) => {
    // Those meant along the axis: a chamfer or a sloping face leans off none.
    const own = flat.filter((f) => f.i === i && f.tilt <= MEANT_DEG)
    const area = own.reduce((s, f) => s + f.area, 0)
    return area ? [`${'XYZ'[i]} ${deg(own.reduce((s, f) => s + f.area * f.tilt, 0) / area)}`] : []
  })
  return {
    note: `${said} So laid, its largest flat face (nearest square to ${'XYZ'[largest.i]}, ${Math.round(largest.area)} mm²) stands ${deg(largest.tilt)} off square${each.length ? `; the faces square to each axis lean off it by ${each.join(', ')}, by area` : ''}.`,
    largestTiltDeg: Number(largest.tilt.toFixed(3)),
  }
}

/** What half the area reads, of readings [value, area], of a scan with this much area in all; 0 where that is too little, or the area between the two shares does not agree on it: one of them the other way, or not half as much. */
function agreed(readings, whole) {
  const all = readings.reduce((s, r) => s + r[1], 0)
  if (!(all > 0) || all < ENOUGH * whole) return 0
  const sorted = [...readings].sort((a, b) => a[0] - b[0])
  const at = (share) => {
    let sum = 0
    for (const [v, w] of sorted) if ((sum += w) >= share * all) return v
    return sorted.at(-1)[0]
  }
  const [low, high] = AGREE.map(at)
  const half = at(0.5)
  return Math.min(low * Math.sign(half), high * Math.sign(half)) >= Math.abs(half) / 2 ? half : 0
}

const areaOf = (list) => list.reduce((s, r) => s + r.area, 0)
/** The share of the walls' area that stands evenly about the reading c: each wall with as much of it as far the other side; across: of a wall that faces the other way. */
function evenAbout(walls, c, { across = false } = {}) {
  const left = walls.map((r) => ({ v: r.v, area: r.area, way: r.way }))
  let even = 0
  for (const a of left)
    for (const b of left) {
      if (!a.area || !b.area || (across && a !== b && a.way === b.way) || Math.abs(a.v + b.v - 2 * c) > (2 * NEAR_DEG * Math.PI) / 180) continue
      const both = Math.min(a.area, b.area)
      even += a === b ? both : 2 * both
      a.area -= both
      if (a !== b) b.area -= both
    }
  return even / areaOf(walls)
}

/**
 * The turn about one axis as a drafted part's walls tell it, of its readings { v, area, along, way, round }: { square } where
 * they stand evenly about square, so the scan does not lie askew whatever a sloping lid reads; { turn } where they stand
 * evenly about another reading instead and what has no draft stands at that one and nowhere else. Two ways out of
 * chance: a front leaning 4° before an upright back is even about 2° too, but its floor and its bosses are square.
 */
function byWalls(readings, whole) {
  const near = (NEAR_DEG * Math.PI) / 180
  let turn = 0
  for (const along of new Set(readings.map((r) => r.along))) {
    const walls = readings.filter((r) => r.along === along && !r.round)
    if (areaOf(walls) < HEARD.walls * whole) continue
    const straight = evenAbout(walls, 0)
    if (straight >= 0.8) return { square: true, turn: 0 }
    if (straight > 0.6 || areaOf(walls) < ENOUGH * whole) continue
    const flats = readings.filter((r) => r.along !== along && !r.round)
    const axes = readings.filter((r) => r.along !== along && r.round)
    const bores = readings.filter((r) => r.along === along && r.round)
    const at = (list, c) => list.filter((r) => Math.abs(r.v - c) <= near)
    if (at(bores, 0).length) continue
    const says = (c) => {
      if (Math.abs(c) < (LEAST_DEG * Math.PI) / 180 || evenAbout(walls, c, { across: true }) < 0.8) return false
      // A floor or a lid at square, and it is no turn. The flat pieces of a domed top read every way: they say nothing.
      if (areaOf(at(flats, 0)) >= areaOf(flats) / 2 && flats.length) return false
      if (axes.length) return areaOf(axes) >= HEARD.axis * whole && areaOf(at(axes, c)) >= 0.9 * areaOf(axes)
      // Ribs: a part of the walls, facing both ways; a lid and its underside that slope are all there is.
      const ribs = at(walls, c)
      return areaOf(ribs) >= HEARD.rib * whole && areaOf(walls) - areaOf(ribs) >= ENOUGH * whole && new Set(ribs.map((r) => r.way)).size === 2
    }
    const found = [...axes, ...flats, ...walls].sort((a, b) => b.area - a.area).find((r) => says(r.v))
    if (found && Math.abs(found.v) > Math.abs(turn)) turn = found.v
  }
  return { square: false, turn }
}

/** v turned by w (its way the axis, its length the angle, radians). */
function turned(v, w) {
  const a = Math.hypot(...w)
  if (a < 1e-12) return [...v]
  const k = w.map((x) => x / a)
  const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
  const c = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]
  return v.map((x, i) => x * Math.cos(a) + c[i] * Math.sin(a) + k[i] * kv * (1 - Math.cos(a)))
}

/**
 * How far the scan as a whole lies turned from its axes, from its faces (regions.js: faces { normal, area }, rounds
 * { axis, area }): { deg, up, x }, up and x the ways that are to be +Z and +X for it to stand square (axes.js takes them
 * so), or null with no face near any axis. deg 0: it lies straight, whatever some of its faces do.
 */
export function askewOf(regions) {
  const turn = [[], [], []]
  const ways = [...(regions?.faces ?? []).map((f) => [f.normal, f.area, false]), ...(regions?.rounds ?? []).map((f) => [f.axis, f.area, true])]
  for (const [n, area, round] of ways) {
    if (!Array.isArray(n) || n.length !== 3 || !(area > 0)) continue
    const l = Math.hypot(...n)
    const i = [0, 1, 2].reduce((b, k) => (Math.abs(n[k]) > Math.abs(n[b]) ? k : b), 0)
    if (!(l > 0) || Math.abs(n[i]) / l < Math.cos((MEANT_DEG * Math.PI) / 180)) continue
    // Turned a little by w, the axis i leans by w × i: its two other coordinates each read one of w's.
    const d = n.map((v) => v / n[i])
    const [j, k] = [(i + 1) % 3, (i + 2) % 3]
    const of = { area, round, along: i, way: Math.sign(n[i]) }
    turn[k].push({ v: Math.atan(d[j]), ...of })
    turn[j].push({ v: -Math.atan(d[k]), ...of })
  }
  if (!turn.some((t) => t.length)) return null
  const whole = ways.reduce((s, [, area]) => s + (area > 0 ? area : 0), 0)
  const w = turn.map((t) => {
    const walls = byWalls(t, whole)
    return walls.square ? 0 : agreed(t.map((r) => [r.v, r.area]), whole) || walls.turn
  })
  return { deg: Number(((Math.hypot(...w) * 180) / Math.PI).toFixed(2)), up: r6(turned([0, 0, 1], w)), x: r6(turned([1, 0, 0], w)) }
}
