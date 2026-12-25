// SPDX-License-Identifier: AGPL-3.0-only
// A scan checked against its CAD part (ROADMAP B3), beside modelling: a STEP
// dropped with the scan is the part as drawn. The scan is prepared as for
// modelling, best-fitted onto the STEP (Banana Scan's deviation_align: a
// rigid fit, no scale), and moved into the STEP's own coordinates
// (align_datum with the fit's points), so every place in the report is where
// the drawing has it. The STEP then comes in as the part (reverse_import_step)
// and the run's own review, deviation colours, bands, angles, sections and
// inspection PDF measure the scan against it — no modelling, nothing spent.
// The verdict is pass or fail at the tolerance, or "cannot be told" where the
// scanner's own error could take it either way (CAPTURE.md Y89).

import path from 'node:path'
import { orElse } from './afresh.js'
import { ext } from './meshprep.js'

const CAD_EXT = new Set(['step', 'stp'])

/**
 * The CAD part among a job's files: a STEP beside a scan that is not one (a
 * mesh or a point cloud). Returns { reference, rest } — the STEP and the files
 * left to read the scan from — or null when there is none to check against.
 * More STEPs than one: the largest is the part, the others are left out.
 */
export function referenceOf(files, sizeOf = () => 0) {
  const steps = files.filter((f) => CAD_EXT.has(ext(f)))
  const scans = files.filter((f) => !CAD_EXT.has(ext(f)) && /^(stl|ply|obj|3mf|xyz|pts|ptx|asc|csv|txt|pcd|e57|las|laz)$/.test(ext(f)))
  if (!steps.length || !scans.length) return null
  const reference = [...steps].sort((a, b) => sizeOf(b) - sizeOf(a))[0]
  return { reference, rest: files.filter((f) => !CAD_EXT.has(ext(f))), others: steps.filter((f) => f !== reference).map((f) => path.basename(f)) }
}

const rotT = (r, v) => [0, 1, 2].map((i) => r[i] * v[0] + r[3 + i] * v[1] + r[6 + i] * v[2])
const r6 = (v) => v.map((x) => Number(x.toFixed(6)) + 0)

/**
 * The 3-2-1 datums that move the scan by a rigid fit (ref = R·p + t, R row-major):
 * the levelling plane through the point that goes to the origin with the normal
 * that goes to −Z, the line from it along what goes to +X, and that point as the
 * origin. align_datum then leaves the scan in the reference's coordinates.
 */
export function datumsFor(transform, length = 50) {
  const R = transform?.rotation
  const t = transform?.translation
  if (!Array.isArray(R) || R.length !== 9 || !Array.isArray(t) || t.length !== 3) return null
  const o = rotT(R, t.map((v) => -v))
  const down = rotT(R, [0, 0, -1])
  const x = rotT(R, [1, 0, 0])
  return {
    primary: { plane: { origin: r6(o), normal: r6(down) } },
    primaryAxis: 'z-',
    secondary: { points: [r6(o), r6(o.map((v, i) => v + length * x[i]))] },
    secondaryAxis: 'x+',
    origin: { point: r6(o) },
    keepFree: true,
  }
}

/** The box round bodies as the engine gives them ({ bounds: { min, max } } each), or null. */
export function boundsOf(bodies) {
  const b = (bodies ?? []).map((x) => x?.bounds).filter((x) => x?.min && x?.max)
  if (!b.length) return null
  return { min: [0, 1, 2].map((i) => Math.min(...b.map((x) => x.min[i]))), max: [0, 1, 2].map((i) => Math.max(...b.map((x) => x.max[i]))) }
}

/** How far a rigid transform is from none: its turn in degrees and its move in mm. */
export function offIdentity(transform) {
  const R = transform?.rotation
  const t = transform?.translation
  if (!R || !t) return null
  const turn = (Math.acos(Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2))) * 180) / Math.PI
  return { deg: Number(turn.toFixed(4)), mm: Number(Math.hypot(...t).toFixed(4)) }
}

/** The pass mark: this share of the scan within ±T. Scatter and the odd stray point keep a good part off 100 %. */
export const PASS_PCT = 99

