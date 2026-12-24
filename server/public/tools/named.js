// SPDX-License-Identifier: AGPL-3.0-only
// Points and faces, under Inspect (Engineer): what is measured on a scan
// checked against its CAD part (CAPTURE.md Y48, server measurerun.js). A point
// clicked on the scan or typed by its coordinates, faces of the CAD part picked with their own
// tolerance, a size of one or two faces with its limits; each read at once,
// with its own ± and verdict, listed, numbered on the part, and printed in
// the reports. All features offers every flat and round face, ball and circle
// of the CAD part at once, each measured, any of them put on the list with
// limits (Y50). And the three datums the scan is set by, for all of these to be
// read from there and not from the best fit (ROADMAP B7).

import { $, api, detail, esc, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { addMarks, showMarks } from '../app/marks.js'
import { KINDS, datumsLine, featureGroups, featureLine, featureName, itemValue, itemVerdict, readOf } from '../app/measuredwords.js'
import { showPlanOf } from '../app/plans.js'
import { showLook } from '../app/view.js'
import { mark, t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { openTool } from './bar.js'

/** The list of the part shown, as the service answered it: { id, measure, inspect, T }. */
let has = null
/** The point clicked, not added yet: { at, normal }. */
let clicked = null
/** The faces taken for A, then B, a list each: with C the three are sent. */
let taken = []
/** Every feature of the CAD part as last read: { id, stamp, features, left }, stamp the datums it was read by. */
let feats = null
let busy = false
/** The last question to the service of what the faces picked are: only its answer is shown. */
let asked = 0

export const naming = () => openTool === 'named'
/** The kind of thing being added: 'points', 'faces', 'sizes', 'features' or 'datums'. */
const kindNow = () => document.querySelector('#v-named [data-n-kind][aria-pressed="true"]')?.dataset.nKind ?? 'points'
/** A click in the view is this tool's point. */
export const namingPoint = () => naming() && kindNow() === 'points'

/** The tool opened: the list read, a click naming a point. */
export function startNamed() {
  $('#d-viewer').classList.add('naming')
  setKind(kindNow())
  showMarks('named')
  load().catch(said)
}

export function stopNamed() {
  $('#d-viewer').classList.remove('placing', 'picking', 'naming')
  viewer?.setFacePicking(null)
  clicked = null
  taken = []
  showMarks('named', false)
}

async function load() {
  const id = detail?.job?.id
  has = null
  draw()
  if (!id) return
  const got = await api(`/api/jobs/${id}/measure`)
  take(id, got)
}
function take(id, got) {
  if (detail?.job?.id !== id) return
  has = { id, ...got }
  draw()
  if (naming() && kindNow() === 'features') readFeatures()
}

function said(err) {
  $('#n-error').textContent = err?.message ?? ''
  $('#n-error').hidden = !err
}

function setKind(kind) {
  for (const b of document.querySelectorAll('#v-named [data-n-kind]')) b.setAttribute('aria-pressed', String(b.dataset.nKind === kind))
  for (const el of document.querySelectorAll('#v-named [data-n-for]')) el.hidden = !el.dataset.nFor.split(' ').includes(kind)
  const faces = kind !== 'points'
  clicked = null
  taken = []
  if (faces) {
    if (!$('#v-model').checked) {
      $('#v-model').checked = true
      $('#v-model').onchange()
    }
    showLook('faces')
  } else showLook('deviation')
  viewer?.setFacePicking(faces && kind !== 'features' ? () => (said(null), showPicked()) : null)
  if (kind === 'features') {
    $('#n-unit').hidden = false
    $('#n-deg').hidden = true
    readFeatures()
  }
  $('#d-viewer').classList.toggle('picking', faces && kind !== 'features')
  $('#d-viewer').classList.toggle('placing', !faces)
  said(null)
  showPicked()
}

/** What is picked for the thing being added, in words. */
function showPicked() {
  if (!naming()) return
  const kind = kindNow()
  const n = viewer?.pickedFaces().length ?? 0
  $('#n-add').hidden = kind === 'features'
  if (kind === 'features') {
    $('#n-again').hidden = true
    return void ($('#n-picked').textContent = feats && feats.id === has?.id ? t('Click one to see it on the part. + puts it on the list with the limits typed here; a flat one with the part’s own tolerance.') : t('Measuring…'))
  }
  const at = pointBoxes()
  $('#n-add').disabled = busy || !has || (kind === 'points' ? !at : !n)
  $('#n-add').textContent = kind === 'datums' ? t('Take as {letter}', { letter: 'ABC'[taken.length] }) : t('Add')
  $('#n-again').hidden = kind !== 'datums' || !taken.length
  $('#n-picked').textContent =
    kind === 'datums'
      ? n
        ? tn(n, '{n} face picked for {letter}', '{n} faces picked for {letter}', { letter: 'ABC'[taken.length] })
        : [t('A: click the flat face the part is set on.'), t('B: click a side of it, or a hole or pin square to A.'), t('C: click an end across both, or another hole.')][taken.length]
      : kind === 'points'
      ? clicked
        ? t('On the CAD part under the click. Add it, or change the numbers first.')
        : t('Click a place on the part, or type where it is on the CAD part.')
      : n
        ? tn(n, '{n} face picked', '{n} faces picked')
        : kind === 'faces'
          ? t('Click the faces to hold to a tolerance of their own.')
          : t('Click one round face for its diameter, or two faces for their distance or angle.')
  if (kind === 'sizes' && n) sizePicked()
}

/** What size the faces picked have, asked of the service. */
async function sizePicked() {
  const turn = ++asked
  const id = has?.id
  try {
    const r = await api(`/api/jobs/${id}/measure/picked`, { method: 'POST', body: JSON.stringify({ which: viewer.pickedFaces(), as: 'size' }) })
    if (turn !== asked || kindNow() !== 'sizes') return
    $('#n-picked').textContent = { diameter: tu('Diameter, {v} mm on the CAD part', { v: len(r.nominal, 3) }), distance: tu('Distance, {v} mm on the CAD part', { v: len(r.nominal, 3) }), angle: t('Angle, {v}° on the CAD part', { v: r.nominal.toFixed(2) }) }[r.kind]
    // Its limits are lengths, or degrees for an angle.
    $('#n-unit').hidden = r.kind === 'angle'
    $('#n-deg').hidden = r.kind !== 'angle'
  } catch (err) {
    if (turn !== asked || kindNow() !== 'sizes') return
    $('#n-picked').textContent = err.message
    $('#n-add').disabled = true
  }
}

/** Every feature of the CAD part read off the scan, asked of the service once a part and its datums. */
async function readFeatures() {
  const id = has?.id
  const stamp = JSON.stringify(has?.measure?.datums ?? null)
  if (!id || (feats?.id === id && feats.stamp === stamp)) return drawFeatures()
  feats = null
  drawFeatures()
  try {
    const got = await api(`/api/jobs/${id}/measure/features`)
    if (has?.id !== id) return
    feats = { id, stamp, ...got }
  } catch (err) {
    if (kindNow() === 'features') {
      said(err)
      $('#n-picked').textContent = ''
    }
    return
  }
  if (kindNow() !== 'features') return
  drawFeatures()
  showPicked()
}

function drawFeatures() {
  const mine = feats && feats.id === has?.id ? feats : null
  $('#n-f-list').innerHTML = featureGroups(mine?.features ?? [])
    .flatMap(({ head, list }) => [
      `<tr class="n-h"><th colspan="4">${esc(head)}</th></tr>`,
      ...list.map((f) => {
        const { value, nominal, more } = featureLine(f)
        const add = t('Put {name} on the list', { name: featureName(f) })
        return `<tr data-n-f="${esc(f.id)}" title="${esc(more)}"><td>${esc(featureName(f))}</td><td class="num">${esc(value)}</td><td class="num dim">${esc(nominal)}</td><td>${f.read ? `<button type="button" class="ghost small" aria-label="${esc(add)}" title="${esc(add)}"${busy ? ' disabled' : ''}>+</button>` : ''}</td></tr>`
      }),
    ])
    .join('') + (mine?.left ? `<tr><td colspan="4" class="dim">${esc(tn(mine.left, 'And {n} smaller one, not read.', 'And {n} smaller ones, not read.'))}</td></tr>` : '')
  $('#n-f-csv').hidden = !mine?.features.length
  if (mine) $('#n-f-csv').href = `/api/jobs/${mine.id}/measure/features.csv`
  for (const row of document.querySelectorAll('#n-f-list [data-n-f]')) {
    const f = mine.features.find((x) => x.id === row.dataset.nF)
    row.onclick = () => viewer?.setPickedFaces(f.faces)
    const plus = row.querySelector('button')
    if (plus) plus.onclick = () => addFeature(f)
  }
}

/** A feature put on the list: a round one as a size with the limits typed, a flat one as a face held to the part's tolerance. */
function addFeature(f) {
  viewer?.setPickedFaces(f.faces)
  if (f.kind === 'plane') return send('faces', { method: 'POST', body: JSON.stringify({ name: featureName(f), which: f.faces }) })
  const read = f.kind === 'cone' ? shownNumber : boxNumber
  return send('sizes', { method: 'POST', body: JSON.stringify({ name: featureName(f), which: f.faces, under: read('#n-under'), over: read('#n-over') }) })
}

const boxes = () => ['x', 'y', 'z'].map((k) => $(`#n-${k}`))
function pointBoxes() {
  const v = boxes().map((b) => (b.value.trim() === '' ? NaN : Number(b.value)))
  return v.every(Number.isFinite) ? v : null
}

/** A click in the view while a point is named: the CAD part's surface there. */
export async function namePointAt(point) {
  const id = has?.id
  if (!id || busy) return
  said(null)
  try {
    const p = await api(`/api/jobs/${id}/measure/under`, { method: 'POST', body: JSON.stringify({ at: point }) })
    if (has?.id !== id || !namingPoint()) return
    clicked = { at: p.at, normal: p.normal }
    boxes().forEach((b, i) => (b.value = String(p.at[i])))
    showPicked()
    $('#n-name').focus()
  } catch (err) {
    said(err)
  }
}

/** A change sent, and the list as it is after it; the part's sentence and files with it. */
async function send(path, opts) {
  const id = has.id
  busy = true
  said(null)
  draw()
  try {
    take(id, await api(`/api/jobs/${id}/measure/${path}`, opts))
    if (detail?.job?.id === id) await select(id, { keepSide: true })
    return true
  } catch (err) {
    said(err)
    return false
  } finally {
    busy = false
    draw()
  }
}

const boxNumber = (sel) => ($(sel).value.trim() === '' ? null : Number($(sel).value))
/** The faces picked taken for the next datum, asked of the service first; the third sets the scan. */
async function takeDatum() {
  const id = has.id
  const which = [...taken, viewer.pickedFaces()]
  said(null)
  if (which.length < 3) {
    try {
      await api(`/api/jobs/${id}/measure/picked`, { method: 'POST', body: JSON.stringify({ which, as: 'datums' }) })
      if (has?.id !== id || kindNow() !== 'datums') return
      taken = which
    } catch (err) {
      return said(err)
    }
  } else if (await send('datums', { method: 'POST', body: JSON.stringify({ which }) })) taken = []
  else return
  viewer?.setPickedFaces([])
  showPicked()
}

async function add() {
  const kind = kindNow()
  const name = $('#n-name').value
  if ($('#n-add').disabled) return
  if (kind === 'datums') return takeDatum()
  const tolMm = boxNumber('#n-tol')
  let item
  if (kind === 'points') {
    const at = pointBoxes()
    // Numbers changed after the click are a place typed: its normal is looked up there.
    const same = clicked && clicked.at.every((v, i) => Math.abs(v - at[i]) < 1e-6)
    item = { name, at, tolMm, from: same ? 'click' : 'typed', normal: same ? clicked.normal : null }
  } else if (kind === 'faces') item = { name, which: viewer.pickedFaces(), tolMm }
  else {
    // An angle's are degrees: read as the box shows them, whatever unit lengths are in.
    const read = (sel) => ($('#n-unit').hidden ? shownNumber(sel) : boxNumber(sel))
    item = { name, which: viewer.pickedFaces(), under: read('#n-under'), over: read('#n-over') }
  }
  if (!(await send(kind, { method: 'POST', body: JSON.stringify(item) }))) return
  clicked = null
  $('#n-name').value = ''
  for (const b of boxes()) b.value = ''
  viewer?.setPickedFaces([])
  showPicked()
}
/** The number a box shows, not the millimetres behind it (lengthfield.js). */
const shownNumber = (sel) => {
  const el = $(sel)
  const v = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(el).trim()
  return v === '' ? null : Number(v)
}

const HEADS = { points: mark('Points'), faces: mark('Chosen faces'), sizes: mark('Sizes') }
function draw() {
  if (!naming()) return
  const rows = KINDS.flatMap((k) => {
    const list = readOf(has?.inspect, k)
    if (!list.length) return []
    return [
      `<tr class="n-h"><th colspan="5">${esc(t(HEADS[k]))}</th></tr>`,
      ...list.map((x) => {
        const v = itemVerdict(x)
        const { value, limits } = itemValue(k, x)
        const more = [x.seenPct != null ? t('{pct} % of it seen', { pct: Math.round(x.seenPct) }) : '', x.offPartMm ? tu('its place lies {mm} mm off the CAD part', { mm: len(Math.abs(x.offPartMm), 3) }) : ''].filter(Boolean).join('; ')
        return `<tr title="${esc(more)}"><td>${esc(x.name)}</td><td class="num">${esc(value)}</td><td class="num dim">${esc(limits)}</td><td class="n-${v.cls}">${esc(v.text)}</td><td><button type="button" class="ghost small" data-n-off="${esc(x.id)}" aria-label="${esc(t('Take {name} off the list', { name: x.name }))}" title="${esc(t('Take {name} off the list', { name: x.name }))}"${busy ? ' disabled' : ''}>✕</button></td></tr>`
      }),
    ]
  })
  const d = has?.inspect.datums
  if (d) {
    const { value, limits, text, cls } = datumsLine(d)
    rows.unshift(`<tr class="n-h"><th colspan="5">${esc(t('Datums'))}</th></tr>`, `<tr><td>A, B, C</td><td>${esc(value)}</td><td class="num dim">${esc(limits)}</td><td class="n-${cls}">${esc(text)}</td><td><button type="button" class="ghost small" data-n-off="datums" aria-label="${esc(t('Back to the best fit'))}" title="${esc(t('Back to the best fit'))}"${busy ? ' disabled' : ''}>✕</button></td></tr>`)
  }
  $('#n-list').innerHTML = rows.join('')
  $('#n-list-wrap').hidden = !rows.length
  $('#n-note').textContent = busy
    ? t('Measuring…')
    : !has
      ? ''
      : has.inspect.check
        ? t('Each ± is at 95 in 100: the scatter of its points, how much was seen, and the scanner’s error by its last check.')
        : t('Each ± is at 95 in 100, from the scatter of its points and how much was seen. No check of the scanner is on record, so its own error is not in it.')
  if (d?.set && !busy) $('#n-note').textContent += ` ${t('All of it is read from the datums, their own ± in each; the colours in the view are the best fit’s.')}`
  for (const b of document.querySelectorAll('#n-list [data-n-off]')) b.onclick = () => send(b.dataset.nOff, { method: 'DELETE' })
  showPlanOf(detail?.job)
  $('#n-plan-save').disabled = busy || !has
  if (!$('#n-tol').placeholder && has?.T) $('#n-tol').placeholder = len(has.T)
  showMarks('named')
  if (kindNow() === 'features') drawFeatures()
  showPicked()
}

addMarks('named', {
  button: '#n-marks',
  colour: '#1f6feb',
  places: () => (has && detail?.job?.id === has.id ? [...(has.inspect.datums?.list ?? []).map((x) => ({ at: x.at ?? x.face, text: x.letter, colour: '#1f6feb' })), ...KINDS.flatMap((k) => readOf(has.inspect, k).map((x) => ({ at: x.nominal && k === 'points' ? x.nominal : x.at, text: x.name, colour: { in: '#2b8a3e', out: '#cf222e' }[x.verdict] ?? '#9a6700' })).filter((p) => p.at))] : []),
})

for (const b of document.querySelectorAll('#v-named [data-n-kind]')) b.onclick = () => setKind(b.dataset.nKind)
for (const b of boxes()) b.oninput = showPicked
$('#n-add').onclick = add
$('#n-again').onclick = () => setKind('datums')
for (const sel of ['#n-name', '#n-tol', '#n-under', '#n-over', '#n-x', '#n-y', '#n-z']) $(sel).addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && add())
