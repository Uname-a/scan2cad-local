// SPDX-License-Identifier: AGPL-3.0-only
// Standard sizes in the report: each hole and boss of the part — its size as
// built, its size as the scan has it — beside the nearest standard size
// (ISO and ANSI clearance holes and tap drills, socket-head counterbores,
// radial bearings, thread blanks, round millimetres), and whether it was
// snapped to it and why. A standard counts only within ±T of the scan;
// a size snapped further from the scan than T is said so.

const IN = 25.4
const r2 = (x) => Number(x.toFixed(2))

/** Bores: [{ d, label, kind }] — what a round hole of that size is for. */
export const BORES = [
  // ISO 273 clearance holes: fine, medium, coarse.
  ...[
    ['M1.6', 1.7, 1.8, 2.0], ['M2', 2.2, 2.4, 2.6], ['M2.5', 2.7, 2.9, 3.1], ['M3', 3.2, 3.4, 3.6], ['M4', 4.3, 4.5, 4.8], ['M5', 5.3, 5.5, 5.8],
    ['M6', 6.4, 6.6, 7.0], ['M8', 8.4, 9.0, 10.0], ['M10', 10.5, 11.0, 12.0], ['M12', 13.0, 13.5, 14.5], ['M16', 17.0, 17.5, 18.5], ['M20', 21.0, 22.0, 24.0], ['M24', 25.0, 26.0, 28.0],
  ].flatMap(([m, f, md, c]) => [
    { d: f, label: `${m} clearance, fine (ISO 273)`, kind: 'clearance' },
    { d: md, label: `${m} clearance, medium (ISO 273)`, kind: 'clearance' },
    { d: c, label: `${m} clearance, coarse (ISO 273)`, kind: 'clearance' },
  ]),
  // Tap drills for coarse metric threads.
  ...[['M1.6', 1.25], ['M2', 1.6], ['M2.5', 2.05], ['M3', 2.5], ['M4', 3.3], ['M5', 4.2], ['M6', 5.0], ['M8', 6.8], ['M10', 8.5], ['M12', 10.2], ['M16', 14.0], ['M20', 17.5], ['M24', 21.0]].map(([m, d]) => ({ d, label: `${m} tap drill`, kind: 'tap' })),
  // Counterbores for ISO 4762 socket head cap screws.
  ...[['M3', 6.5], ['M4', 8.0], ['M5', 10.0], ['M6', 11.0], ['M8', 15.0], ['M10', 18.0], ['M12', 20.0]].map(([m, d]) => ({ d, label: `${m} socket head counterbore`, kind: 'counterbore' })),
  // ASME B18.2.8 clearance holes, close, normal and loose fit: each the hole's smallest diameter, its nominal drill, in
  // inches, as Machinery's Handbook 31st ed., Table 1a, gives them from ANSI/ASME B18.2.8-1999 (R2017). The normal
  // column held the close values from 1/4" to 1/2", and #6 to #10 matched neither (AUDIT-2026-11-30 V13).
  ...[
    ['#2', 0.094, 0.102, 0.116], ['#4', 0.12, 0.128, 0.144], ['#6', 0.154, 0.17, 0.185], ['#8', 0.18, 0.196, 0.213], ['#10', 0.206, 0.221, 0.238],
    ['1/4"', 0.266, 0.281, 0.297], ['5/16"', 0.328, 0.344, 0.359], ['3/8"', 0.391, 0.406, 0.422], ['1/2"', 0.531, 0.562, 0.609],
    ['5/8"', 0.656, 0.688, 0.734], ['3/4"', 0.781, 0.812, 0.906], ['7/8"', 0.906, 0.938, 1.031], ['1"', 1.031, 1.094, 1.156],
  ].flatMap(([s, c, n, l]) => [
    { d: r2(c * IN), label: `${s} clearance, close (ASME)`, kind: 'clearance' },
    { d: r2(n * IN), label: `${s} clearance, normal (ASME)`, kind: 'clearance' },
    { d: r2(l * IN), label: `${s} clearance, loose (ASME)`, kind: 'clearance' },
  ]),
  // UNC tap drills.
  ...[['#4-40', 0.089], ['#6-32', 0.1065], ['#8-32', 0.136], ['#10-24', 0.1495], ['1/4"-20', 0.201], ['5/16"-18', 0.257], ['3/8"-16', 0.3125], ['1/2"-13', 0.4219]].map(([s, d]) => ({ d: r2(d * IN), label: `${s} UNC tap drill`, kind: 'tap' })),
]

