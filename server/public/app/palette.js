// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The search of commands (STUDIO.md W32): Ctrl + K, a field, and under it what
// matches. What it lists is read from the page each time it opens — the tools
// over the view, Settings' panes, the menus, the tabs — so whatever is added to
// one of those is found here with nothing written down twice.

import { $, esc, level, selected, shownJob, state } from './core.js'
import { t } from '../i18n.js'
import { select } from './detail.js'
import { openGuide } from './guide.js'
import { matching } from './match.js'
import { openNew } from './newscan.js'
import { openSettings } from './settings.js'
import { undoLast } from './undo.js'
import { badgeOf } from './words.js'

const dlg = $('#pal-dlg')
const field = $('#pal-q')
const box = $('#pal-list')
/** Parts listed before anything is typed, and the most lines drawn at once. */
const FEW_PARTS = 8
const MOST = 80

let entries = []
let shown = []
let at = -1

/** Not this level's: the engineer's in Simple, or the other way round. */
const otherLevel = (el) => Boolean(el.closest(level() === 'simple' ? '.eng' : '.simple-only'))
/** What a button says: its words at this level, without its picture, its arrow or a file's size. */
function wordsOf(el) {
  const out = []
  const walk = (n) => {
    if (n.nodeType === 3) out.push(n.nodeValue)
    else if (n.nodeType === 1 && !n.matches('svg, .size, [hidden]') && (n === el || !otherLevel(n))) n.childNodes.forEach(walk)
  }
  el.childNodes.forEach(walk)
  return out.join(' ').replace(/▾/g, '').replace(/\s+/g, ' ').trim()
}

/** The buttons and links of a part of the page as entries: those offered now, each done by a click on it. */
const fromPage = (selector, where) =>
  [...document.querySelectorAll(selector)]
    .filter((el) => !el.hidden && !otherLevel(el))
    .map((el) => ({ name: wordsOf(el), where, more: `${where} ${el.dataset.file ?? ''}`, off: el.disabled ? el.title || t('Not now') : '', run: () => el.click() }))
    .filter((e) => e.name)

function gather() {
  const job = $('#detail').hidden ? null : shownJob()
  const app = t('App')
  const part = t('Part')
  const help = t('Help')
  const list = [
    { name: t('New scan'), where: app, run: () => openNew() },
    { name: t('Open a scan file…'), where: app, run: () => $('#file').click() },
    ...(job && !$('#d-save').hidden ? fromPage('#d-save', part) : [{ name: t('Save the part'), where: part, off: t('No finished part is shown.') }]),
  ]
  if (job) {
    if (!$('#d-viewer-wrap').hidden) {
      list.push(...fromPage('.vtools .vgroup button', t('Tool')).filter((e) => e.name))
      list.push(...fromPage('#v-more .menu-list > button:not([data-show-engineer])', t('Tool')))
      list.push(...fromPage('#v-fit, #v-show .menu-list > button', t('View')))
    }
    if (!$('#d-tabs').hidden) list.push(...fromPage('[data-dtab]', part))
    if (!$('#d-versions').hidden) list.push({ name: t('Undo the last change'), where: part, run: () => undoLast() })
    list.push(...fromPage('.d-actions > button', part))
    if (!$('#d-dots').hidden) {
      list.push(...fromPage('#d-dots .menu-list > :is(button, a):not(#d-delete)', part))
      // Asked first here, as the Delete key is: nothing chosen from a list by its name deletes at once.
      if (!$('#d-delete').hidden) list.push({ name: wordsOf($('#d-delete')), where: part, run: () => window.scan2cadDo('delete') })
    }
    if (!$('#d-more').hidden) list.push(...fromPage('#d-files > a', t('Files')))
  }
  list.push({ name: t('Settings'), where: app, run: () => openSettings() })
  for (const b of document.querySelectorAll('.tabs [data-tab]')) {
    if (!b.hidden) list.push({ name: wordsOf(b), where: t('Settings'), more: `${t('Settings')} ${b.closest('.tab-group')?.querySelector('.tab-h')?.textContent ?? ''}`, off: otherLevel(b) ? t('Shown in Engineer') : '', run: () => openSettings(b.dataset.tab) })
  }
  list.push(...fromPage('.level button[aria-pressed="false"]', t('Level of detail')))
  list.push(...fromPage('#help-menu .menu-list > :is(button, a)', help))
  list.push({
    name: t('About Scan2CAD Local'),
    where: help,
    run: () => {
      openGuide()
      $('#guide-about').scrollIntoView({ block: 'nearest' })
    },
  })
  for (const j of state.jobs) list.push({ name: j.name, where: `${t('Open part')} · ${badgeOf(j).text}`, part: true, off: j.id === selected ? t('Shown now') : '', run: () => select(j.id) })
  return list
}

function pick(i) {
  at = i
  for (const [k, li] of [...box.children].entries()) li.setAttribute('aria-selected', String(k === i))
  const li = box.children[i]
  if (li) {
    field.setAttribute('aria-activedescendant', li.id)
    li.scrollIntoView({ block: 'nearest' })
  } else field.removeAttribute('aria-activedescendant')
}

function render() {
  const typed = field.value.trim()
  // Nothing typed: what can be done now, and the newest few parts.
  let parts = 0
  shown = typed ? matching(typed, entries.map((e) => ({ more: e.where, ...e }))) : entries.filter((e) => !e.off && (!e.part || ++parts <= FEW_PARTS))
  shown = shown.slice(0, MOST)
  box.innerHTML = shown
    .map((e, i) => `<li role="option" id="pal-o-${i}" aria-selected="false"${e.off ? ' aria-disabled="true"' : ''}><span class="pal-name">${esc(e.name)}${e.off ? ` <span class="pal-off">${esc(e.off)}</span>` : ''}</span><span class="pal-where">${esc(e.where)}</span></li>`)
    .join('')
  box.hidden = !shown.length
  field.setAttribute('aria-expanded', String(shown.length > 0))
  $('#pal-none').textContent = shown.length ? '' : t('Nothing here is called that.')
  pick(shown.length ? 0 : -1)
}

/** Close, then do it: what is opened finds no dialog in its way, and the keyboard back where it was. */
function run(entry) {
  if (!entry || entry.off) return
  dlg.close()
  entry.run()
}

export function openPalette() {
  if (dlg.open) return
  entries = gather()
  field.value = ''
  dlg.showModal()
  render()
  field.focus()
}

field.addEventListener('input', render)
dlg.addEventListener('keydown', (e) => {
  if (e.isComposing) return
  const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
  if (step && shown.length) {
    // One step goes round at the ends, a page stops there.
    pick(Math.abs(step) === 1 ? (at + step + shown.length) % shown.length : Math.min(shown.length - 1, Math.max(0, at + step)))
  } else if (e.key === 'Enter') run(shown[at])
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') dlg.close()
  else return
  e.preventDefault()
})
// The keyboard stays in the field while the mouse is on the list.
box.addEventListener('mousedown', (e) => e.preventDefault())
box.addEventListener('mousemove', (e) => {
  const i = [...box.children].indexOf(e.target.closest('li'))
  if (i >= 0 && i !== at) pick(i)
})
box.addEventListener('click', (e) => run(shown[[...box.children].indexOf(e.target.closest('li'))]))
// A click beside it closes it.
dlg.addEventListener('mousedown', (e) => {
  const r = dlg.getBoundingClientRect()
  if (e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dlg.close()
})
