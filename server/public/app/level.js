// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Simple and Engineer: the level of detail the window shows.

import { $, api, detail, state } from './core.js'
import { syncTools } from '../tools/bar.js'
import { fail } from '../ui.js'
import { showAssumptions, syncInferred } from './assumptions.js'
import { renderChecks, renderDetailHead } from './detail.js'
import { syncFeature } from './featurelink.js'
import { renderJobs } from './parts.js'
import { setTab } from './settings.js'
import { syncTabs } from './tabs.js'

/** Simple or Engineer: shown at once, and kept in the settings unless save is false. */
export async function setLevel(next, { save = true } = {}) {
  document.body.dataset.level = next
  for (const b of document.querySelectorAll('.level button')) b.setAttribute('aria-pressed', String(b.dataset.level === next))
  // A tool or a tab of the engineer's, open when going to Simple: closed.
  syncTools()
  syncTabs()
  syncFeature()
  // The badges and lines that say things differently at each level.
  if (state) renderJobs()
  if (detail) {
    renderDetailHead()
    // A direction in a scan check: an axis in Simple, the engine's vector in Engineer (AUDIT-2026-11-30 U12).
    renderChecks()
    // Its switch is the engineer's: no part left in its colours with no way out of them.
    if (next === 'simple' && $('#v-inferred').checked) {
      $('#v-inferred').checked = false
      syncInferred(detail.result)
    }
    // The model's working notes: open for an engineer, folded in Simple; and no word of a switch Simple does not have.
    showAssumptions(detail.job, detail.result)
  }
  if (document.querySelector('.tabs button.on')?.matches('.eng') && next === 'simple') setTab('model')
  if (!save) return
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { level: next } }) })
    if (state) state.settings.ui = { ...state.settings.ui, level: next }
  } catch (err) {
    fail(err)
  }
}
for (const b of document.querySelectorAll('.level button')) b.onclick = () => setLevel(b.dataset.level)
// "More tools", "More options", "Show advanced settings": Engineer.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-show-engineer]')) setLevel('engineer')
})
