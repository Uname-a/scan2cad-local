// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The UI: drop scans, follow jobs live (server-sent events), get the files.
//
// Two levels of detail (setLevel): Simple, the default, shows the part, a
// sentence on how well it matches the scan, its files and asking for a
// change; Engineer adds every tool. Elements marked .eng are the engineer's
// (style.css hides them in Simple); nothing is taken away, only folded.

import { FRONTIER, frontierOf, frontierFirst } from './frontier.js'
import { POINTS, measure } from './measure.js'
import { keyAction, MOUSE_STYLES, styleName } from './navstyles.js'
import { MAX_MARKED_SHARE, packBits, toBase64, unpackPoints } from './marks.js'
import { t, tn, mark, language, loadLanguage, translatePage, pickLanguage, LANGUAGES } from './i18n.js'
import { ask, notify, fail, menu } from './ui.js'
import { SHORTCUTS, shortcutOf, stepTo } from './keys.js'
import { initChoices, refreshCost, renderPresets, nextDetails, resetDetails, renderJob as renderRunChoices, fillSettings as fillChoices, settingsPatch } from './choices.js'
import { initCalibration, renderCalibrations } from './calibration.js'
import { initSettingsFile } from './settingsio.js'
import { initPrinters, loadPrinters, offerPrint } from './printers.js'
import { initVersions, renderVersions } from './versions.js'
import { initLive, liveChanged, liveEnded, liveShown, liveState } from './live.js'
import { initSketcher, openSketch } from './sketcher.js'
import { dimensionStep } from './sketchmath.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const desktop = Boolean(window.scan2cad?.desktop)

// The page in the language chosen in Settings, else this computer's (i18n.js),
// before anything is written into it; and at the level of detail chosen.
{
  let ui = {}
  try {
    ui = (await (await fetch('/api/state')).json()).settings?.ui ?? {}
  } catch {
    /* this computer's language, Simple */
  }
  await loadLanguage(pickLanguage(ui.language ?? 'auto', navigator.languages))
  translatePage()
  document.body.dataset.level = ui.level === 'engineer' ? 'engineer' : 'simple'
}

// ------------------------------------------------------------------ level of detail

const level = () => document.body.dataset.level
/** Simple or Engineer: shown at once, and kept in the settings unless save is false. */
async function setLevel(next, { save = true } = {}) {
  document.body.dataset.level = next
  for (const b of document.querySelectorAll('.level button')) b.setAttribute('aria-pressed', String(b.dataset.level === next))
  // A tool or a tab of the engineer's, open when going to Simple: closed.
  syncTools()
  syncTabs()
  // The badges and lines that say things differently at each level.
  if (state) renderJobs()
  if (detail) renderDetailHead()
  // The model's working notes: open for an engineer, folded in Simple (showAssumptions).
  $('#a-more').open = next === 'engineer'
  if (document.querySelector('.tabs button.on')?.matches('.eng') && next === 'simple') setTab('model')
  if (!save) return
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { level: next } }) })
    if (state) state.settings.ui = { ...state.settings.ui, level: next }
  } catch (err) {
    fail(err)
  }
}
for (const b of document.querySelectorAll('.level button')) b.onclick = () => setLevel(b.dataset.level)
// "More tools", "More options", "Show advanced settings": Engineer.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-show-engineer]')) setLevel('engineer')
})

// The 3D view, made on first use: loaded on its own, so a machine without
// WebGL still gets the rest of the page.
let viewer = null
let scanTouched = false
/** A signed length as shown: "+0.34 mm", "−1.2 mm", "0.00 mm" (the sign of the rounded value). */
const mmText = (v) => {
  const s = Math.abs(v).toFixed(Math.abs(v) < 1 ? 2 : 1)
  return `${Number(s) === 0 ? '' : v > 0 ? '+' : '−'}${s} mm`
}

// ------------------------------------------------------------------ the 3D view's tools
// One row of tool buttons over the view; the open tool's controls in a strip
// under it, one at a time. A tool is offered when it applies to the job shown
// (setAvail); the engineer's are .eng, hidden in Simple.

const toolAvail = { measure: true, deviation: false, axes: false, hints: false, prepare: false, regions: false }
let openTool = ''
const measuring = () => openTool === 'measure'

function setAvail(tool, on) {
  toolAvail[tool] = on
  syncTools()
}
/** One of the engineer's tools opened in Simple from "More tools": shown there until closed, the level left as it is. */
let borrowed = ''
function toolShown(tool) {
  const b = document.querySelector(`[data-tool="${tool}"]`)
  return toolAvail[tool] && !(level() === 'simple' && b?.classList.contains('eng') && borrowed !== tool)
}
function syncTools() {
  if (openTool && !toolShown(openTool)) closeTool()
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.hidden = !toolAvail[b.dataset.tool]
    b.setAttribute('aria-pressed', String(openTool === b.dataset.tool))
    b.classList.toggle('borrowed', borrowed === b.dataset.tool)
  }
  // "More tools" offers the tools that apply to the part shown.
  for (const b of document.querySelectorAll('[data-borrow]')) b.hidden = !toolAvail[b.dataset.borrow]
  for (const p of document.querySelectorAll('[data-tool-panel]')) p.hidden = openTool !== p.dataset.toolPanel
}
function openToolNamed(tool) {
  if (openTool === tool) return
  closeTool()
  openTool = tool
  syncTools()
  if (tool === 'measure') {
    showMeasures()
    showCalipers(detail?.job)
  }
  if (tool === 'regions') showRegions().catch((err) => ($('#r-note').textContent = err.message))
}
/** Close the open tool: a measurement under way dropped, a hint being placed stopped. */
function closeTool() {
  const was = openTool
  openTool = ''
  if (borrowed === was) borrowed = ''
  for (const b of document.querySelectorAll('[data-tool].borrowed')) b.classList.remove('borrowed')
  if (was === 'measure') {
    pendingPts = []
    caliperOf = null
    $('#m-cal').hidden = true
    showMeasures()
  }
  if (was === 'hints') setPlacing(false)
  if (was === 'regions') viewer?.setRegionColours(null)
  if (was === 'prepare') putMarksAway()
  for (const p of document.querySelectorAll('[data-tool-panel]')) p.hidden = true
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', 'false')
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => (openTool === b.dataset.tool ? closeTool() : openToolNamed(b.dataset.tool))
/** Simple: an engineer's tool opened on its own from "More tools", its button shown beside Measure until it is closed. */
function borrowTool(tool) {
  closeTool()
  borrowed = tool
  openToolNamed(tool)
}
for (const b of document.querySelectorAll('[data-borrow]')) b.onclick = () => borrowTool(b.dataset.borrow)

/** The deviation's legend, shares and controls, as the viewer has them now. */
function showDeviation(d) {
  setAvail('deviation', Boolean(d))
  $('#v-legend').hidden = !d || !d.on
  if (!d) {
    $('#v-dev-stats').textContent = ''
    $('#v-pick').textContent = ''
    return
  }
  $('#v-dev-on').checked = d.on
  if (document.activeElement !== $('#v-dev-t')) $('#v-dev-t').value = String(+d.T.toFixed(3))
  if (document.activeElement !== $('#v-dev-r')) $('#v-dev-r').value = String(+d.R.toFixed(3))
  import('./deviation.js').then(({ legendGradient }) => {
    $('#v-legend-bar').style.background = legendGradient(d.T, d.R)
  })
  const at = (v) => `${(((v + d.R) / (2 * d.R)) * 100).toFixed(2)}%`
  $('#v-legend-ticks').innerHTML = [-d.R, -d.T, d.T, d.R].map((v) => `<span style="left:${at(v)}">${mmText(v)}</span>`).join('')
  const parts = []
  const pct = (v) => `${v.toFixed(1)} %`
  // Numbers only into the HTML (the deviation's settings come from the page's fields).
  if (d.part) parts.push(t('Part: <b>{within}</b> of its surface within ±{T} mm of the scan; {unread} has no scan near it (grey; amber with Inferred on) — inferred or not scanned.', { within: pct(Number(d.part.within)), T: Number(d.T), unread: pct(Number(d.part.unread)) }))
  if (d.scan) parts.push(t('Scan: <b>{within}</b> of its points within ±{T} mm of the part.', { within: pct(Number(d.scan.within)), T: Number(d.T) }))
  $('#v-dev-stats').innerHTML = parts.join(' ')
}

// The axes choice under the 3D view: up and the long side as seen on screen,
// previewed by turning the view; applied by building the job with them. A job
// waiting at its axes check opens this tool, at either level.
let axesKey = null
async function showAxes(job) {
  const { DIRS, LABEL, rows, isIdentity, sides } = await import('./axes.js')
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

// ---- Hints on the scan (server hints.js): placed with a click in the 3D
// view, used by the next run — the AI model takes them as facts, and the
// areas to ignore are cut out of the scan first.
let placing = false
let previewing = false

function hintWords(h) {
  const at = h.point.map((v) => v.toFixed(1)).join(', ')
  const note = h.text ? `: ${h.text}` : ''
  if (h.kind === 'feature') return t('“{text}” at ({at})', { text: h.text, at })
  if (h.kind === 'ignore') return t('Ignore within {r} mm of ({at})', { r: h.radius, at }) + note
  return (h.axis ? t('Symmetric about the plane through ({at}), square to {axis}', { at, axis: h.axis.toUpperCase() }) : t('Symmetric about the plane through ({at})', { at })) + note
}

function setPlacing(on) {
  placing = on
  $('#d-viewer').classList.toggle('placing', on || measuring() || askPointing)
  $('#h-place').textContent = on ? t('Click the scan… (Esc to stop)') : t('Place on the scan')
}

// "Ask for a change" → Point at the part: a click on the part writes where it is into the request, in the
// part's own axes, so a change can be said of "this edge" or "the hole here" (the AI model reads the point).
// The same click picks where a feature added by hand goes (Features → Add a feature): pointing is 'ask', 'add' or ''.
let pointing = ''
let askPointing = false
function setAskPointing(on, what = 'ask') {
  pointing = on ? what : ''
  askPointing = on
  if (on && placing) setPlacing(false)
  $('#d-viewer').classList.toggle('placing', on || placing || measuring())
  $('#t-ask-point').textContent = pointing === 'ask' ? t('Click the part… (Esc to stop)') : t('Point at the part')
  $('#t-ask-point').setAttribute('aria-pressed', String(pointing === 'ask'))
  $('#ta-pick').textContent = pointing === 'add' ? t('Click the part… (Esc to stop)') : t('Pick on the part')
}
/** Features → Add a feature: the kind's size field, the depth for a hole, and the point picked. */
let addAt = null
function showAddFeature() {
  const kind = $('#ta-kind').value
  $('#ta-size-label').textContent = kind === 'fillet' ? t('Radius') : kind === 'chamfer' ? t('Distance') : t('Diameter')
  $('#ta-depth-wrap').hidden = kind !== 'hole'
  $('#ta-at').textContent = addAt ? t('At ({at}) mm', { at: addAt.map((v) => v.toFixed(1)).join(', ') }) : kind === 'hole' ? t('Pick the flat face to drill into, where the hole goes.') : t('Pick the edge to round or chamfer.')
  $('#ta-go').disabled = !addAt || !(Number($('#ta-size').value) > 0) || Boolean(tree?.busy)
}
$('#ta-kind').onchange = showAddFeature
$('#ta-size').oninput = showAddFeature
$('#ta-pick').onclick = () => {
  setAskPointing(pointing !== 'add', 'add')
  if (pointing === 'add') $('#d-viewer-wrap').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
$('#ta-go').onclick = async () => {
  const kind = $('#ta-kind').value
  const depth = $('#ta-depth').value.trim()
  await sendTree({ edits: [{ type: 'add', kind, at: addAt, size: Number($('#ta-size').value), ...(kind === 'hole' && depth ? { depth: Number(depth) } : {}) }] })
  addAt = null
  showAddFeature()
}
function writePoint(point) {
  const box = $('#t-ask')
  const at = t('at ({at}) mm', { at: point.map((v) => v.toFixed(1)).join(', ') })
  const i = box.selectionStart ?? box.value.length
  const before = box.value.slice(0, i)
  const after = box.value.slice(box.selectionEnd ?? i)
  const text = `${before && !/\s$/.test(before) ? ' ' : ''}${at}${after && !/^\s/.test(after) ? ' ' : ''}`
  box.value = before + text + after
  const end = before.length + text.length
  box.focus()
  box.setSelectionRange(end, end)
}
$('#t-ask-point').onclick = () => {
  setAskPointing(!askPointing)
  if (askPointing) $('#d-viewer-wrap').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

function showHintFields() {
  const kind = $('#h-kind').value
  $('#h-radius-wrap').hidden = kind !== 'ignore'
  $('#h-axis-wrap').hidden = kind !== 'symmetric'
  $('#h-text').placeholder = kind === 'feature' ? t('a Ø8 bore, through') : kind === 'ignore' ? t('what it is (optional): putty, a clamp') : t('a note (optional)')
}

function showHints(job) {
  const busy = job.status === 'running' || job.status === 'queued'
  const can = job.canHint && !busy && $('#d-viewer-wrap').hidden === false
  setAvail('hints', Boolean(can))
  if (!can) setPlacing(false)
  const list = job.hints ?? []
  viewer?.setHints(can ? list : [])
  $('#h-list').hidden = !can || !list.length
  $('#h-list').innerHTML = list.map((h) => `<li class="k-${esc(h.kind)}">${esc(hintWords(h))}<button type="button" class="ghost" data-hint="${esc(h.id)}" aria-label="${esc(t('Remove this hint'))}">×</button></li>`).join('')
  const waiting = job.status === 'waiting'
  $('#h-run').hidden = waiting || !job.hintsChanged
  $('#h-note').textContent = waiting
    ? t('Mark what the scan cannot say, then model: the hints go with it.')
    : job.hintsChanged
      ? t('Changed since this part was built: run again to use them.')
      : list.length
        ? t('Used by the last run.')
        : t('Mark what the scan cannot say: the next run uses it.')
}

async function placeHint(job, point) {
  const kind = $('#h-kind').value
  if (kind === 'symmetric' && previewing) throw new Error(t('The view shows other axes: model with them, or set them back, before placing a symmetry plane.'))
  const body = { kind, text: $('#h-text').value.trim(), point }
  if (kind === 'ignore') body.radius = Number($('#h-radius').value)
  if (kind === 'symmetric') body.axis = $('#h-axis').value
  const j = await api(`/api/jobs/${job.id}/hints`, { method: 'POST', body: JSON.stringify(body) })
  $('#h-text').value = ''
  detail.job = j
  showHints(j)
}

$('#h-kind').onchange = showHintFields
$('#next-broken').onchange = () => ($('#next-clearance-wrap').hidden = $('#next-broken').value !== 'piece')
$('#h-place').onclick = () => {
  if (!placing && $('#h-kind').value === 'feature' && !$('#h-text').value.trim()) {
    $('#h-note').textContent = t('Say what the feature is first: “a Ø8 bore, through”, say.')
    $('#h-text').focus()
    return
  }
  setPlacing(!placing)
}
// Esc: a hint being placed stopped, else a measurement under way started again, else the open tool closed.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
  if (askPointing) setAskPointing(false)
  else if (placing) setPlacing(false)
  else if (markTool) setMarkTool('')
  else if (pendingPts.length) {
    pendingPts = []
    showMeasures()
  } else if (openTool && !(openTool === 'axes' && detail?.job?.status === 'waiting')) closeTool()
})

// ---- Prepare the scan (server prepare.js): a box to keep, smoothing, holes
// to fill — set while a job waits for its axes (or on a finished part), and
// shown at once by running to that wait again.
const BOX_FIELDS = ['pp-x0', 'pp-y0', 'pp-z0', 'pp-x1', 'pp-y1', 'pp-z1']
let prepareJob = null

function boxFromFields() {
  const v = BOX_FIELDS.map((id) => Number($(`#${id}`).value))
  return v.every(Number.isFinite) ? { min: v.slice(0, 3), max: v.slice(3) } : null
}

function showPrepare(job) {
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

// ---- What is not the part, brushed away (ROADMAP B4; marks.js, marklayer.js, server marks.js): the scan's points
// marked with a brush or a lasso, sent with "Apply and show" and left out of the run. The marks stay in the view,
// as made, while the same run's part is shown; applied, they are kept with the job.
let markTool = ''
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
const tooMuchMarked = () => markChanged && (marksNow()?.share ?? 0) > MAX_MARKED_SHARE

function showMarks() {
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
  const pct = s ? (s.count && s.share < 0.001 ? '< 0.1' : (100 * s.share).toFixed(1)) : ''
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
  const text = `${(2 * r).toFixed(2 * r < 10 ? 1 : 0)} mm`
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

async function setMarkTool(name) {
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
  } else for (const a of ['tabindex', 'role', 'aria-label']) view.removeAttribute(a)
  showMarks()
}

/** Prepare closed: the marks kept as they are, the part and the scan shown again. */
function putMarksAway() {
  if (!markOf && !markTool) return
  setMarkTool('')
  viewer?.setMarking(false)
}
/** Another part or another run of it: its own points, its own marks. */
function forgetMarks() {
  if (!markOf) return
  markOf = null
  markScan = null
  markChanged = false
  setMarkTool('')
  viewer?.marks().drop()
}

/** The marks as the service takes them: nothing when they are as they were, null for none. */
function marksToSend() {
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
// The brush's keys, before the view's own: on the view itself the arrows aim and Space paints; [ ] and Ctrl + Z anywhere but a field.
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

// ---- The scan's faces (server regions.js, public regions.js; ROADMAP A1): the points coloured by the face each lies on,
// flat and round, as the run read them, with the faces listed beside the view.
const FACING = ['X', 'Y', 'Z']
function faceWords(f) {
  const axis = (v) => {
    const i = v.findIndex((x) => Math.abs(Math.abs(x) - 1) < 0.01)
    return i >= 0 ? `${v[i] < 0 ? '−' : '+'}${FACING[i]}` : `[${v.map((x) => x.toFixed(2)).join(', ')}]`
  }
  if (f.kind === 'plane') return t('Flat face, {area} mm², facing {dir}', { area: Math.round(f.area), dir: axis(f.normal) })
  const along = axis(f.axis).replace(/^[+−]/, '')
  return f.side === 'bore' ? t('Bore Ø{d} along {dir}', { d: (2 * f.radius).toFixed(2), dir: along }) : t('Boss Ø{d} along {dir}', { d: (2 * f.radius).toFixed(2), dir: along })
}
async function showRegions() {
  const job = detail?.job
  if (!job) return
  const note = $('#r-note')
  const { regionList, regionLabels, labelCounts, NONE } = await import('./regions.js')
  let r
  try {
    r = await api(`/api/jobs/${job.id}/regions`)
  } catch {
    $('#r-list').innerHTML = ''
    note.textContent = t('No faces were read for this part: it was built before this version. Run it again to see them.')
    return
  }
  if (openTool !== 'regions' || detail?.job?.id !== job.id) return
  // The faces are painted on the scan's points: shown, if they were hidden.
  if (!$('#v-scan').checked) {
    $('#v-scan').checked = true
    $('#v-scan').onchange()
  }
  const xyz = viewer?.scanPositions()
  const list = regionList(r)
  if (!xyz || !list.length) {
    note.textContent = !list.length ? t('No flat or round faces were found on this scan: it is freeform.') : t('The scan’s points are not shown for this part.')
    $('#r-list').innerHTML = ''
    return
  }
  const labels = regionLabels(xyz, list)
  const rgb = new Float32Array(labels.length * 3)
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const colours = list.map((f) => hex(f.colour))
  const grey = hex(NONE)
  labels.forEach((l, i) => rgb.set(l < 0 ? grey : colours[l], 3 * i))
  viewer.setRegionColours(rgb)
  const { counts, sharePct } = labelCounts(labels, list.length)
  note.textContent = t("{pct} % of the scan's points lie on one of these faces; grey on none (rounds, freeform, edges and scatter).", { pct: sharePct })
  $('#r-list').innerHTML = list
    .map((f, i) => (counts[i] ? `<li><span class="sw" style="background:${f.colour}"></span>${esc(faceWords(f))}</li>` : ''))
    .join('')
}

// ---- Measuring in the 3D view (measure.js): distance, angle, radius and Ø,
// clicked on the part or the scan while the Measure tool is open; kept while
// the job is shown.
let measures = []
let pendingPts = []
const MEASURE_WORDS = { distance: mark('Distance'), angle: mark('Angle'), circle: mark('Circle') }

function showMeasures(note) {
  viewer?.setMeasures(measures, pendingPts)
  const kind = measuring() ? $('#m-kind').value : ''
  $('#d-viewer').classList.toggle('placing', Boolean(kind) || placing)
  $('#m-list').hidden = !measures.length
  $('#m-list').innerHTML = measures.map((m, i) => `<li>${esc(t(MEASURE_WORDS[m.kind]))}: <b>${esc(m.text)}</b> <span class="dim">${esc(m.detail)}</span><button type="button" class="ghost" data-measure="${i}" aria-label="${esc(t('Remove this measurement'))}">×</button></li>`).join('')
  const left = kind ? POINTS[kind] - pendingPts.length : 0
  $('#m-note').textContent =
    note ??
    (kind
      ? pendingPts.length
        ? tn(left, 'Click {n} more point on the part or the scan (Esc starts again).', 'Click {n} more points on the part or the scan (Esc starts again).')
        : tn(left, 'Click {n} more point on the part or the scan.', 'Click {n} more points on the part or the scan.')
      : t("On the part or on the scan's points, in the part's axes."))
}

function addMeasurePoint(point) {
  const kind = $('#m-kind').value
  pendingPts.push(point)
  if (pendingPts.length < POINTS[kind]) return showMeasures()
  const m = measure(kind, pendingPts)
  pendingPts = []
  if (m) measures.push(m)
  showMeasures(m ? undefined : t('Those points lie in a line (or two are the same): pick three apart.'))
  if (m) offerCaliper(m)
}

// ---- The scan scaled from calipers (server caliper.js): a distance or a rim's Ø just measured, held
// against what the calipers read on the real part. The next run scales the scan to it before anything
// is measured, so a scanner that reads a little long (or a photo scan with no size) comes out true.
let caliperOf = null
const CAL_WORDS = { distance: mark('Between two points'), x: mark('Across X'), y: mark('Across Y'), z: mark('Across Z'), diameter: mark('Diameter') }

/** The ends of a measurement as a caliper reading takes them: a distance's two points, a circle's diameter across its first point. */
function caliperEnds(m) {
  if (m.kind === 'distance') return { a: m.pts[0], b: m.pts[1] }
  if (m.kind !== 'circle') return null
  const { centre, r } = m.circle
  const u = m.pts[0].map((v, i) => v - centre[i])
  const n = Math.hypot(...u) || 1
  return { a: centre.map((c, i) => c + (r * u[i]) / n), b: centre.map((c, i) => c - (r * u[i]) / n) }
}

function offerCaliper(m) {
  const job = detail?.job
  const ends = job?.canHint ? caliperEnds(m) : null
  caliperOf = ends ? { ...ends, kind: m.kind, value: m.value } : null
  $('#m-cal').hidden = !caliperOf
  if (!caliperOf) return
  $('#m-cal-what').hidden = m.kind === 'circle'
  if (m.kind === 'distance') {
    // Calipers read across two faces, square to them: an axis the points lie almost along is taken as meant.
    const d = m.pts[1].map((v, i) => Math.abs(v - m.pts[0][i]))
    const i = d.indexOf(Math.max(...d))
    $('#m-cal-what').value = d[i] >= 0.97 * m.value ? 'xyz'[i] : 'distance'
  }
  $('#m-cal-true').value = ''
  $('#m-cal-true').placeholder = m.value.toFixed(2)
}

function showCalipers(job) {
  const list = job?.calipers ?? []
  const can = Boolean(job?.canHint) && !['running', 'queued'].includes(job?.status)
  if (!can) $('#m-cal').hidden = true
  $('#m-cal-list').hidden = !list.length
  $('#m-cal-list').innerHTML = list
    .map((c) => `<li>${esc(t(CAL_WORDS[c.what] ?? CAL_WORDS.distance))}: ${esc(t('{scan} mm on the scan, calipers {true} mm', { scan: c.measured.toFixed(2), true: c.true }))}<button type="button" class="ghost" data-caliper="${esc(c.id)}" aria-label="${esc(t('Remove this caliper reading'))}">×</button></li>`)
    .join('')
  $('#m-cal-run').hidden = !can || !job.calipersChanged
  const s = job?.result?.scaled
  if (can && measuring() && !pendingPts.length && $('#m-cal').hidden) {
    $('#m-note').textContent = job.calipersChanged
      ? t('Changed since this part was built: build again to use the readings.')
      : s
        ? t('This part was scaled ×{k} from the calipers.', { k: Number(s.factor).toFixed(5) })
        : t('Measure a length on the scan, then type what calipers read on the real part: the scan is scaled to it.')
  }
}

$('#m-cal-go').onclick = async () => {
  if (!caliperOf || !detail) return
  const reading = Number($('#m-cal-true').value)
  if (!(reading > 0)) {
    $('#m-cal-true').focus()
    return
  }
  const what = caliperOf.kind === 'circle' ? 'diameter' : $('#m-cal-what').value
  try {
    const j = await api(`/api/jobs/${detail.job.id}/calipers`, { method: 'POST', body: JSON.stringify({ a: caliperOf.a, b: caliperOf.b, true: reading, what }) })
    detail.job = j
    caliperOf = null
    $('#m-cal').hidden = true
    showCalipers(j)
    $('#m-note').textContent = t('Kept: the next build scales the scan to it. Add another length for a better average, or build again now.')
  } catch (err) {
    $('#m-note').textContent = err.message
  }
}
$('#m-cal-list').onclick = async (e) => {
  const id = e.target.closest('button[data-caliper]')?.dataset.caliper
  if (!id || !detail) return
  try {
    const j = await api(`/api/jobs/${detail.job.id}/calipers/${id}`, { method: 'DELETE' })
    detail.job = j
    showCalipers(j)
  } catch (err) {
    fail(err)
  }
}
$('#m-cal-run').onclick = () =>
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)

$('#m-kind').onchange = () => {
  pendingPts = []
  if (placing) setPlacing(false)
  showMeasures()
}
$('#m-clear').onclick = () => {
  measures = []
  pendingPts = []
  showMeasures()
}
$('#m-list').onclick = (e) => {
  const i = e.target.closest('button[data-measure]')?.dataset.measure
  if (i === undefined) return
  measures.splice(Number(i), 1)
  showMeasures()
}
$('#h-list').onclick = async (e) => {
  const id = e.target.closest('button[data-hint]')?.dataset.hint
  if (!id || !detail) return
  try {
    const j = await api(`/api/jobs/${detail.job.id}/hints/${id}`, { method: 'DELETE' })
    detail.job = j
    showHints(j)
  } catch (err) {
    fail(err)
  }
}
$('#h-run').onclick = () =>
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)

// ---- What the model assumed (agent finish): the regions it inferred, shown
// amber in the 3D view and numbered where it said they are; the choices that
// could fairly go the other way, each switched with one click (the change is
// made by the AI model, as an instruction is); and its other decisions.
const pointOk = (at) => Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)

function syncInferred(result) {
  const on = $('#v-inferred').checked
  viewer?.setInferred(on, result?.agent?.finish?.inferred ?? [])
  if (on) $('#v-note').textContent = t('Amber: the part where no scan is near — inferred by the model, or not scanned. The numbers are the regions the model named, listed under the view.')
}

/** Each choice's state from the part's changes: switched (to the other reading) or as built. */
function choiceStates(result) {
  const states = new Map()
  for (const e of result?.edits ?? []) if (e.choice) states.set(e.choice.index, !e.choice.back)
  return states
}

function showAssumptions(job, result) {
  const f = result?.agent?.finish
  const inferred = f?.inferred ?? []
  const choices = f?.choices ?? []
  const other = f?.assumptions ?? []
  const box = $('#d-assume')
  box.hidden = !f || (!inferred.length && !choices.length && !other.length)
  $('#v-inferred-wrap').hidden = !inferred.length && !result?.deviationMap?.reference
  if (box.hidden) return
  $('#a-error').hidden = true
  $('#a-inferred').innerHTML = inferred
    .map((r) => `<li><b>${esc(r.region)}</b> — ${esc(r.evidence)}${pointOk(r.at) ? '' : ` <span class="dim">${esc(t('(no place given)'))}</span>`}</li>`)
    .join('')
  const states = choiceStates(result)
  const idle = FINISHED.includes(job.status)
  $('#a-choices').innerHTML = choices
    .map((c, i) => {
      const switched = states.get(i) === true
      return `<li class="${switched ? 'switched' : ''}"><span class="what">${
        switched
          ? `<span>${t('Switched to: <b>{other}</b>', { other: esc(c.other) })}</span><span class="dim small">${esc(t('Built first: {built}', { built: c.built }))}</span>`
          : `<span>${t('Built: <b>{built}</b>', { built: esc(c.built) })}</span><span class="dim small">${esc(t('Or: {other}', { other: c.other }))}</span>`
      }</span><button type="button" data-choice="${i}" data-back="${switched}" data-other="${esc(c.other)}" ${idle ? '' : 'disabled'}>${esc(switched ? t('Switch back') : t('Make it: {other}', { other: c.other }))}</button></li>`
    })
    .join('')
  // Its working notes folded (PLAN UX-5): the regions it inferred and the choices come first; an engineer sees them open.
  $('#a-other').innerHTML = other.map((a) => `<li>${esc(a)}</li>`).join('')
  $('#a-more').hidden = !other.length
  $('#a-more').open = level() === 'engineer'
  $('#a-more-sum').textContent = tn(other.length, 'One other decision', '{n} other decisions')
  $('#a-note').textContent = choices.length
    ? t('A switch asks the AI model to rebuild the part that way, as "Ask for a change" does (usually a few cents and a minute or two). Back to the part as built, under Ask for a change, undoes every change.')
    : inferred.length && level() === 'engineer'
      ? t('Tick Inferred in the 3D view to see where.')
      : ''
}

$('#a-choices').onclick = async (e) => {
  const b = e.target.closest('button[data-choice]')
  if (!b || !detail) return
  const back = b.dataset.back === 'true'
  if (!(await ask(back ? t('Ask the AI model to change it back to how it was built first?') : t('Ask the AI model to rebuild the part with this: {other}?', { other: b.dataset.other })))) return
  try {
    await api(`/api/jobs/${detail.job.id}/model`, { method: 'POST', body: JSON.stringify({ choice: Number(b.dataset.choice), back }) })
    select(detail.job.id)
  } catch (err) {
    $('#a-error').textContent = err.message
    $('#a-error').hidden = false
  }
}
$('#v-inferred').onchange = () => syncInferred(detail?.result)

/** The 4×4 (row-major) taking the scanner's coordinates (mm) to the run's axes: p = R·q + t. */
const toRunMatrix = (f) => [f.rotation[0], f.rotation[1], f.rotation[2], f.translation[0], f.rotation[3], f.rotation[4], f.rotation[5], f.translation[1], f.rotation[6], f.rotation[7], f.rotation[8], f.translation[2], 0, 0, 0, 1]

/** The part's sections over the scan (sections.js): a plane and a level chosen, its picture and its DXF. */
function showSections(job, result) {
  const list = result?.sections ?? []
  tabAvail.sections = list.length > 0
  if (!list.length) return
  const draw = () => {
    const plane = $('#s-plane').value
    const lvl = $('#s-level').value
    const has = list.some((s) => s.plane === plane && String(s.level) === lvl)
    $('#s-img').hidden = !has
    if (has) $('#s-img').src = `/api/jobs/${job.id}/sections/${plane}/${lvl}.svg?t=${encodeURIComponent(job.finished ?? '')}`
    $('#s-dxf').href = `/api/jobs/${job.id}/sections/${plane}/${lvl}.dxf`
  }
  $('#s-plane').onchange = draw
  $('#s-level').onchange = draw
  draw()
}

// The 3D view's mouse and keys as a CAD program has them (navstyles.js),
// chosen in Settings, 3D view: Fusion unless chosen.
const mouseStyle = () => styleName(state?.settings?.ui?.mouseStyle)
function applyMouseStyle() {
  const name = mouseStyle()
  viewer?.setMouseStyle(name)
  $('#v-mouse').textContent = t('Mouse: {style}', { style: MOUSE_STYLES[name].label })
}
$('#v-mouse').onclick = () => openSettings('view')

// The view keys, over the whole page unless something is being typed or a
// dialog is open, as the chosen style's program has them (navstyles.js
// keyAction). FreeCAD's V then F: the V waits a second and a half for the F.
let keyChord = { key: '', at: 0 }
document.addEventListener('keydown', (e) => {
  if (!viewer || $('#d-viewer-wrap').hidden || document.querySelector('dialog[open]')) return
  const tgt = e.target
  // Typing, or moving within a tab list or a menu (their arrow keys are theirs).
  if (tgt && (tgt.isContentEditable || /^(input|textarea|select)$/i.test(tgt.tagName) || tgt.closest?.('[role="tablist"], .menu, .jobs'))) return
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
  const chord = performance.now() - keyChord.at < 1500 ? keyChord.key : ''
  const act = keyAction(mouseStyle(), e, chord)
  keyChord = act?.chord ? { key: act.chord, at: performance.now() } : { key: '', at: 0 }
  if (!act) return
  e.preventDefault()
  if (act.chord) return
  if (act.view) viewer.view(act.view)
  else if (act.fit) viewer.fit()
  else viewer.nudge(act)
})

async function ensureViewer() {
  if (viewer) return viewer
  const { createViewer } = await import('./viewer.js')
  viewer = createViewer($('#d-viewer'))
  const sync = () => viewer.setVisible({ model: $('#v-model').checked, scan: $('#v-scan').checked })
  $('#v-model').onchange = sync
  $('#v-scan').onchange = () => {
    scanTouched = true
    sync()
  }
  $('#v-fit').onclick = () => viewer.fit()
  // The mouse as the CAD program the person knows, chosen in Settings (applyMouseStyle).
  applyMouseStyle()
  const recolour = () => showDeviation(viewer.setDeviation({ on: $('#v-dev-on').checked, T: Number($('#v-dev-t').value), R: Number($('#v-dev-r').value) }))
  $('#v-dev-on').onchange = recolour
  $('#v-dev-t').onchange = recolour
  $('#v-dev-r').onchange = recolour
  viewer.onPick(({ point, d }) => {
    if (askPointing) {
      const was = pointing
      setAskPointing(false)
      if (was === 'add') {
        addAt = point
        return showAddFeature()
      }
      return writePoint(point)
    }
    if (!placing && measuring()) return addMeasurePoint(point)
    if (placing && detail) {
      setPlacing(false)
      placeHint(detail.job, point).catch((e) => ($('#h-note').textContent = e.message))
      return
    }
    if (d === undefined) return
    $('#v-pick').textContent = Number.isNaN(d)
      ? t('At the point clicked: no scan near it — this surface was inferred or not scanned.')
      : Math.abs(d) <= viewer.deviation().T
        ? t('At the point clicked: {d} — within tolerance.', { d: mmText(d) })
        : d > 0
          ? t('At the point clicked: {d} — the scan stands outside the part (the part is too small here).', { d: mmText(d) })
          : t('At the point clicked: {d} — the scan lies inside the part (the part is too big here).', { d: mmText(d) })
  })
  // A graphics driver reset takes the view's context: said over it, with a way to start it again.
  viewer.canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    $('#v-lost').hidden = false
  })
  return viewer
}

