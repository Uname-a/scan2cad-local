// SPDX-License-Identifier: AGPL-3.0-only
// Standard sizes in the report: each hole and boss of the part — its size as
// built, its size as the scan has it — beside the nearest standard size
// (ISO and ANSI clearance holes and tap drills, socket-head counterbores,
// radial bearings, thread blanks, round millimetres), and whether it was
// snapped to it and why. A standard counts only within ±T of the scan;
// a size snapped further from the scan than T is said so.

import { nearestStandard } from '../public/mesh/standardsizes.js'

export { BEARINGS, BORES, BOSSES, nameOf, nearestStandard } from '../public/mesh/standardsizes.js'

const r2 = (x) => Number(x.toFixed(2))

/**
 * The verdict for one round feature: built (the model's diameter), measured
 * (the scan's, or null), T. snapped: the built size is a standard; within:
 * that standard lies within ±T of the scan. inspect: the diameter is the CAD
 * part's the scan was held against (inspect.js), which nobody built or snapped.
 */
export function judge({ built, measured, side }, T, { inspect = false } = {}) {
  const ref = measured ?? built
  const near = nearestStandard(ref, side)
  const asBuilt = nearestStandard(built, side)
  const snapped = asBuilt && Math.abs(asBuilt.d - built) <= 0.005 && asBuilt.kind !== 'round' ? asBuilt : null
  const roundSnap = asBuilt && Math.abs(asBuilt.d - built) <= 0.005 && asBuilt.kind === 'round' ? asBuilt : null
  const offScan = (s) => (measured === null || measured === undefined ? null : r2(Math.abs(s.d - measured)))
  if (snapped) {
    const o = offScan(snapped)
    if (inspect) {
      const scan = o === null ? 'no scan to read it against' : `the scan is ${o} mm off it${o > T ? `: past ±${T} mm — check it` : `, within ±${T} mm`}`
      return { standard: snapped, snapped: true, verdict: `the CAD part is at the standard, Ø${snapped.d}; ${scan}` }
    }
    return o !== null && o > T
      ? { standard: snapped, snapped: true, verdict: `snapped to Ø${snapped.d}, ${o} mm off the scan: past ±${T} mm — check it` }
      : { standard: snapped, snapped: true, verdict: `snapped to Ø${snapped.d}${o !== null ? `, ${o} mm off the scan, within ±${T} mm` : ''}` }
  }
  const usable = near && near.kind !== 'round' && Math.abs(near.off) <= T ? near : null
  if (usable) {
    const o = offScan(usable)
    if (inspect) return { standard: usable, snapped: false, verdict: `the CAD part is Ø${built}, no standard size; the standard Ø${usable.d} is ${o ?? Math.abs(usable.off)} mm from the scan, within ±${T} mm` }
    return { standard: usable, snapped: false, verdict: `not snapped: built Ø${built}; the standard Ø${usable.d} is ${o ?? Math.abs(usable.off)} mm from the scan, within ±${T} mm — it could be` }
  }
  if (roundSnap) return { standard: roundSnap, snapped: true, verdict: `${inspect ? 'the CAD part is at ' : ''}a round size, Ø${roundSnap.d}; no standard within ±${T} mm of the scan` }
  return { standard: near && Math.abs(near.off) <= 3 * T ? near : null, snapped: false, verdict: `${inspect ? 'the CAD part is' : 'kept as built,'} Ø${built}: no standard within ±${T} mm of the scan` }
}

const unit = (v) => {
  const n = Math.hypot(...v)
  const u = v.map((x) => x / n)
  // One sign for a line: the first clear component positive.
  const k = u.findIndex((x) => Math.abs(x) > 1e-6)
  return u[k] < 0 ? u.map((x) => -x) : u
}

/**
 * The part's round features from its faces: cylinders grouped by side and
 * diameter (to 0.02 mm), each hole or peg counted once — the kernel splits a
 * cylinder into faces whose centroids lie off its axis, so faces on parallel
 * axes within 1.5 r of each other are one (two holes that close would cut
 * into each other) — rounds and chamfers left out, and only where the faces
 * go at least three-quarters round: a bore a slot cuts open is one, a slot's
 * or a rib's half-round end is not. faces: describe's faceList; reads:
 * Map(face index → { mean, read }) from the compare; skip: Set of feature
 * names to leave out; edges: describe's circle edges, which say how far round
 * each face goes (its rim's arc length over its radius) — the face's own
 * length is its area over its circumference, the same for a half face as for
 * a whole one, and says nothing of it.
 */
