// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The UI: drop scans, follow jobs live (server-sent events), get the files.

import { FRONTIER, frontierOf, frontierFirst } from './frontier.js'
import { POINTS, measure } from './measure.js'
import { keyAction, MOUSE_STYLES, styleName } from './navstyles.js'
import { t, tn, mark, loadLanguage, translatePage, pickLanguage, LANGUAGES, language } from './i18n.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const desktop = Boolean(window.scan2cad?.desktop)

// The page in the language chosen in Settings, else this computer's (i18n.js),
// before anything is written into it.
{
  let chosen = 'auto'
  try {
    chosen = (await (await fetch('/api/state')).json()).settings?.ui?.language ?? 'auto'
  } catch {
    /* this computer's */
  }
  await loadLanguage(pickLanguage(chosen, navigator.languages))
  translatePage()
}

// The 3D view, made on first use: loaded on its own, so a machine without
// WebGL still gets the rest of the page.
let viewer = null
let scanTouched = false
/** A signed length as shown: "+0.34 mm", "−1.2 mm", "0.00 mm" (the sign of the rounded value). */
const mmText = (v) => {
  const s = Math.abs(v).toFixed(Math.abs(v) < 1 ? 2 : 1)
  return `${Number(s) === 0 ? '' : v > 0 ? '+' : '−'}${s} mm`
}

/** The deviation's legend, shares and controls, as the viewer has them now. */
function showDeviation(d) {
  $('#v-dev').hidden = !d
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
// previewed by turning the view; applied by running the job with them.
let axesKey = null
async function showAxes(job) {
  const { DIRS, LABEL, rows, isIdentity, sides } = await import('./axes.js')
  const waiting = job.status === 'waiting'
  $('#v-axes').hidden = !(waiting || FINISHED.includes(job.status))
  const key = `${job.id}/${job.finished}`
  if (axesKey !== key) {
    axesKey = key
    $('#v-up').innerHTML = DIRS.map((d) => `<option value="${d}">${t(LABEL[d])}</option>`).join('')
    $('#v-up').value = '+z'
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
    const go = $('#v-axes-go')
    go.textContent = waiting ? t('Model with these axes') : t('Run again with these axes')
    go.className = waiting ? 'primary' : ''
    go.disabled = !waiting && isIdentity(c)
    $('#v-axes-note').textContent = waiting
      ? t('Waiting: the scan as aligned, X red · Y green · Z blue. Turn it with Up and Long side if they are wrong, then model.')
      : t('X red · Y green · Z blue. A choice turns the view to show it; running again rebuilds the part with those axes.')
  }
  $('#v-up').onchange = () => {
    fillSides()
    update()
  }
  $('#v-x').onchange = update
  $('#v-axes-go').onclick = () =>
    api(`/api/jobs/${job.id}/axes`, { method: 'POST', body: JSON.stringify(choice()) })
      .then(() => select(job.id))
      .catch((e) => alert(e.message))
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
  $('#d-viewer').classList.toggle('placing', on || Boolean($('#m-kind').value))
  $('#h-place').textContent = on ? t('Click the scan… (Esc to stop)') : t('Place on the scan')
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
  $('#v-hints').hidden = !can
  if (!can) setPlacing(false)
  const list = job.hints ?? []
  viewer?.setHints(can ? list : [])
  $('#h-list').hidden = !can || !list.length
  $('#h-list').innerHTML = list.map((h) => `<li class="k-${h.kind}">${esc(hintWords(h))}<button type="button" class="ghost" data-hint="${esc(h.id)}" aria-label="${esc(t('Remove this hint'))}">×</button></li>`).join('')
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
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && placing) setPlacing(false)
  if (e.key === 'Escape' && pendingPts.length) {
    pendingPts = []
    showMeasures()
  }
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
  $('#v-prepare').hidden = !can
  if (!can) return viewer?.setClipBox(null)
  // Filled from the job when it changes; kept as typed while it is the same job.
  if (prepareJob !== `${job.id}/${job.finished}`) {
    prepareJob = `${job.id}/${job.finished}`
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
  const finished = FINISHED.includes(detail.job.status)
  if (finished && !confirm(t('Go back to the axes check with the scan prepared? The part is modelled again when you press "Model with these axes".'))) return
  const body = { box: $('#pp-box').checked ? boxFromFields() : null, smooth: $('#pp-smooth').value, fillHolesMm: $('#pp-fill').value === '' ? null : Number($('#pp-fill').value), preview: true }
  try {
    await api(`/api/jobs/${detail.job.id}/prepare`, { method: 'POST', body: JSON.stringify(body) })
    prepareJob = null
    select(detail.job.id)
  } catch (err) {
    $('#pp-note').textContent = err.message
  }
}

// ---- Measuring in the 3D view (measure.js): distance, angle, radius and Ø,
// clicked on the part or the scan; kept while the job is shown.
let measures = []
let pendingPts = []
const MEASURE_WORDS = { distance: mark('Distance'), angle: mark('Angle'), circle: mark('Circle') }

function showMeasures(note) {
  viewer?.setMeasures(measures, pendingPts)
  const kind = $('#m-kind').value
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
}

$('#m-kind').onchange = () => {
  pendingPts = []
  if ($('#m-kind').value && placing) setPlacing(false)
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
    alert(err.message)
  }
}
$('#h-run').onclick = () =>
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch((e) => alert(e.message))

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
  $('#a-other').innerHTML = other.map((a) => `<li>${esc(a)}</li>`).join('')
  $('#a-note').textContent = choices.length
    ? t('A switch asks the AI model to rebuild the part that way, as "Ask for a change" does (usually a few cents and a minute or two). Back to the part as built, under Features, undoes every change.')
    : inferred.length
      ? t('Tick Inferred in the 3D view to see where.')
      : ''
  $('#v-inferred-wrap').hidden = !inferred.length && !result?.deviationMap?.reference
}