/** Start the 3D view again after its graphics context was lost: a new one, showing the job as it was. */
$('#v-restart').onclick = () => {
  forgetMarks()
  viewer?.dispose()
  viewer = null
  $('#v-lost').hidden = true
  if (detail) showViewer(detail.job, detail.files, detail.result)
}

/** A part's name as a file name: its extension off, anything but letters, digits, dots and dashes one underscore. */
const fileBase = (name) => name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'part'

// A picture of the view as it is, on the view's own background, saved as a PNG.
$('#v-shot').onclick = () => {
  if (!viewer || !detail) return
  const shot = viewer.snapshot()
  const out = document.createElement('canvas')
  out.width = shot.width
  out.height = shot.height
  const g = out.getContext('2d')
  g.fillStyle = getComputedStyle($('#d-viewer')).backgroundColor
  g.fillRect(0, 0, out.width, out.height)
  g.drawImage(shot, 0, 0)
  out.toBlob((blob) => {
    if (!blob) return fail(new Error(t('The picture could not be made.')))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${fileBase(detail.job.name)}_view.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }, 'image/png')
}

// The view's background: as the app (light or dark with the system), light, or dark; kept in this window.
const VIEW_BGS = ['', 'light', 'dark']
const VIEW_BG_WORDS = { '': mark('Background: as the app'), light: mark('Background: light'), dark: mark('Background: dark') }
let viewBg = ''
try {
  viewBg = VIEW_BGS.includes(localStorage.getItem('viewBg')) ? localStorage.getItem('viewBg') : ''
} catch {
  /* as the app */
}
function applyViewBg() {
  $('#d-viewer').classList.toggle('bg-light', viewBg === 'light')
  $('#d-viewer').classList.toggle('bg-dark', viewBg === 'dark')
  $('#v-bg').textContent = t(VIEW_BG_WORDS[viewBg])
}
$('#v-bg').onclick = () => {
  viewBg = VIEW_BGS[(VIEW_BGS.indexOf(viewBg) + 1) % VIEW_BGS.length]
  try {
    localStorage.setItem('viewBg', viewBg)
  } catch {
    /* for this window only */
  }
  applyViewBg()
}
applyViewBg()

/** The stages of a full run from aligning on: the scan's points are written by then, to show while it models. */
const AFTER_ALIGN = ['model', 'review', 'export', 'verify', 'report']

/**
 * The 3D view as tall as the pane leaves it, so the tab row under it is on screen without scrolling (PLAN UX-2):
 * what sits above the view (banners, the engineer's tiles, an open tool) and under it (the legend, its notes) taken
 * off. Never under 280 px: in a small window the tab row then sticks to the pane's foot (style.css .dtabs).
 */
function fitViewer() {
  const wrap = $('#d-viewer-wrap')
  const box = $('#d-viewer')
  const pane = $('#pane')
  if (wrap.hidden || $('#detail').hidden) return
  const paneBox = pane.getBoundingClientRect()
  const viewBox = box.getBoundingClientRect()
  const top = viewBox.top - paneBox.top + pane.scrollTop
  const under = wrap.getBoundingClientRect().bottom - viewBox.bottom
  const tabs = $('#d-tabs')
  const gap = parseFloat(getComputedStyle($('#detail')).rowGap) || 0
  const tabsH = tabs.hidden ? 0 : tabs.offsetHeight + gap + (parseFloat(getComputedStyle(tabs).marginTop) || 0)
  const h = Math.max(280, Math.floor(pane.clientHeight - top - under - tabsH - (parseFloat(getComputedStyle(pane).paddingBottom) || 0)))
  if (Math.abs(box.offsetHeight - h) > 2) box.style.height = `${h}px`
}
let fitQueued = false
const fitSoon = () => {
  if (fitQueued) return
  fitQueued = true
  requestAnimationFrame(() => {
    fitQueued = false
    fitViewer()
  })
}
// The window resized, a banner or a tool opened, the legend came: fitted again.
new ResizeObserver(fitSoon).observe($('#pane'))
new ResizeObserver(fitSoon).observe($('#detail'))

/**
 * The part's picture and "Loading the part…" over the view while its model loads (PLAN UX-3); a model already
 * shown, or loaded within a moment, shows nothing. Returns the call that takes it away.
 */
function coverWhileLoading(job) {
  const shot = thumbOf(job)
  const timer = setTimeout(() => {
    const s = $('#v-load-shot')
    if (shot) s.style.backgroundImage = `url("${shot}")`
    else s.removeAttribute('style')
    $('#v-loading').hidden = false
  }, 150)
  return () => {
    clearTimeout(timer)
    $('#v-loading').hidden = true
  }
}

async function showViewer(job, files, result) {
  // A replacement piece (a broken part): the whole part shown with its deviation colours, the piece over it in orange.
  const wholeName = result?.broken?.files?.stl
  const pieceFile = wholeName ? files.find((f) => /\.stl$/i.test(f.name) && f.name !== wholeName) : null
  const stl = (wholeName && files.find((f) => f.name === wholeName)) || files.find((f) => /\.stl$/i.test(f.name))
  const wrap = $('#d-viewer-wrap')
  const waiting = job.status === 'waiting'
  const busy = job.status === 'running' || job.status === 'queued'
  const offTools = () => ['axes', 'hints', 'prepare'].forEach((x) => setAvail(x, false))
  // A full run past aligning: the scan as aligned, while the part is modelled.
  if (busy) {
    offTools()
    showDeviation(null)
    if (job.status !== 'running' || !AFTER_ALIGN.includes(job.stage)) {
      wrap.hidden = true
      return
    }
    wrap.hidden = false
    const uncover = coverWhileLoading(job)
    try {
      await ensureViewer()
      const got = await viewer.show(job.id, null, `running-${job.started ?? job.created}`, null, null, null).finally(uncover)
      if (got && !got.scan) wrap.hidden = true
      if (got) {
        $('#v-scan').checked = true
        viewer.setVisible({ model: true, scan: true })
      }
      $('#v-note').textContent = t('The scan, aligned: the part is being modelled on it.')
    } catch {
      wrap.hidden = true
    }
    return
  }
  if (!stl && !waiting) {
    wrap.hidden = true
    offTools()
    showDeviation(null)
    return
  }
  wrap.hidden = false
  const uncover = coverWhileLoading(job)
  try {
    await ensureViewer()
    // Files in the scanner's coordinates: turned back into the run's axes to sit on the scan here.
    const toRun = result?.exportFrame === 'scan' && result?.frame ? toRunMatrix(result.frame) : null
    const got = await viewer.show(job.id, waiting ? null : stl.name, `${stl?.size ?? 'scan'}-${job.finished ?? ''}`, waiting ? null : (result?.deviationMap ?? null), waiting ? null : (pieceFile?.name ?? null), toRun).finally(uncover)
    if (got) viewer.setPreview(null)
    await showAxes(job)
    showHintFields()
    showHints(job)
    showPrepare(job)
    showCalipers(job)
    showTried(job)
    if (!got) return // already shown
    // Another part: its own measurements.
    measures = []
    pendingPts = []
    showMeasures()
    $('#v-pick').textContent = ''
    if (got.deviation && !scanTouched && $('#v-scan').checked) {
      // The colours on the part say where the scan was; its points would hide them.
      $('#v-scan').checked = false
      viewer.setVisible({ model: $('#v-model').checked, scan: false })
    } else if (!got.model && got.scan && !$('#v-scan').checked) {
      // Only the scan to see (a job waiting for its axes): its points shown, whatever the last part left the switch at.
      $('#v-scan').checked = true
      viewer.setVisible({ model: $('#v-model').checked, scan: true })
    }
    showDeviation(got.deviation)
    $('#v-note').textContent = waiting
      ? t('The scan as aligned, before modelling.')
      : got.deviation
        ? t('The part coloured by its distance from the scan. Click the part to read the deviation at a point; show the scan’s points to see them coloured the same way.')
        : got.scan
          ? t('The model (solid) with the scan’s points over it: turn it round to check every side was modelled.')
          : t('The model. The scan’s points are not available for this job.')
    if (pieceFile) $('#v-note').textContent = t('In orange, the replacement piece ({piece}), on the whole part rebuilt ({whole}), which is coloured by its distance from the scan.', { piece: pieceFile.name, whole: wholeName })
    syncInferred(result)
  } catch (err) {
    showDeviation(null)
    $('#v-note').textContent = t('The 3D view could not start here ({error}); the pictures below show the model from every side.', { error: err.message })
  }
}

// ------------------------------------------------------------------ tabs under the view
// Summary · Ask for a change · Features · Sections · Report · Activity: each
// offered when it has something (tabAvail); the one picked is kept while
// another job is shown, and comes back when it has something again.

const tabAvail = { summary: true, ask: false, features: false, sections: false, report: false, activity: true }
let wantTab = 'summary'
try {
  wantTab = localStorage.getItem('detailTab') || 'summary'
} catch {
  /* the summary */
}

