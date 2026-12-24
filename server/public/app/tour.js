// SPDX-License-Identifier: AGPL-3.0-only
// A first look round (STUDIO.md W72): the first time a finished part is shown,
// and the first time a cleanup is, three small notes, each beside the thing it
// names. They say where things are, a sentence of the guide each, and block
// nothing: the window works on under them. Once for each path, kept with the
// settings; Help › Show me round plays them again.

import { $, FINISHED, api, detail, level, shownJob, state } from './core.js'
import { openGuide } from './guide.js'
import { sentenceIn, topicOf } from '../guidetopics.js'
import { t } from '../i18n.js'
import { notify } from '../ui.js'
import { comesNow, notesFor, pathOf, placeNote } from './tournotes.js'

/** How long what is shown has to stand still before the notes come, and how often it is looked at while they are up, ms. */
const SETTLE_MS = 800
const LOOK_MS = 250
/** The room between a thing and the ring round it, px. */
const RING = 4

/** The notes up now, or null: { path, job, at: the note's place among notesFor's, back, el, rings, timer }. */
let tour = null
/** Seen in this window, though the settings could not be saved or are read back from before. */
const seen = {}

const shown = (el) => Boolean(el?.getClientRects().length)
/** What a note names, as it is on the page now. */
const namedBy = (note) => note.on.map((ways) => ways.map((s) => $(s)).find(shown)).filter(Boolean)
const typing = () => Boolean(document.activeElement?.matches?.('textarea, select, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'))
const dialogOpen = () => Boolean(document.querySelector('dialog[open]'))
/** The part itself is there to be looked at: loaded, its view drawn; a cleanup's points too. */
const ready = (path) => !$('#detail').hidden && !$('#detail').classList.contains('loading') && (path === 'clean' ? shown($('#cl-main')) && Boolean($('#cl-status').textContent) : !shown($('#v-loading')))
const pathNow = () => pathOf(shownJob(), FINISHED)

function make(tag, props = {}, ...inside) {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...inside)
  return el
}

// ---- up, from note to note, and away

function start(path) {
  end()
  const list = notesFor(path, level())
  const at = list.findIndex((n) => namedBy(n).length)
  if (at < 0) return false
  const b = (id, text, run, className = 'small') => make('button', { type: 'button', id, className, textContent: text, onclick: run })
  const el = make(
    'div',
    { className: 'tour-note', id: 'tour' },
    make('p', { id: 'tour-text' }),
    make('div', { className: 'tour-acts' }, make('span', { id: 'tour-n', className: 'dim small tour-n' }), b('tour-more', t('More'), more, 'link small'), b('tour-skip', t('Skip'), end, 'ghost small'), b('tour-back', t('Back'), () => step(-1)), b('tour-next', t('Next'), () => step(1), 'small primary')),
  )
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', t('A first look round'))
  el.setAttribute('aria-describedby', 'tour-text')
  // The words change under the button the keyboard is on: read out.
  el.querySelector('#tour-text').setAttribute('aria-live', 'polite')
  const from = document.activeElement
  tour = { path, job: detail.job.id, at, el, rings: [], back: from?.closest?.('#help-menu') ? $('#help-menu > button') : from, timer: setInterval(look, LOOK_MS) }
  document.body.append(el)
  addEventListener('resize', look)
  document.addEventListener('scroll', look, true)
  document.addEventListener('keydown', keys, true)
  say()
  $('#tour-next').focus({ preventScroll: true })
  keepSeen(path)
  return true
}

/** The notes away; the keyboard goes back to where it was. */
function end() {
  if (!tour) return
  const { el, rings, back, timer } = tour
  const held = el.contains(document.activeElement)
  clearInterval(timer)
  removeEventListener('resize', look)
  document.removeEventListener('scroll', look, true)
  document.removeEventListener('keydown', keys, true)
  tour = null
  el.remove()
  for (const r of rings) r.remove()
  if (held && back?.isConnected) back.focus({ preventScroll: true })
}

/** The notes that have something on the page to stand beside, by their place in the list. */
const standing = () => notesFor(tour.path, level()).flatMap((n, i) => (namedBy(n).length ? [i] : []))

function step(by) {
  const to = standing().filter((i) => (by > 0 ? i > tour.at : i < tour.at))
  if (!to.length) return by > 0 ? end() : undefined
  tour.at = by > 0 ? to[0] : to.at(-1)
  say()
  $('#tour-next').focus({ preventScroll: true })
}

function more() {
  const [topic, begins] = notesFor(tour.path, level())[tour.at].at
  openGuide({ topic, begins })
}

