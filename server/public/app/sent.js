// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's record of its AI model runs (server transcript.js), for a client who must know what left the
// building: what went to the model's provider, in order and with sizes, the pictures (served from /seen/),
// the model's answers marked as received, and whether the part's file names were kept out.

import { $, api, esc, shownJob } from './core.js'
import { t, tn } from '../i18n.js'
import { fail } from '../ui.js'
import { stat } from './detail.js'
import { fmtSize } from './words.js'

const sentDlg = $('#sent-dlg')
const charsText = (n) => (n == null ? '—' : n >= 1e6 ? t('{n} M characters', { n: (n / 1e6).toFixed(1) }) : n >= 1000 ? t('{n} k characters', { n: (n / 1000).toFixed(1) }) : tn(n, '{n} character', '{n} characters'))
const sentPre = (text) => (text ? `<pre class="sent-text">${esc(text)}</pre>` : '')
/** One line of the record: sent (up), received (down), or the run's own news (info). */
function sentLine(dir, title, size, body = '', cls = '') {
  const tag = dir === 'up' ? t('Sent') : dir === 'down' ? t('Received') : ''
  const head = `${tag ? `<span class="dir">${esc(tag)}</span>` : ''}<span class="what">${esc(title)}</span>${size ? `<span class="size">${esc(size)}</span>` : ''}`
  return `<li class="${dir} ${cls}" data-dir="${dir}">${body ? `<details><summary>${head}</summary>${body}</details>` : `<div class="sent-row">${head}</div>`}</li>`
}
function sentPictures(jobId, pictures, dir = 'up') {
  const sentN = pictures.filter((p) => p.sent).length
  const bytes = pictures.filter((p) => p.sent).reduce((n, p) => n + (p.bytes ?? 0), 0)
  const title = sentN === pictures.length ? tn(sentN, '{n} picture', '{n} pictures') : t('{sent} of {n} pictures', { sent: sentN, n: pictures.length })
  const thumbs = pictures
    .map((p) => {
      const cap = `${p.bytes ? fmtSize(p.bytes) : ''}${p.sent ? '' : ` · ${t('kept here, not sent')}`}`
      const img = p.file ? `<a href="/api/jobs/${encodeURIComponent(jobId)}/seen/${encodeURIComponent(p.file)}" target="_blank" rel="noopener"><img loading="lazy" src="/api/jobs/${encodeURIComponent(jobId)}/seen/${encodeURIComponent(p.file)}" alt="${esc(t('A picture of the part'))}"></a>` : `<span class="no-pic">${esc(t('not kept'))}</span>`
      return `<figure class="${p.sent ? '' : 'not-sent'}">${img}<figcaption>${esc(cap)}</figcaption></figure>`
    })
    .join('')
  return `<li class="${dir} pics" data-dir="${dir}" data-pics><div class="sent-row"><span class="dir">${esc(dir === 'up' ? t('Sent') : '')}</span><span class="what">${esc(title)}</span><span class="size">${esc(bytes ? fmtSize(bytes) : '')}</span></div><div class="thumbs">${thumbs}</div></li>`
}
function sentRun(run, i, jobId) {
  const s = run.start
  const L = []
  if (s) {
    const when = s.t ? new Date(s.t).toLocaleString() : ''
    const names = s.hiddenNames ? `<span class="tag on">${esc(t('File names kept out'))}</span>` : `<span class="tag">${esc(t('File names as they are'))}</span>`
    L.push(`<li class="run" data-dir="run"><b>${esc(s.instruction ? t('A change asked for') : t('The build'))}</b><span class="dim">${esc([when, s.model].filter(Boolean).join(' · '))}</span>${names}</li>`)
  } else {
    L.push(`<li class="run" data-dir="run"><b>${esc(i ? t('Run {n}', { n: i + 1 }) : t('The build'))}</b><span class="dim small">${esc(t("Recorded before the app kept everything it sent: the app's instructions, the part's details and its notes are not in this part of the record; the tool answers and pictures are."))}</span></li>`)
  }
  let turn = 0
  let req = null
  for (const it of run.items) {
    if (it.kind === 'system') L.push(sentLine('up', t("The app's instructions to the model"), charsText(it.chars), sentPre(it.text) + (s?.tools?.length ? `<p class="dim small">${esc(t('With the tools it may call: {tools}.', { tools: s.tools.join(', ') }))}${s.toolsChars ? ` ${esc(charsText(s.toolsChars))}` : ''}</p>` : '')))
    else if (it.kind === 'opening') L.push(sentLine('up', t("The part's details: the opening message"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'request') req = it
    else if (it.kind === 'reply') {
      turn++
      const calls = it.calls.map((c) => c.label).join(', ')
      const u = it.usage
      const size = u ? t('{in} tokens in, {out} out', { in: u.input != null ? Number(u.input).toLocaleString() : '—', out: u.output != null ? Number(u.output).toLocaleString() : '—' }) : charsText(it.chars)
      const reqLine = req ? `<p class="dim small">${esc(req.images ? t('Its request carried {chars} and {n} pictures: the instructions and the whole conversation so far.', { chars: charsText(req.chars), n: req.images }) : t('Its request carried {chars}: the instructions and the whole conversation so far.', { chars: charsText(req.chars) }))}</p>` : ''
      L.push(sentLine('down', calls ? t('Turn {n}: the model called {calls}', { n: turn, calls }) : t('Turn {n}: the model wrote', { n: turn }), size, sentPre(it.text) + reqLine))
      req = null
    } else if (it.kind === 'result') {
      const cut = it.text.length < it.chars ? `<p class="dim small">${esc(t('The record keeps the first {kept}; all {sent} were sent.', { kept: charsText(it.text.length), sent: charsText(it.chars) }))}</p>` : it.atLeast ? `<p class="dim small">${esc(t('The record keeps the first {kept}; more may have been sent.', { kept: charsText(it.text.length) }))}</p>` : ''
      L.push(sentLine('up', it.isError ? t('{tool}: refused, and why', { tool: it.tool }) : t('{tool}: its answer', { tool: it.tool }), `${it.atLeast ? '≥ ' : ''}${charsText(it.chars)}`, sentPre(it.text) + cut, it.isError ? 'refused' : ''))
    } else if (it.kind === 'pictures') L.push(sentPictures(jobId, it.pictures))
    else if (it.kind === 'note') L.push(sentLine('up', it.handoverAsk ? t("The app's note: the model's context was full, so it was asked for a handover") : t("The app's note"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'handover') L.push(sentLine('up', t("The model's handover, sent back with the part's details to start a fresh context"), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'reviewer') {
      L.push(sentLine('up', t('To the second-opinion model, {model}', { model: it.model ?? '' }), charsText(it.chars), sentPre(it.system) + sentPre(it.text)))
      if (it.pictures?.length) L.push(sentPictures(jobId, it.pictures))
    } else if (it.kind === 'reviewerReply') L.push(sentLine('down', t('The second opinion'), charsText(it.chars), sentPre(it.text)))
    else if (it.kind === 'fallback') L.push(sentLine('info', t('{from} failed ({reason}): {to} carried on from here, with the conversation so far', { from: it.from ?? '', reason: it.reason ?? '', to: it.to ?? '' }), ''))
    else if (it.kind === 'overflow') L.push(sentLine('info', t("The model's context overflowed: the conversation was shortened"), ''))
  }
  return L.join('')
}
async function openSent(jobId) {
  let d
  try {
    d = await api(`/api/jobs/${encodeURIComponent(jobId)}/transcript`)
  } catch (err) {
    return fail(err)
  }
  const n = d.totals
  const names = !d.runs.length ? '—' : n.hiddenNames ? t('Kept out') : d.runs.every((r) => r.start && !r.start.hiddenNames) ? t('As they are') : t('Kept out in some runs')
  $('#sent-sum').innerHTML = d.runs.length
    ? `<div class="stats">${stat(t('Requests to the model'), String(n.requests))}${stat(t('Text sent'), charsText(n.sentChars))}${stat(t('Pictures sent'), n.pictures ? `${n.pictures} · ${fmtSize(n.pictureBytes)}` : '0')}${stat(t('File names'), names)}</div>` +
      `<p class="dim small">${esc(n.requestKnown && n.requestChars ? t('Each piece is counted once above. Each request carries the instructions and the whole conversation so far: {chars} went to the provider in all.', { chars: charsText(n.requestChars) }) : t('Each piece is counted once above; each request carries the instructions and the whole conversation so far.'))}${n.picturesKept ? ` ${esc(tn(n.picturesKept, '{n} picture was kept here and not sent.', '{n} pictures were kept here and not sent.'))}` : ''}${d.cut ? ` ${esc(t('The record is long: only its last part is shown.'))}` : ''}</p>`
    : `<p>${esc(d.found ? t('Nothing was sent.') : t('No record: no AI model has worked on this part, or its record was cleaned up.'))}</p>`
  $('#sent-list').innerHTML = d.runs.map((r, i) => sentRun(r, i, jobId)).join('')
  $('#sent-raw').hidden = !d.found
  $('#sent-raw').href = `/api/jobs/${encodeURIComponent(jobId)}/transcript?download`
  $('#sent-filter').value = ''
  $('#sent-list').dataset.filter = ''
  if (!sentDlg.open) sentDlg.showModal()
}
$('#sent-filter').onchange = () => ($('#sent-list').dataset.filter = $('#sent-filter').value)
$('#sent-close').onclick = () => sentDlg.close()
$('#d-sent').onclick = () => shownJob() && openSent(shownJob().id)