function tabShown(b) {
  return tabAvail[b.dataset.dtab] && !(level() === 'simple' && b.classList.contains('eng'))
}
function syncTabs() {
  const buttons = [...document.querySelectorAll('[data-dtab]')]
  for (const b of buttons) b.hidden = !tabAvail[b.dataset.dtab]
  const shown = buttons.filter(tabShown)
  let tab = shown.find((b) => b.dataset.dtab === wantTab)?.dataset.dtab ?? shown[0]?.dataset.dtab ?? null
  // In Simple a run's activity is folded, one click away, unless it was asked for.
  if (level() === 'simple' && tab === 'activity' && wantTab !== 'activity') tab = null
  for (const b of buttons) {
    b.setAttribute('aria-selected', String(b.dataset.dtab === tab))
    b.tabIndex = b.dataset.dtab === (tab ?? shown[0]?.dataset.dtab) ? 0 : -1
  }
  for (const p of document.querySelectorAll('[data-dpane]')) p.hidden = p.dataset.dpane !== tab
  $('#d-tabs').hidden = !shown.length
  // Simple, a run's activity folded: the tab says what it holds (PLAN UX-9), rather than a tab over nothing.
  $('#d-tabs-note').hidden = tab !== null || !shown.length
}
function pickTab(tab) {
  wantTab = tab
  try {
    localStorage.setItem('detailTab', tab)
  } catch {
    /* for this window only */
  }
  syncTabs()
}
/** A tab picked while its row is stuck at the pane's foot (a small window): the pane scrolled to show what it opened. */
function showTabPane() {
  const p = document.querySelector(`[data-dpane="${wantTab}"]`)
  if (!p || p.hidden || p.getBoundingClientRect().top < $('#pane').getBoundingClientRect().bottom - 80) return
  $('#d-tabs').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
for (const b of document.querySelectorAll('[data-dtab]')) {
  b.onclick = () => {
    pickTab(b.dataset.dtab)
    showTabPane()
  }
}
// Left and right move between the tabs, as a tab list does.
$('#d-tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  const shown = [...document.querySelectorAll('[data-dtab]')].filter(tabShown)
  const i = shown.findIndex((b) => b.getAttribute('aria-selected') === 'true')
  const next = shown[(i + (e.key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length]
  if (!next) return
  e.preventDefault()
  pickTab(next.dataset.dtab)
  next.focus()
})

// ---- The feature tree: the part's numbers — parameters, each feature's
// key number, the sketches' dimensions — changed here and rebuilt by the job.
let tree = null // { key, jobId, data }
const KIND_WORDS = { boolean: mark('combine'), extract: mark('block'), cutPlane: mark('cut'), deleteFace: mark('delete face'), moveFace: mark('move face'), moveBody: mark('move body'), offsetBody: mark('offset'), network: mark('freeform') }
const FINISHED = ['done', 'target_reached', 'not_done', 'changed']
/** The sketches changed in the sketch editor and not yet made: their steps, by the sketch's id. */
const sketchEdits = new Map()

function fieldInput({ type, id, sketch, value, number }) {
  const attrs = `data-type="${type}" data-id="${id}"${sketch !== undefined ? ` data-sketch="${sketch}"` : ''} data-orig="${esc(value)}" value="${esc(value)}"`
  return number
    ? `<input type="number" step="any" class="num" ${attrs} aria-label="${esc(number)}">`
    : `<input type="text" class="expr" spellcheck="false" ${attrs} aria-label="${esc(t('expression'))}">`
}

function renderTree(job, data) {
  const tr = data.tree
  const provenanceOf = new Map((detail?.result?.provenance?.byFeature ?? []).map((g) => [g.feature, g]))
  $('#t-error').hidden = true
  $('#t-params').innerHTML = tr.parameters.length
    ? `<div class="params"><b class="small">${esc(t('Parameters'))}</b><ul class="params-list">${tr.parameters
        .map(
          (p) =>
            `<li><span>${p.pinned ? '★ ' : ''}<b>${esc(p.name)}</b></span><span class="dim small">${esc(p.drives.length ? t('drives {what}', { what: p.drives.join(', ') }) : t('drives nothing'))}</span><span class="fval">${fieldInput({ type: 'parameter', id: p.id, value: p.expression })}<span class="dim small">= ${p.value ?? '?'} ${esc(p.unit ?? '')}</span></span></li>`,
        )
        .join('')}</ul></div>`
    : ''
  const number = (f, label) =>
    f.editable
      ? `${fieldInput({ ...f, value: f.value, number: label })} ${esc(f.unit)}`
      : `<span class="driven" title="${esc(t('Follows this expression: change its parameter'))}">= ${esc(f.expr ?? '')}</span> ${esc(f.value)} ${esc(f.unit)}`
  $('#t-features').innerHTML = tr.features
    .map((f) => {
      const status = f.status === 'ok' ? '' : `<span class="pill ${f.status === 'failed' ? 'bad' : 'warn'}">${esc(f.status)}</span>`
      // Where its faces come from (provenance.js): measured, partial, inferred.
      const pv = provenanceOf.get(f.name)
      const prov = pv
        ? `<span class="prov ${pv.inferredPct >= 50 ? 'inf' : pv.backedPct >= 80 ? 'meas' : 'part'}" title="${esc(tn(pv.faces, '{n} face: {measured} measured, {partial} partial, {inferred} inferred', '{n} faces: {measured} measured, {partial} partial, {inferred} inferred', { measured: pv.measured, partial: pv.partial, inferred: pv.inferred }))}">${esc(
            pv.backedPct >= 80 && pv.inferredPct < 20
              ? t('measured {pct} %', { pct: Math.round(pv.backedPct) })
              : pv.inferredPct >= 50
                ? t('inferred {pct} %', { pct: Math.round(pv.inferredPct) })
                : t('partly measured: {backed} % within ±T, {inferred} % no scan', { backed: Math.round(pv.backedPct), inferred: Math.round(pv.inferredPct) }),
          )}</span>`
        : ''
      const value = f.value !== undefined ? `<span class="fval"><span class="dim small">${esc(f.label)}</span> ${number({ type: 'feature', id: f.id, ...f }, `${f.name} ${f.label}`)}</span>` : ''
      const dims = f.dimensions?.length
        ? `<ul class="dims">${f.dimensions
            .map((d) => `<li><span>${esc(d.label)}</span><span class="fval">${number({ type: 'dimension', sketch: f.id, ...d, id: d.id }, `${f.name} ${d.label}`)}</span></li>`)
            .join('')}</ul>`
        : ''
      const draw = f.kind === 'sketch' && f.status !== 'rolled back' ? `<span class="sk-row eng" data-sk-row="${esc(f.id)}"><span class="pill" hidden></span><button type="button" class="link" data-sk-back="${esc(f.id)}" hidden>${esc(t('Undo'))}</button><button type="button" class="small ghost" data-sk-open="${esc(f.id)}">${esc(t('Edit the sketch'))}</button></span>` : ''
      return `<li><div class="feat"><span class="fname">${esc(f.name)}</span><span class="fkind">${esc(KIND_WORDS[f.kind] ? t(KIND_WORDS[f.kind]) : f.kind)}</span>${status}${prov}${value}${draw}</div>${f.message ? `<div class="msg">${esc(f.message)}</div>` : ''}${dims}</li>`
    })
    .join('')
  const edits = data.edits ?? []
  $('#t-history-wrap').hidden = !edits.length && !data.canRevert
  $('#t-history').innerHTML = edits
    .map((e) => {
      const when = `<time class="dim">${new Date(e.at).toLocaleString()}</time>`
      if (!e.instruction) return `<li>${when} — ${esc(e.changes.join('; '))}</li>`
      const turns = e.usage ? ` · ${tn(e.usage.turns, '{n} turn', '{n} turns')}${e.usage.costKnown && e.usage.cost ? ` · $${e.usage.cost.toFixed(2)}` : ''}` : ''
      return `<li>${when} — ${esc(t('asked “{instruction}”', { instruction: e.instruction }))}: ${esc(e.changes.join('; '))}${e.status !== 'met' ? ` <span class="pill warn">${esc(t('not fully made'))}</span>` : ''} <span class="dim">(${esc(e.model ?? '')}${esc(turns)})</span></li>`
    })
    .join('')
  $('#t-revert').hidden = !data.canRevert
  const fields = tr.parameters.length + tr.features.filter((f) => f.editable).length + tr.features.reduce((n, f) => n + (f.dimensions?.filter((d) => d.editable).length ?? 0), 0)
  tree.fields = fields
  tabAvail.features = (tr.features.length > 0 || tr.parameters.length > 0) && !detail?.job?.result?.inspect
  syncTabs()
  trackChanges()
}

/** The fields changed from what the part was built with, as edits. */
function treeEdits() {
  const numbers = [...document.querySelectorAll('#d-tree input[data-type]')]
    // A sketch changed in the editor has its dimensions there.
    .filter((i) => i.value.trim() !== i.dataset.orig && !(i.dataset.type === 'dimension' && sketchEdits.has(Number(i.dataset.sketch))))
    .map((i) => {
      const id = Number(i.dataset.id)
      if (i.dataset.type === 'parameter') return { type: 'parameter', id, expression: i.value.trim() }
      if (i.dataset.type === 'feature') return { type: 'feature', id, value: Number(i.value) }
      return { type: 'dimension', sketch: Number(i.dataset.sketch), id, value: Number(i.value) }
    })
  return [...numbers, ...[...sketchEdits].map(([sketch, ops]) => ({ type: 'sketch', sketch, ops }))]
}

function trackChanges() {
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.classList.toggle('changed', i.value.trim() !== i.dataset.orig)
  const n = treeEdits().length
  const busy = tree?.busy
  $('#t-apply').disabled = busy || n === 0
  $('#t-try').disabled = busy || n === 0
  $('#t-try').hidden = $('#t-live').checked
  $('#t-discard').hidden = busy || n === 0
  $('#t-revert').disabled = busy
  for (const i of document.querySelectorAll('#d-tree input')) i.disabled = busy || (i.dataset.type === 'dimension' && sketchEdits.has(Number(i.dataset.sketch)))
  for (const row of document.querySelectorAll('[data-sk-row]')) {
    const steps = sketchEdits.get(Number(row.dataset.skRow))?.length ?? 0
    const [pill, back, open] = row.children
    pill.hidden = back.hidden = !steps
    pill.textContent = steps ? tn(steps, '{n} change in the sketch', '{n} changes in the sketch') : ''
    back.disabled = open.disabled = Boolean(busy)
  }
  showAddFeature()
  // Asking for a change in words: only with an AI model set up; without one, the way to set one up.
  const llm = state?.settings?.llm
  const hasModel = Boolean(state?.settings?.pipeline?.useLlm && llm?.model)
  $('#t-ask').disabled = busy || !hasModel
  $('#t-ask-go').hidden = !hasModel
  $('#t-ask-go').disabled = busy || !$('#t-ask').value.trim()
  $('#t-ask-setup').hidden = hasModel
  $('#t-ask-model').textContent = !hasModel
    ? ''
    : busy && tree?.asking
      ? t('The AI model is making your change…')
      : t('The AI model ({model}) makes it, checks it against the scan and exports the part again. Back to the part as built undoes it.', { model: llm.model })
  $('#t-note').textContent = busy
    ? tree?.asking
      ? t('The AI model is making your change…')
      : tree?.trying
        ? t('Trying your change against the scan: nothing is kept…')
        : t('Rebuilding the part with your changes…')
    : n
      ? tn(n, '{n} change: rebuilding exports the STEP and STL again and measures the part against the scan.', '{n} changes: rebuilding exports the STEP and STL again and measures the part against the scan.')
      : tree?.fields
        ? t('Change a number, then rebuild.')
        : t('Nothing here has a number to change.')
}

async function showTree(job) {
  const busy = (job.status === 'running' || job.status === 'queued') && ['edit', 'try', 'revert', 'instruction', 'model', 'review', 'export', 'verify', 'report', 'engine', 'open'].includes(job.stage) && tree?.jobId === job.id
  if (busy) {
    tree.busy = true
    if (['instruction', 'model'].includes(job.stage)) tree.asking = true
    trackChanges()
    return
  }
  if (!FINISHED.includes(job.status)) {
    tabAvail.features = false
    tree = null
    syncTabs()
    liveShown(null)
    return
  }
  const key = `${job.id}/${job.finished}`
  if (tree?.key === key) return
  // Another part, or this one as changed: what was drawn on the last is made, or let go. A change refused keeps it, to be put right.
  if (tree?.jobId !== job.id || !job.error) sketchEdits.clear()
  if (tree?.jobId !== job.id) liveShown(null)
  tree = { key, jobId: job.id, busy: false }
  let data
  try {
    data = await api(`/api/jobs/${job.id}/model`)
  } catch (err) {
    if (tree?.key !== key) return
    $('#t-params').innerHTML = ''
    $('#t-features').innerHTML = ''
    $('#t-history-wrap').hidden = true
    $('#t-revert').hidden = true
    tree.fields = 0
    tabAvail.features = false
    syncTabs()
    trackChanges()
    $('#t-note').textContent = err.message
    return
  }
  if (tree?.key !== key) return
  tree.data = data
  renderTree(job, data)
  liveShown(job.id)
}

$('#d-tree').addEventListener('input', (e) => {
  if (!e.target.matches('input[data-type]')) return
  trackChanges()
  liveChanged()
})
$('#t-discard').onclick = () => {
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.value = i.dataset.orig
  sketchEdits.clear()
  trackChanges()
  liveChanged()
}
// A sketch drawn on (ROADMAP C4; sketcher.js): its steps kept here with the numbers changed, until Update the part.
$('#t-features').addEventListener('click', (e) => {
  const open = e.target.closest('[data-sk-open]')
  const back = e.target.closest('[data-sk-back]')
  if (back) {
    sketchEdits.delete(Number(back.dataset.skBack))
    trackChanges()
    liveChanged()
  }
  if (!open || !tree?.data) return
  const id = Number(open.dataset.skOpen)
  const f = tree.data.tree.features.find((x) => x.id === id)
  const ops = sketchEdits.get(id) ?? []
  // Dimensions typed in the list go in with it, as its first steps.
  const typed = ops.length ? [] : [...document.querySelectorAll(`#d-tree input[data-type="dimension"][data-sketch="${id}"]`)].filter((i) => i.value.trim() !== i.dataset.orig && Number(i.value) > 0)
  openSketch({ job: tree.jobId, sketch: id, name: f.name, T: detail?.result?.tolerance?.T ?? 0.1, ops, first: typed.flatMap((i) => (f.dimensions.find((d) => d.id === Number(i.dataset.id))?.relation ? [dimensionStep(f.dimensions.find((d) => d.id === Number(i.dataset.id)).relation, Number(i.value))] : [])) })
})
async function sendTree(body, errorBox = '#t-error') {
  const jobId = tree?.jobId
  if (!jobId) return
  $(errorBox).hidden = true
  try {
    await api(`/api/jobs/${jobId}/model`, { method: 'POST', body: JSON.stringify(body) })
    tree.busy = true
    tree.trying = body.preview === true
    // The change takes the engine: the live view ends with it, and comes back with the part as changed.
    liveEnded()
    trackChanges()
  } catch (err) {
    $(errorBox).textContent = err.message
    $(errorBox).hidden = false
  }
}
$('#t-apply').onclick = () => sendTree({ edits: treeEdits() })
// Tried first (ROADMAP C2; server pipeline.js runEdit preview): the change made on the saved part, measured against the
// scan, and nothing kept — its effect said, then made or left.
$('#t-try').onclick = () => sendTree({ edits: treeEdits(), preview: true })
let triedLeft = null
function showTried(job) {
  const p = job?.preview
  const running = ['running', 'queued'].includes(job?.status)
  // A try ends with the part as it was: the tree, busy while it ran, is free again.
  if (p && !running && tree?.busy && tree.jobId === job.id) {
    tree.busy = false
    tree.trying = false
    trackChanges()
  }
  const show = Boolean(p) && !running && triedLeft !== p.at
  $('#t-tried').hidden = !show
  if (!show) return
  const pct = (x) => (x == null ? '?' : x)
  $('#t-tried-text').textContent = p.broken
    ? t('This change cannot be made: {why}', { why: p.broken.map((b) => `${b.name} (${b.message})`).join('; ') })
    : !p.solid
    ? t('Tried: after this change the part is no closed solid. Nothing was kept.')
    : t('Tried: {before} % → {after} % of the scan within ±{T} mm ({changes}). Nothing was kept yet.', { before: pct(p.before?.withinT), after: pct(p.after?.withinT), T: p.T, changes: (p.changes ?? []).join('; ') })
  $('#t-tried-make').hidden = !p.solid
}
$('#t-tried-make').onclick = () => {
  const p = detail?.job?.preview
  if (p?.edits) sendTree({ edits: p.edits })
}
$('#t-tried-leave').onclick = () => {
  triedLeft = detail?.job?.preview?.at ?? null
  $('#t-tried').hidden = true
}
$('#t-ask').addEventListener('input', () => trackChanges())
$('#t-ask-go').onclick = async () => {
  const instruction = $('#t-ask').value.trim()
  if (!instruction) return
  tree.asking = true
  await sendTree({ instruction }, '#t-ask-error')
  if (tree?.busy) $('#t-ask').value = ''
  else tree.asking = false
}
$('#t-ask-choose').onclick = () => openSettings('model')
$('#t-revert').onclick = async () => {
  if (await ask(t('Go back to the part as it was first built? Your changes to it are undone, and the STEP and STL are exported again.'))) sendTree({ revert: true }, '#t-ask-error')
}

let state = null
let selected = null
let detail = null
// Choices before and around a run (choices.js): the cost, presets, building again with another model, comparing runs.
initCalibration({ api, state: () => state, refresh: () => refresh() })
initSettingsFile({
  api,
  reopen: async () => {
    await refresh()
    openSettings(document.querySelector('.tabs button.on')?.dataset.tab ?? 'model')
  },
})
initChoices({ api, state: () => state, detail: () => detail, select: (id) => select(id), refresh: () => refresh() })
initPrinters({ api, state: () => state, refresh: () => refresh(), detail: () => detail, openSettings: (tab) => openSettings(tab) })
initVersions({ api, detail: () => detail, select: (id) => select(id), refresh: () => refresh() })
initLive({ api, edits: treeEdits, viewer: () => viewer, show: showDeviation, changed: trackChanges })
initSketcher({
  api,
  ask,
  editsWith: (sketch, ops) => [...treeEdits().filter((e) => e.sketch !== sketch), ...(ops.length ? [{ type: 'sketch', sketch, ops }] : [])],
  keep: (sketch, ops) => {
    if (ops.length) sketchEdits.set(sketch, ops)
    else sketchEdits.delete(sketch)
  },
  closed: () => {
    trackChanges()
    liveChanged(0)
  },
})

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  if (isStale(res.status, body)) throw staleError()
  if (!res.ok) throw Object.assign(new Error(body?.error || body || res.statusText), body?.code ? { code: body.code } : {})
  return body
}

// ------------------------------------------------------------------ the service started again (AUDIT R11)
// In a browser, the page holds the token of the service's launch it was opened
// from (a cookie). Started again, the service has a new one, and every call is
// refused: said once, over the page, rather than in a message per call.
let stale = false
/** A refusal for the token itself (the service's 401 with code 'token'), not for anything else. */
const isStale = (status, body) => status === 401 && body?.code === 'token'
function staleError() {
  if (!stale) {
    stale = true
    $('#stale-token').hidden = false
  }
  // quiet: fail() shows no message for it; the notice says it.
  return Object.assign(new Error(t('The app restarted: open its new address.')), { quiet: true })
}

// ------------------------------------------------------------------ state + header

async function refresh() {
  state = await api('/api/state')
  liveState(state)
  renderHeader()
  renderSetup()
  renderJobs()
  $('#inbox-line').textContent = state.settings.inbox.enabled ? t('Inbox: {folder}', { folder: state.inbox.folder }) : ''
  $('#inbox-line').title = state.settings.inbox.enabled ? state.inbox.folder : ''
  // Settings found damaged at this start were moved aside and the defaults used: say where the old file is.
  const dmg = state.settings.damaged
  $('#settings-damaged').hidden = !dmg
  $('#settings-damaged').textContent = dmg ? t('Your settings file could not be read, so the defaults are in use and your API keys need entering again. The old file was kept as {file}.', { file: dmg.file }) : ''
  renderPresets()
  renderCalibrations()
  refreshCost()
}

function modelLabel(s) {
  if (!s.pipeline.useLlm) return { text: t('Built-in route (no AI model)'), cls: '' }
  const p = state.providers[s.llm.provider]
  const k = s.keys[s.llm.provider]
  if (p?.needsKey && !k?.hasKey) return { text: t('{provider}: no key', { provider: p.label }), cls: 'warn' }
  if (!s.llm.model && !p?.defaultModel) return { text: t('{provider}: no model', { provider: p?.label }), cls: 'warn' }
  if (p?.local) {
    const ctx = s.llm.contextTokens ? ` · ${Math.round(s.llm.contextTokens / 1024)}k` : ''
    return { text: t('{model} on this computer', { model: localName(s.llm.model) }) + ctx, cls: 'ok' }
  }
  return { text: `${p?.label} · ${s.llm.model || p.defaultModel}${state.llmLocal ? ` (${t('local')})` : ''}`, cls: 'ok' }
}

function localName(id) {
  const m = localData?.installed?.find((x) => x.id === id) ?? localData?.suggestions?.find((x) => x.id === id)
  return m?.name ?? m?.label ?? String(id).replace(/^found:/, '').split('/').pop().replace(/\.gguf$/i, '')
}

// What the header says in Simple: nothing while all is well, one warning when not.
let chipAction = null
function renderHeader() {
  const e = state.engine
  const pe = $('#pill-engine')
  pe.textContent = e.connected ? t('Engine ready · Banana Scan {version}', { version: e.version ?? '' }) : e.running ? t('Engine starting…') : t('Engine off')
  pe.className = `pill ${e.connected ? 'ok' : e.running ? 'warn' : ''}`
  const m = modelLabel(state.settings)
  const pm = $('#pill-model')
  pm.textContent = m.text
  pm.className = `pill ${m.cls}`
  const chip = $('#warn-chip')
  chipAction = null
  // Off is no trouble (a job starts it); off with an error is.
  if (state.settings.engine.consent && !e.connected && e.error) {
    chip.textContent = t('The engine is off: start it')
    chipAction = () => startEngine()
  } else if (m.cls === 'warn') {
    chip.textContent = t('The AI model needs setting up')
    chipAction = () => openSettings('model')
  }
  chip.hidden = !chipAction
  chip.classList.toggle('simple-only', true)
}
$('#warn-chip').onclick = () => chipAction?.()
// The engineer's pills open their settings: the engine's, the AI model's.
$('#pill-engine').onclick = () => openSettings('engine')
$('#pill-model').onclick = () => openSettings('model')

async function startEngine() {
  try {
    notify(t('Starting… (the first start takes a few seconds)'))
    await api('/api/engine/start', { method: 'POST', body: '{}' })
  } catch (err) {
    fail(err)
  }
  refresh()
}

function modelChosen(s) {
  if (!s.pipeline.useLlm) return true
  const p = state.providers[s.llm.provider]
  return (!p?.needsKey || s.keys[s.llm.provider]?.hasKey) && Boolean(s.llm.model || p?.defaultModel)
}

// First run: the setup alone, until the engine is started.
function renderSetup() {
  const s = state.settings
  let skipped = false
  try {
    skipped = localStorage.getItem('skipModel') === '1'
  } catch {
    /* asked again */
  }
  const modelOk = modelChosen(s) || skipped || s.setup?.done === true
  const consentOk = s.engine.consent
  const needed = !(modelOk && consentOk)
  $('#setup').hidden = !needed
  document.body.classList.toggle('first-run', needed)
  // The setup says it all: no warning over it.
  if (needed) $('#warn-chip').hidden = true
  $('#setup-model').classList.toggle('done', modelOk)
  $('#setup-consent').classList.toggle('done', consentOk)
}

// ------------------------------------------------------------------ local models (Settings → AI model)

let localData = null
let localLoading = false
const RUNTIME_OF = { local: 'builtin', ollama: 'ollama', lmstudio: 'lmstudio' }
const GiB = 1024 ** 3
const gb = (b) => `${(b / GiB).toFixed(b >= 10 * GiB ? 0 : 1)} GB`

async function loadLocal(refreshIt = false) {
  localLoading = true
  try {
    localData = await api(`/api/local${refreshIt ? '?refresh' : ''}`)
  } catch (err) {
    localData = { error: err.message, installed: [], suggestions: [], runtimes: {}, downloads: {} }
  } finally {
    localLoading = false
  }
  renderLocal()
  if (state) renderHeader()
}

/** Where a model would run and how fast, as estimated for this computer: the time a part takes for everyone, the rest for the engineer. */
function fitTag(plan) {
  if (!plan) return ''
  if (plan.fit === 'no') return `<span class="pill bad">${esc(plan.device === 'cpu' ? t('too large for the RAM a model may use') : t('too large for this computer'))}</span>`
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'experts' ? t('GPU + experts in RAM') : plan.fit === 'partial' ? 'GPU + RAM' : t('CPU only')
  const slow = plan.minutesPerPart > (localData?.budgetMinutes ?? 30)
  const speed = plan.tokensPerSecond
    ? `<span class="pill ${slow ? 'warn' : ''}" title="${esc(t('~{tps} tokens/s · ~{min} min a part', { tps: plan.tokensPerSecond, min: plan.minutesPerPart }))}">${esc(t('about {min} min a part', { min: plan.minutesPerPart }))}</span>`
    : ''
  return `${speed}<span class="pill eng ${plan.fit === 'gpu' ? 'ok' : slow ? 'warn' : ''}">${esc(where)} · ${esc(t('{k}k context', { k: Math.round(plan.contextTokens / 1024) }))}</span>`
}

function hwLine(hw) {
  if (!hw) return ''
  const g = hw.usable?.gpu
  const m = hw.memory
  const from = hw.bandwidth?.ramFrom === 'measured' ? `, ${t('measured')}` : hw.bandwidth?.ramFrom === 'assumed' ? `, ${t('assumed')}` : ''
  const ram = `${gb(hw.ramBytes)}${m?.type ? ` ${m.type}${m.mtps ? `-${m.mtps}` : ''}` : ''} RAM${hw.bandwidth ? ` (~${Math.round(hw.bandwidth.ramGBs)} GB/s${from})` : ''}`
  const where =
    hw.usable?.where === 'cpu'
      ? t('no suitable GPU: models run on the CPU, {gb} for a model', { gb: gb(hw.cpuUsable ?? 0) })
      : hw.usable?.where === 'unified'
        ? t('{gb} for models', { gb: gb(hw.usable.bytes) })
        : t('{gpu} for a model on the GPU, {cpu} on the CPU', { gpu: gb(hw.usable.bytes), cpu: gb(hw.cpuUsable ?? 0) })
  return `${g ? `${esc(g.name)} · ${gb(g.vramBytes)}${g.unified ? ` ${esc(t('unified memory'))}` : ''}` : esc(hw.cpu)} · ${esc(ram)} · ${esc(where)}`
}

function whyLine() {
  const r = localData?.recommendation
  if (!r) return ''
  const mode = localData.device === 'auto' ? t('Auto picks') : localData.device === 'cpu' ? t('On the CPU alone, the pick is') : t('On the GPU, the pick is')
  return `${mode} ${r.text}`
}
async function setDevice(device) {
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ llm: { device } }) })
  await refresh()
  await loadLocal()
}
document.addEventListener('change', (e) => {
  if (e.target.matches('select[data-device-select]')) setDevice(e.target.value).catch(fail)
})

