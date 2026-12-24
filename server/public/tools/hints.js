// SPDX-License-Identifier: AGPL-3.0-only
// Hints on the scan (server hints.js): placed with a click in the 3D
// view, used by the next run — the AI model takes them as facts, and the
// areas to ignore are cut out of the scan first.

import { $, api, detail, esc, state, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { forgetFeature } from '../app/featurelink.js'
import { askPointing, setAskPointing } from '../app/pointing.js'
import { undoFor } from '../app/undotools.js'
import { t } from '../i18n.js'
import { inches, lenAsIs, sizes, tu } from '../lengths.js'
import { fail } from '../ui.js'
import { matchKept } from '../undostack.js'
import { paidWords } from '../whichmodel.js'
import { previewing } from './axes.js'
import { closeTool, measuring, openTool, openToolNamed, setAvail } from './bar.js'
import { markTool, setMarkTool } from './brush.js'
import { pendingPts, setPendingPts, showMeasures } from './measure.js'

export let placing = false
/** The place a hint is for, chosen before what it says ("A hint here": the view's menu, app/viewmenus.js; a place over tolerance, app/places.js), or null. */
let held = null

function hintWords(h) {
  const at = h.point.map((v) => (inches() ? sizes().field(v) : v.toFixed(1))).join(', ')
  const note = h.text ? `: ${h.text}` : ''
  if (h.kind === 'feature') return t('“{text}” at ({at})', { text: h.text, at })
  if (h.kind === 'ignore') return tu('Ignore within {r} mm of ({at})', { r: lenAsIs(h.radius), at }) + note
  return (h.axis ? t('Symmetric about the plane through ({at}), square to {axis}', { at, axis: h.axis.toUpperCase() }) : t('Symmetric about the plane through ({at})', { at })) + note
}

export function setPlacing(on) {
  placing = on
  $('#d-viewer').classList.toggle('placing', on || measuring() || askPointing)
  held = null
  $('#h-place').textContent = on ? t('Click the scan… (Esc to stop)') : t('Place on the scan')
}

/** A hint for a place already chosen, with no click on the scan: the tool opened, what it is said, then its button puts it there. */
export function hintAt(point) {
  openToolNamed('hints')
  if (openTool !== 'hints') return
  setPlacing(false)
  held = point
  $('#h-place').textContent = t('Place it at ({at})', { at: point.map((v) => (inches() ? sizes().field(v) : v.toFixed(1))).join(', ') })
  $('#h-text').focus()
}

export function showHintFields() {
  const kind = $('#h-kind').value
  $('#h-radius-wrap').hidden = kind !== 'ignore'
  $('#h-axis-wrap').hidden = kind !== 'symmetric'
  $('#h-text').placeholder = kind === 'feature' ? t('a Ø8 bore, through') : kind === 'ignore' ? t('what it is (optional): putty, a clamp') : t('a note (optional)')
}

// Ctrl + Z while the tool is open (STUDIO.md W50): a hint placed or removed, one at a time.
const bare = ({ kind, text, point, radius, axis }) => ({ kind, text, point, radius, axis })
const now = (job) => (job.hints ?? []).map(bare)
let undoOf = null
const stack = undoFor('hints', async (want) => {
  const job = detail?.job
  const j = job ? await matchKept(api, `/api/jobs/${job.id}/hints`, job.hints ?? [], want, bare) : null
  if (!j || detail?.job?.id !== j.id) return
  detail.job = j
  showHints(j)
})

export function showHints(job) {
  // Another part, or another run of it: its hints as they are, nothing to take back.
  if (undoOf !== `${job.id}/${job.finished}`) {
    undoOf = `${job.id}/${job.finished}`
    stack.reset(now(job))
  }
  const busy = job.status === 'running' || job.status === 'queued'
  const can = job.canHint && !busy && $('#d-viewer-wrap').hidden === false
  setAvail('hints', Boolean(can))
  if (!can) setPlacing(false)
  const list = job.hints ?? []
  viewer?.setHints(can ? list : [])
  $('#h-list').hidden = !can || !list.length
  $('#h-list').innerHTML = list.map((h) => `<li class="k-${esc(h.kind)}">${esc(hintWords(h))}<button type="button" class="ghost" data-hint="${esc(h.id)}" aria-label="${esc(t('Remove this hint'))}">×</button></li>`).join('')
  const waiting = job.status === 'waiting'
  // A scan looked at before it runs (app/look.js): its own button starts it, the hints with it.
  $('#h-run').hidden = waiting || !job.hintsChanged || Boolean(job.look)
  $('#h-note').textContent = waiting
    ? t('Mark what the scan cannot say, then model: the hints go with it.')
    : job.look
      ? t('Mark what the scan cannot say: the next run uses it.')
      : job.hintsChanged
      ? [t('Changed since this part was built: run again to use them.'), paidWords(job, state)].filter(Boolean).join(' ')
      : list.length
        ? t('Used by the last run.')
        : t('Mark what the scan cannot say: the next run uses it.')
}

export async function placeHint(job, point) {
  const kind = $('#h-kind').value
  if (kind === 'symmetric' && previewing) throw new Error(t('The view shows other axes: model with them, or set them back, before placing a symmetry plane.'))
  const body = { kind, text: $('#h-text').value.trim(), point }
  if (kind === 'ignore') body.radius = Number($('#h-radius').value)
  if (kind === 'symmetric') body.axis = $('#h-axis').value
  const j = await api(`/api/jobs/${job.id}/hints`, { method: 'POST', body: JSON.stringify(body) })
  $('#h-text').value = ''
  detail.job = j
  showHints(j)
  stack.note(now(j))
}

$('#h-kind').onchange = showHintFields
$('#h-place').onclick = () => {
  if (!placing && $('#h-kind').value === 'feature' && !$('#h-text').value.trim()) {
    $('#h-note').textContent = t('Say what the feature is first: “a Ø8 bore, through”, say.')
    $('#h-text').focus()
    return
  }
  if (held && detail) {
    const at = held
    return placeHint(detail.job, at).then(() => setPlacing(false), (e) => ($('#h-note').textContent = e.message))
  }
  setPlacing(!placing)
}
// Said, for a place already chosen: Enter puts it there.
$('#h-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && held && !e.isComposing) $('#h-place').click()
})
// Esc: a hint being placed stopped, else a measurement under way started again, else the open tool closed, else a feature picked let go.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return
  if (askPointing) setAskPointing(false)
  else if (placing || held) setPlacing(false)
  else if (markTool) setMarkTool('')
  else if (pendingPts.length) {
    setPendingPts([])
    showMeasures()
  } else if (openTool && !(openTool === 'axes' && detail?.job?.status === 'waiting')) closeTool()
  else forgetFeature()
})
$('#h-list').onclick = async (e) => {
  const id = e.target.closest('button[data-hint]')?.dataset.hint
  if (!id || !detail) return
  try {
    const j = await api(`/api/jobs/${detail.job.id}/hints/${id}`, { method: 'DELETE' })
    detail.job = j
    showHints(j)
    stack.note(now(j))
  } catch (err) {
    fail(err)
  }
}
$('#h-run').onclick = () =>
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)
