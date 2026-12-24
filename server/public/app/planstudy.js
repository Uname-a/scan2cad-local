// SPDX-License-Identifier: AGPL-3.0-only
// A measuring plan's repeatability study in its window (server
// repeatability.js, CAPTURE.md Y93; Engineer): begun and ended, who has
// scanned what so far, and for each dimension how much of its tolerance the
// scatter takes. The verdict stands in words, the figures beside it.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'

/** As core.js has it, which cannot be read without its page: the tests read this. */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const pct = (v) => (Number.isFinite(v) ? `${num(100 * v, v < 0.1 ? 1 : 0)} %` : '—')

/** What a dimension's study says: { text, cls }. */
export function studyVerdict(d) {
  if (d.verdict === 'good') return { text: t('good'), cls: 'ok' }
  if (d.verdict === 'some') return { text: t('may do, by what it is for'), cls: 'warn' }
  if (d.verdict === 'unfit') return { text: t('not fit for this dimension'), cls: 'bad' }
  if (!d.parts) return { text: t('cannot be told: each person has to scan the same two parts or more, twice or more'), cls: 'warn' }
  if (!d.shares) return { text: t('cannot be told: it has one limit only'), cls: 'warn' }
  return { text: t('cannot be told: one person only'), cls: 'warn' }
}

/** What the study is made of so far, in words. */
export function studyWords(s) {
  const out = [s.people.length ? s.people.map((p) => t('{name}: {runs} of {parts}', { name: p.name, runs: tn(p.runs, '{n} scan', '{n} scans'), parts: tn(p.parts, '{n} part', '{n} parts') })).join('; ') : t('No scan counted yet')]
  if (s.unnamed) out.push(tn(s.unnamed, '{n} scan has no serial number or no inspector and is not counted', '{n} scans have no serial number or no inspector and are not counted'))
  if (s.again) out.push(tn(s.again, '{n} was the same scan again and is not counted', '{n} were the same scans again and are not counted'))
  return `${out.join('. ')}.`
}

/** The study drawn in box; send(on): begun or ended. csv: where its file is. */
export function drawStudy(box, s, { send, csv }) {
  const about = t('The same parts scanned several times by several people show how far the measuring can be trusted: how much of each tolerance the scatter alone takes. The usual study is {parts} parts, {people} people, {times} scans each. Each scan needs the part’s serial number and the inspector’s name (New scan, or the details file beside it), and the part has to be taken off and set down again between scans.', { parts: 10, people: 3, times: 3 })
  const head = `<h3>${esc(t('Repeatability study'))}</h3>`
  if (!s) box.innerHTML = `${head}<p class="dim small">${esc(about)}</p><p class="row"><button type="button" class="small" data-study="on">${esc(t('Begin a study'))}</button></p>`
  else {
    const row = (d) => {
      const v = studyVerdict(d)
      const range = d.shares && Number.isFinite(d.shares.low) ? `<br><span class="dim">${esc(t('{low} to {high}', { low: pct(d.shares.low), high: pct(d.shares.high) }))}</span>` : ''
      return `<tr><td>${esc(d.name)}</td><td class="num">${pct(d.shares?.repeat)}</td><td class="num">${pct(d.shares?.person)}</td><td class="num">${pct(d.shares?.both)}${d.shares?.both == null ? '' : range}</td><td class="n-${v.cls}">${esc(v.text)}${d.parts ? `<br><span class="dim small" style="font-weight: normal">${esc(t('{parts} parts, {people} people, {times} times', { parts: d.parts, people: d.people.length, times: d.times }))}</span>` : ''}</td></tr>`
    }
    box.innerHTML = `${head}${s.on ? `<p class="dim small">${esc(about)}</p>` : ''}
      <p class="small">${esc(s.on ? t('A study is on: every scan this plan measures counts.') : t('The last study has ended.'))} ${esc(studyWords(s))}</p>
      <p class="row">${s.on ? `<button type="button" class="small" data-study="off">${esc(t('End the study'))}</button>` : `<button type="button" class="small" data-study="on">${esc(t('Begin another study'))}</button>`}<a class="link small" href="${esc(csv)}" download>${esc(t('The study as CSV'))}</a></p>
      ${s.runs ? `<table class="cmp"><thead><tr><th>${esc(t('Dimension'))}</th><th class="num" title="${esc(t('The same person, the same part, again'))}">${esc(t('Repeat'))}</th><th class="num" title="${esc(t('Another person, the same part'))}">${esc(t('Person'))}</th><th class="num" title="${esc(t('Both together, and the range it lies in, 95 in 100'))}">${esc(t('Of the tolerance'))}</th><th>${esc(t('Result'))}</th></tr></thead><tbody>${s.dimensions.map(row).join('')}</tbody></table>
      <p class="dim small">${esc(t('Under {good} of the tolerance is good; over {unfit} is not fit for that dimension, and the reports of the parts measured after the study say so. By gauge R&R, analysis of variance.', { good: pct(s.good), unfit: pct(s.unfit) }))}</p>` : ''}`
  }
  const button = box.querySelector?.('[data-study]')
  if (button) button.onclick = () => send(button.dataset.study === 'on')
}
