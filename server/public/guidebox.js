// SPDX-License-Identifier: AGPL-3.0-only
// The guide's window (#guide-dlg, in index.html and in studio.html): its
// topics, a field to search them, and the way into it from a tool — a button
// marked data-help="<tool>" opens the topic that says the most of that tool,
// at its sentence (guidetopics.js TOOL_HELP; STUDIO.md W59).

import { GUIDE, TOOL_HELP, findSentence, searchGuide, sentencesOf, topicOf } from './guidetopics.js'
import { t, tn } from './i18n.js'
import { tu } from './lengths.js'
import { everyDoc, find, openOver } from './windows.js'

const $ = find
const make = (tag, props = {}, ...inside) => {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...inside)
  return el
}

/** A text of the guide in the unit sizes are shown in; one that is about inches names both, and stays. */
const says = (english) => (/\binches\b/.test(english) ? t(english) : tu(english))

/** A text with the words found in it marked. */
function marked(text, words) {
  if (!words.length) return [text]
  const out = []
  const low = text.toLowerCase()
  // A letter that is two in lower case would shift the places: left unmarked.
  if (low.length !== text.length) return [text]
  let from = 0
  while (from < text.length) {
    const next = words.map((w) => ({ w, i: low.indexOf(w, from) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i || b.w.length - a.w.length)[0]
    if (!next) break
    out.push(text.slice(from, next.i), make('mark', { textContent: text.slice(next.i, next.i + next.w.length) }))
    from = next.i + next.w.length
  }
  out.push(text.slice(from))
  return out
}

/** A topic: its title and its paragraph, the words searched for marked, the sentence asked for in the accent. */
function topicEl(topic, { words = [], begins = '' } = {}) {
  const at = findSentence(topic, begins)
  const p = make('p')
  for (const [k, english] of topic.text.entries()) {
    if (k) p.append(' ')
    const said = says(english)
    const parts = sentencesOf(said)
    if (at?.piece !== k || parts.length !== sentencesOf(english).length) p.append(...marked(said, words))
    else for (const [i, s] of parts.entries()) p.append(i === at.index ? make('span', { className: 'guide-here', textContent: s }) : s)
  }
  const h = make('h3', { tabIndex: -1 }, ...marked(t(topic.title), words))
  const el = make('section', { className: 'guide-topic', id: `guide-${topic.id}` }, h, p)
  if (topic.link) el.append(make('p', {}, make('a', { href: topic.link.href, download: '', textContent: t(topic.link.label) })))
  return el
}

function draw() {
  const typed = $('#guide-find').value.trim()
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  const found = searchGuide(typed, says)
  $('#guide-body').replaceChildren(...found.map((x) => topicEl(x, { words })))
  $('#guide-found').textContent = !typed ? '' : found.length ? tn(found.length, '{n} topic has it.', '{n} topics have it.') : t('No topic has that. Try another word, or fewer.')
}

/** Something in the guide's window: its title, what fills it, the line under it; find: with the field to search. */
export function openSheet(title, fill, { about = '', find = false } = {}) {
  $('#guide-title').textContent = title
  $('#guide-find-row').hidden = !find
  $('#guide-find').value = ''
  $('#guide-found').textContent = ''
  fill($('#guide-body'))
  $('#guide-about').textContent = about
  if (!$('#guide-dlg').open) openOver($('#guide-dlg'))
  $('#guide-dlg form').scrollTop = 0
}

/** The guide: whole; or at a tool's place in it (tool), or at a topic and the sentence that begins so in English. */
export function showGuide({ tool = '', topic = '', begins = '', about = '' } = {}) {
  if (TOOL_HELP[tool]) [topic, begins = ''] = TOOL_HELP[tool]
  openSheet(t('Guide'), (body) => body.replaceChildren(...GUIDE.map((x) => topicEl(x, { begins: x.id === topic ? begins : '' }))), { about, find: true })
  if (!topicOf(topic)) return $('#guide-find').focus()
  const el = $(`#guide-${topic}`)
  el.classList.add('here')
  el.querySelector('h3').focus({ preventScroll: true })
  // The topic at the top, under the head that stays there.
  $('#guide-dlg form').scrollTop = el.getBoundingClientRect().top - $('#guide-dlg header').getBoundingClientRect().bottom - 4
}

/** The field, and every "?" of the page, there now or drawn later. show: how this window opens the guide. */
export function initHelp(show = showGuide) {
  $('#guide-find').oninput = draw
  $('#guide-find').onkeydown = (e) => {
    if (e.isComposing) return
    // Left to the form, Enter would press its first button, which closes it.
    if (e.key === 'Enter') e.preventDefault()
    else if (e.key === 'Escape' && $('#guide-find').value) {
      e.preventDefault()
      $('#guide-find').value = ''
      draw()
    }
  }
  everyDoc((d) =>
    d.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-help]')
      if (b) show({ tool: b.dataset.help })
    }),
  )
}
