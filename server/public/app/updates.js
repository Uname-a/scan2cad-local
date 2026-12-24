// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Updates (AUDIT F1): what the desktop app's update check found, the switch that turns it off, and the
// feed's address. The app itself checks, downloads and installs (desktop/updates.cjs); in a browser on the service
// alone there is no such tab.

import { $, api, state } from './core.js'
import { dateText, dateTimeText } from '../format.js'
import { t } from '../i18n.js'
import { collectSettings, openSettings, savePart } from './settings.js'

const updatesApi = window.scan2cad?.updates ? window.scan2cad : null
let updateState = null
if (updatesApi) document.querySelector('.tabs [data-tab="updates"]').hidden = false
export function fillUpdates() {
  const u = state.settings.updates ?? { check: true, feed: '' }
  $('#u-check').checked = u.check !== false
  $('#u-channel').value = u.channel === 'beta' ? 'beta' : 'stable'
  $('#u-feed').value = u.feed ?? ''
  $('#u-feed').placeholder = updateState?.builtInFeed || t('none built in')
}
const updateRefused = (s) =>
  ({
    signature: () => t('Refused: the update list is not signed by the app’s maker, or it was changed after it was signed. Nothing was downloaded.'),
    format: () => t('Refused: the update address did not give an update list.'),
    app: () => t('Refused: the update list is for another app.'),
    damaged: () => t('Refused: the signed update list is damaged.'),
  })[s.reason]?.() ?? t('Version {version} refused: the downloaded file is not the one the signed list names (its size or SHA-512 differs). It was deleted, not installed.', { version: s.version ?? '?' })
function updateText(s) {
  const v = { version: s.version }
  switch (s.status) {
    case 'not-set-up':
      return s.missing === 'feed' ? t('No update address: set one below, or ask whoever gave you the app for it.') : t('Updates are not set up in this copy of the app, so it checks nothing. Ask whoever gave you the app for new versions.')
    case 'off':
      return t('Checking for updates is off.')
    case 'checking':
      return t('Checking…')
    case 'current':
      return t('Up to date. Checked {time}.', { time: dateTimeText(s.checkedAt) })
    case 'stale':
      return t('The update list has no newer version, but it was only good until {until}: a newer one may be out that the update address does not show. Look at the app’s releases page, or ask whoever gave you the app. If this computer’s date is wrong, set it right and check again.', { until: s.until })
    case 'downloading':
      return t('Version {version} is out: downloading it, {pct} %.', { ...v, pct: Math.floor((100 * (s.done || 0)) / (s.size || 1)) })
    case 'ready':
      if (s.restartWhenIdle) return t('Version {version} is ready. The app restarts into it once the scans in the queue are done.', v)
      return s.active ? t('Version {version} is ready. It installs when you restart the app, once no scan is running or waiting.', v) : t('Version {version} is ready. It installs when you restart the app.', v)
    case 'available':
      return t('Version {version} is out. This copy of the app cannot update itself: download the new version and install it.', v)
    case 'refused':
      return updateRefused(s)
    case 'error':
      return t('Could not check for updates: {error}', { error: s.error })
    default:
      return t('Not checked yet.')
  }
}
function showUpdates(s) {
  if (!s) return
  updateState = s
  $('#u-version').textContent = t('This is version {version}.', { version: s.current })
  $('#u-state').textContent = updateText(s)
  $('#u-state').classList.toggle('bad', ['refused', 'error', 'stale'].includes(s.status))
  const news = ['ready', 'available', 'downloading'].includes(s.status)
  $('#u-notes').hidden = !(news && s.notes)
  $('#u-notes').textContent = news ? (s.notes ?? '') : ''
  $('#u-restart').hidden = s.status !== 'ready' || s.restartWhenIdle
  $('#u-restart').textContent = s.active ? t('Restart when the scans are done') : t('Restart now and update')
  $('#u-cancel').hidden = !(s.status === 'ready' && s.restartWhenIdle)
  $('#u-link').hidden = !(s.status === 'available' && s.link)
  if (s.link) $('#u-link').href = s.link
  $('#u-now').disabled = s.status === 'checking' || s.status === 'downloading'
  if (!$('#u-feed').value) $('#u-feed').placeholder = s.builtInFeed || t('none built in')
  const chip = $('#update-chip')
  chip.hidden = !(s.status === 'ready' || s.status === 'available')
  chip.textContent = s.status === 'ready' ? t('Version {version} is ready', { version: s.version }) : t('Version {version} is out', { version: s.version })
}
export async function loadUpdates() {
  if (updatesApi) showUpdates(await updatesApi.updates())
  if (updatesApi) showEngine(await api('/api/engine-update'))
}
if (updatesApi) {
  updatesApi.onUpdates(showUpdates)
  loadUpdates().catch(() => {})
}
$('#update-chip').onclick = () => openSettings('updates')
// Check now: the switch and the address as they stand in the form are saved first, then the app checks.
$('#u-now').onclick = async () => {
  try {
    await savePart((now) => ({ updates: now.updates }))
    state.settings.updates = collectSettings().updates
    $('#u-state').textContent = t('Checking…')
    showUpdates(await updatesApi.checkUpdates())
  } catch (e) {
    $('#u-state').textContent = e.message
  }
}
$('#u-restart').onclick = async () => showUpdates(await updatesApi.restartToUpdate())
$('#u-cancel').onclick = async () => showUpdates(await updatesApi.cancelUpdateRestart())

