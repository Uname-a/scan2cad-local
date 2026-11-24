// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Settings › Report (AUDIT F13): the company and logo on the reports.

import { $, api, state } from './core.js'
import { t } from '../i18n.js'

// The client's company and logo at the head of the inspection PDF and the report. The name is saved with the
// rest of the settings; the logo straight away, checked by the service (an image, 512 KB at most).
const LOGO_MAX = 512 * 1024
export function fillBrand() {
  $('#b-company').value = state.settings.report?.company ?? ''
  $('#b-error').hidden = true
  showLogo(Boolean(state.settings.report?.logo))
}
function showLogo(has) {
  const src = has ? `/api/settings/logo?at=${Date.now()}` : ''
  for (const img of [$('#b-logo'), $('#b-prev-logo')]) {
    img.hidden = !has
    if (has) img.src = src
    else img.removeAttribute('src')
  }
  $('#b-none').hidden = has
  $('#b-remove').hidden = !has
  brandPreview()
}
function brandPreview() {
  const company = $('#b-company').value.trim()
  $('#b-prev-co').textContent = company
  $('#b-preview').classList.toggle('bare', !company && $('#b-prev-logo').hidden)
}
function logoError(msg) {
  $('#b-error').textContent = msg
  $('#b-error').hidden = false
}
$('#b-company').addEventListener('input', brandPreview)
$('#b-pick').onclick = () => $('#b-file').click()
$('#b-file').onchange = async () => {
  const f = $('#b-file').files[0]
  $('#b-file').value = ''
  if (!f) return
  $('#b-error').hidden = true
  if (f.size > LOGO_MAX) return logoError(t('The logo is larger than 512 KB. Save it smaller (a few hundred pixels wide is plenty).'))
  try {
    const view = await api('/api/settings/logo', { method: 'PUT', body: f, headers: { 'Content-Type': 'application/octet-stream' } })
    state.settings.report = view.report
    showLogo(true)
  } catch (err) {
    logoError(err.message)
  }
}
$('#b-remove').onclick = async () => {
  try {
    const view = await api('/api/settings/logo', { method: 'DELETE' })
    state.settings.report = view.report
    showLogo(false)
  } catch (err) {
    logoError(err.message)
  }
}