const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`

function downloadRow(runtime, s) {
  const d = localData.downloads?.[`${runtime}:${s.id}`]
  const busy = d && !d.done && !d.error
  return `<li class="model" data-key="${runtime}:${s.id}">
    <span class="mn">${esc(s.label)} <span class="dim small">${esc(s.params)}</span></span>
    <span class="acts">${busy ? `<button type="button" class="ghost" data-cancel="${s.id}">${esc(t('Cancel'))}</button>` : `<button type="button" class="${s.id === localData.recommended ? 'primary' : ''}" data-download="${s.id}" ${s.plan.fit === 'no' ? 'disabled' : ''}>${esc(t('Download'))}</button>`}</span>
    <span class="tags">${fitTag(s.plan)}${s.vision ? pill('', t('reads pictures')) : ''}${s.id === localData.recommended ? pill('ok', t('recommended for this computer')) : ''}</span>
    <span class="meta">${esc(t('{size} download', { size: gb(s.sizeBytes) }))} · ${esc(s.note)}${d?.error ? ` · <span style="color: var(--bad)">${esc(d.error)}</span>` : ''}</span>
    ${busy ? `<div class="progress"><div style="width: ${d.percent || 1}%"></div></div><span class="meta">${esc(d.status || '')}</span>` : ''}
  </li>`
}

function renderLocal() {
  const box = $('#s-local')
  if (!box || box.hidden || !localData) return
  const runtime = RUNTIME_OF[$('#s-provider').value]
  const rt = localData.runtimes?.[runtime]
  $('#l-hw').innerHTML = localData.error ? esc(localData.error) : hwLine(localData.hardware)
  const sel = $('#l-device')
  if (sel && !localData.error) {
    const offered = localData.devices ?? ['gpu', 'cpu']
    for (const o of sel.options) o.disabled = o.value !== 'auto' && !offered.includes(o.value)
    sel.value = state.settings.llm.device ?? 'auto'
    $('#l-why').textContent = whyLine()
  }
  const current = state.settings.llm.provider === $('#s-provider').value ? state.settings.llm.model : null
  const mine = (localData.installed ?? []).filter((m) => m.runtime === runtime)
  if (rt && !rt.installed) {
    $('#l-installed').innerHTML = `<li class="dim small">${esc(t('{runtime} is not installed on this computer. “This computer (built in)” needs nothing extra.', { runtime: rt.label }))}</li>`
  } else {
    $('#l-installed').innerHTML = mine.length
      ? mine
          .map(
            (m) => `<li class="model ${m.id === current ? 'sel' : ''}">
        <span class="mn">${esc(m.name)}</span>
        <span class="acts">${m.id === current ? pill('ok', t('in use')) : `<button type="button" data-use="${esc(m.id)}" ${m.plan.fit === 'no' ? 'disabled' : ''}>${esc(t('Use'))}</button>`}${runtime === 'builtin' && rt?.loaded?.id === m.id ? `<button type="button" class="ghost" data-unload="${esc(m.id)}" title="${esc(t('Loaded in memory. Unload it to give its memory back now; it unloads by itself after {min} minutes unused.', { min: localData.unloadAfterMin ?? 10 }))}">${esc(t('Unload'))}</button>` : ''}${m.source === 'downloaded' ? `<button type="button" class="ghost danger" data-remove="${esc(m.id)}">${esc(t('Remove'))}</button>` : ''}</span>
        <span class="tags">${fitTag(m.plan)}${m.vision ? pill('', t('reads pictures')) : ''}${m.tools === false ? pill('warn', t('not trained for tools')) : ''}</span>
        <span class="meta">${m.sizeBytes ? gb(m.sizeBytes) : ''}${m.params ? ` · ${esc(m.params)}` : ''}${m.source && m.source !== 'downloaded' ? ` · ${esc(t('from {source}', { source: m.source }))}` : ''}</span>
      </li>`,
          )
          .join('')
      : `<li class="dim small">${esc(t('No models yet. Download one below.'))}</li>`
  }
  const field = runtime === 'builtin' ? 'hf' : runtime
  $('#l-catalogue').innerHTML = rt?.installed === false
    ? ''
    : (localData.suggestions ?? []).filter((s) => s[field] && !s.installed).map((s) => downloadRow(runtime, s)).join('') || `<li class="dim small">${esc(t('Every suggested model is already here.'))}</li>`
}

async function useLocal(runtime, id) {
  await api('/api/local/use', { method: 'POST', body: JSON.stringify({ runtime, id }) })
  try {
    localStorage.removeItem('skipModel')
  } catch {
    /* nothing kept */
  }
  await refresh()
  if (!$('#settings').open) return
  $('#s-provider').value = Object.keys(RUNTIME_OF).find((p) => RUNTIME_OF[p] === runtime)
  renderLocal()
}

async function startDownload(runtime, id) {
  localData.downloads = { ...localData.downloads, [`${runtime}:${id}`]: { percent: 0, status: t('Starting…'), done: false, error: null } }
  renderLocal()
  await api('/api/local/download', { method: 'POST', body: JSON.stringify({ runtime, id }) })
}

async function onLocalProgress(msg) {
  if (!localData) return
  localData.downloads = { ...localData.downloads, [msg.key]: msg }
  if (msg.done) return loadLocal(true)
  // Update the bar in place rather than redrawing the lists on every tick.
  for (const row of document.querySelectorAll(`[data-key="${msg.key}"] .progress div`)) row.style.width = `${msg.percent || 1}%`
  if (!document.querySelector(`[data-key="${msg.key}"] .progress`)) renderLocal()
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('#s-local button')
  if (!btn) return
  const runtime = RUNTIME_OF[$('#s-provider')?.value] ?? 'builtin'
  if (btn.dataset.use) useLocal(runtime, btn.dataset.use).catch(fail)
  else if (btn.dataset.download) startDownload(runtime, btn.dataset.download).catch(fail)
  else if (btn.dataset.cancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime, id: btn.dataset.cancel }) }).catch(fail)
  else if (btn.dataset.unload) api('/api/local/unload', { method: 'POST', body: '{}' }).then(() => loadLocal(true)).catch(fail)
  else if (btn.dataset.remove) {
    if (await ask(t('Remove this model from this computer?'), { danger: true })) api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: btn.dataset.remove }) }).then(() => loadLocal(true)).catch(fail)
  }
})

// ------------------------------------------------------------------ jobs

const STATUS = { draft: mark('draft'), queued: mark('queued'), running: mark('running'), waiting: mark('check the axes'), interrupted: mark('cut short'), paused: mark('paused'), done: mark('met'), target_reached: mark('target reached'), changed: mark('changed'), not_done: mark('not done'), failed: mark('failed'), cancelled: mark('cancelled') }
const statusWord = (s) => (STATUS[s] ? t(STATUS[s]) : s)
// The steps of a run (pipeline.js stage()), as the job's line says them.
const STAGES = { engine: mark('starting the engine'), ingest: mark('reading the files'), merge: mark('merging the scans'), open: mark('opening the scan'), wrap: mark('closing the point cloud'), inspect: mark('checking the scan'), repair: mark('repairing the scan'), align: mark('aligning'), model: mark('modelling'), review: mark('second opinion'), export: mark('exporting'), verify: mark('measuring against the scan'), report: mark('writing the report'), edit: mark('making the change'), try: mark('trying the change'), revert: mark('going back'), instruction: mark('making the change') }
const stageWord = (s) => (STAGES[s] ? t(STAGES[s]) : (s ?? ''))

/** How well a finished part matches its scan, in one of three plain grades: the plan's own verdict first, else its share within tolerance. */
function grade(status, withinT) {
  if (status === 'done' || status === 'target_reached') return 'good'
  const w = Number(withinT)
  // As good as the scan can show, whatever else the plan left open (its exact status is the engineer's).
  if (w >= 99 || (status === 'changed' && w >= 95)) return 'good'
  return Number.isFinite(w) && w >= 85 ? 'close' : 'look'
}
const PLAIN = { good: mark('Good match'), close: mark('Close'), look: mark('Needs a look'), busy: mark('Building'), queued: mark('In line'), turn: mark('Your turn'), failed: mark('Failed'), cancelled: mark('Cancelled'), stopped: mark('Stopped'), paused: mark('Paused'), draft: mark('Not started') }
/** A job's badge: the plain grade or state (its colour in both levels), the exact status word in Engineer. */
function badgeOf(j) {
  const s = j.status
  const cls = FINISHED.includes(s) ? grade(s, j.result?.withinT) : s === 'running' ? 'busy' : s === 'queued' ? 'queued' : s === 'waiting' ? 'turn' : s === 'failed' ? 'failed' : s === 'cancelled' ? 'cancelled' : s === 'interrupted' ? 'stopped' : s === 'paused' ? 'paused' : 'draft'
  const css = { queued: 'busy', stopped: 'turn', paused: 'turn', cancelled: '', draft: '' }[cls] ?? cls
  // A part waiting: its place in line, "Next" for the first.
  if (cls === 'queued') {
    const at = state?.queue?.order?.indexOf(j.id) ?? -1
    if (at === 0) return { cls: css, text: t('Next') }
    if (at > 0) return { cls: css, text: t('#{n} in line', { n: at + 1 }) }
  }
  // Checked against a CAD part (server inspect.js): pass or fail, in both levels.
  if (FINISHED.includes(s) && typeof j.result?.inspect?.pass === 'boolean') return j.result.inspect.pass ? { cls: 'good', text: t('Pass') } : { cls: 'look', text: t('Fail') }
  return { cls: css, text: level() === 'engineer' ? statusWord(s) : t(PLAIN[cls]) }
}

// ---- Failures in plain words: what happened and what to try, the raw message kept under Details.
const FAILURES = [
  { test: /did not answer within|timed? ?out/i, title: mark('The scan engine stopped answering.'), next: mark('Large scans can keep it busy for a long time. Try again; if it happens twice, restart the engine first.'), engine: true },
  { test: /point cloud \(no triangles\)/i, title: mark('This file is a point cloud, not a mesh.'), next: mark('Export a mesh from Revo Scan (Mesh → Export as STL, PLY or OBJ) and drop that.'), file: true },
  { test: /^no key is set for|key store could not open it/i, title: mark('No key is set for the AI model.'), next: mark('Set one in Settings → AI model, or switch the AI model off to build with the built-in route.'), settings: true },
  { test: /\b40[13]\b|api key|unauthori[sz]ed|invalid.{0,20}key|no key/i, title: mark('The AI provider refused the key.'), next: mark('Check the key in Settings → AI model, then try again.'), settings: true },
  { test: /ENOSPC|no space left/i, title: mark('The disk is full.'), next: mark('Make room on the disk the jobs are kept on, then try again.') },
  { test: /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|network/i, title: mark('The AI provider could not be reached.'), next: mark('Check the internet connection, then try again.') },
  { test: /engine|banana scan|browser|chrome|edge|page/i, title: mark('The scan engine could not do this step.'), next: mark('Restart the engine, then try again.'), engine: true },
  { test: /not a scan|could not read|unsupported|parse|no scan/i, title: mark('The file could not be read as a scan.'), next: mark('Export it again from Revo Scan as STL, PLY, OBJ or 3MF and drop that.'), file: true },
]
function failureOf(job) {
  const f = FAILURES.find((x) => x.test.test(job.error ?? ''))
  // file: the file itself is the trouble, so trying again is not the first thing to do.
  if (f) return { title: t(f.title), next: t(f.next), engine: f.engine, settings: f.settings, file: f.file }
  return { title: t('Something went wrong while {stage}.', { stage: stageWord(job.stage) || t('building') }), next: t('Try again. If it happens again, the details below say what went wrong.') }
}

// ---- The jobs list: searched by name, filtered by how each went, put in
// order; each with a small picture of its part; several picked to delete.
const listView = { q: '', filter: '', sort: 'new' }
let chosen = null // a Set of job ids while picking several, else null
let searchAsked = false // "/" pressed: the search shown however short the list
/** What built a part, short: the AI model's own name (gpt-6.1-sol, not its provider's), or the built-in route; '' before it ran. */
function madeWith(j) {
  if (j.llm?.provider === 'none' || /^profile$/.test(j.result?.route ?? '')) return t('built-in route')
  // Modelled by the person's own AI agent over the app's MCP server (external.js).
  if (j.llm?.provider === 'external') return t('your own AI agent')
  const label = Object.keys(j.usage?.byModel ?? {}).pop() ?? (j.llm?.model || '')
  return label.split('·').pop().trim().split('/').pop()
}
/** Stages past the modelling step's start: a part for the person's own agent no longer waits for it there. */
const AGENT_PAST = new Set(['edit', 'instruction', 'revert', 'review', 'export', 'verify', 'report'])
/** A job's part as a picture: its sheet of views (the iso one shown alone, style.css .thumb). */
const thumbOf = (j) => {
  const png = (j.outputs ?? []).find((f) => /_model\.png$/i.test(f))
  return png ? `/api/jobs/${j.id}/out/${encodeURIComponent(png)}?t=${encodeURIComponent(j.finished ?? '')}` : null
}
function listed() {
  const q = listView.q.trim().toLowerCase()
  const list = state.jobs.filter((j) => (!q || j.name.toLowerCase().includes(q)) && (!listView.filter || badgeOf(j).cls === listView.filter))
  if (listView.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  else if (listView.sort === 'best') list.sort((a, b) => (b.result?.withinT ?? -1) - (a.result?.withinT ?? -1))
  return list
}

/** Parts drawn at once: the list is made anew on every event, and 2,000 of them take half a second (PLAN BUG-7). */
const LIST_PAGE = 200
let listShown = LIST_PAGE
function renderJobs() {
  const ul = $('#jobs')
  // The list is made anew: the part the keyboard was on keeps it.
  const at = ul.contains(document.activeElement) ? document.activeElement : null
  const held = at && { id: at.closest('li')?.dataset.id, pick: at.classList.contains('pick') }
  ul.innerHTML = ''
  $('#drop').classList.toggle('compact', state.jobs.length > 0)
  // The tools once the list is long enough to need them, or while they are in use.
  $('#jobs-tools').hidden = state.jobs.length < 5 && !listView.q && !listView.filter && !searchAsked
  $('#j-select').hidden = !state.jobs.length || Boolean(chosen)
  renderQueue()
  ul.classList.toggle('picking', Boolean(chosen))
  const list = listed()
  // The part shown is always among those drawn, however far down the keys took it.
  const down = list.findIndex((j) => j.id === selected)
  while (down >= listShown) listShown += LIST_PAGE
  for (const j of list.slice(0, listShown)) {
    const li = document.createElement('li')
    li.dataset.id = j.id
    const b = badgeOf(j)
    const up = uploads.get(j.id)
    const sub = up
      ? t('Uploading: {pct} %', { pct: Math.floor((100 * up.loaded) / Math.max(1, up.total)) })
      : j.status === 'running'
        ? `${stageWord(j.stage)}${j.usage && level() === 'engineer' ? ` · ${tn(j.usage.turns, '{n} turn', '{n} turns')}` : ''}`
        : j.status === 'waiting'
          ? t('Check the axes, then build')
          : j.result
            ? t('{pct} % within ±{T} mm', { pct: j.result.withinT ?? '?', T: j.result.T })
            : j.error
              ? level() === 'engineer'
                ? j.error
                : failureOf(j).title
              : ''
    // When, and with what: three runs of one scan told apart (PLAN UX-4).
    const meta = [sub, new Date(j.finished ?? j.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), madeWith(j)].filter(Boolean).join(' · ')
    const thumb = thumbOf(j)
    const picked = chosen?.has(j.id)
    li.innerHTML = `${chosen ? `<input type="checkbox" class="pick" ${picked ? 'checked' : ''} aria-label="${esc(j.name)}">` : ''}<button type="button" class="job${j.id === selected && !chosen ? ' sel' : ''}${picked ? ' picked' : ''}${thumb ? ' thumbed' : ''}" title="${esc(j.name)}" ${j.id === selected ? 'aria-current="true"' : ''}>${thumb ? `<span class="thumb" style="background-image: url(&quot;${esc(thumb)}&quot;)"></span>` : ''}<span class="jn">${esc(j.name)}</span>
      <span class="jmeta"><span class="badge ${b.cls}">${esc(b.text)}</span><span class="js">${esc(meta)}</span></span>
      ${j.status === 'running' || j.status === 'queued' || up ? `<span class="jbar"><i style="width:${up ? Math.floor((100 * up.loaded) / Math.max(1, up.total)) : j.progress || 2}%"></i></span>` : ''}</button>`
    const toggle = () => {
      if (chosen.has(j.id)) chosen.delete(j.id)
      else chosen.add(j.id)
      renderJobs()
    }
    li.querySelector('.job').onclick = () => (chosen ? toggle() : select(j.id))
    if (chosen) li.querySelector('.pick').onchange = toggle
    ul.appendChild(li)
  }
  if (list.length > listShown) {
    const li = document.createElement('li')
    const more = document.createElement('button')
    more.type = 'button'
    more.className = 'link'
    more.textContent = t('Show more ({n})', { n: (list.length - listShown).toLocaleString(language()) })
    more.onclick = () => {
      listShown += LIST_PAGE
      renderJobs()
      ul.children[listShown - LIST_PAGE]?.querySelector('.job')?.focus({ preventScroll: true })
    }
    li.appendChild(more)
    ul.appendChild(li)
  }
  if (held) {
    const li = [...ul.children].find((x) => x.dataset.id === held.id)
    ;(li?.querySelector(held.pick ? '.pick' : '.job') ?? ul.querySelector('.job.sel'))?.focus({ preventScroll: true })
  }
  $('#jobs-none').hidden = list.length > 0 || !state.jobs.length
  $('#side-count').textContent = state.jobs.length ? String(state.jobs.length) : ''
  if (chosen) {
    $('#j-sel-n').textContent = tn(chosen.size, '{n} picked', '{n} picked')
    for (const id of ['steps', 'again', 'csv', 'delete']) $(`#j-sel-${id}`).disabled = !chosen.size
  }
  $('#jobs-sel').hidden = !chosen
}
$('#j-search').addEventListener('input', (e) => {
  listView.q = e.target.value
  renderJobs()
})
$('#j-filter').onchange = (e) => {
  listView.filter = e.target.value
  renderJobs()
}
$('#j-sort').onchange = (e) => {
  listView.sort = e.target.value
  renderJobs()
}
$('#j-select').onclick = () => {
  chosen = new Set()
  renderJobs()
}
$('#j-sel-done').onclick = () => {
  chosen = null
  renderJobs()
}
$('#j-sel-all').onclick = () => {
  chosen = new Set(listed().map((j) => j.id))
  renderJobs()
}
$('#j-sel-delete').onclick = async () => {
  const ids = [...(chosen ?? [])]
  if (!ids.length) return
  if (!(await ask(tn(ids.length, 'Delete {n} part? It is kept in the trash for a week.', 'Delete {n} parts? They are kept in the trash for a week.'), { ok: t('Delete'), danger: true }))) return
  const done = []
  let refused = 0
  for (const id of ids) {
    try {
      await api(`/api/jobs/${id}`, { method: 'DELETE' })
      done.push(id)
    } catch {
      refused++
    }
  }
  chosen = null
  if (done.includes(selected)) clearDetail()
  await refresh()
  notify(
    refused ? `${tn(done.length, 'Deleted {n} part.', 'Deleted {n} parts.')} ${tn(refused, '{n} is running: cancel it first.', '{n} are running: cancel them first.')}` : tn(done.length, 'Deleted {n} part.', 'Deleted {n} parts.'),
    { action: done.length ? { label: t('Undo'), run: () => restoreJobs(done) } : null },
  )
}

/** A file the service makes, saved as a download is. */
async function saveMade(url, ids, name) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })
  if (r.status === 404) throw new Error(t('None of these parts has a STEP.'))
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? t('It could not be saved.'))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await r.blob())
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return r
}
$('#j-sel-csv').onclick = () => saveMade('/api/parts/csv', [...(chosen ?? [])], 'Scan2CAD-parts.csv').catch(fail)
$('#j-sel-steps').onclick = async () => {
  const ids = [...(chosen ?? [])]
  try {
    if (desktop && window.scan2cad.saveSteps) {
      const r = await window.scan2cad.saveSteps(ids)
      if (!r) return
      if (r.error) throw new Error(r.error)
      const none = r.without.length ? ` ${tn(r.without.length, '{n} has no STEP.', '{n} have no STEP.')}` : ''
      notify(`${tn(r.saved.length, 'Saved {n} STEP in {folder}.', 'Saved {n} STEPs in {folder}.', { folder: r.folder })}${none}`)
    } else {
      const r = await saveMade('/api/parts/steps', ids, 'Scan2CAD-steps.zip')
      const without = Number(r.headers.get('X-Parts-Without')) || 0
      if (without) notify(tn(without, '{n} has no STEP.', '{n} have no STEP.'))
    }
  } catch (err) {
    fail(err)
  }
}
$('#j-sel-again').onclick = async () => {
  const ids = [...(chosen ?? [])].filter((id) => !['running', 'queued'].includes(state.jobs.find((j) => j.id === id)?.status))
  if (!ids.length) return notify(t('These are building already.'))
  if (!(await ask(tn(ids.length, 'Build {n} part again, with the settings as they are now? It is kept as a version first.', 'Build {n} parts again, with the settings as they are now? They are kept as versions first.'), { ok: t('Build again') }))) return
  let started = 0
  let why = null
  for (const id of ids) {
    try {
      await api(`/api/jobs/${id}/start`, { method: 'POST' })
      started++
    } catch (err) {
      why = err
    }
  }
  chosen = null
  await refresh()
  if (detail && ids.includes(detail.job.id)) select(detail.job.id)
  const failed = ids.length - started
  notify(`${tn(started, '{n} part is in line to be built.', '{n} parts are in line to be built.')}${failed ? ` ${tn(failed, '{n} could not be started: {why}', '{n} could not be started: {why}', { why: why?.message ?? '' })}` : ''}`)
}

/** Deleted jobs brought back from the trash; the first one shown. */
async function restoreJobs(ids) {
  for (const id of ids) await api(`/api/jobs/${id}/restore`, { method: 'POST' }).catch(fail)
  await refresh()
  if (ids[0]) select(ids[0])
}
function clearDetail() {
  selected = null
  detail = null
  $('#detail').hidden = true
  $('#empty').hidden = false
}

// ---- A narrow window's side (PLAN UX-1): one row, New scan and Parts; Parts opens the rest over the page, and
// picking a part, Esc or a click beside it closes it again.
const sideOpen = () => document.body.classList.contains('side-open')
function setSideOpen(open) {
  document.body.classList.toggle('side-open', open)
  $('#side-toggle').setAttribute('aria-expanded', String(open))
  $('#side-shade').hidden = !open
  if (open) ($('#jobs .job.sel') ?? $('#jobs .job'))?.focus({ preventScroll: true })
}
$('#side-toggle').onclick = () => setSideOpen(!sideOpen())
$('#side-shade').onclick = () => setSideOpen(false)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !sideOpen()) return
  setSideOpen(false)
  $('#side-toggle').focus()
})

// ---- The app's keys (keys.js, ROADMAP C7): the same from the desktop app's menu (scan2cadDo).
const DO = {
  open: () => $('#file').click(),
  save: () => {
    if (!$('#detail').hidden && !$('#d-save').hidden) $('#d-save').click()
  },
  settings: () => openSettings(),
  guide: () => openGuide(),
  keys: () => openKeys(),
  search: () => {
    searchAsked = true
    if (matchMedia('(max-width: 859px)').matches && !sideOpen()) setSideOpen(true)
    renderJobs()
    $('#j-search').focus()
    $('#j-search').select()
  },
  step: (way) => {
    const to = stepTo(listed().map((j) => j.id), $('#jobs').contains(document.activeElement) ? document.activeElement.closest('li')?.dataset.id : selected, way)
    if (!to) return
    const row = () => [...$('#jobs').children].find((x) => x.dataset.id === to)
    // Past the parts drawn: the next ones are.
    while (!row() && listShown < listed().length) {
      listShown += LIST_PAGE
      renderJobs()
    }
    row()?.querySelector('.job').focus()
    row()?.scrollIntoView({ block: 'nearest' })
    if (!chosen) select(to, { keepSide: true })
  },
  delete: () => (chosen ? $('#j-sel-delete').click() : $('#d-delete').hidden ? null : askDelete()),
}
async function askDelete() {
  const job = detail?.job
  if (job && (await ask(t('Delete “{name}”? It is kept in the trash for a week.', { name: job.name }), { ok: t('Delete'), danger: true }))) $('#d-delete').click()
}
window.scan2cadDo = (what) => (document.querySelector('dialog[open]') ? null : DO[what]?.())
document.addEventListener('keydown', (e) => {
  const el = e.target
  const typing = Boolean(el?.isContentEditable || /^(textarea|select)$/i.test(el?.tagName ?? '') || (el?.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(el.type)))
  const act = shortcutOf(e, { typing, list: Boolean(el?.closest?.('.jobs')), dialog: Boolean(document.querySelector('dialog[open]')) })
  if (!act) return
  e.preventDefault()
  if (['up', 'down', 'first', 'last'].includes(act)) DO.step(act)
  else DO[act]()
})
$('#j-search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !listView.q) {
    searchAsked = false
    renderJobs()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    $('#jobs .job')?.focus()
  }
})

// A job picked: its name at once, the rest when its detail arrives; a later pick wins over an earlier answer.
let picking = 0
async function select(id, { keepSide = false } = {}) {
  const ticket = ++picking
  const changed = selected !== id
  selected = id
  if (sideOpen() && !keepSide) setSideOpen(false)
  renderJobs()
  if (changed) {
    const j = state?.jobs.find((x) => x.id === id)
    $('#empty').hidden = true
    $('#detail').hidden = false
    $('#detail').classList.add('loading')
    $('#d-name').textContent = j?.name ?? ''
    $('#d-verdict').className = 'verdict busy'
    $('#d-verdict').textContent = t('Loading…')
    $('#pane').scrollTop = 0
    closeTool()
  }
  let d
  try {
    d = await api(`/api/jobs/${id}`)
  } catch (err) {
    if (ticket === picking) {
      $('#detail').classList.remove('loading')
      fail(err)
    }
    return
  }
  if (ticket !== picking) return
  detail = d
  $('#detail').classList.remove('loading')
  renderDetail()
}

function fmtSize(n) {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`
}

function stat(label, value) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
}

/** The sentence under the part's name: how it went, in words anyone can read. */
function verdictOf(job, result) {
  const s = job.status
  if (FINISHED.includes(s)) {
    const w = result?.review?.withinT
    const T = result?.tolerance?.T
    if (w === undefined || T === undefined) return { cls: 'good', text: t('Finished.') }
    const g = grade(s, w)
    const vars = { pct: w, T }
    const iv = result?.inspect?.verdict
    if (iv) {
      const ref = { ...vars, file: result.inspect.reference, mark: iv.passPct }
      return iv.pass ? { cls: 'good', text: t('Pass: {pct} % of the scan within ±{T} mm of {file}.', ref) } : { cls: 'look', text: t('Fail: {pct} % of the scan within ±{T} mm of {file}, under the {mark} % it takes to pass. The red and blue areas show where the part differs from it.', ref) }
    }
    return {
      cls: g,
      text: g === 'good' ? t('Good match: {pct} % of the scan within ±{T} mm.', vars) : g === 'close' ? t('Close: {pct} % of the scan within ±{T} mm. The coloured areas show where it differs.', vars) : t('Needs a look: {pct} % of the scan within ±{T} mm. The red and blue areas show where it differs.', vars),
    }
  }
  if (s === 'running') return { cls: 'busy', text: t('Building: {stage}…', { stage: stageWord(job.stage) }) }
  if (s === 'queued') {
    const q = state.queue
    if (q?.runAt) return { cls: 'busy', text: t('In line: the queue starts at {time}.', { time: new Date(q.runAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) }
    if (q?.paused) return { cls: 'busy', text: t('In line: the queue is paused.') }
    return { cls: 'busy', text: t('In line: it starts when the job before it finishes.') }
  }
  if (s === 'paused') return { cls: 'turn', text: t('Paused: its checkpoint is kept. Resume it when you are ready.') }
  if (s === 'waiting') return { cls: 'turn', text: t('Your turn: check the axes, then build.') }
  if (s === 'failed') return { cls: 'failed', text: failureOf(job).title }
  if (s === 'cancelled') return { cls: '', text: t('Cancelled.') }
  if (s === 'interrupted') return { cls: 'turn', text: t('Stopped when the app closed.') }
  return { cls: '', text: t('Not started.') }
}

/** The files: the STEP as the one button, the rest in a menu with what each is for; the app's working files only in Engineer. */
const FILE_RANK = (f) =>
  /\.(step|stp)$/i.test(f.name)
    ? 0
    : /\.stl$/i.test(f.name)
      ? 1
      : /\.3mf$/i.test(f.name)
        ? 2
        : /_inspection\.(pdf|html)$/i.test(f.name)
          ? 3
          : /REPORT/.test(f.name)
            ? 4
            : // The feature tree as scripts for FreeCAD and Fusion (cadscript.js), a flat part's outline to cut (sections.js cutterDxf), a bent sheet's blank (flatpattern.js).
              /_freecad\.FCMacro$/i.test(f.name)
              ? 5
              : /_fusion\.py$/i.test(f.name)
                ? 6
                : /_(cut|flat)\.dxf$/i.test(f.name)
                  ? 7
                  : /_solidworks\.bas$/i.test(f.name)
                    ? 8
                    : WORKING
/** The rank of the app's own working files, shown in Engineer only. */
const WORKING = 9
const FILE_KIND = [mark('CAD model'), mark('for 3D printing'), mark('for slicers, in millimetres'), mark('inspection report'), mark('report, as text'), mark('editable in FreeCAD: run as a macro'), mark('editable in Fusion: run as a script'), mark('outline to cut, for laser or waterjet'), mark('editable in SOLIDWORKS: import as a macro'), mark('working file')]
/** A file's kind in words: a bent sheet's blank is a DXF to cut like the outline, and folded on its bend lines. */
const kindOf = (f) => (/_flat\.dxf$/i.test(f.name) ? mark('blank to cut and fold, its bend lines marked') : FILE_KIND[FILE_RANK(f)])
/** What the part is for (server settings pipeline.purpose) puts its file first, on the Save button: the 3MF to print, the DXF to cut, the report of a check. */
const LEAD = { print: 2, sheet: 7, inspect: 3 }
const SAVE_WORDS = { 0: mark('Save STEP'), 2: mark('Save 3MF'), 3: mark('Save the report'), 7: mark('Save DXF') }
const purposeOf = (job) => (job.result?.inspect ? 'inspect' : job.purpose)
function renderFiles(job, files) {
  const fl = [...files].filter((f) => !/\.png$/i.test(f.name)).sort((a, b) => FILE_RANK(a) - FILE_RANK(b))
  const main = fl.find((f) => FILE_RANK(f) === 0) ?? null
  // The file the part is for leads (LEAD), the STEP when there is none of it.
  const want = LEAD[purposeOf(job)]
  const lead = (want !== undefined && fl.find((f) => FILE_RANK(f) === want && !/_whole\./i.test(f.name))) || main
  const save = $('#d-save')
  save.hidden = !lead
  if (lead) {
    save.href = `/api/jobs/${job.id}/out/${encodeURIComponent(lead.name)}?download`
    save.textContent = t(SAVE_WORDS[FILE_RANK(lead)] ?? SAVE_WORDS[0])
    save.title = `${lead.name} · ${fmtSize(lead.size)}`
  }
  const rest = fl.filter((f) => f !== lead)
  // Two files of a kind (a broken part's piece and whole): named, not described.
  const same = (f) => rest.filter((g) => FILE_RANK(g) === FILE_RANK(f)).length > 1
  // The type, short: the engine's project file (.bananascan) is a "Project", whose full name shows beside it (AUDIT U16).
  const ext = (n) => (/\.bananascan$/i.test(n) ? t('Project') : /\.FCMacro$/i.test(n) ? 'FreeCAD' : /_fusion\.py$/i.test(n) ? 'Fusion' : /_solidworks\.bas$/i.test(n) ? 'SOLIDWORKS' : (n.match(/\.(\w+)$/)?.[1] ?? '').toUpperCase())
  const items = rest.map(
    (f) =>
      `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?download" class="${FILE_RANK(f) === WORKING ? 'eng' : ''}" title="${esc(f.name)}" data-file="${esc(f.name)}"><span class="ext">${esc(ext(f.name))}</span><span>${esc(same(f) || FILE_RANK(f) === WORKING ? f.name : t(kindOf(f)))}</span><span class="size">${fmtSize(f.size)}</span></a>`,
  )
  // Every file the part has, in one zip, first.
  const zip = fl.length ? `<a href="/api/jobs/${job.id}/zip" title="${esc(t('Every file of this part, in one zip'))}"><span class="ext">ZIP</span><span>${esc(t('every file, in one zip'))}</span></a>${rest.length ? '<hr>' : ''}` : ''
  $('#d-files').innerHTML = zip + items.join('')
  fileDrags(job, main)
  offerCad(job, main)
  // While a run is under way its files are half made: offered once it ends.
  $('#d-more').hidden = !fl.length || ['running', 'queued'].includes(job.status)
  $('#d-more').classList.remove('eng')
  // Open the part in a slicer on this computer: its 3MF (in mm, said in the file), else its STL.
  const printable = fl.find((f) => /\.3mf$/i.test(f.name) && !/_whole\./i.test(f.name)) || fl.find((f) => /\.stl$/i.test(f.name) && !/_whole\./i.test(f.name))
  // Sliced here and sent to a printer on the network, or the sliced file saved (printers.js, ROADMAP D7).
  if (!['running', 'queued'].includes(job.status)) offerPrint(job, $('#d-files'), printable)
  if (desktop && printable && window.scan2cad.slicers) {
    window.scan2cad.slicers().then((list) => {
      if (!list?.length || detail?.job?.id !== job.id) return
      $('#d-files').insertAdjacentHTML('beforeend', `<hr>${list.map((s) => `<a href="#" class="slicer" data-slicer="${esc(s.id)}"><span>${esc(t('Open in {app}', { app: s.name }))}</span></a>`).join('')}`)
      $('#d-more').hidden = false
      $('#d-more').classList.remove('eng')
      for (const a of document.querySelectorAll('#d-files a.slicer')) {
        a.onclick = (e) => {
          e.preventDefault()
          window.scan2cad.openInSlicer(job.id, printable.name, a.dataset.slicer)
        }
      }
    })
  }
}

