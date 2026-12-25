// SPDX-License-Identifier: AGPL-3.0-only
// The scan's faces (ROADMAP A1), as Design X's automatic regions show them:
// read once a run has aligned the scan, from Banana Scan's scan_segment — its
// flat faces, and the runs of strips it finds to be one round surface. Kept
// with the job (regions.json) for the 3D view's Regions tool, which colours
// the scan's points by the face they lie on (public/regions.js), and told to
// the AI model in its brief: a bore or a boss with its axis and size, the
// faces to sketch on.
//
// scan_segment gives a round run its cylinder's radius and direction but no
// point on the axis: that is worked out here from the run's strips — each
// strip's middle less (a boss) or plus (a bore) the radius along its normal
// lies on the axis; the side whose points agree is the one.
//
// A cone or a sphere it cuts into runs of strips with no one axis or cylinder,
// several to the one surface: each such run's largest strip is asked for a
// sphere and for a cone (element_fit, which refuses what is none), and the runs
// that lie on the one found are its. The engine takes up to minutes over a fit
// that comes to nothing, so only what the strips themselves could be is asked
// for (couldBeSphere, couldBeCone).
//
// A hexagon (a hex boss, a hex socket) the segmenting reads as one round run,
// a cylinder too scattered to be one. Where its strips all face square to that
// cylinder's axis it is asked for as a cylinder, and the engine refuses one
// that has flats round its axis, saying their count, their size across, their
// corners, the axis and which way a flat faces (fitCylinderFromSeed). Six flats
// are a hexagon face (flatsIn, hexagonFace); a refusal that cannot be read so
// is passed over, as before, and logged. On a clean scan each of its flats is a
// flat face of its own: six that stand so are the hexagon too (hexagonsOfFlats),
// and stay flat faces besides, for the outlines and the walls read from those.

import { noisyCandidates } from './scanadvice.js'
import { wholeAnswer } from './spilled.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const unit = (a) => {
  const l = len(a)
  return l > 1e-12 ? mul(a, 1 / l) : null
}
const r3 = (v) => v.map((x) => Number(x.toFixed(3)) + 0)
const r2 = (x) => Number(x.toFixed(2))

/** Faces this small are left out: specks and the strips of a round face read one by one. */
export const MIN_AREA = 4
/** A round surface seen over less than this (mm²) is a sliver the segmenting misread, not a bore or a boss. */
export const MIN_ROUND_AREA = 8
/** At most this many flat faces kept, largest first. */
export const MAX_FACES = 40
/** A freeform surface is told by this many of its strips at most. */
const FREEFORM_STRIPS = 60

/**
 * A freeform surface's box and strips: each strip a flat piece of it, its points within its scatter and its bow (sagitta)
 * of its plane. tol is the most any strip allows.
 */
function freeformFace(pieces, noise) {
  const strips = pieces.map((s) => ({ point: r3(s.point), normal: r3(unit(s.normal)), box: s.box, tol: r2(Math.max(3 * (s.sigma ?? noise) + (s.curved?.sagitta ?? 0), 0.05)) }))
  return { box: union(pieces.map((s) => s.box)), tol: Math.max(...strips.map((s) => s.tol)), strips }
}

/** The box round several boxes. */
function union(boxes) {
  return { min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))), max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]))) }
}

/**
 * A round run's axis through space, from its strips (regions with point and normal) and cylinder
 * { radius, axis }: { centre, side: 'boss' | 'bore', spread } — or null when the strips do not agree.
 */
export function cylinderAxis(strips, cyl) {
  const dir = unit(cyl?.axis ?? [])
  if (!dir || !(cyl.radius > 0) || strips.length < 2) return null
  // A point's foot on the plane through the origin square to the axis: the axis is one point there.
  const flat = (p) => sub(p, mul(dir, dot(p, dir)))
  const try1 = (sign) => {
    const pts = strips.map((s) => flat(sub(s.point, mul(s.normal, sign * cyl.radius))))
    const c = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length)
    return { c, spread: Math.max(...pts.map((p) => len(sub(p, c)))) }
  }
  const boss = try1(1)
  const bore = try1(-1)
  const best = boss.spread <= bore.spread ? { ...boss, side: 'boss' } : { ...bore, side: 'bore' }
  // The strips meet on one axis within a tenth of the radius, or a millimetre.
  if (best.spread > Math.max(1, 0.1 * cyl.radius)) return null
  return { centre: r3(best.c), side: best.side, spread: r2(best.spread) }
}

/** A round face read as flat strips: each strip flat within its scatter, its bow across as a chord of the round at most this (mm) or 4 of its sigma ... */
const FACET_BOW = 0.15
/** ... its neighbours turned at least and at most this far from it round the axis, degrees ... */
const FACET_TURN_DEG = [4, 60]
/** ... and the radius such a round has, mm: a larger one the segmenting reads as curved; two strips alone only tell a small one. */
const FACET_RADIUS = [0.3, 10]
const FACET_TWO_RADIUS = 6
/** Each strip runs along this share of the largest one's reach along the axis at least: the strips of one round run its length. */
const FACET_ALONG = 0.5
/** A strip's normal this near square to the axis (cosine). */
const FACET_SQUARE = 0.05

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/**
 * The centre and signed radius of the round a few strips lie on, in the plane square to axis a: each strip's middle p
 * on the line from the axis along its normal n, p = c + q·n (q > 0 a boss, < 0 a bore). Least squares in c (two ways
 * across) and q; null where the strips do not pin them. { c (3D, on the plane through the origin), q, off (the most a
 * strip's middle lies off its line, mm) }.
 */