$('#a-choices').onclick = async (e) => {
  const b = e.target.closest('button[data-choice]')
  if (!b || !detail) return
  const back = b.dataset.back === 'true'
  if (!confirm(back ? t('Ask the AI model to change it back to how it was built first?') : t('Ask the AI model to rebuild the part with this: {other}?', { other: b.dataset.other }))) return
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
  $('#d-sections').hidden = !list.length
  if (!list.length) return
  const draw = () => {
    const plane = $('#s-plane').value
    const level = $('#s-level').value
    const has = list.some((s) => s.plane === plane && String(s.level) === level)
    $('#s-img').hidden = !has
    if (has) $('#s-img').src = `/api/jobs/${job.id}/sections/${plane}/${level}.svg?t=${encodeURIComponent(job.finished ?? '')}`
    $('#s-dxf').href = `/api/jobs/${job.id}/sections/${plane}/${level}.dxf`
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
  if (tgt && (tgt.isContentEditable || /^(input|textarea|select)$/i.test(tgt.tagName))) return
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

async function showViewer(job, files, result) {
  // A replacement piece (a broken part): the whole part shown with its deviation colours, the piece over it in orange.
  const wholeName = result?.broken?.files?.stl
  const pieceFile = wholeName ? files.find((f) => /\.stl$/i.test(f.name) && f.name !== wholeName) : null
  const stl = (wholeName && files.find((f) => f.name === wholeName)) || files.find((f) => /\.stl$/i.test(f.name))
  const wrap = $('#d-viewer-wrap')
  const waiting = job.status === 'waiting'
  if ((!stl && !waiting) || job.status === 'running' || job.status === 'queued') {
    wrap.hidden = true
    $('#v-axes').hidden = true
    return
  }
  wrap.hidden = false
  try {
    if (!viewer) {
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
        if (!placing && $('#m-kind').value) return addMeasurePoint(point)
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
    }
    // Files in the scanner's coordinates: turned back into the run's axes to sit on the scan here.
    const toRun = result?.exportFrame === 'scan' && result?.frame ? toRunMatrix(result.frame) : null
    const got = await viewer.show(job.id, waiting ? null : stl.name, `${stl?.size ?? 'scan'}-${job.finished ?? ''}`, waiting ? null : (result?.deviationMap ?? null), waiting ? null : (pieceFile?.name ?? null), toRun)
    if (got) viewer.setPreview(null)
    await showAxes(job)
    showHintFields()
    showHints(job)
    showPrepare(job)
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

// ---- The feature tree: the part's numbers — parameters, each feature's
// key number, the sketches' dimensions — changed here and rebuilt by the job.
let tree = null // { key, jobId, data }
const KIND_WORDS = { boolean: mark('combine'), extract: mark('block'), cutPlane: mark('cut'), deleteFace: mark('delete face'), moveFace: mark('move face'), moveBody: mark('move body'), offsetBody: mark('offset') }
const FINISHED = ['done', 'target_reached', 'not_done', 'changed']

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
      : `<span class="driven" title="${esc(t('Follows this expression: change its parameter'))}">= ${esc(f.expr ?? '')}</span> ${f.value} ${esc(f.unit)}`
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
      return `<li><div class="feat"><span class="fname">${esc(f.name)}</span><span class="fkind">${esc(KIND_WORDS[f.kind] ? t(KIND_WORDS[f.kind]) : f.kind)}</span>${status}${prov}${value}</div>${f.message ? `<div class="msg">${esc(f.message)}</div>` : ''}${dims}</li>`
    })
    .join('')
  const edits = data.edits ?? []
  $('#t-history-wrap').hidden = !edits.length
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
  trackChanges()
}

/** The fields changed from what the part was built with, as edits. */
function treeEdits() {
  return [...document.querySelectorAll('#d-tree input[data-type]')]
    .filter((i) => i.value.trim() !== i.dataset.orig)
    .map((i) => {
      const id = Number(i.dataset.id)
      if (i.dataset.type === 'parameter') return { type: 'parameter', id, expression: i.value.trim() }
      if (i.dataset.type === 'feature') return { type: 'feature', id, value: Number(i.value) }
      return { type: 'dimension', sketch: Number(i.dataset.sketch), id, value: Number(i.value) }
    })
}

function trackChanges() {
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.classList.toggle('changed', i.value.trim() !== i.dataset.orig)
  const n = treeEdits().length
  const busy = tree?.busy
  $('#t-apply').disabled = busy || n === 0
  $('#t-discard').hidden = busy || n === 0
  $('#t-revert').disabled = busy
  for (const i of document.querySelectorAll('#d-tree input')) i.disabled = busy
  // Asking for a change in words: only with an AI model set up.
  const llm = state?.settings?.llm
  const hasModel = Boolean(state?.settings?.pipeline?.useLlm && llm?.model)
  $('#t-ask').disabled = busy || !hasModel
  $('#t-ask-go').disabled = busy || !hasModel || !$('#t-ask').value.trim()
  $('#t-ask-model').textContent = hasModel
    ? t('The AI model ({model}) makes it, checks it against the scan and exports the part again. Back to the part as built undoes it.', { model: llm.model })
    : t('Needs an AI model: choose one in Settings → AI model.')
  $('#t-note').textContent = busy
    ? tree?.asking
      ? t('The AI model is making your change…')
      : t('Rebuilding the part with your changes…')
    : n
      ? tn(n, '{n} change: rebuilding exports the STEP and STL again and measures the part against the scan.', '{n} changes: rebuilding exports the STEP and STL again and measures the part against the scan.')
      : tree?.fields
        ? t('Change a number, then rebuild.')
        : t('Nothing here has a number to change.')
}

async function showTree(job) {
  const wrap = $('#d-tree')
  const busy = (job.status === 'running' || job.status === 'queued') && ['edit', 'revert', 'instruction', 'model', 'review', 'export', 'verify', 'report', 'engine', 'open'].includes(job.stage) && tree?.jobId === job.id
  if (busy) {
    tree.busy = true
    if (['instruction', 'model'].includes(job.stage)) tree.asking = true
    trackChanges()
    return
  }
  if (!FINISHED.includes(job.status)) {
    wrap.hidden = true
    tree = null
    return
  }
  const key = `${job.id}/${job.finished}`
  if (tree?.key === key) return
  tree = { key, jobId: job.id, busy: false }
  let data
  try {
    data = await api(`/api/jobs/${job.id}/model`)
  } catch (err) {
    if (tree?.key !== key) return
    wrap.hidden = false
    $('#t-params').innerHTML = ''
    $('#t-features').innerHTML = ''
    $('#t-history-wrap').hidden = true
    $('#t-revert').hidden = true
    tree.fields = 0
    trackChanges()
    $('#t-note').textContent = err.message
    return
  }
  if (tree?.key !== key) return
  wrap.hidden = false
  tree.data = data
  renderTree(job, data)
}

$('#d-tree').addEventListener('input', (e) => {
  if (e.target.matches('input[data-type]')) trackChanges()
})
$('#t-discard').onclick = () => {
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.value = i.dataset.orig
  trackChanges()
}
async function sendTree(body) {
  const jobId = tree?.jobId
  if (!jobId) return
  $('#t-error').hidden = true
  try {
    await api(`/api/jobs/${jobId}/model`, { method: 'POST', body: JSON.stringify(body) })
    tree.busy = true
    trackChanges()
  } catch (err) {
    $('#t-error').textContent = err.message
    $('#t-error').hidden = false
  }
}
$('#t-apply').onclick = () => sendTree({ edits: treeEdits() })
$('#t-ask').addEventListener('input', () => trackChanges())
$('#t-ask-go').onclick = async () => {
  const instruction = $('#t-ask').value.trim()
  if (!instruction) return
  tree.asking = true
  await sendTree({ instruction })
  if (tree?.busy) $('#t-ask').value = ''
  else tree.asking = false
}
$('#t-revert').onclick = () => {
  if (confirm(t('Go back to the part as it was first built? Your changes to it are undone, and the STEP and STL are exported again.'))) sendTree({ revert: true })
}

let state = null
let selected = null
let detail = null

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  if (!res.ok) throw new Error(body?.error || body || res.statusText)
  return body
}

