// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings → Save to a file…, Read from a file… (PLAN PRO-3): the settings
// and presets moved to another computer, keys left out (src/settingsio.js).

import { t } from './i18n.js'
import { ask, notify, fail } from './ui.js'

const $ = (s) => document.querySelector(s)

/** api: the page's own call; reopen: shows the settings again as they now are. */
export function initSettingsFile({ api, reopen }) {
  $('#s-export').onclick = async () => {
    try {
      const data = await api('/api/settings/export')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      a.download = 'Scan2CAD-settings.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } catch (err) {
      fail(err)
    }
  }
  const pick = $('#s-import-file')
  $('#s-import').onclick = () => pick.click()
  pick.onchange = async () => {
    const file = pick.files[0]
    pick.value = ''
    if (!file) return
    if (!(await ask(t('Read the settings in {file}? They take the place of the ones here. Your keys, folders, language, inbox on or off, clean-up, hidden names and prices stay, and presets of other names; a spend limit in the file is taken only if it is lower.', { file: file.name }), { ok: t('Read them') }))) return
    try {
      let data
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw new Error(t('This is not a settings file saved by Scan2CAD Local.'))
      }
      const r = await api('/api/settings/import', { method: 'POST', body: JSON.stringify(data) })
      await reopen()
      notify(r.askAgain ? t('The settings were read. They name another AI model, or switch one on: the app asks before anything is sent to it.') : t('The settings were read.'))
    } catch (err) {
      fail(err)
    }
  }
}