function facetFit(strips, a) {
  const u = unit(Math.abs(a[0]) < 0.9 ? [0, a[2], -a[1]] : [-a[2], 0, a[0]])
  const v = cross(a, u)
  const rows = strips.flatMap((s) => [
    [[1, 0, dot(s.normal, u)], dot(s.point, u)],
    [[0, 1, dot(s.normal, v)], dot(s.point, v)],
  ])
  const x = solved(rows, 3)
  if (!x) return null
  const [cu, cv, q] = x
  const off = Math.max(...strips.map((s) => Math.hypot(dot(s.point, u) - cu - q * dot(s.normal, u), dot(s.point, v) - cv - q * dot(s.normal, v))))
  return { c: add(mul(u, cu), mul(v, cv)), q, off }
}

/** A box's reach along a, [from, to], from its corners. */
function reachAlong(box, a) {
  const along = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => dot([0, 1, 2].map((i) => ((k >> i) & 1 ? box.max[i] : box.min[i])), a))
  return [Math.min(...along), Math.max(...along)]
}

/**
 * Round faces the segmenting read as flat strips side by side (a sheet's bend, a large round): strips square to one
 * axis, each turned a little from the next, their middles on lines from one axis at one radius, each as flat as a
 * chord of that round so wide would be. planes: scan_segment's flat regions. Returns { rounds: [as regionsOf's, with
 * strips: how many], used: Set of the strips' ids }.
 */
export function facetedRounds(planes, noise = 0.02) {
  const strips = planes
    .filter((r) => !r.curved && Array.isArray(r.normal) && Array.isArray(r.point) && r.box && r.area >= 1)
    .map((r) => ({ ...r, normal: unit(r.normal) }))
    .filter((r) => r.normal)
    .sort((p, q) => q.area - p.area)
  const widthOf = (s, a) => {
    const [s0, s1] = reachAlong(s.box, a)
    return s1 - s0 > 0 ? s.area / (s1 - s0) : Infinity
  }
  // A chord of the round as wide as the strip bows by r − √(r² − w²/4): no more than the strip's own flatness allows.
  const flatEnough = (s, a, r) => {
    const w = widthOf(s, a)
    return w < 2 * r && r - Math.sqrt(r * r - (w * w) / 4) <= Math.max(FACET_BOW, 4 * (s.sigma ?? noise))
  }
  const tolOf = (r) => Math.max(0.15, 0.02 * r)
  // Every pair of strips that could be two of one round's, the closest first.
  const pairs = []
  for (let i = 0; i < strips.length; i++) {
    for (let j = i + 1; j < strips.length; j++) {
      const [A, B] = [strips[i], strips[j]]
      const turn = Math.acos(Math.max(-1, Math.min(1, dot(A.normal, B.normal)))) * (180 / Math.PI)
      if (turn < FACET_TURN_DEG[0] || turn > FACET_TURN_DEG[1]) continue
      const a = unit(cross(A.normal, B.normal))
      const fit = a && facetFit([A, B], a)
      const r = Math.abs(fit?.q ?? 0)
      if (!fit || r < FACET_RADIUS[0] || r > FACET_RADIUS[1] || fit.off > tolOf(r) || !flatEnough(A, a, r) || !flatEnough(B, a, r)) continue
      pairs.push({ A, B, a, fit })
    }
  }
  pairs.sort((p, q) => p.fit.off - q.fit.off)
  const used = new Set()
  const rounds = []
  for (const { A, B, a, fit: first } of pairs) {
    if (used.has(A.id) || used.has(B.id)) continue
    let fit = first
    // The strips beside them on the same round, one at a time.
    const members = [A, B]
    for (let grew = true; grew; ) {
      grew = false
      for (const s of strips) {
        if (used.has(s.id) || members.includes(s) || Math.abs(dot(s.normal, a)) > FACET_SQUARE) continue
        const p = sub(s.point, mul(a, dot(s.point, a)))
        if (len(sub(sub(p, fit.c), mul(s.normal, fit.q))) > tolOf(Math.abs(fit.q)) || !flatEnough(s, a, Math.abs(fit.q))) continue
        const next = facetFit([...members, s], a)
        if (!next || Math.sign(next.q) !== Math.sign(fit.q) || next.off > tolOf(Math.abs(next.q))) continue
        members.push(s)
        fit = next
        grew = true
      }
    }
    if (members.length < 3 && Math.abs(fit.q) > FACET_TWO_RADIUS) continue
    // Side by side along the round's length, not strips here and there along the axis.
    const [l0, l1] = reachAlong(members[0].box, a)
    if (members.some((s) => {
      const [s0, s1] = reachAlong(s.box, a)
      return Math.min(s1, l1) - Math.max(s0, l0) < FACET_ALONG * Math.min(s1 - s0, l1 - l0)
    })) continue
    // Each strip turned at most FACET_TURN_DEG[1] from the next round the axis: one face, not strips far apart.
    const ref = members[0].normal
    const side = cross(a, ref)
    const angles = members.map((s) => Math.atan2(dot(s.normal, side), dot(s.normal, ref)) * (180 / Math.PI)).sort((p, q) => p - q)
    if (angles.some((x, k) => k && x - angles[k - 1] > FACET_TURN_DEG[1])) continue
    const area = members.reduce((t, s) => t + s.area, 0)
    if (area < MIN_ROUND_AREA) continue
    // A strip's plane runs through the middle of its points, on an arc of the round: short of the radius by r(1 − sin α / α), its
    // half angle α across.
    const q = Math.abs(fit.q)
    const onArc = (w) => {
      let r = q
      for (let k = 0; k < 6; k++) {
        const half = Math.asin(Math.min(1, w / (2 * r)))
        r = half > 1e-9 ? (q * half) / Math.sin(half) : q
      }
      return r
    }
    const radius = members.reduce((t, s) => t + s.area * onArc(widthOf(s, a)), 0) / area
    const along = members.reduce((t, s) => t + s.area * dot(s.point, a), 0) / area
    for (const s of members) used.add(s.id)
    rounds.push({
      id: `r${members[0].id}f`,
      kind: 'cylinder',
      side: fit.q > 0 ? 'boss' : 'bore',
      axis: r3(a),
      centre: r3(add(fit.c, mul(a, along))),
      radius: r2(radius),
      tol: r2(Math.max(3 * noise, 0.05) + radius - q),
      area: r2(area),
      box: union(members.map((s) => s.box)),
      strips: members.length,
    })
  }
  return { rounds, used }
}

