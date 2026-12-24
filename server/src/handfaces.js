// SPDX-License-Identifier: AGPL-3.0-only
// The regions a person corrected in Studio, given to a run (PARITY.md X4): the
// scan's faces as the run read them (regions.js), with those corrected in place
// of what it read there. The built-in route, the hole tools, the 3D view and
// the AI model's brief all read these. With nothing corrected the faces are
// the run's own, untouched.
//
// Studio keeps the corrected ones in the axes of the scan's file, in mm, for
// another run lays the part its own way (studioregions.js).

import { keptRegions } from './studioregions.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const r3 = (v) => v.map((x) => Number(x.toFixed(3)) + 0)
const r2 = (x) => Number(x.toFixed(2))
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** A place lies on a face within its tolerance, this many mm at least; its normal within this of the face's (cosine). */
const ON_MM = 0.15
const ALIKE = 0.85
/** A face of the run's own goes where corrected ones cover this share of it. */
const COVERED = 0.5
/** A free region is told by this many flat pieces at most. */
const STRIPS = 60

const factors = (mm) => [0, 1, 2].map((i) => (mm?.mmPerUnit ?? 1) * (mm?.stretch?.[i] ?? 1))

/** A corrected region as it lies in the run: from the file's axes in the mm it was kept in to the run's. */
function inRun(c, frame, was) {
  const { rotation: r = I, translation: t = [0, 0, 0] } = frame ?? {}
  const [to, from] = [factors(frame), factors(was)]
  const k = to.map((v, i) => v / from[i])
  const turn = (d) => [0, 1, 2].map((i) => r[3 * i] * d[0] + r[3 * i + 1] * d[1] + r[3 * i + 2] * d[2])
  const put = (p) => turn(p.map((v, i) => v * k[i])).map((v, i) => v + t[i])
  const size = Math.cbrt(k[0] * k[1] * k[2])
  const points = c.points.map(put)
  return {
    ...c,
    at: put(c.at),
    ...Object.fromEntries(['normal', 'axis', 'dir'].filter((n) => c[n]).map((n) => [n, turn(c[n])])),
    ...Object.fromEntries(['r', 'R'].filter((n) => c[n]).map((n) => [n, c[n] * size])),
    area: c.area * size * size,
    points,
    normals: c.normals.map(turn),
    box: { min: [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]))), max: [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i]))) },
  }
}

/** A corrected region in the form the run has its own faces: { list: 'faces' | 'rounds' | 'freeform', face }. */
function faceOf(c, id, noise) {
  const tol = r2(Math.max(3 * (c.rms ?? noise), 0.05))
  const base = { id, area: r2(c.area), box: { min: r3(c.box.min), max: r3(c.box.max) }, byHand: true, ...(c.name ? { name: c.name } : {}) }
  const side = c.out ? 'boss' : 'bore'
  if (c.kind === 'flat') return { list: 'faces', face: { ...base, kind: 'plane', normal: r3(c.normal), point: r3(c.at), tol } }
  if (c.kind === 'round') return { list: 'rounds', face: { ...base, kind: 'cylinder', side, axis: r3(c.axis), centre: r3(c.at), radius: r2(c.r), tol } }
  if (c.kind === 'ball') return { list: 'rounds', face: { ...base, kind: 'sphere', side, centre: r3(c.at), radius: r2(c.r), tol } }
  // Studio's cone widens along its axis, a run's narrows.
  if (c.kind === 'cone') return { list: 'rounds', face: { ...base, kind: 'cone', side, axis: r3(c.axis.map((v) => -v)), centre: r3(c.at), radius: r2(c.r), halfAngle: r2(c.halfAngle), tol } }
  const by = Math.max(1, Math.ceil(c.points.length / STRIPS))
  const reach = Math.sqrt(c.area / Math.max(1, c.points.length / by)) / 2
  const strips = c.points.flatMap((p, i) => (i % by ? [] : [{ point: r3(p), normal: r3(c.normals[i]), box: { min: r3(p.map((v) => v - reach)), max: r3(p.map((v) => v + reach)) }, tol: r2(Math.max(tol, 0.1 * reach)) }]))
  return { list: 'freeform', face: { ...base, kind: 'freeform', note: `said by hand to be ${c.kind === 'free' ? 'a free surface' : c.kind === 'ring' ? 'a ring (torus)' : c.kind === 'pulled' ? 'a surface pulled one way' : 'a surface turned about an axis'}`, tol: Math.max(...strips.map((s) => s.tol)), strips } }
}

