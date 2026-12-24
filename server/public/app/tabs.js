// SPDX-License-Identifier: AGPL-3.0-only
// The part's tabs: beside the view in Engineer's workbench (bench.js), under it elsewhere.

import { $, level } from './core.js'

// Engineer: Features · Checks · Ask · Report · Activity. Simple has no tabs:
// the request, then the summary, always there under the view; a run's activity
// is folded behind the one button the row has while it runs. Each is offered when it has something (tabAvail); the one picked is kept while
// another job is shown, and comes back when it has something again.

export const tabAvail = { summary: true, ask: false, features: false, report: false, activity: true }
let wantTab = ''
try {
  wantTab = localStorage.getItem('detailTab') || ''
} catch {
  /* the first there is */
}

function tabShown(b) {
  return tabAvail[b.dataset.dtab] && !(level() === 'simple' && b.classList.contains('eng'))
}
export function syncTabs() {
  const buttons = [...document.querySelectorAll('[data-dtab]')]
  if (level() === 'simple') return syncSimple(buttons)
  for (const b of buttons) b.hidden = !tabAvail[b.dataset.dtab]
  const shown = buttons.filter(tabShown)
  const tab = shown.find((b) => b.dataset.dtab === wantTab)?.dataset.dtab ?? shown[0]?.dataset.dtab ?? null
  for (const b of buttons) {
    b.setAttribute('aria-selected', String(b.dataset.dtab === tab))
    b.tabIndex = b.dataset.dtab === (tab ?? shown[0]?.dataset.dtab) ? 0 : -1
  }
  for (const p of document.querySelectorAll('[data-dpane]')) p.hidden = p.dataset.dpane !== tab
  // A feature picked in the view is named under it with the way to its line in the list, while the list is not there.
  $('#v-feature').classList.toggle('listed', tab === 'features')
  $('#d-tabs').hidden = !shown.length
  $('#d-tabs-note').hidden = true
}
function syncSimple(buttons) {
  const activity = buttons.find((b) => b.dataset.dtab === 'activity')
  const can = tabShown(activity)
  const open = can && wantTab === 'activity'
  for (const b of buttons) {
    b.hidden = b !== activity || !can
    b.setAttribute('aria-selected', String(b === activity && open))
    b.tabIndex = 0
  }
  for (const p of document.querySelectorAll('[data-dpane]')) p.hidden = !({ ask: tabAvail.ask, summary: tabAvail.summary, activity: open }[p.dataset.dpane] ?? false)
  $('#d-tabs').hidden = !can
  // Folded, the button says what it holds (PLAN UX-9).
  $('#d-tabs-note').hidden = !can || open
}
export function pickTab(tab) {
  wantTab = tab
  try {
    localStorage.setItem('detailTab', tab)
  } catch {
    /* for this window only */
  }
  syncTabs()
}
/** A tab picked while its row is stuck at the pane's foot (a small window): the pane scrolled to show what it opened. */
function showTabPane() {
  const p = document.querySelector(`[data-dpane="${wantTab}"]`)
  if (!p || p.hidden || p.getBoundingClientRect().top < $('#pane').getBoundingClientRect().bottom - 80) return
  $('#d-tabs').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
for (const b of document.querySelectorAll('[data-dtab]')) {
  // Each tab names its pane, as Settings' do.
  const pane = document.querySelector(`[data-dpane="${b.dataset.dtab}"]`)
  pane.id ||= `d-pane-${b.dataset.dtab}`
  b.id ||= `d-tab-${b.dataset.dtab}`
  b.setAttribute('aria-controls', pane.id)
  pane.setAttribute('aria-labelledby', b.id)
  b.onclick = () => {
    // Simple's activity folds again by the same button.
    pickTab(level() === 'simple' && b.getAttribute('aria-selected') === 'true' ? '' : b.dataset.dtab)
    showTabPane()
  }
}
// Left and right move between the tabs, as a tab list does.
$('#d-tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  const shown = [...document.querySelectorAll('[data-dtab]')].filter(tabShown)
  const i = shown.findIndex((b) => b.getAttribute('aria-selected') === 'true')
  const next = shown[(i + (e.key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length]
  if (!next) return
  e.preventDefault()
  pickTab(next.dataset.dtab)
  next.focus()
})
