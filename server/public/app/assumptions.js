// SPDX-License-Identifier: AGPL-3.0-only
// What the model assumed (agent finish): the regions it inferred, shown
// amber in the 3D view and numbered where it said they are; the choices that
// could fairly go the other way, each switched with one click (the change is
// made by the AI model, as an instruction is); and its other decisions.

import { $, FINISHED, api, detail, esc, level, state, viewer } from './core.js'
import { t, tn } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { ask } from '../ui.js'
import { paidWords } from '../whichmodel.js'
import { select } from './detail.js'
import { addMarks, showMarks } from './marks.js'
import { setNote, showLook, writeNote } from './view.js'

const pointOk = (at) => Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)

export function syncInferred(result) {
  const on = $('#v-inferred').checked
  // The shading is on the deviation's look of the part, not on its STEP's faces; it numbers the regions itself.
  if (on) {
    showLook('deviation')
    showMarks('assumed', false)
  }
  viewer?.setInferred(on, result?.agent?.finish?.inferred ?? [])
  if (on) setNote(t('Amber: the part where no scan is near — inferred by the model, or not scanned. The numbers are the regions the model named, listed under What the model assumed.'))
  else writeNote()
}

// Each region it named a place for, at its number in the list.
addMarks('assumed', { button: '#a-show, #d-assumed-show', colour: '#d9861a', places: () => (detail?.result?.agent?.finish?.inferred ?? []).flatMap((r, i) => (pointOk(r.at) ? [{ at: r.at, text: String(i + 1) }] : [])) })

/** Each choice's state from the part's changes: switched (to the other reading) or as built. */
function choiceStates(result) {
  const states = new Map()
  for (const e of result?.edits ?? []) if (e.choice) states.set(e.choice.index, !e.choice.back)
  return states
}

/** The run's photo of that number (server photos.js photosFor): those not given with a change, in their order. */
const photoOf = (job, n) => {
  const p = (job.photos ?? []).filter((x) => !x.change)[n - 1]
  return p ? `/api/jobs/${job.id}/photos/${p.id}` : '#'
}

/** A size a sketch was given by hand that the scan did not say (server chosen.js), on one line. */
const chosenSaid = (c) => {
  const n = (v) => `${Math.round(v * 1000) / 1000}${c.kind === 'angle' ? '°' : ' mm'}`
  return c.v === undefined ? t('{sketch}: held so where the scan cannot tell it from that ({kind}).', { sketch: c.sketch, kind: c.kind }) : t('{sketch}: {size} taken where the scan reads {was}{label}.', { sketch: c.sketch, size: n(c.v), was: n(c.was ?? c.v), label: c.label ? ` (${c.label})` : '' })
}

export function showAssumptions(job, result) {
  const f = result?.agent?.finish
  const inferred = f?.inferred ?? []
  const choices = f?.choices ?? []
  const other = [...(f?.assumptions ?? []), ...(result?.chosen ?? []).map(chosenSaid)]
  const box = $('#d-assume')
  box.hidden = (!inferred.length && !choices.length && !other.length)
  // Simple: said on one line under the request, the list itself a click below.
  const n = inferred.length + choices.length
  $('#d-assumed').hidden = !n
  $('#d-assumed-go').textContent = tn(n, 'One thing the model assumed', '{n} things the model assumed')
  $('#v-inferred-wrap').hidden = !inferred.length && !result?.deviationMap?.reference
  if (box.hidden) return
  $('#a-error').hidden = true
  $('#a-inferred').innerHTML = inferred
    .map((r) => `<li><b>${esc(saySizes(r.region))}</b> — ${esc(saySizes(r.evidence))}${r.photo ? ` <a class="link small" href="${esc(photoOf(job, r.photo))}" target="_blank" rel="noopener">${esc(t('From photo {n}: what is there, not a measured size.', { n: r.photo }))}</a>` : ''}${pointOk(r.at) ? '' : ` <span class="dim">${esc(t('(no place given)'))}</span>`}</li>`)
    .join('')
  const states = choiceStates(result)
  const idle = FINISHED.includes(job.status)
  $('#a-choices').innerHTML = choices
    .map((c, i) => {
      const switched = states.get(i) === true
      return `<li class="${switched ? 'switched' : ''}"><span class="what">${
        switched
          ? `<span>${t('Switched to: <b>{other}</b>', { other: esc(saySizes(c.other)) })}</span><span class="dim small">${esc(t('Built first: {built}', { built: saySizes(c.built) }))}</span>`
          : `<span>${t('Built: <b>{built}</b>', { built: esc(saySizes(c.built)) })}</span><span class="dim small">${esc(t('Or: {other}', { other: saySizes(c.other) }))}</span>`
      }</span><button type="button" data-choice="${i}" data-back="${switched}" data-other="${esc(c.other)}" ${idle ? '' : 'disabled'}>${esc(switched ? t('Switch back') : t('Make it: {other}', { other: saySizes(c.other) }))}</button></li>`
    })
    .join('')
  // Its working notes folded (PLAN UX-5): the regions it inferred and the choices come first; an engineer sees them open.
  $('#a-other').innerHTML = other.map((a) => `<li>${esc(saySizes(a))}</li>`).join('')
  $('#a-more').hidden = !other.length
  $('#a-more').open = level() === 'engineer'
  $('#a-more-sum').textContent = tn(other.length, 'One other decision', '{n} other decisions')
  $('#a-note').textContent = choices.length
    ? t('A switch asks the AI model to rebuild the part that way, as "Ask for a change" does (usually a few cents and a minute or two). Back to the part as built, under Ask for a change, undoes every change.')
    : ''
}

$('#d-assumed-go').onclick = () => $('#d-assume').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
$('#a-choices').onclick = async (e) => {
  const b = e.target.closest('button[data-choice]')
  if (!b || !detail) return
  const back = b.dataset.back === 'true'
  // No AI model set up: said first, with the way to set one up, rather than asked and then refused (AUDIT-2026-11-30 U12).
  if (!(state?.settings?.pipeline?.useLlm && state.settings.llm?.model)) {
    if (await ask(t('No AI model is set up yet. Set one up now?'), { ok: t('Set up') })) location.href = '/setup.html?back'
    return
  }
  // The model's words end with their own full stop: taken off before the question's mark ("…run through.?").
  const other = String(b.dataset.other ?? '').replace(/[\s.。!！]+$/u, '')
  const asked = back ? t('Ask the AI model to change it back to how it was built first?') : t('Ask the AI model to rebuild the part with this: {other}?', { other })
  if (!(await ask([asked, paidWords(detail.job, state, { change: true })].filter(Boolean).join(' ')))) return
  try {
    await api(`/api/jobs/${detail.job.id}/model`, { method: 'POST', body: JSON.stringify({ choice: Number(b.dataset.choice), back }) })
    select(detail.job.id)
  } catch (err) {
    $('#a-error').textContent = err.message
    $('#a-error').hidden = false
  }
}
$('#v-inferred').onchange = () => syncInferred(detail?.result)
