// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The cutaway (STUDIO.md W3): the part in the 3D view cut open at a plane square
// to X, Y or Z, moved by a slider, to look inside. Only what is seen is cut: the
// part and its files stay whole. In Engineer under "Show", in Simple under
// "More tools"; its controls stand in the view, under the view's bar.

import { $, viewer } from '../app/core.js'

const AXES = ['x', 'y', 'z']
/** The side cut away first: the one toward the home view (from the front, the right and above), so the inside is seen at once. */
const FLIPPED = { x: false, y: true, z: false }
/** The axis cut across last, taken again the next time. */
let axis = 'y'
/** The button it was opened from: the keyboard goes back there. */
let from = null

const shown = () => !$('#v-cut').hidden
/** A step of the slider for a length, mm: a few hundred to the whole of it, never under a hundredth. */
const stepFor = (length) => [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find((s) => length / s <= 1000) ?? 1
const tidy = (v) => +v.toFixed(2)

/** The controls as the cut is now. */
function write() {
  const cut = viewer?.cutaway()
  if (!cut) return
  for (const b of document.querySelectorAll('[data-cut]')) b.setAttribute('aria-pressed', String(b.dataset.cut === cut.axis))
  const mm = String(tidy(cut.at))
  $('#v-cut-at').value = mm
  $('#v-cut-at').setAttribute('aria-valuetext', `${cut.axis.toUpperCase()} ${mm} mm`)
  if (document.activeElement !== $('#v-cut-mm')) $('#v-cut-mm').value = mm
}

/** The part cut through its middle, across an axis; false where there is nothing to cut. */
function cutAcross(next) {
  const b = viewer?.bounds()
  if (!b) return false
  axis = next
  const k = AXES.indexOf(axis)
  const step = stepFor(b.max[k] - b.min[k])
  for (const field of [$('#v-cut-at'), $('#v-cut-mm')]) {
    field.min = String(tidy(Math.floor(b.min[k] / step) * step))
    field.max = String(tidy(Math.ceil(b.max[k] / step) * step))
    field.step = String(step)
  }
  viewer.setCutaway({ axis, at: (b.min[k] + b.max[k]) / 2, flip: FLIPPED[axis] })
  write()
  return true
}

/** The plane moved there, held to the part's extent. */
function moveTo(at) {
  const cut = viewer?.cutaway()
  if (!cut || !Number.isFinite(at)) return
  const field = $('#v-cut-at')
  viewer.setCutaway({ ...cut, at: Math.min(Number(field.max), Math.max(Number(field.min), at)) })
  write()
}

/** Open the cutaway on the part shown; one open already is left as it is. Returns whether there is one. */
export function openCutaway() {
  if (!viewer) return false
  if (!shown()) {
    from = document.activeElement?.closest?.('.menu')?.querySelector(':scope > button') ?? null
    // The view lets go of the cut itself when another part is shown.
    viewer.onCutaway(putAway)
    if (!cutAcross(axis)) return false
    $('#v-cut').hidden = false
  }
  $('#v-cut-at').focus({ preventScroll: true })
  return true
}

function putAway() {
  $('#v-cut').hidden = true
}

/** The part whole again, the controls put away. */
export function closeCutaway() {
  if (!shown()) return
  const had = $('#v-cut').contains(document.activeElement)
  viewer?.setCutaway(null)
  putAway()
  if (had && from?.isConnected) from.focus({ preventScroll: true })
}

$('#v-cut-open').onclick = openCutaway
$('#v-cut-simple').onclick = openCutaway
for (const b of document.querySelectorAll('[data-cut]')) b.onclick = () => cutAcross(b.dataset.cut)
$('#v-cut-at').oninput = () => moveTo($('#v-cut-at').valueAsNumber)
$('#v-cut-mm').oninput = () => moveTo($('#v-cut-mm').valueAsNumber)
// A number out of the part's reach, or none, is put right once it is left.
$('#v-cut-mm').onchange = $('#v-cut-mm').onblur = () => {
  const cut = viewer?.cutaway()
  if (cut) $('#v-cut-mm').value = String(tidy(cut.at))
}
$('#v-cut-flip').onclick = () => {
  const cut = viewer?.cutaway()
  if (cut) viewer.setCutaway({ ...cut, flip: !cut.flip })
}
$('#v-cut-x').onclick = closeCutaway
$('#v-cut').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  e.stopPropagation()
  closeCutaway()
})
