// SPDX-License-Identifier: AGPL-3.0-only
// Printers on the person's network (ROADMAP D7; server printers.js, slicing.js):
// Settings › Printers, where they are added, tried and removed, and the Print
// window of a finished part: sliced by a slicer on this computer, what that
// came to, then sent, or the sliced file saved.

import { t, mark } from './i18n.js'
import { lenAsIs, tu } from './lengths.js'
import { ask, notify, fail } from './ui.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const KINDS = { octoprint: 'OctoPrint', moonraker: 'Klipper (Moonraker)', prusalink: 'PrusaLink', bambu: 'Bambu Lab (LAN)' }
/** A kind's own words: what its key is called and where it is found. */
const ABOUT = {
  octoprint: { key: mark('API key'), hint: mark('In OctoPrint: Settings → Application Keys.'), eg: '192.168.1.40' },
  moonraker: { key: mark('API key'), hint: mark('Only where your Moonraker asks for one. Its port is often 7125.'), eg: '192.168.1.40:7125' },
  prusalink: { key: mark('API key or password'), hint: mark('On the printer: Settings → Network → PrusaLink.'), eg: '192.168.1.40' },
  bambu: { key: mark('Access code'), hint: mark('On the printer: Settings → LAN Only. It must have LAN Only and Developer mode on, which takes it off Bambu’s cloud; without them, save the sliced file and open it in Bambu Studio.'), eg: '192.168.1.40' },
}

let app = null // { api, state(), refresh(), detail(), openSettings(tab) }
let slicers = null
let editing = null // the printer being changed, or 'new'
let made = null // the sliced job shown: { job, slice, … }
let choices = null // the chosen printer's processes, filaments and plates (slicing.js forMachine)

export function initPrinters(given) {
  app = given
  $('#pr-add').onclick = () => edit('new')
  $('#pr-cancel').onclick = () => edit(null)
  $('#pr-save').onclick = () => save().catch(fail)
  // The window's own Save with a printer half given: the printer is saved first, so it is not lost.
  $('#s-save').addEventListener(
    'click',
    (e) => {
      if ($('#pr-form').hidden || $('[data-pane="printers"]').hidden) return
      e.preventDefault()
      e.stopImmediatePropagation()
      save().catch(fail)
    },
    true,
  )
  $('#pr-kind').onchange = showKind
  $('#pr-slicer').onchange = () => fillMachines().catch(failed)
  $('#pr-list').onclick = (e) => {
    const b = e.target.closest('button[data-id]')
    if (b) act(b.dataset.do, b.dataset.id, b).catch(fail)
  }
  $('#pf-printer').onchange = () => pickPrinter().catch(failedPrint)
  $('#pf-slicer').onchange = () => fillPrintMachines().catch(failedPrint)
  $('#pf-machine').onchange = () => fillProfiles().catch(failedPrint)
  for (const id of ['#pf-process', '#pf-plate', '#pf-orient']) $(id).onchange = forget
  $('#pf-filament').onchange = fillPlates
  $('#pf-copies').oninput = forget
  $('#pf-with').onchange = forget
  $('#pf-slice').onclick = () => slice().catch(failedPrint)
  $('#pf-send').onclick = () => sendIt().catch(failedPrint)
  $('#pf-close').onclick = () => $('#print-dlg').close()
  $('#pf-settings').onclick = () => {
    $('#print-dlg').close()
    app.openSettings('printers')
  }
}

const printers = () => app.state()?.settings?.printers ?? []
async function loadSlicers() {
  slicers ??= (await app.api('/api/slicers')).slicers
  return slicers
}
const options = (list, chosen) => list.map((x) => `<option value="${esc(x.value ?? x)}"${(x.value ?? x) === chosen ? ' selected' : ''}>${esc(x.label ?? x)}</option>`).join('')

// ---- Settings › Printers

