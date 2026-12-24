// SPDX-License-Identifier: AGPL-3.0-only
// Whether a scan lies askew in its axes, or some of its faces only lean
// (STUDIO.md W44). A scan that lies askew leans whole: every face and every
// bore by the same turn. A draft leans the walls of a part each its own way,
// those across from one another opposite ways, and leaves its top, its ribs
// and its bores square; one sloping face leans alone. So the turn is read off
// all of them, and counts only where most of their area agrees on it.

/** A face or an axis this near one of the part's axes is meant along it, degrees: the most a draft or a scan laid down by hand leans. */
const MEANT_DEG = 12
/** The share of all the faces' area that says a turn, at least: a shaft's cross hole, drilled whichever way round, does not. */
const ENOUGH = 0.2
/** What the area between these two shares of it all reads has to agree: walls drafted both ways stand near half and half. */
const AGREE = [0.4, 0.6]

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
  const ways = [...(regions?.faces ?? []).map((f) => [f.normal, f.area]), ...(regions?.rounds ?? []).map((f) => [f.axis, f.area])]
  for (const [n, area] of ways) {
    if (!Array.isArray(n) || n.length !== 3 || !(area > 0)) continue
    const l = Math.hypot(...n)
    const i = [0, 1, 2].reduce((b, k) => (Math.abs(n[k]) > Math.abs(n[b]) ? k : b), 0)
    if (!(l > 0) || Math.abs(n[i]) / l < Math.cos((MEANT_DEG * Math.PI) / 180)) continue
    // Turned a little by w, the axis i leans by w × i: its two other coordinates each read one of w's.
    const d = n.map((v) => v / n[i])
    const [j, k] = [(i + 1) % 3, (i + 2) % 3]
    turn[k].push([Math.atan(d[j]), area])
    turn[j].push([-Math.atan(d[k]), area])
  }
  if (!turn.some((t) => t.length)) return null
  const whole = ways.reduce((s, [, area]) => s + (area > 0 ? area : 0), 0)
  const w = turn.map((t) => agreed(t, whole))
  return { deg: Number(((Math.hypot(...w) * 180) / Math.PI).toFixed(2)), up: r6(turned([0, 0, 1], w)), x: r6(turned([1, 0, 0], w)) }
}
