// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The 3D view's tools: one row of buttons over the view, the open tool's
// controls in a strip under it, one at a time; and the deviation's legend.

import { $, detail, level, mmText, viewer } from '../app/core.js'
import { showLook } from '../app/view.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { putMarksAway } from './brush.js'
import { startFaces, stopFaces } from './faces.js'
import { setPlacing } from './hints.js'
import { setCaliperOf, setPendingPts, showCalipers, showMeasures } from './measure.js'
import { hideRegions, showRegions } from './regions.js'

// One row of tool buttons over the view; the open tool's controls in a strip
// under it, one at a time. A tool is offered when it applies to the job shown
// (setAvail); the engineer's are .eng, hidden in Simple.

const toolAvail = { measure: true, faces: false, deviation: false, axes: false, hints: false, prepare: false, regions: false }
export let openTool = ''
export const measuring = () => openTool === 'measure'
/** How the part was shown before the Deviation tool coloured it. */
let lookBefore = ''

export function setAvail(tool, on) {
  toolAvail[tool] = on
  syncTools()
}
/** One of the engineer's tools opened in Simple from "More tools": shown there until closed, the level left as it is. */
let borrowed = ''
function toolShown(tool) {
  const b = document.querySelector(`[data-tool="${tool}"]`)
  return toolAvail[tool] && !(level() === 'simple' && b?.classList.contains('eng') && borrowed !== tool)
}
export function syncTools() {
  if (openTool && !toolShown(openTool)) closeTool()
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.hidden = !toolAvail[b.dataset.tool]
    b.setAttribute('aria-pressed', String(openTool === b.dataset.tool))
    b.classList.toggle('borrowed', borrowed === b.dataset.tool)
  }
  // "More tools" offers the tools that apply to the part shown.
  for (const b of document.querySelectorAll('[data-borrow]')) b.hidden = !toolAvail[b.dataset.borrow]
  for (const p of document.querySelectorAll('[data-tool-panel]')) p.hidden = openTool !== p.dataset.toolPanel
}
export function openToolNamed(tool) {
  if (openTool === tool) return
  closeTool()
  openTool = tool
  syncTools()
  if (tool === 'measure') {
    showMeasures()
    showCalipers(detail?.job)
  }
  if (tool === 'deviation') {
    lookBefore = viewer?.look() ?? ''
    showLook('deviation')
  }
  if (tool === 'faces') startFaces()
  if (tool === 'regions') showRegions().catch((err) => ($('#r-note').textContent = err.message))
}
/** Close the open tool: a measurement under way dropped, a hint being placed stopped. */
export function closeTool() {
  const was = openTool
  openTool = ''
  if (borrowed === was) borrowed = ''
  for (const b of document.querySelectorAll('[data-tool].borrowed')) b.classList.remove('borrowed')
  if (was === 'measure') {
    setPendingPts([])
    setCaliperOf(null)
    $('#m-cal').hidden = true
    showMeasures()
  }
  if (was === 'hints') setPlacing(false)
  if (was === 'regions') hideRegions()
  // The colours were this tool's: the part's faces again, unless its colours were what was looked at before, or are still asked for (Inferred).
  if (was === 'deviation' && lookBefore === 'faces' && !$('#v-inferred').checked) showLook('faces')
  if (was === 'faces') stopFaces()
  if (was === 'prepare') putMarksAway()
  for (const p of document.querySelectorAll('[data-tool-panel]')) p.hidden = true
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', 'false')
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => (openTool === b.dataset.tool ? closeTool() : openToolNamed(b.dataset.tool))
/** Simple: an engineer's tool opened on its own from "More tools", its button shown beside Measure until it is closed. */
function borrowTool(tool) {
  closeTool()
  borrowed = tool
  openToolNamed(tool)
}
for (const b of document.querySelectorAll('[data-borrow]')) b.onclick = () => borrowTool(b.dataset.borrow)

/** The deviation's legend, shares and controls, as the viewer has them now. */
export function showDeviation(d) {
  setAvail('deviation', Boolean(d))
  // The part by its STEP's faces, or by the deviation's colours: a switch where it has both, the legend with the colours.
  const look = viewer?.look()
  $('#v-look').hidden = !d || !viewer?.hasFaces()
  for (const b of document.querySelectorAll('[data-look]')) b.setAttribute('aria-pressed', String(b.dataset.look === look))
  $('#v-legend').hidden = !d || !d.on || look === 'faces'
  if (!d) {
    $('#v-dev-stats').textContent = ''
    $('#v-pick').textContent = ''
    return
  }
  $('#v-dev-on').checked = d.on
  if (document.activeElement !== $('#v-dev-t')) $('#v-dev-t').value = String(+d.T.toFixed(3))
  if (document.activeElement !== $('#v-dev-r')) $('#v-dev-r').value = String(+d.R.toFixed(3))
  import('../deviation.js').then(({ legendGradient }) => {
    $('#v-legend-bar').style.background = legendGradient(d.T, d.R)
  })
  const at = (v) => `${(((v + d.R) / (2 * d.R)) * 100).toFixed(2)}%`
  $('#v-legend-ticks').innerHTML = [-d.R, -d.T, d.T, d.R].map((v) => `<span style="left:${at(v)}">${mmText(v)}</span>`).join('')
  const parts = []
  const pct = (v) => `${num(v, 1)} %`
  // Numbers only into the HTML (the deviation's settings come from the page's fields).
  if (d.part) parts.push(t('Part: <b>{within}</b> of its surface within ±{T} mm of the scan; {unread} has no scan near it (grey; amber with Inferred on) — inferred or not scanned.', { within: pct(Number(d.part.within)), T: num(d.T), unread: pct(Number(d.part.unread)) }))
  if (d.scan) parts.push(t('Scan: <b>{within}</b> of its points within ±{T} mm of the part.', { within: pct(Number(d.scan.within)), T: num(d.T) }))
  $('#v-dev-stats').innerHTML = parts.join(' ')
}
