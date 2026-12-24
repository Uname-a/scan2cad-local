// SPDX-License-Identifier: AGPL-3.0-only
// Help › Refusals (PARITY.md X2): what the engine would not do in Studio, or
// could not build, over all the parts, counted by operation, each with its
// fields and the engine's own words. Read off the service, which keeps them
// beside the parts (studiorefusals.js); a CSV to take along.

import { $, api, esc } from './core.js'
import { openSheet } from '../guidebox.js'
import { dateTimeText, num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { kindWord } from './tree.js'

const OUTCOMES = { refused: mark('refused'), failed: mark('did not build'), broke: mark('broke a later feature'), lost: mark('the engine stopped answering') }
const when = (at) => dateTimeText(at, { dateStyle: 'short', timeStyle: 'short' })
/** An operation by the feature's kind as the lists say it, or the engine's tool by its name. */
const said = (op) => (kindWord(op) !== op ? kindWord(op) : op.replace(/^reverse_/, '').replaceAll('_', ' '))
const took = (ms) => (ms > 0 ? t('{n} s', { n: num(ms / 1000, 1) }) : '')

function rowHtml(r) {
  const fields = JSON.stringify(r.fields ?? {}, null, 1)
  return `<details class="refusal"><summary><b>${esc(said(r.kind ?? r.tool ?? ''))}</b> ${esc(r.feature ? `“${r.feature}”` : '')} <span class="dim">${esc([t(OUTCOMES[r.outcome] ?? r.outcome), r.part, when(r.at), took(r.ms)].filter(Boolean).join(' · '))}</span><br>${esc(r.words)}</summary><pre class="small">${esc(`${r.tool ?? ''} ${fields}`.trim())}</pre></details>`
}

function draw(body, { total, operations, refusals }) {
  if (!total) {
    body.innerHTML = `<p>${esc(t('Nothing yet. When the engine refuses a step in Studio, or a feature does not build, it is listed here.'))}</p>`
    return
  }
  body.innerHTML = `
    <p>${esc(tn(total, '{n} in all.', '{n} in all.'))} <a class="link" href="/api/refusals?format=csv" download>${esc(t('All of them as a CSV'))}</a></p>
    <table class="cmp refusals"><thead><tr><th>${esc(t('Operation'))}</th><th class="num">${esc(t('Times'))}</th><th class="num">${esc(t('Parts'))}</th><th>${esc(t('Last'))}</th></tr></thead><tbody>${operations.map((o) => `<tr><td>${esc(said(o.operation))}</td><td class="num">${o.count}</td><td class="num">${o.parts}</td><td>${esc(when(o.last))}</td></tr>`).join('')}</tbody></table>
    <h3>${esc(refusals.length < total ? t('The latest {n}', { n: refusals.length }) : t('Each of them'))}</h3>
    ${refusals.map(rowHtml).join('')}`
}

async function openRefusals() {
  let report = null
  let why = ''
  try {
    report = await api('/api/refusals')
  } catch (err) {
    why = err.message
  }
  openSheet(t('Refusals'), (body) => (report ? draw(body, report) : (body.textContent = why)), { about: t('Steps in Studio that the engine refused or could not build. The engine’s words are in English. They are kept beside your parts and sent nowhere.') })
}
$('#h-refusals').onclick = openRefusals