/** As the pane opens. */
export function loadPrinters() {
  edit(null)
  list()
  loadSlicers()
    .then((s) => ($('#pr-none-slicer').hidden = s.length > 0))
    .catch(fail)
}

function list() {
  const all = printers()
  $('#pr-empty').hidden = all.length > 0
  $('#pr-plain').hidden = !(all.some((p) => p.hasKey) && !app.state().settings.vault)
  $('#pr-list').innerHTML = all
    .map(
      (p) => `<li><div><b>${esc(p.name)}</b> <span class="dim small">${esc(KINDS[p.kind])} · ${esc(p.address)}</span>
        <div class="dim small">${p.machine ? `${esc(p.machine)}${p.slicer ? ` · ${esc(slicerName(p.slicer))}` : ''}` : esc(t('No slicer’s printer chosen yet: it is asked at each print.'))}${p.keyLocked ? ` · ${esc(t('Its key was saved on another computer: give it again.'))}` : ''}</div></div>
        <div class="row small"><button type="button" class="ghost small" data-do="test" data-id="${esc(p.id)}">${esc(t('Test'))}</button><button type="button" class="ghost small" data-do="edit" data-id="${esc(p.id)}">${esc(t('Change…'))}</button><button type="button" class="ghost small" data-do="remove" data-id="${esc(p.id)}">${esc(t('Remove'))}</button></div></li>`,
    )
    .join('')
}
const slicerName = (id) => slicers?.find((s) => s.id === id)?.name ?? { orca: 'OrcaSlicer', bambu: 'Bambu Studio', qidi: 'QIDI Studio', prusa: 'PrusaSlicer' }[id] ?? id

function edit(which) {
  editing = which
  $('#pr-form').hidden = !which
  $('#pr-add').hidden = Boolean(which)
  $('#pr-msg').textContent = ''
  if (!which) return
  const p = which === 'new' ? { kind: 'octoprint' } : which
  $('#pr-name').value = p.name ?? ''
  $('#pr-kind').innerHTML = options(Object.entries(KINDS).map(([value, label]) => ({ value, label })), p.kind)
  $('#pr-address').value = p.address ?? ''
  $('#pr-key').value = ''
  $('#pr-key').placeholder = p.hasKey ? t('saved; leave empty to keep it') : ''
  showKind()
  loadSlicers()
    .then((s) => {
      $('#pr-slicer').innerHTML = options([{ value: '', label: t('Ask at each print') }, ...s.map((x) => ({ value: x.id, label: x.name }))], p.slicer ?? '')
      return fillMachines(p.machine)
    })
    .catch(failed)
  $('#pr-name').focus()
}

function showKind() {
  const a = ABOUT[$('#pr-kind').value]
  $('#pr-key-label').textContent = t(a.key)
  $('#pr-key-hint').textContent = t(a.hint)
  $('#pr-address').placeholder = a.eg
}

async function fillMachines(chosen = '') {
  const id = $('#pr-slicer').value
  $('#pr-machine-wrap').hidden = !id
  $('#pr-msg').textContent = ''
  if (!id) return
  $('#pr-machine').innerHTML = ''
  const { machines } = await app.api(`/api/slicers/${id}`)
  if ($('#pr-slicer').value === id) $('#pr-machine').innerHTML = options(machines.map((m) => m.name), chosen)
}

function failed(err) {
  if (err?.quiet) return
  $('#pr-msg').textContent = err.message
}

async function save() {
  $('#pr-msg').textContent = ''
  const slicer = $('#pr-slicer').value
  const machine = slicer ? $('#pr-machine').value : ''
  const was = editing === 'new' ? null : editing
  const key = $('#pr-key').value.trim()
  const body = { ...(was ? { id: was.id } : {}), name: $('#pr-name').value, kind: $('#pr-kind').value, address: $('#pr-address').value, slicer, machine, ...(was && was.machine === machine && was.slicer === slicer ? {} : { process: '', filament: '', plate: '' }), ...(key ? { key } : {}) }
  let r
  try {
    r = await app.api('/api/printers', { method: 'POST', body: JSON.stringify(body) })
  } catch (err) {
    return failed(err)
  }
  $('#pr-key').value = ''
  await app.refresh()
  edit(null)
  list()
  await test(r.id).catch(fail)
}