/**
 * scan_segment's answer as the faces kept:{ noise, faces: [{ id, kind: 'plane', normal, point, tol, area, box }],
 * rounds: [{ id, kind: 'cylinder', side, axis, centre, radius, tol, area, box }], freeform: [{ id, kind: 'freeform', area, note, box, strips: [{ point, normal, box, tol }] }] },
 * each list largest first. taken: the runs that are cones or spheres, left out. tol (mm): how far off its surface a point may lie and be the face's.
 */
export function regionsOf(seg, taken = new Set()) {
  const all = seg?.regions ?? []
  const byId = new Map(all.map((r) => [r.id, r]))
  const noise = Number(seg?.noise) || 0.02
  const inRun = new Set()
  const rounds = []
  const freeform = []
  for (const run of seg?.curvedRuns ?? []) {
    const strips = (run.regions ?? []).map((id) => byId.get(id)).filter(Boolean)
    for (const s of strips) inRun.add(s.id)
    // Part of a cone or a sphere (conesAndSpheres).
    if (taken.has(run.id)) continue
    const at = run.cylinder && strips.length >= 2 ? cylinderAxis(strips, run.cylinder) : null
    if (at) {
      rounds.push({
        id: `r${run.id}`,
        kind: 'cylinder',
        side: at.side,
        axis: r3(unit(run.cylinder.axis)),
        centre: at.centre,
        radius: r2(run.cylinder.radius),
        tol: r2(Math.max(3 * (run.cylinder.sigma ?? noise), 0.05)),
        area: r2(run.area ?? 0),
        box: union(strips.map((s) => s.box)),
      })
    } else {
      // A freeform surface as one face: its strips, each a small flat piece of it, the largest first, to tell its points by.
      const pieces = strips.filter((s) => Array.isArray(s.point) && Array.isArray(s.normal) && s.box).sort((a, b) => (b.area ?? 0) - (a.area ?? 0)).slice(0, FREEFORM_STRIPS)
      freeform.push({ id: `f${run.id}`, kind: 'freeform', area: r2(run.area ?? 0), note: String(run.note ?? '').split(':')[0], ...(pieces.length ? freeformFace(pieces, noise) : {}) })
    }
  }
  // One round surface the segmenting split in two runs: coaxial, one size, taken as one. A sliver is left out.
  const merged = []
  for (const c of rounds.sort((a, b) => b.area - a.area)) {
    const same = merged.find((m) => {
      const d = sub(c.centre, m.centre)
      return Math.abs(dot(c.axis, m.axis)) > 0.995 && len(sub(d, mul(m.axis, dot(d, m.axis)))) < Math.max(0.5, 0.05 * m.radius) && Math.abs(c.radius - m.radius) <= 0.05 * m.radius && c.side === m.side
    })
    if (same) {
      same.area = r2(same.area + c.area)
      same.box = union([same.box, c.box])
    } else if (c.area >= MIN_ROUND_AREA) merged.push(c)
  }
  rounds.length = 0
  rounds.push(...merged)
  // Rounds read as flat strips side by side, joined to a round of theirs already found or kept as their own.
  const faceted = facetedRounds(all.filter((r) => !inRun.has(r.id)), noise)
  for (const c of faceted.rounds) {
    const same = rounds.find((m) => {
      const d = sub(c.centre, m.centre)
      return Math.abs(dot(c.axis, m.axis)) > 0.995 && len(sub(d, mul(m.axis, dot(d, m.axis)))) < Math.max(0.5, 0.05 * m.radius) && Math.abs(c.radius - m.radius) <= 0.1 * m.radius && c.side === m.side
    })
    if (same) {
      same.area = r2(same.area + c.area)
      same.box = union([same.box, c.box])
    } else rounds.push(c)
  }
  const faces = all
    .filter((r) => !r.curved && !inRun.has(r.id) && !faceted.used.has(r.id) && r.area >= MIN_AREA && Array.isArray(r.normal) && Array.isArray(r.point) && r.box)
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_FACES)
    .map((r) => ({ id: `p${r.id}`, kind: 'plane', normal: r3(r.normal), point: r3(r.point), tol: r2(Math.max(3 * (r.sigma ?? noise), 0.05)), area: r2(r.area), box: r.box }))
  return { noise, faces, rounds: rounds.sort((a, b) => b.area - a.area), freeform: freeform.sort((a, b) => b.area - a.area) }
}

