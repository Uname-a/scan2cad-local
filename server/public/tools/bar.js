// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The 3D view's tools: one row of buttons over the view, the open tool's
// controls in a strip under it, one at a time; and the deviation's legend.

import { $, detail, level, mmText, viewer } from '../app/core.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { putMarksAway } from './brush.js'
import { setPlacing } from './hints.js'
import { setCaliperOf, setPendingPts, showCalipers, showMeasures } from './measure.js'
import { showRegions } from './regions.js'

// One row of tool buttons over the view; the open tool's controls in a strip
// under it, one at a time. A tool is offered when it applies to the job shown
// (setAvail); the engineer's are .eng, hidden in Simple.

const toolAvail = { measure: true, deviation: false, axes: false, hints: false, prepare: false, regions: false }
export let openTool = ''
export const measuring = () => openTool === 'measure'

export function setAvail(tool, on) {
  toolAvail[tool] = on
  syncTools()
}
/** One of the engineer's tools opened in Simple from "More tools": shown there until closed, the level left as it is. */
let borrowed = ''
// The engineer's tools shown in Simple too, for the part on screen: a scan looked at before it runs (app/look.js) is
// stopped for these — the box, the brush, the hints — so they are not folded under "More tools" there.
let lent = new Set()
export function lendTools(tools) {
  const next = new Set(tools)
  if (next.size === lent.size && [...next].every((x) => lent.has(x))) return
  lent = next
  syncTools()
}
const shownInSimple = (tool) => borrowed === tool || lent.has(tool)
function toolShown(tool) {
  const b = document.querySelector(`[data-tool="${tool}"]`)
  return toolAvail[tool] && !(level() === 'simple' && b?.classList.contains('eng') && !shownInSimple(tool))
}
export function syncTools() {
  if (openTool && !toolShown(openTool)) closeTool()
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.hidden = !toolAvail[b.dataset.tool]
    b.setAttribute('aria-pressed', String(openTool === b.dataset.tool))
    b.classList.toggle('borrowed', shownInSimple(b.dataset.tool))
  }
  // "More tools" offers the tools that apply to the part shown, and are not over the view already.
  for (const b of document.querySelectorAll('[data-borrow]')) b.hidden = !toolAvail[b.dataset.borrow] || lent.has(b.dataset.borrow)
  // Nothing more to offer: no "More tools" to open on an empty list.
  $('#v-more').hidden = [...document.querySelectorAll('[data-borrow]')].every((b) => b.hidden)
  for (const p of document.querySelectorAll('[data-tool-panel]')) p.hidden = openTool !== p.dataset.toolPanel
  // The box to keep is dragged by its sides while Prepare is open, and only drawn otherwise.
  viewer?.setClipHandles(openTool === 'prepare')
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
  if (tool === 'regions') showRegions().catch((err) => ($('#r-note').textContent = err.message))
}
/** Close the open tool: a measurement under way dropped, a hint being placed stopped. */
export function closeTool() {
  const was = openTool
  openTool = ''
  if (borrowed === was) borrowed = ''
  for (const b of document.querySelectorAll('[data-tool].borrowed')) b.classList.toggle('borrowed', lent.has(b.dataset.tool))
  if (was === 'measure') {
    setPendingPts([])
    setCaliperOf(null)
    $('#m-cal').hidden = true
    showMeasures()
  }
  if (was === 'hints') setPlacing(false)
  if (was === 'regions') viewer?.setRegionColours(null)
  if (was === 'prepare') {
    putMarksAway()
    viewer?.setClipHandles(false)
  }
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
  $('#v-legend').hidden = !d || !d.on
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
