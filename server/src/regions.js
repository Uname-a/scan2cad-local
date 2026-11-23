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

import { noisyCandidates } from './scanadvice.js'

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
 * each list largest first. tol (mm): how far off its surface a point may lie and be the face's.
 */
export function regionsOf(seg) {
  const all = seg?.regions ?? []
  const byId = new Map(all.map((r) => [r.id, r]))
  const noise = Number(seg?.noise) || 0.02
  const inRun = new Set()
  const rounds = []
  const freeform = []
  for (const run of seg?.curvedRuns ?? []) {
    const strips = (run.regions ?? []).map((id) => byId.get(id)).filter(Boolean)
    for (const s of strips) inRun.add(s.id)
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

/** Read off the engine (scan_segment, every region it will give) and kept; null when it refuses. */
export async function readRegions({ tryCall, log = () => {} }) {
  const seg = (await tryCall('scan_segment', { limit: 200 }, { quiet: true }))?.json
  if (!seg?.regions) return null
  // The faces that may read noisy, for the scan advice (scanadvice.js), from their scatter before it is dropped.
  const r = { ...regionsOf(seg), noisy: noisyCandidates(seg) }
  log(`Faces read off the scan: ${r.faces.length} flat, ${r.rounds.length} round${r.freeform.length ? `, ${r.freeform.length} freeform` : ''}`)
  return r
}

const v = (p) => `[${p.map((x) => r2(x)).join(', ')}]`

/** A round face in words: "a bore Ø20 along [0, 0, 1] through [0, 0, 3]". */
export function roundWords(c) {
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