// Klipper's states (Moonraker's klippy_state) in the page's language, not its code (AUDIT-2026-11-30 U13); another as it comes.
const STATE_WORDS = { startup: mark('starting up'), shutdown: mark('shut down'), error: mark('in error'), disconnected: mark('not connected') }

async function test(id) {
  const p = printers().find((x) => x.id === id)
  const r = await app.api(`/api/printers/${id}/test`, { method: 'POST' })
  const state = STATE_WORDS[r.state] ? t(STATE_WORDS[r.state]) : r.state
  notify(r.state && r.state !== 'ready' ? t('{name} answers ({says}), but is not ready: {state}.', { name: p?.name, says: r.says, state }) : t('{name} answers: {says}.', { name: p?.name, says: r.says }))
}

async function act(what, id, button) {
  const p = printers().find((x) => x.id === id)
  if (!p) return
  if (what === 'edit') return edit(p)
  if (what === 'remove') {
    if (!(await ask(t('Remove {name}? Its address and key are forgotten here; nothing changes on the printer.', { name: p.name }), { ok: t('Remove'), danger: true }))) return
    await app.api(`/api/printers/${id}`, { method: 'DELETE' })
    await app.refresh()
    return list()
  }
  button.disabled = true
  try {
    await test(id)
  } finally {
    button.disabled = false
  }
}

// ---- A finished part's Print window

/** The files menu's item, where this computer has a slicer: a part with a 3MF or STL. */
export function offerPrint(job, menuList, printable) {
  loadSlicers()
    .then((s) => {
      if (!s.length || !printable || app.detail()?.job?.id !== job.id || menuList.querySelector('.print-item')) return
      menuList.insertAdjacentHTML('beforeend', `<hr><a href="#" class="print-item"><span>${esc(t('Slice and print…'))}</span></a>`)
      menuList.querySelector('.print-item').onclick = (e) => {
        e.preventDefault()
        openPrint(job).catch(fail)
      }
      $('#d-more').hidden = false
      $('#d-more').classList.remove('eng')
    })
    .catch(() => {})
}

async function openPrint(job) {
  const all = printers()
  await loadSlicers()
  forget()
  made = { job: job.id }
  $('#pf-title').textContent = t('Slice and print {name}', { name: job.name })
  $('#pf-printer').innerHTML = options([...all.map((p) => ({ value: p.id, label: p.name })), { value: '', label: t('No printer: save the sliced file') }], all[0]?.id ?? '')
  $('#pf-msg').textContent = ''
  $('#pf-orient').checked = false
  $('#pf-copies').value = 1
  // The other finished parts of its group: a scan taken apart into its parts puts them in one.
  const mates = job.group ? (app.state()?.jobs ?? []).filter((j) => j.id !== job.id && j.group?.toLowerCase() === job.group.toLowerCase() && printableJob(j)) : []
  $('#pf-with').hidden = !mates.length
  $('#pf-with-list').innerHTML = mates.map((j) => `<li><label class="row check"><input type="checkbox" value="${esc(j.id)}"> <span>${esc(j.name)}</span></label></li>`).join('')
  if (!$('#print-dlg').open) $('#print-dlg').showModal()
  await pickPrinter()
}
/** A part of the list at rest with a 3MF or STL of its own. */
const printableJob = (j) => !['running', 'queued'].includes(j.status) && (j.outputs ?? []).some((f) => /\.(3mf|stl)$/i.test(f) && !/_(whole|inches)\./i.test(f))
const printer = () => printers().find((p) => p.id === $('#pf-printer').value) ?? null

