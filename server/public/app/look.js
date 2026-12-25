// SPDX-License-Identifier: AGPL-3.0-only
// A scan looked at before it runs (server look.js): shown as its file has it,
// with what it is to be, the tools to mark it, and one button that keeps all
// of it and starts the run.

import { $, api, detail, esc, selected, state } from './core.js'
import { language, mark, t, tn } from '../i18n.js'
import { len, lenAsIs, tu, unitWord } from '../lengths.js'
import { lendTools, openToolNamed } from '../tools/bar.js'
import { keepPrepare } from '../tools/prepare.js'
import { fail, notify } from '../ui.js'
import { paidWords } from '../whichmodel.js'
import { select } from './detail.js'
import { refresh } from './header.js'
import { howLongFor, takesWords } from './howlong.js'
import { lookPhotos } from './photos.js'
import { forgetParts, modelParts, showParts } from './severalparts.js'
import { answeredFor, uploads } from './upload.js'

/** A job the window shows before it runs: not started (or cancelled before any run), its files all in. */
export const looking = (job) => Boolean(job?.look) && !uploads.has(job.id)
/** One of those still to be started: not a scan whose parts are modelled each by itself (severalparts.js). */
const waitsToStart = (job) => looking(job) && !job.splitInto

// What the service read of each scan looked at, by job: { key, facts, shape }. The shape (what is drawn) is asked for
// once for a file as it stands; the facts each time, as the units chosen change them.
const read = new Map()

/**
 * What a job's scan is, and what the view draws of it: { facts, shape (Float32Array, or null where nothing is
 * drawn) }. facts.job is the job as the service has it now, its tools as the look allows them.
 */
export async function lookOf(job) {
  const facts = await api(`/api/jobs/${job.id}/look`)
  let kept = read.get(job.id)
  if (kept?.key !== facts.key) {
    let shape = null
    if (facts.shown) {
      const r = await fetch(`/api/jobs/${job.id}/look/shape`)
      if (r.ok) shape = new Float32Array(await r.arrayBuffer())
    }
    kept = { key: facts.key, shape }
    // A few at most: each is up to some megabytes of corners.
    if (read.size >= 3) read.delete(read.keys().next().value)
    read.set(job.id, kept)
  }
  kept.facts = facts
  return { facts, shape: kept.shape }
}
/** The facts last read for a job, or null. */
const factsOf = (job) => read.get(job?.id)?.facts ?? null

const UNIT_WORDS = { mm: mark('millimetres'), cm: mark('centimetres'), m: mark('metres'), in: mark('inches'), ft: mark('feet') }
const WHY_NO_SHAPE = {
  none: mark('No scan among this part’s files.'),
  step: mark('A STEP has no points to show before it is opened: it is shown once it runs.'),
  large: mark('This scan is too large to show before it runs. It can still be started.'),
  unread: mark('This file could not be read to show it. It can still be started: the engine may read it.'),
}
const WHY_NO_TOOLS = {
  clean: mark('Turn it round to check it is the right scan. Its cleanup has its own tools, once it has started.'),
  pieces: mark('The pieces are shown as their files have them. They are placed on each other when the part runs: the box, the brush and the hints come after that.'),
  far: mark('This scan lies far from its file’s origin: it is shown from its corner. The box, the brush and the hints come once it has run.'),
  cleaned: mark('This scan is cleaned into millimetres first: the box, the brush and the hints come once it has run.'),
}

/** The button's words: what pressing it does to this job. */
function startWords(job) {
  if (job.purpose === 'clean') return t('Clean this scan')
  if (job.purpose === 'inspect') return t('Check it against the part')
  if (job.llm?.provider === 'hand') return job.checkAxes ? t('Start, and stop at the axes check') : t('Prepare the scan')
  return job.checkAxes ? t('Start, and stop at the axes check') : t('Build this part')
}