// ---- The Banana Scan engine (docs/engine-updates.md): what runs, an engine update installed from its file, back to the
// built-in one. The service installs it and switches the running engine once nothing uses it (server engineupdate.js).

const short = (c) => String(c ?? '').slice(0, 7)
const day = (d) => dateText(d)
const busyWords = (why) =>
  ({
    building: () => t('a part is being built'),
    queue: () => t('scans wait in the queue'),
    live: () => t('a part is open live'),
    edit: () => t('a part is open in Banana Scan'),
    studio: () => t('a part is open in Studio'),
  })[why]?.() ?? ''
function refusedWords(last) {
  switch (last.code) {
    case 'signature':
      return t('Refused: the engine package was changed after it was signed. Nothing was installed.')
    case 'format':
      return t('Refused: the file is not an engine package.')
    case 'damaged':
      return t('Refused: the engine package is damaged. Nothing was installed.')
    // The service's other refusals (enginepack.js), said in the page's language rather than its English (AUDIT-2026-11-30 U13).
    case 'app':
      return t('Refused: this engine needs a newer version of Scan2CAD Local. Nothing was installed.')
    case 'older':
      return t('Refused: this engine is not newer than the one the app has. Nothing was installed.')
    default:
      return t('Refused: {error}', { error: last.error })
  }
}
function engineStateText(e) {
  if (e.status === 'installing') return t('Installing…')
  if (e.status === 'switching') return t('Switching to the new engine…')
  if (e.status === 'waiting') return t('Installed. The app switches to it once nothing uses the engine: {why}.', { why: busyWords(e.waitingFor) })
  const l = e.last
  if (!l) return ''
  if (l.kind === 'fell-back') return t('Banana Scan {commit} did not start, so the app went back to the engine before it. {error}', { commit: short(l.commit), error: l.error })
  if (l.kind === 'refused') return refusedWords(l)
  if (l.kind === 'installed') return t('Banana Scan {commit} is installed.', { commit: short(l.commit) })
  return l.error ?? ''
}
export function showEngine(e) {
  if (!e?.running) return
  const r = e.running
  // A checkout's own engine has no date: said without one.
  const v = { commit: short(r.commit) || '?', date: day(r.date) || '—' }
  $('#eu-running').textContent =
    r.which === 'bundled' ? t('Running: the built-in Banana Scan {commit} ({date}).', v) : r.signed ? t('Running: Banana Scan {commit} ({date}), an engine update.', v) : t('Running: Banana Scan {commit} ({date}), an engine update not signed by the app’s maker.', v)
  const text = engineStateText(e)
  $('#eu-state').hidden = !text
  $('#eu-state').textContent = text
  $('#eu-state').classList.toggle('bad', e.last?.kind === 'refused' || e.last?.kind === 'fell-back' || e.last?.kind === 'error')
  $('#eu-install').disabled = ['installing', 'switching'].includes(e.status)
  $('#eu-bundled').hidden = !e.canUseBundled
  $('#eu-source').hidden = !r.source || !updatesApi?.showEngineSource
}
// The package picked, the yes to an unsigned one and the install all in the shell (desktop main.cjs): the HTTP API
// installs nothing (AUDIT-2026-11-30 S2). What it answers is shown; a refusal is in its state.
async function installEngine() {
  try {
    const state = await updatesApi.installEngine()
    showEngine(state ?? (await api('/api/engine-update')))
  } catch {
    showEngine(await api('/api/engine-update').catch(() => null))
  }
}
if (updatesApi?.installEngine) {
  $('#eu-install').onclick = () => installEngine()
  $('#eu-source').onclick = () => updatesApi.showEngineSource()
}
$('#eu-bundled').onclick = async () => showEngine(await api('/api/engine-update/use-bundled', { method: 'POST', body: '{}' }))
