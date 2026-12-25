// SPDX-License-Identifier: AGPL-3.0-only
// The search of tools (STUDIO.md W23): Ctrl+K anywhere, S when no field has the
// keyboard, or the head's button. The ribbon's commands first, then every other
// tool of the engine's; every word typed must be found in a tool's label, name,
// group or description.

import { mark, t, tn } from '../i18n.js'
import { placeOf, showWhereIs, theirsFor } from '../whereis.js'
import { everyDoc, find, openOver } from '../windows.js'
import { TABS, COMMANDS, available } from './commands.js'
import { labelOf } from './formmodel.js'
import { keyOfCommand, lastUsed, withKey } from './keys.js'
import { session } from './session.js'
import { $, make, picture } from './shell-ui.js'
import { openCommand, openTool } from './toolbox.js'
import { picking } from './view.js'

const SHOWN = 60

/** What can be found: [{ key, label, where, name, icon, words, about, run }], the ribbon's first. */
function all() {
  const tabs = new Map(TABS.map((x) => [x.id, x.label]))
  const ribbon = COMMANDS.filter(available).map((c) => {
    const def = c.tool && session.tools.find((x) => x.name === c.tool)
    // The engine's own word for it is found too: "fillet" finds Round.
    const name = c.tool ?? c.kind ?? ''
    const where = t(tabs.get(c.tab))
    return { key: `c:${c.id}`, label: t(c.label), where, name, icon: c.icon, words: [t(c.label), c.label, name, where, t(c.group)], about: `${withKey(t(c.tip), c.id)} ${def?.title ?? ''}`, shortcut: keyOfCommand(c.id), run: () => openCommand(c.id) }
  })
  const drawn = new Set(COMMANDS.map((c) => c.tool))
  const rest = session.tools
    .filter((x) => !drawn.has(x.name))
    .map((x) => ({ key: `t:${x.name}`, label: x.title ?? labelOf(x.name), where: labelOf(x.group), name: x.name, icon: 'tool', words: [x.title ?? '', x.name, x.group], about: x.description ?? '', run: () => openTool(x.name) }))
  return [...ribbon, ...rest]
}

const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** How well an item answers the words typed: smaller is better; null where one of them is nowhere in it. */
export function rank(item, typed) {
  let sum = 0
  const label = fold(item.label)
  const words = fold(item.words.join(' ')).replace(/[_.]/g, ' ')
  const about = fold(item.about)
  for (const w of fold(typed).replace(/[_.]/g, ' ').split(/\s+/).filter(Boolean)) {
    const starts = (s) => s.startsWith(w) || s.includes(` ${w}`)
    if (label.startsWith(w)) sum += 0
    else if (starts(label)) sum += 1
    else if (starts(words)) sum += 2
    else if (label.includes(w) || words.includes(w)) sum += 4
    else if (starts(about)) sum += 8
    else if (about.includes(w)) sum += 12
    else return null
  }
  return sum
}

let items = []
let rows = []
let at = 0

/** What is shown for what is typed: groups of rows, each with its heading. */
function found(typed) {
  if (!typed.trim()) {
    const last = lastUsed().map((k) => items.find((x) => x.key === k)).filter(Boolean)
    const others = items.filter((x) => !last.includes(x))
    return [
      [mark('Last used'), last],
      [mark('Tools'), others.filter((x) => x.key.startsWith('c:'))],
      [mark('All engine tools'), others.filter((x) => x.key.startsWith('t:'))],
    ]
  }
  const hits = items
    .map((x, i) => ({ x, i, by: rank(x, typed) }))
    .filter((x) => x.by !== null)
    .sort((a, b) => a.by - b.by || a.i - b.i)
    .map((h) => h.x)
  // What Design X and QuickSurface call it (X45): first where it is the name typed and none of ours begins so, else after ours.
  const whole = fold(typed.trim())
  const known = typed.trim().length > 2 ? theirsFor(typed).filter((x) => x.names.some((n) => rank({ label: n, words: [], about: '' }, typed) !== null)) : []
  const named = known.map((x) => ({ key: `n:${x.names[0]}`, label: x.names.find((n) => rank({ label: n, words: [], about: '' }, typed) !== null), where: placeOf(x), name: x.whose, icon: items.find((c) => c.key === `c:${x.command}`)?.icon ?? 'help', about: placeOf(x), run: () => (x.command ? openCommand(x.command) : showWhereIs({ typed: x.names[0], go: openCommand })) }))
  const theirs = [mark('In Design X or QuickSurface'), named]
  const first = named.some((x) => fold(x.label).startsWith(whole)) && !hits.some((x) => fold(x.label).startsWith(whole))
  return [
    ...(first ? [theirs] : []),
    [mark('Tools'), hits.filter((x) => x.key.startsWith('c:'))],
    ...(first ? [] : [theirs]),
    [mark('All engine tools'), hits.filter((x) => x.key.startsWith('t:'))],
  ]
}