/** The line of facts: the file, how much of it, its size, and the units it is read in. */
function factsLine(f) {
  const out = []
  if (f.files?.length > 1) out.push(tn(f.files.length, '{n} file', '{n} files'))
  else if (f.file) out.push(f.file)
  const n = (v) => Number(v).toLocaleString(language())
  if (f.triangles) out.push(tn(f.triangles, '{n} triangle', '{n} triangles', { n: n(f.triangles) }))
  else if (f.points) out.push(tn(f.points, '{n} point', '{n} points', { n: n(f.points) }))
  if (f.sizeMm) out.push(`${f.sizeMm.map((v) => len(v, v < 10 ? 2 : 1)).join(' × ')} ${unitWord()}`)
  if (f.reference) out.push(t('checked against {file}', { file: f.reference }))
  return out.join(' · ')
}

/** Under the facts: what is drawn (all of it, or thinned), and how its units were come by. */
function noteLine(f) {
  // A LAZ is read by the app alone (server laz.js): the engine would not read it either, and the reason says the way round.
  if (/\bLAZ\b/.test(f.error ?? '')) return f.error
  if (f.error || f.why) return t(WHY_NO_SHAPE[f.why] ?? WHY_NO_SHAPE.unread)
  const out = f.doubt ? [f.doubt] : []
  if (f.shown?.thinned) out.push(f.shown.kind === 'mesh' ? t('Drawn with fewer triangles than it has: the run uses them all.') : t('Drawn with fewer points than it has: the run uses them all.'))
  const unit = t(UNIT_WORDS[f.units] ?? UNIT_WORDS.mm)
  out.push(f.unitsFrom === 'as chosen' ? t('Read in {unit}, as chosen.', { unit }) : f.unitsFrom?.startsWith('assumed') ? t('Read in {unit}: the file does not say.', { unit }) : t('Read in {unit}, as the file says.', { unit }))
  return out.join(' ')
}

// The cleanup presets, as the drop's own list has them (upload.js showCleanPresets): copied, so both read the same.
function fillCleanPresets(job) {
  const from = $('#next-clean')
  const to = $('#lk-clean')
  to.innerHTML = [...from.options].filter((o) => o.value).map((o) => `<option value="${esc(o.value)}">${esc(o.textContent)}</option>`).join('')
  const name = String(job.cleanPreset ?? '').toLowerCase()
  const at = [...to.options].find((o) => o.value.toLowerCase() === name || o.textContent.toLowerCase() === name)
  if (at) to.value = at.value
  else if (job.cleanPreset) {
    // A preset since renamed or deleted: the job keeps its own copy, said by its name.
    to.insertAdjacentHTML('afterbegin', `<option value="">${esc(job.cleanPreset)}</option>`)
    to.value = ''
  }
}

/** About how long the run takes, once enough runs like it are known (howlong.js). */
async function showTime(job) {
  const about = await howLongFor(job)
  if (detail?.job?.id !== job.id) return
  $('#lk-time').hidden = !about
  $('#lk-time').textContent = about ? takesWords(about) : ''
}

