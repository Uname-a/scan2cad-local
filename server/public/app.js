// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The UI: drop scans, follow jobs live (server-sent events), get the files.

import { FRONTIER, frontierOf, frontierFirst } from './frontier.js'
import { POINTS, measure } from './measure.js'
import { keyAction, MOUSE_STYLES } from './navstyles.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const desktop = Boolean(window.scan2cad?.desktop)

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
  if (d.part) parts.push(`Part: <b>${pct(d.part.within)}</b> of its surface within ±${d.T} mm of the scan; ${pct(d.part.unread)} has no scan near it (grey; amber with Inferred on) — inferred or not scanned.`)
  if (d.scan) parts.push(`Scan: <b>${pct(d.scan.within)}</b> of its points within ±${d.T} mm of the part.`)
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
    $('#v-up').innerHTML = DIRS.map((d) => `<option value="${d}">${LABEL[d]}</option>`).join('')
    $('#v-up').value = '+z'
  }
  const fillSides = () => {
    const keep = $('#v-x').value
    const opts = sides($('#v-up').value)
    $('#v-x').innerHTML = opts.map((d) => `<option value="${d}">${LABEL[d]}</option>`).join('')
    $('#v-x').value = opts.includes(keep) ? keep : opts[0]
  }
  if (!$('#v-x').options.length || !sides($('#v-up').value).includes($('#v-x').value)) fillSides()
  const choice = () => ({ up: $('#v-up').value, x: $('#v-x').value })
  const update = () => {
    const c = choice()
    previewing = !isIdentity(c)
    viewer?.setPreview(previewing ? rows(c) : null)
    const go = $('#v-axes-go')
    go.textContent = waiting ? 'Model with these axes' : 'Run again with these axes'
    go.className = waiting ? 'primary' : ''
    go.disabled = !waiting && isIdentity(c)
    $('#v-axes-note').textContent = waiting
      ? 'Waiting: the scan as aligned, X red · Y green · Z blue. Turn it with Up and Long side if they are wrong, then model.'
      : 'X red · Y green · Z blue. A choice turns the view to show it; running again rebuilds the part with those axes.'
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
  if (h.kind === 'feature') return `“${h.text}” at (${at})`
  if (h.kind === 'ignore') return `Ignore within ${h.radius} mm of (${at})${h.text ? `: ${h.text}` : ''}`
  return `Symmetric about the plane through (${at})${h.axis ? `, square to ${h.axis.toUpperCase()}` : ''}${h.text ? `: ${h.text}` : ''}`
}

function setPlacing(on) {
  placing = on
  $('#d-viewer').classList.toggle('placing', on || Boolean($('#m-kind').value))
  $('#h-place').textContent = on ? 'Click the scan… (Esc to stop)' : 'Place on the scan'
}

function showHintFields() {
  const kind = $('#h-kind').value
  $('#h-radius-wrap').hidden = kind !== 'ignore'
  $('#h-axis-wrap').hidden = kind !== 'symmetric'
  $('#h-text').placeholder = kind === 'feature' ? 'a Ø8 bore, through' : kind === 'ignore' ? 'what it is (optional): putty, a clamp' : 'a note (optional)'
}

function showHints(job) {
  const busy = job.status === 'running' || job.status === 'queued'
  const can = job.canHint && !busy && $('#d-viewer-wrap').hidden === false
  $('#v-hints').hidden = !can
  if (!can) setPlacing(false)
  const list = job.hints ?? []
  viewer?.setHints(can ? list : [])
  $('#h-list').hidden = !can || !list.length
  $('#h-list').innerHTML = list.map((h) => `<li class="k-${h.kind}">${esc(hintWords(h))}<button type="button" class="ghost" data-hint="${esc(h.id)}" aria-label="Remove this hint">×</button></li>`).join('')
  const waiting = job.status === 'waiting'
  $('#h-run').hidden = waiting || !job.hintsChanged
  $('#h-note').textContent = waiting
    ? 'Mark what the scan cannot say, then model: the hints go with it.'
    : job.hintsChanged
      ? 'Changed since this part was built: run again to use them.'
      : list.length
        ? 'Used by the last run.'
        : 'Mark what the scan cannot say: the next run uses it.'
}

