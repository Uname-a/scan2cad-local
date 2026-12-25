// SPDX-License-Identifier: AGPL-3.0-only
// The UI: drop scans, follow jobs live (server-sent events), get the files.
// This file starts the window; its parts are in app/ and tools/ (PLAN QA-2).
//
// Two levels of detail (app/level.js): Simple, the default, shows the part, a
// sentence on how well it matches the scan, its files and asking for a
// change; Engineer adds every tool. Elements marked .eng are the engineer's
// (style.css hides them in Simple); nothing is taken away, only folded.

import { $, api, detail, setState, shownJob, state, viewer } from './app/core.js'
import { select } from './app/detail.js'
import { connect } from './app/events.js'
import { offerWhatsNew } from './app/guide.js'
import { refresh, renderHeader, renderSetup } from './app/header.js'
import { firstShown, lastPart } from './app/lastpart.js'
import { nextPhotos } from './app/photos.js'
import { setLevel } from './app/level.js'
import { openSettings } from './app/settings.js'
import { noteEdits } from './app/featureundo.js'
import { editsWithNew, keepNew, sketchEdits, trackChanges, treeEdits } from './app/tree.js'
import { forwardAgain } from './app/undo.js'
import { showPurpose } from './app/upload.js'
import { applyMouseStyle } from './app/view.js'
import './toolbarkeys.js'
import { initCalibration } from './calibration.js'
import { initChoices } from './choices.js'
import { initLive, liveChanged, liveState } from './live.js'
import { MOUSE_STYLES } from './navstyles.js'
import { initPrinters } from './printers.js'
import { initSettingsFile } from './settingsio.js'
import { initSketcher } from './sketcher.js'
import { showDeviation } from './tools/bar.js'
import { ask } from './ui.js'
import { initVersions } from './versions.js'
import './app/words.js'
import './app/look.js'
import './tools/axes.js'
import './tools/hints.js'
import './app/pointing.js'
import './tools/prepare.js'
import './tools/brush.js'
import './tools/regions.js'
import './tools/faces.js'
import './tools/measure.js'
import './tools/cutaway.js'
import './app/assumptions.js'
import './app/places.js'
import './app/nextstep.js'
import './app/bench.js'
import './app/featureacts.js'
import './app/newscan.js'
import './app/tabs.js'
import './app/localmodels.js'
import './app/parts.js'
import './app/commands.js'
import './app/files.js'
import './app/run.js'
import './app/log.js'
import './app/sent.js'
import './app/brand.js'
import './app/jobactions.js'
import './app/queue.js'
import './app/storage.js'
import './app/kernelrefusals.js'
import './app/updates.js'
import './app/scanners.js'
import './app/markerplan.js'
import './app/faultreport.js'
import './app/plans.js'
import './app/viewmenus.js'
import './app/tour.js'
import { keepEdits } from './app/keptedits.js'

// Choices before and around a run (choices.js): the cost, presets, building again with another model, comparing runs.
initCalibration({ api, state: () => state, refresh: () => refresh() })
initSettingsFile({
  api,
  reopen: async () => {
    await refresh()
    openSettings(document.querySelector('.tabs button.on')?.dataset.tab ?? 'model')
  },
})
// The part on screen for the head's ⋯ actions, none while the next part picked loads (core.js shownJob, AUDIT-2026-11-30 U3).
const shownDetail = () => (shownJob() ? detail : null)
initChoices({ api, state: () => state, photos: () => nextPhotos.count, detail: shownDetail, select: (id) => select(id), refresh: () => refresh() })
initPrinters({ api, state: () => state, refresh: () => refresh(), detail: () => detail, openSettings: (tab) => openSettings(tab) })
initVersions({ forward: () => forwardAgain(), api, state: () => state, detail: shownDetail, select: (id) => select(id), refresh: () => refresh() })
initLive({ api, edits: treeEdits, viewer: () => viewer, show: showDeviation, changed: trackChanges })
initSketcher({
  api,
  ask,
  editsWith: (sketch, ops, about) => about ? editsWithNew(about, ops) : [...treeEdits().filter((e) => e.sketch !== sketch), ...(ops.length ? [{ type: 'sketch', sketch, ops }] : [])],
  keep: (sketch, ops, about) => {
    if (about) keepNew(about, ops)
    else if (ops.length) sketchEdits.set(sketch, ops)
    else sketchEdits.delete(sketch)
  },
  stepped: keepEdits,
  chosen: (sketch, chosen) => chosen.length && detail && api(`/api/jobs/${detail.job.id}/chosen`, { method: 'POST', body: JSON.stringify({ sketch, chosen }) }).catch(() => {}),
  closed: () => {
    noteEdits()
    trackChanges()
    liveChanged(0)
  },
  scan: {
    ui: () => state.settings?.ui,
    keep: async (ui) => {
      state.settings = await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui }) })
    },
  },
})

await refresh()
await setLevel(state.settings.ui?.level === 'engineer' ? 'engineer' : 'simple', { save: false })
// A mouse style chosen in the 3D view before it moved into Settings (kept in
// this browser): carried over once. The old default, Scan2CAD, was written
// for everyone who opened the view, chosen or not, so it gives way to Fusion.
try {
  const old = localStorage.getItem('mouseStyle')
  if (old) {
    localStorage.removeItem('mouseStyle')
    if (old !== 'scan2cad' && MOUSE_STYLES[old] && state.settings.ui?.mouseStyle !== old) {
      state.settings = await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { mouseStyle: old } }) })
    }
  }
} catch {
  /* the one in Settings */
}
applyMouseStyle()
$('#next-frame').checked = state.settings?.pipeline?.keepScanFrame === true
$('#next-hide').checked = state.settings?.privacy?.hideNames === true
$('#next-agent').checked = state.settings?.pipeline?.ownAgent === true
showPurpose(state.settings?.pipeline?.purpose ?? 'cad')
offerWhatsNew()
connect()
setInterval(() => api('/api/state').then((s) => (setState(s), liveState(s), renderHeader(), renderSetup())).catch(() => {}), 10000)
// A job named in the address (#job=<id>: a scan opened from the file manager), else as firstShown() has it.
const jobInHash = () => location.hash.match(/job=([\w-]+)/)?.[1] ?? null
const first = firstShown(state.jobs, jobInHash(), lastPart())
if (first) {
  select(first)
  // Its row in sight, however far down a long list.
  document.querySelector('#jobs .job.sel')?.scrollIntoView({ block: 'nearest' })
}
window.addEventListener('hashchange', async () => {
  const id = jobInHash()
  if (!id) return
  await refresh()
  select(id)
})
