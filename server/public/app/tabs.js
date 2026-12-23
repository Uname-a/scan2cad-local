// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's tabs: beside the view in Engineer's workbench (bench.js), under it elsewhere.

import { $, level } from './core.js'

// Features · Checks (Summary) · Ask for a change · Report · Activity: each
// offered when it has something (tabAvail); the one picked is kept while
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
  for (const b of buttons) b.hidden = !tabAvail[b.dataset.dtab]
  const shown = buttons.filter(tabShown)
  let tab = shown.find((b) => b.dataset.dtab === wantTab)?.dataset.dtab ?? shown[0]?.dataset.dtab ?? null
  // In Simple a run's activity is folded, one click away, unless it was asked for.
  if (level() === 'simple' && tab === 'activity' && wantTab !== 'activity') tab = null
  for (const b of buttons) {
    b.setAttribute('aria-selected', String(b.dataset.dtab === tab))
    b.tabIndex = b.dataset.dtab === (tab ?? shown[0]?.dataset.dtab) ? 0 : -1
  }
  for (const p of document.querySelectorAll('[data-dpane]')) p.hidden = p.dataset.dpane !== tab
  $('#d-tabs').hidden = !shown.length
  // Simple, a run's activity folded: the tab says what it holds (PLAN UX-9), rather than a tab over nothing.
  $('#d-tabs-note').hidden = tab !== null || !shown.length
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
  b.onclick = () => {
    pickTab(b.dataset.dtab)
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
