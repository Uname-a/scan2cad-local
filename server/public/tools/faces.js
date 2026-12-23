// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Faces, under Edit (Engineer): faces of the finished part picked in the 3D view by
// a click, as in a CAD program, then deleted — those round them run on to
// close the gap — or combined into one smooth face
// (server faceedits.js). Each edit is tried live at once on the part (live.js)
// with its fit against the scan; one that cannot be made is said and left out.
// Nothing is kept until the part is updated, the edits going in with the
// numbers changed under Features.

import { $, viewer } from '../app/core.js'
import { forgetFeature } from '../app/featurelink.js'
import { faceEdits, sendTree, trackChanges, tree, treeEdits } from '../app/tree.js'
import { showLook } from '../app/view.js'
import { touching } from '../facemesh.js'
import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { liveNow, liveOff, liveOn, liveOpen } from '../live.js'
import { openTool } from './bar.js'

/** An edit is being tried: no other until it is answered. */
let working = false
/** The edit being tried, in the list but not yet made. */
let trying = null
/** The part Live was switched on for by an edit here, not by the person: switched off with the edits. */
let ours = null
let error = ''

export const editingFaces = () => openTool === 'faces'

/** The tool opened: the part by its faces, a click taking one. */
export function startFaces() {
  document.body.classList.add('faces-on')
  error = ''
  if (!$('#v-model').checked) {
    $('#v-model').checked = true
    $('#v-model').onchange()
  }
  showLook('faces')
  // A feature lit is put out: blue is for the faces picked.
  forgetFeature()
  viewer?.setFacePicking(() => {
    error = ''
    forgetFeature()
    showFaceEdits()
  })
  $('#d-viewer').classList.add('picking')
  showFaceEdits()
}

/** Closed: the edits made stay with the part's other changes. */
export function stopFaces() {
  document.body.classList.remove('faces-on')
  $('#d-viewer').classList.remove('picking')
  viewer?.setFacePicking(null)
  letGo()
}

/** Live switched on by an edit here, and no edit left: switched off again, the engine let go. True where it was. */
function letGo() {
  if (working || !ours || ours !== tree?.jobId || treeEdits().length) return false
  ours = null
  liveOff()
  return true
}

/** The panel as things stand: what is picked, what can be done with it, the edits not kept yet. */
export function showFaceEdits() {
  if (!editingFaces()) return
  const faces = viewer?.faces() ?? []
  const picked = viewer?.pickedFaces() ?? []
  const busy = working || Boolean(tree?.busy) || !tree?.data
  const area = picked.reduce((s, i) => s + faces[i].area, 0)
  const apart = picked.length > 1 && !touching(faces, picked)
  $('#f-picked').textContent = working ? t('Trying it on the part…') : picked.length ? tn(picked.length, '{n} face picked, {area} mm²', '{n} faces picked, {area} mm²', { area: num(area, area < 10 ? 2 : 0) }) : t('Click the faces to edit.')
  $('#f-combine').disabled = busy || picked.length < 2 || apart
  $('#f-delete').disabled = busy || !picked.length
  $('#f-clear').disabled = working || !picked.length
  $('#f-note').textContent = tree && !tree.data && !tree.busy ? t('This part’s features are still being read, or it has none to change.') : apart ? t('To combine faces, pick ones that touch.') : t('Combine makes one smooth face of those picked. Delete takes them off, and the faces round them close the gap.')
  const made = faceEdits.filter((e) => e !== trying).length
  $('#f-edits').hidden = !made
  $('#f-list').textContent = tn(made, '{n} edit of faces, not kept yet', '{n} edits of faces, not kept yet')
  $('#f-undo').disabled = $('#f-keep').disabled = busy
  $('#f-error').textContent = error
  $('#f-error').hidden = !error
}

/** An edit being tried, or done with: no clicks taken meanwhile. */
function setWorking(on) {
  working = on
  viewer?.holdFaces(on)
  showFaceEdits()
}

async function make(op) {
  const picked = viewer?.pickedFaces() ?? []
  if (working || !tree?.data || tree.busy || !picked.length || (op === 'combine' && (picked.length < 2 || !touching(viewer.faces(), picked)))) return
  const job = tree.jobId
  const faces = viewer.faces()
  const edit = { type: 'faces', op, whole: op === 'delete' && $('#f-whole').checked, faces: picked.map((i) => (({ kind, at, way, area }) => ({ kind, at, way, area }))(faces[i])) }
  error = ''
  setWorking(true)
  try {
    if (!liveOn()) ours = job
    await liveOpen()
    if (tree?.jobId !== job) return
    faceEdits.push(edit)
    trying = edit
    trackChanges()
    const r = await liveNow()
    if (tree?.jobId !== job) return
    if (r?.error) {
      // Left out: the part stays as it was before it, the same faces picked.
      drop(edit)
      error = r.error
    }
  } catch (err) {
    drop(edit)
    error = err.message
  } finally {
    trying = null
    setWorking(false)
  }
}

/** An edit that could not be made, out of the list: what is shown is the part without it. */
function drop(edit) {
  const i = faceEdits.indexOf(edit)
  if (i < 0) return
  faceEdits.splice(i, 1)
  trackChanges()
}

async function undo() {
  if (working || !faceEdits.length) return
  error = ''
  faceEdits.pop()
  trackChanges()
  if (letGo()) return showFaceEdits()
  setWorking(true)
  try {
    await liveNow()
  } finally {
    setWorking(false)
  }
}

$('#f-combine').onclick = () => make('combine')
$('#f-delete').onclick = () => make('delete')
$('#f-clear').onclick = () => {
  viewer?.setPickedFaces([])
  showFaceEdits()
}
$('#f-undo').onclick = undo
$('#f-keep').onclick = async () => {
  const edits = treeEdits()
  if (working || !edits.length) return
  if (ours === tree?.jobId) {
    ours = null
    liveOff()
  }
  await sendTree({ edits }, '#f-error')
}
// Delete takes the picked faces off, and Escape lets them go, as in a CAD program; not while something is typed.
document.addEventListener('keydown', (e) => {
  if (!editingFaces() || e.defaultPrevented || document.querySelector('dialog[open]') || e.target?.isContentEditable || /^(input|textarea|select)$/i.test(e.target?.tagName ?? '')) return
  if (e.key === 'Delete' || e.key === 'Backspace') make('delete')
  else if (e.key === 'Escape' && viewer?.pickedFaces().length) $('#f-clear').onclick()
  else if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey && faceEdits.length) undo()
  else return
  e.preventDefault()
}, true) // before the page's own Escape, which closes the tool (hints.js)
