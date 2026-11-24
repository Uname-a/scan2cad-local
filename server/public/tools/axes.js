// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The axes choice under the 3D view: up and the long side as seen on screen,
// previewed by turning the view; applied by building the job with them. A job
// waiting at its axes check opens this tool, at either level.

import { $, FINISHED, api, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { t } from '../i18n.js'
import { fail } from '../ui.js'
import { openToolNamed, setAvail } from './bar.js'

let axesKey = null
export async function showAxes(job) {
  const { DIRS, LABEL, rows, isIdentity, sides } = await import('../axes.js')
  const waiting = job.status === 'waiting'
  document.querySelector('[data-tool="axes"]').classList.toggle('eng', !waiting)
  setAvail('axes', waiting || FINISHED.includes(job.status))
  const key = `${job.id}/${job.finished}`
  if (axesKey !== key) {
    axesKey = key
    $('#v-up').innerHTML = DIRS.map((d) => `<option value="${d}">${t(LABEL[d])}</option>`).join('')
    $('#v-up').value = '+z'
    if (waiting) openToolNamed('axes')
  }
  const fillSides = () => {
    const keep = $('#v-x').value
    const opts = sides($('#v-up').value)
    $('#v-x').innerHTML = opts.map((d) => `<option value="${d}">${t(LABEL[d])}</option>`).join('')
    $('#v-x').value = opts.includes(keep) ? keep : opts[0]
  }
  if (!$('#v-x').options.length || !sides($('#v-up').value).includes($('#v-x').value)) fillSides()
  const choice = () => ({ up: $('#v-up').value, x: $('#v-x').value })
  const update = () => {
    const c = choice()
    previewing = !isIdentity(c)
    viewer?.setPreview(previewing ? rows(c) : null)
    // Waiting: the banner over the view holds the one button that builds.
    $('#v-axes-go').hidden = waiting
    $('#v-axes-go').disabled = isIdentity(c)
    $('#v-axes-note').textContent = waiting
      ? t('Waiting: the scan as aligned, X red · Y green · Z blue. Turn it with Up and Long side if they are wrong, then model.')
      : t('X red · Y green · Z blue. A choice turns the view to show it; running again rebuilds the part with those axes.')
  }
  $('#v-up').onchange = () => {
    fillSides()
    update()
  }
  $('#v-x').onchange = update
  const go = () =>
    api(`/api/jobs/${job.id}/axes`, { method: 'POST', body: JSON.stringify(choice()) })
      .then(() => select(job.id))
      .catch(fail)
  $('#v-axes-go').onclick = go
  $('#d-wait-go').onclick = go
  update()
}
export let previewing = false