/** The note as it is to read, and what it names brought into the window. */
function say() {
  const note = notesFor(tour.path, level())[tour.at]
  const [topic, begins] = note.at
  // Where a translation is cut up otherwise, the sentence in English.
  $('#tour-text').textContent = sentenceIn(topicOf(topic), begins, t) ?? sentenceIn(topicOf(topic), begins)
  tour.said = note
  const first = namedBy(note)[0]
  const r = first?.getBoundingClientRect()
  if (r && (r.top < 0 || r.bottom > innerHeight)) first.scrollIntoView({ block: 'center' })
  look()
}

/** The note and the rings where they belong now: the window resized, scrolled, its level changed; or away, where the part or its state is another. */
function look() {
  if (!tour) return
  if (shownJob()?.id !== tour.job || pathNow() !== tour.path || document.body.classList.contains('first-run')) return end()
  const list = notesFor(tour.path, level())
  tour.at = Math.min(tour.at, list.length - 1)
  // The other level's words for the same note.
  if (list[tour.at] !== tour.said) return say()
  const named = namedBy(list[tour.at])
  tour.el.hidden = !named.length
  const boxes = named.map((el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left - RING, top: r.top - RING, right: r.right + RING, bottom: r.bottom + RING }
  })
  while (tour.rings.length > boxes.length) tour.rings.pop().remove()
  while (tour.rings.length < boxes.length) {
    const ring = make('div', { className: 'tour-ring' })
    tour.rings.push(ring)
    tour.el.before(ring)
  }
  for (const [i, b] of boxes.entries()) Object.assign(tour.rings[i].style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.right - b.left}px`, height: `${b.bottom - b.top}px` })
  if (!boxes.length) return
  const have = standing()
  const n = have.indexOf(tour.at)
  $('#tour-n').textContent = t('{n} of {all}', { n: n + 1, all: have.length })
  $('#tour-back').hidden = n < 1
  $('#tour-skip').hidden = n === have.length - 1
  $('#tour-next').textContent = n === have.length - 1 ? t('Done') : t('Next')
  const p = placeNote({ width: tour.el.offsetWidth, height: tour.el.offsetHeight }, boxes, { width: innerWidth, height: innerHeight }, { top: $('header.top').getBoundingClientRect().bottom })
  tour.el.style.left = `${p.left}px`
  tour.el.style.top = `${p.top}px`
}

/** Esc skips, while the keyboard is on the note or nowhere: elsewhere it is the open tool's. */
function keys(e) {
  if (e.key !== 'Escape' || e.defaultPrevented || dialogOpen()) return
  const at = document.activeElement
  if (at && at !== document.body && !tour.el.contains(at)) return
  e.preventDefault()
  e.stopPropagation()
  end()
}

// ---- once by themselves, and again when asked for

function keepSeen(path) {
  if (seen[path] || state?.settings?.ui?.tour?.[path]) return
  seen[path] = true
  // Kept as soon as they are up, however they end. Not saved, they are only not shown again in this window.
  api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { tour: { [path]: true } } }) }).catch(() => {})
}

let waiting = 0
/** Where the first note's things stood at the last look: the part comes in piece by piece, and the note waits until they stay. */
let stood = ''
function still(path) {
  const was = stood
  stood = namedBy(notesFor(path, level())[0])
    .map((el) => el.getBoundingClientRect())
    .map((r) => [r.left, r.top, r.width].map(Math.round).join())
    .join(' ')
  return stood === was
}
function soon() {
  clearTimeout(waiting)
  waiting = setTimeout(check, SETTLE_MS)
}
function check() {
  if (tour || !state) return
  const path = pathNow()
  const now = comesNow({ path, seen: { ...state.settings?.ui?.tour, ...seen }, setup: document.body.classList.contains('first-run'), dialog: dialogOpen(), typing: typing(), ready: path !== null && ready(path) && still(path) })
  if (now === 'later' || (now === 'yes' && !start(path))) soon()
}
// What shows a part changes one of these: another part, its state, its view or its scans loaded.
const watch = new MutationObserver(soon)
watch.observe($('#d-verdict'), { childList: true, attributes: true })
for (const el of ['#detail', '#d-viewer-wrap', '#cl-main', '#d-clean']) watch.observe($(el), { attributes: true, attributeFilter: ['hidden', 'class'] })
soon()

$('#h-tour').onclick = () => {
  // Asked for, they do not wait for the 3D view: what they name is there before it.
  const path = pathNow()
  if (!path || !start(path)) notify(t('Open a finished part or a cleanup first: the notes show where things are there.'))
}
