// SPDX-License-Identifier: AGPL-3.0-only
// The cleanup's panel (STUDIO.md W13): one stage of the work at a time — Tidy, Align, Mesh, Files — with the steps under
// it, and its width, dragged at its edge in Engineer. Which stage is open follows the work until the person picks one.

import { $, level } from '../app/core.js'

/** The panel's width: least, usual, and what it leaves the view, px. */
const SIDE = { least: 260, usual: 320, view: 420 }
const KEY = 'cleanSideWidth'

let shown = 'tidy'
/** Picked by the person: kept until another cleanup is opened. */
let picked = false
export const stageNow = () => shown

/** A stage opened. The scans' list goes with it: in Tidy to switch them on and off, in Align to lock and move them. */
export function showStage(name, { byPerson = false } = {}) {
  if (byPerson) picked = true
  const tab = document.querySelector(`[data-cl-stage="${name}"]`)
  shown = tab && !tab.hidden ? name : 'tidy'
  for (const b of document.querySelectorAll('[data-cl-stage]')) {
    const on = b.dataset.clStage === shown
    b.setAttribute('aria-selected', String(on))
    b.tabIndex = on ? 0 : -1
    $(`#cl-stage-${b.dataset.clStage}`).hidden = !on
  }
  if (shown === 'align') $('#cl-scans-align').append($('#cl-scans-box'))
  else if (!$('#cl-stage-tidy').contains($('#cl-scans-box'))) $('.clean-find').before($('#cl-scans-box'))
}

/** Another cleanup opened: the stage follows its work again. */
export const newWork = () => (picked = false)

/** The stage the work is at: the mesh once there is one or something to make it of, else tidying. stay: the one shown, where it still is one. */
export function followWork({ scans, steps, mesh, stay = false }) {
  $('#cl-tab-align').hidden = scans < 2
  if (shown === 'align' && scans < 2) showStage('tidy')
  if (!picked && !stay) showStage(mesh || steps ? 'mesh' : 'tidy')
}

/** Engineer has everything open; in Simple what is not the stage's one button is under More. */
function syncLevel() {
  const eng = level() === 'engineer'
  for (const d of document.querySelectorAll('.clean-more')) {
    if (eng) {
      if (!('was' in d.dataset)) d.dataset.was = d.open ? '1' : ''
      d.open = true
    } else if ('was' in d.dataset) {
      d.open = d.dataset.was === '1'
      delete d.dataset.was
    }
  }
}

function setWidth(width, { save = true } = {}) {
  const most = Math.max(SIDE.least, $('#cl-work').clientWidth - SIDE.view)
  const w = Math.round(Math.min(most, Math.max(SIDE.least, width)))
  $('#cl-work').style.setProperty('--clean-side', `${w}px`)
  const grip = $('#cl-grip')
  grip.setAttribute('aria-valuemin', String(SIDE.least))
  grip.setAttribute('aria-valuemax', String(most))
  grip.setAttribute('aria-valuenow', String(w))
  if (!save) return
  wanted = w
  try {
    localStorage.setItem(KEY, String(w))
  } catch {
    /* for this window only */
  }
}
let wanted = SIDE.usual

export function initStages() {
  try {
    wanted = Number(localStorage.getItem(KEY)) || SIDE.usual
  } catch {
    /* the usual width */
  }
  const tabs = [...document.querySelectorAll('[data-cl-stage]')]
  for (const b of tabs) {
    b.onclick = () => showStage(b.dataset.clStage, { byPerson: true })
    // The arrow keys go from tab to tab, as in any row of tabs.
    b.onkeydown = (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (!by) return
      e.preventDefault()
      e.stopPropagation()
      const on = tabs.filter((x) => !x.hidden)
      const to = on[(on.indexOf(b) + by + on.length) % on.length]
      showStage(to.dataset.clStage, { byPerson: true })
      to.focus()
    }
  }
  // Words in a list that a click works on (a step's numbers, a piece found): Enter and Space do too.
  $('.clean-side').addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('span[role="button"]')) return
    e.preventDefault()
    e.stopPropagation()
    e.target.click()
  })
  for (const b of document.querySelectorAll('[data-cl-goto]')) b.onclick = () => showStage(b.dataset.clGoto, { byPerson: true })
  new MutationObserver(syncLevel).observe(document.body, { attributes: true, attributeFilter: ['data-level'] })
  syncLevel()
  // The panel's edge: dragged, moved with the arrow keys, a double click for the usual width (as app/bench.js).
  const grip = $('#cl-grip')
  const side = $('.clean-side')
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const from = { x: e.clientX, w: side.offsetWidth }
    grip.setPointerCapture(e.pointerId)
    grip.classList.add('dragging')
    const move = (m) => setWidth(from.w + from.x - m.clientX)
    const end = () => {
      grip.classList.remove('dragging')
      grip.removeEventListener('pointermove', move)
      for (const what of ['pointerup', 'pointercancel']) grip.removeEventListener(what, end)
    }
    grip.addEventListener('pointermove', move)
    for (const what of ['pointerup', 'pointercancel']) grip.addEventListener(what, end)
  })
  grip.addEventListener('dblclick', () => setWidth(SIDE.usual))
  grip.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    setWidth(side.offsetWidth + step)
  })
  new ResizeObserver(() => setWidth(wanted, { save: false })).observe($('#cl-work'))
}
