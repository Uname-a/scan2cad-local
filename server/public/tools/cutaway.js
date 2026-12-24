// SPDX-License-Identifier: AGPL-3.0-only
// The cutaway (STUDIO.md W3, W43): the part in the 3D view cut open at a plane
// square to X, Y or Z, or (Engineer) set on a face clicked, at any angle; moved
// by a slider or by its handle in the view (cutlayer.js), to look inside. Only
// what is seen is cut: the part and its files stay whole. In Engineer under
// "Show", in Simple under "More tools"; its controls stand in the view, under
// the view's bar. The cut is kept with its part (viewer.js): another part shown
// puts the controls away, and the part shown again brings them back.

import { $, viewer } from '../app/core.js'
import { movedTo, reachOf } from '../cutmath.js'
import { t } from '../i18n.js'
import { inches, lenAsIs, tu, unitWord } from '../lengths.js'

/** The side cut away first: the one toward the home view (from the front, the right and above), so the inside is seen at once. */
const FLIPPED = { x: false, y: true, z: false }
/** The axis cut across last, taken again the next time. */
let axis = 'y'
/** The button it was opened from: the keyboard goes back there. */
let from = null

const shown = () => !$('#v-cut').hidden
/** A face is asked for, to set the plane on. */
let asking = false
/** For the box: to a hundredth, or in inches as it stands to four places there, so 0.125 typed stays. */
const tidy = (v) => +v.toFixed(inches() ? 4 : 2)

/** The controls as the cut is now. */
function write() {
  const cut = viewer?.cutaway()
  if (!cut) return
  const onFace = cut.axis === 'face'
  for (const b of document.querySelectorAll('[data-cut]')) b.setAttribute('aria-pressed', String(!asking && b.dataset.cut === cut.axis))
  $('#v-cut-face').setAttribute('aria-pressed', String(asking || onFace))
  $('#v-cut-hint').hidden = !asking
  $('#v-cut-hint').textContent = asking ? t('Click a face of the part') : ''
  const reach = reachOf(cut, viewer.bounds() ?? { min: [0, 0, 0], max: [0, 0, 0] })
  for (const field of [$('#v-cut-at'), $('#v-cut-mm')]) for (const k of ['min', 'max', 'step']) field[k] = String(reach[k])
  const mm = String(tidy(cut.at))
  $('#v-cut-at').value = mm
  $('#v-cut-at').setAttribute('aria-valuetext', onFace ? tu('{mm} mm from the face', { mm: lenAsIs(mm) }) : `${cut.axis.toUpperCase()} ${lenAsIs(mm)} ${unitWord()}`)
  $('#v-cut-mm').title = onFace ? tu('How deep from the face clicked, mm') : ''
  if (document.activeElement !== $('#v-cut-mm')) $('#v-cut-mm').value = mm
}

/** The part cut through its middle, across an axis; false where there is nothing to cut. */
function cutAcross(next) {
  const b = viewer?.bounds()
  if (!b) return false
  axis = next
  askFace(false)
  const k = 'xyz'.indexOf(axis)
  viewer.setCutaway({ axis, at: (b.min[k] + b.max[k]) / 2, flip: FLIPPED[axis] })
  write()
  return true
}

/** The plane moved there, held to the part's extent. */
function moveTo(at) {
  const cut = viewer?.cutaway()
  if (!cut || !Number.isFinite(at)) return
  viewer.setCutaway(movedTo(cut, at, reachOf(cut, viewer.bounds())))
  write()
}

/** A face asked for in the view, or no longer: clicked, the plane is set on it, and then moved into the part. */
function askFace(on) {
  if (on === asking) return
  asking = on
  viewer?.askCutFace(on ? (cut) => {
    asking = false
    if (cut) viewer.setCutaway(cut)
    write()
  } : null)
  write()
}

/** The view changed the cut itself: the handle dragged, or another part shown, with its own cut or none. */
export function cutChanged(cut) {
  if (!cut) return putAway()
  if (cut.axis !== 'face') axis = cut.axis
  $('#v-cut').hidden = false
  write()
}

/** Open the cutaway on the part shown; one open already is left as it is. Returns whether there is one. */
export function openCutaway() {
  if (!viewer) return false
  if (!shown()) {
    from = document.activeElement?.closest?.('.menu')?.querySelector(':scope > button') ?? null
    if (!cutAcross(axis)) return false
    $('#v-cut').hidden = false
  }
  $('#v-cut-at').focus({ preventScroll: true })
  return true
}

function putAway() {
  asking = false
  $('#v-cut').hidden = true
}

/** The part whole again, the controls put away. */
export function closeCutaway() {
  if (!shown()) return
  const had = $('#v-cut').contains(document.activeElement)
  askFace(false)
  viewer?.setCutaway(null)
  putAway()
  if (had && from?.isConnected) from.focus({ preventScroll: true })
}

$('#v-cut-open').onclick = openCutaway
$('#v-cut-simple').onclick = openCutaway
for (const b of document.querySelectorAll('[data-cut]')) b.onclick = () => cutAcross(b.dataset.cut)
$('#v-cut-face').onclick = () => askFace(!asking)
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
  if (asking) return askFace(false)
  closeCutaway()
})