/** Cones and spheres asked for at most this often; each at least this large, mm². */
const ASKED = 14
/** And none once the fits have taken this long, ms: a fit that comes to nothing can take half a minute, and the rest are the smaller runs. */
const ASK_MS = 30000
const MIN_FITTED_AREA = 30
/** A cone nearer a cylinder than this, or flatter than its complement, is none, degrees … */
const CONE_DEG = [1.5, 85]
/** … but a moulding's drafted wall, from this: seen most of the way round, and narrowing by far more than its scatter. */
const DRAFT_DEG = 0.3
const DRAFT_COVER = 200
const DRAFT_TIMES = 8
const DRAFT_MM = 0.1
/** A run's strips are a sphere's where they lie within this share of its radius of it, but never more nor less than these, mm … */
const SPHERE_OFF = [0.08, 0.3, 0.5]
/** … and reach no further from its middle than it does, and a cone's where their normals stand to one axis within this (a sine). */
const SPHERE_PAST = [1, 1.25]
const CONE_OFF = 0.08

/** A hexagon's six flats' outward normals: its flatDir turned round the axis a sixth of a turn at a time. */
function hexNormals(f) {
  const across = cross(f.axis, f.flatDir)
  return [0, 1, 2, 3, 4, 5].map((k) => add(mul(f.flatDir, Math.cos((k * Math.PI) / 3)), mul(across, Math.sin((k * Math.PI) / 3))))
}

/** How far a point lies off a fitted sphere, cone or hexagon, and its surface's outward normal there. */
function offSurface(f, p) {
  const d = sub(p, f.centre)
  if (f.kind === 'sphere') return { off: len(d) - f.radius, normal: unit(d) ?? [0, 0, 1] }
  if (f.kind === 'hexagon') {
    // Off the flat it stands furthest out from: a point near a flat is off that one.
    const out = sub(d, mul(f.axis, dot(d, f.axis)))
    return hexNormals(f)
      .map((n) => ({ off: dot(out, n) - f.across / 2, normal: n }))
      .reduce((a, b) => (b.off > a.off ? b : a))
  }
  const t = dot(d, f.axis)
  const out = sub(d, mul(f.axis, t))
  const a = (f.halfAngle * Math.PI) / 180
  // Its radius falls along the axis where halfAngle is positive.
  return { off: (len(out) - (f.radius - t * Math.tan(a))) * Math.cos(a), normal: unit(add(mul(unit(out) ?? [1, 0, 0], Math.cos(a)), mul(f.axis, Math.sin(a)))) }
}

/** A fit of the engine's (element_fit) as a face: a sphere, or a cone whose axis points the way it narrows; null for one that is none. */
export function fittedFace(json, noise) {
  const f = json?.element?.fit
  const region = json?.region
  if (!f || !region?.box || !(region.area >= MIN_FITTED_AREA) || !(f.sigma <= Math.max(2.5 * noise, 0.05))) return null
  const tol = r2(Math.max(3 * f.sigma, 0.05))
  if (f.kind === 'sphere' && f.radius > 0 && region.area >= 0.04 * 4 * Math.PI * f.radius ** 2) return { kind: 'sphere', centre: r3(f.center), radius: r2(f.radius), tol, area: r2(region.area), box: region.box }
  if (f.kind !== 'cone' || !(f.radius > 0) || !(f.halfAngle <= CONE_DEG[1]) || !(f.coverage >= 60)) return null
  const narrows = Math.abs(f.radius1 - f.radius2)
  if (!(f.halfAngle >= CONE_DEG[0]) && !(f.halfAngle >= DRAFT_DEG && f.coverage >= DRAFT_COVER && narrows >= Math.max(DRAFT_MM, DRAFT_TIMES * f.sigma))) return null
  // The axis from its wide end to its narrow one; radius1 is at its start.
  const axis = unit(f.axis)
  return { kind: 'cone', centre: r3(f.center), axis: r3(f.radius2 > f.radius1 ? mul(axis, -1) : axis), radius: r2(f.radius), halfAngle: r2(f.halfAngle), tol, area: r2(region.area), box: region.box }
}

/** A number and a vector as the engine writes them in a refusal. */
const NUM = '-?\\d+(?:\\.\\d+)?(?:e-?\\d+)?'
const VEC = `\\[(${NUM}), (${NUM}), (${NUM})\\]`
/**
 * The flats round the axis a refused cylinder showed, in the engine's words (fitCylinderFromSeed turnedDownAs): "not round:
 * 6 flats round the axis in 9 of 10 slices, 5.00 from it (10.00 across), corners to R5.70[, round at …]; axis [0, 0, 1]
 * through [10, 20, 5], one flat square to [1, 0, 0]".
 */
const FLATS = new RegExp(`not round: (\\d+) flats round the axis in \\d+ of \\d+ slices, (${NUM}) from it(?: \\((${NUM}) across\\))?, corners to R(${NUM})[^;]*; axis ${VEC} through ${VEC}, one flat square to ${VEC}`)