async function placeHint(job, point) {
  const kind = $('#h-kind').value
  if (kind === 'symmetric' && previewing) throw new Error('The view shows other axes: model with them, or set them back, before placing a symmetry plane.')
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
    $('#h-note').textContent = 'Say what the feature is first: “a Ø8 bore, through”, say.'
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
  $('#pp-apply').textContent = waiting ? 'Apply and show' : 'Apply and show (back to the axes check)'
  $('#pp-note').textContent = job.prepareChanged && !waiting ? 'Changed since this part was built.' : waiting ? 'Runs to this check again with the scan prepared: seconds, no model.' : ''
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
  if (finished && !confirm('Go back to the axes check with the scan prepared? The part is modelled again when you press "Model with these axes".')) return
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
const MEASURE_WORDS = { distance: 'Distance', angle: 'Angle', circle: 'Circle' }

function showMeasures(note) {
  viewer?.setMeasures(measures, pendingPts)
  const kind = $('#m-kind').value
  $('#d-viewer').classList.toggle('placing', Boolean(kind) || placing)
  $('#m-list').hidden = !measures.length
  $('#m-list').innerHTML = measures.map((m, i) => `<li>${MEASURE_WORDS[m.kind]}: <b>${esc(m.text)}</b> <span class="dim">${esc(m.detail)}</span><button type="button" class="ghost" data-measure="${i}" aria-label="Remove this measurement">×</button></li>`).join('')
  const left = kind ? POINTS[kind] - pendingPts.length : 0
  $('#m-note').textContent = note ?? (kind ? `Click ${left} more point${left === 1 ? '' : 's'} on the part or the scan${pendingPts.length ? ' (Esc starts again)' : ''}.` : "On the part or on the scan's points, in the part's axes.")
}

function addMeasurePoint(point) {
  const kind = $('#m-kind').value
  pendingPts.push(point)
  if (pendingPts.length < POINTS[kind]) return showMeasures()
  const m = measure(kind, pendingPts)
  pendingPts = []
  if (m) measures.push(m)
  showMeasures(m ? undefined : 'Those points lie in a line (or two are the same): pick three apart.')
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
  if (on) $('#v-note').textContent = 'Amber: the part where no scan is near — inferred by the model, or not scanned. The numbers are the regions the model named, listed under the view.'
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
    .map((r) => `<li><b>${esc(r.region)}</b> — ${esc(r.evidence)}${pointOk(r.at) ? '' : ' <span class="dim">(no place given)</span>'}</li>`)
    .join('')
  const states = choiceStates(result)
  const idle = FINISHED.includes(job.status)
  $('#a-choices').innerHTML = choices
    .map((c, i) => {
      const switched = states.get(i) === true
      return `<li class="${switched ? 'switched' : ''}"><span class="what">${
        switched ? `<span>Switched to: <b>${esc(c.other)}</b></span><span class="dim small">Built first: ${esc(c.built)}</span>` : `<span>Built: <b>${esc(c.built)}</b></span><span class="dim small">Or: ${esc(c.other)}</span>`
      }</span><button type="button" data-choice="${i}" data-back="${switched}" ${idle ? '' : 'disabled'}>${switched ? 'Switch back' : `Make it: ${esc(c.other)}`}</button></li>`
    })
    .join('')
  $('#a-other').innerHTML = other.map((a) => `<li>${esc(a)}</li>`).join('')
  $('#a-note').textContent = choices.length
    ? 'A switch asks the AI model to rebuild the part that way, as "Ask for a change" does (usually a few cents and a minute or two). Back to the part as built, under Features, undoes every change.'
    : inferred.length
      ? 'Tick Inferred in the 3D view to see where.'
      : ''
  $('#v-inferred-wrap').hidden = !inferred.length && !result?.deviationMap?.reference
}

$('#a-choices').onclick = async (e) => {
  const b = e.target.closest('button[data-choice]')
  if (!b || !detail) return
  const back = b.dataset.back === 'true'
  if (!confirm(back ? 'Ask the AI model to change it back to how it was built first?' : `Ask the AI model to rebuild the part with this: ${b.textContent.replace(/^Make it: /, '')}?`)) return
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

// The view keys, over the whole page unless something is being typed, as the
// chosen mouse style's program has them (navstyles.js keyAction): 0–6 the
// standard views and F fit in every style; SolidWorks' Ctrl + 1–7, Z and the arrows.
document.addEventListener('keydown', (e) => {
  if (!viewer || $('#d-viewer-wrap').hidden) return
  const t = e.target
  if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return
  const act = keyAction($('#v-mouse').value, e)
  if (!act) return
  e.preventDefault()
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
      // The mouse as the CAD program the person knows (viewer.js MOUSE_STYLES), remembered on this computer.
      const applyMouse = () => {
        const name = MOUSE_STYLES[$('#v-mouse').value] ? $('#v-mouse').value : 'scan2cad'
        viewer.setMouseStyle(name)
        $('#v-mouse-help').textContent = `${MOUSE_STYLES[name].help}; keys 0–6 the standard views (0 iso, 1 front, 2 top, 3 right, 4 rear, 5 bottom, 6 left), F fits`
        try {
          localStorage.setItem('mouseStyle', name)
        } catch {
          /* not remembered */
        }
      }
      try {
        $('#v-mouse').value = localStorage.getItem('mouseStyle') || 'scan2cad'
      } catch {
        /* the default */
      }
      $('#v-mouse').onchange = applyMouse
      applyMouse()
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
          ? 'At the point clicked: no scan near it — this surface was inferred or not scanned.'
          : `At the point clicked: ${mmText(d)} — ${Math.abs(d) <= viewer.deviation().T ? 'within tolerance' : d > 0 ? 'the scan stands outside the part (the part is too small here)' : 'the scan lies inside the part (the part is too big here)'}.`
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
      ? 'The scan as aligned, before modelling.'
      : got.deviation
      ? 'The part coloured by its distance from the scan. Click the part to read the deviation at a point; show the scan’s points to see them coloured the same way.'
      : got.scan
        ? 'The model (solid) with the scan’s points over it: turn it round to check every side was modelled.'
        : 'The model. The scan’s points are not available for this job.'
    if (pieceFile) $('#v-note').textContent = `In orange, the replacement piece (${pieceFile.name}), on the whole part rebuilt (${wholeName}), which is coloured by its distance from the scan.`
    syncInferred(result)
  } catch (err) {
    showDeviation(null)
    $('#v-note').textContent = `The 3D view could not start here (${err.message}); the pictures below show the model from every side.`
  }
}

// ---- The feature tree: the part's numbers — parameters, each feature's
// key number, the sketches' dimensions — changed here and rebuilt by the job.
let tree = null // { key, jobId, data }
const KIND_WORDS = { boolean: 'combine', extract: 'block', cutPlane: 'cut', deleteFace: 'delete face', moveFace: 'move face', moveBody: 'move body', offsetBody: 'offset' }
const FINISHED = ['done', 'target_reached', 'not_done', 'changed']

function fieldInput({ type, id, sketch, value, number }) {
  const attrs = `data-type="${type}" data-id="${id}"${sketch !== undefined ? ` data-sketch="${sketch}"` : ''} data-orig="${esc(value)}" value="${esc(value)}"`
  return number
    ? `<input type="number" step="any" class="num" ${attrs} aria-label="${esc(number)}">`
    : `<input type="text" class="expr" spellcheck="false" ${attrs} aria-label="expression">`
}

function renderTree(job, data) {
  const t = data.tree
  const provenanceOf = new Map((detail?.result?.provenance?.byFeature ?? []).map((g) => [g.feature, g]))
  $('#t-error').hidden = true
  $('#t-params').innerHTML = t.parameters.length
    ? `<div class="params"><b class="small">Parameters</b><ul class="params-list">${t.parameters
        .map(
          (p) =>
            `<li><span>${p.pinned ? '★ ' : ''}<b>${esc(p.name)}</b></span><span class="dim small">${p.drives.length ? `drives ${esc(p.drives.join(', '))}` : 'drives nothing'}</span><span class="fval">${fieldInput({ type: 'parameter', id: p.id, value: p.expression })}<span class="dim small">= ${p.value ?? '?'} ${esc(p.unit ?? '')}</span></span></li>`,
        )
        .join('')}</ul></div>`
    : ''
  const number = (f, label) =>
    f.editable
      ? `${fieldInput({ ...f, value: f.value, number: label })} ${esc(f.unit)}`
      : `<span class="driven" title="Follows this expression: change its parameter">= ${esc(f.expr ?? '')}</span> ${f.value} ${esc(f.unit)}`
  $('#t-features').innerHTML = t.features
    .map((f) => {
      const status = f.status === 'ok' ? '' : `<span class="pill ${f.status === 'failed' ? 'bad' : 'warn'}">${esc(f.status)}</span>`
      // Where its faces come from (provenance.js): measured, partial, inferred.
      const pv = provenanceOf.get(f.name)
      const prov = pv
        ? `<span class="prov ${pv.inferredPct >= 50 ? 'inf' : pv.backedPct >= 80 ? 'meas' : 'part'}" title="${pv.faces} face${pv.faces === 1 ? '' : 's'}: ${pv.measured} measured, ${pv.partial} partial, ${pv.inferred} inferred">${pv.backedPct >= 80 && pv.inferredPct < 20 ? `measured ${Math.round(pv.backedPct)} %` : pv.inferredPct >= 50 ? `inferred ${Math.round(pv.inferredPct)} %` : `partly measured: ${Math.round(pv.backedPct)} % within ±T, ${Math.round(pv.inferredPct)} % no scan`}</span>`
        : ''
      const value = f.value !== undefined ? `<span class="fval"><span class="dim small">${esc(f.label)}</span> ${number({ type: 'feature', id: f.id, ...f }, `${f.name} ${f.label}`)}</span>` : ''
      const dims = f.dimensions?.length
        ? `<ul class="dims">${f.dimensions
            .map((d) => `<li><span>${esc(d.label)}</span><span class="fval">${number({ type: 'dimension', sketch: f.id, ...d, id: d.id }, `${f.name} ${d.label}`)}</span></li>`)
            .join('')}</ul>`
        : ''
      return `<li><div class="feat"><span class="fname">${esc(f.name)}</span><span class="fkind">${esc(KIND_WORDS[f.kind] ?? f.kind)}</span>${status}${prov}${value}</div>${f.message ? `<div class="msg">${esc(f.message)}</div>` : ''}${dims}</li>`
    })
    .join('')
  const edits = data.edits ?? []
  $('#t-history-wrap').hidden = !edits.length
  $('#t-history').innerHTML = edits
    .map((e) => {
      const when = `<time class="dim">${new Date(e.at).toLocaleString()}</time>`
      if (!e.instruction) return `<li>${when} — ${esc(e.changes.join('; '))}</li>`
      const turns = e.usage ? ` · ${e.usage.turns} turns${e.usage.costKnown && e.usage.cost ? ` · $${e.usage.cost.toFixed(2)}` : ''}` : ''
      return `<li>${when} — asked “${esc(e.instruction)}”: ${esc(e.changes.join('; '))}${e.status !== 'met' ? ' <span class="pill warn">not fully made</span>' : ''} <span class="dim">(${esc(e.model ?? '')}${turns})</span></li>`
    })
    .join('')
  $('#t-revert').hidden = !data.canRevert
  const fields = t.parameters.length + t.features.filter((f) => f.editable).length + t.features.reduce((n, f) => n + (f.dimensions?.filter((d) => d.editable).length ?? 0), 0)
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
    ? `The AI model (${llm.model}) makes it, checks it against the scan and exports the part again. Back to the part as built undoes it.`
    : 'Needs an AI model: choose one in Settings → AI model.'
  $('#t-note').textContent = busy
    ? tree?.asking
      ? 'The AI model is making your change…'
      : 'Rebuilding the part with your changes…'
    : n
      ? `${n} change${n === 1 ? '' : 's'}: rebuilding exports the STEP and STL again and measures the part against the scan.`
      : tree?.fields
        ? 'Change a number, then rebuild.'
        : 'Nothing here has a number to change.'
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
  if (confirm('Go back to the part as it was first built? Your changes to it are undone, and the STEP and STL are exported again.')) sendTree({ revert: true })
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
  $('#inbox-line').textContent = state.settings.inbox.enabled ? `Inbox: ${state.inbox.folder}` : ''
  // Settings found damaged at this start were moved aside and the defaults used: say where the old file is.
  const dmg = state.settings.damaged
  $('#settings-damaged').hidden = !dmg
  $('#settings-damaged').textContent = dmg ? `Your settings file could not be read, so the defaults are in use and your API keys need entering again. The old file was kept as ${dmg.file}.` : ''
}

function modelLabel(s) {
  if (!s.pipeline.useLlm) return { text: 'Built-in route (no AI model)', cls: '' }
  const p = state.providers[s.llm.provider]
  const k = s.keys[s.llm.provider]
  if (p?.needsKey && !k?.hasKey) return { text: `${p.label}: no key`, cls: 'warn' }
  if (!s.llm.model && !p?.defaultModel) return { text: `${p?.label}: no model`, cls: 'warn' }
  if (p?.local) {
    const ctx = s.llm.contextTokens ? ` · ${Math.round(s.llm.contextTokens / 1024)}k` : ''
    return { text: `${localName(s.llm.model)} on this computer${ctx}`, cls: 'ok' }
  }
  return { text: `${p?.label} · ${s.llm.model || p.defaultModel}${state.llmLocal ? ' (local)' : ''}`, cls: 'ok' }
}

function localName(id) {
  const m = localData?.installed?.find((x) => x.id === id) ?? localData?.suggestions?.find((x) => x.id === id)
  return m?.name ?? m?.label ?? String(id).replace(/^found:/, '').split('/').pop().replace(/\.gguf$/i, '')
}

function renderHeader() {
  const e = state.engine
  const pe = $('#pill-engine')
  pe.textContent = e.connected ? `Engine ready · Banana Scan ${e.version ?? ''}` : e.running ? 'Engine starting…' : 'Engine off'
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
  if (plan.fit === 'no') return `<span class="pill bad">too large ${plan.device === 'cpu' ? 'for the RAM a model may use' : 'for this computer'}</span>`
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'experts' ? 'GPU + experts in RAM' : plan.fit === 'partial' ? 'GPU + RAM' : 'CPU only'
  const slow = plan.minutesPerPart > (localData?.budgetMinutes ?? 30)
  const speed = plan.tokensPerSecond
    ? `<span class="pill ${slow ? 'warn' : ''}" title="Estimated from this computer's memory speed: the time a typical part takes.">~${plan.tokensPerSecond} tokens/s · ~${plan.minutesPerPart} min a part</span>`
    : ''
  return `<span class="pill ${plan.fit === 'gpu' ? 'ok' : slow ? 'warn' : ''}">${where} · ${Math.round(plan.contextTokens / 1024)}k context</span>${speed}`
}

function hwLine(hw) {
  if (!hw) return ''
  const g = hw.usable?.gpu
  const m = hw.memory
  const ram = `${gb(hw.ramBytes)}${m?.type ? ` ${m.type}${m.mtps ? `-${m.mtps}` : ''}` : ''} RAM${hw.bandwidth ? ` (~${Math.round(hw.bandwidth.ramGBs)} GB/s${hw.bandwidth.ramFrom === 'measured' ? ', measured' : hw.bandwidth.ramFrom === 'assumed' ? ', assumed' : ''})` : ''}`
  const where =
    hw.usable?.where === 'cpu'
      ? `no suitable GPU: models run on the CPU, ${gb(hw.cpuUsable ?? 0)} for a model`
      : hw.usable?.where === 'unified'
        ? `${gb(hw.usable.bytes)} for models`
        : `${gb(hw.usable.bytes)} for a model on the GPU, ${gb(hw.cpuUsable ?? 0)} on the CPU`
  return `${g ? `${esc(g.name)} · ${gb(g.vramBytes)}${g.unified ? ' unified memory' : ''}` : esc(hw.cpu)} · ${ram} · ${where}`
}

/** The device choice: what this computer offers, the setting, and why auto picked what it did. */
const DEVICE_LABELS = { auto: 'Auto: this computer decides', gpu: 'GPU: fastest; a model too big for it spills into RAM', cpu: 'CPU only: all the RAM, so larger models fit; much slower' }
function deviceControl(id) {
  const offered = localData?.devices ?? ['gpu', 'cpu']
  const current = state?.settings?.llm?.device ?? 'auto'
  const options = ['auto', 'gpu', 'cpu']
    .map((d) => `<option value="${d}" ${d === current ? 'selected' : ''} ${d !== 'auto' && !offered.includes(d) ? 'disabled' : ''}>${esc(DEVICE_LABELS[d])}${d !== 'auto' && !offered.includes(d) ? ' (not on this computer)' : ''}</option>`)
    .join('')
  return `<div class="device"><label for="${id}">Run models on</label><select id="${id}" data-device-select>${options}</select><p class="small why">${esc(whyLine())}</p></div>`
}
function whyLine() {
  const r = localData?.recommendation
  if (!r) return ''
  const mode = localData.device === 'auto' ? 'Auto picks' : localData.device === 'cpu' ? 'On the CPU alone, the pick is' : 'On the GPU, the pick is'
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

function downloadRow(runtime, s) {
  const d = localData.downloads?.[`${runtime}:${s.id}`]
  const busy = d && !d.done && !d.error
  return `<li class="model" data-key="${runtime}:${s.id}">
    <span class="mn">${esc(s.label)} <span class="dim small">${esc(s.params)}</span></span>
    <span class="acts">${busy ? `<button type="button" class="ghost" data-cancel="${s.id}">Cancel</button>` : `<button type="button" class="${s.id === localData.recommended ? 'primary' : ''}" data-download="${s.id}" ${s.plan.fit === 'no' ? 'disabled' : ''}>Download</button>`}</span>
    <span class="tags">${fitTag(s.plan)}${s.vision ? '<span class="pill">reads pictures</span>' : ''}${s.id === localData.recommended ? '<span class="pill ok">recommended for this computer</span>' : ''}</span>
    <span class="meta">${gb(s.sizeBytes)} download · ${esc(s.note)}${d?.error ? ` · <span style="color: var(--bad)">${esc(d.error)}</span>` : ''}</span>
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
    $('#l-installed').innerHTML = `<li class="dim small">${esc(rt.label)} is not installed on this computer. “This computer (built in)” needs nothing extra.</li>`
  } else {
    $('#l-installed').innerHTML = mine.length
      ? mine
          .map(
            (m) => `<li class="model ${m.id === current ? 'sel' : ''}">
        <span class="mn">${esc(m.name)}</span>
        <span class="acts">${m.id === current ? '<span class="pill ok">in use</span>' : `<button type="button" data-use="${esc(m.id)}" ${m.plan.fit === 'no' ? 'disabled' : ''}>Use</button>`}${m.source === 'downloaded' ? `<button type="button" class="ghost danger" data-remove="${esc(m.id)}">Remove</button>` : ''}</span>
        <span class="tags">${fitTag(m.plan)}${m.vision ? '<span class="pill">reads pictures</span>' : ''}${m.tools === false ? '<span class="pill warn">not trained for tools</span>' : ''}</span>
        <span class="meta">${m.sizeBytes ? gb(m.sizeBytes) : ''}${m.params ? ` · ${esc(m.params)}` : ''}${m.source && m.source !== 'downloaded' ? ` · from ${esc(m.source)}` : ''}</span>
      </li>`,
          )
          .join('')
      : '<li class="dim small">No models yet. Download one below.</li>'
  }
  const field = runtime === 'builtin' ? 'hf' : runtime
  $('#l-catalogue').innerHTML = rt?.installed === false
    ? ''
    : (localData.suggestions ?? []).filter((s) => s[field] && !s.installed).map((s) => downloadRow(runtime, s)).join('') || '<li class="dim small">Every suggested model is already here.</li>'
}

function renderSetupLocal() {
  const box = $('#setup-local')
  if (!box) return
  if (!localData || localData.error) {
    box.hidden = !localLoading
    box.innerHTML = localLoading ? '<span class="dim small">Checking what this computer can run…</span>' : ''
    return
  }
  const rec = localData.suggestions?.find((s) => s.id === localData.recommended)
  box.hidden = false
  if (!rec) {
    box.innerHTML = `<span class="dim small">${hwLine(localData.hardware)}. Local models would be slow here: a cloud provider works better.</span>`
    return
  }
  const have = localData.installed?.find((m) => m.runtime === 'builtin' && m.catalogue === rec.id)
  const d = localData.downloads?.[`builtin:${rec.id}`]
  const busy = d && !d.done && !d.error
  box.innerHTML = `<span class="dim small">${hwLine(localData.hardware)}</span>
    ${(localData.devices ?? []).length > 1 ? deviceControl('setup-device') : ''}
    <div class="model"><span class="mn">${esc(rec.label)}</span>
      <span class="acts">${have ? `<button type="button" class="primary" data-setup-use="${esc(have.id)}">Use it</button>` : busy ? `<button type="button" class="ghost" data-setup-cancel="${rec.id}">Cancel</button>` : `<button type="button" class="primary" data-setup-download="${rec.id}">Download and use it</button>`}</span>
      <span class="tags">${fitTag(have?.plan ?? rec.plan)}${rec.vision ? '<span class="pill">reads pictures</span>' : ''}<span class="pill ok">recommended for this computer</span></span>
      <span class="meta">${have ? `Already on this computer${have.source !== 'downloaded' ? ` (from ${esc(have.source)})` : ''}. ` : `${gb(rec.sizeBytes)} download, once. `}Runs on this computer: nothing you scan leaves it.${d?.error ? ` <span style="color: var(--bad)">${esc(d.error)}</span>` : ''}</span>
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
  localData.downloads = { ...localData.downloads, [`${runtime}:${id}`]: { percent: 0, status: 'Starting…', done: false, error: null } }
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
  const t = e.target.closest('button')
  if (!t) return
  const runtime = RUNTIME_OF[$('#s-provider')?.value] ?? 'builtin'
  const fail = (err) => alert(err.message)
  if (t.dataset.use) useLocal(runtime, t.dataset.use).catch(fail)
  else if (t.dataset.download) startDownload(runtime, t.dataset.download).catch(fail)
  else if (t.dataset.cancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime, id: t.dataset.cancel }) }).catch(fail)
  else if (t.dataset.remove) {
    if (confirm('Remove this model from this computer?')) api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: t.dataset.remove }) }).then(() => loadLocal(true)).catch(fail)
  } else if (t.dataset.setupUse) useLocal('builtin', t.dataset.setupUse).catch(fail)
  else if (t.dataset.setupDownload) startDownload('builtin', t.dataset.setupDownload, { thenUse: true }).catch(fail)
  else if (t.dataset.setupCancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id: t.dataset.setupCancel }) }).catch(fail)
})