/** Radial ball bearings: designation, bore, outside diameter, width (mm). */
export const BEARINGS = [
  ['MR63', 3, 6, 2.5], ['623', 3, 10, 4], ['624', 4, 13, 5], ['MR105', 5, 10, 4], ['625', 5, 16, 5], ['626', 6, 19, 6], ['688', 8, 16, 5], ['698', 8, 19, 6], ['608', 8, 22, 7], ['609', 9, 24, 7],
  ['6800', 10, 19, 5], ['6900', 10, 22, 6], ['6000', 10, 26, 8], ['6200', 10, 30, 9], ['6001', 12, 28, 8], ['6201', 12, 32, 10], ['6202', 15, 35, 11], ['6203', 17, 40, 12], ['6204', 20, 47, 14],
]

const BEARING_SEATS = BEARINGS.map(([b, , od, w]) => ({ d: od, label: `${b} bearing seat (Ø${od} × ${w})`, kind: 'bearing' }))
// One shaft size for every bearing of that bore: "a 688, 698 or 608 bearing".
const SHAFTS = [...new Set(BEARINGS.map(([, bore]) => bore))].map((bore) => {
  const names = BEARINGS.filter(([, b]) => b === bore).map(([n]) => n)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
  return { d: bore, label: `shaft for a ${list} bearing (bore Ø${bore})`, kind: 'bearing' }
})
const BLANKS = [1.6, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24].map((m) => ({ d: m, label: `M${m} thread, major diameter`, kind: 'thread' }))

/** Bosses: what a round peg or shaft of that size is. */
export const BOSSES = [...BLANKS, ...SHAFTS]

/** Round millimetres, whole and half: the weakest match, a designer's round number. */
const roundMm = (d) => {
  const n = Math.round(d * 2) / 2
  return n > 0 ? { d: n, label: `Ø${n} mm, a round size`, kind: 'round' } : null
}

// Which kind wins a tie: what the part's own evidence most likely means.
const ORDER = { clearance: 0, tap: 1, counterbore: 2, bearing: 3, thread: 4, round: 5 }

/**
 * The nearest standard to a diameter, for a bore or a boss: { d, label,
 * kind, off } (off = d − the size given). Ties go to the likelier kind.
 */
export function nearestStandard(d, side) {
  const list = side === 'boss' ? [...BOSSES] : [...BORES, ...BEARING_SEATS]
  const round = roundMm(d)
  if (round) list.push(round)
  let best = null
  for (const s of list) {
    const off = Math.abs(s.d - d)
    if (!best || off < best.off - 1e-9 || (Math.abs(off - best.off) < 1e-9 && ORDER[s.kind] < ORDER[best.kind])) best = { ...s, off }
  }
  if (!best) return null
  // What else is just as near — a Ø22 bore is an M20 clearance and a 608 bearing seat: said, not picked silently. Round sizes left out.
  const also = list.filter((s) => s.label !== best.label && s.kind !== 'round' && Math.abs(Math.abs(s.d - d) - best.off) <= 0.005).map((s) => s.label)
  return { d: best.d, label: best.label, kind: best.kind, off: r2(best.d - d), ...(also.length ? { also: also.slice(0, 3) } : {}) }
}

/** A standard named with what is just as near: "M20 clearance … (or 608 bearing seat …)". */
export function nameOf(s) {
  return s ? `${s.label}${s.also?.length ? ` (or ${s.also.join(', ')})` : ''}` : ''
}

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