/** A refusal of element_fit's cylinder read for its flats: { count, apothem, across, corner, axis, point, flatDir }, or null where it says none. */
export function flatsIn(message) {
  const m = FLATS.exec(String(message ?? ''))
  if (!m) return null
  const n = m.slice(1).map((x) => (x === undefined ? null : Number(x)))
  const out = { count: n[0], apothem: n[1], across: n[2] ?? 2 * n[1], corner: n[3], axis: n.slice(4, 7), point: n.slice(7, 10), flatDir: n.slice(10, 13) }
  return [out.count, out.apothem, out.across, out.corner, ...out.axis, ...out.point, ...out.flatDir].every(Number.isFinite) ? out : null
}

/** A hexagon's corners lie this far out at most, as a share of its flats' (a sharp corner 1.155 of it; the rest the scan's scatter). */
const HEX_CORNER = 1.25
/** A flat faces this near square to the axis at least (a cosine). */
const HEX_SQUARE = 0.1

/**
 * The flats of a refused cylinder (flatsIn) as a face, if they are a hexagon's: { kind: 'hexagon', axis, centre, across,
 * corner, flatDir, tol, area, box }, its box the strips', its tol theirs; null for any other count or a reading that
 * does not hold together. side is the caller's, by the way its strips face.
 */
export function hexagonFace(h, strips, noise, area) {
  if (h?.count !== 6 || !(h.apothem > 0) || !(h.corner >= h.apothem && h.corner <= HEX_CORNER * h.apothem)) return null
  const axis = unit(h.axis)
  const flat = unit(h.flatDir ?? [])
  const boxes = strips.filter((s) => s.box).map((s) => s.box)
  if (!axis || !flat || Math.abs(dot(axis, flat)) > HEX_SQUARE || !boxes.length) return null
  const tol = r2(Math.max(3 * Math.max(...strips.map((s) => s.sigma ?? noise)), 0.05))
  return { kind: 'hexagon', axis: r3(axis), centre: r3(h.point), across: r2(2 * h.apothem), corner: r2(h.corner), flatDir: r3(unit(sub(flat, mul(axis, dot(flat, axis))))), tol, area: r2(area ?? 0), box: union(boxes) }
}

/** Six flats are one hexagon where their directions and their axis' agree within this (a sine, 1.5°), and each lies on it within this, mm. */
const HEX_TURN = 0.026
const HEX_OFF = 0.12
/** A flat's middle stands off the middle of its side by this share of the side at most. */
const HEX_ASIDE = 0.35
/** Larger than this across, mm, six walls are a part's outline, not a nut's or a key's. */
const HEX_MOST = 80

/** A flat region's reach along a, [from, to]: its plane's within its box, which on a leaning flat stops well short of the box's corners. */
function flatReach(f, a) {
  const { min, max } = f.box
  const at = []
  const pad = 1e-6
  for (const k of [0, 1, 2]) {
    if (Math.abs(f.normal[k]) < 1e-6) continue
    const [i, j] = [0, 1, 2].filter((x) => x !== k)
    for (const p of [min[i], max[i]])
      for (const q of [min[j], max[j]]) {
        const x = [0, 0, 0]
        x[i] = p
        x[j] = q
        x[k] = f.point[k] - (f.normal[i] * (p - f.point[i]) + f.normal[j] * (q - f.point[j])) / f.normal[k]
        if (x[k] >= min[k] - f.tol - pad && x[k] <= max[k] + f.tol + pad) at.push(dot(x, a))
      }
  }
  return at.length > 1 ? [Math.min(...at), Math.max(...at)] : reachAlong(f.box, a)
}

/**
 * The hexagons six of the scan's flat faces are (a nut's shape standing on a part, a socket let into one), read each as
 * its own flat: six ways round one axis, a sixth of a turn apart, all as far from it. Each as hexagonFace's, side with it,
 * its ends along its axis from its centre ([lo, hi]: a flat face square to the axis at an end is that end), and flats,
 * its faces' ids.
 */
