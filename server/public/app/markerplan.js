// SPDX-License-Identifier: AGPL-3.0-only
// Where the markers go, before scanning (CAPTURE.md Y95): the part's size or
// its STEP given, the service lays the dots out (capture/planmarkers.js), and
// they are shown as a picture to work from, one drawing for each side that has
// dots, all at one scale (markerpicture.js), which can be saved and printed.

import { $, api, esc } from './core.js'
import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { DOT, UP, pictureOf } from './markerpicture.js'

let last = null

function show(r) {
  last = r
  $('#mk-out').hidden = false
  $('#mk-say').innerHTML = r.say.map((s) => `<li>${esc(saySizes(t(s.key, s.vars)))}</li>`).join('')
  $('#mk-pic').innerHTML = r.dots.length ? pictureOf(r) : ''
  const up = r.dots.some((d) => d.up)
  $('#mk-key').innerHTML = r.dots.length ? `<span><i style="background:${DOT}"></i>${esc(t('A dot lying flat'))}</span>${up ? `<span><i style="background:${UP}"></i>${esc(t('A dot that stands up'))}</span>` : ''}` : ''
  $('#mk-save').hidden = !r.dots.length
}

async function plan(ask) {
  const go = $('#mk-go')
  go.disabled = true
  $('#mk-busy').textContent = t('Laying the dots out…')
  try {
    show(await ask())
  } catch (err) {
    fail(err)
  } finally {
    go.disabled = false
    $('#mk-busy').textContent = ''
  }
}
const markerMm = () => Number($('#mk-dot').value) || 6

$('#mk-open').onclick = () => $('#mk-dlg').showModal()
$('#mk-form').onsubmit = (e) => {
  e.preventDefault()
  const size = ['#mk-l', '#mk-w', '#mk-h'].map((id) => Number($(id).value))
  if (size.some((v) => !(v > 0))) return notify(t('The part’s length, width and height first.'), { bad: true })
  plan(() => api('/api/scanners/markers', { method: 'POST', body: JSON.stringify({ size, markerMm: markerMm() }) }))
}
$('#mk-step').onclick = () => $('#mk-file').click()
$('#mk-file').onchange = () => {
  const file = $('#mk-file').files?.[0]
  $('#mk-file').value = ''
  if (!file) return
  plan(async () => {
    const res = await fetch(`/api/scanners/markers?name=${encodeURIComponent(file.name)}&markerMm=${markerMm()}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new Error(body?.error ?? res.statusText)
    return body
  })
}
$('#mk-save').onclick = () => {
  if (!last?.dots.length) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([pictureOf(last)], { type: 'image/svg+xml' }))
  a.download = `${t('Where the markers go')}.svg`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
