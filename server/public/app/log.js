// SPDX-License-Identifier: AGPL-3.0-only
// A part's activity log, and Markdown shown as a page (the report).

import { $, esc, selected } from './core.js'
import { timeText } from '../format.js'
import { t, tn } from '../i18n.js'
import { fail, notify } from '../ui.js'
import { EDIT_STAGES, stageOf } from './run.js'
import { stageWord } from './words.js'

/** One line of the activity: a stage in the app's words, a new run set apart by a rule. */
export function addLogLine(l, scroll = true, index = null) {
  const ol = $('#d-log')
  const li = document.createElement('li')
  const s = stageOf(l)
  li.className = l.kind || ''
  if (s && (s === 'ingest' || EDIT_STAGES.includes(s)) && (index ?? ol.children.length) > 0) li.classList.add('run-start')
  li.innerHTML = `<time>${timeText(l.t)}</time>${l.kind === 'image' && l.file ? seenPicture(l.file) : esc(s ? `▸ ${stageWord(s)}` : l.msg)}`
  if (l.kind === 'image' && l.file) li.dataset.copy = `(picture) ${l.file}`
  li.classList.toggle('filtered', !logShows(li))
  const atBottom = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 40
  ol.appendChild(li)
  if (scroll && atBottom) ol.scrollTop = ol.scrollHeight
  countLog()
}

/** The activity of the part now shown, in place of the one before's: its lines, and how many, none too. */
export function showLog(lines) {
  const ol = $('#d-log')
  ol.innerHTML = ''
  lines.forEach((l, i) => addLogLine(l, false, i))
  countLog()
  ol.scrollTop = ol.scrollHeight
}

// The activity, filtered by kind (the steps, the model's notes, the tools it used, the errors), and copied as text.
const LOG_KINDS = { stage: ['stage'], thought: ['thought'], tool: ['tool', 'tool-error'], error: ['error', 'tool-error'], image: ['image'] }
/** A picture the model saw (saved in the job's agent folder), small in its line; a click opens it full size (AUDIT U13). */
function seenPicture(file) {
  const src = `/api/jobs/${encodeURIComponent(selected)}/seen/${encodeURIComponent(file)}`
  return `<a class="seen" href="${src}" target="_blank" title="${esc(t('Open full size'))}"><img loading="lazy" src="${src}" alt="${esc(t('A picture the model saw'))}"></a>`
}
const logShows = (li) => {
  const f = $('#log-filter').value
  return !f || LOG_KINDS[f].some((k) => li.classList.contains(k))
}
function countLog() {
  const shown = [...$('#d-log').children].filter((li) => !li.classList.contains('filtered')).length
  $('#log-count').textContent = tn(shown, '{n} line', '{n} lines')
}
$('#log-filter').onchange = () => {
  for (const li of $('#d-log').children) li.classList.toggle('filtered', !logShows(li))
  countLog()
}
$('#log-copy').onclick = async () => {
  const lines = [...$('#d-log').children].filter((li) => !li.classList.contains('filtered')).map((li) => `${li.querySelector('time')?.textContent ?? ''}  ${li.dataset.copy ?? li.textContent.replace(li.querySelector('time')?.textContent ?? '', '')}`)
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    notify(tn(lines.length, 'Copied {n} line.', 'Copied {n} lines.'))
  } catch (err) {
    fail(err)
  }
}

// A small Markdown renderer for the report: headings, tables, lists, bold.
export function mdToHtml(md) {
  const inline = (s) => esc(s).replace(/\\(?=&lt;)/g, '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(?!\s)(.+?)(?<!\s)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>')
  const out = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const logo = l.match(/^!\[([^\]]*)\]\((data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)\)$/)
    if (logo) {
      // The client's logo at the report's head (F13): a picture inside the file, nothing fetched.
      out.push(`<img class="report-logo" src="${logo[2]}" alt="${esc(logo[1])}">`)
      continue
    }
    if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length + 1
      out.push(`<h${n}>${inline(l.replace(/^#+ /, ''))}</h${n}>`)
    } else if (l.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++])
      i--
      const cells = (r) => r.split('|').slice(1, -1).map((c) => c.trim())
      // The line of dashes under a head, one that says which side the figures stand on too (---:); a head left blank is none.
      // The head is one, so that a table that goes on over a printed page has it again there (STUDIO.md W87).
      const line = (r) => /^\|[-:\s|]+\|$/.test(r)
      const headed = rows.length > 1 && line(rows[1]) && !line(rows[0])
      const body = rows.filter((r) => !line(r))
      const row = (r, tag) => `<tr>${cells(r).map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`
      out.push(`<table>${headed ? `<thead>${row(body.shift(), 'th')}</thead>` : ''}<tbody>${body.map((r) => row(r, 'td')).join('')}</tbody></table>`)
    } else if (/^- /.test(l)) {
      const items = []
      while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2))
      i--
      out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`)
    } else if (l.trim()) out.push(`<p>${inline(l)}</p>`)
  }
  return out.join('')
}