async function pickPrinter() {
  forget()
  const p = printer()
  // A Bambu takes its maker's kind of job, which PrusaSlicer does not make, nor QIDI Studio for a Bambu.
  const fit = slicers.filter((s) => p?.kind !== 'bambu' || !['prusa', 'qidi'].includes(s.id))
  $('#pf-slicer').innerHTML = options(fit.map((s) => ({ value: s.id, label: s.name })), p?.slicer ?? '')
  // Fixed for a printer whose slicer and printer there are chosen in Settings.
  const fixed = Boolean(p?.slicer && p.machine)
  $('#pf-slicer').disabled = fixed
  $('#pf-machine').disabled = fixed
  await fillPrintMachines()
}

async function fillPrintMachines() {
  forget()
  const id = $('#pf-slicer').value
  const p = printer()
  $('#pf-orient-wrap').hidden = id === 'prusa'
  busy(t('Reading the slicer’s settings…'))
  $('#pf-machine').innerHTML = ''
  $('#pf-process').innerHTML = ''
  $('#pf-filament').innerHTML = ''
  $('#pf-plate').innerHTML = ''
  const names = p?.slicer === id && p.machine ? [p.machine] : (await app.api(`/api/slicers/${id}`)).machines.map((m) => m.name)
  if ($('#pf-slicer').value !== id) return
  $('#pf-machine').innerHTML = options(names)
  await fillProfiles()
}

async function fillProfiles() {
  forget()
  const [id, machine] = [$('#pf-slicer').value, $('#pf-machine').value]
  const p = printer()
  busy(t('Reading the slicer’s settings…'))
  $('#pf-slice').disabled = true
  const r = await app.api(`/api/slicers/${id}?machine=${encodeURIComponent(machine)}`)
  if ($('#pf-slicer').value !== id || $('#pf-machine').value !== machine) return
  // The last ones this printer was sent, where they still fit it.
  $('#pf-process').innerHTML = options(r.process, r.process.includes(p?.process) ? p.process : r.process[0])
  $('#pf-filament').innerHTML = options(r.filament, r.filament.includes(p?.filament) ? p.filament : r.filament[0])
  choices = r
  fillPlates()
  busy(r.process.length && r.filament.length ? '' : t('The slicer has no process or filament for this printer.'))
  $('#pf-slice').disabled = !(r.process.length && r.filament.length)
}

/** The plates the filament can be printed on, with the bed's temperature on each: the one chosen, else the one last used. */
function fillPlates() {
  forget()
  const beds = choices?.beds?.[$('#pf-filament').value]
  $('#pf-plate-wrap').hidden = !beds
  const names = Object.keys(beds ?? {})
  const want = [$('#pf-plate').value, printer()?.plate, choices?.plate].find((n) => names.includes(n)) ?? names[0] ?? ''
  $('#pf-plate').innerHTML = options(names.map((n) => ({ value: n, label: `${n} · ${beds[n]} °C` })), want)
}

function busy(text) {
  $('#pf-msg').classList.remove('bad-text')
  $('#pf-msg').textContent = text
}
function failedPrint(err) {
  if (err?.quiet) return
  $('#pf-msg').classList.add('bad-text')
  $('#pf-msg').textContent = err.message
}

/** What was sliced no longer holds. */
function forget() {
  if (made) made = { job: made.job }
  $('#pf-made').hidden = true
  $('#pf-picture').hidden = true
  $('#pf-file').hidden = true
  $('#pf-send').hidden = true
  $('#pf-start').checked = false
  $('#pf-slice').classList.add('primary')
}

const duration = (min) => (min >= 60 ? t('{h} h {m} min', { h: Math.floor(min / 60), m: Math.round(min % 60) }) : t('{m} min', { m: Math.max(1, Math.round(min)) }))

