// SPDX-License-Identifier: AGPL-3.0-only
// Suppress, Delete and Roll back to here on the Features tab's rows
// (Engineer, STUDIO.md W48), as Studio's History has them: by a row's ⋯ or a
// right click on it. Each is one of the part's changes not made yet
// (featurestate.js holds them): tried live at once, its fit said, kept with
// "Update the part" and let go with "Discard changes" or the row's Undo.

import { t } from '../i18n.js'
import { liveChanged, liveOn, liveOpen } from '../live.js'
import { popMenu } from '../popmenu.js'
import { $, esc, level } from './core.js'
import { anyRolledBack, asEdits, bringAllBack, canRollTo, deleteOne, rollTo, stateOf, suppressOne, undoOne } from './featurestate.js'
import { noteEdits } from './featureundo.js'
import { stateWord, trackChanges, tree } from './tree.js'

/** What is asked for and not made yet. */
export let asked = {}
export const setAsked = (v) => (asked = v)

const rows = () => tree?.data?.tree.features ?? []
export const stateEdits = () => asEdits(asked, rows())
export const isDeleted = (id) => asked[id] === 'deleted'

/** Asked for: shown in the list, and tried on the part, Live switched on for it where it was not. */
function change(to) {
  asked = to
  noteEdits()
  trackChanges()
  if (liveOn()) liveChanged(0)
  // Where the part cannot be opened now, the line beside the switch says why; what was asked for stays in the list.
  else if (stateEdits().length) liveOpen().catch(() => {})
}

/** What can be done with a feature by its id, as popMenu takes it; none where the features are not there to change. */
export function featureActs(id) {
  const list = rows()
  const f = list.find((x) => x.id === id)
  if (!f || level() !== 'engineer') return []
  const off = tree.busy ? t('The part is still being rebuilt.') : null
  const state = stateOf(asked, list, f)
  if (state === 'deleted') return [{ label: t('Put it back'), icon: 'undo', run: () => change(undoOne(asked, f)), off }]
  // Below the bar a feature may be suppressed too: told by what was asked of it, or how it was saved.
  const out = asked[id] ? asked[id] === 'suppressed' : f.status === 'suppressed'
  return [
    out
      ? { label: t('Bring back'), icon: 'eye', run: () => change(suppressOne(asked, f, false)), off }
      : { label: t('Suppress'), title: t('Left out of the part, kept in the list to bring back'), icon: 'suppress', run: () => change(suppressOne(asked, f, true)), off },
    { label: t('Roll back to here'), title: t('The part as it stood after this feature; the later ones wait, and can be brought back'), icon: 'rollback', run: () => change(rollTo(asked, list, f)), off: off ?? (canRollTo(asked, list, f) ? null : f === list.at(-1) ? t('It is the last.') : t('The part is rolled back to here.')) },
    ...(anyRolledBack(asked, list) ? [{ label: t('Bring all back'), icon: 'redo', run: () => change(bringAllBack(asked, list)), off }] : []),
    { line: true },
    { label: t('Delete'), icon: 'delete', danger: true, run: () => change(deleteOne(asked, f)), off },
  ]
}

/** The rows as what is asked for leaves them (tree.js trackChanges). */
export function showFeatureStates() {
  const list = rows()
  $('#t-features .roll-line')?.remove()
  let first = null
  for (const li of document.querySelectorAll('#t-features > li[data-feature]')) {
    const f = list.find((x) => x.id === Number(li.dataset.feature))
    if (!f) continue
    const state = stateOf(asked, list, f)
    const pill = li.querySelector('.f-state')
    pill.hidden = state === 'ok'
    pill.textContent = state === 'deleted' ? t('deleted') : stateWord(state)
    pill.className = `f-state pill ${['failed', 'deleted'].includes(state) ? 'bad' : 'warn'}`
    li.classList.toggle('out', ['deleted', 'suppressed', 'rolled back'].includes(state))
    li.classList.toggle('gone', state === 'deleted')
    li.querySelector('.f-back').hidden = !asked[f.id]
    li.querySelector('.f-back').disabled = li.querySelector('.f-more').disabled = Boolean(tree?.busy)
    if (state === 'deleted' || state === 'rolled back') for (const el of li.querySelectorAll('input, [data-sk-open]')) el.disabled = true
    if (!first && state === 'rolled back') first = li
  }
  if (!first) return
  const line = document.createElement('li')
  line.className = 'roll-line'
  line.innerHTML = `<span class="dim small">${esc(t('Rolled back to here: the features below are left out.'))}</span> <button type="button" class="link eng"${tree?.busy ? ' disabled' : ''}>${esc(t('Bring all back'))}</button>`
  line.querySelector('button').onclick = () => change(bringAllBack(asked, rows()))
  first.before(line)
}

const idOf = (el) => Number(el.closest('li[data-feature]')?.dataset.feature)
$('#t-features').addEventListener('click', (e) => {
  const more = e.target.closest('.f-more')
  const id = idOf(e.target)
  if (more) popMenu(more, featureActs(id), { label: rows().find((f) => f.id === id)?.name })
  else if (e.target.closest('.f-back')) change(undoOne(asked, { id }))
})
$('#t-features').addEventListener('contextmenu', (e) => {
  // A field's own menu (paste) stays its own.
  if (e.target.closest('input')) return
  const id = idOf(e.target)
  const acts = featureActs(id)
  if (!acts.length) return
  e.preventDefault()
  popMenu({ x: e.clientX, y: e.clientY }, acts, { label: rows().find((f) => f.id === id)?.name })
})