export function hexagonsOfFlats(faces) {
  const planes = (faces ?? []).filter((f) => f.kind === 'plane' && f.box)
  const used = new Set()
  const out = []
  for (let i = 0; i < planes.length; i++) {
    if (used.has(planes[i].id)) continue
    const f = planes[i]
    for (let j = 0; j < planes.length; j++) {
      const g = planes[j]
      // The next flat round: a sixth of a turn from this one.
      if (j === i || used.has(g.id) || Math.abs(dot(f.normal, g.normal) - 0.5) > HEX_TURN) continue
      const axis = unit(cross(f.normal, g.normal))
      const side = cross(axis, f.normal)
      const near = planes.filter((p) => !used.has(p.id) && Math.abs(dot(p.normal, axis)) <= HEX_TURN)
      const six = [0, 1, 2, 3, 4, 5].map((k) => add(mul(f.normal, Math.cos((k * Math.PI) / 3)), mul(side, Math.sin((k * Math.PI) / 3))))
      const sixth = (k) => near.filter((p) => dot(p.normal, six[k]) > 1 - HEX_TURN * HEX_TURN)
      const ways = [[f], [g], sixth(2), sixth(3), sixth(4), sixth(5)]
      if (ways.some((w) => !w.length)) continue
      // f, g and the one across from f settle its middle and its size: the rest have to agree.
      let best = null
      for (const across of ways[3]) {
        const x = solved([f, g, across].map((p) => [[dot(p.normal, f.normal), dot(p.normal, side), 1], dot(p.normal, p.point)]), 3)
        if (!x || !(Math.abs(x[2]) * 2 >= 1.5) || Math.abs(x[2]) * 2 > HEX_MOST) continue
        const c = add(mul(f.normal, x[0]), mul(side, x[1]))
        const s = (2 * Math.abs(x[2])) / Math.sqrt(3)
        const off = (p) => Math.abs(dot(p.normal, sub(p.point, c)) - x[2])
        const aside = (p) => Math.abs(dot(cross(axis, p.normal), sub(p.point, c)))
        const fits = ways.map((w) => w.filter((p) => off(p) <= HEX_OFF && aside(p) <= HEX_ASIDE * s).sort((p, q) => q.area - p.area)[0])
        if (fits.every(Boolean) && (!best || fits.reduce((t, p) => t + p.area, 0) > best.reduce((t, p) => t + p.area, 0))) best = fits
      }
      if (!best) continue
      // All six, least squares.
      const x = solved(best.map((p) => [[dot(p.normal, f.normal), dot(p.normal, side), 1], dot(p.normal, p.point)]), 3)
      const c = add(mul(f.normal, x[0]), mul(side, x[1]))
      const boss = x[2] > 0
      const apothem = Math.abs(x[2])
      const corner = (2 * apothem) / Math.sqrt(3)
      const reaches = best.map((p) => flatReach(p, axis))
      let [lo, hi] = [Math.min(...reaches.map((r) => r[0])), Math.max(...reaches.map((r) => r[1]))]
      let floor = false
      // Its cap, or a socket's floor: a flat square to the axis within its corners, by one of its ends.
      for (const p of planes) {
        const n = dot(p.normal, axis)
        const at = dot(p.point, axis)
        const past = sub(sub(p.point, c), mul(axis, dot(sub(p.point, c), axis)))
        if (Math.abs(n) < 1 - HEX_TURN * HEX_TURN || len(past) > apothem || p.area > 1.1 * 2 * Math.sqrt(3) * apothem ** 2) continue
        if (n > 0 === boss) {
          if (at > (lo + hi) / 2 && at < hi + 1) hi = at
        } else if (at < (lo + hi) / 2 && at > lo - 1) {
          lo = at
          floor = true
        }
      }
      // A socket with a floor is open at its other end: on past it, so no skin is left over its mouth.
      if (!boss && floor) hi += 0.5
      const mid = (lo + hi) / 2
      for (const p of best) used.add(p.id)
      out.push({
        kind: 'hexagon',
        side: boss ? 'boss' : 'bore',
        axis: r3(axis),
        centre: r3(add(c, mul(axis, mid))),
        across: r2(2 * apothem),
        corner: r2(corner),
        flatDir: r3(f.normal),
        ends: [r2(lo - mid), r2(hi - mid)],
        tol: Math.max(...best.map((p) => p.tol)),
        area: r2(best.reduce((t, p) => t + p.area, 0)),
        box: union(best.map((p) => p.box)),
        flats: best.map((p) => p.id),
      })
      break
    }
  }
  return out
}

/** Whether a run read as a scattered cylinder could be a prism round its axis: every strip facing square to it. */
export function couldBePrism(strips, cyl) {
  const a = unit(cyl?.axis ?? [])
  return Boolean(a) && strips.length >= 2 && strips.every((s) => Math.abs(dot(unit(s.normal) ?? a, a)) <= HEX_SQUARE)
}

/** The n unknowns of A x = b that leave least, by the normal equations, or null where they do not settle it. */
function solved(rows, n) {
  const M = Array.from({ length: n }, () => new Array(n + 1).fill(0))
  for (const [a, b] of rows) for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) M[i][j] += a[i] * (j < n ? a[j] : b)
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-9) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) if (r !== c) for (let f = M[r][c] / M[c][c], k = c; k <= n; k++) M[r][k] -= f * M[c][k]
  }
  return M.map((row, i) => row[n] / row[i])
}

/** Whether strips (regions with point, normal, box) could be a sphere's: each a radius along its normal from one point, and within it. */
export function couldBeSphere(strips) {
  const x = solved(strips.flatMap((s) => [0, 1, 2].map((k) => [[k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, s.normal[k]], s.point[k]])), 4)
  if (!x) return false
  const [c, r] = [x.slice(0, 3), Math.abs(x[3])]
  const off = strips.map((s) => len(sub(s.point, add(c, mul(s.normal, x[3])))))
  if (Math.sqrt(off.reduce((a, o) => a + o * o, 0) / off.length) > Math.min(Math.max(SPHERE_OFF[0] * r, SPHERE_OFF[1]), SPHERE_OFF[2])) return false
  // A long round is none: its strips run on past the sphere their middles are on.
  return strips.every((s) => !s.box || len(sub(s.box.max, s.box.min)) / 2 <= SPHERE_PAST[1] * r + SPHERE_PAST[0])
}

/** Whether strips could be a cone's: their normals at one angle to some axis. Fewer than four always could. */
export function couldBeCone(strips) {
  if (strips.length < 4) return true
  const mean = mul(strips.reduce((a, s) => add(a, s.normal), [0, 0, 0]), 1 / strips.length)
  const d = strips.map((s) => sub(s.normal, mean))
  const C = [0, 1, 2].map((i) => [0, 1, 2].map((j) => d.reduce((a, v) => a + v[i] * v[j], 0) / d.length))
  // The least of the spread's three ways: the smallest root of its characteristic.
  const t = C[0][0] + C[1][1] + C[2][2]
  const p = Math.sqrt((([0, 1, 2].reduce((a, i) => a + (C[i][i] - t / 3) ** 2, 0) + 2 * (C[0][1] ** 2 + C[0][2] ** 2 + C[1][2] ** 2)) / 6))
  if (p < 1e-9) return true
  const B = C.map((row, i) => row.map((v, j) => (v - (i === j ? t / 3 : 0)) / p))
  const det = B[0][0] * (B[1][1] * B[2][2] - B[1][2] * B[2][1]) - B[0][1] * (B[1][0] * B[2][2] - B[1][2] * B[2][0]) + B[0][2] * (B[1][0] * B[2][1] - B[1][1] * B[2][0])
  const least = t / 3 + 2 * p * Math.cos(Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3 + (2 * Math.PI) / 3)
  return Math.sqrt(Math.max(0, least)) <= CONE_OFF
}

