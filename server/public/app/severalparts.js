// SPDX-License-Identifier: AGPL-3.0-only
// Several parts in one scan (server partsplit.js, ROADMAP A9): asked once, on
// the panel of a scan looked at before it runs, each part in its own colour
// in the 3D view. Yes makes a part of each, where it lay; without an answer
// the scan is built as one part, as ever. A finished one offers one STEP of
// them all, in place.

import { $, api, detail, esc, state, viewer } from './core.js'
import { t, tn } from '../i18n.js'
import { len, unitWord } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { select } from './detail.js'
import { refresh } from './header.js'

/** A colour a part, far enough apart to be told by, on a light ground or a dark one; the rest of the scan is grey. */
const COLOURS = ['#2f81f7', '#e5792b', '#2ea56b', '#b05fd6', '#d9b21c', '#1ba6b8', '#e0528b', '#8a9a2a', '#7a6ff0', '#c0613f', '#4fae9b', '#9b6b8f']
const GREY = '#8b8f96'

/** What was asked of the scan shown: { job, key, facts, labels, off (the numbers left out) }. */
let asked = null

/** A scan just drawn: whether it holds several parts, asked on the panel once it is known. key: the scan as it was read. */
export async function askParts(job, key) {
  if (asked?.job === job.id && asked.key === key) return showParts(job)
  const mine = (asked = { job: job.id, key, facts: null, labels: null, off: new Set() })
  showParts(job)
  const facts = await api(`/api/jobs/${job.id}/parts`).catch(() => null)
  if (!facts?.ask || asked !== mine) return
  const r = await fetch(`/api/jobs/${job.id}/parts/shape`)
  if (!r.ok || asked !== mine) return
  Object.assign(mine, { facts, labels: new Uint8Array(await r.arrayBuffer()) })
  if (asked === mine && detail?.job?.id === job.id) showParts(detail.job)
}
/** The scan shown is another, or none: nothing asked. */
export function forgetParts() {
  asked = null
  $('#lk-parts').hidden = true
}

/** What of the scan goes into no part, in words. */
function leftWords(left) {
  const out = []
  if (left?.table) out.push(t('the table'))
  if (left?.markers) out.push(tn(left.markers, '{n} marker block', '{n} marker blocks'))
  if (left?.loose) out.push(t('loose bits'))
  return out.length ? t('Left out: {what}.', { what: out.join(', ') }) : ''
}

const siblings = (id) => (state?.jobs ?? []).filter((j) => j.splitFrom?.id === id).sort((a, b) => a.splitFrom.k - b.splitFrom.k)
const hasStep = (j) => !['running', 'queued'].includes(j.status) && (j.outputs ?? []).some((f) => /\.(step|stp)$/i.test(f))

/** The panel's line, for the job shown: the question; or, once answered, its parts. */
export function showParts(job) {
  const box = $('#lk-parts')
  const made = siblings(job.id)
  if (made.length) {
    const step = made.filter(hasStep).length > 1 ? ` <a href="/api/jobs/${job.id}/assembly">${esc(t('One STEP of its parts, in place'))}</a>` : ''
    box.innerHTML = `<b>${esc(t('This scan’s parts are modelled each by itself:'))}</b> ${made.map((j) => `<button type="button" class="link" data-part="${esc(j.id)}">${esc(j.name)}</button>`).join(' ')}${step}`
    for (const b of box.querySelectorAll('[data-part]')) b.onclick = () => select(b.dataset.part)
    box.hidden = false
    return
  }
  const { facts, labels, off } = asked?.job === job.id ? asked : {}
  if (!facts || !labels) {
    box.hidden = true
    return
  }
  const some = facts.parts.length - off.size
  box.innerHTML = `<b>${esc(tn(facts.parts.length, 'This scan holds {n} part: model it?', 'This scan holds {n} parts: model each?'))}</b>
    <span class="look-parts-each">${facts.parts.map((p) => `<label class="row check"><input type="checkbox" data-k="${p.k}" ${off.has(p.k) ? '' : 'checked'}> <i style="background:${COLOURS[(p.k - 1) % COLOURS.length]}"></i> <span>${esc(`${p.size.map((v) => len(v, v < 10 ? 2 : 1)).join(' × ')} ${unitWord()}`)}</span></label>`).join('')}</span>
    <button type="button" id="lk-parts-go" ${some ? '' : 'disabled'}>${esc(some === facts.parts.length ? t('Model each part') : tn(some, 'Model {n} part', 'Model {n} parts'))}</button>
    <span class="dim small">${esc([t('Each is a run of its own, and one STEP then holds them where they lay. Untick what is no part, a clamp say.'), leftWords(facts.left)].filter(Boolean).join(' '))}</span>`
  box.hidden = false
  for (const c of box.querySelectorAll('[data-k]')) {
    c.onchange = () => {
      if (c.checked) off.delete(Number(c.dataset.k))
      else off.add(Number(c.dataset.k))
      showParts(detail.job)
      box.querySelector(`[data-k="${c.dataset.k}"]`)?.focus()
    }
  }
  $('#lk-parts-go').onclick = () => document.dispatchEvent(new CustomEvent('model-parts', { detail: { parts: facts.parts.map((p) => p.k).filter((k) => !off.has(k)) } }))
  viewer?.paintParts?.(labels, [GREY, ...facts.parts.map((p) => (off.has(p.k) ? GREY : COLOURS[(p.k - 1) % COLOURS.length]))])
}

/** The parts numbered made jobs of their own and started; the first is shown. */
export async function modelParts(job, parts) {
  const box = $('#lk-parts')
  for (const el of box.querySelectorAll('button, input')) el.disabled = true
  try {
    const { jobs } = await api(`/api/jobs/${job.id}/parts`, { method: 'POST', body: JSON.stringify({ parts }) })
    forgetParts()
    await refresh()
    await select(jobs[0].id)
    notify(tn(jobs.length, '{n} part of the scan is being modelled, in the group “{name}”.', '{n} parts of the scan are being modelled, in the group “{name}”.', { name: jobs[0].group }))
  } catch (err) {
    fail(err)
    if (detail?.job?.id === job.id) showParts(detail.job)
  }
}

/** The line among a part's files for one STEP of the scan's parts, in place: '' unless two are finished. */
export function assemblyLine(job) {
  const all = job.splitFrom ? siblings(job.splitFrom.id) : []
  const n = all.filter(hasStep).length
  if (n < 2) return ''
  return `<a href="/api/jobs/${job.id}/assembly" title="${esc(job.splitFrom.name)}"><span class="ext">STEP</span><span>${esc(n === all.length ? t('the scan’s {n} parts in place, one file', { n }) : t('{n} of the scan’s {of} parts in place, one file', { n, of: all.length }))}</span></a>`
}
