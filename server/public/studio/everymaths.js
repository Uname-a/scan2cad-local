// SPDX-License-Identifier: AGPL-3.0-only
// The wizards over every region without the page (PARITY.md X16): which regions
// the part already goes over, what to try first and next for those it does not,
// and whether a try is worth keeping. everyregion.js builds the tries and asks
// the engine how the part fits after each.

import { dot } from './surfit.js'
import { distance2, nearestTriangle, pickMesh } from '../mesh/meshpick.js'

/** A place counts as the part's this many times T off it. */
const NEAR = 1.5
/** A region is made where so much of it lies on the part. */
const MADE = 0.6
/** A try is kept where the part gains at least this share of what its regions are of the scan. */
const WORTH = 0.3
/** And no less than this share of the scan, whatever they are. */
const LEAST = 0.0002
/** Turned faces are a part's first shape where they are so much of it. */
const TURNED = 0.15
/** Two that meet turning less than this go on smoothly into each other, degrees. */
const SMOOTH = 14
/** A small round's first rows of triangles have turned further, by so many of them and this at most, degrees. */
const ROWS = 3.5
const ROUNDED = 25
/** How far a wall may lean to the way it is pulled, and one from another of the same pull, degrees. */
const MOST_DRAFT = 8
const ALIKE = 0.4

const parallel = (a, b, cos = 0.9994) => Math.abs(dot(a, b)) > cos

