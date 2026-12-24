// SPDX-License-Identifier: AGPL-3.0-only
// What is not the part, brushed away (ROADMAP B4; marks.js, marklayer.js, server marks.js): the scan's points
// marked with a brush or a lasso, sent with "Apply and show" and left out of the run. The marks stay in the view,
// as made, while the same run's part is shown; applied, they are kept with the job.

import { $, detail, viewer } from '../app/core.js'
import { num } from '../format.js'
import { language, t } from '../i18n.js'
import { lenText } from '../lengths.js'
import { MAX_MARKED_SHARE, packBits, toBase64, unpackPoints } from '../marks.js'
import { openTool } from './bar.js'

export let markTool = ''
let markOf = null // the job and run whose points are loaded
let markScan = null // { scan, points } they belong to
let markChanged = false
let markBusy = false

/** The marks as they stand, or as the job has them before its points are loaded: { count, of, share } or null. */
function marksNow() {
  const s = markOf ? viewer?.marks().state() : null
  if (s) return s
  const m = detail?.job?.prepare?.marks
  return m ? { count: m.marked, of: m.of, share: m.marked / m.of, canUndo: false } : null
}
export const tooMuchMarked = () => markChanged && (marksNow()?.share ?? 0) > MAX_MARKED_SHARE

export function showMarks() {
  const s = marksNow()
  const loaded = Boolean(markOf)
  const much = tooMuchMarked()
  for (const name of ['brush', 'lasso']) {
    $(`#mk-${name}`).setAttribute('aria-pressed', String(markTool === name))
    $(`#mk-${name}`).disabled = markBusy
  }
  $('#mk-tools').hidden = !loaded
  $('#mk-size-wrap').hidden = markTool === 'lasso'
  $('#mk-undo').disabled = !s?.canUndo
  $('#mk-clear').disabled = !s?.count
  const pct = s ? (s.count && s.share < 0.001 ? `< ${num(0.1, 1)}` : num(100 * s.share, 1)) : ''
  const waits = markChanged ? ` — ${t('not applied yet')}` : ''
  $('#mk-count').classList.toggle('bad-text', much)
  $('#mk-count').textContent = !s || (!s.count && !loaded)
    ? ''
    : much
      ? t('{pct} % marked: at most {max} % can be left out. Take some of it back.', { pct, max: Math.round(100 * MAX_MARKED_SHARE) })
      : s.count
        ? t('{n} of {of} points marked ({pct} %)', { n: s.count.toLocaleString(language()), of: s.of.toLocaleString(language()), pct }) + waits
        : t('Nothing marked') + waits
  if (loaded) $('#mk-note').hidden = !markTool
  if (markTool === 'brush') $('#mk-note').textContent = t('Paint with the left button; Ctrl turns it round for one stroke, [ and ] change its size. With the keys: the arrows aim it, Space paints.')
  if (markTool === 'lasso') $('#mk-note').textContent = t('Draw round it with the left button; Ctrl turns it round for one stroke. The other buttons move the view.')
}

/** The brush's size: the slider runs evenly, in ratio, from a hair to half the part. */
function markRadius() {
  const b = viewer?.bounds()
  const size = b ? Math.hypot(...b.max.map((v, i) => v - b.min[i])) : 100
  return (size / 800) * 200 ** (Number($('#mk-size').value) / 100)
}
function showMarkSize() {
  const r = markRadius()
  const text = lenText(2 * r, 2 * r < 10 ? 1 : 0)
  $('#mk-size-mm').textContent = text
  $('#mk-size').setAttribute('aria-valuetext', text)
  viewer?.marks().setRadius(r)
}

