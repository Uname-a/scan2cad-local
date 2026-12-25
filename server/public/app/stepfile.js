// SPDX-License-Identifier: AGPL-3.0-only
// "Another STEP" under More files (PARITY.md X39): the part's STEP again with
// what is chosen of it, asked in a small box (stepform.js) and saved as a
// download is. The part's own files stay as they are.

import { $, api, esc } from './core.js'
import { t } from '../i18n.js'
import { saveStep, stepForm } from '../stepform.js'
import { fail, notify } from '../ui.js'

/** Its line in the menu, for Engineer; '' for a part with no STEP of its own. */
export const stepLine = (job, main) => (main && !job.result?.inspect ? `<a href="#" id="d-step" class="eng" title="${esc(t('Which bodies, solids or surfaces, AP214 or AP242, names, colours, the unit and the coordinate system'))}"><span class="ext">STEP</span><span>${esc(t('another STEP, with what you choose in it'))}</span></a>` : '')

/** Its press. */
export function stepPress(job) {
  const a = $('#d-step')
  if (!a) return
  a.onclick = async (e) => {
    e.preventDefault()
    try {
      const { bodies, schema, ...where } = await api(`/api/jobs/${job.id}/step`)
      open(job, bodies, schema, where)
    } catch (err) {
      fail(err)
    }
  }
}

function open(job, bodies, schema, where) {
  const dlg = document.createElement('dialog')
  dlg.className = 'ask-dlg'
  dlg.setAttribute('aria-labelledby', 'sf-title')
  dlg.innerHTML = `<form method="dialog"><h2 id="sf-title">${esc(t('Another STEP'))}</h2><div class="acts"><button value="no" class="ghost">${esc(t('Cancel'))}</button><button value="yes" class="primary">${esc(t('Save STEP'))}</button></div></form>`
  const yes = dlg.querySelector('.primary')
  const form = stepForm({ bodies: bodies.map((b) => ({ key: b.n, name: b.name, colour: b.colour })), schema, ...where, changed: () => (yes.disabled = !form.ready()) })
  dlg.querySelector('h2').after(form.root)
  yes.onclick = async (e) => {
    e.preventDefault()
    yes.disabled = true
    try {
      const name = await saveStep(`/api/jobs/${job.id}/step`, form.value())
      dlg.close()
      notify(t('Saved: {name}', { name }))
    } catch (err) {
      fail(err)
      yes.disabled = false
    }
  }
  dlg.addEventListener('close', () => dlg.remove())
  document.body.append(dlg)
  dlg.showModal()
}
