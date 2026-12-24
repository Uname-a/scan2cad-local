// SPDX-License-Identifier: AGPL-3.0-only
// Prepare the scan (server prepare.js): a box to keep, smoothing, holes
// to fill — set while a job waits for its axes (or on a finished part), and
// shown at once by running to that wait again. On a scan looked at before it
// runs (app/look.js) they are kept for the run the person starts.

import { $, FINISHED, api, detail, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { undoFor } from '../app/undotools.js'
import { t } from '../i18n.js'
import { inches } from '../lengths.js'
import { ask } from '../ui.js'
import { openTool, setAvail } from './bar.js'
import { forgetMarks, marksToSend, showMarks, tooMuchMarked } from './brush.js'

const BOX_FIELDS = ['pp-x0', 'pp-y0', 'pp-z0', 'pp-x1', 'pp-y1', 'pp-z1']
/** A side as its field has it: to a tenth, or in inches as it stands to four places there. */
const shown = (v) => v.toFixed(inches() ? 4 : 1)
let prepareJob = null

// A field left empty is no number: Number('') is 0, and a box with a side at 0 would be kept in its place.
function boxFromFields() {
  const v = BOX_FIELDS.map((id) => ($(`#${id}`).value.trim() === '' ? NaN : Number($(`#${id}`).value)))
  return v.every(Number.isFinite) ? { min: v.slice(0, 3), max: v.slice(3) } : null
}
/** The job and run the panel's fields are of: another run, other units, or the scan before any run, and they are filled again. */
const keyOf = (job) => `${job.id}/${job.finished}/${job.units ?? ''}/${job.look ? 'look' : ''}`
/** What the panel says, as the service takes it (jobs.setPrepare). */
const bodyNow = (preview) => ({ box: $('#pp-box').checked ? boxFromFields() : null, smooth: $('#pp-smooth').value, fillHolesMm: $('#pp-fill').value === '' ? null : Number($('#pp-fill').value), preview })

// Ctrl + Z while the tool is open (STUDIO.md W50): the box, the smoothing and the holes, one change at a time. The brush has its own.
const now = () => ({ box: $('#pp-box').checked, sides: BOX_FIELDS.map((id) => $(`#${id}`).value), smooth: $('#pp-smooth').value, fill: $('#pp-fill').value })
const stack = undoFor('prepare', (s) => {
  $('#pp-box').checked = s.box
  BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = s.sides[i]))
  $('#pp-smooth').value = s.smooth
  $('#pp-fill').value = s.fill
  if (detail) showPrepare(detail.job)
})

export function showPrepare(job) {
  const busy = job.status === 'running' || job.status === 'queued'
  const can = job.canHint && !busy && $('#d-viewer-wrap').hidden === false
  setAvail('prepare', Boolean(can))
  // The faces are a run's: none on a scan looked at before it.
  setAvail('regions', Boolean(job.canHint) && !job.look && $('#d-viewer-wrap').hidden === false)
  if (!can) {
    forgetMarks()
    return viewer?.setClipBox(null)
  }
  // The view still holds the part shown before, or nothing of this one yet: its bounds are not this part's to start a
  // box from. Filled once this part's is in (view.js calls again).
  const p = job.prepare
  if (prepareJob !== keyOf(job) && (!viewer?.showsJob(job.id) || (!p?.box && !viewer.bounds()))) {
    forgetMarks()
    return viewer?.setClipBox(null)
  }
  // Filled from the job when it changes; kept as typed while it is the same job.
  if (prepareJob !== keyOf(job)) {
    prepareJob = keyOf(job)
    forgetMarks()
    const box = p?.box ?? null
    $('#pp-box').checked = Boolean(box)
    const b = box ?? viewer?.bounds()
    if (b) BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = shown(i < 3 ? b.min[i] : b.max[i - 3])))
    $('#pp-smooth').value = p?.smooth ?? 'none'
    $('#pp-fill').value = p?.fillHolesMm ?? ''
    stack.reset(now())
  }
  $('#pp-box-fields').hidden = !$('#pp-box').checked
  // The box's sides are dragged by their dots while this tool is open (tools/bar.js puts them away as it closes).
  viewer?.setClipHandles(openTool === 'prepare')
  viewer?.setClipBox($('#pp-box').checked ? boxFromFields() : null)
  showMarks()
  const waiting = job.status === 'waiting'
  // Before any run there is nothing to run to and show: kept, and used by the run the person starts.
  $('#pp-apply').textContent = job.look ? t('Keep for the run') : waiting ? t('Apply and show') : t('Apply and show (back to the axes check)')
  if (job.look) {
    if (!(said.of === keyOf(job) && performance.now() < said.until)) $('#pp-note').textContent = t('The box is in the scan’s own axes, and is cut before the scan is aligned. Starting the run keeps all of this too.')
  } else $('#pp-note').textContent = job.prepareChanged && !waiting ? t('Changed since this part was built.') : waiting ? t('Runs to this check again with the scan prepared: seconds, no model.') : ''
}
// A note just written for a scan looked at (kept, or refused): left to be read for some seconds, while the panel is
// drawn again under it (keeping it is itself a change to the job, said back by the service).
let said = { of: null, until: 0 }
const say = (job, text) => {
  said = { of: keyOf(job), until: performance.now() + 8000 }
  $('#pp-note').textContent = text
}

