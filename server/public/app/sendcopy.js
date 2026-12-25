// SPDX-License-Identifier: AGPL-3.0-only
// "A copy to send" under More files (server sendcopy.js, ROADMAP.md D9): one file with the part in 3D and its numbers,
// which opens in any browser. The service makes it when asked, in a second or some, and it is saved as a download is.

import { $, esc } from './core.js'
import { t } from '../i18n.js'
import { fail, notify } from '../ui.js'

/** Its line in the menu; '' for a part with no STEP to show: main, its own, or the CAD part a scan was checked against. */
export const copyLine = (job, main) =>
  main || job.result?.inspect ? `<a href="/api/jobs/${job.id}/copy" id="d-copy" title="${esc(t('One file with the part in 3D, its colours and its numbers: whoever gets it needs no app and no internet, only a browser'))}"><span class="ext">HTML</span><span>${esc(t('a copy to send, opens in any browser'))}</span></a>` : ''

/** Its press: saved once it is made, and what stops it said here, not on a page of its own. */
export function copyPress() {
  const a = $('#d-copy')
  if (!a) return
  a.onclick = async (e) => {
    e.preventDefault()
    notify(t('Making the copy to send…'), { ms: 60000 })
    try {
      const r = await fetch(a.href)
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? t('It could not be saved.'))
      const name = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('Content-Disposition') ?? '')?.[1]
      const save = document.createElement('a')
      save.href = URL.createObjectURL(await r.blob())
      save.download = name ? decodeURIComponent(name) : 'part_copy.html'
      save.click()
      setTimeout(() => URL.revokeObjectURL(save.href), 60000)
      notify(t('The copy is saved: {name}', { name: save.download }))
    } catch (err) {
      fail(err)
    }
  }
}