/** On the desktop a file dragged out of the window is the file itself: into a CAD program, a folder or an e-mail (AUDIT U14). */
function fileDrags(job, main) {
  if (!desktop || !window.scan2cad.startDrag) return
  const save = $('#d-save')
  if (main) {
    save.dataset.file = main.name
    save.title += ` · ${t('or drag it into your CAD program')}`
  }
  for (const a of [...document.querySelectorAll('#d-files a[data-file]'), ...(main ? [save] : [])]) {
    a.draggable = true
    a.ondragstart = (e) => {
      e.preventDefault()
      window.scan2cad.startDrag(job.id, a.dataset.file)
    }
  }
}

/** The part's STEP opened in a CAD program on this computer (desktop/cadapps.cjs: FreeCAD, Fusion, SolidWorks), first in More files (AUDIT U14). */
function offerCad(job, main) {
  if (!desktop || !main || !window.scan2cad.cadApps) return
  window.scan2cad.cadApps().then((list) => {
    if (!list?.length || detail?.job?.id !== job.id) return
    $('#d-files').insertAdjacentHTML('afterbegin', `${list.map((c) => `<a href="#" class="cad" data-cad="${esc(c.id)}"><span>${esc(t('Open the STEP in {app}', { app: c.name }))}</span></a>`).join('')}<hr>`)
    for (const a of document.querySelectorAll('#d-files a.cad')) {
      a.onclick = (e) => {
        e.preventDefault()
        window.scan2cad.openInCad(job.id, main.name, a.dataset.cad).then((ok) => ok === false && notify(t('That program could not be started.'), { bad: true }))
      }
    }
  })
}

/** The job's diagnostics bundle (service.js, AUDIT F8), in its ⋯ actions: with the AI model's pictures, or without (AUDIT U15). */
function diagLinks(job) {
  $('#d-diag').href = `/api/jobs/${job.id}/diagnostics`
  $('#d-diag-nopics').href = `/api/jobs/${job.id}/diagnostics?pictures=0`
}
$('#d-folder').hidden = !desktop
menu($('#d-more'))
menu($('#v-more'))
menu($('#d-dots'))
$('#d-folder').onclick = () => detail && window.scan2cad?.openJobFolder(detail.job.id)
// Edit in Banana Scan (desktop): the engine's window shown with the part's project; the queue held until the changes
// are brought back (measured and exported again as a change) or discarded (service.js /banana).
$('#d-banana').onclick = async () => {
  if (!detail) return
  const id = detail.job.id
  try {
    await window.scan2cad?.showEngine?.()
    await api(`/api/jobs/${id}/banana`, { method: 'POST', body: JSON.stringify({ action: 'open' }) })
    await refresh()
    select(id)
  } catch (err) {
    fail(err)
  }
}
async function bananaDone(action) {
  if (!detail) return
  const id = detail.job.id
  try {
    await api(`/api/jobs/${id}/banana`, { method: 'POST', body: JSON.stringify({ action }) })
    await window.scan2cad?.hideEngine?.()
    await refresh()
    select(id)
  } catch (err) {
    fail(err)
  }
}
$('#d-banana-take').onclick = () => bananaDone('take')
$('#d-banana-discard').onclick = () => bananaDone('discard')

// ---- A run under way: its steps, each ticked when done, with the time it took.
const RUN_ORDER = ['ingest', 'merge', 'open', 'wrap', 'inspect', 'repair', 'align', 'model', 'review', 'export', 'verify', 'report']
const EDIT_STAGES = ['edit', 'instruction', 'revert']
const stageOf = (l) => (l.kind === 'stage' ? (l.msg.match(/^▸\s*(\w+)/)?.[1] ?? null) : null)
/** The stage lines of the current run: from the last start of a run on. */
function currentRun(log) {
  const stages = []
  for (const l of log) {
    const s = stageOf(l)
    if (!s) continue
    if (s === 'ingest' || EDIT_STAGES.includes(s)) stages.length = 0
    stages.push({ stage: s === 'engine' ? 'ingest' : s, at: new Date(l.t).getTime() })
  }
  // One entry per stage: the first time it was reached.
  return stages.filter((x, i) => stages.findIndex((y) => y.stage === x.stage) === i)
}
const fmtDur = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? t('{s} s', { s }) : t('{m} min {s} s', { m: Math.floor(s / 60), s: s % 60 })
}
function renderSteps() {
  const box = $('#d-steps')
  const job = detail?.job
  const busy = job && (job.status === 'running' || job.status === 'queued')
  box.hidden = !busy
  if (!busy) return
  // A part waiting in line has not begun: its log is an earlier run's, not this one's (no steps, no time so far).
  const run = job.status === 'queued' ? [] : currentRun(detail.log ?? [])
  const seen = run.map((x) => x.stage)
  const edit = seen.length && EDIT_STAGES.includes(seen[0])
  let order = edit ? [seen[0], 'export', 'verify', 'report'] : RUN_ORDER.filter((s) => !['merge', 'wrap', 'review'].includes(s) || seen.includes(s) || (s === 'merge' && job.pieces))
  for (const s of seen) if (!order.includes(s)) order = [...order, s]
  const now = job.status === 'running' ? (job.stage === 'engine' ? 'ingest' : job.stage) : null
  const at = Object.fromEntries(run.map((x) => [x.stage, x.at]))
  const nowIdx = order.indexOf(now)
  box.innerHTML =
    order
      .map((s, i) => {
        const done = nowIdx > i || (nowIdx < 0 && seen.includes(s) && s !== now)
        const cls = s === now ? 'now' : done ? 'done' : ''
        const next = order.slice(i + 1).map((x) => at[x]).find(Boolean)
        const took = s === now && at[s] ? fmtDur(Date.now() - at[s]) : done && at[s] && next ? fmtDur(next - at[s]) : ''
        return `<li class="${cls}"><span>${esc(stageWord(s))}</span>${took ? `<span class="took">${esc(took)}</span>` : ''}</li>`
      })
      .join('') + (run.length ? `<li class="run-time">${esc(runSoFar(job, run[0].at))}</li>` : `<li class="run-time">${esc(verdictOf(job, detail.result).text)}</li>`)
}
/** A run's time so far, and, live, what the AI model has spent of its limit and (for the engineer) its turns of the budget. */
function runSoFar(job, since) {
  const bits = [t('{time} so far', { time: fmtDur(Date.now() - since) })]
  const u = job.usage
  const llm = state?.settings?.llm ?? {}
  if (u?.turns && level() === 'engineer') bits.push(t('turn {n} of {max}', { n: u.turns, max: llm.maxSteps ?? '?' }))
  if (u?.costKnown && u.cost > 0) bits.push(llm.maxCostUsd > 0 ? t('${cost} of ${limit} spent', { cost: u.cost.toFixed(2), limit: Number(llm.maxCostUsd).toFixed(2) }) : t('${cost} spent', { cost: u.cost.toFixed(2) }))
  return bits.join(' · ')
}
setInterval(() => {
  if (detail?.job?.status === 'running' && !document.hidden) renderSteps()
}, 1000)

/** The head of a job: name, sentence, buttons, bar, banners and steps; drawn again on every live update. */
function renderDetailHead() {
  const job = detail.job
  const result = detail.result
  $('#d-name').textContent = job.name
  showUpload()
  const v = verdictOf(job, result)
  $('#d-verdict').className = `verdict ${v.cls}`
  $('#d-verdict').textContent = v.text
  $('#d-sub').textContent = `${statusWord(job.status)}${job.stage && job.status === 'running' ? ` · ${stageWord(job.stage)}` : ''}${job.usage ? ` · ${tn(job.usage.turns, '{n} turn', '{n} turns')}` : ''}`
  const busy = ['running', 'queued'].includes(job.status)
  $('#d-progress').hidden = !busy
  $('#d-bar').style.width = `${job.progress || 2}%`
  $('#d-cancel').hidden = !busy
  // Pause a run at its next safe point; asked and not yet paused, Resume calls it off. A queued job moves up or down.
  $('#d-pause').hidden = !(job.status === 'running' && job.canPause)
  $('#d-pause').textContent = job.pausing ? t('Resume') : t('Pause')
  const at = job.status === 'queued' ? (state.queue?.order ?? []).indexOf(job.id) : -1
  $('#d-up').hidden = at < 1
  $('#d-down').hidden = at < 0 || at >= state.queue.order.length - 1
  // A job that starts under an open detail: no Build again, and no Delete while it runs; waiting, the banner builds.
  $('#d-retry').hidden = busy || job.status === 'waiting'
  renderRunChoices(job, detail?.result)
  $('#d-delete').hidden = job.status === 'running'
  renderVersions(job)
  // What was sent to the AI model (F9): for a part an AI model has worked on.
  $('#d-sent').hidden = !(job.usage || job.spent || /agent/.test(job.result?.route ?? ''))
  $('#d-dots').hidden = [...document.querySelectorAll('#d-dots .menu-list > button')].every((b) => b.hidden)
  diagLinks(job)
  $('#d-wait').hidden = job.status !== 'waiting'
  // A finished part can be edited by hand in Banana Scan's window (desktop); while it is open there, said, with the way back.
  $('#d-banana').hidden = !(window.scan2cad?.showEngine && FINISHED.includes(job.status) && !state.engineEdit)
  $('#d-banana-open').hidden = state.engineEdit?.job !== job.id
  // A part for the person's own AI agent (external.js), queued or not yet past modelling: how to hand it over.
  $('#d-agent').hidden = !(job.llm?.provider === 'external' && ['queued', 'running'].includes(job.status) && !AGENT_PAST.has(job.stage))
  // What the agent is doing (service state.agents, external.js): its calls so far and the last one's time; until its first, how to hand the part over.
  const ag = (state.agents ?? []).find((a) => a.job === job.id)
  const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  $('#d-agent-now').hidden = !ag
  $('#d-agent-now').textContent = !ag
    ? ''
    : ag.calls
      ? tn(ag.calls, 'Your AI agent is modelling this part: {n} call so far, the last at {time}.', 'Your AI agent is modelling this part: {n} calls so far, the last at {time}.', { time: clock(ag.lastCall) })
      : t('Ready for your AI agent since {time}: it has made no call yet.', { time: clock(ag.since) })
  $('#d-agent-ask').hidden = Boolean(ag?.calls)
  renderFailure(job)
  renderSteps()
  // While a run is under way, its activity is the thing to read, at either level.
  document.querySelector('[data-dtab="activity"]').classList.toggle('eng', FINISHED.includes(job.status))
  syncTabs()
  showHints(job)
  showPrepare(job)
  showCalipers(job)
  showTried(job)
}

function renderFailure(job) {
  const box = $('#d-fail')
  box.hidden = job.status !== 'failed'
  if (box.hidden) return
  const f = failureOf(job)
  box.innerHTML = `<b>${esc(f.title)}</b><span>${esc(f.next)}</span>
    <span class="fail-acts"><button type="button" class="${f.file ? '' : 'primary'}" data-fail="again">${esc(t('Try again'))}</button>${f.engine ? `<button type="button" data-fail="engine">${esc(t('Restart engine'))}</button>` : ''}${f.settings ? `<button type="button" data-fail="settings">${esc(t('Settings'))}</button>` : ''}</span>
    <details><summary>${esc(t('Details'))}</summary><pre>${esc(job.error ?? '')}</pre></details>`
}
$('#d-fail').addEventListener('click', async (e) => {
  const what = e.target.closest('button[data-fail]')?.dataset.fail
  if (!what || !detail) return
  if (what === 'settings') return openSettings('model')
  // A run the provider refused the key of kept its checkpoint (AUDIT Q4): trying again picks up there.
  if (what === 'again' && (detail.job.interrupted?.keyRefused || detail.job.interrupted?.keyMissing)) {
    return api(`/api/jobs/${detail.job.id}/resume`, { method: 'POST' })
      .then(() => select(detail.job.id))
      .catch(fail)
  }
  if (what === 'engine') {
    const b = e.target.closest('button')
    b.disabled = true
    b.textContent = t('Restarting…')
    try {
      await api('/api/engine/stop', { method: 'POST' })
      await api('/api/engine/start', { method: 'POST', body: '{}' })
      notify(t('The engine is running again.'))
    } catch (err) {
      fail(err)
    }
    b.disabled = false
    b.textContent = t('Restart engine')
    return refresh()
  }
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)
})

/** A side of the part as the scan advice names it (scanadvice.js SIDES): "the −Z side". */
function sideName(side) {
  return /^[-+][xyz]$/.test(side) ? t('the {axis} side', { axis: `${side[0] === '-' ? '−' : '+'}${side[1].toUpperCase()}` }) : side
}

/** One piece of scanning advice (scanadvice.js) in words: what the scan shows, its likely cause, what helps. */
function adviceHtml(a) {
  if (a.kind === 'noisy') {
    const what = tn(a.faces, '{n} face reads noisy: its points scatter {sigma} mm, against {rest} mm on the rest of the scan.', '{n} faces read noisy: their points scatter {sigma} mm, against {rest} mm on the rest of the scan.', { sigma: a.sigma, rest: a.rest })
    const help = a.sprayed ? t('The part was sprayed: a second light coat, or scanning closer and slower, may help.') : t("Shiny, dark or clear surfaces scatter the scanner's light. A light coat of scanning spray helps; give its thickness for the next scan and it is taken off.")
    return `<li>${esc(what)} ${esc(help)}${a.sprayed ? '' : ` <button type="button" class="link" id="d-advice-spray">${esc(t('Set the spray for the next scan'))}</button>`}</li>`
  }
  if (a.kind === 'missing') {
    const what = t('{pct} % of the part has no scan near it: the model filled it in.', { pct: a.pct })
    const sides = a.unseen?.length ? t('Not scanned: {sides}. The side a part stands on is never seen: scan it again turned over, and drop both scans together as one part, scanned in pieces.', { sides: a.unseen.map(sideName).join(', ') }) : ''
    const more = t('Deep holes and pockets need the scanner tilted into them; thin edges and inside corners, scanning closer.')
    return `<li>${esc(what)}${sides ? ` ${esc(sides)}` : ''} ${esc(more)}</li>`
  }
  return ''
}

/** The spray's thickness for the next scan, one click from the advice: its field shown (Simple too) and focused. */
function openSpray() {
  const d = $('#next-details')
  // A narrow window keeps the side folded away: opened over the page first.
  if (!d.getClientRects().length) setSideOpen(true)
  d.open = true
  $('#next-spray-wrap').classList.remove('eng')
  $('#next-spray').focus()
  d.scrollIntoView({ block: 'nearest' })
}

function renderDetail() {
  if (!detail) return
  const { job, result, files, log } = detail
  $('#empty').hidden = true
  $('#detail').hidden = false
  renderDetailHead()

  const st = []
  if (result?.review) st.push(stat(t('within ±{T} mm', { T: result.tolerance?.T }), `${result.review.withinT ?? '?'} %`))
  // The tolerable band beside T (AUDIT Q3), and the ideal band where T was widened past it.
  const bands = result?.bands
  if (bands?.ideal && Number(result.tolerance?.T) !== bands.ideal.mm) st.push(stat(t('within ±{T} mm, the ideal', { T: bands.ideal.mm }), `${bands.ideal.pct ?? '?'} %`))
  if (bands?.tolerable) st.push(stat(t('within ±{T} mm, tolerable', { T: bands.tolerable.mm }), `${bands.tolerable.pct ?? '?'} %`))
  const ang = result?.angles
  if (ang) st.push(stat(t('angles within ±{deg}°', { deg: ang.limitDeg }), ang.off ? tn(ang.off, '{n} off', '{n} off') : t('all')))
  if (result?.review?.rms !== undefined) st.push(stat(t('rms deviation'), `${result.review.rms} mm`))
  if (result?.route) st.push(stat(t('route'), result.route))
  if (result?.stl) st.push(stat('STL', result.stl.manifold ? t('watertight') : t('open edges')))
  if (result?.agent?.finish?.inferred?.length) st.push(stat(t('inferred regions'), String(result.agent.finish.inferred.length)))
  const u = job.usage || result?.agent?.usage
  if (u) st.push(stat(job.spent?.runs > 1 ? t('model turns, last run') : t('model turns'), `${u.turns}${u.costKnown && u.cost ? ` · $${u.cost.toFixed(2)}` : ''}`))
  // The part's whole spend, over every run and change.
  if (job.spent?.runs > 1) st.push(stat(t('model cost in all, {runs} runs and changes', { runs: job.spent.runs }), job.spent.costKnown ? `$${job.spent.cost.toFixed(2)}` : t('at least ${cost}', { cost: job.spent.cost.toFixed(2) })))
  if (job.status === 'changed') st.push(stat(t('changed after the build'), tn(result?.edits?.length ?? 0, '{n} change', '{n} changes')))
  // The scanner's error taken out of the scan (server calibration.js); the calipers' own scale goes before it.
  if (result?.calibration && !result.calibration.calipers) st.push(stat(t('scanner calibration'), result.calibration.name))
  $('#d-stats').innerHTML = st.join('')
  $('#d-stats').hidden = !st.length
  // Scan check warnings (scancheck.js): what in the scan itself may lead the model wrong, said before it models.
  const checks = result?.scanChecks ?? []
  // Scanning advice (scanadvice.js): faces that read noisy and the part's share with no scan near, with their likely causes.
  const advice = result?.scanAdvice ?? []
  $('#d-checks').hidden = (!checks.length && !advice.length) || job.status === 'running' || job.status === 'queued'
  $('#d-checks').innerHTML = [checks.length ? `<b>${esc(t('Scan check'))}</b><ul>${checks.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ul>` : '', advice.length ? `<b>${esc(t('Scanning advice'))}</b><ul>${advice.map(adviceHtml).join('')}</ul>` : ''].join('')
  if ($('#d-advice-spray')) $('#d-advice-spray').onclick = openSpray
  // Cut short when the app stopped: picked up from its checkpoint, or the change made again.
  const cut = job.interrupted
  $('#d-resume').hidden = !cut || job.status === 'running' || job.status === 'queued'
  if (cut && !$('#d-resume').hidden) {
    $('#d-resume').innerHTML = cut.keyRefused || cut.keyMissing
      ? `<span>${cut.keyMissing ? t('<b>No key is set</b> for the AI model. Set one in Settings → AI model: the run picks up where it stopped, its checkpoint kept.') : t('The AI provider <b>refused the key</b>. Set a new one in Settings → AI model: the run picks up where it stopped, its checkpoint kept.')}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.paused
      ? `<span>${t('This run is <b>paused</b>. Its checkpoint is kept: resume it to carry on from there.')}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Resume'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.cancelled
      ? `<span>${t('This run was <b>cancelled</b>. Its last checkpoint is kept, so the turns paid for are not lost.')}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.kind === 'edit'
        ? `<span>${
            cut.request?.instruction
              ? t('The app stopped before this change was made: <b>{instruction}</b>. The part is as it stood.', { instruction: esc(cut.request.instruction) })
              : t('The app stopped before this change was made. The part is as it stood.')
          }</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Make the change again'))}</button>`
        : `<span>${
            !cut.turns
              ? t('This run was <b>cut short</b> when the app stopped, before modelling began. Its last checkpoint is kept.')
              : cut.cost
                ? tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling, ${cost} spent. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling, ${cost} spent. Its last checkpoint is kept.', { cost: cut.cost.toFixed(2) })
                : tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling. Its last checkpoint is kept.')
          }</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
    const go = (p) => api(p, { method: 'POST' }).then(() => select(job.id)).catch(fail)
    $('#d-resume-go').onclick = () => go(`/api/jobs/${job.id}/resume`)
    if ($('#d-resume-again')) $('#d-resume-again').onclick = () => go(`/api/jobs/${job.id}/start`)
  }
  // A part so small it may be in inches, read as mm because the file did not say: offered, never done by itself.
  const hint = result?.unitsHint
  $('#d-units').hidden = !hint || job.status === 'running' || job.status === 'queued'
  if (hint) {
    $('#d-units').innerHTML = `<span>${t('This part is <b>{size} mm</b>, read as millimetres because the file does not say. If the file is in inches it is {inches} mm.', { size: hint.sizeMm.join(' × '), inches: hint.ifInches.join(' × ') })}</span> <button type="button" id="d-units-in">${esc(t('Build again in inches'))}</button>`
    $('#d-units-in').onclick = () => api(`/api/jobs/${job.id}/units`, { method: 'POST', body: JSON.stringify({ units: 'in' }) }).then(() => select(job.id)).catch(fail)
  }

  renderFiles(job, files)
  showViewer(job, files, result)
  showSections(job, result)
  showAssumptions(job, result)
  // A scan checked against the person's CAD part (server inspect.js): the part is theirs, not the app's to change.
  tabAvail.ask = FINISHED.includes(job.status) && !job.result?.inspect
  showTree(job)
  // The model from every side first, then the model on the scan, then the deviation map.
  const picRank = (n) => (/_model\.png$/i.test(n) ? 0 : /_views\.png$/i.test(n) ? 1 : 2)
  $('#d-images').innerHTML = files
    .filter((f) => /\.png$/i.test(f.name))
    .sort((a, b) => picRank(a.name) - picRank(b.name))
    .map((f) => `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}" target="_blank"><img loading="lazy" src="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?t=${Date.now()}" alt="${esc(f.name)}"></a>`)
    .join('')
  const summaryHas = !$('#d-checks').hidden || !$('#d-assume').hidden || $('#d-images').children.length > 0
  $('#d-summary-empty').hidden = summaryHas
  tabAvail.summary = summaryHas || FINISHED.includes(job.status)

  const rep = files.find((f) => /_REPORT\.md$/.test(f.name))
  tabAvail.report = Boolean(rep)
  $('#d-report').innerHTML = ''
  if (rep) fetch(`/api/jobs/${job.id}/out/${encodeURIComponent(rep.name)}`).then((r) => r.text()).then((md) => detail?.job?.id === job.id && ($('#d-report').innerHTML = mdToHtml(md)))
  syncTabs()

  const ol = $('#d-log')
  ol.innerHTML = ''
  log.forEach((l, i) => addLogLine(l, false, i))
  ol.scrollTop = ol.scrollHeight
}

