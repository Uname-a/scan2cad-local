// SPDX-License-Identifier: AGPL-3.0-only
// What a scan taken through a scanner add-on was made with, in words for the
// reports (CAPTURE.md Y13): the part's report (report.js) and the cleanup's
// (cloud/cleanreport.js). The words every brand shares are here; the brand
// adds its own name for its mode and its program's settings (addons.js Brand
// modeWords, ownWords), which it may give as the program's own numbers where
// their names are not known.

import { mark } from '../../public/i18n.js'
import { brandOf } from './addons.js'
import { DRIFT_C, trialOf } from './capture.js'

/** The sentence that goes with every verdict and size read off a trial's scan (capture.js trialOf), or null. */
export function trialWords(c, t) {
  if (!trialOf(c)) return null
  const software = c.software || brandOf(c.from)?.software || c.from
  return t(mark('Trial: the points of this scan were put together here from {software}’s saved frames, and how accurate that is has not yet been shown on an object of known size. Take the verdict and every size as a trial.'), { software })
}

/** The line for a job's capture (capture.js keptCapture), in the report's language (t from translatorFor), or null. */
export function captureWords(c, t) {
  if (!c?.from) return null
  const brand = brandOf(c.from)
  const software = c.software || brand?.software || c.from
  const n = (v) => String(+Number(v).toFixed(3))
  const mode = c.mode === 'laser' ? t(mark('laser lines')) : c.mode === 'full-field' && c.halfDepth ? t(mark('full-field, depth at half size')) : c.mode === 'full-field' ? t(mark('full-field')) : null
  const modeOwn = brand?.modeWords(c, t) ?? null
  const parts = [c.version ? `${software} ${c.version}` : software]
  if (mode) parts.push(modeOwn ? `${mode} (${modeOwn})` : mode)
  if (c.globalMarkers) parts.push(t(mark('on a global marker frame')))
  else if (c.markers && c.markerMm) parts.push(t(mark('on markers of {mm} mm'), { mm: n(c.markerMm) }))
  else if (c.markers) parts.push(t(mark('on markers')))
  if (c.raw) parts.push(t(mark('the points as scanned, before {software} fused them'), { software }))
  if (c.spacing && c.fused) parts.push(t(mark('fused again here from {software}’s saved frames at {mm} mm'), { software, mm: n(c.spacing) }))
  else if (c.spacing) parts.push(t(mark('fused at {mm} mm'), { mm: n(c.spacing) }))
  if (c.fused && c.mended && (c.mended.left || c.mended.placed)) parts.push(t(mark('its frames mended first: {left} left out, {placed} placed again'), { left: c.mended.left, placed: c.mended.placed }))
  if (c.fused && c.fine) parts.push(t(mark('finer in {n} marked places, at {mm} mm'), { n: c.fine.places, mm: n(c.fine.spacing) }))
  if (c.fused && c.layout?.markers) parts.push(t(mark('its marker layout checked: {markers} markers, {poor} read poorly, {findings} places it could be better'), { markers: c.layout.markers, poor: c.layout.poor, findings: c.layout.findings }))
  if (c.onFrame) parts.push(t(mark('placed on the marker frame “{name}” by {n} markers'), { name: c.onFrame.name, n: c.onFrame.markers }))
  if (c.edge) parts.push(t(mark('meshed at {mm} mm'), { mm: n(c.edge) }))
  const own = brand?.ownWords(c, t) ?? []
  if (own.length) parts.push(t(mark('{software}’s own settings: {list}'), { software, list: own.join(', ') }))
  if (c.calibration === 'kept') parts.push(t(mark('corrected by its scanner’s own calibration')))
  else if (c.calibration === 'learnt') parts.push(t(mark('the calibration chosen kept for its scanner from now on')))
  else if (c.calibration === 'another') parts.push(t(mark('the calibration chosen is another scanner’s, so none applied')))
  // The scanner's temperature at the scan (Y88), against the one it was calibrated at where that is known.
  const temp = c.temperature
  if (temp?.scanner != null) {
    const deg = (v) => String(+Number(v).toFixed(1))
    const drift = temp.calibrated != null ? temp.scanner - temp.calibrated : null
    if (drift === null) parts.push(t(mark('the scanner at {c} °C'), { c: deg(temp.scanner) }))
    else if (Math.abs(drift) > DRIFT_C) parts.push(t(mark('the scanner at {c} °C, {d} °C from the {cal} °C it was calibrated at: more than {limit} °C, so its accuracy may be off'), { c: deg(temp.scanner), d: deg(Math.abs(drift)), cal: deg(temp.calibrated), limit: DRIFT_C }))
    else parts.push(t(mark('the scanner at {c} °C, calibrated at {cal} °C'), { c: deg(temp.scanner), cal: deg(temp.calibrated) }))
  }
  return parts.join('; ')
}
