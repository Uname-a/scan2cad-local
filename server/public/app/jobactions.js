// SPDX-License-Identifier: AGPL-3.0-only
// A part's buttons: cancel, pause, move in the queue, retry, delete, rename.
// Each acts on the part shown only once its detail is loaded (core.js shownJob): while the next part picked loads, its
// name is in the head already, and the part before must not be the one cancelled, deleted or renamed (AUDIT-2026-11-30 U3).

import { $, api, detail, shownJob, state } from './core.js'
import { t, tn } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'
import { modelNext } from '../whichmodel.js'
import { renderDetailHead, select } from './detail.js'
import { refresh } from './header.js'
import { goesWithIt } from './keptedits.js'
import { clearDetail, restoreJobs } from './parts.js'
import { tree } from './tree.js'

// Cancel and Build again ask first when they would throw work away: a run's paid turns, a finished part's files.
$('#d-cancel').onclick = async () => {
  const job = shownJob()
  if (!job) return
  // A change to a finished part under way: its turns are the build's, and nothing is picked up again. Asked first only
  // where an AI model makes it, whose work is paid for.
  if (job.status === 'running' && job.result) {
    const asked = ['instruction', 'model'].includes(job.stage) || (tree?.jobId === job.id && tree.asking)
    if (asked && !(await ask(t('Cancel this change? The part stays as it was.'), { ok: t('Cancel the change'), cancel: t('Go on') }))) return
    return api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).then(refresh).catch(fail)
  }
  const turns = job.usage?.turns ?? 0
  if (job.status === 'running' && turns && !(await ask(tn(turns, 'Cancel this run after {n} turn of modelling? Its last checkpoint is kept: you can pick up from there.', 'Cancel this run after {n} turns of modelling? Its last checkpoint is kept: you can pick up from there.')))) return
  api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).then(refresh).catch(fail)
}
$('#d-pause').onclick = () => {
  const job = shownJob()
  if (job) api(`/api/jobs/${job.id}/${job.pausing ? 'resume' : 'pause'}`, { method: 'POST' }).then(refresh).catch(fail)
}
for (const [btn, to] of [['#d-up', 'up'], ['#d-down', 'down']]) {
  $(btn).onclick = () => {
    const job = shownJob()
    if (job) api('/api/queue/move', { method: 'POST', body: JSON.stringify({ id: job.id, to }) }).then(refresh).catch(fail)
  }
}

$('#d-retry').onclick = async () => {
  const job = shownJob()
  if (!job) return
  const m = modelNext(job, state)
  if ((job.outputs ?? []).length && !(await ask([m?.paid ? t('Build this part again with {model}? Its STEP, STL and report are replaced, and the AI model is paid for again.', { model: m.label }) : t('Build this part again? Its STEP, STL and report are replaced.'), goesWithIt(job)].filter(Boolean).join(' '), { ok: t('Build again') }))) return
  api(`/api/jobs/${job.id}/start`, { method: 'POST' }).then(() => select(job.id)).catch(fail)
}
// Delete at once, with Undo: the job waits in the trash for a week (server jobs.js).
$('#d-delete').onclick = async () => {
  const job = shownJob()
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
  const job = shownJob()
  if (!job) return
  const name = await ask(t('A new name for this part:'), { input: job.name, ok: t('Rename') })
  if (name === null || !name.trim() || name.trim() === job.name) return
  try {
    const renamed = await api(`/api/jobs/${job.id}/name`, { method: 'POST', body: JSON.stringify({ name }) })
    // Another part picked while the name was asked: the list has the new name, the head is the other part's.
    if (shownJob()?.id === job.id) {
      detail.job = renamed
      renderDetailHead()
    }
    refresh()
  } catch (err) {
    fail(err)
  }
}
$('#d-rename').onclick = renameJob
$('#d-name').ondblclick = renameJob
$('#d-name').title = t('Double-click to rename')
