// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Prepare the scan (server prepare.js): a box to keep, smoothing, holes
// to fill — set while a job waits for its axes (or on a finished part), and
// shown at once by running to that wait again.

import { $, FINISHED, api, detail, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { t } from '../i18n.js'
import { ask } from '../ui.js'
import { setAvail } from './bar.js'
import { forgetMarks, marksToSend, showMarks, tooMuchMarked } from './brush.js'

const BOX_FIELDS = ['pp-x0', 'pp-y0', 'pp-z0', 'pp-x1', 'pp-y1', 'pp-z1']
let prepareJob = null

function boxFromFields() {
  const v = BOX_FIELDS.map((id) => Number($(`#${id}`).value))
  return v.every(Number.isFinite) ? { min: v.slice(0, 3), max: v.slice(3) } : null
}

export function showPrepare(job) {
  const busy = job.status === 'running' || job.status === 'queued'
  const can = job.canHint && !busy && $('#d-viewer-wrap').hidden === false
  setAvail('prepare', Boolean(can))
  setAvail('regions', Boolean(job.canHint) && $('#d-viewer-wrap').hidden === false)
  if (!can) {
    forgetMarks()
    return viewer?.setClipBox(null)
  }
  // Filled from the job when it changes; kept as typed while it is the same job.
  if (prepareJob !== `${job.id}/${job.finished}`) {
    prepareJob = `${job.id}/${job.finished}`
    forgetMarks()
    const p = job.prepare
    const box = p?.box ?? null
    $('#pp-box').checked = Boolean(box)
    const b = box ?? viewer?.bounds()
    if (b) BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = (i < 3 ? b.min[i] : b.max[i - 3]).toFixed(1)))
    $('#pp-smooth').value = p?.smooth ?? 'none'
    $('#pp-fill').value = p?.fillHolesMm ?? ''
  }
  $('#pp-box-fields').hidden = !$('#pp-box').checked
  viewer?.setClipBox($('#pp-box').checked ? boxFromFields() : null)
  showMarks()
  const waiting = job.status === 'waiting'
  $('#pp-apply').textContent = waiting ? t('Apply and show') : t('Apply and show (back to the axes check)')
  $('#pp-note').textContent = job.prepareChanged && !waiting ? t('Changed since this part was built.') : waiting ? t('Runs to this check again with the scan prepared: seconds, no model.') : ''
}

$('#pp-box').onchange = () => {
  // Starting a box: the part and scan as they stand.
  if ($('#pp-box').checked && !BOX_FIELDS.every((id) => $(`#${id}`).value !== '')) {
    const b = viewer?.bounds()
    if (b) BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = (i < 3 ? b.min[i] : b.max[i - 3]).toFixed(1)))
  }
  if (detail) showPrepare(detail.job)
}
for (const id of BOX_FIELDS) $(`#${id}`).oninput = () => viewer?.setClipBox($('#pp-box').checked ? boxFromFields() : null)
$('#pp-apply').onclick = async () => {
  if (!detail) return
  // Refused here in the page's language; the service holds to it too (marks.js).
  if (tooMuchMarked()) return showMarks()
  const finished = FINISHED.includes(detail.job.status)
  if (finished && !(await ask(t('Go back to the axes check with the scan prepared? The part is built again when you press "Build with these axes".')))) return
  const body = { box: $('#pp-box').checked ? boxFromFields() : null, smooth: $('#pp-smooth').value, fillHolesMm: $('#pp-fill').value === '' ? null : Number($('#pp-fill').value), preview: true }
  const marks = marksToSend()
  if (marks !== undefined) body.marks = marks
  try {
    await api(`/api/jobs/${detail.job.id}/prepare`, { method: 'POST', body: JSON.stringify(body) })
    prepareJob = null
    select(detail.job.id)
  } catch (err) {
    $('#pp-note').textContent = err.message
  }
}
