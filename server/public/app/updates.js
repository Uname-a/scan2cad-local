// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings → Updates (AUDIT F1): what the desktop app's update check found, the switch that turns it off, and the
// feed's address. The app itself checks, downloads and installs (desktop/updates.cjs); in a browser on the service
// alone there is no such tab.

import { $, state } from './core.js'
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
    signature: () => t("Refused: the update list is not signed by the app's maker, or it was changed after it was signed. Nothing was downloaded."),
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
      return t('Up to date. Checked {time}.', { time: new Date(s.checkedAt).toLocaleString() })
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
  $('#u-state').classList.toggle('bad', s.status === 'refused' || s.status === 'error')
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
