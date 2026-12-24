// SPDX-License-Identifier: AGPL-3.0-only
// A place on the part pointed at in the 3D view: for asking for a change there,
// and for adding a feature there without the AI model.

import { $ } from './core.js'
import { t } from '../i18n.js'
import { inches, sizes, tu } from '../lengths.js'
import { closeTool, measuring, openTool } from '../tools/bar.js'
import { placing, setPlacing } from '../tools/hints.js'
import { sendTree, tree } from './tree.js'

// "Ask for a change" → Point at the part: a click on the part writes where it is into the request, in the
// part's own axes, so a change can be said of "this edge" or "the hole here" (the AI model reads the point).
// The same click picks where a feature added by hand goes (Features → Add a feature): pointing is 'ask', 'add' or ''.
export let pointing = ''
export let askPointing = false
export function setAskPointing(on, what = 'ask') {
  pointing = on ? what : ''
  askPointing = on
  if (on && placing) setPlacing(false)
  // A click takes a face while faces are edited, a point of its own while points are named: a point is asked for instead.
  if (on && ['faces', 'named'].includes(openTool)) closeTool()
  $('#d-viewer').classList.toggle('placing', on || placing || measuring())
  $('#t-ask-point').textContent = pointing === 'ask' ? t('Click the part… (Esc to stop)') : t('Point at the part')
  $('#t-ask-point').setAttribute('aria-pressed', String(pointing === 'ask'))
  $('#ta-pick').textContent = pointing === 'add' ? t('Click the part… (Esc to stop)') : t('Pick on the part')
}
/** Features → Add a feature: the kind's size field, the depth for a hole, and the point picked. */
export let addAt = null
export const setAddAt = (v) => (addAt = v)
/** Another part picked: a point picked on the last one, and a pick under way, are let go. */
export function forgetPointing() {
  if (askPointing) setAskPointing(false)
  if (!addAt) return
  addAt = null
  showAddFeature()
}
export function showAddFeature() {
  const kind = $('#ta-kind').value
  $('#ta-size-label').textContent = kind === 'fillet' ? t('Radius') : kind === 'chamfer' ? t('Distance') : t('Diameter')
  $('#ta-depth-wrap').hidden = kind !== 'hole'
  $('#ta-at').textContent = addAt ? tu('At ({at}) mm', { at: addAt.map((v) => (inches() ? sizes().field(v) : v.toFixed(1))).join(', ') }) : kind === 'hole' ? t('Pick the flat face to drill into, where the hole goes.') : t('Pick the edge to round or chamfer.')
  $('#ta-go').disabled = !addAt || !(Number($('#ta-size').value) > 0) || Boolean(tree?.busy)
}
$('#ta-kind').onchange = showAddFeature
$('#ta-size').oninput = showAddFeature
$('#ta-pick').onclick = () => {
  setAskPointing(pointing !== 'add', 'add')
  if (pointing === 'add') $('#d-viewer-wrap').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
$('#ta-go').onclick = async () => {
  const kind = $('#ta-kind').value
  const depth = $('#ta-depth').value.trim()
  await sendTree({ edits: [{ type: 'add', kind, at: addAt, size: Number($('#ta-size').value), ...(kind === 'hole' && depth ? { depth: Number(depth) } : {}) }] }, '#ta-error')
  addAt = null
  showAddFeature()
}
export function writePoint(point) {
  const box = $('#t-ask')
  // In mm whatever the page shows: it is for the AI model, which works in mm (lengths.js).
  const at = t('at ({at}) mm', { at: point.map((v) => v.toFixed(1)).join(', ') })
  const i = box.selectionStart ?? box.value.length
  const before = box.value.slice(0, i)
  const after = box.value.slice(box.selectionEnd ?? i)
  const text = `${before && !/\s$/.test(before) ? ' ' : ''}${at}${after && !/^\s/.test(after) ? ' ' : ''}`
  box.value = before + text + after
  const end = before.length + text.length
  box.focus()
  box.setSelectionRange(end, end)
}
$('#t-ask-point').onclick = () => {
  setAskPointing(!askPointing)
  if (askPointing) $('#d-viewer-wrap').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