/** One line of the activity: a stage in the app's words, a new run set apart by a rule. */
function addLogLine(l, scroll = true, index = null) {
  const ol = $('#d-log')
  const li = document.createElement('li')
  const s = stageOf(l)
  li.className = l.kind || ''
  if (s && (s === 'ingest' || EDIT_STAGES.includes(s)) && (index ?? ol.children.length) > 0) li.classList.add('run-start')
  li.innerHTML = `<time>${new Date(l.t).toLocaleTimeString()}</time>${l.kind === 'image' && l.file ? seenPicture(l.file) : esc(s ? `▸ ${stageWord(s)}` : l.msg)}`
  if (l.kind === 'image' && l.file) li.dataset.copy = `(picture) ${l.file}`
  li.classList.toggle('filtered', !logShows(li))
  const atBottom = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 40
  ol.appendChild(li)
  if (scroll && atBottom) ol.scrollTop = ol.scrollHeight
  countLog()
}

// The activity, filtered by kind (the steps, the model's notes, the tools it used, the errors), and copied as text.
const LOG_KINDS = { stage: ['stage'], thought: ['thought'], tool: ['tool', 'tool-error'], error: ['error', 'tool-error'], image: ['image'] }
/** A picture the model saw (saved in the job's agent folder), small in its line; a click opens it full size (AUDIT U13). */
function seenPicture(file) {
  const src = `/api/jobs/${encodeURIComponent(selected)}/seen/${encodeURIComponent(file)}`
  return `<a class="seen" href="${src}" target="_blank" title="${esc(t('Open full size'))}"><img loading="lazy" src="${src}" alt="${esc(t('A picture the model saw'))}"></a>`
}
const logShows = (li) => {
  const f = $('#log-filter').value
  return !f || LOG_KINDS[f].some((k) => li.classList.contains(k))
}
function countLog() {
  const shown = [...$('#d-log').children].filter((li) => !li.classList.contains('filtered')).length
  $('#log-count').textContent = tn(shown, '{n} line', '{n} lines')
}
$('#log-filter').onchange = () => {
  for (const li of $('#d-log').children) li.classList.toggle('filtered', !logShows(li))
  countLog()
}
$('#log-copy').onclick = async () => {
  const lines = [...$('#d-log').children].filter((li) => !li.classList.contains('filtered')).map((li) => `${li.querySelector('time')?.textContent ?? ''}  ${li.dataset.copy ?? li.textContent.replace(li.querySelector('time')?.textContent ?? '', '')}`)
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    notify(tn(lines.length, 'Copied {n} line.', 'Copied {n} lines.'))
  } catch (err) {
    fail(err)
  }
}

// A small Markdown renderer for the report: headings, tables, lists, bold.
function mdToHtml(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>')
  const out = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const logo = l.match(/^!\[([^\]]*)\]\((data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)\)$/)
    if (logo) {
      // The client's logo at the report's head (F13): a picture inside the file, nothing fetched.
      out.push(`<img class="report-logo" src="${logo[2]}" alt="${esc(logo[1])}">`)
      continue
    }
    if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length + 1
      out.push(`<h${n}>${inline(l.replace(/^#+ /, ''))}</h${n}>`)
    } else if (l.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++])
      i--
      const cells = (r) => r.split('|').slice(1, -1).map((c) => c.trim())
      const body = rows.filter((r) => !/^\|[-\s|]+\|$/.test(r))
      out.push(`<table>${body.map((r, k) => `<tr>${cells(r).map((c) => (k === 0 && rows[1] && /^\|[-\s|]+\|$/.test(rows[1]) ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`).join('')}</table>`)
    } else if (/^- /.test(l)) {
      const items = []
      while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2))
      i--
      out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`)
    } else if (l.trim()) out.push(`<p>${inline(l)}</p>`)
  }
  return out.join('')
}

// ------------------------------------------------------------------ what was sent to the AI model (AUDIT F9)
// The part's record of its AI model runs (server transcript.js), for a client who must know what left the
// building: what went to the model's provider, in order and with sizes, the pictures (served from /seen/),
// the model's answers marked as received, and whether the part's file names were kept out.
const sentDlg = $('#sent-dlg')
const charsText = (n) => (n == null ? '—' : n >= 1e6 ? t('{n} M characters', { n: (n / 1e6).toFixed(1) }) : n >= 1000 ? t('{n} k characters', { n: (n / 1000).toFixed(1) }) : tn(n, '{n} character', '{n} characters'))
const sentPre = (text) => (text ? `<pre class="sent-text">${esc(text)}</pre>` : '')
/** One line of the record: sent (up), received (down), or the run's own news (info). */
function sentLine(dir, title, size, body = '', cls = '') {
  const tag = dir === 'up' ? t('Sent') : dir === 'down' ? t('Received') : ''
  const head = `${tag ? `<span class="dir">${esc(tag)}</span>` : ''}<span class="what">${esc(title)}</span>${size ? `<span class="size">${esc(size)}</span>` : ''}`
  return `<li class="${dir} ${cls}" data-dir="${dir}">${body ? `<details><summary>${head}</summary>${body}</details>` : `<div class="sent-row">${head}</div>`}</li>`
}
function sentPictures(jobId, pictures, dir = 'up') {
  const sentN = pictures.filter((p) => p.sent).length
  const bytes = pictures.filter((p) => p.sent).reduce((n, p) => n + (p.bytes ?? 0), 0)
  const title = sentN === pictures.length ? tn(sentN, '{n} picture', '{n} pictures') : t('{sent} of {n} pictures', { sent: sentN, n: pictures.length })
  const thumbs = pictures
    .map((p) => {
      const cap = `${p.bytes ? fmtSize(p.bytes) : ''}${p.sent ? '' : ` · ${t('kept here, not sent')}`}`
      const img = p.file ? `<a href="/api/jobs/${encodeURIComponent(jobId)}/seen/${encodeURIComponent(p.file)}" target="_blank" rel="noopener"><img loading="lazy" src="/api/jobs/${encodeURIComponent(jobId)}/seen/${encodeURIComponent(p.file)}" alt="${esc(t('A picture of the part'))}"></a>` : `<span class="no-pic">${esc(t('not kept'))}</span>`
      return `<figure class="${p.sent ? '' : 'not-sent'}">${img}<figcaption>${esc(cap)}</figcaption></figure>`
    })
    .join('')
  return `<li class="${dir} pics" data-dir="${dir}" data-pics><div class="sent-row"><span class="dir">${esc(dir === 'up' ? t('Sent') : '')}</span><span class="what">${esc(title)}</span><span class="size">${esc(bytes ? fmtSize(bytes) : '')}</span></div><div class="thumbs">${thumbs}</div></li>`
}
function sentRun(run, i, jobId) {
  const s = run.start
  const L = []
  if (s) {
    const when = s.t ? new Date(s.t).toLocaleString() : ''
    const names = s.hiddenNames ? `<span class="tag on">${esc(t('File names kept out'))}</span>` : `<span class="tag">${esc(t('File names as they are'))}</span>`
    L.push(`<li class="run" data-dir="run"><b>${esc(s.instruction ? t('A change asked for') : t('The build'))}</b><span class="dim">${esc([when, s.model].filter(Boolean).join(' · '))}</span>${names}</li>`)
  } else {
    L.push(`<li class="run" data-dir="run"><b>${esc(i ? t('Run {n}', { n: i + 1 }) : t('The build'))}</b><span class="dim small">${esc(t("Recorded before the app kept everything it sent: the app's instructions, the part's details and its notes are not in this part of the record; the tool answers and pictures are."))}</span></li>`)
  }
  let turn = 0
  let req = null
  for (const it of run.items) {
    if (it.kind === 'system') L.push(sentLine('up', t("The app's instructions to the model"), charsText(it.chars), sentPre(it.text) + (s?.tools?.length ? `<p class="dim small">${esc(t('With the tools it may call: {tools}.', { tools: s.tools.join(', ') }))}${s.toolsChars ? ` ${esc(charsText(s.toolsChars))}` : ''}</p>` : '')))
    else if (it.kind === 'opening') L.push(sentLine('up', t("The part's details: the opening message"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'request') req = it
    else if (it.kind === 'reply') {
      turn++
      const calls = it.calls.map((c) => c.label).join(', ')
      const u = it.usage
      const size = u ? t('{in} tokens in, {out} out', { in: u.input != null ? Number(u.input).toLocaleString() : '—', out: u.output != null ? Number(u.output).toLocaleString() : '—' }) : charsText(it.chars)
      const reqLine = req ? `<p class="dim small">${esc(req.images ? t('Its request carried {chars} and {n} pictures: the instructions and the whole conversation so far.', { chars: charsText(req.chars), n: req.images }) : t('Its request carried {chars}: the instructions and the whole conversation so far.', { chars: charsText(req.chars) }))}</p>` : ''
      L.push(sentLine('down', calls ? t('Turn {n}: the model called {calls}', { n: turn, calls }) : t('Turn {n}: the model wrote', { n: turn }), size, sentPre(it.text) + reqLine))
      req = null
    } else if (it.kind === 'result') {
      const cut = it.text.length < it.chars ? `<p class="dim small">${esc(t('The record keeps the first {kept}; all {sent} were sent.', { kept: charsText(it.text.length), sent: charsText(it.chars) }))}</p>` : it.atLeast ? `<p class="dim small">${esc(t('The record keeps the first {kept}; more may have been sent.', { kept: charsText(it.text.length) }))}</p>` : ''
      L.push(sentLine('up', it.isError ? t('{tool}: refused, and why', { tool: it.tool }) : t('{tool}: its answer', { tool: it.tool }), `${it.atLeast ? '≥ ' : ''}${charsText(it.chars)}`, sentPre(it.text) + cut, it.isError ? 'refused' : ''))
    } else if (it.kind === 'pictures') L.push(sentPictures(jobId, it.pictures))
    else if (it.kind === 'note') L.push(sentLine('up', it.handoverAsk ? t("The app's note: the model's context was full, so it was asked for a handover") : t("The app's note"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'handover') L.push(sentLine('up', t("The model's handover, sent back with the part's details to start a fresh context"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'reviewer') {
      L.push(sentLine('up', t('To the second-opinion model, {model}', { model: it.model ?? '' }), charsText(it.chars), sentPre(it.system) + sentPre(it.text)))
      if (it.pictures?.length) L.push(sentPictures(jobId, it.pictures))
    } else if (it.kind === 'reviewerReply') L.push(sentLine('down', t('The second opinion'), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'fallback') L.push(sentLine('info', t('{from} failed ({reason}): {to} carried on from here, with the conversation so far', { from: it.from ?? '', reason: it.reason ?? '', to: it.to ?? '' }), ''))
    else if (it.kind === 'overflow') L.push(sentLine('info', t("The model's context overflowed: the conversation was shortened"), ''))
  }
  return L.join('')
}
async function openSent(jobId) {
  let d
  try {
    d = await api(`/api/jobs/${encodeURIComponent(jobId)}/transcript`)
  } catch (err) {
    return fail(err)
  }
  const n = d.totals
  const names = !d.runs.length ? '—' : n.hiddenNames ? t('Kept out') : d.runs.every((r) => r.start && !r.start.hiddenNames) ? t('As they are') : t('Kept out in some runs')
  $('#sent-sum').innerHTML = d.runs.length
    ? `<div class="stats">${stat(t('Requests to the model'), String(n.requests))}${stat(t('Text sent'), charsText(n.sentChars))}${stat(t('Pictures sent'), n.pictures ? `${n.pictures} · ${fmtSize(n.pictureBytes)}` : '0')}${stat(t('File names'), names)}</div>` +
      `<p class="dim small">${esc(n.requestKnown && n.requestChars ? t('Each piece is counted once above. Each request carries the instructions and the whole conversation so far: {chars} went to the provider in all.', { chars: charsText(n.requestChars) }) : t('Each piece is counted once above; each request carries the instructions and the whole conversation so far.'))}${n.picturesKept ? ` ${esc(tn(n.picturesKept, '{n} picture was kept here and not sent.', '{n} pictures were kept here and not sent.'))}` : ''}${d.cut ? ` ${esc(t('The record is long: only its last part is shown.'))}` : ''}</p>`
    : `<p>${esc(d.found ? t('Nothing was sent.') : t('No record: no AI model has worked on this part, or its record was cleaned up.'))}</p>`
  $('#sent-list').innerHTML = d.runs.map((r, i) => sentRun(r, i, jobId)).join('')
  $('#sent-raw').hidden = !d.found
  $('#sent-raw').href = `/api/jobs/${encodeURIComponent(jobId)}/transcript?download`
  $('#sent-filter').value = ''
  $('#sent-list').dataset.filter = ''
  if (!sentDlg.open) sentDlg.showModal()
}
$('#sent-filter').onchange = () => ($('#sent-list').dataset.filter = $('#sent-filter').value)
$('#sent-close').onclick = () => sentDlg.close()
$('#d-sent').onclick = () => detail && openSent(detail.job.id)

// ------------------------------------------------------------------ Settings → Report (AUDIT F13)
// The client's company and logo at the head of the inspection PDF and the report. The name is saved with the
// rest of the settings; the logo straight away, checked by the service (an image, 512 KB at most).
const LOGO_MAX = 512 * 1024
function fillBrand() {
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

// ------------------------------------------------------------------ dropping files

// ---- Uploads: each scan's progress in its line and over its detail; one
// that breaks off leaves nothing behind (its draft deleted for good).
const uploads = new Map() // job id → { name, loaded, total }
function upload(jobId, file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', `/api/jobs/${jobId}/files/${encodeURIComponent(file.name)}`)
    x.setRequestHeader('Content-Type', 'application/octet-stream')
    x.upload.onprogress = (e) => onProgress(e.loaded)
    x.onload = () => {
      if (x.status < 300) return resolve()
      let msg = x.statusText
      let body = null
      try {
        body = JSON.parse(x.responseText)
        msg = body.error || msg
      } catch {
        /* not JSON */
      }
      reject(isStale(x.status, body) ? staleError() : new Error(msg))
    }
    x.onerror = () => reject(new Error(t('The upload broke off.')))
    x.send(file)
  })
}
let uploadDrawn = 0
function showUpload() {
  const u = detail && uploads.get(detail.job.id)
  $('#d-upload').hidden = !u
  if (!u) return
  const pct = Math.floor((100 * u.loaded) / Math.max(1, u.total))
  $('#d-upload-text').textContent = t('Uploading {name}: {pct} %', { name: u.name, pct })
  $('#d-upload-bar').style.width = `${pct}%`
}

// A scan dropped before the engine was started: kept, and taken in once it is.
let heldFiles = null

async function submitFiles(fileList) {
  const files = [...fileList]
  if (!files.length) return
  if (!state.settings.engine.consent) {
    heldFiles = files
    const step = $('#setup-consent')
    step.scrollIntoView({ block: 'center', behavior: 'smooth' })
    step.classList.remove('attention')
    void step.offsetWidth
    step.classList.add('attention')
    notify(t('Start the engine first: your scan is kept, and goes in as soon as the engine starts.'))
    return
  }
  const all = files.filter((f) => /\.(stl|ply|obj|3mf|step|stp|asc|xyz|pts|pcd|ptx|las|laz|e57)$/i.test(f.name))
  if (!all.length) {
    notify(t('No scan among these files. Drop an STL, PLY, OBJ or 3MF.'), { bad: true })
    return
  }
  // One job per scan; sidecars (MTL, textures) go with the scan that shares their base name, else the first.
  const base = (n) => n.replace(/\.[^.]+$/, '').toLowerCase()
  // A STEP beside scans is the CAD part to check them against (server inspect.js): it goes with the scan of its
  // name, or with every scan when it is the only one. A STEP alone is a scan, as before.
  const isCad = (f) => /\.(step|stp)$/i.test(f.name)
  const cads = all.some((f) => !isCad(f)) ? all.filter(isCad) : []
  const scans = cads.length ? all.filter((f) => !isCad(f)) : all
  const cadFor = (scan) => cads.find((c) => base(c.name) === base(scan.name)) ?? (cads.length === 1 ? cads[0] : null)
  const purpose = $('#next-purpose').value
  if (purpose === 'inspect' && !scans.some(cadFor)) {
    notify(t('To check a scan against its CAD part, drop the STEP of the part with the scan.'), { bad: true })
    return
  }
  const desc = $('#next-desc').value.trim()
  const tol = $('#next-tol').value
  const spray = Number($('#next-spray').value) || 0
  const units = $('#next-units').value || null
  const checkAxes = $('#next-axes').checked
  const scanFrame = $('#next-frame').checked
  const hideNames = $('#next-hide').checked
  const mode = $('#next-broken').value
  const broken = mode ? { mode, clearanceMm: Number($('#next-clearance').value) } : null
  // Pieces of one part (its top and its underside, say): one job with every file, merged before modelling (server pieces.js).
  const pieces = $('#next-pieces').checked && scans.length > 1
  // Modelled by the person's own AI agent over the app's MCP server (external.js), in place of Settings' model.
  const agent = $('#next-agent').checked ? 'external' : null
  for (const scan of pieces ? scans.slice(0, 1) : scans) {
    // Sidecars only: a folder dropped whole may hold notes or other files the service would refuse.
    const sidecar = (f) => /\.(mtl|png|jpe?g|bmp|webp)$/i.test(f.name)
    const group = pieces ? files.filter((f) => scans.includes(f) || sidecar(f)) : [scan, ...files.filter((f) => !scans.includes(f) && sidecar(f) && (base(f.name) === base(scan.name) || scans.length === 1))]
    const cad = cadFor(scan)
    if (cad) group.push(cad)
    const name = pieces ? tn(scans.length - 1, '{name} and {n} more piece', '{name} and {n} more pieces', { name: scan.name }) : scan.name
    const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ ...nextDetails(), name, description: desc, tolerance: tol || null, sprayMm: spray || null, units, checkAxes, broken, scanFrame, hideNames, pieces, agent, purpose: cad ? 'inspect' : purpose === 'inspect' ? null : purpose }) })
    const u = { name: scan.name, loaded: 0, total: group.reduce((s, f) => s + f.size, 0) }
    uploads.set(job.id, u)
    await refresh()
    select(job.id)
    try {
      let before = 0
      for (const f of group) {
        await upload(job.id, f, (loaded) => {
          u.loaded = before + loaded
          // Redrawn a few times a second, not on every chunk.
          if (performance.now() - uploadDrawn > 250) {
            uploadDrawn = performance.now()
            showUpload()
            renderJobs()
          }
        })
        before += f.size
      }
      uploads.delete(job.id)
      await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
    } catch (err) {
      uploads.delete(job.id)
      await api(`/api/jobs/${job.id}?forever`, { method: 'DELETE' }).catch(() => {})
      if (selected === job.id) clearDetail()
      await refresh()
      throw new Error(t('{name} was not uploaded: {error}', { name: scan.name, error: err.message }), { cause: err })
    }
  }
  $('#next-desc').value = ''
  $('#next-tol').value = ''
  resetDetails()
  $('#next-spray').value = ''
  $('#next-units').value = ''
  $('#next-broken').value = ''
  $('#next-clearance-wrap').hidden = true
  $('#next-axes').checked = false
  $('#next-pieces').checked = false
  $('#next-frame').checked = state.settings?.pipeline?.keepScanFrame === true
  $('#next-hide').checked = state.settings?.privacy?.hideNames === true
  $('#next-agent').checked = state.settings?.pipeline?.ownAgent === true
  $('#next-details').open = false
  await refresh()
  if (selected) select(selected)
}

// Settings › AI model, "Add to Claude Desktop" (server mcpb.js): in the desktop app the extension is made and opened in
// Claude Desktop, which asks to install it; in a browser the link downloads it, to open there.
$('#s-agent-claude').onclick = async (e) => {
  if (!window.scan2cad?.addToClaude) return
  e.preventDefault()
  const out = $('#s-agent-claude-out')
  out.textContent = ''
  const r = await window.scan2cad.addToClaude().catch((err) => ({ error: err.message }))
  out.textContent = r?.ok ? t('Claude Desktop is asking to install it: say yes there.') : t('Claude Desktop did not open it ({error}). Is Claude Desktop installed? The extension is saved at {file}: open it from there, or add it by hand below.', { error: r?.error ?? '?', file: r?.file ?? '—' })
}

// ---- What the scans are for (ROADMAP C1; server settings pipeline.purpose): one question by the drop, remembered.
const PURPOSE_NOTES = {
  cad: mark('A STEP to open in your CAD program, and scripts that build it again with its history in FreeCAD and Fusion.'),
  print: mark('A 3MF to open in your slicer first, threads loosened to print, with the STEP beside it.'),
  inspect: mark('Drop the STEP of the part with its scan: the scan is checked against it, pass or fail, with a deviation map and a report.'),
  sheet: mark('The outline to cut, as a DXF of lines and arcs for a laser or waterjet, from a part of one thickness; a bent sheet’s blank, its bend lines marked.'),
}
function showPurpose() {
  const p = $('#next-purpose').value
  $('#purpose-note').textContent = PURPOSE_NOTES[p] ? t(PURPOSE_NOTES[p]) : ''
}
$('#next-purpose').onchange = () => {
  showPurpose()
  api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { purpose: $('#next-purpose').value } }) })
    .then((v) => {
      if (state.settings) state.settings.pipeline = { ...state.settings.pipeline, purpose: $('#next-purpose').value }
      return v
    })
    .catch(fail)
}

const drop = $('#drop')
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  document.body.classList.remove('dragging')
  droppedFiles(e.dataTransfer).then(submitFiles).catch(fail)
})
// Enter or Space on the drop area picks files, as a click does.
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    $('#file').click()
  }
})
// Dropping anywhere on the window works too; the drop area shows it will.
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  if ([...(e.dataTransfer?.types ?? [])].includes('Files')) document.body.classList.add('dragging')
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dragging')
})
window.addEventListener('drop', (e) => {
  document.body.classList.remove('dragging')
  if (e.target.closest?.('#drop')) return
  e.preventDefault()
  droppedFiles(e.dataTransfer).then(submitFiles).catch(fail)
})

/**
 * The files of a drop, a folder's own among them (PLAN UX-9): an OBJ dropped as the folder Revo Scan wrote, with
 * its MTL and textures, comes in whole. A folder's files one level down only; anything else as dropped.
 */
async function droppedFiles(dt) {
  const entries = [...(dt?.items ?? [])].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null))
  if (!entries.some((e) => e?.isDirectory)) return [...(dt?.files ?? [])]
  const fileOf = (entry) => new Promise((resolve) => entry.file(resolve, () => resolve(null)))
  const out = []
  for (const e of entries) {
    if (!e) continue
    if (e.isFile) out.push(await fileOf(e))
    else if (e.isDirectory) {
      const reader = e.createReader()
      for (;;) {
        const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])))
        if (!batch.length) break
        for (const f of batch) if (f.isFile) out.push(await fileOf(f))
      }
    }
  }
  return out.filter(Boolean)
}

// A reload or a close while a scan uploads would break it off: asked first (the desktop app asks in its own box).
window.addEventListener('beforeunload', (e) => {
  if (!uploads.size) return
  e.preventDefault()
  e.returnValue = ''
})
$('#file').addEventListener('change', (e) => {
  submitFiles(e.target.files)
    .catch(fail)
    .finally(() => (e.target.value = ''))
})

// ------------------------------------------------------------------ job buttons

// Cancel and Build again ask first when they would throw work away: a run's paid turns, a finished part's files.
$('#d-cancel').onclick = async () => {
  const job = detail?.job
  const turns = job?.usage?.turns ?? 0
  if (job?.status === 'running' && turns && !(await ask(tn(turns, 'Cancel this run after {n} turn of modelling? Its last checkpoint is kept: you can pick up from there.', 'Cancel this run after {n} turns of modelling? Its last checkpoint is kept: you can pick up from there.')))) return
  api(`/api/jobs/${selected}/cancel`, { method: 'POST' }).then(refresh).catch(fail)
}
$('#d-pause').onclick = () => {
  const job = detail?.job
  if (job) api(`/api/jobs/${job.id}/${job.pausing ? 'resume' : 'pause'}`, { method: 'POST' }).then(refresh).catch(fail)
}
for (const [btn, to] of [['#d-up', 'up'], ['#d-down', 'down']]) {
  $(btn).onclick = () => api('/api/queue/move', { method: 'POST', body: JSON.stringify({ id: selected, to }) }).then(refresh).catch(fail)
}

// ---- The queue strip over the list: shown while something builds, waits, or the queue is held. Building, it
// offers Pause (the part under way finishes first) and a menu to run the queue tonight or at a time; held, Resume;
// set for a time, Start now and the time counted down. The service holds and releases it (server jobs.js setQueue).
const Q_ICONS = {
  building: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  paused: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  scheduled: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
}
/** The time the queue was last set to start at, "HH:MM" (for "Run tonight"): 22:00 until one is chosen. */
function queueTime() {
  try {
    return /^\d{2}:\d{2}$/.test(localStorage.getItem('queueAt') ?? '') ? localStorage.getItem('queueAt') : '22:00'
  } catch {
    return '22:00'
  }
}
const clockText = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
/** How long until a time: "in 5 h 20 min", "in 12 min", "in under a minute". */
function untilText(iso) {
  const min = Math.ceil((Date.parse(iso) - Date.now()) / 60000)
  if (min <= 1) return t('in under a minute')
  return min < 60 ? t('in {m} min', { m: min }) : t('in {h} h {m} min', { h: Math.floor(min / 60), m: min % 60 })
}
function renderQueue() {
  const q = state.queue
  const strip = $('#q-strip')
  const running = state.jobs.find((j) => j.status === 'running') ?? null
  const waiting = q?.order?.length ?? 0
  const kind = !q ? null : q.runAt ? 'scheduled' : q.paused ? 'paused' : running || waiting ? 'building' : null
  strip.hidden = !kind || Boolean(chosen)
  if (strip.hidden) return
  strip.className = `q-strip ${kind}`
  $('#q-icon').innerHTML = Q_ICONS[kind]
  const at = q.runAt ? new Date(q.runAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
  if (kind === 'building') {
    $('#q-title').textContent = t('Building {name}', { name: running?.name ?? '' })
    $('#q-sub').textContent = waiting ? tn(waiting, '{n} more waiting', '{n} more waiting') : t('Nothing else waiting')
  } else if (kind === 'paused') {
    $('#q-title').textContent = waiting ? tn(waiting, 'Paused · {n} waiting', 'Paused · {n} waiting') : t('Paused')
    $('#q-sub').textContent = running ? t('{name} finishes first; nothing new starts until you resume.', { name: running.name }) : t('Nothing new starts until you resume.')
  } else {
    $('#q-title').textContent = waiting ? tn(waiting, '{n} part starts at {time}', '{n} parts start at {time}', { time: at }) : t('The queue starts at {time}', { time: at })
    // The desktop app keeps the computer awake while parts wait (desktop/runstate.cjs PowerHold).
    $('#q-sub').textContent = [untilText(q.runAt), running ? t('{name} finishes first', { name: running.name }) : '', waiting && desktop ? t('the computer is kept awake') : ''].filter(Boolean).join(' · ')
  }
  const main = $('#q-main')
  main.textContent = kind === 'building' ? t('Pause') : kind === 'paused' ? t('Resume') : t('Start now')
  main.title = kind === 'building' ? (running ? t('The part being built finishes; nothing new starts until you resume') : '') : ''
  main.dataset.act = kind === 'building' ? 'pause' : 'resume'
  const tonight = queueTime()
  const hour = Number(tonight.slice(0, 2))
  $('#q-tonight').textContent = hour >= 17 || hour < 5 ? t('Run tonight at {time}', { time: clockText(tonight) }) : t('Run at {time}', { time: clockText(tonight) })
  $('#q-tonight').hidden = kind === 'scheduled' && q.runAt && at === clockText(tonight)
  $('#q-at').textContent = kind === 'scheduled' ? t('Change the time…') : t('Start at a time…')
  $('#q-pause').hidden = kind !== 'scheduled'
  $('#q-pause').textContent = t('Hold without a time')
  $('#q-resume').hidden = true
}
/** The queue held, released or set for a time; the strip drawn from the answer. */
function setQueue(body) {
  return api('/api/queue', { method: 'POST', body: JSON.stringify(body) })
    .then((q) => ((state.queue = q), renderQueue()))
    .catch(fail)
}
function holdUntil(hhmm) {
  try {
    localStorage.setItem('queueAt', hhmm)
  } catch {
    /* asked again next time */
  }
  return setQueue({ runAt: hhmm })
}
$('#q-main').onclick = () => setQueue($('#q-main').dataset.act === 'pause' ? { paused: true } : { paused: false })
$('#q-pause').onclick = () => setQueue({ paused: true })
$('#q-tonight').onclick = () => holdUntil(queueTime())
$('#q-at').onclick = async () => {
  const hhmm = await ask(t('Start the queue at (today, or tomorrow if that time has passed):'), { input: queueTime(), inputType: 'time', ok: t('Hold until then') })
  if (hhmm && /^\d{1,2}:\d{2}$/.test(hhmm)) holdUntil(hhmm.padStart(5, '0'))
}
menu($('#q-menu'))
// The countdown and "in N min" kept current.
setInterval(() => {
  if (state?.queue?.runAt && !document.hidden) renderQueue()
}, 30_000)

$('#d-retry').onclick = async () => {
  const job = detail?.job
  const ai = state.settings?.pipeline?.useLlm
  if ((job?.outputs ?? []).length && !(await ask(ai ? t('Build this part again? Its STEP, STL and report are replaced, and the AI model is paid for again.') : t('Build this part again? Its STEP, STL and report are replaced.'), { ok: t('Build again') }))) return
  api(`/api/jobs/${selected}/start`, { method: 'POST' }).then(() => select(selected)).catch(fail)
}
// Delete at once, with Undo: the job waits in the trash for a week (server jobs.js).
$('#d-delete').onclick = async () => {
  const job = detail?.job
  if (!job) return
  try {
    await api(`/api/jobs/${job.id}`, { method: 'DELETE' })
  } catch (e) {
    // Refused (the job is running): say so, and leave the job on screen.
    return fail(e)
  }
  clearDetail()
  await refresh()
  notify(t('Deleted “{name}”. It is kept in the trash for a week.', { name: job.name }), { action: { label: t('Undo'), run: () => restoreJobs([job.id]) } })
}
// A new name for the part: from the ⋯ menu, or a double click on its name.
async function renameJob() {
  const job = detail?.job
  if (!job) return
  const name = await ask(t('A new name for this part:'), { input: job.name, ok: t('Rename') })
  if (name === null || !name.trim() || name.trim() === job.name) return
  try {
    detail.job = await api(`/api/jobs/${job.id}/name`, { method: 'POST', body: JSON.stringify({ name }) })
    renderDetailHead()
    refresh()
  } catch (err) {
    fail(err)
  }
}
$('#d-rename').onclick = renameJob
$('#d-name').ondblclick = renameJob
$('#d-name').title = t('Double-click to rename')
// "Try it with a sample part" (server sample.js): the made-up plate, built as any scan is.
$('#try-sample').onclick = async (e) => {
  const b = e.currentTarget
  b.disabled = true
  try {
    const job = await api('/api/sample', { method: 'POST' })
    await refresh()
    select(job.id)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

// ------------------------------------------------------------------ setup

// The setup wizard (setup.html) in this window, back here when it is done.
const openSetup = (choice) => (location.href = `/setup.html?back${choice ? `&choice=${choice}` : ''}`)
$('#setup-local').onclick = () => openSetup('local')
$('#setup-cloud').onclick = () => openSetup('cloud')
$('#l-setup').onclick = () => openSetup()
$('#l-refresh').onclick = () => loadLocal(true)
$('#setup-skip-model').onclick = async () => {
  try {
    localStorage.setItem('skipModel', '1')
  } catch {
    /* the setting says it too */
  }
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { useLlm: false } }) })
  refresh()
}
$('#setup-consent-btn').onclick = async () => {
  $('#setup-consent-msg').textContent = t('Starting… (the first start takes a few seconds)')
  try {
    await api('/api/engine/start', { method: 'POST', body: JSON.stringify({ consent: true }) })
    $('#setup-consent-msg').textContent = ''
  } catch (err) {
    $('#setup-consent-msg').textContent = err.message
  }
  await refresh()
  // A scan dropped before: in now.
  if (heldFiles && state.settings.engine.consent) {
    const files = heldFiles
    heldFiles = null
    submitFiles(files).catch(fail)
  }
}

// ------------------------------------------------------------------ settings
// Every field applies on Save, which closes the dialog; Cancel, ✕ and Esc ask
// before dropping changes. Load list keeps only the key it needs, Restart
// engine only the engine's fields; the tests say they save.

const dlg = $('#settings')
let snapshot = null
function fillProviders(sel, value, { skip = [] } = {}) {
  sel.innerHTML = Object.entries(state.providers)
    .filter(([id]) => !skip.includes(id))
    .map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`)
    .join('')
  sel.value = skip.includes(value) ? Object.keys(state.providers).find((id) => !skip.includes(id)) : value
}
/** Where a provider's key is kept, in words: the system's secure store, plain text, the environment, or locked. */
function keyState(k, p) {
  const where = {
    system: state.settings.vault ? t('encrypted by {vault}', { vault: state.settings.vault }) : t('encrypted by the system'),
    plain: t('written as plain text in settings.json: this system has no secure store'),
    env: t('from the environment'),
  }
  if (k?.storage === 'locked') {
    return k.hasKey
      ? t("a saved key this computer's secure store cannot open (saved by another user or computer); using …{last4} from the environment meanwhile: paste it again", { last4: k.last4 })
      : t("a saved key this computer's secure store cannot open (saved by another user or computer): paste it again")
  }
  if (k?.hasKey) {
    const saved = t('saved key …{last4}, {where}', { last4: k.last4, where: where[k.storage] ?? t('saved') })
    // The key goes wherever the address says: said when it is not the provider's own (AUDIT S9).
    return k.addressNotOwn ? `${saved}. ${t('It is sent to {address}, not {provider}’s own address: check that is where you mean it to go.', { address: k.baseUrl, provider: p.label })}` : saved
  }
  return p.keyUrl ? t('get one from your provider') : ''
}
function showProviderFields() {
  const id = $('#s-provider').value
  const p = state.providers[id]
  const k = state.settings.keys[id]
  // On this computer: the local panel instead of keys and model lists.
  $('#s-local').hidden = !p.local
  $('#s-cloud').hidden = Boolean(p.local)
  // Effort reaches Claude (output_config.effort) and OpenAI itself (reasoning_effort, llm.js), no other provider.
  $('#s-effort-wrap').hidden = p.kind !== 'anthropic' && id !== 'openai'
  if (p.local) {
    if (localData) renderLocal()
    else loadLocal()
  }
  $('#s-key-wrap').hidden = !p.needsKey && id !== 'custom'
  $('#s-key').value = ''
  $('#s-key-state').textContent = keyState(k, p)
  $('#s-base').value = k?.baseUrl || p.baseUrl
  $('#s-base-wrap').hidden = !['custom', 'ollama', 'lmstudio'].includes(id) && !$('#s-base').value.includes('localhost')
  $('#s-model').placeholder = p.defaultModel ? t('default: {model}', { model: p.defaultModel }) : t('pick from the list or type a model id')
  // Another provider's list no longer applies.
  if (pickers.s) {
    pickers.s.box.hidden = true
    pickers.s.note.textContent = ''
  }
}
function openSettings(tab = 'model') {
  const s = state.settings
  fillProviders($('#s-provider'), s.llm.provider)
  fillProviders($('#r-provider'), s.reviewer.provider, { skip: ['local'] })
  fillProviders($('#f-provider'), s.fallback.provider, { skip: ['local'] })
  $('#s-usellm').checked = s.pipeline.useLlm
  $('#s-model').value = state.providers[s.llm.provider]?.local ? '' : s.llm.model
  $('#s-steps').value = s.llm.maxSteps
  $('#s-spend').value = s.llm.maxCostUsd ?? 5
  $('#s-effort').value = s.llm.effort
  $('#s-vision').checked = s.llm.vision
  $('#s-seed').checked = s.pipeline.seedFromRoute === true
  $('#s-hide-names').checked = s.privacy?.hideNames === true
  $('#s-datadir').textContent = state.configDir
  $('#r-enabled').checked = s.reviewer.enabled
  $('#r-model').value = s.reviewer.model
  $('#f-enabled').checked = s.fallback.enabled
  $('#f-model').value = s.fallback.model
  $('#f-cloud').checked = s.fallback.cloudOk === true
  $('#p-tol').value = s.pipeline.defaultTolerance ?? ''
  $('#p-maxtri').value = s.pipeline.maxTriangles
  $('#p-holes').value = s.pipeline.fillHolesUnderMm
  $('#p-islands').checked = s.pipeline.removeIslands
  $('#p-markers').checked = s.pipeline.removeMarkers !== false
  $('#p-stl').checked = s.pipeline.exportStl
  $('#p-3mf').checked = s.pipeline.export3mf !== false
  $('#p-frame').checked = s.pipeline.keepScanFrame === true
  // The person's own AI agent over the app's MCP server: how to add it, worked out by the service for this install.
  $('#s-agent-cmd').textContent = state.mcp?.claudeCode ?? ''
  $('#s-agent-json').textContent = state.mcp?.desktop ?? ''
  $('#s-agent-default').checked = s.pipeline.ownAgent === true
  $('#p-clear').value = s.pipeline.printClearanceMm ?? 0.15
  fillChoices(s)
  $('#e-show').checked = s.engine.showWindow
  $('#e-browser').value = s.engine.browserPath
  $('#e-browser-wrap').hidden = desktop
  $('#i-enabled').checked = s.inbox.enabled
  $('#i-folder').value = s.inbox.folder
  $('#i-folder').placeholder = state.inbox.folder
  $('#i-browse').hidden = !window.scan2cad?.pickFolder
  $('#i-results').value = s.inbox.results ?? ''
  $('#i-results-browse').hidden = !window.scan2cad?.pickFolder
  $('#i-close').value = s.ui?.onClose ?? 'ask'
  $('#i-close-wrap').hidden = !desktop
  $('#s-mouse').innerHTML = Object.entries(MOUSE_STYLES).map(([id, m]) => `<option value="${id}">${esc(m.label)}</option>`).join('')
  $('#s-mouse').value = mouseStyle()
  showMouseStyle()
  $('#s-test-out').textContent = ''
  $('#r-test-out').textContent = ''
  $('#e-msg').textContent = ''
  $('#s-saved').textContent = ''
  showProviderFields()
  syncUseLlm()
  fillLanguages()
  fillBrand()
  fillCleanup()
  fillUpdates()
  setTab(tab)
  snapshot = collectSettings()
  if (!dlg.open) dlg.showModal()
}
/** "Use an AI model" off: the provider, key, model and the like stay as set, quiet, until it is on again (PLAN UX-9). */
function syncUseLlm() {
  const on = $('#s-usellm').checked
  for (const el of [$('#s-provider').closest('label'), $('#s-local'), $('#s-cloud'), $('#s-vision').closest('label'), $('#s-seed').closest('label'), $('#s-steps').closest('.two'), $('#f-wrap'), $('#s-test').closest('.row')]) if (el) el.inert = !on
}
$('#s-usellm').addEventListener('change', syncUseLlm)