/** The part's own fields (server partfields.js), by the field that holds each. */
const OWN = [['lk-project', 'project'], ['lk-number', 'partNumber'], ['lk-revision', 'revision'], ['lk-serial', 'serial'], ['lk-customer', 'customer'], ['lk-inspector', 'inspector'], ['lk-pnote', 'note']]
/** What a check against a CAD part asks for besides: of what it is made and how warm it was (server parttemp.js). */
const WARM = [['lk-material', 'material'], ['lk-temp', 'temperature']]
let formOf = null
/** The panel over the view, for the job shown: hidden unless it is looked at; its fields filled when the job changes. */
export function showLookPanel(job) {
  const on = looking(job)
  $('#d-look').hidden = !on
  // What a scan is stopped for, over the view at either level.
  lendTools(on ? ['hints', 'prepare'] : [])
  if (!on) {
    formOf = null
    forgetParts()
    return
  }
  // A tool closed some other way than by its button (Esc, another level): the fields it folded come back.
  if (foldedByTool && !document.querySelector('[data-tool][aria-pressed="true"]')) {
    foldedByTool = false
    $('#lk-set').open = openBefore
  }
  const clean = job.purpose === 'clean'
  const inspect = job.purpose === 'inspect'
  $('#lk-start').textContent = startWords(job)
  const f = factsOf(job)
  $('#lk-facts').textContent = f ? factsLine(f) : t('Reading the scan…')
  $('#lk-note').textContent = [f ? noteLine(f) : '', paidWords(job, state)].filter(Boolean).join(' ')
  $('#lk-tools').hidden = !f
  if (f) $('#lk-tools').textContent = f.tools.mark ? (f.tools.brush ? t('Over the view: Measure it, Prepare it (a box to keep, a brush for what is not the part, smoothing), and Hints for what the scan cannot say. All of it goes with the run.') : t('Over the view: Measure it, Prepare it (a box to keep, smoothing), and Hints for what the scan cannot say. All of it goes with the run.')) : WHY_NO_TOOLS[f.tools.why] ? t(WHY_NO_TOOLS[f.tools.why]) : ''
  // So small it may be in inches, its units only assumed: offered, never done by itself.
  const hint = f?.unitsHint
  $('#lk-inches').hidden = !hint
  if (hint) {
    $('#lk-inches').innerHTML = `<span>${tu('This part is <b>{size} mm</b>, read as millimetres because the file does not say. If the file is in inches it is {inches} mm.', { size: hint.sizeMm.map((v) => lenAsIs(v)).join(' × '), inches: hint.ifInches.map((v) => lenAsIs(v)).join(' × ') })}</span> <button type="button" id="lk-inches-go">${esc(t('Read it as inches'))}</button>`
    $('#lk-inches-go').onclick = () => setUnits('in')
  }
  showParts(job)
  $('#lk-purpose-wrap').hidden = clean || inspect
  $('#lk-clean-wrap').hidden = !clean
  // A file that says its units (a STEP, a 3MF) is read in them whatever is chosen.
  $('#lk-units-wrap').hidden = Boolean(f?.unitsFixed)
  $('#lk-tol-wrap').hidden = clean
  $('#lk-desc-wrap').hidden = clean || inspect
  $('#lk-photos').hidden = clean || inspect
  for (const el of document.querySelectorAll('.lk-own')) el.hidden = clean
  for (const el of document.querySelectorAll('.lk-warm')) el.hidden = !inspect
  $('#lk-axes-wrap').hidden = clean || inspect
  $('#lk-frame-wrap').hidden = clean
  // The others waiting to be looked at: started as they are, with this one.
  const others = (state?.jobs ?? []).filter((j) => waitsToStart(j) && j.id !== job.id)
  $('#lk-all').hidden = !others.length || Boolean(job.splitInto)
  $('#lk-all').textContent = t('Start all {n} waiting', { n: others.length + 1 })
  $('#lk-always').checked = state?.settings?.pipeline?.lookFirst !== false
  // Filled from the job when another is shown; kept as typed while it is the same one.
  if (formOf === job.id) return
  formOf = job.id
  $('#lk-time').hidden = true
  showTime(job).catch(() => {})
  // Asked in New scan just now: folded, there to be changed.
  $('#lk-set').open = !answeredFor.has(job.id)
  if (!clean && !inspect) $('#lk-purpose').value = ['cad', 'print', 'sheet'].includes(job.purpose) ? job.purpose : 'cad'
  if (clean) fillCleanPresets(job)
  $('#lk-units').value = job.units ?? ''
  $('#lk-tol').value = job.tolerance ?? ''
  $('#lk-desc').value = job.description ?? ''
  lookPhotos.show(job.id, job.photos)
  for (const [id, key] of [...OWN, ...WARM]) $(`#${id}`).value = job.fields?.[key] ?? ''
  $('#lk-axes').checked = job.checkAxes === true
  $('#lk-frame').checked = job.scanFrame ?? state?.settings?.pipeline?.keepScanFrame === true
}

/** What the panel's fields say, as the service takes it (jobs.setDetails): only what this kind of job has. */
function detailsNow(job) {
  const clean = job.purpose === 'clean'
  const inspect = job.purpose === 'inspect'
  const out = {}
  if (!$('#lk-units-wrap').hidden) out.units = $('#lk-units').value || null
  if (clean) {
    if ($('#lk-clean').value) out.cleanPreset = $('#lk-clean').value
    return out
  }
  out.tolerance = $('#lk-tol').value === '' ? null : Number($('#lk-tol').value)
  out.scanFrame = $('#lk-frame').checked
  for (const [id, key] of OWN) out[key] = $(`#${id}`).value.trim()
  if (inspect) {
    for (const [id, key] of WARM) out[key] = $(`#${id}`).value.trim()
    return out
  }
  out.purpose = $('#lk-purpose').value
  out.description = $('#lk-desc').value.trim()
  out.checkAxes = $('#lk-axes').checked
  return out
}

