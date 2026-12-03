// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What a scan taken from Revo Scan was made with, in words for the reports
// (CAPTURE.md Y13): the part's report (report.js) and the cleanup's
// (cloud/cleanreport.js). Revo Scan's accuracy and surface settings are given
// as its own numbers: which name each number is waits on Y5, with the scanner.

import { mark } from '../../public/i18n.js'

/** The line for a job's capture (revoproject.js keptCapture), in the report's language (t from translatorFor), or null. */
export function captureWords(c, t) {
  if (!c || c.from !== 'revo') return null
  const n = (v) => String(+Number(v).toFixed(3))
  const parts = [c.version ? t(mark('Revo Scan {version}'), { version: c.version }) : 'Revo Scan']
  if (c.mode === 'laser') parts.push(t(mark('laser lines (line type {n})'), { n: c.lineType }))
  else if (c.mode === 'full-field' && c.halfDepth) parts.push(t(mark('full-field, depth at half size (line type {n})'), { n: c.lineType }))
  else if (c.mode === 'full-field') parts.push(t(mark('full-field (line type {n})'), { n: c.lineType }))
  if (c.globalMarkers) parts.push(t(mark('on a global marker frame')))
  else if (c.markers && c.markerMm) parts.push(t(mark('on markers of {mm} mm'), { mm: n(c.markerMm) }))
  else if (c.markers) parts.push(t(mark('on markers')))
  if (c.spacing) parts.push(t(mark('fused at {mm} mm'), { mm: n(c.spacing) }))
  if (c.edge) parts.push(t(mark('meshed at {mm} mm'), { mm: n(c.edge) }))
  const own = [c.accuracy !== null && c.accuracy !== undefined ? t(mark('accuracy {n}'), { n: c.accuracy }) : null, c.surface !== null && c.surface !== undefined ? t(mark('surface {n}'), { n: c.surface }) : null].filter(Boolean)
  if (own.length) parts.push(t(mark("Revo Scan's own settings: {list}"), { list: own.join(', ') }))
  if (c.calibration === 'kept') parts.push(t(mark("corrected by its scanner's own calibration")))
  else if (c.calibration === 'learnt') parts.push(t(mark('the calibration chosen kept for its scanner from now on')))
  else if (c.calibration === 'another') parts.push(t(mark("the calibration chosen is another scanner's, so none applied")))
  return parts.join('; ')
}
