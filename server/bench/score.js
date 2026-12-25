// SPDX-License-Identifier: AGPL-3.0-only
// Scoring a finished model against a reference part: each size it should
// have, measured on the exported STL; and, for a synthetic part whose true
// shape is known everywhere, how much of the model lies on the true surface,
// how much of the true surface it covers — where the scanner saw, where it
// did not, and what was broken off — and its volume.

import { toRun, toFile } from '../src/hints.js'
import { PARTS, truthOf, truthDistance } from './parts.js'
import { rng } from './shapes.js'
import { FIN_HAIR_MM, finsOf } from '../src/fins.js'
import { thickness, gap, extent, diameter, spacing, distanceTo, sampleMesh, meshVolume, holesThrough } from './measure.js'

const FRAME0 = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }

/** A place in the scan's coordinates moved into the run's axes: point, and its directions. */
function placeInRun(s, frame) {
  const at = toRun(s.at, frame)
  const dirOf = (d) => {
    const q = toRun(s.at.map((c, i) => c + d[i]), frame)
    const v = q.map((c, i) => c - at[i])
    const l = Math.hypot(...v) || 1
    return v.map((c) => c / l)
  }
  return { ...s, at, ...(s.axis ? { axis: dirOf(s.axis) } : {}), ...(s.dir ? { dir: dirOf(s.dir) } : {}) }
}

/** One size measured on the model (in the run's axes); null when it is not there to measure. */
export function measureDim(M, d, frame = FRAME0) {
  const mm = frame.mmPerUnit ?? 1
  if (d.kind === 'spacing') {
    const expect = (s) => (s.expect ?? d.expect ?? 10) * mm
    return spacing(M, { ...placeInRun(d.a, frame), expect: expect(d.a) }, { ...placeInRun(d.b, frame), expect: expect(d.b) })
  }
  const s = placeInRun(d, frame)
  if (d.kind === 'diameter') return diameter(M, s.at, s.axis, { side: d.side ?? 'inner', expect: d.value != null ? d.value * mm : null })?.diameter ?? null
  // A thread's crest and root: the largest and smallest it comes round the axis, from outside.
  if (d.kind === 'crest' || d.kind === 'root') return diameter(M, s.at, s.axis, { side: 'outer', expect: d.value != null ? d.value * mm : null, rays: 360, pick: d.kind === 'crest' ? 'max' : 'min' })?.diameter ?? null
  const f = { thickness, gap, extent }[d.kind]
  if (!f) throw new Error(`Unknown size kind "${d.kind}"`)
  return f(M, s.at, s.dir)
}

/**
 * Every size of the reference, measured: { name, value, measured, error,
 * tol, pass }. Values are in the reference's units, as the model is (the run
 * turns them into millimetres: frame.mmPerUnit).
 */
export function scoreDims(M, ref, { frame = FRAME0, T = 0.1 } = {}) {
  const mm = frame.mmPerUnit ?? 1
  return ref.dims.map((d) => {
    const got = measureDim(M, d, frame)
    const measured = got === null ? null : got / mm
    const tol = d.tol ?? T / mm
    const error = measured !== null && d.value != null ? measured - d.value : null
    return { name: d.name, kind: d.kind, value: d.value ?? null, measured: measured === null ? null : round(measured), error: error === null ? null : round(error), tol, pass: d.value == null ? null : measured !== null && Math.abs(error) <= tol }
  })
}

/**
 * The model's holes against the part's: how many go through each (measure.js holesThrough; wanted from the part's own
 * `through`, or its true mesh), and how many walls of the model are too thin to be any (src/fins.js) — a skin over a hole
 * a cut stopped short of opening. No size shows one: the bench flange of 24 Dec had six and every size right.
 * { through, wanted, skins, pass }: pass null where nothing says how many there should be, or the mesh is open.
 */
export function scoreHoles(M, ref, { truthMesh = null } = {}) {
  const through = holesThrough(M)
  const wanted = PARTS[ref.synthetic]?.through ?? ref.through ?? (truthMesh ? holesThrough(truthMesh) : null)
  const skins = finsOf(M, null, { limit: FIN_HAIR_MM })?.filter((f) => f.hair).length ?? null
  return { through, wanted, skins, pass: skins ? false : through === null || wanted === null ? null : through === wanted }
}

/**
 * A model against a true mesh (a real part whose CAD export is known: the
 * reference's truthMesh, in the scan file's coordinates). Fit as for a
 * synthetic part; cover is the share of the true surface the model has
 * within T, all of it counted as seen.
 */
function scoreAgainstMesh(M, truth, { frame, T, samples }) {
  const reach = Math.max(1, 4 * T)
  const toTruth = distanceTo(truth, reach)
  const { points } = sampleMesh(M, samples, rng(99))
  const off = points.map((p) => toTruth(toFile(p, frame)))
  const near = distanceTo(M, reach)
  const cover = sampleMesh(truth, samples, rng(98)).points.map((p) => near(toRun(p, frame)))
  const sorted = [...off].sort((a, b) => a - b)
  const volume = Math.abs(meshVolume(M))
  const tv = Math.abs(meshVolume(truth)) * (frame.mmPerUnit ?? 1) ** 3
  return {
    T,
    fit: round(share(off, T)),
    fitP95: round(Math.min(sorted[Math.floor(0.95 * (sorted.length - 1))] ?? 0, 99)),
    cover: { seen: round(share(cover, T)) },
    volume: { model: round(volume, 1), truth: round(tv, 1), error: round((volume - tv) / tv) },
  }
}

const round = (x, d = 4) => Number(x.toFixed(d))
const share = (xs, T) => (xs.length ? xs.filter((x) => x <= T).length / xs.length : null)

/**
 * A synthetic part's model against its true shape (the run's axes →
 * the scan's, by the frame): fit — the share of the model's surface within
 * T of the true surface; cover — the share of the true surface within T of
 * the model, where the scanner saw it, where it did not, and broken off;
 * the volume against the true volume.
 */
export function scoreSurface(M, ref, { frame = FRAME0, T = 0.1, samples = 20000, truthMesh = null } = {}) {
  if (truthMesh) return scoreAgainstMesh(M, truthMesh, { frame, T, samples })
  const def = PARTS[ref.synthetic]
  if (!def) return null
  const reach = Math.max(1, 4 * T)
  const F = truthDistance(def)
  const { points } = sampleMesh(M, samples, rng(99))
  const off = points.map((p) => Math.abs(F(toFile(p, frame))))
  const near = distanceTo(M, reach)
  const truth = truthOf(def)
  const groups = { seen: [], hidden: [], missing: [] }
  for (const t of truth) groups[t.where].push(near(toRun(t.p, frame)))
  const sorted = [...off].sort((a, b) => a - b)
  const volume = Math.abs(meshVolume(M))
  return {
    T,
    fit: round(share(off, T)),
    fitP95: round(sorted[Math.floor(0.95 * (sorted.length - 1))] ?? 0),
    cover: Object.fromEntries(Object.entries(groups).filter(([, v]) => v.length).map(([k, v]) => [k, round(share(v, T))])),
    volume: { model: round(volume, 1), truth: ref.truth?.volume ?? null, error: ref.truth?.volume ? round((volume - ref.truth.volume) / ref.truth.volume) : null },
  }
}