/** The fields kept with the job, the page following: its head drawn again, and the view where the units changed. */
async function keepDetails(patch, { redraw = false } = {}) {
  const job = detail?.job
  if (!job || !looking(job)) return null
  const j = await api(`/api/jobs/${job.id}/details`, { method: 'POST', body: JSON.stringify(patch ?? detailsNow(job)) })
  if (detail?.job?.id !== j.id) return j
  detail.job = j
  if (redraw) await select(j.id)
  else showLookPanel(j)
  return j
}

/** The file read in other units: a box drawn so far is kept first (in the file's own numbers), then all is drawn again. */
async function setUnits(units) {
  const job = detail?.job
  if (!job) return
  try {
    if (job.canHint) await keepPrepare(job).catch(() => {})
    $('#lk-units').value = units ?? ''
    await keepDetails({ units: units || null }, { redraw: true })
  } catch (err) {
    fail(err)
  }
}

for (const id of ['lk-purpose', 'lk-clean', 'lk-tol', 'lk-desc', 'lk-axes', 'lk-frame', ...[...OWN, ...WARM].map(([id]) => id)]) $(`#${id}`).onchange = () => keepDetails().catch(fail)
$('#lk-units').onchange = () => setUnits($('#lk-units').value)

// A tool open over the view takes the room the fields had: they fold away while one is open, and come back when it is
// closed. Opened or folded by hand, they stay as the person left them until the next tool.
let foldedByTool = false
let openBefore = true
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-tool], [data-borrow]') || $('#d-look').hidden) return
  const open = Boolean(document.querySelector('[data-tool][aria-pressed="true"]'))
  if (open === foldedByTool) return
  if (open) openBefore = $('#lk-set').open
  foldedByTool = open
  $('#lk-set').open = open ? false : openBefore
})

let starting = false
/** All that was set kept with the job, then the run started: the fields, then the box, the brush's marks and the smoothing. */
async function start({ all = false } = {}) {
  const job = detail?.job
  if (!job || !looking(job) || starting) return
  starting = true
  $('#lk-start').disabled = true
  try {
    const others = all ? state.jobs.filter((j) => waitsToStart(j) && j.id !== job.id) : []
    const now = (await keepDetails()) ?? job
    // Refused where too much is marked: Prepare says so in its own panel, opened for it to be read.
    if (now.canHint && (await keepPrepare(now)) === false) return openToolNamed('prepare')
    await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
    const failed = []
    for (const j of others) {
      await api(`/api/jobs/${j.id}/start`, { method: 'POST' }).catch((err) => failed.push(`${j.name}: ${err.message}`))
    }
    read.delete(job.id)
    for (const j of others) read.delete(j.id)
    await refresh()
    if (selected === job.id) await select(job.id)
    if (failed.length) notify(failed.join(' · '), { bad: true })
  } catch (err) {
    fail(err)
  } finally {
    starting = false
    $('#lk-start').disabled = false
  }
}
$('#lk-start').onclick = () => start()
// Each part of the scan modelled by itself (severalparts.js): what was set goes with each, so it is kept first.
document.addEventListener('model-parts', async (e) => {
  const job = detail?.job
  if (!job || !looking(job) || starting) return
  starting = true
  $('#lk-start').disabled = true
  try {
    const now = (await keepDetails()) ?? job
    if (now.canHint && (await keepPrepare(now)) === false) return openToolNamed('prepare')
    await modelParts(now, e.detail.parts)
  } catch (err) {
    fail(err)
  } finally {
    starting = false
    $('#lk-start').disabled = false
  }
})
$('#lk-all').onclick = () => start({ all: true })

// "Show each scan before it runs": kept in Settings (pipeline.lookFirst), for the scans dropped from now on.
$('#lk-always').onchange = () => {
  const lookFirst = $('#lk-always').checked
  api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { lookFirst } }) })
    .then(() => {
      if (state.settings) state.settings.pipeline = { ...state.settings.pipeline, lookFirst }
      if (!lookFirst) notify(t('From now on a scan starts as soon as it is in. Turn it back on in Settings, Pipeline.'))
    })
    .catch(fail)
}