/** Whether a place with its normal lies on a face the run read. */
function lies(p, n, f) {
  const tol = Math.max(ON_MM, f.tol ?? 0)
  const pad = tol
  if (f.box && p.some((v, i) => v < f.box.min[i] - pad || v > f.box.max[i] + pad)) return false
  if (f.kind === 'plane') return Math.abs(dot(sub(p, f.point), f.normal)) <= tol && dot(n, f.normal) > ALIKE
  if (f.kind === 'freeform') return f.strips.some((s) => Math.abs(dot(sub(p, s.point), s.normal)) <= Math.max(tol, s.tol) && dot(n, s.normal) > ALIKE && (!s.box || p.every((v, i) => v >= s.box.min[i] - pad && v <= s.box.max[i] + pad)))
  const w = sub(p, f.centre)
  if (f.kind === 'sphere') return Math.abs(len(w) - f.radius) <= tol && Math.abs(dot(n, w)) > ALIKE * len(w)
  const h = dot(w, f.axis)
  const out = sub(w, f.axis.map((v) => v * h))
  const rho = len(out)
  if (f.kind === 'cone') return Math.abs(rho - (f.radius - h * Math.tan((f.halfAngle * Math.PI) / 180))) <= tol * 1.5 && Math.abs(dot(n, out)) > 0.5 * rho
  const [least, most] = f.kind === 'hexagon' ? [f.across / 2 - tol, f.corner + tol] : [f.radius - tol, f.radius + tol]
  return rho >= least && rho <= most && Math.abs(dot(n, out)) > ALIKE * rho
}

/**
 * The run's faces with the corrected ones in their places. regions: readRegions'; corrected: as kept, in the file's axes;
 * was: the mm they were kept in { mmPerUnit, stretch }; frame: the run's (hints.js frameOf). Answers
 * { regions, by: how many corrected, dropped: how many of the run's own they stand for }; regions the very same where none is corrected.
 */
export function withCorrected(regions, corrected, frame, was = null) {
  if (!regions || !corrected?.length) return { regions, by: 0, dropped: 0 }
  const mine = corrected.filter((c) => c.points?.length && c.normals?.length === c.points.length).map((c) => inRun(c, frame, was))
  if (!mine.length) return { regions, by: 0, dropped: 0 }
  /** How much of a face corrected ones lie on, mm²; a lone place there is one beside it. */
  const covered = (f) =>
    mine.reduce((s, c) => {
      const on = c.points.filter((p, i) => lies(p, c.normals[i], f)).length
      return s + (on > 1 ? (c.area * on) / c.points.length : 0)
    }, 0)
  const left = (list) => list.filter((f) => covered(f) < COVERED * f.area)
  const out = { ...regions, faces: left(regions.faces), rounds: left(regions.rounds), freeform: left(regions.freeform) }
  const dropped = ['faces', 'rounds', 'freeform'].reduce((s, k) => s + regions[k].length - out[k].length, 0)
  mine.forEach((c, i) => {
    const { list, face } = faceOf(c, `h${i + 1}`, regions.noise ?? 0.02)
    out[list].push(face)
  })
  for (const k of ['faces', 'rounds', 'freeform']) out[k].sort((a, b) => b.area - a.area)
  return { regions: out, by: mine.length, dropped }
}

/** The fit falls by this many points of the scan within T before it is said. */
const FELL = 1

/**
 * What to say where a part built on corrected regions fits the scan less well than the one they were corrected on, or null.
 * result: the run's, reviewed; its regions.byHand as correctedByHand made it.
 */
export function fellByHand(result, T) {
  const { regions: n, was } = result.regions?.byHand ?? {}
  const now = result.review?.withinT
  if (!n || !Number.isFinite(was?.withinT) || !Number.isFinite(now) || Math.abs((was.T ?? T) - T) > 1e-6 || now > was.withinT - FELL) return null
  return `The part fits the scan less well than the one the regions were corrected on: ${now} % of the scan within ±${T} mm, against ${was.withinT} %. It was built on ${n === 1 ? 'the region' : `the ${n} regions`} corrected by hand in Studio: look ${n === 1 ? 'it' : 'them'} over there, or undo ${n === 1 ? 'it' : 'them'} and build again.`
}

/**
 * The same for a job's folder: what its part has kept (Studio's drafts are no part of it). With corrected ones the answer has
 * byHand: { regions, inPlaceOf, was (the fit of the part they were corrected on) } and own: the run's own faces.
 */
export function correctedByHand(dir, regions, frame, log = () => {}) {
  const doc = keptRegions(dir)
  if (!doc?.corrected?.length) return regions
  const got = withCorrected(regions, doc.corrected, frame, doc.mm)
  if (!got.by) return regions
  log(`Regions corrected by hand in Studio: ${got.by}, in place of ${got.dropped} the scan was read to have`)
  const { faces, rounds, freeform } = regions
  return { ...got.regions, byHand: { regions: got.by, inPlaceOf: got.dropped, ...(doc.fit ? { was: doc.fit } : {}) }, own: { faces, rounds, freeform } }
}
