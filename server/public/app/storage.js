// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Storage (AUDIT F12): the parts and the local AI models by size, and the clean-up rules (jobs.js cleanJobs),
// saved with the rest of the settings; "Clean up now" applies the rules as they stand in the form, after saying what goes.

import { $, api, esc, state } from './core.js'
import { dateText, num } from '../format.js'
import { t, tn } from '../i18n.js'
import { ask, fail } from '../ui.js'
import { select } from './detail.js'
import { loadLocal, localData, localLoading } from './localmodels.js'
import { closeSettings, dlg, openSettings } from './settings.js'
import { fmtSize } from './words.js'

/** How many of the trash's entries a question names; the rest are counted. */
const NAMED = 6
const CLEAN_KINDS = ['transcripts', 'pictures', 'checkpoints', 'readings', 'versions', 'inputs']
let storage = null
let trash = []
export function fillCleanup() {
  const c = state.settings.cleanup ?? {}
  $('#c-enabled').checked = c.enabled === true
  $('#c-days').value = c.days ?? 30
  for (const k of CLEAN_KINDS) $(`#c-${k}`).checked = c[k] === true
  $('#c-msg').textContent = ''
  $('#st-trash-msg').textContent = ''
}
export function cleanupRules() {
  const days = Math.round(Number($('#c-days').value))
  return { enabled: $('#c-enabled').checked, days: days >= 1 ? Math.min(days, 3650) : 30, ...Object.fromEntries(CLEAN_KINDS.map((k) => [k, $(`#c-${k}`).checked])) }
}
const bytesText = (n) => (!n ? '—' : n >= 1e9 ? `${num(n / 1e9, 1)} GB` : fmtSize(n))
export async function loadStorage() {
  $('#st-sum').textContent = t('Adding up…')
  try {
    storage = await api('/api/storage')
    trash = (await api('/api/trash')).entries
  } catch (err) {
    $('#st-sum').textContent = err.message
    return
  }
  renderStorage()
  if (localData) renderStorageModels()
  else {
    $('#st-models').innerHTML = `<tr><td class="dim">${esc(t('Looking…'))}</td></tr>`
    if (!localLoading) loadLocal().then(renderStorageModels)
  }
}
function renderStorage() {
  const s = storage
  if (!s) return
  $('#st-sum').textContent = [
    t('Parts use {size} in {folder}.', { size: bytesText(s.total), folder: s.folder }),
    s.free != null ? t('{size} free on that disk.', { size: bytesText(s.free) }) : '',
    s.trash ? t('The trash holds {size}, emptied after a week.', { size: bytesText(s.trash) }) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const rules = cleanupRules()
  const working = (j) => CLEAN_KINDS.filter((k) => rules[k]).reduce((n, k) => n + (j.kinds?.[k] ?? 0), 0)
  const old = (j) => j.ended && Date.now() - Date.parse(j.ended) > rules.days * 864e5
  $('#st-jobs').innerHTML = s.jobs.length
    ? `<tr><th>${esc(t('Part'))}</th><th>${esc(t('Finished'))}</th><th class="num">${esc(t('Size'))}</th><th class="num" title="${esc(t('What the clean-up, as set above, takes from the part once it is old enough'))}">${esc(t('Clean-up takes'))}</th></tr>` +
      s.jobs
        .map(
          (j) =>
            `<tr><td class="nm"><button type="button" class="link" data-st-job="${esc(j.id)}" title="${esc(j.name)}">${esc(j.name)}</button></td><td class="nowrap">${j.ended ? esc(dateText(j.ended)) : '—'}</td><td class="num">${bytesText(j.bytes)}</td><td class="num ${old(j) ? '' : 'dim'}">${bytesText(working(j))}</td></tr>`,
        )
        .join('')
    : `<tr><td class="dim">${esc(t('No parts yet.'))}</td></tr>`
  renderTrash()
}
function renderTrash() {
  $('#st-trash-wrap').hidden = !trash.length
  $('#st-trash').innerHTML = trash
    .map(
      (e) =>
        `<tr><td class="nm" title="${esc(e.name)}">${esc(e.kind === 'files' ? t('{name}: working files', { name: e.name }) : e.name)}</td><td class="nowrap">${esc(dateText(e.deleted))}</td><td class="num">${bytesText(e.bytes)}</td><td class="num">${e.kind === 'part' ? `<button type="button" class="ghost small" data-st-back="${esc(e.id)}">${esc(t('Bring back'))}</button> ` : ''}<button type="button" class="ghost small danger" data-st-gone="${esc(e.id)}">${esc(t('Delete for good…'))}</button></td></tr>`,
    )
    .join('')
}
/** The entries named, deleted at once after saying what goes and what stays. Only what was named: anything put in the trash since stays there. */
async function deleteForGood(list) {
  if (!list.length) return
  const said = (e) => (e.kind === 'files' ? t('{name}: working files', { name: e.name }) : e.name)
  const names = list.slice(0, NAMED).map((e) => `“${said(e)}”`).join(', ')
  const what = list.length > NAMED ? tn(list.length - NAMED, '{names} and {n} more', '{names} and {n} more', { names }) : names
  const words = [
    t('Delete {what} for good? It goes from this computer at once ({size}) and cannot be brought back: the scans in it, the model, the files made, the record and the log.', { what, size: bytesText(list.reduce((n, e) => n + e.bytes, 0)) }),
    t('The engine’s recovery copies of its last scans go with it.'),
    t('What is outside the app stays: the scan files you dropped in, files saved or copied elsewhere, and what a cloud AI model’s provider received.'),
  ]
  if (!(await ask(words.join(' '), { ok: t('Delete for good'), danger: true, safe: true }))) return
  const msg = $('#st-trash-msg')
  msg.textContent = t('Deleting…')
  try {
    const r = await api('/api/trash/delete', { method: 'POST', body: JSON.stringify({ ids: list.map((e) => e.id) }) })
    msg.textContent = r.copies === 'now' ? t('Deleted for good.') : t('Deleted for good. The engine’s recovery copies go when it next starts.')
  } catch (err) {
    msg.textContent = err.message
  }
  loadStorage()
}
$('#st-trash-empty').onclick = () => deleteForGood(trash)
function renderStorageModels() {
  if ($('[data-pane="storage"]').hidden) return
  // A model the built-in runner found in another app's folder (LM Studio's) is that app's too: listed, and counted, once.
  const all = localData?.installed ?? []
  const list = all
    .filter((m) => !(m.runtime === 'builtin' && m.source !== 'downloaded' && all.some((o) => o.runtime !== 'builtin' && o.name === m.name)))
    .sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0))
  $('#st-models').innerHTML = list.length
    ? list
        .map(
          (m) =>
            `<tr><td class="nm" title="${esc(m.name)}">${esc(m.name)}</td><td class="nowrap dim">${esc(m.source === 'downloaded' ? t('downloaded here') : m.source ?? localData.runtimes?.[m.runtime]?.label ?? m.runtime)}</td><td class="num">${bytesText(m.sizeBytes)}</td><td class="num">${m.source === 'downloaded' ? `<button type="button" class="ghost small danger" data-st-remove="${esc(m.id)}">${esc(t('Remove'))}</button>` : ''}</td></tr>`,
        )
        .join('')
    : `<tr><td class="dim">${esc(localData?.error ?? t('No local AI models on this computer.'))}</td></tr>`
}
$('[data-pane="storage"]').addEventListener('change', (e) => {
  if (e.target.closest('#c-days, .st-kinds')) renderStorage()
})
$('[data-pane="storage"]').addEventListener('click', async (e) => {
  const job = e.target.closest('[data-st-job]')?.dataset.stJob
  const model = e.target.closest('[data-st-remove]')?.dataset.stRemove
  const back = e.target.closest('[data-st-back]')?.dataset.stBack
  const gone = e.target.closest('[data-st-gone]')?.dataset.stGone
  if (gone) await deleteForGood(trash.filter((x) => x.id === gone))
  else if (back) {
    try {
      await api(`/api/jobs/${back}/restore`, { method: 'POST' })
      $('#st-trash-msg').textContent = t('Brought back: it is in the list of parts again.')
    } catch (err) {
      fail(err)
    }
    loadStorage()
  } else if (job) {
    await closeSettings()
    if (!dlg.open) select(job)
  } else if (model && (await ask(t('Remove this model from this computer?'), { danger: true }))) {
    try {
      await api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: model }) })
      await loadLocal(true)
      renderStorageModels()
    } catch (err) {
      fail(err)
    }
  }
})
$('#c-now').onclick = async () => {
  const { enabled: _on, ...rules } = cleanupRules()
  const msg = $('#c-msg')
  msg.textContent = ''
  try {
    const dry = await api('/api/cleanup', { method: 'POST', body: JSON.stringify({ ...rules, dryRun: true }) })
    if (!dry.files) {
      msg.textContent = t('Nothing to clean up: no part finished more than {days} days ago has those files.', { days: rules.days })
      return
    }
    const what = { files: tn(dry.files, '{n} working file', '{n} working files'), parts: tn(dry.jobs.length, '{n} part', '{n} parts'), size: bytesText(dry.bytes) }
    if (!(await ask(t('Move {files} of {parts} to the trash ({size})? They wait there for a week.', what), { ok: t('Clean up') }))) return
    const done = await api('/api/cleanup', { method: 'POST', body: JSON.stringify(rules) })
    msg.textContent = t('{size} moved to the trash.', { size: bytesText(done.bytes) })
    loadStorage()
  } catch (err) {
    msg.textContent = err.message
  }
}
$('#h-storage').onclick = () => openSettings('storage')