/**
 * The scanner's last check and the error it gives (CAPTURE.md Y89). Until the accuracy check is built (Y86), the
 * calibration in force (calibration.js appliedCalibration): the scatter of its balls about their fit, and its scale's
 * uncertainty over half the part (a best fit centres the scan on the part), taken together. sizeMm: the part's
 * largest extent. Returns { from: 'calibration', name, date, uPct, rmsMm, errorMm } or null where none is in force.
 */
export function scannerCheck(calibration, sizeMm) {
  if (!calibration?.name) return null
  const u = Number(calibration.uPct) > 0 ? Number(calibration.uPct) / 100 : 0
  const rms = Number(calibration.rmsMm) > 0 ? Number(calibration.rmsMm) : 0
  const half = Number(sizeMm) > 0 ? Number(sizeMm) / 2 : 0
  // Rounded up: the error said is never smaller than the one worked out.
  const errorMm = Math.ceil(Math.hypot(rms, u * half) * 1000) / 1000
  return { from: 'calibration', name: calibration.name, date: calibration.date ?? null, uPct: Number(calibration.uPct) || 0, rmsMm: rms, errorMm }
}

/** The tolerances, about T, at which the scan's shares are read for a check whose error is e: [T − e (when above 0), T + e]. */
export const bandsFor = (T, e) => [T - e, T + e].map((v) => Number(v.toFixed(4))).filter((v) => v > 0)

/**
 * The error a reading is judged with: the scanner's last check (scannerCheck, or null) with the ± of bringing the part
 * back to 20 °C (parttemp.js toTwenty; CAPTURE.md Y88) in it. Both grow with length, so that one joins the scale's.
 * The check itself where the part was not brought back; else its like, tempMm the temperature's ± over half the part.
 */
export function errorWith(check, twenty, sizeMm) {
  const pct = !twenty?.unknown && Number(twenty?.uPct) > 0 ? Number(twenty.uPct) : 0
  if (!pct) return check
  const half = Number(sizeMm) > 0 ? Number(sizeMm) / 2 : 0
  const rmsMm = Number(check?.rmsMm) || 0
  const uPct = Math.hypot(Number(check?.uPct) || 0, pct)
  const up = (v) => Math.ceil(v * 1000) / 1000
  return { scanner: Boolean(check), uPct, rmsMm, errorMm: up(Math.hypot(rmsMm, (uPct / 100) * half)), tempMm: up((pct / 100) * half) }
}

/**
 * The verdict of a check: pass when the share of the scan within ±T reaches the
 * pass mark, else fail with the places over tolerance named. Null without a review.
 * With the scanner's error e (check: scannerCheck, or errorWith the part's temperature) and the shares within ±(T − e)
 * and ±(T + e) (shares: { low, high }, %): pass only when it passes at T − e, fail
 * only when it fails at T + e; between them "cannot be told" (pass: null, untold).
 */
export function inspectVerdict({ review, T, passPct = PASS_PCT, check = null, shares = null }) {
  const within = Number(review?.withinT)
  if (!Number.isFinite(within)) return null
  const over = (review.places ?? []).filter((p) => p.kind !== 'ok').length
  const e = Number(check?.errorMm) > 0 ? Number(check.errorMm) : 0
  const low = e ? (T - e > 0 ? Number(shares?.low) : 0) : within
  const high = e ? Number(shares?.high) : within
  const read = Number.isFinite(low) && Number.isFinite(high)
  const pass = read ? (low >= passPct ? true : high < passPct ? false : null) : within >= passPct
  const untold = pass === null
  const by = !check?.tempMm ? "the scanner's error by its last check" : check.scanner ? "the scanner's error by its last check and the part's temperature together" : "the ± of the part's temperature"
  const By = by.replace(/^t/, 'T')
  const errorWords = !e ? '' : read ? ` ${By}, ±${e} mm, ${check.tempMm && check.scanner ? 'do' : 'does'} not change it.` : ` ${By} ${check.tempMm && check.scanner ? 'are' : 'is'} ±${e} mm; the scan's shares about the tolerance could not be read, so that is not counted.`
  return {
    pass,
    untold,
    withinT: within,
    T,
    passPct,
    errorMm: e || null,
    ...(check?.tempMm ? { tempMm: check.tempMm, scannerIn: check.scanner } : {}),
    ...(e && read ? { lowPct: +low.toFixed(1), highPct: +high.toFixed(1) } : {}),
    words: untold
      ? `Cannot be told: ${within.toFixed(1)} % of the scan within ±${T} mm of the CAD part, against the mark of ${passPct} %, but ${by}, ±${e} mm, could take it either way: ${low.toFixed(1)} % within ±${Math.max(0, T - e).toFixed(3)} mm, ${high.toFixed(1)} % within ±${(T + e).toFixed(3)} mm.`
      : pass
        ? `Pass: ${within.toFixed(1)} % of the scan within ±${T} mm of the CAD part (the mark is ${passPct} %).${errorWords}`
        : `Fail: ${within.toFixed(1)} % of the scan within ±${T} mm of the CAD part, under the mark of ${passPct} %${over ? `; ${over} place${over === 1 ? '' : 's'} over tolerance, numbered on the map` : ''}.${errorWords}`,
  }
}