// ------------------------------------------------------------------ state + header

async function refresh() {
  state = await api('/api/state')
  renderHeader()
  renderSetup()
  renderJobs()
  $('#inbox-line').textContent = state.settings.inbox.enabled ? t('Inbox: {folder}', { folder: state.inbox.folder }) : ''
  // Settings found damaged at this start were moved aside and the defaults used: say where the old file is.
  const dmg = state.settings.damaged
  $('#settings-damaged').hidden = !dmg
  $('#settings-damaged').textContent = dmg ? t('Your settings file could not be read, so the defaults are in use and your API keys need entering again. The old file was kept as {file}.', { file: dmg.file }) : ''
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

function renderHeader() {
  const e = state.engine
  const pe = $('#pill-engine')
  pe.textContent = e.connected ? t('Engine ready · Banana Scan {version}', { version: e.version ?? '' }) : e.running ? t('Engine starting…') : t('Engine off')
  pe.className = `pill ${e.connected ? 'ok' : e.running ? 'warn' : ''}`
  const m = modelLabel(state.settings)
  const pm = $('#pill-model')
  pm.textContent = m.text
  pm.className = `pill ${m.cls}`
}

function modelChosen(s) {
  if (!s.pipeline.useLlm) return true
  const p = state.providers[s.llm.provider]
  return (!p?.needsKey || s.keys[s.llm.provider]?.hasKey) && Boolean(s.llm.model || p?.defaultModel)
}

function renderSetup() {
  const s = state.settings
  const modelOk = modelChosen(s) || localStorage.getItem('skipModel') === '1'
  const consentOk = s.engine.consent
  $('#setup').hidden = modelOk && consentOk
  $('#setup-model').classList.toggle('done', modelOk)
  $('#setup-consent').classList.toggle('done', consentOk)
  if (!modelOk && !localData && !localLoading) loadLocal()
  renderSetupLocal()
}

// ------------------------------------------------------------------ local models

let localData = null
let localLoading = false
let pendingUse = null // a download to put in use when it finishes: "runtime:id"
const RUNTIME_OF = { local: 'builtin', ollama: 'ollama', lmstudio: 'lmstudio' }
const GiB = 1024 ** 3
const gb = (b) => `${(b / GiB).toFixed(b >= 10 * GiB ? 0 : 1)} GB`

async function loadLocal(refresh = false) {
  localLoading = true
  try {
    localData = await api(`/api/local${refresh ? '?refresh' : ''}`)
  } catch (err) {
    localData = { error: err.message, installed: [], suggestions: [], runtimes: {}, downloads: {} }
  } finally {
    localLoading = false
  }
  renderLocal()
  renderSetupLocal()
  if (state) renderHeader()
}

/** Where a model would run and how fast, as estimated for this computer. */
function fitTag(plan) {
  if (!plan) return ''
  if (plan.fit === 'no') return `<span class="pill bad">${esc(plan.device === 'cpu' ? t('too large for the RAM a model may use') : t('too large for this computer'))}</span>`
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'experts' ? t('GPU + experts in RAM') : plan.fit === 'partial' ? 'GPU + RAM' : t('CPU only')
  const slow = plan.minutesPerPart > (localData?.budgetMinutes ?? 30)
  const speed = plan.tokensPerSecond
    ? `<span class="pill ${slow ? 'warn' : ''}" title="${esc(t("Estimated from this computer's memory speed: the time a typical part takes."))}">${esc(t('~{tps} tokens/s · ~{min} min a part', { tps: plan.tokensPerSecond, min: plan.minutesPerPart }))}</span>`
    : ''
  return `<span class="pill ${plan.fit === 'gpu' ? 'ok' : slow ? 'warn' : ''}">${esc(where)} · ${esc(t('{k}k context', { k: Math.round(plan.contextTokens / 1024) }))}</span>${speed}`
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

/** The device choice: what this computer offers, the setting, and why auto picked what it did. */
const DEVICE_LABELS = { auto: mark('Auto: this computer decides'), gpu: mark('GPU: fastest; a model too big for it spills into RAM'), cpu: mark('CPU only: all the RAM, so larger models fit; much slower') }
function deviceControl(id) {
  const offered = localData?.devices ?? ['gpu', 'cpu']
  const current = state?.settings?.llm?.device ?? 'auto'
  const options = ['auto', 'gpu', 'cpu']
    .map((d) => `<option value="${d}" ${d === current ? 'selected' : ''} ${d !== 'auto' && !offered.includes(d) ? 'disabled' : ''}>${esc(t(DEVICE_LABELS[d]))}${d !== 'auto' && !offered.includes(d) ? ` ${esc(t('(not on this computer)'))}` : ''}</option>`)
    .join('')
  return `<div class="device"><label for="${id}">${esc(t('Run models on'))}</label><select id="${id}" data-device-select>${options}</select><p class="small why">${esc(whyLine())}</p></div>`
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
  if (e.target.matches('select[data-device-select]')) setDevice(e.target.value).catch((err) => alert(err.message))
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
        <span class="acts">${m.id === current ? pill('ok', t('in use')) : `<button type="button" data-use="${esc(m.id)}" ${m.plan.fit === 'no' ? 'disabled' : ''}>${esc(t('Use'))}</button>`}${m.source === 'downloaded' ? `<button type="button" class="ghost danger" data-remove="${esc(m.id)}">${esc(t('Remove'))}</button>` : ''}</span>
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

function renderSetupLocal() {
  const box = $('#setup-local')
  if (!box) return
  if (!localData || localData.error) {
    box.hidden = !localLoading
    box.innerHTML = localLoading ? `<span class="dim small">${esc(t('Checking what this computer can run…'))}</span>` : ''
    return
  }
  const rec = localData.suggestions?.find((s) => s.id === localData.recommended)
  box.hidden = false
  if (!rec) {
    box.innerHTML = `<span class="dim small">${hwLine(localData.hardware)}. ${esc(t('Local models would be slow here: a cloud provider works better.'))}</span>`
    return
  }
  const have = localData.installed?.find((m) => m.runtime === 'builtin' && m.catalogue === rec.id)
  const d = localData.downloads?.[`builtin:${rec.id}`]
  const busy = d && !d.done && !d.error
  box.innerHTML = `<span class="dim small">${hwLine(localData.hardware)}</span>
    ${(localData.devices ?? []).length > 1 ? deviceControl('setup-device') : ''}
    <div class="model"><span class="mn">${esc(rec.label)}</span>
      <span class="acts">${have ? `<button type="button" class="primary" data-setup-use="${esc(have.id)}">${esc(t('Use it'))}</button>` : busy ? `<button type="button" class="ghost" data-setup-cancel="${rec.id}">${esc(t('Cancel'))}</button>` : `<button type="button" class="primary" data-setup-download="${rec.id}">${esc(t('Download and use it'))}</button>`}</span>
      <span class="tags">${fitTag(have?.plan ?? rec.plan)}${rec.vision ? pill('', t('reads pictures')) : ''}${pill('ok', t('recommended for this computer'))}</span>
      <span class="meta">${esc(have ? (have.source !== 'downloaded' ? t('Already on this computer (from {source}).', { source: have.source }) : t('Already on this computer.')) : t('{size} download, once.', { size: gb(rec.sizeBytes) }))} ${esc(t('Runs on this computer: nothing you scan leaves it.'))}${d?.error ? ` <span style="color: var(--bad)">${esc(d.error)}</span>` : ''}</span>
      ${busy ? `<div class="progress"><div style="width: ${d.percent || 1}%"></div></div><span class="meta">${esc(d.status || '')}</span>` : ''}
    </div>`
}

async function useLocal(runtime, id) {
  await api('/api/local/use', { method: 'POST', body: JSON.stringify({ runtime, id }) })
  localStorage.removeItem('skipModel')
  await refresh()
  if (!$('#settings').open) return
  $('#s-provider').value = Object.keys(RUNTIME_OF).find((p) => RUNTIME_OF[p] === runtime)
  renderLocal()
}

async function startDownload(runtime, id, { thenUse = false } = {}) {
  if (thenUse) pendingUse = `${runtime}:${id}`
  localData.downloads = { ...localData.downloads, [`${runtime}:${id}`]: { percent: 0, status: t('Starting…'), done: false, error: null } }
  renderLocal()
  renderSetupLocal()
  await api('/api/local/download', { method: 'POST', body: JSON.stringify({ runtime, id }) })
}

async function onLocalProgress(msg) {
  if (!localData) return
  localData.downloads = { ...localData.downloads, [msg.key]: msg }
  if (msg.done) {
    await loadLocal(true)
    if (pendingUse === msg.key) {
      pendingUse = null
      const m = localData.installed.find((x) => x.runtime === msg.runtime && x.catalogue === msg.id)
      if (m) await useLocal(msg.runtime, m.id)
    }
    return
  }
  // Update the bar in place rather than redrawing the lists on every tick.
  for (const row of document.querySelectorAll(`[data-key="${msg.key}"] .progress div`)) row.style.width = `${msg.percent || 1}%`
  if (!document.querySelector(`[data-key="${msg.key}"] .progress`)) {
    renderLocal()
  }
  renderSetupLocal()
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const runtime = RUNTIME_OF[$('#s-provider')?.value] ?? 'builtin'
  const fail = (err) => alert(err.message)
  if (btn.dataset.use) useLocal(runtime, btn.dataset.use).catch(fail)
  else if (btn.dataset.download) startDownload(runtime, btn.dataset.download).catch(fail)
  else if (btn.dataset.cancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime, id: btn.dataset.cancel }) }).catch(fail)
  else if (btn.dataset.remove) {
    if (confirm(t('Remove this model from this computer?'))) api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: btn.dataset.remove }) }).then(() => loadLocal(true)).catch(fail)
  } else if (btn.dataset.setupUse) useLocal('builtin', btn.dataset.setupUse).catch(fail)
  else if (btn.dataset.setupDownload) startDownload('builtin', btn.dataset.setupDownload, { thenUse: true }).catch(fail)
  else if (btn.dataset.setupCancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id: btn.dataset.setupCancel }) }).catch(fail)
})

