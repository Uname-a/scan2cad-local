// SPDX-License-Identifier: AGPL-3.0-only
// History (STUDIO.md W24): the features in the order made, each with its state
// in words and looks. A click picks one and lights its faces; a double click or
// Enter opens it to be changed; the menu renames, suppresses, deletes, moves,
// and rolls the part back to it.

import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { ask } from '../ui.js'
import { plainly } from './plaintext.js'
import { on, session } from './session.js'
import { run } from './shell-act.js'
import { $, kindIcon, kindWord, make, picture, popMenu } from './shell-ui.js'
import { editFeature } from './toolbox.js'
import { picked, setPicked } from './view.js'

const features = () => session.state?.features ?? []
export const featureOf = (id) => features().find((f) => f.id === id) ?? null

/** A feature's state in a word; '' for one that stands as it should. */
export function stateWord(f) {
  if (f.rolledBack) return t('rolled back')
  if (f.status === 'failed') return t('failed')
  if (f.suppressed) return t('suppressed')
  return f.status === 'ok' ? '' : t('not built')
}

// ---- what is done to one

export async function renameFeature(f) {
  const name = (await ask(t('Another name for {name}:', { name: f.name }), { input: f.name, ok: t('Rename') }))?.trim()
  if (name && name !== f.name) await run('reverse_feature_update', { feature: f.id, set: { name } })
}
export async function deleteFeature(f) {
  const users = features().filter((x) => x.uses?.includes(f.id))
  const text = users.length ? t('Delete {name}? {others} is made on it: the engine refuses while it is there.', { name: f.name, others: users.map((x) => x.name).slice(0, 3).join(', ') }) : t('Delete {name}? Undo brings it back.', { name: f.name })
  if (await ask(text, { ok: t('Delete'), danger: true })) await run('reverse_feature_remove', { feature: f.id })
}
export const suppressFeature = (f, on) => run('reverse_feature_suppress', { features: [f.id], on })
const moveAfter = (f, after) => run('reverse_feature_move', { features: [f.id], after })
const rollTo = (f) => run('reverse_feature_rollback', { after: f.id })
export const bringAllBack = () => run('reverse_feature_rollback', { to: null })

function open(f) {
  if (session.busy) return
  setPicked({ type: f.kind === 'sketch' ? 'sketch' : 'feature', id: f.id })
  editFeature(f.id)
}

export function featureMenu(f, at) {
  const list = features()
  const i = list.findIndex((x) => x.id === f.id)
  const off = session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null
  const rolled = list.some((x) => x.rolledBack)
  popMenu(
    at,
    [
      { label: t('Edit'), icon: f.kind === 'sketch' ? 'sketchEdit' : 'feature', run: () => open(f), off },
      { label: t('Rename'), icon: 'rename', run: () => renameFeature(f), off },
      f.suppressed ? { label: t('Bring back'), icon: 'eye', run: () => suppressFeature(f, false), off } : { label: t('Suppress'), title: t('Left out of the part, kept in the list to bring back'), icon: 'suppress', run: () => suppressFeature(f, true), off },
      { line: true },
      { label: t('Move up'), icon: 'moveUp', run: () => moveAfter(f, list[i - 2]?.id ?? null), off: off ?? (i === 0 ? t('It is the first.') : null) },
      { label: t('Move down'), icon: 'moveDown', run: () => moveAfter(f, list[i + 1].id), off: off ?? (i === list.length - 1 ? t('It is the last.') : null) },
      { label: t('Roll back to here'), title: t('The part as it stood after this feature; the later ones wait, and can be brought back'), icon: 'rollback', run: () => rollTo(f), off: off ?? (i === list.length - 1 && !f.rolledBack ? t('It is the last.') : null) },
      ...(rolled ? [{ label: t('Bring all back'), icon: 'redo', run: bringAllBack, off }] : []),
      { line: true },
      { label: t('Delete'), icon: 'delete', danger: true, run: () => deleteFeature(f), off },
    ],
    { label: f.name },
  )
}

// ---- the list

/** The feature marked: the one picked, or the one that made the face picked. */
export function markedFeature() {
  const p = picked()
  if (p?.type === 'feature' || p?.type === 'sketch') return p.id
  return p?.type === 'face' ? p.by : null
}

let list = null
function mark() {
  const id = markedFeature()
  for (const li of list.querySelectorAll('li[data-id]')) {
    const yes = Number(li.dataset.id) === id
    li.classList.toggle('on', yes)
    li.querySelector('.st-row').setAttribute('aria-pressed', String(yes))
  }
  if (id) list.querySelector(`li[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
}

function row(f, i) {
  const state = stateWord(f)
  const b = make(
    'button',
    { class: 'st-row', 'aria-pressed': 'false', title: (f.message && saySizes(plainly(f.message))) || f.name },
    make('span', { class: 'st-no', text: String(i + 1) }),
    picture(kindIcon(f.kind)),
    make('span', { class: 'st-name', text: f.name }),
    session.byAi.has(f.id) ? make('span', { class: 'st-ai', title: session.byAi.get(f.id) === 'agent' ? t('Made or changed by your own AI agent since the part was opened') : t('Made or changed by the AI model since the part was opened'), text: t('AI') }) : null,
    make('span', { class: 'st-state', text: state || kindWord(f.kind) }),
  )
  b.onclick = () => {
    const again = picked()?.id === f.id && ['feature', 'sketch'].includes(picked()?.type)
    setPicked(again ? null : { type: f.kind === 'sketch' ? 'sketch' : 'feature', id: f.id })
  }
  const more = make('button', { class: 'ghost st-more', 'aria-haspopup': 'menu', 'aria-label': t('What to do with {name}', { name: f.name }), title: t('More') }, picture('more'))
  more.onclick = () => featureMenu(f, more)
  const li = make('li', { 'data-id': f.id, class: f.rolledBack ? 'rolled' : f.status === 'failed' ? 'failed' : f.suppressed ? 'out' : null }, b, more)
  // Two clicks pick it and let it go again: picked, whichever way that ended.
  li.addEventListener('dblclick', (e) => e.target.closest('.st-more') || open(f))
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    featureMenu(f, { x: e.clientX, y: e.clientY })
  })
  return li
}

function draw() {
  const at = document.activeElement?.closest?.('#st-history li')?.dataset.id
  const top = list.scrollTop
  const rows = features()
  const items = rows.map(row)
  const from = rows.findIndex((f) => f.rolledBack)
  if (from >= 0) {
    const back = make('button', { class: 'link', text: t('Bring all back') })
    back.onclick = bringAllBack
    items.splice(from, 0, make('li', { class: 'st-roll' }, make('span', { text: t('rolled back') }), back))
  }
  list.replaceChildren(...items)
  list.scrollTop = top
  $('#st-history-none').hidden = rows.length > 0
  mark()
  if (at) list.querySelector(`li[data-id="${at}"] .st-row`)?.focus({ preventScroll: true })
}

export function initHistory(el) {
  list = el
  el.addEventListener('keydown', (e) => {
    const b = e.target.closest('.st-row')
    if (!b) return
    const rows = [...el.querySelectorAll('.st-row')]
    const i = rows.indexOf(b)
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key]
    const f = featureOf(Number(b.closest('li').dataset.id))
    if (to !== undefined) {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))]
      next.focus()
      if (next !== b) next.click()
    } else if (e.key === 'Enter') open(f)
    else if (e.key === 'F2') renameFeature(f)
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) featureMenu(f, b)
    else return
    e.preventDefault()
  })
  on('state', draw)
  on('ai', draw)
  on('picked', mark)
}