async function slice() {
  forget()
  const job = made.job
  const body = { slicer: $('#pf-slicer').value, machine: $('#pf-machine').value, process: $('#pf-process').value, filament: $('#pf-filament').value, plate: $('#pf-plate-wrap').hidden ? '' : $('#pf-plate').value, orient: !$('#pf-orient-wrap').hidden && $('#pf-orient').checked, copies: Math.trunc(Number($('#pf-copies').value)) || 1, with: [...$('#pf-with-list').querySelectorAll('input:checked')].map((i) => i.value) }
  $('#pf-fields').disabled = true
  $('#pf-slice').disabled = true
  busy(t('Slicing…'))
  try {
    const r = await app.api(`/api/jobs/${job}/print`, { method: 'POST', body: JSON.stringify(body) })
    if (made?.job !== job) return
    made = { job, ...r }
    const facts = [r.parts > 1 && t('{n} parts', { n: r.parts }), r.minutes && duration(r.minutes), r.grams && t('{n} g of filament', { n: r.grams }), r.layers && t('{n} layers', { n: r.layers }), r.height && tu('{mm} mm high', { mm: lenAsIs(Math.round(r.height * 10) / 10, 1) }), r.bed && t('bed {n} °C', { n: r.bed })].filter(Boolean)
    $('#pf-facts').textContent = facts.join(' · ') || t('Sliced.')
    $('#pf-warn').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')
    const p = printer()
    const project = p?.kind === 'bambu' || (!p && body.slicer === 'bambu')
    $('#pf-file').href = `/api/jobs/${job}/print/${r.slice}${project ? '?kind=project' : ''}`
    $('#pf-picture').hidden = !r.picture
    if (r.picture) {
      $('#pf-picture img').src = `/api/jobs/${job}/print/${r.slice}?kind=picture`
      $('#pf-picture figcaption').textContent = r.supports ? t('As it will be printed: the part blue, its supports orange, a brim or tower grey.') : t('As it will be printed: the part blue, a brim or tower grey. It has no supports.')
    }
    $('#pf-made').hidden = false
    $('#pf-file').hidden = false
    $('#pf-send').hidden = !p
    $('#pf-send').textContent = p ? t('Send to {name}', { name: p.name }) : ''
    $('#pf-start-wrap').hidden = !p || p.kind === 'bambu'
    $('#pf-bambu').hidden = p?.kind !== 'bambu'
    $('#pf-slice').classList.remove('primary')
    busy('')
    // Below the choices: what it came to is what is looked at next.
    $('#pf-made').scrollIntoView({ block: 'end' })
    // Remembered for this printer's next part.
    if (p && (p.process !== body.process || p.filament !== body.filament || p.plate !== body.plate)) await app.api('/api/printers', { method: 'POST', body: JSON.stringify({ id: p.id, process: body.process, filament: body.filament, plate: body.plate, ...(p.slicer ? {} : { slicer: body.slicer, machine: body.machine }) }) }).then(app.refresh).catch(() => {})
  } finally {
    $('#pf-fields').disabled = false
    $('#pf-slice').disabled = false
  }
}

async function sendIt() {
  const p = printer()
  if (!p || !made?.slice) return
  const start = !$('#pf-start-wrap').hidden && $('#pf-start').checked
  if (start && !(await ask(t('Start printing on {name} at once? Its bed must be clear and the filament loaded.', { name: p.name }), { ok: t('Send and start'), safe: true }))) return
  $('#pf-send').disabled = true
  busy(t('Sending…'))
  try {
    const r = await app.api(`/api/jobs/${made.job}/print/send`, { method: 'POST', body: JSON.stringify({ slice: made.slice, printer: p.id, start }) })
    $('#print-dlg').close()
    notify(r.started ? t('{name} has {file} and is starting it.', { name: p.name, file: r.name }) : start ? t('{name} has {file}, but did not start it: start it there.', { name: p.name, file: r.name }) : t('{name} has {file}: start it there when you are ready.', { name: p.name, file: r.name }))
  } catch (err) {
    if (/again/.test(err.code ?? '')) forget()
    throw err
  } finally {
    $('#pf-send').disabled = false
  }
}