// ------------------------------------------------------------------ jobs

const STATUS = { draft: mark('draft'), queued: mark('queued'), running: mark('running'), waiting: mark('check the axes'), interrupted: mark('cut short'), done: mark('met'), target_reached: mark('target reached'), changed: mark('changed'), not_done: mark('not done'), failed: mark('failed'), cancelled: mark('cancelled') }
const statusWord = (s) => (STATUS[s] ? t(STATUS[s]) : s)
// The steps of a run (pipeline.js stage()), as the job's line says them.
const STAGES = { engine: mark('starting the engine'), ingest: mark('reading the files'), merge: mark('merging the scans'), open: mark('opening the scan'), wrap: mark('closing the point cloud'), inspect: mark('checking the scan'), repair: mark('repairing the scan'), align: mark('aligning'), model: mark('modelling'), review: mark('second opinion'), export: mark('exporting'), verify: mark('measuring against the scan'), report: mark('writing the report'), edit: mark('making the change'), revert: mark('going back'), instruction: mark('making the change') }
const stageWord = (s) => (STAGES[s] ? t(STAGES[s]) : (s ?? ''))

function renderJobs() {
  const ul = $('#jobs')
  ul.innerHTML = ''
  for (const j of state.jobs) {
    const li = document.createElement('li')
    li.className = j.id === selected ? 'sel' : ''
    const sub =
      j.status === 'running'
        ? `${stageWord(j.stage)}${j.usage ? ` · ${tn(j.usage.turns, '{n} turn', '{n} turns')}` : ''}`
        : j.result
          ? t('{pct} % within ±{T} mm', { pct: j.result.withinT ?? '?', T: j.result.T })
          : j.error
            ? j.error
            : new Date(j.created).toLocaleString()
    li.innerHTML = `<span class="jn" title="${esc(j.name)}">${esc(j.name)}</span><span class="badge ${j.status}">${esc(statusWord(j.status))}</span>
      <span class="js dim">${esc(sub)}</span><span></span>
      ${j.status === 'running' || j.status === 'queued' ? `<span class="jbar"><i style="width:${j.progress || 2}%"></i></span>` : ''}`
    li.onclick = () => select(j.id)
    ul.appendChild(li)
  }
}

