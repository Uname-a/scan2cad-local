// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan scaled from what calipers read on the real part (scan2stl's idea,
// for a 3D scan): a length measured in the 3D view — two points, a distance
// along one axis, or a rim's diameter — held against the reading typed in. A
// scanner that reads 0.3 % long, or a photogrammetry scan with no size of its
// own, is put right before anything is measured.
//
// A reading is kept as two points in the scan file's own coordinates, as the
// hints are (hints.js), so it stays on the same spot when the part is run
// again in other axes, units or at another scale. Banana Scan's scan_scale
// takes the points (in millimetres, in the file's frame, as the scan lies
// after opening) with the true lengths, averages them by length and scales
// the scan about its zero point; the run's frame then carries the factor in
// its millimetres per file unit.

import crypto from 'node:crypto'
import { inMm, toFile, toRun } from './hints.js'

export const MAX_CALIPERS = 6
export const WHATS = ['distance', 'x', 'y', 'z', 'diameter']
// A reading this far from the scan is a typo or the wrong spot, not a scale error.
const RATIO = { min: 0.2, max: 5 }

const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(Number(x)))
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
const round = (v, d = 6) => v.map((x) => Number(x.toFixed(d)) + 0)

/**
 * A reading as the page sends it — { a, b (the run's axes, mm), true (mm),
 * what: distance | x | y | z | diameter } — checked and kept in the file's
 * coordinates. For x, y or z the second point is moved onto the line from the
 * first along that axis: the calipers' jaws read across two faces, square to
 * them. For a diameter, a and b are the two ends of it.
 */
export function makeCaliper(input, frame) {
  const what = WHATS.includes(input?.what) ? input.what : 'distance'
  if (!finite3(input?.a) || !finite3(input?.b)) throw new Error('A caliper reading needs the two ends of the length on the scan.')
  const t = Number(input.true)
  if (!(t > 0 && t <= 100000)) throw new Error('Type what the calipers read, in millimetres.')
  const a = input.a.map(Number)
  let b = input.b.map(Number)
  const i = 'xyz'.indexOf(what)
  if (i >= 0) b = a.map((v, k) => (k === i ? b[k] : v))
  const measured = dist(a, b)
  if (!(measured > 0.5)) throw new Error('The two points are too close together: pick the ends of a longer length (over 0.5 mm).')
  const ratio = t / measured
  if (ratio < RATIO.min || ratio > RATIO.max) throw new Error(`On the scan that length is ${measured.toFixed(2)} mm and the calipers read ${t} mm: check the reading and the points (and the units of the file).`)
  return { id: crypto.randomBytes(4).toString('hex'), what, a: round(toFile(a, frame)), b: round(toFile(b, frame)), true: t, created: new Date().toISOString() }
}

/** The readings in a run's axes: { id, what, a, b, true, measured (mm on the scan as it is now) }. */
export function calipersInRun(list, frame) {
  return (list ?? []).map((c) => {
    const a = round(toRun(c.a, frame), 4)
    const b = round(toRun(c.b, frame), 4)
    return { id: c.id, what: c.what, a, b, true: c.true, measured: Number(dist(a, b).toFixed(4)) }
  })
}

/** The readings as scan_scale references: the points in the file's frame scaled to mm, as the scan lies after opening. */
export function caliperReferences(list, mmPerUnit = 1, stretch = null) {
  return (list ?? []).map((c) => ({ points: [inMm(c.a, mmPerUnit, stretch), inMm(c.b, mmPerUnit, stretch)], true: c.true }))
}

const WORDS = { distance: 'a distance', x: 'across X', y: 'across Y', z: 'across Z', diameter: 'a diameter' }

/**
 * What a scaling did, for the run's preparation steps, the report and a
 * warning: from scan_scale's answer and the readings. Null without a factor.
 */
export function describeScale(answer, list) {
  const k = Number(answer?.factor)
  if (!(k > 0)) return null
  const n = list?.length ?? 0
  const pct = (k - 1) * 100
  const refs = (answer.references ?? []).map((r, i) => ({ what: list?.[i]?.what ?? 'distance', measured: r.measured, true: r.true, offPct: r.offPct ?? 0 }))
  const said = refs.map((r) => `${WORDS[r.what] ?? 'a length'} ${Number(r.measured).toFixed(2)} → ${r.true} mm`).join('; ')
  const step = {
    step: `scaled the scan ×${k.toFixed(5)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)} %) from ${n} caliper reading${n === 1 ? '' : 's'}`,
    note: `${said}: every length after this is at the size the calipers read`,
  }
  const spread = Number(answer.spreadPct ?? 0)
  let warning = null
  if (n > 1 && spread > 0.5) {
    const worst = refs.reduce((w, r) => (Math.abs(r.offPct) > Math.abs(w.offPct) ? r : w), refs[0])
    warning = `The caliper readings disagree by ${spread.toFixed(2)} %: the one of ${worst.true} mm is ${worst.offPct.toFixed(2)} % off the others. A typo, or points not at the ends of the length? The scale is their average.`
  } else if (Math.abs(pct) > 5) {
    warning = `The scan was scaled by ${pct.toFixed(1)} % from the calipers: more than a scanner's error. Right for a photogrammetry scan; otherwise check the reading.`
  }
  return { factor: k, pct: Number(pct.toFixed(4)), readings: refs, spreadPct: n > 1 ? spread : null, size: answer.size ?? null, step, warning }
}
