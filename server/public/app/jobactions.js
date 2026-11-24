// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part's buttons: cancel, pause, move in the queue, retry, delete, rename.

import { $, api, detail, selected, state } from './core.js'
import { t, tn } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'
import { renderDetailHead, select } from './detail.js'
import { refresh } from './header.js'
import { clearDetail, restoreJobs } from './parts.js'

// Cancel and Build again ask first when they would throw work away: a run's paid turns, a finished part's files.
$('#d-cancel').onclick = async () => {
  const job = detail?.job
  const turns = job?.usage?.turns ?? 0
  if (job?.status === 'running' && turns && !(await ask(tn(turns, 'Cancel this run after {n} turn of modelling? Its last checkpoint is kept: you can pick up from there.', 'Cancel this run after {n} turns of modelling? Its last checkpoint is kept: you can pick up from there.')))) return
  api(`/api/jobs/${selected}/cancel`, { method: 'POST' }).then(refresh).catch(fail)
}
$('#d-pause').onclick = () => {
  const job = detail?.job
  if (job) api(`/api/jobs/${job.id}/${job.pausing ? 'resume' : 'pause'}`, { method: 'POST' }).then(refresh).catch(fail)
}
for (const [btn, to] of [['#d-up', 'up'], ['#d-down', 'down']]) {
  $(btn).onclick = () => api('/api/queue/move', { method: 'POST', body: JSON.stringify({ id: selected, to }) }).then(refresh).catch(fail)
}

$('#d-retry').onclick = async () => {
  const job = detail?.job
  const ai = state.settings?.pipeline?.useLlm
  if ((job?.outputs ?? []).length && !(await ask(ai ? t('Build this part again? Its STEP, STL and report are replaced, and the AI model is paid for again.') : t('Build this part again? Its STEP, STL and report are replaced.'), { ok: t('Build again') }))) return
  api(`/api/jobs/${selected}/start`, { method: 'POST' }).then(() => select(selected)).catch(fail)
}
// Delete at once, with Undo: the job waits in the trash for a week (server jobs.js).
$('#d-delete').onclick = async () => {
  const job = detail?.job
  if (!job) return
  try {
    await api(`/api/jobs/${job.id}`, { method: 'DELETE' })
  } catch (e) {
    // Refused (the job is running): say so, and leave the job on screen.
    return fail(e)
  }
  clearDetail()
  await refresh()
  notify(t('Deleted “{name}”. It is kept in the trash for a week.', { name: job.name }), { action: { label: t('Undo'), run: () => restoreJobs([job.id]) } })
}
// A new name for the part: from the ⋯ menu, or a double click on its name.
async function renameJob() {
  const job = detail?.job
  if (!job) return
  const name = await ask(t('A new name for this part:'), { input: job.name, ok: t('Rename') })
  if (name === null || !name.trim() || name.trim() === job.name) return
  try {
    detail.job = await api(`/api/jobs/${job.id}/name`, { method: 'POST', body: JSON.stringify({ name }) })
    renderDetailHead()
    refresh()
  } catch (err) {
    fail(err)
  }
}
$('#d-rename').onclick = renameJob
$('#d-name').ondblclick = renameJob
$('#d-name').title = t('Double-click to rename')
