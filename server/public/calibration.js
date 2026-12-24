// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Scanner: the calibration part to print, its scan read with the
// caliper readings, and the calibrations kept (server calibration.js); and
// which one the next scan is corrected by, under New scan, More details.
// app.js calls initCalibration once with what it shares, then the hooks below.

import { num } from './format.js'
import { t } from './i18n.js'
import { inches, len, tu } from './lengths.js'
import { ask, notify, fail } from './ui.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pct = (u, d = 3) => num(100 * u, d)
const READINGS = ['x', 'wx', 'y', 'wy', 'z', 't']

let app = null // { api, state(), refresh() }
let measured = null // the last reading, not yet saved: { id, ...solveCalibration's answer }
let listKey = ''

export function initCalibration(shared) {
  app = shared
  if (inches()) $('#cal-units').textContent = t('In inches, to 0.0005; X and Y above the first layer. What the printer got wrong is in these readings, so it does not count against the scanner.')
  $('#cal-pick').onclick = () => $('#cal-file').click()
  $('#cal-file').onchange = () => {
    $('#cal-file-name').textContent = $('#cal-file').files[0]?.name ?? ''
    forget()
  }
  for (const k of READINGS) $(`#cal-${k}`).oninput = forget
  $('#cal-go').onclick = () => measure().catch(failed)
  $('#cal-apply').onchange = showFactors
  $('#cal-save').onclick = () => save().catch(failed)
  $('#cal-use').onchange = () => use($('#cal-use').value).catch(fail)
  $('#cal-list').onchange = (e) => e.target.matches('select') && change(e.target.dataset.id, e.target.value).catch(fail)
  $('#cal-list').onclick = (e) => {
    // A calibration kept for one scanner through its add-on (CAPTURE.md Y13): the scanner forgotten, the calibration kept.
    const loose = e.target.closest('button[data-forget]')?.dataset.forget
    if (loose) return forgetScanner(loose).catch(fail)
    const id = e.target.closest('button[data-id]')?.dataset.id
    if (id) remove(id).catch(fail)
  }
}

const held = () => app?.state()?.settings?.calibration ?? { use: '', list: [] }
const AXES = ['X', 'Y', 'Z']
const signed = (k) => `${k >= 1 ? '+' : ''}${pct(k - 1)} %`
/** The factors a calibration applies, in short. */
function factors(c, apply = c.apply) {
  if (apply === 'axes' && c.axes) return `${AXES.map((a, i) => `${a} ${signed(c.axes.factors[i])}`).join(', ')} (± ${pct(Math.max(...c.axes.u))} %)`
  return `${signed(c.uniform.factor)} (± ${pct(c.uniform.u)} %)`
}
const applyOptions = (c, apply = c.apply) =>
  `<option value="uniform"${apply === 'uniform' ? ' selected' : ''}>${esc(t('One scale in every direction'))}</option>${c.canAxes ? `<option value="axes"${apply === 'axes' ? ' selected' : ''}>${esc(t('A scale for each axis'))}</option>` : ''}`

