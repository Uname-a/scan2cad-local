// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Hints the person places on the scan in the 3D view: a note on a feature
// ("a Ø8 bore, through"), an area to ignore (a clamp, putty, a patch of the
// turntable), or a plane the part is mirror-symmetric about.
//
// A hint is placed in the axes a run left the part in, but kept in the scan
// file's own coordinates (its units, before any alignment), so it stays on
// the same spot when the part is run again in other axes or units. A run's
// frame is the alignment the engine applied (p ↦ R·p + t, R row-major, mm)
// and the millimetres per file unit, with a factor per axis of the file where
// a scanner calibration scales each on its own (calibration.js).

import crypto from 'node:crypto'

export const KINDS = ['feature', 'ignore', 'symmetric']
export const MAX_HINTS = 40
const AXIS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const IGNORE_RADIUS = { min: 0.5, max: 60, default: 4 }

/** The frame a run leaves: from align_auto's or align_datum's answer (the whole alignment), the units, and the calibration's factor per axis (null for none). */
export function frameOf(alignAnswer, mmPerUnit = 1, stretch = null) {
  const a = alignAnswer?.appliedAlignment ?? alignAnswer?.applied ?? null
  const ok = a && Array.isArray(a.rotation) && a.rotation.length === 9 && Array.isArray(a.translation) && a.translation.length === 3
  return {
    rotation: ok ? a.rotation.map(Number) : [1, 0, 0, 0, 1, 0, 0, 0, 1],
    translation: ok ? a.translation.map(Number) : [0, 0, 0],
    mmPerUnit: Number(mmPerUnit) > 0 ? Number(mmPerUnit) : 1,
    ...(stretch ? { stretch: stretch.map(Number) } : {}),
  }
}

/** A point in the file's coordinates in mm, as the scan lies before it is aligned. */
export const inMm = (q, mmPerUnit = 1, stretch = null) => [0, 1, 2].map((i) => q[i] * mmPerUnit * (stretch?.[i] ?? 1))

const rot = (r, v) => [0, 1, 2].map((i) => r[3 * i] * v[0] + r[3 * i + 1] * v[1] + r[3 * i + 2] * v[2])
const rotT = (r, v) => [0, 1, 2].map((i) => r[i] * v[0] + r[3 + i] * v[1] + r[6 + i] * v[2])
const round = (v, d = 4) => v.map((x) => Number(x.toFixed(d)))

/** A point in the run's axes (mm) → the file's coordinates (its units). */
export function toFile(p, frame) {
  const q = rotT(frame.rotation, [0, 1, 2].map((i) => p[i] - frame.translation[i]))
  return q.map((x, i) => x / frame.mmPerUnit / (frame.stretch?.[i] ?? 1))
}

/** A point in the file's coordinates → the run's axes (mm). */
export function toRun(q, frame) {
  const m = rot(frame.rotation, inMm(q, frame.mmPerUnit, frame.stretch))
  return m.map((x, i) => x + frame.translation[i])
}

const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(Number(x)))

/**
 * A hint as the page sends it — { kind, text, point (the run's axes, mm),
 * radius (ignore, mm), axis (symmetric: the plane is square to x, y or z) } —
 * checked and turned into the stored form, in the file's coordinates.
 */
export function makeHint(input, frame) {
  const kind = String(input?.kind ?? '')
  if (!KINDS.includes(kind)) throw new Error(`A hint is one of ${KINDS.join(', ')}.`)
  if (!finite3(input.point)) throw new Error('A hint needs the point it is placed at.')
  const text = String(input.text ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200)
  if (kind === 'feature' && !text) throw new Error('Say what the feature is: "a Ø8 bore, through", say.')
  const hint = { id: crypto.randomBytes(4).toString('hex'), kind, text, at: round(toFile(input.point.map(Number), frame), 6), created: new Date().toISOString() }
  if (kind === 'ignore') {
    const r = Number(input.radius ?? IGNORE_RADIUS.default)
    if (!(r >= IGNORE_RADIUS.min && r <= IGNORE_RADIUS.max)) throw new Error(`An area to ignore is ${IGNORE_RADIUS.min} to ${IGNORE_RADIUS.max} mm across its radius.`)
    hint.radius = r // mm, whatever the file's units
  }
  if (kind === 'symmetric') {
    const n = AXIS[String(input.axis ?? '').toLowerCase()]
    if (!n) throw new Error('Say which axis the symmetry plane is square to: x, y or z.')
    hint.normal = round(rotT(frame.rotation, n), 6)
  }
  return hint
}

/** The hints in a run's axes: { id, kind, text, point, radius?, normal?, axis? }. */
export function hintsInRun(hints, frame) {
  return (hints ?? []).map((h) => {
    const out = { id: h.id, kind: h.kind, text: h.text, point: round(toRun(h.at, frame)) }
    if (h.radius) out.radius = h.radius
    if (h.normal) {
      out.normal = round(rot(frame.rotation, h.normal))
      // The part's axis the plane is square to, when it is one.
      const i = out.normal.findIndex((x) => Math.abs(x) > 0.999)
      if (i >= 0) out.axis = 'xyz'[i]
    }
    return out
  })
}

const xyz = (p) => `(${p.map((x) => x.toFixed(2)).join(', ')})`

/** What the model is told: the person's hints, as facts, in the part's axes. Empty without hints. */
export function hintFacts(inRun) {
  if (!inRun?.length) return ''
  const lines = inRun.map((h, i) => {
    const n = i + 1
    if (h.kind === 'feature') return `${n}. At ${xyz(h.point)} mm, on the scan: "${h.text}". Build that feature as the person says; measure only what they leave open.`
    if (h.kind === 'ignore') return `${n}. Ignore the scan within ${h.radius} mm of ${xyz(h.point)}: not the part${h.text ? ` (${h.text})` : ''}. It was cut out of the scan before you got it; infer the part's surface across it.`
    return `${n}. The part is mirror-symmetric about the plane through ${xyz(h.point)} mm with normal ${xyz(h.normal)}${h.axis ? ` (square to ${h.axis.toUpperCase()})` : ''}${h.text ? `: ${h.text}` : ''}. Model one side and mirror it, or check each feature against its mirror.`
  })
  return ['The person marked the scan in the 3D view. Take these as facts, over what the scan seems to show:', ...lines].join('\n')
}

/** Ignore areas as engine regions in the file's frame scaled to mm — the frame the scan is in before alignment. */
export function ignoreRegions(hints, mmPerUnit = 1, stretch = null) {
  return (hints ?? []).filter((h) => h.kind === 'ignore').map((h) => ({ id: h.id, sphere: { center: round(inMm(h.at, mmPerUnit, stretch)), radius: h.radius } }))
}

/** A short line per hint, for the report. */
export function describeHint(h) {
  if (h.kind === 'feature') return `Feature at ${xyz(h.point)} mm: "${h.text}"`
  if (h.kind === 'ignore') return `Ignored: the scan within ${h.radius} mm of ${xyz(h.point)} mm${h.text ? ` (${h.text})` : ''}`
  return `Symmetric about the plane through ${xyz(h.point)} mm${h.axis ? `, square to ${h.axis.toUpperCase()}` : ''}${h.text ? `: ${h.text}` : ''}`
}