export function sweepOf(face, edges) {
  let best = 0
  for (const e of edges) {
    if (e.kind !== 'circle' || !Array.isArray(e.faces) || !e.faces.includes(face.index)) continue
    if (!(e.radius > 0) || Math.abs(e.radius - face.radius) > Math.max(1e-3, face.radius * 1e-3)) continue
    best = Math.max(best, Math.min(2 * Math.PI, e.length / e.radius))
  }
  return best
}

export function roundFeatures(faces, reads = new Map(), skip = new Set(), edges = []) {
  const groups = new Map()
  for (const f of faces) {
    if (f.kind !== 'cylinder' || !(f.radius > 0) || !Array.isArray(f.axis) || !Array.isArray(f.centroid)) continue
    if (skip.has(f.madeBy?.name ?? f.madeBy)) continue
    const side = f.side === 'boss' ? 'boss' : f.side === 'bore' ? 'bore' : null
    if (!side) continue
    const d = 2 * f.radius
    const a = unit(f.axis)
    // A point on the axis where the engine gives one; else the face's centroid, which a part face holds off it.
    const c = Array.isArray(f.center) ? f.center : f.centroid
    const dot = c[0] * a[0] + c[1] * a[1] + c[2] * a[2]
    const foot = c.map((x, i) => x - dot * a[i])
    const key = `${side}|${(Math.round(d / 0.02) * 0.02).toFixed(2)}`
    if (!groups.has(key)) groups.set(key, { side, built: r2(d), lines: [], feature: f.madeBy?.name ?? f.madeBy ?? '' })
    const g = groups.get(key)
    const near = (l) => Math.abs(l.axis[0] * a[0] + l.axis[1] * a[1] + l.axis[2] * a[2]) > 0.999 && Math.hypot(...l.foot.map((x, i) => x - foot[i])) <= 1.5 * f.radius
    let l = g.lines.find(near)
    if (!l) g.lines.push((l = { axis: a, foot, sweep: 0, mean: 0, read: 0 }))
    // How far round the face goes, from its rims.
    l.sweep += sweepOf(f, edges)
    const r = reads.get(f.index)
    if (r?.read > 0) {
      l.mean = (l.mean * l.read + r.mean * r.read) / (l.read + r.read)
      l.read += r.read
    }
  }
  const out = []
  for (const g of groups.values()) {
    const lines = g.lines.filter((l) => l.sweep >= 1.5 * Math.PI - 0.05)
    if (!lines.length) continue
    const read = lines.reduce((n, l) => n + l.read, 0)
    const mean = read ? lines.reduce((n, l) => n + l.mean * l.read, 0) / read : null
    // The scan stands outside the solid by mean (positive where it is outside). Outside a bore's wall is the hole's air,
    // so a bore is smaller by 2 × mean; outside a boss is past its surface, so a boss is larger (AUDIT-2026-11-30 V5).
    out.push({ side: g.side, feature: g.feature, count: lines.length, built: g.built, measured: mean === null ? null : r2(g.built + (g.side === 'bore' ? -2 : 2) * mean) })
  }
  return out.sort((a, b) => (a.side === b.side ? a.built - b.built : a.side === 'bore' ? -1 : 1))
}

/** The part's standard sizes, read from the engine; inspect: it is the CAD part the scan was held against (judge). Null when the faces cannot be read. */
export async function standardSizes({ tryCall, T, inspect = false, log = () => {} }) {
  const d = (await tryCall('reverse_body_describe', { edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json
  const faces = (d?.bodies ?? []).flatMap((b) => b.faceList ?? [])
  if (!faces.length) return d ? [] : null
  // The circle edges, for how far round each face goes (sweepOf).
  const e = (await tryCall('reverse_body_describe', { where: { kind: 'circle' } }, { quiet: true }))?.json
  const edges = (e?.bodies ?? []).flatMap((b) => b.edgeList ?? [])
  const rows = (await tryCall('reverse_feature_list', { detail: 'brief' }, { quiet: true }))?.json?.features ?? []
  const skip = new Set(rows.filter((r) => ['fillet', 'chamfer'].includes(r.kind)).map((r) => r.name))
  const cmp = (await tryCall('reverse_body_compare', { tolerance: T, faces: 200, features: 0, patches: 0, spots: 0, far: 0 }, { quiet: true }))?.json
  const reads = new Map((cmp?.faces ?? []).map((f) => [f.face?.index, { mean: f.mean, read: f.read }]))
  const list = roundFeatures(faces, reads, skip, edges).map((r) => ({ ...r, ...judge(r, T, { inspect }) }))
  const snapped = list.filter((r) => r.snapped).length
  if (list.length) log(`Standard sizes: ${list.length} round feature${list.length === 1 ? '' : 's'}, ${snapped} at a standard or round size`)
  return list
}