/** The lists as the settings have them now: called as the page refreshes. The next scan's choice stays as made. */
export function renderCalibrations() {
  const { use: def, list } = held()
  const key = JSON.stringify([def, list])
  if (key === listKey) return
  listKey = key
  const options = (none) => `<option value="${none}">${esc(t('None'))}</option>${list.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(c.created.slice(0, 10))}</option>`).join('')}`
  $('#next-cal-wrap').hidden = !list.length
  $('#next-cal').innerHTML = options('none')
  $('#next-cal').value = def || 'none'
  $('#cal-kept').hidden = !list.length
  $('#cal-use').innerHTML = options('')
  $('#cal-use').value = def
  $('#cal-list').innerHTML = list
    .map((c) => `<li><b>${esc(c.name)}</b> · ${esc(c.created.slice(0, 10))} <span class="dim">${esc(factors(c))}</span>${c.scanner ? ` <span class="dim">· ${esc(t('for one scanner'))}</span> <button type="button" class="link" data-forget="${esc(c.id)}">${esc(t('Forget the scanner'))}</button>` : ''} ${c.canAxes ? `<select data-id="${esc(c.id)}" aria-label="${esc(t('Apply'))}">${applyOptions(c)}</select>` : ''} <button type="button" class="link danger" data-id="${esc(c.id)}">${esc(t('Remove'))}</button></li>`)
    .join('')
}

/** The calibration the next scan's job is made with: an id, or none. */
export const nextCalibration = () => $('#next-cal').value || null

export function resetCalibration() {
  $('#next-cal').value = held().use || 'none'
}

/** A reading or the file changed: what was worked out no longer stands. */
function forget() {
  measured = null
  $('#cal-result').hidden = true
  $('#cal-error').hidden = true
}

function failed(err) {
  $('#cal-error').textContent = err.message
  $('#cal-error').hidden = false
}

async function measure() {
  forget()
  const file = $('#cal-file').files[0]
  if (!file) throw new Error(t('Choose the scan of the printed part first.'))
  const go = $('#cal-go')
  const said = $('#cal-busy')
  go.disabled = true
  said.hidden = false
  try {
    const q = new URLSearchParams(READINGS.map((k) => [k, $(`#cal-${k}`).value]))
    measured = await app.api(`/api/calibration/scan/${encodeURIComponent(file.name)}?${q}`, { method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' } })
  } finally {
    go.disabled = false
    said.hidden = true
  }
  const m = measured
  const why = {
    same: () => t('The axes agree within their uncertainty: one scale is the better known.'),
    differ: () => t('The axes differ by {d} %, more than the uncertainty of ±{u} %. A scale for each holds for a scanner that keeps its axes in every scan, as one with a turntable does; for one held by hand, take one scale.', { d: m.spreadPct, u: m.spreadU }),
    turned: () => t('The axes differ by {d} %, but the part lay {deg}° off the scan’s axes: lay it square and scan it again for a scale on each.', { d: m.spreadPct, deg: m.offAxisDeg }),
    few: () => t('Fewer than six balls were found: too few to tell the axes apart.'),
  }[m.why]()
  const notes = [tu('{n} of 7 balls read, {rms} mm RMS from where the calipers put them.', { n: m.balls, rms: inches() ? len(m.rms) : m.rms }), why]
  if (m.warped) notes.push(t('The balls do not lie quite as printed: the print may be warped, or the scan rough.'))
  if (!m.measurable) notes.push(t('The error is smaller than this reading can tell: there is nothing to correct.'))
  $('#cal-notes').innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join('')
  $('#cal-apply').innerHTML = applyOptions(m)
  showFactors()
  $('#cal-result').hidden = false
}

function showFactors() {
  $('#cal-factors').textContent = measured ? factors(measured, $('#cal-apply').value) : ''
}

async function save() {
  if (!measured) return
  const name = $('#cal-name').value.trim()
  if (!name) throw new Error(t('Give the scanner a name.'))
  await app.api('/api/calibration', { method: 'POST', body: JSON.stringify({ id: measured.id, name, apply: $('#cal-apply').value }) })
  forget()
  for (const k of READINGS) $(`#cal-${k}`).value = ''
  $('#cal-file').value = ''
  $('#cal-file-name').textContent = ''
  await app.refresh()
  notify(t('The calibration is saved: new scans are corrected by it.'))
}

async function use(id) {
  await app.api('/api/settings', { method: 'POST', body: JSON.stringify({ calibration: { use: id } }) })
  await app.refresh()
}

async function change(id, apply) {
  await app.api(`/api/calibration/${id}`, { method: 'POST', body: JSON.stringify({ apply }) })
  await app.refresh()
}

async function forgetScanner(id) {
  await app.api(`/api/calibration/${id}`, { method: 'POST', body: JSON.stringify({ scanner: null }) })
  await app.refresh()
}

async function remove(id) {
  const c = held().list.find((x) => x.id === id)
  if (!c || !(await ask(t('Remove the calibration “{name}”? Parts already built stay as they are; one built again is no longer corrected by it.', { name: c.name }), { ok: t('Remove'), danger: true }))) return
  await app.api(`/api/calibration/${id}`, { method: 'DELETE' })
  await app.refresh()
}