/** The scan's points and the marks made so far, read for the brush; false when there are none to mark. */
async function loadMarks() {
  const job = detail?.job
  if (!job || !viewer) return false
  const key = `${job.id}/${job.finished}`
  if (markOf === key) return true
  const say = (text) => {
    $('#mk-note').hidden = false
    $('#mk-note').textContent = text
  }
  markBusy = true
  showMarks()
  say(t('Reading the scan’s points…'))
  try {
    const r = await fetch(`/api/jobs/${job.id}/mark-points`)
    if (!r.ok) {
      say(r.status === 404 ? t('The scan’s points are not kept for this part: it was built before this version. Run it again to mark them.') : t('The scan’s points could not be read.'))
      return false
    }
    const got = unpackPoints(await r.arrayBuffer())
    if (`${detail?.job?.id}/${detail?.job?.finished}` !== key || openTool !== 'prepare') return false
    viewer.marks().load(got)
    viewer.marks().onChange(() => {
      markChanged = got.header.cleared || viewer.marks().state().changed
      showMarks()
    })
    markOf = key
    markScan = { scan: got.header.scan, points: got.header.points }
    say('')
    // Marks of another scan are not shown, and not kept once this is applied.
    markChanged = got.header.cleared
    return true
  } catch (err) {
    say(err.message)
    return false
  } finally {
    markBusy = false
    showMarks()
  }
}

export async function setMarkTool(name) {
  if (name && (markBusy || !(await loadMarks()))) return
  markTool = name
  if (!viewer) return
  viewer.setMarking(Boolean(markOf) && openTool === 'prepare')
  const layer = viewer.marks()
  layer.setTool(name)
  layer.setMode($('#mk-mode').value)
  layer.setThrough($('#mk-through').checked)
  showMarkSize()
  const view = $('#d-viewer')
  if (name) {
    view.tabIndex = 0
    view.setAttribute('role', 'application')
    view.setAttribute('aria-label', t('The scan: what is marked is left out'))
  } else {
    view.removeAttribute('tabindex')
    view.setAttribute('role', 'img')
    view.setAttribute('aria-label', t('The part in 3D. The tools over it and the panel beside it do the work.'))
  }
  showMarks()
}

/** Prepare closed: the marks kept as they are, the part and the scan shown again. */
export function putMarksAway() {
  if (!markOf && !markTool) return
  setMarkTool('')
  viewer?.setMarking(false)
}
/** Another part or another run of it: its own points, its own marks. */
export function forgetMarks() {
  if (!markOf) return
  markOf = null
  markScan = null
  markChanged = false
  setMarkTool('')
  viewer?.marks().drop()
}

/** The marks as the service takes them: nothing when they are as they were, null for none. */
export function marksToSend() {
  if (!markOf || !markChanged) return undefined
  if (!marksNow().count) return null
  return { ...markScan, marks: toBase64(packBits(viewer.marks().flags())) }
}

for (const name of ['brush', 'lasso']) $(`#mk-${name}`).onclick = () => setMarkTool(markTool === name ? '' : name)
$('#mk-mode').onchange = () => viewer?.marks().setMode($('#mk-mode').value)
$('#mk-through').onchange = () => viewer?.marks().setThrough($('#mk-through').checked)
$('#mk-size').oninput = showMarkSize
$('#mk-undo').onclick = () => viewer?.marks().undo()
$('#mk-clear').onclick = () => viewer?.marks().clear()
const MARK_ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
// The brush's keys, before the view's own: on the view itself the arrows aim and Space paints; [ ], Ctrl + Z and Ctrl + Y anywhere but a field.
document.addEventListener(
  'keydown',
  (e) => {
    if (!markTool || !viewer || document.querySelector('dialog[open]')) return
    const el = e.target
    if (el?.isContentEditable || /^(textarea|select)$/i.test(el?.tagName ?? '') || (el?.tagName === 'INPUT' && !/^(checkbox|range)$/.test(el.type))) return
    const layer = viewer.marks()
    const onView = el === $('#d-viewer') && markTool === 'brush'
    const ctrl = e.ctrlKey || e.metaKey
    const step = MARK_ARROWS[e.key]
    if (ctrl && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') layer.undo()
    else if (ctrl && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y') layer.redo()
    else if (!ctrl && (e.key === '[' || e.key === ']')) {
      $('#mk-size').value = String(Number($('#mk-size').value) + (e.key === ']' ? 4 : -4))
      showMarkSize()
    } else if (onView && step && !ctrl && !e.altKey) layer.nudgeAim(...step.map((d) => d * (e.shiftKey ? 40 : 8)))
    else if (onView && (e.key === ' ' || e.key === 'Enter')) layer.dab(ctrl)
    else return
    e.preventDefault()
    e.stopPropagation()
  },
  true,
)