async function select(id) {
  selected = id
  renderJobs()
  detail = await api(`/api/jobs/${id}`)
  renderDetail()
}

function fmtSize(n) {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`
}

function stat(label, value) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
}

function renderDetail() {
  if (!detail) return
  const { job, result, files, log } = detail
  $('#empty').hidden = true
  $('#detail').hidden = false
  $('#d-name').textContent = job.name
  $('#d-sub').textContent = `${statusWord(job.status)}${job.stage && job.status === 'running' ? ` · ${stageWord(job.stage)}` : ''}${job.error ? ` — ${job.error}` : ''}`
  $('#d-bar').style.width = `${job.status === 'running' || job.status === 'queued' ? job.progress || 2 : job.status === 'draft' ? 0 : 100}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
  $('#d-retry').hidden = ['running', 'queued'].includes(job.status)
  $('#d-delete').hidden = job.status === 'running'

  const st = []
  if (result?.review) st.push(stat(t('within ±{T} mm', { T: result.tolerance?.T }), `${result.review.withinT ?? '?'} %`))
  if (result?.review?.rms !== undefined) st.push(stat(t('rms deviation'), `${result.review.rms} mm`))
  if (result?.route) st.push(stat(t('route'), result.route))
  if (result?.stl) st.push(stat('STL', result.stl.manifold ? t('watertight') : t('open edges')))
  if (result?.agent?.finish?.inferred?.length) st.push(stat(t('inferred regions'), String(result.agent.finish.inferred.length)))
  const u = job.usage || result?.agent?.usage
  if (u) st.push(stat(job.spent?.runs > 1 ? t('model turns, last run') : t('model turns'), `${u.turns}${u.costKnown && u.cost ? ` · $${u.cost.toFixed(2)}` : ''}`))
  // The part's whole spend, over every run and change.
  if (job.spent?.runs > 1) st.push(stat(t('model cost in all, {runs} runs and changes', { runs: job.spent.runs }), job.spent.costKnown ? `$${job.spent.cost.toFixed(2)}` : t('at least ${cost}', { cost: job.spent.cost.toFixed(2) })))
  if (job.status === 'changed') st.push(stat(t('changed after the build'), tn(result?.edits?.length ?? 0, '{n} change', '{n} changes')))
  $('#d-stats').innerHTML = st.join('')
  // Scan check warnings (scancheck.js): what in the scan itself may lead the model wrong, said before it models.
  const checks = result?.scanChecks ?? []
  $('#d-checks').hidden = !checks.length || job.status === 'running' || job.status === 'queued'
  $('#d-checks').innerHTML = checks.length ? `<b>${esc(t('Scan check'))}</b><ul>${checks.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ul>` : ''
  // A part so small it may be in inches, read as mm because the file did not say: offered, never done by itself.
  // Cut short when the app stopped: picked up from its checkpoint, or the change made again.
  const cut = job.interrupted
  $('#d-resume').hidden = !cut || job.status === 'running' || job.status === 'queued'
  if (cut && !$('#d-resume').hidden) {
    $('#d-resume').innerHTML = cut.cancelled
      ? `<span>${t('This run was <b>cancelled</b>. Its last checkpoint is kept, so the turns paid for are not lost.')}</span> <button type="button" id="d-resume-go">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.kind === 'edit'
        ? `<span>${
            cut.request?.instruction
              ? t('The app stopped before this change was made: <b>{instruction}</b>. The part is as it stood.', { instruction: esc(cut.request.instruction) })
              : t('The app stopped before this change was made. The part is as it stood.')
          }</span> <button type="button" id="d-resume-go">${esc(t('Make the change again'))}</button>`
        : `<span>${
            !cut.turns
              ? t('This run was <b>cut short</b> when the app stopped, before modelling began. Its last checkpoint is kept.')
              : cut.cost
                ? tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling, ${cost} spent. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling, ${cost} spent. Its last checkpoint is kept.', { cost: cut.cost.toFixed(2) })
                : tn(cut.turns, 'This run was <b>cut short</b> when the app stopped after {n} turn of modelling. Its last checkpoint is kept.', 'This run was <b>cut short</b> when the app stopped after {n} turns of modelling. Its last checkpoint is kept.')
          }</span> <button type="button" id="d-resume-go">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
    const go = (p) => api(p, { method: 'POST' }).then(() => select(job.id)).catch((e) => alert(e.message))
    $('#d-resume-go').onclick = () => go(`/api/jobs/${job.id}/resume`)
    if ($('#d-resume-again')) $('#d-resume-again').onclick = () => go(`/api/jobs/${job.id}/start`)
  }
  const hint = result?.unitsHint
  $('#d-units').hidden = !hint || job.status === 'running' || job.status === 'queued'
  if (hint) {
    $('#d-units').innerHTML = `<span>${t('This part is <b>{size} mm</b>, read as millimetres because the file does not say. If the file is in inches it is {inches} mm.', { size: hint.sizeMm.join(' × '), inches: hint.ifInches.join(' × ') })}</span> <button type="button" id="d-units-in">${esc(t('Run again in inches'))}</button>`
    $('#d-units-in').onclick = () => api(`/api/jobs/${job.id}/units`, { method: 'POST', body: JSON.stringify({ units: 'in' }) }).then(() => select(job.id)).catch((e) => alert(e.message))
  }

  const rank = (f) => (/\.step$/i.test(f.name) ? 0 : /\.stl$/i.test(f.name) ? 1 : /\.3mf$/i.test(f.name) ? 2 : /_inspection\.(pdf|html)$/i.test(f.name) ? 3 : /REPORT/.test(f.name) ? 4 : 5)
  const fl = [...files].filter((f) => !/\.png$/i.test(f.name)).sort((a, b) => rank(a) - rank(b))
  $('#d-files').innerHTML = fl
    .map((f) => `<a class="${rank(f) === 0 ? 'main' : ''}" href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?download" data-file="${esc(f.name)}">${esc(f.name)} <span class="dim">${fmtSize(f.size)}</span></a>`)
    .join('')
  // Open the part in a slicer on this computer: its 3MF (in mm, said in the file), else its STL.
  const printable = fl.find((f) => /\.3mf$/i.test(f.name) && !/_whole\./i.test(f.name)) || fl.find((f) => /\.stl$/i.test(f.name) && !/_whole\./i.test(f.name))
  if (desktop && printable && window.scan2cad.slicers) {
    window.scan2cad.slicers().then((list) => {
      if (!list?.length || detail?.job?.id !== job.id) return
      $('#d-files').insertAdjacentHTML('beforeend', list.map((s) => `<a href="#" class="slicer" data-slicer="${esc(s.id)}">${esc(t('Open in {app}', { app: s.name }))}</a>`).join(''))
      for (const a of document.querySelectorAll('#d-files a.slicer')) {
        a.onclick = (e) => {
          e.preventDefault()
          window.scan2cad.openInSlicer(job.id, printable.name, a.dataset.slicer)
        }
      }
    })
  }
  if (desktop) {
    $('#d-files').insertAdjacentHTML('beforeend', `<a href="#" id="d-folder">${esc(t('Open folder'))}</a>`)
    $('#d-folder').onclick = (e) => {
      e.preventDefault()
      window.scan2cad.openJobFolder(job.id)
    }
  }
  showViewer(job, files, result)
  showSections(job, result)
  showAssumptions(job, result)
  showTree(job)
  // The model from every side first, then the model on the scan, then the deviation map.
  const picRank = (n) => (/_model\.png$/i.test(n) ? 0 : /_views\.png$/i.test(n) ? 1 : 2)
  $('#d-images').innerHTML = files
    .filter((f) => /\.png$/i.test(f.name))
    .sort((a, b) => picRank(a.name) - picRank(b.name))
    .map((f) => `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}" target="_blank"><img loading="lazy" src="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?t=${Date.now()}" alt="${esc(f.name)}"></a>`)
    .join('')

  const rep = files.find((f) => /_REPORT\.md$/.test(f.name))
  $('#d-report-wrap').hidden = !rep
  if (rep) fetch(`/api/jobs/${job.id}/out/${encodeURIComponent(rep.name)}`).then((r) => r.text()).then((md) => ($('#d-report').innerHTML = mdToHtml(md)))

  const ol = $('#d-log')
  ol.innerHTML = ''
  for (const l of log) addLogLine(l, false)
  ol.scrollTop = ol.scrollHeight
}

