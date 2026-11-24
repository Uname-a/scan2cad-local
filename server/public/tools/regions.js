// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan's faces (server regions.js, public regions.js; ROADMAP A1): the points coloured by the face each lies on,
// flat and round, as the run read them, with the faces listed beside the view.

import { $, api, detail, esc, viewer } from '../app/core.js'
import { t } from '../i18n.js'
import { openTool } from './bar.js'

const FACING = ['X', 'Y', 'Z']
function faceWords(f) {
  const axis = (v) => {
    const i = v.findIndex((x) => Math.abs(Math.abs(x) - 1) < 0.01)
    return i >= 0 ? `${v[i] < 0 ? '−' : '+'}${FACING[i]}` : `[${v.map((x) => x.toFixed(2)).join(', ')}]`
  }
  if (f.kind === 'plane') return t('Flat face, {area} mm², facing {dir}', { area: Math.round(f.area), dir: axis(f.normal) })
  if (f.kind === 'sphere') return f.side === 'bore' ? t('Hollow sphere R{r}', { r: f.radius.toFixed(2) }) : t('Sphere R{r}', { r: f.radius.toFixed(2) })
  const along = axis(f.axis).replace(/^[+−]/, '')
  if (f.kind === 'cone') return f.side === 'bore' ? t('Conical hole, {deg}° across, along {dir}', { deg: (2 * f.halfAngle).toFixed(1), dir: along }) : t('Cone, {deg}° across, along {dir}', { deg: (2 * f.halfAngle).toFixed(1), dir: along })
  return f.side === 'bore' ? t('Bore Ø{d} along {dir}', { d: (2 * f.radius).toFixed(2), dir: along }) : t('Boss Ø{d} along {dir}', { d: (2 * f.radius).toFixed(2), dir: along })
}
export async function showRegions() {
  const job = detail?.job
  if (!job) return
  const note = $('#r-note')
  const { regionList, regionLabels, labelCounts, NONE } = await import('../regions.js')
  let r
  try {
    r = await api(`/api/jobs/${job.id}/regions`)
  } catch {
    $('#r-list').innerHTML = ''
    note.textContent = t('No faces were read for this part: it was built before this version. Run it again to see them.')
    return
  }
  if (openTool !== 'regions' || detail?.job?.id !== job.id) return
  // The faces are painted on the scan's points: shown, if they were hidden.
  if (!$('#v-scan').checked) {
    $('#v-scan').checked = true
    $('#v-scan').onchange()
  }
  const xyz = viewer?.scanPositions()
  const list = regionList(r)
  if (!xyz || !list.length) {
    note.textContent = !list.length ? t('No flat or round faces were found on this scan: it is freeform.') : t('The scan’s points are not shown for this part.')
    $('#r-list').innerHTML = ''
    return
  }
  const labels = regionLabels(xyz, list)
  const rgb = new Float32Array(labels.length * 3)
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const colours = list.map((f) => hex(f.colour))
  const grey = hex(NONE)
  labels.forEach((l, i) => rgb.set(l < 0 ? grey : colours[l], 3 * i))
  viewer.setRegionColours(rgb)
  const { counts, sharePct } = labelCounts(labels, list.length)
  note.textContent = t("{pct} % of the scan's points lie on one of these faces; grey on none (rounds, freeform, edges and scatter).", { pct: sharePct })
  $('#r-list').innerHTML = list
    .map((f, i) => (counts[i] ? `<li><span class="sw" style="background:${f.colour}"></span>${esc(faceWords(f))}</li>` : ''))
    .join('')
}
