// SPDX-License-Identifier: AGPL-3.0-only
// The page "Where is it here?" under Help (PARITY.md X45): the commands of
// Design X and QuickSurface (theirnames.js) and where each is in this app, in
// the box the guide has, in the main window and in Studio's.

import { openSheet } from './guidebox.js'
import { t } from './i18n.js'
import { STUDIO_TOOLS } from './studiotools.js'
import { THEIRS } from './theirnames.js'
import { find as inPage } from './windows.js'

function make(tag, props = {}, ...inside) {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...inside)
  return el
}

/** Where one is here, in words. */
export function placeOf(x) {
  const c = x.command && STUDIO_TOOLS.find(([id]) => id === x.command)
  const place = c ? t('{tool}, on Studio’s {tab} tab', { tool: t(c[1]), tab: t(c[2]) }) : x.at ? t(x.at) : ''
  if (!x.item) return place
  const later = t('to come ({item} in PARITY.md)', { item: x.item })
  return place ? t('{place}; the rest {later}', { place, later }) : t('Not here yet: {later}', { later })
}

const fold = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Those whose names, or places here, hold every word typed: those by name first. */
export function theirsFor(typed) {
  const words = fold(typed).split(' ').filter(Boolean)
  const has = (text) => words.every((w) => fold(text).includes(w))
  const byName = THEIRS.filter((x) => x.names.some(has))
  return [...byName, ...THEIRS.filter((x) => !byName.includes(x) && has(`${x.names.join(' ')} ${x.whose} ${placeOf(x)}`))]
}

/** The page; typed: what is looked for. go: opens a ribbon tool by its id, where the window has them. */
export function showWhereIs({ typed = '', go = null } = {}) {
  openSheet(t('Where is it here?'), (body) => {
    const find = make('input', { type: 'search', id: 'where-find', value: typed, placeholder: t('A command’s name in Design X or QuickSurface'), ariaLabel: t('A command’s name in Design X or QuickSurface'), autocomplete: 'off', spellcheck: false })
    const table = make('table', { className: 'keys where-is' })
    const said = make('p', { className: 'dim small', role: 'status' })
    const draw = () => {
      const list = theirsFor(find.value)
      table.replaceChildren(...list.map((x) => make('tr', {}, make('th', {}, make('b', { textContent: x.names.join(' · ') }), ' ', make('span', { className: 'dim', textContent: x.whose })), make('td', {}, go && x.command ? make('button', { type: 'button', className: 'small', textContent: placeOf(x), onclick: () => (inPage('#guide-dlg').close(), go(x.command)) }) : placeOf(x)))))
      said.textContent = list.length ? '' : t('No command of theirs is known here by these words.')
    }
    find.oninput = draw
    find.onkeydown = (e) => e.key === 'Enter' && e.preventDefault()
    body.replaceChildren(find, said, table)
    draw()
    setTimeout(() => find.focus())
  }, { about: t('Their names are their makers’. Read off their own pages and guide, not run beside this app.') })
}
