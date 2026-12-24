// SPDX-License-Identifier: AGPL-3.0-only
// Engineer's workbench: the 3D view and, beside it, one panel with the open
// tool's options and the part's tabs, so neither pushes the other off the
// screen. The panel's width is dragged at its edge; the parts' list folds to a
// strip. In Simple, and in a window too small for both, the panel's pieces
// stand under the view and the tool's options over it, as they are in the page.

import { $, level } from './core.js'
import { t } from '../i18n.js'

/** The least room for the view and the panel side by side, px of the pane. */
const ROOM = { width: 780, height: 480 }
/** The panel's width: least, usual, and what it leaves the view. */
const DOCK = { least: 300, usual: 372, view: 400 }

export const bench = () => document.body.classList.contains('bench')

/** The view and the panel side by side where they fit, else one over the other. Called whenever what decides it changes. */
export function syncBench() {
  const pane = $('#pane')
  const on = level() === 'engineer' && !$('#detail').hidden && !$('#d-viewer-wrap').hidden && pane.clientWidth >= ROOM.width && pane.clientHeight >= ROOM.height
  if (on !== bench()) {
    document.body.classList.toggle('bench', on)
    // Moved, a field being typed in loses the keyboard: given back.
    const at = document.activeElement
    if (on) {
      $('#d-dock').prepend($('#d-look'), $('#v-panels'))
      $('#d-viewer').style.height = ''
      pane.scrollTop = 0
    } else {
      $('#d-upload').before($('#d-look'))
      $('#d-viewer-wrap .viewer-box').before($('#v-panels'))
    }
    if (at && at !== document.activeElement && at.isConnected) at.focus({ preventScroll: true })
  }
  seatSteps()
  if (on) setDock(dock, { save: false })
}
/** A run's steps: in the panel; stacked, in the 3D view's corner (style.css), so they do not push it; and with no view, a list of their own. */
export function seatSteps() {
  const steps = $('#d-steps')
  const wrap = $('#d-viewer-wrap')
  if (bench()) steps.parentElement !== $('#d-dock') && $('#d-dock').prepend(steps)
  else if (!wrap.hidden) steps.parentElement !== wrap && wrap.append(steps)
  else if (steps.parentElement !== $('#detail')) $('#d-clean').before(steps)
}
const watch = new MutationObserver(syncBench)
watch.observe($('#d-viewer-wrap'), { attributes: true, attributeFilter: ['hidden'] })
watch.observe($('#detail'), { attributes: true, attributeFilter: ['hidden'] })
watch.observe(document.body, { attributes: true, attributeFilter: ['data-level'] })
new ResizeObserver(syncBench).observe($('#pane'))
// The view's scale bar stands on what is said over the view's foot (style.css .scalebar).
new ResizeObserver(() => $('#d-viewer').style.setProperty('--under', `${$('.vunder').offsetHeight}px`)).observe($('.vunder'))

// ---- What this window keeps: the panel's width, the parts folded.
const kept = (key) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const keep = (key, value) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* for this window only */
  }
}

// ---- The panel's edge: dragged, moved with the arrow keys, a double click for the usual width.
let dock = Number(kept('dockWidth')) || DOCK.usual
function setDock(width, { save = true } = {}) {
  const grip = $('#d-grip')
  const most = Math.max(DOCK.least, $('#pane').clientWidth - DOCK.view)
  const w = Math.round(Math.min(most, Math.max(DOCK.least, width)))
  $('#d-work').style.setProperty('--dock-w', `${w}px`)
  grip.setAttribute('aria-valuemin', String(DOCK.least))
  grip.setAttribute('aria-valuemax', String(most))
  grip.setAttribute('aria-valuenow', String(w))
  if (!save) return
  dock = w
  keep('dockWidth', String(w))
}
$('#d-grip').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  e.preventDefault()
  const grip = e.currentTarget
  const from = { x: e.clientX, w: $('#d-dock').offsetWidth }
  grip.setPointerCapture(e.pointerId)
  grip.classList.add('dragging')
  const move = (m) => setDock(from.w + from.x - m.clientX)
  const end = () => {
    grip.classList.remove('dragging')
    grip.removeEventListener('pointermove', move)
    for (const what of ['pointerup', 'pointercancel']) grip.removeEventListener(what, end)
  }
  grip.addEventListener('pointermove', move)
  for (const what of ['pointerup', 'pointercancel']) grip.addEventListener(what, end)
})
$('#d-grip').addEventListener('dblclick', () => setDock(DOCK.usual))
$('#d-grip').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key]
  if (!step) return
  e.preventDefault()
  e.stopPropagation()
  setDock($('#d-dock').offsetWidth + step)
})

// ---- The parts folded to a strip of pictures (Engineer), for the view's width.
function foldSide(on) {
  document.body.classList.toggle('side-folded', on)
  const b = $('#side-fold')
  b.setAttribute('aria-expanded', String(!on))
  b.textContent = on ? '»' : '«'
  b.title = on ? t('Show the parts’ list in full') : t('Fold the parts away to a strip')
  b.setAttribute('aria-label', b.title)
}
foldSide(kept('sideFolded') === '1')
$('#side-fold').onclick = () => {
  const on = !document.body.classList.contains('side-folded')
  foldSide(on)
  keep('sideFolded', on ? '1' : '0')
}