// Settings → Inbox → Browse… (desktop, PLAN UX-6): the system's folder picker.
// Settings → Inbox → the results folder's Browse… (desktop).
$('#i-results-browse').onclick = async () => {
  const f = await window.scan2cad?.pickFolder?.($('#i-results').value.trim() || $('#i-folder').value.trim() || state.inbox.folder)
  if (!f) return
  $('#i-results').value = f
  $('#i-results').dispatchEvent(new Event('input', { bubbles: true }))
}
$('#i-browse').onclick = async () => {
  const f = await window.scan2cad?.pickFolder?.($('#i-folder').value.trim() || state.inbox.folder)
  if (!f) return
  $('#i-folder').value = f
  $('#i-folder').dispatchEvent(new Event('input', { bubbles: true }))
}

// Back to defaults (PLAN UX-9): every setting as the app came, but keys, the model chosen, the inbox, presets, the
// report's name and logo, the language and the level. Asked first; applied at once.
$('#s-defaults').onclick = async () => {
  if (!(await ask(t('Put the settings back as the app came? Your keys, the AI model chosen, the inbox, your presets, the report’s name and logo and the language stay as they are.'), { ok: t('Back to defaults'), danger: true }))) return
  try {
    await api('/api/settings/reset', { method: 'POST' })
    await refresh()
    openSettings(document.querySelector('.tabs button.on')?.dataset.tab ?? 'model')
    notify(t('The settings are back to their defaults.'))
  } catch (err) {
    fail(err)
  }
}

function setTab(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab)
    b.setAttribute('aria-selected', String(b.dataset.tab === tab))
  })
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== tab))
  if (tab === 'storage') loadStorage()
  if (tab === 'printers') loadPrinters()
  if (tab === 'updates') loadUpdates()
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)))
$('#s-provider').onchange = showProviderFields
$('#btn-settings').onclick = () => openSettings()

const dirty = () => snapshot && JSON.stringify(collectSettings()) !== JSON.stringify(snapshot)
async function closeSettings() {
  if (dirty() && !(await ask(t('Close without saving your changes?'), { ok: t('Discard changes') }))) return
  dlg.close()
}
$('#s-close').onclick = closeSettings
$('#s-cancel').onclick = closeSettings
dlg.addEventListener('cancel', (e) => {
  e.preventDefault()
  closeSettings()
})

// Settings → Storage (AUDIT F12): the parts and the local AI models by size, and the clean-up rules (jobs.js cleanJobs),
// saved with the rest of the settings; "Clean up now" applies the rules as they stand in the form, after saying what goes.
const CLEAN_KINDS = ['transcripts', 'pictures', 'checkpoints', 'readings', 'versions', 'inputs']
let storage = null
function fillCleanup() {
  const c = state.settings.cleanup ?? {}
  $('#c-enabled').checked = c.enabled === true
  $('#c-days').value = c.days ?? 30
  for (const k of CLEAN_KINDS) $(`#c-${k}`).checked = c[k] === true
  $('#c-msg').textContent = ''
}
function cleanupRules() {
  const days = Math.round(Number($('#c-days').value))
  return { enabled: $('#c-enabled').checked, days: days >= 1 ? Math.min(days, 3650) : 30, ...Object.fromEntries(CLEAN_KINDS.map((k) => [k, $(`#c-${k}`).checked])) }
}
const bytesText = (n) => (!n ? '—' : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : fmtSize(n))
async function loadStorage() {
  $('#st-sum').textContent = t('Adding up…')
  try {
    storage = await api('/api/storage')
  } catch (err) {
    $('#st-sum').textContent = err.message
    return
  }
  renderStorage()
  if (localData) renderStorageModels()
  else {
    $('#st-models').innerHTML = `<tr><td class="dim">${esc(t('Looking…'))}</td></tr>`
    if (!localLoading) loadLocal().then(renderStorageModels)
  }
}
function renderStorage() {
  const s = storage
  if (!s) return
  $('#st-sum').textContent = [
    t('Parts use {size} in {folder}.', { size: bytesText(s.total), folder: s.folder }),
    s.free != null ? t('{size} free on that disk.', { size: bytesText(s.free) }) : '',
    s.trash ? t('The trash holds {size}, emptied after a week.', { size: bytesText(s.trash) }) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const rules = cleanupRules()
  const working = (j) => CLEAN_KINDS.filter((k) => rules[k]).reduce((n, k) => n + (j.kinds?.[k] ?? 0), 0)
  const old = (j) => j.ended && Date.now() - Date.parse(j.ended) > rules.days * 864e5
  $('#st-jobs').innerHTML = s.jobs.length
    ? `<tr><th>${esc(t('Part'))}</th><th>${esc(t('Finished'))}</th><th class="num">${esc(t('Size'))}</th><th class="num" title="${esc(t('What the clean-up, as set above, takes from the part once it is old enough'))}">${esc(t('Clean-up takes'))}</th></tr>` +
      s.jobs
        .map(
          (j) =>
            `<tr><td class="nm"><button type="button" class="link" data-st-job="${esc(j.id)}" title="${esc(j.name)}">${esc(j.name)}</button></td><td class="nowrap">${j.ended ? esc(new Date(j.ended).toLocaleDateString()) : '—'}</td><td class="num">${bytesText(j.bytes)}</td><td class="num ${old(j) ? '' : 'dim'}">${bytesText(working(j))}</td></tr>`,
        )
        .join('')
    : `<tr><td class="dim">${esc(t('No parts yet.'))}</td></tr>`
}
function renderStorageModels() {
  if ($('[data-pane="storage"]').hidden) return
  // A model the built-in runner found in another app's folder (LM Studio's) is that app's too: listed, and counted, once.
  const all = localData?.installed ?? []
  const list = all
    .filter((m) => !(m.runtime === 'builtin' && m.source !== 'downloaded' && all.some((o) => o.runtime !== 'builtin' && o.name === m.name)))
    .sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0))
  $('#st-models').innerHTML = list.length
    ? list
        .map(
          (m) =>
            `<tr><td class="nm" title="${esc(m.name)}">${esc(m.name)}</td><td class="nowrap dim">${esc(m.source === 'downloaded' ? t('downloaded here') : m.source ?? localData.runtimes?.[m.runtime]?.label ?? m.runtime)}</td><td class="num">${bytesText(m.sizeBytes)}</td><td class="num">${m.source === 'downloaded' ? `<button type="button" class="ghost small danger" data-st-remove="${esc(m.id)}">${esc(t('Remove'))}</button>` : ''}</td></tr>`,
        )
        .join('')
    : `<tr><td class="dim">${esc(localData?.error ?? t('No local AI models on this computer.'))}</td></tr>`
}
$('[data-pane="storage"]').addEventListener('change', (e) => {
  if (e.target.closest('#c-days, .st-kinds')) renderStorage()
})
$('[data-pane="storage"]').addEventListener('click', async (e) => {
  const job = e.target.closest('[data-st-job]')?.dataset.stJob
  const model = e.target.closest('[data-st-remove]')?.dataset.stRemove
  if (job) {
    await closeSettings()
    if (!dlg.open) select(job)
  } else if (model && (await ask(t('Remove this model from this computer?'), { danger: true }))) {
    try {
      await api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: model }) })
      await loadLocal(true)
      renderStorageModels()
    } catch (err) {
      fail(err)
    }
  }
})
$('#c-now').onclick = async () => {
  const { enabled: _on, ...rules } = cleanupRules()
  const msg = $('#c-msg')
  msg.textContent = ''
  try {
    const dry = await api('/api/cleanup', { method: 'POST', body: JSON.stringify({ ...rules, dryRun: true }) })
    if (!dry.files) {
      msg.textContent = t('Nothing to clean up: no part finished more than {days} days ago has those files.', { days: rules.days })
      return
    }
    const what = { files: tn(dry.files, '{n} working file', '{n} working files'), parts: tn(dry.jobs.length, '{n} part', '{n} parts'), size: bytesText(dry.bytes) }
    if (!(await ask(t('Move {files} of {parts} to the trash ({size})? They wait there for a week.', what), { ok: t('Clean up') }))) return
    const done = await api('/api/cleanup', { method: 'POST', body: JSON.stringify(rules) })
    msg.textContent = t('{size} moved to the trash.', { size: bytesText(done.bytes) })
    loadStorage()
  } catch (err) {
    msg.textContent = err.message
  }
}

// Help on the page: the app's diagnostics bundle (AUDIT U15; the desktop has it in its Help menu too), and the storage view.
menu($('#help-menu'))
$('#h-storage').onclick = () => openSettings('storage')

// ---- Help › Guide and What's new (ROADMAP C6, PLAN UX-7): the app explained in a few short topics, and after an
// update the changelog's section for this version (server whatsnew.js), offered once.
const GUIDE = [
  [mark('Scanning for a good result'), mark('Shiny, dark or clear parts scan badly: a light coat of scanning spray helps (give its thickness under Details, and it is taken off). Scan every side, or scan it in pieces and tick "These scans are one part, scanned in pieces". Overlap the passes, and keep the turntable and putty out of the scan, or cut them away under Prepare. MetroY marker dots are found and filled for you.')],
  [mark('Drop a scan, say what it is for'), mark('Drop an STL, PLY, OBJ, 3MF or a point cloud. "What is it for?" sets the file each part leads with: a STEP to edit in CAD, a 3MF to print, a check against its CAD part, or the outline to cut from sheet. Drop a STEP of the part with the scan, and the scan is checked against it instead of modelled.')],
  [mark('Good match, Close, Needs a look'), mark('The share of the scan within ±T of the part: T is the tolerance, from the process or as you set it. The deviation colours show where they differ: red where the scan stands outside the part (the part is too small there), blue where it lies inside. Amber is surface the scanner never saw, inferred.')],
  [mark('Changing a sketch'), mark('Under Features, “Edit the sketch” beside a sketch (Engineer) opens its lines, arcs and circles over the scan’s cut, green where it lies within the tolerance. Drag them, draw new ones, trim, round corners, put a piece on the scan, give relations and dimensions. Done keeps it with the other changes until “Update the part”.')],
  [mark('Trying numbers live'), mark('Under Features, switch on Live (Engineer): the part stays open, and each number you change shows in the 3D view in its colours against the scan, with the fit before and after. Nothing is kept or exported until “Update the part”. A change that would leave out a feature is refused, and says why.')],
  [mark('Changing the part'), mark('Under Features every number can be changed: "Try it first" measures what it does to the fit and keeps nothing, "Update the part" makes it. Add a round, a chamfer or a hole there by picking on the part. With an AI model set up, "Ask for a change" takes it in your words. "Back to the part as built" undoes every change.')],
  [mark('Telling the app what the scan cannot'), mark('Hints, in the 3D view: a feature said in words ("a Ø8 bore, through"), an area to ignore, a plane the part is symmetric about. Prepare keeps only the scan inside a box, leaves out what you brush or lasso over (putty, a clamp), and smooths it. Both are used by the next build.')],
  [mark('Size and units'), mark('A file that does not say its units is read in millimetres; a part under 8 mm is offered in inches. To correct the size from the real part, measure a length in Measure, type what calipers read, and build again: the scan is scaled to it.')],
  [mark('Into your CAD program'), mark('The STEP opens anywhere. The FreeCAD macro, the Fusion script and the SOLIDWORKS macro build the part again with its history and parameters; what they cannot build is named, and the STEP holds it. Faces (Engineer) shows the flat and round faces the app read off the scan.')],
  [mark('In Fusion, without running scripts'), mark('Download the Fusion add-in below and unpack it. In Fusion, open Utilities › Add-Ins › Scripts and Add-Ins, choose + and the unpacked Scan2CAD folder, and run it. "Build a Scan2CAD part" then lists the finished parts of this app while it is open and builds one in the open design; "Update Scan2CAD parts" builds again those that have changed here.'), { href: '/api/fusion/addin', label: mark('Download the Fusion add-in') }],
  [mark('Your own AI agent'), mark('Claude Code, Claude Desktop or another MCP client can model parts on your own subscription. Settings › AI model has the command for Claude Code and "Add to Claude Desktop". Tick "Model it with your own AI agent" for a scan, and ask your agent to take it up.')],
  [mark('What stays on this computer'), mark('The scans, the parts and the engine stay here. An AI model in the cloud reads measurements, pictures of the part and the file names (Settings can hide the names). The built-in route sends nothing anywhere; your own agent reads what it asks for, in its own app, on your account.')],
]

