// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's keys (keys.js, ROADMAP C7): the same from the desktop app's menu (scan2cadDo).

import { $, detail, selected } from './core.js'
import { t } from '../i18n.js'
import { shortcutOf, stepTo } from '../keys.js'
import { ask } from '../ui.js'
import { select } from './detail.js'
import { openGuide, openKeys } from './guide.js'
import { LIST_PAGE, chosen, listShown, listed, renderJobs, setListShown, setSearchAsked, setSideOpen, sideOpen } from './parts.js'
import { openPalette } from './palette.js'
import { openSettings } from './settings.js'
import { undoLast } from './undo.js'

const DO = {
  open: () => $('#file').click(),
  save: () => {
    if (!$('#detail').hidden && !$('#d-save').hidden) $('#d-save').click()
  },
  settings: () => openSettings(),
  palette: () => openPalette(),
  undo: () => undoLast(),
  guide: () => openGuide(),
  keys: () => openKeys(),
  search: () => {
    setSearchAsked(true)
    if (matchMedia('(max-width: 859px)').matches && !sideOpen()) setSideOpen(true)
    renderJobs()
    $('#j-search').focus()
    $('#j-search').select()
  },
  step: (way) => {
    const to = stepTo(listed().map((j) => j.id), $('#jobs').contains(document.activeElement) ? document.activeElement.closest('li')?.dataset.id : selected, way)
    if (!to) return
    const row = () => [...$('#jobs').children].find((x) => x.dataset.id === to)
    // Past the parts drawn: the next ones are.
    while (!row() && listShown < listed().length) {
      setListShown(listShown + LIST_PAGE)
      renderJobs()
    }
    row()?.querySelector('.job').focus()
    row()?.scrollIntoView({ block: 'nearest' })
    if (!chosen) select(to, { keepSide: true })
  },
  delete: () => (chosen ? $('#j-sel-delete').click() : $('#d-delete').hidden ? null : askDelete()),
}
async function askDelete() {
  const job = detail?.job
  if (job && (await ask(t('Delete “{name}”? It is kept in the trash for a week.', { name: job.name }), { ok: t('Delete'), danger: true }))) $('#d-delete').click()
}
window.scan2cadDo = (what) => (document.querySelector('dialog[open]') ? null : DO[what]?.())
document.addEventListener('keydown', (e) => {
  const el = e.target
  const typing = Boolean(el?.isContentEditable || /^(textarea|select)$/i.test(el?.tagName ?? '') || (el?.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(el.type)))
  const act = shortcutOf(e, { typing, list: Boolean(el?.closest?.('.jobs')), dialog: Boolean(document.querySelector('dialog[open]')) })
  if (!act) return
  // An open tool took its own step back (the faces), or the cleanup did, whose undo is its own.
  if (act === 'undo' && (e.defaultPrevented || !$('#d-clean').hidden)) return
  e.preventDefault()
  if (['up', 'down', 'first', 'last'].includes(act)) DO.step(act)
  else DO[act]()
})