/** The cones and spheres among a segmented scan's round runs: [{ face, runs: the runs' ids it takes }]. */
export async function conesAndSpheres({ tryCall, seg, now = Date.now, log = () => {} }) {
  const byId = new Map((seg?.regions ?? []).map((r) => [r.id, r]))
  const noise = Number(seg?.noise) || 0.02
  const found = []
  const onOne = (f, s) => {
    const { off, normal } = offSurface(f, s.point)
    // A strip is flat where the surface is round: its middle a little inside. Facing as the surface does, or straight back.
    return Math.abs(off) <= Math.max(0.25, 0.05 * (f.radius ?? f.across / 2)) && Math.abs(dot(normal, s.normal)) > 0.9
  }
  let asked = 0
  let late = 0
  const from = now()
  for (const run of [...(seg?.curvedRuns ?? [])].sort((a, b) => (b.area ?? 0) - (a.area ?? 0))) {
    const strips = (run.regions ?? []).map((id) => byId.get(id)).filter((r) => r && Array.isArray(r.point) && Array.isArray(r.normal))
    if (!strips.length) continue
    // Most of it on one found already.
    const held = found.find((f) => strips.filter((s) => onOne(f.face, s)).length > strips.length / 2)
    if (held) {
      held.runs.push(run.id)
      continue
    }
    // A cylinder as true as the scan's own noise is one.
    if (run.cylinder && run.cylinder.sigma <= 1.5 * noise) continue
    if (asked >= ASKED || (run.area ?? 0) < MIN_ROUND_AREA) continue
    // A scattered cylinder whose strips all face square to its axis is asked for as one first: a hexagon is refused with its flats.
    const kinds = [...(couldBePrism(strips, run.cylinder) ? ['cylinder'] : []), ...(couldBeSphere(strips) ? ['sphere'] : []), ...(couldBeCone(strips) ? ['cone'] : [])]
    if (!kinds.length) continue
    if (now() - from > ASK_MS) {
      late++
      continue
    }
    asked++
    const mid = [...strips].sort((a, b) => (b.area ?? 0) - (a.area ?? 0))[0]
    for (const kind of kinds) {
      const name = `Face ${kind} ${run.id}`
      let refusal = ''
      const json = (await tryCall('element_fit', { kind, at: { point: mid.point }, name }, { quiet: true, refused: (e) => (refusal = String(e?.message ?? '')) }))?.json
      if (kind === 'cylinder') {
        // One after all: the run stays the cylinder it was read as, and may still be a cone.
        if (json?.element) {
          await tryCall('element_remove', { element: name }, { quiet: true })
          continue
        }
        const face = hexagonFace(flatsIn(refusal), strips, noise, run.area)
        if (face && onOne(face, mid)) {
          face.side = dot(offSurface(face, mid.point).normal, mid.normal) >= 0 ? 'boss' : 'bore'
          found.push({ face, runs: [run.id] })
          break
        }
        // Flats said but not read as a hexagon on these strips: passed over, as before.
        if (/\bflats\b/.test(refusal)) log(`Round run ${run.id}: the engine saw flats round its axis, not read as a hexagon here, passed over (${refusal.slice(0, 300)})`)
        continue
      }
      if (!json?.element) continue
      await tryCall('element_remove', { element: name }, { quiet: true })
      const face = fittedFace(json, noise)
      if (!face || !onOne(face, mid)) continue
      // As true as the cylinder the strips were read as, or truer.
      if (run.cylinder && json.element.fit.sigma > 0.8 * run.cylinder.sigma) continue
      face.side = dot(offSurface(face, mid.point).normal, mid.normal) >= 0 ? 'boss' : 'bore'
      found.push({ face, runs: [run.id] })
      break
    }
  }
  if (late) log(`Cones and spheres: ${late} small round run${late === 1 ? '' : 's'} not asked about, the fits having taken ${Math.round((now() - from) / 1000)} s`)
  return found
}

/** Whether a round face c lies on cone k: along its axis, through it, the cone's radius where c is within a tenth of c's. */
export function roundOnCone(c, k) {
  const a = unit(k.axis)
  if (!a || Math.abs(dot(unit(c.axis) ?? [0, 0, 0], a)) < 0.99) return false
  const d = sub(c.centre, k.centre)
  if (len(sub(d, mul(a, dot(d, a)))) > Math.max(0.5, 0.05 * c.radius)) return false
  const at = k.radius - dot(d, a) * Math.tan((k.halfAngle * Math.PI) / 180)
  return Math.abs(at - c.radius) <= 0.1 * c.radius
}