function addLogLine(l, scroll = true) {
  const ol = $('#d-log')
  const li = document.createElement('li')
  li.className = l.kind || ''
  li.innerHTML = `<time>${new Date(l.t).toLocaleTimeString()}</time>${esc(l.msg)}`
  const atBottom = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 40
  ol.appendChild(li)
  if (scroll && atBottom) ol.scrollTop = ol.scrollHeight
}

// A small Markdown renderer for the report: headings, tables, lists, bold.
function mdToHtml(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>')
  const out = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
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

// ------------------------------------------------------------------ dropping files

async function submitFiles(fileList) {
  const files = [...fileList]
  if (!files.length) return
  if (!state.settings.engine.consent) {
    alert(t('Start the engine first (Set up → step 2).'))
    return
  }
  const scans = files.filter((f) => /\.(stl|ply|obj|3mf|step|stp|asc|xyz|pts|pcd)$/i.test(f.name))
  if (!scans.length) {
    alert(t('No scan among these files. Drop an STL, PLY, OBJ or 3MF.'))
    return
  }
  // One job per scan; sidecars (MTL, textures) go with the scan that shares their base name, else the first.
  const base = (n) => n.replace(/\.[^.]+$/, '').toLowerCase()
  const desc = $('#next-desc').value.trim()
  const tol = $('#next-tol').value
  const spray = Number($('#next-spray').value) || 0
  const units = $('#next-units').value || null
  const checkAxes = $('#next-axes').checked
  const scanFrame = $('#next-frame').checked
  const mode = $('#next-broken').value
  const broken = mode ? { mode, clearanceMm: Number($('#next-clearance').value) } : null
  // Pieces of one part (its top and its underside, say): one job with every file, merged before modelling (server pieces.js).
  const pieces = $('#next-pieces').checked && scans.length > 1
  for (const scan of pieces ? scans.slice(0, 1) : scans) {
    const group = pieces ? files : [scan, ...files.filter((f) => !scans.includes(f) && (base(f.name) === base(scan.name) || scans.length === 1))]
    const name = pieces ? tn(scans.length - 1, '{name} and {n} more piece', '{name} and {n} more pieces', { name: scan.name }) : scan.name
    const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name, description: desc, tolerance: tol || null, sprayMm: spray || null, units, checkAxes, broken, scanFrame, pieces }) })
    selected = job.id
    await refresh()
    for (const f of group) {
      const res = await fetch(`/api/jobs/${job.id}/files/${encodeURIComponent(f.name)}`, { method: 'PUT', body: f, headers: { 'Content-Type': 'application/octet-stream' } })
      if (!res.ok) throw new Error((await res.json()).error)
    }
    await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
  }
  $('#next-desc').value = ''
  $('#next-tol').value = ''
  $('#next-spray').value = ''
  $('#next-units').value = ''
  $('#next-axes').checked = false
  $('#next-pieces').checked = false
  $('#next-frame').checked = state.settings?.pipeline?.keepScanFrame === true
  $('#next-details').open = false
  await refresh()
  if (selected) select(selected)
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
  submitFiles(e.dataTransfer.files).catch((err) => alert(err.message))
})
// Dropping anywhere on the window works too.
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  if (e.target.closest?.('#drop')) return
  e.preventDefault()
  submitFiles(e.dataTransfer.files).catch((err) => alert(err.message))
})
$('#file').addEventListener('change', (e) => submitFiles(e.target.files).catch((err) => alert(err.message)))