/** A check's verdict as the page has it, in the run's log. */
export const checkedWords = (v) => (!v ? 'not judged' : v.untold ? 'cannot be told' : v.pass ? 'pass' : 'fail')

/**
 * The scan moved onto the CAD part and the part brought in beside it. Returns
 * { reference, fit: { rms, matched, ambiguous, moved }, bodies } — or throws,
 * said plainly, when the STEP cannot be read or the scan does not fit it.
 */
export async function placeOnReference({ refFile, T, call, tryCall, log = () => {} }) {
  const name = path.basename(refFile)
  // The part as the modelling kernel reads it first, then the scan fitted onto that body itself: a STEP's
  // placements read one way by the kernel and another by a second reader would leave the two apart.
  const imported = await call('reverse_import_step', { path: refFile, name: 'CAD part', detail: 'full' })
  const bodies = (imported.json?.bodies ?? []).map((b) => (typeof b === 'string' ? b : b?.name)).filter(Boolean)
  if (!bodies.length) throw new Error(`${name} holds no solid to check the scan against.`)
  // The scan's box centred on the part's first: the fit then starts near, not across the room (a CAD part
  // drawn far from its origin), where a nearly symmetric part may settle a few millimetres off.
  const box = boundsOf(imported.json?.bodies ?? [])
  const scanBox = (await tryCall('session_state', {}, { quiet: true }))?.json?.scan?.bounds
  if (box && scanBox) {
    const shift = [0, 1, 2].map((i) => (scanBox.min[i] + scanBox.max[i]) / 2 - (box.min[i] + box.max[i]) / 2)
    if (Math.hypot(...shift) > 1) await tryCall('align_datum', { origin: { point: r6(shift) }, keepFree: true }, { quiet: true })
  }
  await call('reverse_body_compare_in_deviation', { tolerance: T })
  await tryCall('deviation_settings', { tolerance: T }, { quiet: true })
  const fit = async () => (await call('deviation_align', { mode: 'auto' })).json?.deviation?.align
  const a = await fit()
  if (!a?.transform) throw new Error(`The scan could not be fitted onto ${name}: is it the same part, in millimetres?`)
  log(`Fitted onto ${name}: RMS ${Number(a.rms).toFixed(3)} mm over ${a.matched} points${a.ambiguous ? ' (more than one pose fits nearly as well)' : ''}`)
  const moved = await call('align_datum', datumsFor(a.transform))
  // Fitted again in the new pose: what is left of the move is how well the scan sits in the CAD part's coordinates.
  const again = await fit().catch(orElse(null))
  const left = offIdentity(again?.transform)
  if (left && (left.deg > 0.05 || left.mm > Math.max(0.02, T / 4))) throw new Error(`The scan did not settle in ${name}'s coordinates (${left.deg}° and ${left.mm} mm off after the move).`)
  return {
    reference: name,
    fit: { rms: Number(Number(a.rms).toFixed(4)), matched: a.matched, ambiguous: a.ambiguous === true, rotationDeg: a.transform.rotationDeg ?? null, distanceMm: a.transform.distanceMm ?? null, settled: left },
    pose: moved.json,
    bodies,
    bounds: box,
  }
}
