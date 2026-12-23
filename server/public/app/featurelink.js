// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A feature of the tree and its faces on the part, each found from the other
// (Engineer). Its name picked under Features lights the faces it made in the 3D
// view, the line round them seen through the part; a face clicked there lights
// the feature it belongs to, named under the view and marked in the list.
//
// Which feature made a face comes with the STEP's faces (server makers.js). A
// sketch, or a surface a split cuts with, has no face of its own: the features
// made from it are lit.

import { bench } from './bench.js'
import { $, esc, level, viewer } from './core.js'
import { lights } from '../facemesh.js'
import { t, tn } from '../i18n.js'
import { editingFaces, showFaceEdits } from '../tools/faces.js'
import { pickTab, tabAvail } from './tabs.js'
import { kindWord, tree } from './tree.js'
import { showLook } from './view.js'

/** The feature picked, its id; 0 for a face whose feature is not known; null for none. */
let chosen = null
export const featureChosen = () => chosen !== null

const features = () => tree?.data?.tree.features ?? []
const row = (id) => document.querySelector(`#t-features > li[data-feature="${id}"]`)

/** The view, the list and the line under the view as what is picked has them: after a pick, and when the part or its tree is another. */
export function syncFeature() {
  const f = chosen ? features().find((x) => x.id === chosen) : null
  // Gone from the tree with a change, or no tree to pick in.
  if (chosen !== null && (level() !== 'engineer' || (tree?.data && ((chosen && !f) || !tabAvail.features)))) chosen = null
  const faces = viewer?.faces() ?? []
  const by = new Set(faces.map((x) => x.by))
  const lit = f && chosen ? lights(f.id, features(), by) : []
  const tool = editingFaces()
  // While faces are edited the picked ones are blue: the feature's own are picked, none lit beside them.
  viewer?.setLit(tool ? [] : lit)
  for (const li of document.querySelectorAll('#t-features > li')) {
    const on = Boolean(f) && Number(li.dataset.feature) === chosen
    li.classList.toggle('on', on)
    li.querySelector('button.fname').setAttribute('aria-pressed', String(on))
  }
  const line = $('#v-feature')
  line.hidden = chosen === null || (!f && chosen !== 0)
  if (line.hidden) return lit
  const n = faces.filter((x) => lit.includes(x.by)).length
  const from = lit.length && !lit.includes(chosen) ? features().filter((x) => lit.includes(x.id)).map((x) => x.name) : []
  const says = !f
    ? [t('Which feature made this face is not known.'), viewer?.allMade() ? '' : t('Update the part, or run it again, to read it.')].filter(Boolean).join(' ')
    : !faces.length
      ? ''
      : from.length
        ? `${t('used by {features}', { features: from.join(', ') })} · ${tn(n, '{n} face', '{n} faces')}`
        : n
          ? tn(n, '{n} face', '{n} faces')
          : viewer.allMade()
            ? t('no face of its own on the finished part')
            : t('its faces are not known: update the part, or run it again, to read them')
  $('#v-feature-text').innerHTML = f ? `<b>${esc(f.name)}</b> <span class="dim">${esc([kindWord(f.kind), says].filter(Boolean).join(' · '))}</span>` : esc(says)
  $('#v-feature-list').hidden = !f
  return lit
}

/** Nothing picked. */
export function forgetFeature() {
  if (chosen === null) return
  chosen = null
  syncFeature()
}

const showRow = () => chosen && row(chosen)?.scrollIntoView({ block: 'nearest' })

/** A feature picked in the list: its faces lit, or with Edit faces open, picked. The same one again lets it go. */
export function pickFeature(id) {
  if (!viewer) return
  const again = chosen === id
  chosen = again ? null : id
  if (!again) {
    if (!$('#v-model').checked && !$('#v-scan').checked) {
      $('#v-model').checked = true
      $('#v-model').onchange()
    }
    showLook('faces')
    // The panel under the view (a small window): the view may be scrolled away.
    $('#d-viewer').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const lit = syncFeature()
  if (!editingFaces()) return
  viewer.setPickedFaces(viewer.faces().flatMap((f, i) => (lit.includes(f.by) ? [i] : [])))
  showFaceEdits()
}

/** A click on the part, no tool open: the feature of the face there (its number in the view's), or none where it hit no face. */
export function pickFace(face) {
  if (level() !== 'engineer' || !tree?.data || !tabAvail.features) return
  if (face === undefined) return forgetFeature()
  chosen = viewer.faces()[face]?.by ?? 0
  syncFeature()
  // Beside the view, the list comes to its line; under it, the page stays with the view.
  if (bench()) showRow()
}

// A name in the list, or its line beside the numbers and buttons on it.
$('#t-features').addEventListener('click', (e) => {
  if (!e.target.closest('.fname') && (!e.target.closest('.feat') || e.target.closest('input, button, select, a'))) return
  const id = Number(e.target.closest('li[data-feature]')?.dataset.feature)
  if (id) pickFeature(id)
})
$('#v-feature-list').onclick = () => {
  pickTab('features')
  showRow()
}
$('#v-feature-x').onclick = forgetFeature