// ------------------------------------------------------------------ jobs

const STATUS = { draft: 'draft', queued: 'queued', running: 'running', waiting: 'check the axes', interrupted: 'cut short', done: 'met', target_reached: 'target reached', changed: 'changed', not_done: 'not done', failed: 'failed', cancelled: 'cancelled' }

function renderJobs() {
  const ul = $('#jobs')
  ul.innerHTML = ''
  for (const j of state.jobs) {
    const li = document.createElement('li')
    li.className = j.id === selected ? 'sel' : ''
    const sub =
      j.status === 'running'
        ? `${j.stage ?? ''}${j.usage ? ` · ${j.usage.turns} turns` : ''}`
        : j.result
          ? `${j.result.withinT ?? '?'} % within ±${j.result.T} mm`
          : j.error
            ? j.error
            : new Date(j.created).toLocaleString()
    li.innerHTML = `<span class="jn" title="${esc(j.name)}">${esc(j.name)}</span><span class="badge ${j.status}">${STATUS[j.status] ?? j.status}</span>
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
  $('#d-sub').textContent = `${STATUS[job.status] ?? job.status}${job.stage && job.status === 'running' ? ` · ${job.stage}` : ''}${job.error ? ` — ${job.error}` : ''}`
  $('#d-bar').style.width = `${job.status === 'running' || job.status === 'queued' ? job.progress || 2 : job.status === 'draft' ? 0 : 100}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
  $('#d-retry').hidden = ['running', 'queued'].includes(job.status)
  $('#d-delete').hidden = job.status === 'running'

  const st = []
  if (result?.review) st.push(stat(`within ±${result.tolerance?.T} mm`, `${result.review.withinT ?? '?'} %`))
  if (result?.review?.rms !== undefined) st.push(stat('rms deviation', `${result.review.rms} mm`))
  if (result?.route) st.push(stat('route', result.route))
  if (result?.stl) st.push(stat('STL', result.stl.manifold ? 'watertight' : 'open edges'))
  if (result?.agent?.finish?.inferred?.length) st.push(stat('inferred regions', String(result.agent.finish.inferred.length)))
  const u = job.usage || result?.agent?.usage
  if (u) st.push(stat(job.spent?.runs > 1 ? 'model turns, last run' : 'model turns', `${u.turns}${u.costKnown && u.cost ? ` · $${u.cost.toFixed(2)}` : ''}`))
  // The part's whole spend, over every run and change.
  if (job.spent?.runs > 1) st.push(stat(`model cost in all, ${job.spent.runs} runs and changes`, `${job.spent.costKnown ? '' : 'at least '}$${job.spent.cost.toFixed(2)}`))
  if (job.status === 'changed') st.push(stat('changed after the build', `${result?.edits?.length ?? 0} change${result?.edits?.length === 1 ? '' : 's'}`))
  $('#d-stats').innerHTML = st.join('')
  // Scan check warnings (scancheck.js): what in the scan itself may lead the model wrong, said before it models.
  const checks = result?.scanChecks ?? []
  $('#d-checks').hidden = !checks.length || job.status === 'running' || job.status === 'queued'
  $('#d-checks').innerHTML = checks.length ? `<b>Scan check</b><ul>${checks.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ul>` : ''
  // A part so small it may be in inches, read as mm because the file did not say: offered, never done by itself.
  // Cut short when the app stopped: picked up from its checkpoint, or the change made again.
  const cut = job.interrupted
  $('#d-resume').hidden = !cut || job.status === 'running' || job.status === 'queued'
  if (cut && !$('#d-resume').hidden) {
    const spent = cut.cost ? `, $${cut.cost.toFixed(2)} spent` : ''
    $('#d-resume').innerHTML = cut.cancelled
      ? `<span>This run was <b>cancelled</b>. Its last checkpoint is kept, so the turns paid for are not lost.</span> <button type="button" id="d-resume-go">Pick up where it stopped</button> <button type="button" id="d-resume-again">Start again</button>`
      : cut.kind === 'edit'
        ? `<span>The app stopped before this change was made${cut.request?.instruction ? `: <b>${esc(cut.request.instruction)}</b>` : ''}. The part is as it stood.</span> <button type="button" id="d-resume-go">Make the change again</button>`
        : `<span>This run was <b>cut short</b> when the app stopped${cut.turns ? ` after ${cut.turns} turns of modelling${spent}` : ', before modelling began'}. Its last checkpoint is kept.</span> <button type="button" id="d-resume-go">Pick up where it stopped</button> <button type="button" id="d-resume-again">Start again</button>`
    const go = (p) => api(p, { method: 'POST' }).then(() => select(job.id)).catch((e) => alert(e.message))
    $('#d-resume-go').onclick = () => go(`/api/jobs/${job.id}/resume`)
    if ($('#d-resume-again')) $('#d-resume-again').onclick = () => go(`/api/jobs/${job.id}/start`)
  }
  const hint = result?.unitsHint
  $('#d-units').hidden = !hint || job.status === 'running' || job.status === 'queued'
  if (hint) {
    $('#d-units').innerHTML = `<span>This part is <b>${hint.sizeMm.join(' × ')} mm</b>, read as millimetres because the file does not say. If the file is in inches it is ${hint.ifInches.join(' × ')} mm.</span> <button type="button" id="d-units-in">Run again in inches</button>`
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
      $('#d-files').insertAdjacentHTML('beforeend', list.map((s) => `<a href="#" class="slicer" data-slicer="${esc(s.id)}">Open in ${esc(s.name)}</a>`).join(''))
      for (const a of document.querySelectorAll('#d-files a.slicer')) {
        a.onclick = (e) => {
          e.preventDefault()
          window.scan2cad.openInSlicer(job.id, printable.name, a.dataset.slicer)
        }
      }
    })
  }
  if (desktop) {
    $('#d-files').insertAdjacentHTML('beforeend', '<a href="#" id="d-folder">Open folder</a>')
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
    alert('Start the engine first (Set up → step 2).')
    return
  }
  const scans = files.filter((f) => /\.(stl|ply|obj|3mf|step|stp|asc|xyz|pts|pcd)$/i.test(f.name))
  if (!scans.length) {
    alert('No scan among these files. Drop an STL, PLY, OBJ or 3MF.')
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
  for (const scan of scans) {
    const group = [scan, ...files.filter((f) => !scans.includes(f) && (base(f.name) === base(scan.name) || scans.length === 1))]
    const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name: scan.name, description: desc, tolerance: tol || null, sprayMm: spray || null, units, checkAxes, broken, scanFrame }) })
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
  if (job?.status === 'running' && turns && !confirm(`Cancel this run after ${turns} turn${turns === 1 ? '' : 's'} of modelling? Its last checkpoint is kept: you can pick up from there.`)) return
  api(`/api/jobs/${selected}/cancel`, { method: 'POST' }).then(refresh).catch((e) => alert(e.message))
}
$('#d-retry').onclick = () => {
  const job = detail?.job
  const ai = state.settings?.pipeline?.useLlm
  if ((job?.outputs ?? []).length && !confirm(`Run this job again? Its STEP, STL and report are replaced${ai ? ', and the AI model is paid for again' : ''}.`)) return
  api(`/api/jobs/${selected}/start`, { method: 'POST' }).then(() => select(selected)).catch((e) => alert(e.message))
}
$('#d-delete').onclick = async () => {
  if (!confirm('Delete this job and its files?')) return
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
  $('#setup-consent-msg').textContent = 'Starting… (the first start takes a few seconds)'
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
    system: `encrypted by ${state.settings.vault || 'the system'}`,
    plain: 'written as plain text in settings.json: this system has no secure store',
    env: 'from the environment',
  }
  if (k?.storage === 'locked') {
    return `a saved key this computer's secure store cannot open (saved by another user or computer)${k.hasKey ? `; using …${k.last4} from the environment meanwhile` : ''}: paste it again`
  }
  if (k?.hasKey) return `saved key …${k.last4}, ${where[k.storage] ?? 'saved'}`
  return p.keyUrl ? 'get one from your provider' : ''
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
  $('#s-model').placeholder = p.defaultModel ? `default: ${p.defaultModel}` : 'pick from the list or type a model id'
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
  $('#s-test-out').textContent = ''
  $('#s-saved').textContent = ''
  showProviderFields()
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
  $('#s-key').value = ''
  showProviderFields()
  $('#s-saved').textContent = 'Saved'
}
$('#s-save').onclick = () => saveSettings().catch((e) => ($('#s-saved').textContent = e.message))