// ------------------------------------------------------------------ job buttons

// Cancel and Run again ask first when they would throw work away: a run's paid turns, a finished part's files.
$('#d-cancel').onclick = () => {
  const job = detail?.job
  const turns = job?.usage?.turns ?? 0
  if (job?.status === 'running' && turns && !confirm(tn(turns, 'Cancel this run after {n} turn of modelling? Its last checkpoint is kept: you can pick up from there.', 'Cancel this run after {n} turns of modelling? Its last checkpoint is kept: you can pick up from there.'))) return
  api(`/api/jobs/${selected}/cancel`, { method: 'POST' }).then(refresh).catch((e) => alert(e.message))
}
$('#d-retry').onclick = () => {
  const job = detail?.job
  const ai = state.settings?.pipeline?.useLlm
  if ((job?.outputs ?? []).length && !confirm(ai ? t('Run this job again? Its STEP, STL and report are replaced, and the AI model is paid for again.') : t('Run this job again? Its STEP, STL and report are replaced.'))) return
  api(`/api/jobs/${selected}/start`, { method: 'POST' }).then(() => select(selected)).catch((e) => alert(e.message))
}
$('#d-delete').onclick = async () => {
  if (!confirm(t('Delete this job and its files?'))) return
  try {
    await api(`/api/jobs/${selected}`, { method: 'DELETE' })
  } catch (e) {
    // Refused (the job is running): say so, and leave the job on screen.
    return alert(e.message)
  }
  selected = null
  detail = null
  $('#detail').hidden = true
  $('#empty').hidden = false
  refresh()
}

// ------------------------------------------------------------------ setup

$('#setup-open-settings').onclick = () => openSettings('model')
$('#l-refresh').onclick = () => loadLocal(true)
// The full setup (setup.html) in a window of its own; once it was opened, the
// page reads the settings again when it is back in front.
let setupOpened = false
const openSetup = () => {
  setupOpened = true
  window.open('/setup.html', '_blank')
}
$('#l-setup').onclick = openSetup
$('#setup-wizard').onclick = openSetup
window.addEventListener('focus', () => {
  if (!setupOpened) return
  setupOpened = false
  if (localData) loadLocal(true)
  refresh().catch(() => {})
})
$('#setup-skip-model').onclick = async () => {
  localStorage.setItem('skipModel', '1')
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
  refresh()
}

// ------------------------------------------------------------------ settings