/** A side of the box dragged in the view (viewer.js onClipBox): the fields follow it, as if typed. */
export function boxDragged(box, { done = false } = {}) {
  if (!$('#pp-box').checked) return
  BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = shown(i < 3 ? box.min[i] : box.max[i - 3])))
  if (done) stack.note(now())
}

/**
 * A scan looked at before it runs: what the panel holds kept with the job, for the run the person starts. Nothing is
 * sent where the panel is not this job's, or says nothing and the job has nothing kept. Returns the job as the service
 * has it, null where nothing was sent, and false where too much is marked to be left out (said in the panel).
 */
export async function keepPrepare(job) {
  if (prepareJob !== keyOf(job)) return null
  if (tooMuchMarked()) {
    showMarks()
    return false
  }
  const body = bodyNow(false)
  const marks = marksToSend()
  if (marks !== undefined) body.marks = marks
  // A box ticked with a field left empty: said, not sent as no box.
  if ($('#pp-box').checked && !body.box) throw new Error(t('The box to keep has a side left empty: fill it in, or untick the box.'))
  if (!body.box && body.smooth === 'none' && body.fillHolesMm === null && marks === undefined && !job.prepare) return null
  const j = await api(`/api/jobs/${job.id}/prepare`, { method: 'POST', body: JSON.stringify(body) })
  // The marks are with the job now: read again from it when the brush is next taken up.
  forgetMarks()
  return j
}

$('#pp-box').onchange = () => {
  // Starting a box: the part and scan as they stand.
  if ($('#pp-box').checked && !BOX_FIELDS.every((id) => $(`#${id}`).value !== '')) {
    const b = viewer?.bounds()
    if (b) BOX_FIELDS.forEach((id, i) => ($(`#${id}`).value = shown(i < 3 ? b.min[i] : b.max[i - 3])))
  }
  if (detail) showPrepare(detail.job)
  stack.note(now())
}
// A number once it is typed: while it is, the field's own undo takes back the typing.
for (const id of [...BOX_FIELDS, 'pp-smooth', 'pp-fill']) $(`#${id}`).addEventListener('change', () => stack.note(now()))
for (const id of BOX_FIELDS) $(`#${id}`).oninput = () => viewer?.setClipBox($('#pp-box').checked ? boxFromFields() : null)
$('#pp-apply').onclick = async () => {
  if (!detail) return
  // Refused here in the page's language; the service holds to it too (marks.js).
  if (tooMuchMarked()) return showMarks()
  if (detail.job.look) {
    try {
      const j = await keepPrepare(detail.job)
      if (j === false) return
      if (j && detail?.job?.id === j.id) detail.job = j
      say(detail.job, j ? t('Kept: the run uses it.') : t('Nothing is set to keep.'))
      showPrepare(detail.job)
    } catch (err) {
      say(detail.job, err.message)
    }
    return
  }
  if ($('#pp-box').checked && !boxFromFields()) {
    $('#pp-note').textContent = t('The box to keep has a side left empty: fill it in, or untick the box.')
    return
  }
  const finished = FINISHED.includes(detail.job.status)
  if (finished && !(await ask(t('Go back to the axes check with the scan prepared? The part is built again when you press "Build with these axes".')))) return
  const body = bodyNow(true)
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
