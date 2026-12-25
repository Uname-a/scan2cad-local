// SPDX-License-Identifier: AGPL-3.0-only
// Holes told apart (CLEANUP.md K16): each open rim of a cleanup's mesh
// classed from its size and shape and the cloud round it, so the fill takes
// what the scan missed and leaves what the part has.
// - bore: round, with a wall going in from its rim (a drilled or cast hole's
//   open end): left open, whatever its size, as a modelling run leaves it.
// - marker: what another program's marker removal left. Where every scan has
//   its marker file (K52), a hole with a listed marker in its middle, and no
//   other; else by its shape: round, a sticker's size (2.5 to 14 mm), no wall.
// - gap: under the fill size, no wall: a place the scanner missed.
// - unscanned: larger, a side never seen: listed, filled only when asked.

import { fitPlane } from './clusters.js'
import { Grid, eigen3, spacingOf } from './grid.js'

export const HOLE_KINDS = ['bore', 'marker', 'gap', 'unscanned']

/** A listed marker's hole (mm): no wider than this, its middle no further than this from the marker's place (K52). */
const LISTED_ACROSS = 20
const LISTED_OFF = 2.5

/**
 * holes: [{ number, across, perimeter, centre }] (the engine's preview). Returns them with { kind, normal, round (the
 * perimeter over a circle's of that width), wall (the share of the rim's turn a wall was seen on) }. fillUnder: the
 * fill's size, mm. listed: { markers: [{ centre }] (markerfile.js markersListed: where the scans' own files say each
 * was), every (each scan has a file, so a hole at none of them is no marker's, whatever its shape) } or null.
 */
export function classifyHoles(cloud, holes, { fillUnder = 8, listed = null } = {}) {
  if (!holes?.length) return []
  const P = cloud.positions
  const n = cloud.count
  const sp = spacingOf(P, n)
  const reach = Math.max(...holes.map((h) => (Number(h.across) || 0) / 2 + Math.max(3, Number(h.across) || 0) + 1), 5)
  const grid = new Grid(P, n, Math.min(reach, 50))
  return holes.map((h) => {
    const c = h.centre.map(Number)
    const R = Math.max(sp, (Number(h.across) || 0) / 2)
    const round = h.perimeter > 0 && h.across > 0 ? +(h.perimeter / (Math.PI * h.across)).toFixed(2) : null
    // The surface round it: points from its rim out to as far again (2 mm at least), a plane fitted to them.
    const near = []
    grid.near(c[0], c[1], c[2], R + Math.max(2, R), (j) => near.push(j))
    const ring = near.filter((j) => {
      const d = Math.hypot(P[3 * j] - c[0], P[3 * j + 1] - c[1], P[3 * j + 2] - c[2])
      return d >= 0.9 * R && d <= R + Math.max(2, R)
    })
    const plane = ring.length >= 6 ? fitPlane(P, ring) : null
    // A wall: points at the rim's radius from its axis, along the axis away from the opening, all round it. The axis
    // is the plane's normal round the rim; where no face surrounds it (an open mesh's bore, ending where nothing was
    // scanned), the main directions of the points near it are tried too, and the one showing most wall taken.
    const depth = Math.min(6, Math.max(3, R))
    const deeper = []
    grid.near(c[0], c[1], c[2], Math.hypot(R * 1.25, depth), (j) => deeper.push(j))
    const wallAlong = (axis) => {
      const ref = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
      let u = [axis[1] * ref[2] - axis[2] * ref[1], axis[2] * ref[0] - axis[0] * ref[2], axis[0] * ref[1] - axis[1] * ref[0]]
      const lu = Math.hypot(...u)
      u = u.map((x) => x / lu)
      const v = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2], axis[0] * u[1] - axis[1] * u[0]]
      const sectors = [new Set(), new Set()]
      for (const j of deeper) {
        const d = [P[3 * j] - c[0], P[3 * j + 1] - c[1], P[3 * j + 2] - c[2]]
        const h = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]
        // Looked for just past the rim (3 to 6 mm in): a bore's wall starts there; the far face of a part does not.
        if (Math.abs(h) < Math.max(0.5, 2 * sp) || Math.abs(h) > depth) continue
        const a = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]
        const b = d[0] * v[0] + d[1] * v[1] + d[2] * v[2]
        const r = Math.hypot(a, b)
        if (r < 0.8 * R || r > 1.2 * R) continue
        sectors[h < 0 ? 0 : 1].add(Math.floor(((Math.atan2(b, a) + Math.PI) / (2 * Math.PI)) * 12) % 12)
      }
      return Math.max(sectors[0].size, sectors[1].size) / 12
    }
    const axes = plane ? [plane.normal] : []
    if (near.length >= 6) {
      const cov = [0, 0, 0, 0, 0, 0]
      for (const j of near) {
        const d = [P[3 * j] - c[0], P[3 * j + 1] - c[1], P[3 * j + 2] - c[2]]
        cov[0] += d[0] * d[0]
        cov[1] += d[0] * d[1]
        cov[2] += d[0] * d[2]
        cov[3] += d[1] * d[1]
        cov[4] += d[1] * d[2]
        cov[5] += d[2] * d[2]
      }
      axes.push(...eigen3(cov).vectors)
    }
    let nrm = plane?.normal ?? [0, 0, 1]
    let wall = 0
    for (const a of axes) {
      const w = wallAlong(a)
      if (w > wall + 1e-9) {
        wall = w
        if (w >= 7 / 12) nrm = a
      }
    }
    const isRound = round !== null && round <= 1.25 && !listed?.every
    const atListed = h.across >= 2.5 && h.across <= LISTED_ACROSS && Boolean(listed?.markers.some((m) => Math.hypot(m.centre[0] - c[0], m.centre[1] - c[1], m.centre[2] - c[2]) <= LISTED_OFF))
    // A bore's end at an open edge has a ragged rim: with its wall seen all round, roundish is enough.
    const kind = atListed ? 'marker' : round !== null && round <= 1.5 && wall >= 7 / 12 ? 'bore' : isRound && h.across >= 2.5 && h.across <= 14 ? 'marker' : h.across <= fillUnder ? 'gap' : 'unscanned'
    return { ...h, kind, normal: nrm.map((x) => +x.toFixed(4)), round, wall: +wall.toFixed(2) }
  })
}

/** The holes a fill by size takes: under the size, and not a bore's end (kept open) unless bores are asked for too. */
export function holesToFill(classed, { size = null, kind = null, bores = false } = {}) {
  return classed.filter((h) => (kind ? h.kind === kind : h.across <= size && (bores || h.kind !== 'bore'))).map((h) => h.number)
}