const dlg = $('#settings')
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
  if (k?.hasKey) return t('saved key …{last4}, {where}', { last4: k.last4, where: where[k.storage] ?? t('saved') })
  return p.keyUrl ? t('get one from your provider') : ''
}
function showProviderFields() {
  const id = $('#s-provider').value
  const p = state.providers[id]
  const k = state.settings.keys[id]
  // On this computer: the local panel instead of keys and model lists.
  $('#s-local').hidden = !p.local
  $('#s-cloud').hidden = Boolean(p.local)
  $('#s-effort-wrap').hidden = p.kind !== 'anthropic'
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
  $('#s-usellm').checked = s.pipeline.useLlm
  $('#s-model').value = state.providers[s.llm.provider]?.local ? '' : s.llm.model
  $('#s-steps').value = s.llm.maxSteps
  $('#s-spend').value = s.llm.maxCostUsd ?? 5
  $('#s-effort').value = s.llm.effort
  $('#s-vision').checked = s.llm.vision
  $('#s-datadir').textContent = state.configDir
  $('#r-enabled').checked = s.reviewer.enabled
  $('#r-model').value = s.reviewer.model
  $('#p-tol').value = s.pipeline.defaultTolerance ?? ''
  $('#p-maxtri').value = s.pipeline.maxTriangles
  $('#p-holes').value = s.pipeline.fillHolesUnderMm
  $('#p-islands').checked = s.pipeline.removeIslands
  $('#p-markers').checked = s.pipeline.removeMarkers !== false
  $('#p-stl').checked = s.pipeline.exportStl
  $('#p-3mf').checked = s.pipeline.export3mf !== false
  $('#p-frame').checked = s.pipeline.keepScanFrame === true
  $('#p-clear').value = s.pipeline.printClearanceMm ?? 0.15
  $('#e-show').checked = s.engine.showWindow
  $('#e-browser').value = s.engine.browserPath
  $('#e-browser-wrap').hidden = desktop
  $('#i-enabled').checked = s.inbox.enabled
  $('#i-folder').value = s.inbox.folder
  $('#i-folder').placeholder = state.inbox.folder
  $('#s-mouse').innerHTML = Object.entries(MOUSE_STYLES).map(([id, m]) => `<option value="${id}">${esc(m.label)}</option>`).join('')
  $('#s-mouse').value = mouseStyle()
  showMouseStyle()
  $('#s-test-out').textContent = ''
  $('#s-saved').textContent = ''
  showProviderFields()
  fillLanguages()
  setTab(tab)
  dlg.showModal()
}
function setTab(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab))
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== tab))
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)))
$('#s-provider').onchange = showProviderFields
$('#btn-settings').onclick = () => openSettings()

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
// this computer. Chosen, it is saved and the page shown again in it.
function fillLanguages() {
  const chosen = state.settings.ui?.language ?? 'auto'
  const own = LANGUAGES.find((l) => l.code === pickLanguage('auto', navigator.languages))
  $('#s-lang').innerHTML =
    `<option value="auto">${esc(t('Automatic ({language})', { language: own.name }))}</option>` +
    LANGUAGES.map((l) => `<option value="${l.code}" lang="${l.code}">${esc(l.name)}</option>`).join('')
  $('#s-lang').value = chosen
}
$('#s-lang').onchange = async () => {
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { language: $('#s-lang').value } }) })
    location.reload()
  } catch (err) {
    $('#s-saved').textContent = err.message
  }
}

function collectSettings() {
  const prov = $('#s-provider').value
  const patch = {
    llm: { provider: prov, maxSteps: Number($('#s-steps').value), maxCostUsd: $('#s-spend').value === '' ? 5 : Number($('#s-spend').value), effort: $('#s-effort').value, vision: $('#s-vision').checked },
    reviewer: { enabled: $('#r-enabled').checked, provider: $('#r-provider').value, model: $('#r-model').value.trim() },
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
      printClearanceMm: $('#p-clear').value === '' ? 0.15 : Number($('#p-clear').value),
    },
    engine: { showWindow: $('#e-show').checked, browserPath: $('#e-browser').value.trim() },
    inbox: { enabled: $('#i-enabled').checked, folder: $('#i-folder').value.trim() },
    ui: { mouseStyle: styleName($('#s-mouse').value) },
    keys: { [prov]: { apiKey: $('#s-key').value, baseUrl: $('#s-base').value.trim() } },
  }
  if (!state.providers[prov]?.local) patch.llm.model = $('#s-model').value.trim()
  else if (prov !== state.settings.llm.provider) patch.llm.model = ''
  if (patch.pipeline.useLlm) localStorage.removeItem('skipModel')
  return patch
}
async function saveSettings() {
  await api('/api/settings', { method: 'POST', body: JSON.stringify(collectSettings()) })
  await refresh()
  applyMouseStyle()
  $('#s-key').value = ''
  showProviderFields()
  $('#s-saved').textContent = t('Saved')
}
$('#s-save').onclick = () => saveSettings().catch((e) => ($('#s-saved').textContent = e.message))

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
$('#s-load-models').onclick = async () => {
  await saveSettings()
  pickers.s.load($('#s-provider').value)
}
$('#r-load-models').onclick = async () => {
  await saveSettings()
  pickers.r.load($('#r-provider').value)
}
$('#s-test').onclick = async () => {
  await saveSettings()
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
  await saveSettings()
  $('#r-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'reviewer' }) })
    $('#r-test-out').textContent = r.ok ? t('OK: {model}', { model: r.model }) : t('Answered without the tool: {text}', { text: r.text })
  } catch (err) {
    $('#r-test-out').textContent = err.message
  }
}
$('#e-restart').onclick = async () => {
  await saveSettings()
  $('#e-msg').textContent = t('Restarting…')
  await api('/api/engine/stop', { method: 'POST' })
  try {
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
        const wasRunning = detail?.job?.status === 'running'
        detail.job = msg.job
        if (wasRunning && msg.job.status !== 'running') select(selected)
        else renderDetailHead()
      }
    } else if (msg.type === 'log' && msg.id === selected) addLogLine(msg.line)
    else if (msg.type === 'removed') refresh()
    else if (msg.type === 'local-progress') onLocalProgress(msg)
    else if (msg.type === 'engine-log' && /connected|closed|exited/i.test(msg.line)) refresh()
  }
  es.onerror = () => {
    es.close()
    setTimeout(connect, 2000)
  }
}

function renderDetailHead() {
  const job = detail.job
  $('#d-sub').textContent = `${statusWord(job.status)}${job.stage && job.status === 'running' ? ` · ${stageWord(job.stage)}` : ''}${job.usage ? ` · ${tn(job.usage.turns, '{n} turn', '{n} turns')}` : ''}`
  $('#d-bar').style.width = `${job.progress || 2}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
  // A job that starts under an open detail: no Run again, and no Delete while it runs.
  $('#d-retry').hidden = ['running', 'queued'].includes(job.status)
  $('#d-delete').hidden = job.status === 'running'
  showHints(job)
  showPrepare(job)
}

await refresh()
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
connect()
setInterval(() => api('/api/state').then((s) => ((state = s), renderHeader(), renderSetup())).catch(() => {}), 10000)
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
