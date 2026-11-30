// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tolerance a part is judged at. The run holds to its T (pipeline.js
// chooseTolerance): ±0.1 mm, the ideal, unless the scan's scatter needs more.
// With no T given, the model chooses its own as the guide says, from the part's
// process: a moulded grip, say, at ±0.25 mm. The person's rule (2026-11-29): it
// may loosen a little, and only for a part that comes out watertight. So the
// model's T counts up to LOOSER_FACTOR times the run's, when the STL check found
// it closed; past that it counts as the cap, and an open STL, or none checked,
// leaves the part judged at the run's T. A T the person gave is never loosened.

/** How far past the run's T the model's own may count. */
export const LOOSER_FACTOR = 1.5

/**
 * The cap on the model's T, mm: LOOSER_FACTOR × T rounded down, never up past it (rounded to the nearest, ±0.05 mm
 * capped at ±0.08, 1.6×: AUDIT-2026-11-30 V12). To two places where that still lies above T, else to three or four,
 * so a fine T keeps some room to loosen.
 */
export function looserCap(T) {
  const run = Number(T)
  const cap = run * LOOSER_FACTOR
  for (const scale of [100, 1000, 10000]) {
    // A hair added before flooring, so 0.1 × 1.5 = 0.15000000000000002 and 0.12 × 1.5 = 0.18 come out 0.15 and 0.18.
    const down = Math.floor(cap * scale + 1e-6) / scale
    if (down > run) return down
  }
  return cap
}

/**
 * The tolerance to judge the part at, when it is not the run's T:
 * { T, cut } (cut: the model's T was past the cap) where the model's T counts;
 * { refused } (words) where the model chose looser and it does not count; null where the run's T stands with nothing to say.
 * T: the run's; given: the person (or the settings) gave it; modelT: the model's finish.tolerance; stl: the STL check, if one ran.
 */
export function looserTolerance({ T, given, modelT, stl }) {
  const run = Number(T)
  const own = Number(modelT)
  if (!(run > 0) || !(own > run + 1e-9)) return null
  if (given) return { refused: `the model chose ±${own} mm, but the tolerance ±${run} mm was given` }
  if (!stl) return { refused: `the model chose ±${own} mm, but no STL was checked to show the part watertight` }
  if (!stl.manifold) return { refused: `the model chose ±${own} mm, but the STL is not watertight` }
  const cap = looserCap(run)
  return own > cap ? { T: cap, cut: true } : { T: own, cut: false }
}
