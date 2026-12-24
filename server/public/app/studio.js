// SPDX-License-Identifier: AGPL-3.0-only
// The door to Studio (STUDIO.md W30): a window of its own where a finished
// part is edited with every tool of the engine (studio.html; server
// studio.js). Here: the buttons that open it, why it cannot be opened now, and
// what the main window says of the part while it is open there.

import { $, FINISHED, api, shownJob, state } from './core.js'
import { t } from '../i18n.js'
import { syncTools } from '../tools/bar.js'
import { ask, fail, notify } from '../ui.js'
import { refresh } from './header.js'
import { renderDetailHead, select } from './detail.js'
import { trackChanges } from './tree.js'

/** Studio's window with this part: opened, or brought forward where it is open already. */
export function openStudio(id) {
  if (window.scan2cad?.openStudio) return Promise.resolve(window.scan2cad.openStudio(id)).catch(fail)
  // Named for the part, so a second time goes to the tab there is.
  const tab = window.open(`/studio.html#job=${id}`, `studio-${id}`)
  if (!tab) return notify(t('Studio’s window was not opened: allow this page to open windows.'), { bad: true })
  tab.focus()
}

/** A finished part with a CAD model of the app's: no cleanup, and not a scan checked against the person's own part. */
const editable = (job) => FINISHED.includes(job.status) && job.purpose !== 'clean' && !job.result?.clean && !job.result?.inspect
/** A scan prepared and waiting to be modelled by hand (server byhand.js): its one way on is Studio. */
const toModel = (job) => job.status === 'byhand'
const nameOf = (id) => state.jobs.find((j) => j.id === id)?.name ?? '?'

// What the service says of the part shown (GET …/studio), for the reasons only it knows: no project, no tolerance.
// Asked once for each way things stand, not at every live update of the head.
let said = { job: '', key: '', why: null }
async function askService(job) {
  const key = [job.id, job.finished, state.studio?.job, state.engineEdit?.job, state.jobs.some((j) => j.status === 'running')].join(' ')
  if (said.key === key) return
  said = { job: job.id, key, why: null }
  const r = await api(`/api/jobs/${job.id}/studio`).catch(() => null)
  if (said.key !== key || !r || r.canOpen || r.open) return
  said.why = r.why
  syncStudio()
}
/** Why no part, or not this one, can be opened in Studio at this moment; null when it can. */
function whyNow(job) {
  if (state.studio && state.studio.job !== job.id) return t('“{name}” is open in Studio: update it or discard its changes there first.', { name: nameOf(state.studio.job) })
  if (state.engineEdit) return t('“{name}” is open in Banana Scan: bring its changes back or discard them first.', { name: nameOf(state.engineEdit.job) })
  if (state.jobs.some((j) => j.status === 'running')) return t('A part is being built: Studio opens when it has finished.')
  return null
}

/** The buttons, the banner and the line, as the part shown and the service stand. */
export function syncStudio() {
  const job = shownJob()
  const model = Boolean(job && toModel(job))
  const offered = Boolean(job && (editable(job) || model))
  const here = Boolean(job && state.studio?.job === job.id)
  if (offered && !here) askService(job)
  const why = offered && !here ? (whyNow(job) ?? (said.job === job.id ? said.why : null)) : null
  const was = $('#v-studio').hidden
  for (const b of [$('#v-studio'), $('#d-studio')]) {
    b.hidden = !offered || model
    b.disabled = Boolean(why)
    b.title = why ?? t('Edit the part in Studio: every tool, in a window of its own')
  }
  if (was !== $('#v-studio').hidden) syncTools()
  $('#d-studio-open').hidden = !here
  $('#d-hand').hidden = !model || here
  $('#d-hand-go').disabled = Boolean(why)
  $('#d-hand-go').title = why ?? ''
  $('#d-hand-error').hidden = !model || !job.error
  $('#d-hand-error').textContent = (model && job.error) || ''
  const elsewhere = offered && state.studio && !here
  $('#d-studio-note').hidden = !elsewhere
  $('#d-studio-note').textContent = elsewhere ? t('“{name}” is open in Studio, so this part cannot be opened there until that is done.', { name: nameOf(state.studio.job) }) : ''
}

/** The service's word that a part was opened in Studio, or that its session there is over. */
export function onStudio({ job, open }) {
  state.studio = open ? { job, since: new Date().toISOString() } : state.studio?.job === job ? null : state.studio
  if (!shownJob()) return
  renderDetailHead()
  // Where a change is asked for now, under Ask.
  trackChanges()
}

for (const b of ['#v-studio', '#d-studio', '#d-studio-go', '#d-hand-go', '#t-ask-studio-go']) $(b).onclick = () => shownJob() && openStudio(shownJob().id)
$('#d-studio-discard').onclick = async () => {
  const job = shownJob()
  if (!job || !(await ask(toModel(job) ? t('Discard what was done to “{name}” in Studio? The scan goes on waiting to be modelled.', { name: job.name }) : t('Discard what was done to “{name}” in Studio? The part stays as it was before.', { name: job.name }), { ok: t('Discard'), danger: true, safe: true }))) return
  try {
    await api(`/api/jobs/${job.id}/studio`, { method: 'POST', body: JSON.stringify({ action: 'discard' }) })
  } catch (err) {
    // Over already: there is nothing left to discard.
    if (err.code !== 'ended') return fail(err)
  }
  await refresh()
  if (shownJob()?.id === job.id) select(job.id)
}