/** Read off the engine (scan_segment, every region it will give) and kept; null when it refuses. */
export async function readRegions({ tryCall, log = () => {} }) {
  // A finely cut scan's answer is written to a file instead.
  const seg = wholeAnswer((await tryCall('scan_segment', { limit: 200 }, { quiet: true }))?.json)
  if (!seg?.regions) return null
  const found = await conesAndSpheres({ tryCall, seg, log })
  const taken = new Set(found.flatMap((f) => f.runs))
  const base = regionsOf(seg, taken)
  const round = [...found.map((f) => f.face), ...hexagonsOfFlats(base.faces)].map((f, i) => ({ id: `c${i + 1}`, ...f }))
  // A cone's strips read as a round of their own (a boss drafted a degree or two): the cone's, on its axis at its size.
  base.rounds = base.rounds.filter((c) => !c.strips || !round.some((k) => k.kind === 'cone' && roundOnCone(c, k)))
  // The faces that may read noisy, for the scan advice (scanadvice.js), from their scatter before it is dropped.
  const r = { ...base, rounds: [...base.rounds, ...round].sort((a, b) => b.area - a.area), noisy: noisyCandidates(seg) }
  const count = (k) => r.rounds.filter((x) => x.kind === k).length
  const also = ['cone', 'sphere', 'hexagon'].filter((k) => count(k)).map((k) => `${count(k)} ${k}${count(k) === 1 ? '' : 's'}`).join(', ')
  log(`Faces read off the scan: ${r.faces.length} flat, ${r.rounds.length} round${also ? ` (${also})` : ''}${r.freeform.length ? `, ${r.freeform.length} freeform` : ''}`)
  return r
}

const v = (p) => `[${p.map((x) => r2(x)).join(', ')}]`

/** A round face in words: "a bore Ø20 along [0, 0, 1] through [0, 0, 3]". */
export function roundWords(c) {
  if (c.kind === 'sphere') return `a ${c.side === 'bore' ? 'hollow ' : ''}sphere R${r2(c.radius)} centred at ${v(c.centre)}`
  if (c.kind === 'hexagon') return `a hex ${c.side === 'bore' ? 'socket' : 'boss'} ${r2(c.across)} across flats (corners to R${r2(c.corner)}), a flat facing ${v(c.flatDir)}, along ${v(c.axis)} through ${v(c.centre)}`
  if (c.kind === 'cone') return `a ${c.side === 'bore' ? 'conical hole' : 'cone'}, ${r2(2 * c.halfAngle)}° across, narrowing along ${v(c.axis)}, Ø${r2(2 * c.radius)} at ${v(c.centre)}`
  return `a ${c.side} Ø${r2(2 * c.radius)} along ${v(c.axis)} through ${v(c.centre)}`
}

/** The faces as lines for the AI model's brief: the largest flat faces and every round one. Empty when there are none. */
export function regionsNote(r) {
  if (!r || (!r.faces.length && !r.rounds.length)) return ''
  const lines = ["The scan's faces as the app segmented them (checks, not facts):"]
  if (r.faces.length) lines.push(`- Flat faces: ${r.faces.length}; the largest: ${r.faces.slice(0, 6).map((f) => `${r2(f.area)} mm² facing ${v(f.normal)} at ${v(f.point)}`).join('; ')}.`)
  for (const c of r.rounds.slice(0, 12)) lines.push(`- Round: ${roundWords(c)} mm (${r2(c.area)} mm² seen).`)
  const free = r.freeform.reduce((s, f) => s + f.area, 0)
  if (r.freeform.length) lines.push(`- Freeform: ${r.freeform.length} curved surface${r.freeform.length === 1 ? '' : 's'} with no one axis, ${r2(free)} mm² in all.`)
  if (mostlyFreeform(r)) lines.push(FREEFORM_ROUTE)
  return lines.join('\n')
}

/** Freeform surface at least this many times the flat and round faces' area, and this much of it, mm²: the brief says how to make it. */
const FREEFORM_SHARE = 2
const FREEFORM_LEAST = 2000

/** Whether most of the scan's surface is freeform: a moulded cover's skin, a fairing, a handle. */
export function mostlyFreeform(r) {
  const free = (r?.freeform ?? []).reduce((s, f) => s + f.area, 0)
  // A hexagon of flats counted with them.
  const rest = [...(r?.faces ?? []), ...(r?.rounds ?? []).filter((f) => !f.flats)].reduce((s, f) => s + f.area, 0)
  return free >= FREEFORM_LEAST && free >= FREEFORM_SHARE * rest
}

/**
 * The route to tell the model where most of the scan is freeform. On the moulded car cap of 1 Dec (a 3 mm shell, 16,400
 * mm² of freeform skin) the model fitted one skin and thickened it, 12 % within ±0.1 mm, while one reverse_freeform_body
 * call on the middle band made 63.6 %.
 */
export const FREEFORM_ROUTE =
  '- Most of the surface is freeform: profiles and one fitted skin will not follow it. `reverse_freeform_body` fits a region\'s skins, wall and rim together in one call: give it parallel planes where the scan\'s sections close (said below) and build it slab by slab, each cap sunk 0.5 mm into the next, then join the slabs. Planes across two axes at once are refused. A slab refused for a hole through it (a clip window) is cut again by a parallel plane through the hole; a loop that runs along the slabs\' axis no such cut opens: leave that end to profiles or lofts. On a 3 mm moulded cover one such slab came out 63.6 % within ±0.1 mm, where a fitted skin thickened came out 12 %. Then the openings, clips and ribs the slabs smoothed over.'
