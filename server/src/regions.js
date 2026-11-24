// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
// that lie on the one found are its.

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

/**
 * scan_segment's answer as the faces kept: { noise, faces: [{ id, kind: 'plane', normal, point, tol, area, box }],
 * rounds: [{ id, kind: 'cylinder', side, axis, centre, radius, tol, area, box }], freeform: [{ id, area, note }] },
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
    } else freeform.push({ id: `f${run.id}`, area: r2(run.area ?? 0), note: String(run.note ?? '').split(':')[0] })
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
  const faces = all
    .filter((r) => !r.curved && !inRun.has(r.id) && r.area >= MIN_AREA && Array.isArray(r.normal) && Array.isArray(r.point) && r.box)
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_FACES)
    .map((r) => ({ id: `p${r.id}`, kind: 'plane', normal: r3(r.normal), point: r3(r.point), tol: r2(Math.max(3 * (r.sigma ?? noise), 0.05)), area: r2(r.area), box: r.box }))
  return { noise, faces, rounds: rounds.sort((a, b) => b.area - a.area), freeform: freeform.sort((a, b) => b.area - a.area) }
}

/** Cones and spheres asked for at most this often; each at least this large, mm². */
const ASKED = 14
const MIN_FITTED_AREA = 30
/** A cone nearer a cylinder than this, or flatter than its complement, is none, degrees. */
const CONE_DEG = [1.5, 85]

/** How far a point lies off a fitted sphere or cone, and its surface's outward normal there. */
function offSurface(f, p) {
  const d = sub(p, f.centre)
  if (f.kind === 'sphere') return { off: len(d) - f.radius, normal: unit(d) ?? [0, 0, 1] }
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
  if (f.kind !== 'cone' || !(f.radius > 0) || !(f.halfAngle >= CONE_DEG[0] && f.halfAngle <= CONE_DEG[1]) || !(f.coverage >= 60)) return null
  // The axis from its wide end to its narrow one; radius1 is at its start.
  const axis = unit(f.axis)
  return { kind: 'cone', centre: r3(f.center), axis: r3(f.radius2 > f.radius1 ? mul(axis, -1) : axis), radius: r2(f.radius), halfAngle: r2(f.halfAngle), tol, area: r2(region.area), box: region.box }
}

/** The cones and spheres among a segmented scan's round runs: [{ face, runs: the runs' ids it takes }]. */
export async function conesAndSpheres({ tryCall, seg }) {
  const byId = new Map((seg?.regions ?? []).map((r) => [r.id, r]))
  const noise = Number(seg?.noise) || 0.02
  const found = []
  const onOne = (f, s) => {
    const { off, normal } = offSurface(f, s.point)
    // A strip is flat where the surface is round: its middle a little inside. Facing as the surface does, or straight back.
    return Math.abs(off) <= Math.max(0.25, 0.05 * f.radius) && Math.abs(dot(normal, s.normal)) > 0.9
  }
  let asked = 0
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
    asked++
    const mid = [...strips].sort((a, b) => (b.area ?? 0) - (a.area ?? 0))[0]
    for (const kind of ['sphere', 'cone']) {
      const name = `Face ${kind} ${run.id}`
      const json = (await tryCall('element_fit', { kind, at: { point: mid.point }, name }, { quiet: true }))?.json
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
  return found
}

/** Read off the engine (scan_segment, every region it will give) and kept; null when it refuses. */
export async function readRegions({ tryCall, log = () => {} }) {
  // A finely cut scan's answer is written to a file instead.
  const seg = wholeAnswer((await tryCall('scan_segment', { limit: 200 }, { quiet: true }))?.json)
  if (!seg?.regions) return null
  const found = await conesAndSpheres({ tryCall, seg })
  const taken = new Set(found.flatMap((f) => f.runs))
  const base = regionsOf(seg, taken)
  const round = found.map((f, i) => ({ id: `c${i + 1}`, ...f.face }))
  // The faces that may read noisy, for the scan advice (scanadvice.js), from their scatter before it is dropped.
  const r = { ...base, rounds: [...base.rounds, ...round].sort((a, b) => b.area - a.area), noisy: noisyCandidates(seg) }
  const count = (k) => r.rounds.filter((x) => x.kind === k).length
  const also = ['cone', 'sphere'].filter((k) => count(k)).map((k) => `${count(k)} ${k}${count(k) === 1 ? '' : 's'}`).join(', ')
  log(`Faces read off the scan: ${r.faces.length} flat, ${r.rounds.length} round${also ? ` (${also})` : ''}${r.freeform.length ? `, ${r.freeform.length} freeform` : ''}`)
  return r
}

const v = (p) => `[${p.map((x) => r2(x)).join(', ')}]`

/** A round face in words: "a bore Ø20 along [0, 0, 1] through [0, 0, 3]". */
export function roundWords(c) {
  if (c.kind === 'sphere') return `a ${c.side === 'bore' ? 'hollow ' : ''}sphere R${r2(c.radius)} centred at ${v(c.centre)}`
  if (c.kind === 'cone') return `a ${c.side === 'bore' ? 'conical hole' : 'cone'}, ${r2(2 * c.halfAngle)}° across, narrowing along ${v(c.axis)}, Ø${r2(2 * c.radius)} at ${v(c.centre)}`
  return `a ${c.side} Ø${r2(2 * c.radius)} along ${v(c.axis)} through ${v(c.centre)}`
}

/** The faces as lines for the AI model's brief: the largest flat faces and every round one. Empty when there are none. */
export function regionsNote(r) {
  if (!r || (!r.faces.length && !r.rounds.length)) return ''
  const lines = ["The scan's faces as the app segmented them (checks, not facts):"]
  if (r.faces.length) lines.push(`- Flat faces: ${r.faces.length}; the largest: ${r.faces.slice(0, 6).map((f) => `${r2(f.area)} mm² facing ${v(f.normal)} at ${v(f.point)}`).join('; ')}.`)
  for (const c of r.rounds.slice(0, 12)) lines.push(`- Round: ${roundWords(c)} mm (${r2(c.area)} mm² seen).`)
  if (r.freeform.length) lines.push(`- Freeform: ${r.freeform.length} curved surface${r.freeform.length === 1 ? '' : 's'} with no one axis, ${r2(r.freeform.reduce((s, f) => s + f.area, 0))} mm² in all.`)
  return lines.join('\n')
}