async function openGuide() {
  $('#guide-title').textContent = t('Guide')
  $('#guide-body').innerHTML = GUIDE.map(([h, p, a]) => `<h3>${esc(t(h))}</h3><p>${esc(t(p))}</p>${a ? `<p><a href="${a.href}" download>${esc(t(a.label))}</a></p>` : ''}`).join('')
  $('#guide-about').textContent = t('Scan2CAD Local {version}. Its engine is {engine}, under the GNU AGPL v3; the third-party notices are in the app.', { version: state?.version ?? '?', engine: state?.engine?.version ? `Banana Scan ${state.engine.version}` : 'Banana Scan' })
  $('#guide-dlg').showModal()
}

/** A changelog item as the page shows it: **bold** and `code` kept, the rest as text. */
function itemHtml(md) {
  return esc(md)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

async function openWhatsNew() {
  const w = await api('/api/whatsnew').catch(() => null)
  $('#guide-title').textContent = t("What's new in {version}", { version: w?.version ?? state?.version ?? '' })
  $('#guide-body').innerHTML = w?.items?.length ? `<ul>${w.items.map((i) => `<li>${itemHtml(i)}</li>`).join('')}</ul>` : `<p>${esc(t('Nothing is listed for this version.'))}</p>`
  $('#guide-about').textContent = w?.date ? t('Released {date}. The changes are listed as written, in English.', { date: w.date }) : t('The changes are listed as written, in English.')
  $('#guide-dlg').showModal()
}
/** Help › Keyboard: the app's keys, and the 3D view's as the chosen program has them. */
function openKeys() {
  const m = MOUSE_STYLES[mouseStyle()]
  const table = (rows) => `<table class="keys"><tbody>${rows.map(([keys, what]) => `<tr><th><kbd>${esc(t(keys))}</kbd></th><td>${esc(t(what))}</td></tr>`).join('')}</tbody></table>`
  $('#guide-title').textContent = t('Keyboard')
  $('#guide-body').innerHTML = `${table(SHORTCUTS)}<h3>${esc(t('In the 3D view, as in {program}', { program: m.label }))}</h3>${table(m.keys)}`
  $('#guide-about').textContent = ''
  $('#guide-dlg').showModal()
}
$('#h-guide').onclick = () => openGuide()
$('#h-keys').onclick = () => openKeys()
$('#h-new').onclick = () => openWhatsNew().catch(fail)

/** After an update: What's new offered once, in a quiet note; the first start only remembers the version. */
function offerWhatsNew() {
  const v = state?.version
  if (!v) return
  let seen
  try {
    seen = localStorage.getItem('scan2cad.seenVersion')
    localStorage.setItem('scan2cad.seenVersion', v)
  } catch {
    return
  }
  if (seen && seen !== v) notify(t('Updated to {version}. Help › What\'s new says what changed.', { version: v }))
}

// Settings → Updates (AUDIT F1): what the desktop app's update check found, the switch that turns it off, and the
// feed's address. The app itself checks, downloads and installs (desktop/updates.cjs); in a browser on the service
// alone there is no such tab.
const updatesApi = window.scan2cad?.updates ? window.scan2cad : null
let updateState = null
if (updatesApi) document.querySelector('.tabs [data-tab="updates"]').hidden = false
function fillUpdates() {
  const u = state.settings.updates ?? { check: true, feed: '' }
  $('#u-check').checked = u.check !== false
  $('#u-channel').value = u.channel === 'beta' ? 'beta' : 'stable'
  $('#u-feed').value = u.feed ?? ''
  $('#u-feed').placeholder = updateState?.builtInFeed || t('none built in')
}
const updateRefused = (s) =>
  ({
    signature: () => t("Refused: the update list is not signed by the app's maker, or it was changed after it was signed. Nothing was downloaded."),
    format: () => t('Refused: the update address did not give an update list.'),
    app: () => t('Refused: the update list is for another app.'),
    damaged: () => t('Refused: the signed update list is damaged.'),
  })[s.reason]?.() ?? t('Version {version} refused: the downloaded file is not the one the signed list names (its size or SHA-512 differs). It was deleted, not installed.', { version: s.version ?? '?' })
function updateText(s) {
  const v = { version: s.version }
  switch (s.status) {
    case 'not-set-up':
      return s.missing === 'feed' ? t('No update address: set one below, or ask whoever gave you the app for it.') : t('Updates are not set up in this copy of the app, so it checks nothing. Ask whoever gave you the app for new versions.')
    case 'off':
      return t('Checking for updates is off.')
    case 'checking':
      return t('Checking…')
    case 'current':
      return t('Up to date. Checked {time}.', { time: new Date(s.checkedAt).toLocaleString() })
    case 'downloading':
      return t('Version {version} is out: downloading it, {pct} %.', { ...v, pct: Math.floor((100 * (s.done || 0)) / (s.size || 1)) })
    case 'ready':
      if (s.restartWhenIdle) return t('Version {version} is ready. The app restarts into it once the scans in the queue are done.', v)
      return s.active ? t('Version {version} is ready. It installs when you restart the app, once no scan is running or waiting.', v) : t('Version {version} is ready. It installs when you restart the app.', v)
    case 'available':
      return t('Version {version} is out. This copy of the app cannot update itself: download the new version and install it.', v)
    case 'refused':
      return updateRefused(s)
    case 'error':
      return t('Could not check for updates: {error}', { error: s.error })
    default:
      return t('Not checked yet.')
  }
}
function showUpdates(s) {
  if (!s) return
  updateState = s
  $('#u-version').textContent = t('This is version {version}.', { version: s.current })
  $('#u-state').textContent = updateText(s)
  $('#u-state').classList.toggle('bad', s.status === 'refused' || s.status === 'error')
  const news = ['ready', 'available', 'downloading'].includes(s.status)
  $('#u-notes').hidden = !(news && s.notes)
  $('#u-notes').textContent = news ? (s.notes ?? '') : ''
  $('#u-restart').hidden = s.status !== 'ready' || s.restartWhenIdle
  $('#u-restart').textContent = s.active ? t('Restart when the scans are done') : t('Restart now and update')
  $('#u-cancel').hidden = !(s.status === 'ready' && s.restartWhenIdle)
  $('#u-link').hidden = !(s.status === 'available' && s.link)
  if (s.link) $('#u-link').href = s.link
  $('#u-now').disabled = s.status === 'checking' || s.status === 'downloading'
  if (!$('#u-feed').value) $('#u-feed').placeholder = s.builtInFeed || t('none built in')
  const chip = $('#update-chip')
  chip.hidden = !(s.status === 'ready' || s.status === 'available')
  chip.textContent = s.status === 'ready' ? t('Version {version} is ready', { version: s.version }) : t('Version {version} is out', { version: s.version })
}
async function loadUpdates() {
  if (updatesApi) showUpdates(await updatesApi.updates())
}
if (updatesApi) {
  updatesApi.onUpdates(showUpdates)
  loadUpdates().catch(() => {})
}
$('#update-chip').onclick = () => openSettings('updates')
// Check now: the switch and the address as they stand in the form are saved first, then the app checks.
$('#u-now').onclick = async () => {
  try {
    await savePart((now) => ({ updates: now.updates }))
    state.settings.updates = collectSettings().updates
    $('#u-state').textContent = t('Checking…')
    showUpdates(await updatesApi.checkUpdates())
  } catch (e) {
    $('#u-state').textContent = e.message
  }
}
$('#u-restart').onclick = async () => showUpdates(await updatesApi.restartToUpdate())
$('#u-cancel').onclick = async () => showUpdates(await updatesApi.cancelUpdateRestart())

// Settings, 3D view: the style picked, its mouse and its keys as that program
// has them (navstyles.js MOUSE_STYLES); in use once saved.
function showMouseStyle() {
  const m = MOUSE_STYLES[styleName($('#s-mouse').value)]
  $('#s-mouse-help').textContent = t('Mouse: {how}', { how: t(m.help) })
  $('#s-mouse-keys').innerHTML = m.keys.map(([keys, what]) => `<tr><th><kbd>${esc(t(keys))}</kbd></th><td>${esc(t(what))}</td></tr>`).join('')
  $('#s-mouse-note').textContent = m.note ? t(m.note) : ''
}
$('#s-mouse').onchange = showMouseStyle

// The language, beside Settings' title: each in its own words; Automatic follows
// this computer. Saved with the rest, and the page shown again in it.
function fillLanguages() {
  const chosen = state.settings.ui?.language ?? 'auto'
  const own = LANGUAGES.find((l) => l.code === pickLanguage('auto', navigator.languages))
  $('#s-lang').innerHTML =
    `<option value="auto">${esc(t('Automatic ({language})', { language: own.name }))}</option>` +
    LANGUAGES.map((l) => `<option value="${l.code}" lang="${l.code}">${esc(l.name)}</option>`).join('')
  $('#s-lang').value = chosen
}

function collectSettings() {
  const prov = $('#s-provider').value
  const patch = {
    llm: { provider: prov, maxSteps: Number($('#s-steps').value), maxCostUsd: $('#s-spend').value === '' ? 5 : Number($('#s-spend').value), effort: $('#s-effort').value, vision: $('#s-vision').checked },
    reviewer: { enabled: $('#r-enabled').checked, provider: $('#r-provider').value, model: $('#r-model').value.trim() },
    fallback: { enabled: $('#f-enabled').checked, provider: $('#f-provider').value, model: $('#f-model').value.trim(), cloudOk: $('#f-cloud').checked },
    pipeline: {
      useLlm: $('#s-usellm').checked,
      defaultTolerance: Number($('#p-tol').value) > 0 ? Number($('#p-tol').value) : null,
      maxTriangles: Number($('#p-maxtri').value) || 400000,
      fillHolesUnderMm: Number($('#p-holes').value) || 0,
      removeIslands: $('#p-islands').checked,
      removeMarkers: $('#p-markers').checked,
      exportStl: $('#p-stl').checked,
      export3mf: $('#p-3mf').checked,
      keepScanFrame: $('#p-frame').checked,
      ownAgent: $('#s-agent-default').checked,
      seedFromRoute: $('#s-seed').checked,
      printClearanceMm: $('#p-clear').value === '' ? 0.15 : Number($('#p-clear').value),
    },
    engine: { showWindow: $('#e-show').checked, browserPath: $('#e-browser').value.trim() },
    inbox: { enabled: $('#i-enabled').checked, folder: $('#i-folder').value.trim(), results: $('#i-results').value.trim() },
    ui: { mouseStyle: styleName($('#s-mouse').value), language: $('#s-lang').value, onClose: $('#i-close').value || 'ask' },
    privacy: { hideNames: $('#s-hide-names').checked },
    report: { company: $('#b-company').value.trim() },
    cleanup: cleanupRules(),
    updates: { check: $('#u-check').checked, feed: $('#u-feed').value.trim(), channel: $('#u-channel').value },
    keys: { [prov]: { apiKey: $('#s-key').value, baseUrl: $('#s-base').value.trim() } },
  }
  if (!state.providers[prov]?.local) patch.llm.model = $('#s-model').value.trim()
  else if (prov !== state.settings.llm.provider) patch.llm.model = ''
  return settingsPatch(patch)
}
// Settings › AI model: the command and the Claude Desktop entry for the person's own AI agent, copied.
for (const b of document.querySelectorAll('#s-agent [data-copy]')) {
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($(`#${b.dataset.copy}`).textContent)
      notify(t('Copied.'))
    } catch (err) {
      fail(err)
    }
  })
}
/**
 * A keyed provider's address changed with no key typed beside it: the service sends a key only to the address it
 * was saved for, so the saved one would be dropped (PLAN SEC-2). Asked first: change the address, or keep the old one.
 */
async function confirmKeyAddress(patch) {
  for (const [prov, v] of Object.entries(patch.keys ?? {})) {
    const k = state.settings.keys?.[prov]
    const p = state.providers[prov]
    if (!k || !p || !v || !('baseUrl' in v) || (typeof v.apiKey === 'string' && v.apiKey.trim())) continue
    if (!(k.hasKey && k.storage !== 'env') && k.storage !== 'locked') continue
    const norm = (u) => String(u || p.baseUrl || '').trim().replace(/\/+$/, '')
    if (norm(v.baseUrl) === norm(k.baseUrl)) continue
    let host = norm(v.baseUrl)
    try {
      host = new URL(host).host
    } catch {
      /* not an address: the service says so */
    }
    const change = await ask(t('{provider} will be reached at {address}. A key is sent only to the address it was saved for, so the saved key is removed: paste the key for the new address.', { provider: p.label, address: host }), {
      ok: t('Change the address'),
      cancel: t('Keep the old address'),
    })
    if (!change) {
      v.baseUrl = k.baseUrl
      $('#s-base').value = k.baseUrl
    }
  }
}
/** Said after a save that dropped a key for a changed address (the service's keyDropped); null when none was. */
const keyDroppedText = (view) => (view?.keyDropped ? t('The key for {provider} was removed with its old address: paste the key for the new one.', { provider: state.providers[view.keyDropped.provider]?.label ?? view.keyDropped.provider }) : null)

/**
 * The inbox switched on, or moved, to a folder that already holds scans (PLAN COST-3): each would be a run at once,
 * a paid one with a cloud model. Asked first, with what it would cost: build them all now, or only the scans saved
 * there from now on (the safe answer, and Esc's).
 */
async function confirmInboxScans(patch) {
  const was = state.settings.inbox
  const now = patch.inbox
  if (!now?.enabled || (was.enabled && (now.folder || '') === (was.folder || ''))) return
  let n
  let c = null
  try {
    n = (await api(`/api/inbox/waiting?${now.folder ? `folder=${encodeURIComponent(now.folder)}` : 'default'}`)).scans
    if (n) c = await api('/api/cost')
  } catch {
    return
  }
  if (!n) return
  const model = c?.model || t('the model')
  const paid = c && !['none', 'local'].includes(c.part.basis)
  const cost = !paid ? t('Built now, they run one after another.') : c.part.usd != null ? t('Built now, they would cost about {cost} with {model}.', { cost: `$${(c.part.usd * n).toFixed(2)}`, model }) : t('Built now, each would be a paid run with {model}, its cost not known.', { model })
  const all = await ask(`${tn(n, 'The inbox folder already holds {n} scan.', 'The inbox folder already holds {n} scans.')} ${cost} ${t('Build them now, or only the scans saved there from now on?')}`, {
    ok: tn(n, 'Build it now', 'Build all {n} now'),
    cancel: t('Only new scans'),
    safe: true,
  })
  if (!all) patch.inboxFromNow = true
}

async function saveSettings() {
  const patch = collectSettings()
  const relang = patch.ui.language !== (state.settings.ui?.language ?? 'auto')
  // The own-agent default changed: the next scan's box follows it now, not on the next start.
  if (patch.pipeline.ownAgent !== (state.settings.pipeline?.ownAgent === true)) $('#next-agent').checked = patch.pipeline.ownAgent
  await confirmKeyAddress(patch)
  await confirmInboxScans(patch)
  const view = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) })
  if (patch.pipeline.useLlm) {
    try {
      localStorage.removeItem('skipModel')
    } catch {
      /* nothing kept */
    }
  }
  if (relang) return location.reload()
  await refresh()
  applyMouseStyle()
  $('#s-key').value = ''
  showProviderFields()
  snapshot = collectSettings()
  loadUpdates().catch(() => {})
  if (detail) trackChanges()
  return view
}
$('#s-save').onclick = async () => {
  try {
    const view = await saveSettings()
    dlg.close()
    notify(keyDroppedText(view) ?? t('Saved'))
  } catch (e) {
    $('#s-saved').textContent = e.message
  }
}
/** Save part of the settings: what one button needs, the rest left as typed. */
async function savePart(pick) {
  const now = collectSettings()
  const part = pick(now)
  await confirmKeyAddress(part)
  const view = await api('/api/settings', { method: 'POST', body: JSON.stringify(part) })
  const dropped = keyDroppedText(view)
  if (dropped) notify(dropped)
  for (const k of Object.keys(part)) snapshot[k] = now[k]
  if (part.keys) {
    $('#s-key').value = ''
    snapshot.keys = collectSettings().keys
    state = await api('/api/state')
    $('#s-key-state').textContent = keyState(state.settings.keys[$('#s-provider').value], state.providers[$('#s-provider').value])
  }
}

// The model pickers: a search box over a scrollable list in the page. Picking a
// model fills the model box; the box still takes any id typed by hand.
const pickers = {}
function makePicker(prefix) {
  const p = { models: [], input: $(`#${prefix}-model`), box: $(`#${prefix}-picker`), filter: $(`#${prefix}-models-filter`), list: $(`#${prefix}-models`), note: $(`#${prefix}-models-note`) }
  const option = (m) => {
    const extra = [m.vision ? t('images') : '', m.context ? `${Math.round(m.context / 1000)}k` : '', m.price && Number.isFinite(m.price.input) ? t('${input}/${output} per M', { input: m.price.input.toFixed(2), output: m.price.output.toFixed(2) }) : ''].filter(Boolean).join(' · ')
    return `<option value="${esc(m.id)}"${m.id === p.input.value.trim() ? ' selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} — ${m.id}` : m.id)}${extra ? ` (${esc(extra)})` : ''}</option>`
  }
  p.render = () => {
    const q = p.filter.value.trim().toLowerCase()
    const shown = q ? p.models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q)) : p.models
    const { suggested, rest } = frontierFirst(shown)
    p.list.innerHTML = suggested.length
      ? `<optgroup label="${esc(t('Suggested: frontier models'))}">${suggested.map(option).join('')}</optgroup><optgroup label="${esc(t('All models'))}">${rest.map(option).join('')}</optgroup>`
      : rest.map(option).join('')
    const found = [...new Set(p.models.filter(frontierOf).map((m) => frontierOf(m).label))]
    const hint = found.length
      ? ` · ${t('suggested: {models}', { models: found.join(', ') })}`
      : ` · ${t('no frontier model in this list ({models} do this best)', { models: FRONTIER.map((f) => f.label).join(', ') })}`
    p.note.textContent = (q ? tn(p.models.length, '{shown} of {n} model that can use tools', '{shown} of {n} models that can use tools', { shown: shown.length }) : tn(p.models.length, '{n} model that can use tools', '{n} models that can use tools')) + hint
  }
  p.filter.oninput = p.render
  // Arrow down from the search box goes into the list.
  p.filter.onkeydown = (e) => {
    if (e.key === 'ArrowDown' && p.list.options.length) {
      e.preventDefault()
      p.list.focus()
      if (p.list.selectedIndex < 0) p.list.selectedIndex = 0
      p.input.value = p.list.value
    }
  }
  p.list.onchange = () => (p.input.value = p.list.value)
  p.list.ondblclick = () => {
    p.input.value = p.list.value
    p.box.hidden = true
  }
  p.load = async (provider) => {
    p.note.textContent = t('Loading…')
    try {
      const { models } = await api(`/api/models?provider=${provider}`)
      p.models = models.filter((m) => m.tools !== false)
      p.filter.value = ''
      p.box.hidden = !p.models.length
      p.render()
      if (p.models.length) p.filter.focus()
    } catch (err) {
      p.box.hidden = true
      p.note.textContent = err.message
    }
  }
  pickers[prefix] = p
  return p
}
makePicker('s')
makePicker('r')
// Listing a provider's models needs its key: that, and nothing else, is saved first.
$('#s-load-models').onclick = async () => {
  try {
    await savePart((s) => ({ keys: s.keys }))
  } catch (err) {
    pickers.s.note.textContent = err.message
    return
  }
  pickers.s.load($('#s-provider').value)
}
$('#r-load-models').onclick = () => pickers.r.load($('#r-provider').value)
$('#s-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#s-test-out').textContent = err.message
    return
  }
  $('#s-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'llm' }) })
    $('#s-test-out').textContent = r.ok ? t('OK: {model} can call tools', { model: r.model }) : t('The model answered but did not call the tool: {text}', { text: r.text })
  } catch (err) {
    $('#s-test-out').textContent = err.message
  }
}
$('#r-provider').onchange = () => {
  pickers.r.box.hidden = true
  pickers.r.note.textContent = ''
}
$('#r-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#r-test-out').textContent = err.message
    return
  }
  $('#r-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'reviewer' }) })
    $('#r-test-out').textContent = r.ok ? t('OK: {model}', { model: r.model }) : t('Answered without the tool: {text}', { text: r.text })
  } catch (err) {
    $('#r-test-out').textContent = err.message
  }
}
$('#f-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#f-test-out').textContent = err.message
    return
  }
  $('#f-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'fallback' }) })
    $('#f-test-out').textContent = r.ok ? t('OK: {model}', { model: r.model }) : t('Answered without the tool: {text}', { text: r.text })
  } catch (err) {
    $('#f-test-out').textContent = err.message
  }
}
$('#e-restart').onclick = async () => {
  $('#e-msg').textContent = t('Restarting…')
  try {
    await savePart((s) => ({ engine: s.engine }))
    await api('/api/engine/stop', { method: 'POST' })
    await api('/api/engine/start', { method: 'POST', body: '{}' })
    $('#e-msg').textContent = t('Running')
  } catch (err) {
    $('#e-msg').textContent = err.message
  }
  refresh()
}

// ------------------------------------------------------------------ live updates

function connect() {
  const es = new EventSource('/api/events')
  es.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.type === 'job') {
      const i = state.jobs.findIndex((j) => j.id === msg.job.id)
      if (i >= 0) state.jobs[i] = msg.job
      else state.jobs.unshift(msg.job)
      renderJobs()
      // Only into the detail on screen: a new job is selected before its detail is loaded (submitFiles).
      if (msg.job.id === selected && detail?.job?.id === msg.job.id) {
        const before = detail.job
        detail.job = msg.job
        const wasBusy = ['running', 'queued'].includes(before.status)
        // A run ending, or reaching the stage where its scan can be shown: the whole detail again.
        if ((wasBusy && !['running', 'queued'].includes(msg.job.status)) || (msg.job.status === 'running' && before.stage !== msg.job.stage && msg.job.stage === 'model')) select(selected)
        else if (!wasBusy && msg.job.status === 'running') select(selected)
        else renderDetailHead()
      }
    } else if (msg.type === 'log' && msg.id === selected) {
      if (detail?.job?.id === msg.id) {
        detail.log.push(msg.line)
        renderSteps()
      }
      addLogLine(msg.line)
    } else if (msg.type === 'queue') {
      state.queue = msg.queue
      renderQueue()
      if (detail?.job && ['queued', 'running'].includes(detail.job.status)) renderDetailHead()
    } else if (msg.type === 'removed') refresh()
    else if (msg.type === 'local-progress') onLocalProgress(msg)
    else if (msg.type === 'engine-log' && /connected|closed|exited/i.test(msg.line)) refresh()
  }
  es.onerror = async () => {
    es.close()
    if (stale) return
    // Refused for the token (the service started again, R11): said, and no more tries; else try again shortly.
    const r = await fetch('/api/state').catch(() => null)
    if (r?.status === 401 && isStale(401, await r.json().catch(() => null))) return staleError()
    setTimeout(connect, 2000)
  }
}

await refresh()
await setLevel(state.settings.ui?.level === 'engineer' ? 'engineer' : 'simple', { save: false })
// A mouse style chosen in the 3D view before it moved into Settings (kept in
// this browser): carried over once. The old default, Scan2CAD, was written
// for everyone who opened the view, chosen or not, so it gives way to Fusion.
try {
  const old = localStorage.getItem('mouseStyle')
  if (old) {
    localStorage.removeItem('mouseStyle')
    if (old !== 'scan2cad' && MOUSE_STYLES[old] && state.settings.ui?.mouseStyle !== old) {
      state.settings = await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { mouseStyle: old } }) })
    }
  }
} catch {
  /* the one in Settings */
}
applyMouseStyle()
$('#next-frame').checked = state.settings?.pipeline?.keepScanFrame === true
$('#next-hide').checked = state.settings?.privacy?.hideNames === true
$('#next-agent').checked = state.settings?.pipeline?.ownAgent === true
$('#next-purpose').value = state.settings?.pipeline?.purpose ?? 'cad'
showPurpose()
offerWhatsNew()
connect()
setInterval(() => api('/api/state').then((s) => ((state = s), liveState(s), renderHeader(), renderSetup())).catch(() => {}), 10000)
// A job named in the address (#job=<id>: a scan opened from the file manager), else the newest.
const jobInHash = () => location.hash.match(/job=([\w-]+)/)?.[1] ?? null
// Else a job the app's stopping cut short, to pick up.
const wanted = jobInHash() ?? state.jobs.find((j) => j.interrupted)?.id ?? null
if (wanted || state.jobs[0]) select(wanted ?? state.jobs[0].id)
window.addEventListener('hashchange', async () => {
  const id = jobInHash()
  if (!id) return
  await refresh()
  select(id)
})