function draw() {
  const list = $('#st-pal-list')
  list.replaceChildren()
  rows = []
  let more = 0
  for (const [head, group] of found($('#st-pal-q').value)) {
    if (!group.length) continue
    const id = `st-pal-g${list.childElementCount}`
    const box = make('div', { role: 'group', 'aria-labelledby': id }, make('div', { class: 'pal-head dim', id, text: t(head) }))
    const typed = $('#st-pal-q').value.trim()
    const cut = typed ? SHOWN : group.length
    more += Math.max(0, group.length - cut)
    for (const x of group.slice(0, cut)) {
      const n = rows.length
      const row = make('div', { role: 'option', id: `st-pal-${n}`, class: x.key.startsWith('n:') ? 'pal-row pal-theirs' : 'pal-row', title: x.about.slice(0, 300) }, picture(x.icon, 18), make('span', { class: 'pal-name' }, x.label, ' ', x.shortcut ? make('kbd', { text: x.shortcut }) : null), make('span', { class: 'pal-where dim', text: x.where }), make('code', { text: x.name }))
      row.onclick = () => take(n)
      row.onpointermove = () => at !== n && point(n, false)
      rows.push({ x, row })
      box.append(row)
    }
    list.append(box)
  }
  const none = !rows.length
  $('#st-pal-said').textContent = none ? t('No tool matches these words.') : more ? tn(more, '{n} more: type another word', '{n} more: type another word') : ''
  point(0)
}

function point(n, scroll = true) {
  rows[at]?.row.setAttribute('aria-selected', 'false')
  at = Math.max(0, Math.min(rows.length - 1, n))
  const row = rows[at]?.row
  row?.setAttribute('aria-selected', 'true')
  if (row) $('#st-pal-q').setAttribute('aria-activedescendant', row.id)
  else $('#st-pal-q').removeAttribute('aria-activedescendant')
  if (scroll) at === 0 ? ($('#st-pal-list').scrollTop = 0) : row?.scrollIntoView({ block: 'nearest' })
}

function take(n) {
  const hit = rows[n]?.x
  if (!hit) return
  $('#st-palette').close()
  hit.run()
}

export function openPalette() {
  const dlg = $('#st-palette')
  if (dlg.open || !session.state || session.ended) return
  items = all()
  $('#st-pal-q').value = ''
  openOver(dlg)
  draw()
  $('#st-pal-q').focus()
}

const typing = (el) => el?.closest?.('input, textarea, select, [contenteditable="true"]')

/** Ctrl+K, S (when no field has the keyboard), #st-search. */
export function initPalette() {
  const dlg = $('#st-palette')
  if (!dlg.getAttribute('aria-label') && !dlg.getAttribute('aria-labelledby')) dlg.setAttribute('aria-label', t('Search tools'))
  const q = make('input', { id: 'st-pal-q', type: 'text', role: 'combobox', autocomplete: 'off', spellcheck: 'false', placeholder: t('Search tools'), 'aria-label': t('Search tools'), 'aria-controls': 'st-pal-list', 'aria-expanded': 'true', 'aria-autocomplete': 'list' })
  dlg.replaceChildren(q, make('div', { id: 'st-pal-list', role: 'listbox', 'aria-label': t('Tools') }), make('div', { id: 'st-pal-said', class: 'dim small', role: 'status' }))
  q.oninput = draw
  q.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key]
    if (step) point(step === 1 && at === rows.length - 1 ? 0 : step === -1 && at === 0 ? rows.length - 1 : at + step)
    else if (e.key === 'Enter') take(at)
    else return
    e.preventDefault()
    e.stopPropagation()
  })
  // A click beside the box, on what is behind it.
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close())
  $('#st-search')?.addEventListener('click', openPalette)
  everyDoc((d) => d.defaultView.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return
    const k = e.key.toLowerCase()
    const other = find('dialog[open]')
    if (k === 'k' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      if (dlg.open) dlg.close()
      else if (!other) openPalette()
    } else if (k === 's' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !other && !typing(e.target) && !picking()) {
      e.preventDefault()
      openPalette()
    }
  }))
}
