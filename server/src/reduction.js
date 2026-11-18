// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan reduced for modelling (AUDIT O2, O4): held to a share of the
// tolerance the part is scored at, and judged by what the engine measured.
//
// Banana Scan's mesh_reduce collapses edges until the next would move the
// surface past its tolerance, pins the scan points that strayed, and measures
// the result both ways: every scan point to the reduced surface, the reduced
// surface back to the scan. Asked for a count alone it reduces to its own
// tolerance, a four-thousandth of the part's diagonal (0.05 mm on the gear,
// 0.1–0.2 mm on the suspension bracket), which on a large part is as wide as
// the ±T it is scored at. So the tolerance is given: a third of T.
//
// A third, not a quarter: on the four test scans a quarter kept the gear and
// the product part at 116 000 and 199 000 triangles, and the modelling and
// the verify read every one; a third took 78 000 and 112 000, half the
// modelling time, the fit within ±T and its rms about the same (AUDIT O2).
//
// The "noise" scan_qa reads is the scatter off a plane fitted to a vertex's
// two rings of neighbours. On the dense scan two rings are a fraction of a
// millimetre across; on the reduced mesh they are millimetres across and
// take in the surface's own curve, so the figure rises five to forty times
// with no point moved (the gear: 0.025 → 0.17 mm, the reduced surface within
// 0.048 mm of 99.9 % of the scan, rms 0.014). The two figures are not
// comparable; the reduction's own measurement is what says how far it moved
// the scan.

/** The share of T the reduction may move 99.9 % of the scan by. */
export const REDUCE_SHARE = 1 / 3

/** Past this share of T, the reduction is said in the warnings. */
export const STRAY_SHARE = 0.5

/** A scan this large is said before it is prepared: minutes, and gigabytes on the engine's page. */
export const LARGE_SCAN = 3_000_000

/** The tolerance the reduction holds: a third of T, to the micrometre, 5 µm at least. */
export function reduceTolerance(T) {
  const t = Number(T)
  if (!(t > 0)) return null
  return Math.max(0.005, Math.round(t * REDUCE_SHARE * 1000) / 1000)
}

const mm = (v) => (Number.isFinite(v) ? Number(v.toPrecision(2)) : null)

/**
 * The reduction as mesh_reduce measured it ({ triangles, fromTriangles,
 * tolerance, held, capped, p999, rms, backP999, … }): the line for the
 * preparation list, and a warning when it moved the scan by more than half
 * of T — capped at the triangle limit with the tolerance unheld, say.
 */
export function describeReduction(r, { fromTriangles, T, maxTriangles }) {
  const from = Number(r?.fromTriangles ?? fromTriangles) || 0
  const to = Number(r?.triangles) || null
  const p999 = mm(Number(r?.p999))
  const back = mm(Number(r?.backP999))
  const step = {
    step: `reduced ${from.toLocaleString('en')} → ${to ? to.toLocaleString('en') : `≤ ${maxTriangles.toLocaleString('en')}`} triangles, held to ±${r?.tolerance ?? '?'} mm of the scan`,
    tolerance: r?.tolerance ?? null,
    held: typeof r?.held === 'boolean' ? r.held : null,
    capped: r?.capped === true,
    p999,
    rms: mm(Number(r?.rms)),
    backP999: back,
  }
  if (p999 !== null) step.note = `99.9 % of the scan within ${p999} mm of the reduced surface (rms ${step.rms} mm)`
  const worst = Math.max(p999 ?? 0, back ?? 0)
  let warning = null
  if (T > 0 && worst > STRAY_SHARE * T) {
    warning =
      `The reduction to ${to ? to.toLocaleString('en') : maxTriangles.toLocaleString('en')} triangles moved 0.1 % of the scan more than ${worst} mm, over half the ±${T} mm the part is scored at` +
      (r?.capped ? `: the scan needs more than the limit of ${maxTriangles.toLocaleString('en')} triangles to hold ±${r?.tolerance} mm. Raise the limit in Settings (pipeline.maxTriangles), or read the fit numbers with care.` : ': read the fit numbers with care.')
  }
  return { step, warning }
}

/** Said before preparing a scan this large, or null. */
export function largeScanNote(triangles) {
  const n = Number(triangles) || 0
  if (n <= LARGE_SCAN) return null
  return `This scan has ${(n / 1e6).toFixed(1)} million triangles: inspecting and repairing it takes minutes, and the engine's page needs several GB of memory. Reducing it in the scanner's software first (to 1–2 million) makes the run much quicker.`
}