/** How far places lie off the part's surface ({ positions, index } as the view has it), answered for one at a time: the distance, mm, `within` at most. */
export function offPart({ positions, index }, within) {
  const P = index ? new Float32Array(3 * index.length) : positions
  if (index) for (let i = 0; i < index.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = positions[3 * index[i] + k]
  const mesh = pickMesh(P)
  return (p) => {
    const t = nearestTriangle(mesh, p, within)
    return t < 0 ? within : Math.sqrt(distance2(mesh.positions, 9 * t, ...p))
  }
}

/** The share of a region's places the part goes over. */
export function madeOf(P, off, T) {
  let on = 0
  for (let i = 0; i < P.length; i += 3) if (off([P[i], P[i + 1], P[i + 2]]) < NEAR * T) on++
  return P.length ? (3 * on) / P.length : 0
}
export const isMade = (share) => share >= MADE

/** What reverse_body_compare counted of the scan as a share within the tolerance, or 0 where nothing was compared. */
export function shareIn(json) {
  const n = (x) => (typeof x === 'number' ? x : (x?.count ?? 0))
  const all = (json?.read ?? 0) + (json?.far?.count ?? n(json?.far?.inside) + n(json?.far?.outside))
  return all > 0 && Number.isFinite(json.within) ? json.within / all : 0
}
/** Whether the part is worth more with a try than without: was, is: shares of the scan within T; part: the share of the scan the try is about. */
export const worthIt = (was, is, part) => is - was >= Math.max(LEAST, WORTH * part)

/**
 * What a region no try is made for is, or null: 'round' and 'chamfer' stand along an edge, which the wizards leave to
 * Fillet and Chamfer; 'free' has no shape to be read off it.
 * wide: small rounds too whose faces the mesh shows at a corner, and the balls where rounds meet; the wizards have a try at
 * those, for a step's or a bar's end may look the same.
 */
export function leftTo(r, wide = false) {
  if (r.kind === 'free') return 'free'
  const turns = wide && r.kind !== 'cone' && r.r > 0 && r.triangles > 0 ? ((ROWS * Math.sqrt((2 * r.area) / r.triangles)) / r.r) * (180 / Math.PI) : 0
  const smooth = r.near.filter((m) => Math.abs(m.angleDeg) < Math.min(ROUNDED, Math.max(SMOOTH, turns)))
  const rim = r.near.reduce((s, m) => s + m.length, 0)
  const along = (list) => list.length > 1 && list.reduce((s, m) => s + m.length, 0) > 0.6 * rim
  // A ball among them is the corner where such rounds meet.
  if ((['round', 'ring', 'cone'].includes(r.kind) || (wide && r.kind === 'ball' && smooth.length > 2)) && along(smooth)) return 'round'
  if (['flat', 'cone'].includes(r.kind) && along(r.near.filter((m) => m.angleDeg > 20 && m.angleDeg < 70))) return 'chamfer'
  return null
}

const leanOf = (r, dir) => (Math.asin(Math.max(-1, Math.min(1, dot(r.normal, dir)))) * 180) / Math.PI
/** The flat walls that go round with one (at corners or smoothly), all leaning alike to the way something else of the part was pulled: a cover's inside, whose outside told the way. */
function roundWith(r, by, ways) {
  for (const dir of ways) {
    const lean = leanOf(r, dir)
    if (Math.abs(lean) > MOST_DRAFT) continue
    const chain = new Set([r.id])
    for (const id of chain) for (const m of by.get(id).near) if (by.get(m.id)?.kind === 'flat' && Math.abs(leanOf(by.get(m.id), dir) - lean) < ALIKE) chain.add(m.id)
    if (chain.size > 2) return [...chain].map((id) => by.get(id))
  }
  return []
}

const areaOf = (list) => list.reduce((s, r) => s + r.area, 0)
const ids = (list) => list.map((r) => r.id)
const row = (which, list) => ({ which, ids: ids(list), area: areaOf(list), key: `${which} ${ids(list).sort((a, b) => a - b)}` })
const once = (rows) => rows.filter((r, i) => rows.findIndex((q) => q.key === r.key) === i)

/** What a part may begin with, the likeliest first: { which wizard, ids, area, key }. regions: as they lie, all of them; runs: regionwork.js's. */
export function firstTries(regions, runs) {
  const by = new Map(regions.map((r) => [r.id, r]))
  const whole = areaOf(regions)
  const out = []
  const tube = regions.filter((r) => r.kind === 'round' && r.out).sort((a, b) => b.area - a.area)[0]
  if (tube && tube.near.some((m) => by.get(m.id)?.kind === 'ring' && Math.abs(m.angleDeg) < SMOOTH && Math.abs(by.get(m.id).r - tube.r) < 0.05 * tube.r)) out.push(row('pipe', [tube]))
  for (const run of runs.filter((r) => r.kind === 'turned')) {
    const list = run.regions.map((id) => by.get(id)).filter((r) => r.out !== false && r.kind !== 'ring')
    if (list.length && areaOf(list) > TURNED * whole) out.push(row('revolve', list))
  }
  // Drafted walls, and those that run on round their corners.
  for (const run of runs.filter((r) => r.kind === 'pulled' && r.draftDeg > 0.25)) out.push(row('extrude', run.regions.map((id) => by.get(id))))
  // The largest flat face each way: the outline may be the small end of a long part.
  const ways = []
  for (const r of regions.filter((x) => x.kind === 'flat').sort((a, b) => b.area - a.area)) {
    if (ways.length === 6) break
    if (ways.some((q) => dot(q.normal, r.normal) > 0.99) || r.area < 0.002 * whole) continue
    ways.push(r)
    out.push(row('extrude', [r]))
  }
  const bent = regions.filter((r) => r.kind !== 'flat' && r.area > 0.01 * whole)
  if (areaOf(bent) > 0.5 * whole) out.push(row('loft', bent))
  return once(out.filter((x) => x.ids.length))
}

/** What to try for the regions the part does not go over (left, as they lie), the largest first; several ways where one is not sure. */
export function nextTries(left, runs) {
  const by = new Map(left.map((r) => [r.id, r]))
  const some = [...left].filter((r) => !leftTo(r)).sort((a, b) => b.area - a.area)
  const out = []
  const ways = runs.filter((q) => q.kind === 'pulled').map((q) => q.dir)
  const inRun = (r, kind) => {
    const run = runs.filter((q) => q.kind === kind && q.regions.includes(r.id)).map((q) => q.regions.map((id) => by.get(id)).filter(Boolean))
    return run.sort((a, b) => b.length - a.length)[0] ?? [r]
  }
  for (const r of some) {
    if (r.kind === 'round') {
      // Bores and bosses of one size that stand side by side to the same depth are one feature.
      const same = some.filter((q) => q.kind === 'round' && q.out === r.out && parallel(q.axis, r.axis) && Math.abs(q.r - r.r) < Math.max(0.1, 0.03 * r.r) && Math.abs(dot(q.at.map((v, i) => v - r.at[i]), r.axis)) < 1 && Math.abs(q.area - r.area) < 0.3 * r.area)
      const turned = inRun(r, 'turned').filter((q) => q.out === r.out)
      if (turned.length > 1) out.push(row('revolve', turned))
      out.push(row('extrude', same))
      if (same.length > 1) out.push(row('extrude', [r]))
      out.push(row('primitive', [r]))
    } else if (r.kind === 'cone' || r.kind === 'ring' || r.kind === 'turned') {
      const turned = inRun(r, 'turned').filter((q) => q.out === r.out)
      if (turned.length > 1) out.push(row('revolve', turned))
      out.push(row('revolve', [r]))
      if (r.kind === 'cone') out.push(row('primitive', [r]))
    } else if (r.kind === 'ball') out.push(row('primitive', [r]))
    else {
      const walls = inRun(r, 'pulled')
      if (walls.length > 2) out.push(row('extrude', walls))
      const round = r.kind === 'flat' ? roundWith(r, by, ways) : []
      if (round.length) out.push(row('extrude', round))
      out.push(row('extrude', [r]))
    }
  }
  return once(out)
}