// The model pickers: a search box over a scrollable list in the page. Picking a
// model fills the model box; the box still takes any id typed by hand.
const pickers = {}
function makePicker(prefix) {
  const p = { models: [], input: $(`#${prefix}-model`), box: $(`#${prefix}-picker`), filter: $(`#${prefix}-models-filter`), list: $(`#${prefix}-models`), note: $(`#${prefix}-models-note`) }
  const option = (m) => {
    const extra = [m.vision ? 'images' : '', m.context ? `${Math.round(m.context / 1000)}k` : '', m.price && Number.isFinite(m.price.input) ? `$${m.price.input.toFixed(2)}/$${m.price.output.toFixed(2)} per M` : ''].filter(Boolean).join(' · ')
    return `<option value="${esc(m.id)}"${m.id === p.input.value.trim() ? ' selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} — ${m.id}` : m.id)}${extra ? ` (${esc(extra)})` : ''}</option>`
  }
  p.render = () => {
    const q = p.filter.value.trim().toLowerCase()
    const shown = q ? p.models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q)) : p.models
    const { suggested, rest } = frontierFirst(shown)
    p.list.innerHTML = suggested.length
      ? `<optgroup label="Suggested: frontier models">${suggested.map(option).join('')}</optgroup><optgroup label="All models">${rest.map(option).join('')}</optgroup>`
      : rest.map(option).join('')
    const found = [...new Set(p.models.filter(frontierOf).map((m) => frontierOf(m).label))]
    const hint = found.length
      ? ` · suggested: ${found.join(', ')}`
      : ` · no frontier model in this list (${FRONTIER.map((f) => f.label).join(', ')} do this best)`
    p.note.textContent = (q ? `${shown.length} of ${p.models.length} models that can use tools` : `${p.models.length} models that can use tools`) + hint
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
    p.note.textContent = 'Loading…'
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
  $('#s-test-out').textContent = 'Testing…'
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'llm' }) })
    $('#s-test-out').textContent = r.ok ? `OK: ${r.model} can call tools` : `The model answered but did not call the tool: ${r.text}`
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
  $('#r-test-out').textContent = 'Testing…'
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'reviewer' }) })
    $('#r-test-out').textContent = r.ok ? `OK: ${r.model}` : `Answered without the tool: ${r.text}`
  } catch (err) {
    $('#r-test-out').textContent = err.message
  }
}
$('#e-restart').onclick = async () => {
  await saveSettings()
  $('#e-msg').textContent = 'Restarting…'
  await api('/api/engine/stop', { method: 'POST' })
  try {
    await api('/api/engine/start', { method: 'POST', body: '{}' })
    $('#e-msg').textContent = 'Running'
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
  $('#d-sub').textContent = `${STATUS[job.status] ?? job.status}${job.stage && job.status === 'running' ? ` · ${job.stage}` : ''}${job.usage ? ` · ${job.usage.turns} turns` : ''}`
  $('#d-bar').style.width = `${job.progress || 2}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
  // A job that starts under an open detail: no Run again, and no Delete while it runs.
  $('#d-retry').hidden = ['running', 'queued'].includes(job.status)
  $('#d-delete').hidden = job.status === 'running'
  showHints(job)
  showPrepare(job)
}

await refresh()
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
