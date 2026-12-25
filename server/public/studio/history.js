// SPDX-License-Identifier: AGPL-3.0-only
// History (STUDIO.md W24): the features in the order made, each with its state
// in words and looks. A click picks one and lights its faces; a double click or
// Enter opens it to be changed; the menu renames, suppresses, deletes, moves,
// and rolls the part back to it. A row is dragged to another place, or moved
// with Alt and an arrow; Shift + click takes several, which a group folds away;
// what a feature is made on and what is made on it is lit as the pointer rests
// on it, and listed in its menu (PARITY.md X32).

import { t, tn } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { ask, fail } from '../ui.js'
import { focusBy } from '../windows.js'
import { wholeFeatures } from './copyform.js'
import { familyOf } from './featurecopy.js'
import { guessesUnder, guessNote } from './found.js'
import { afterMove, dropAfter, grouped, tidied } from './groups.js'
import { plainly } from './plaintext.js'
import { on, session } from './session.js'
import { run } from './shell-act.js'
import { $, kindIcon, kindWord, make, picture, popMenu } from './shell-ui.js'
import { editFeature, openCommand } from './toolbox.js'
import { picked, setPicked } from './view.js'
import { buildNow, holding, holdRebuild, letGo, readGroups, saveGroups, waitingFor, waitingSaid, waits } from './waiting.js'

const features = () => session.state?.features ?? []
export const featureOf = (id) => features().find((f) => f.id === id) ?? null

/** A feature's state in a word; '' for one that stands as it should. */
export function stateWord(f) {
  if (f.rolledBack) return t('rolled back')
  if (f.status === 'failed') return t('failed')
  if (f.suppressed) return t('suppressed')
  return f.status === 'ok' ? '' : t('not built')
}
/** How many ends of a thin wall no longer reach the part it was carried on to (server looseends.js); 0 for all others. */
const looseOf = (f) => session.shape?.loose?.[f.id] ?? 0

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
/** Moved to stand after another, null for the top: a group they land in the middle of takes them in. */
async function moveAfter(ids, after) {
  const r = await run('reverse_feature_move', { features: ids, after })
  if (!r?.ok || r.waits) return
  keepGroups(afterMove(groups, ids, features().map((x) => x.id)))
}

// ---- several, and groups

/** Those taken with Shift, by id; empty for the one picked alone. */
let several = new Set()
let groups = []
/** As they were when the part was opened: what Discard goes back to. */
let groupsWere = []
const inOrder = (ids) => features().filter((f) => ids.has(f.id)).map((f) => f.id)
const severalWith = (id) => (several.size > 1 && several.has(id) ? inOrder(several) : [id])

function keepGroups(next) {
  const now = tidied(next, features().map((f) => f.id))
  if (JSON.stringify(now) === JSON.stringify(groups)) return draw()
  groups = now
  draw()
  saveGroups(groups).catch(fail)
}
async function group(ids) {
  const name = (await ask(t('A name for the group:'), { input: t('Group {n}', { n: groups.length + 1 }), ok: t('Group them') }))?.trim()
  if (!name) return
  const next = grouped(groups, ids, name, features().map((f) => f.id))
  if (next) (several = new Set()), keepGroups(next)
}
/** Features that stand together put in a group, folded: what a tool made in several steps. */
export function groupThese(ids, name) {
  const order = features().map((f) => f.id)
  // What stands among them is theirs too: a copy of the part taken before them.
  const at = ids.map((id) => order.indexOf(id)).filter((i) => i >= 0)
  const next = grouped(groups, order.slice(Math.min(...at), Math.max(...at) + 1), name, order)
  if (next) keepGroups(next.map((g) => (g.name === name ? { ...g, folded: true } : g)))
}
function groupMenu(g, at) {
  const off = session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null
  const out = g.features.every((id) => featureOf(id)?.suppressed)
  popMenu(at, [
    { label: t('Rename'), icon: 'rename', run: () => renameGroup(g) },
    { label: t('Copy to a face…'), icon: 'copyFeature', run: () => openCommand('copy-features', { features: g.features }), off },
    { label: out ? t('Bring back') : t('Suppress'), icon: out ? 'eye' : 'suppress', run: () => run('reverse_feature_suppress', { features: g.features, on: !out }), off },
    { line: true },
    { label: t('Ungroup'), icon: 'split', run: () => keepGroups(groups.filter((x) => x.id !== g.id)) },
  ], { label: g.name })
}
async function renameGroup(g) {
  const name = (await ask(t('Another name for {name}:', { name: g.name }), { input: g.name, ok: t('Rename') }))?.trim()
  if (name) keepGroups(groups.map((x) => (x.id === g.id ? { ...x, name } : x)))
}

// ---- what it is made on, and what is made on it

let family = { seq: null, of: new Map() }
/** Parents and children of every feature, read once for the part as it stands; by the rows alone while it is being built. */
async function kin() {
  const { seq } = session.state
  if (family.seq === seq) return family.of
  const rows = features()
  const fulls = session.busy ? null : await wholeFeatures().catch(() => null)
  const of = familyOf(rows, fulls ?? new Map())
  if (fulls && session.state?.seq === seq) family = { seq, of }
  return of
}
let resting = null
/** Lit as the pointer rests on a row, or the keyboard is on it. */
function lightKin(id) {
  clearTimeout(resting)
  const show = (of) => {
    for (const li of list.querySelectorAll('li[data-id]')) {
      const n = Number(li.dataset.id)
      const as = of?.on.includes(n) ? 'parent' : of?.under.includes(n) ? 'child' : null
      li.classList.toggle('parent', as === 'parent')
      li.classList.toggle('child', as === 'child')
      const state = li.querySelector('.st-state')
      if (as) state.dataset.kin = as === 'parent' ? t('made on it') : t('uses it')
      else delete state.dataset.kin
    }
  }
  show(null)
  if (id !== null) resting = setTimeout(async () => list.querySelector(`li[data-id="${id}"] .st-row:is(:hover, :focus)`) && show((await kin()).get(id)), 250)
}
/** The features made on a line that is only a guess, each with those lines' names: read once for the part as it stands, and only where there is such a line. */
let weak = { seq: null, of: new Map() }
let readingWeak = false
async function readWeak() {
  const { seq, elements } = session.state ?? {}
  if (readingWeak || weak.seq === seq || session.busy) return
  if (!elements?.some((e) => guessNote(e, elements))) return void (weak.of.size && (weak = { seq, of: new Map() }))
  readingWeak = true
  const fulls = await wholeFeatures().catch(() => null)
  readingWeak = false
  if (!fulls || session.state?.seq !== seq) return
  weak = { seq, of: new Map([...fulls].map(([id, f]) => [id, guessesUnder(f, elements).map((e) => e.name)]).filter(([, names]) => names.length)) }
  draw()
}
const rollTo = (f) => run('reverse_feature_rollback', { after: f.id })
export const bringAllBack = () => run('reverse_feature_rollback', { to: null })

/** What the view lights of a feature: a sketch's lines, a curve's, or its faces. */
const litAs = (f) => (['sketch', 'curve'].includes(f?.kind) ? 'sketch' : 'feature')
function open(f) {
  if (session.busy) return
  setPicked({ type: litAs(f), id: f.id })
  editFeature(f.id)
}

/** What it is made on, and what is made on it, each to go to. */
function kinItems(f, of) {
  const row = (id) => ({ label: featureOf(id)?.name ?? '', icon: kindIcon(featureOf(id)?.kind), run: () => setPicked({ type: litAs(featureOf(id)), id }) })
  const part = (words, ids) => (ids.length ? [{ say: words }, ...ids.slice(0, 6).map(row), ...(ids.length > 6 ? [{ say: tn(ids.length - 6, 'and one more', 'and {n} more') }] : [])] : [])
  const { on: from = [], under = [] } = of.get(f.id) ?? {}
  const got = [...part(t('Made on'), from), ...part(t('Made on it'), under)]
  return got.length ? [{ line: true }, ...got] : []
}

export async function featureMenu(f, at) {
  const of = await kin()
  const list = features()
  const taken = severalWith(f.id)
  const together = taken.length > 1
  const mine = groups.find((g) => g.features.includes(f.id))
  const i = list.findIndex((x) => x.id === f.id)
  const off = session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null
  const rolled = list.some((x) => x.rolledBack)
  popMenu(
    at,
    [
      ...(together ? [{ say: tn(taken.length, '{n} feature', '{n} features') }] : []),
      { label: t('Edit'), icon: f.kind === 'sketch' ? 'sketchEdit' : 'feature', run: () => open(f), off },
      { label: t('Rename'), icon: 'rename', run: () => renameFeature(f), off },
      f.suppressed ? { label: t('Bring back'), icon: 'eye', run: () => suppressFeature(f, false), off } : { label: t('Suppress'), title: t('Left out of the part, kept in the list to bring back'), icon: 'suppress', run: () => run('reverse_feature_suppress', { features: taken, on: true }), off },
      { label: t('Copy to a face…'), title: t('With its sketch and what is made on it'), icon: 'copyFeature', run: () => openCommand('copy-features', { features: taken }), off },
      mine && !together ? { label: t('Take out of {name}', { name: mine.name }), icon: 'split', run: () => keepGroups(groups.map((g) => ({ ...g, features: g.features.filter((id) => id !== f.id) }))) } : { label: t('Group…'), icon: 'folder', run: () => group(taken), off: together && grouped(groups, taken, '', list.map((x) => x.id)) ? null : t('Shift + click takes several that stand one after the other.') },
      { line: true },
      { label: t('Move up'), icon: 'moveUp', run: () => moveAfter([f.id], list[i - 2]?.id ?? null), off: off ?? (i === 0 ? t('It is the first.') : null) },
      { label: t('Move down'), icon: 'moveDown', run: () => moveAfter([f.id], list[i + 1].id), off: off ?? (i === list.length - 1 ? t('It is the last.') : null) },
      { label: t('Roll back to here'), title: t('The part as it stood after this feature; the later ones wait, and can be brought back'), icon: 'rollback', run: () => rollTo(f), off: off ?? (i === list.length - 1 && !f.rolledBack ? t('It is the last.') : null) },
      ...(rolled ? [{ label: t('Bring all back'), icon: 'redo', run: bringAllBack, off }] : []),
      { line: true },
      { label: t('Delete'), icon: 'delete', danger: true, run: () => deleteFeature(f), off },
      ...kinItems(f, of),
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
    li.classList.toggle('several', several.size > 1 && several.has(Number(li.dataset.id)))
    li.classList.toggle('on', yes)
    li.querySelector('.st-row').setAttribute('aria-pressed', String(yes))
  }
  if (id) list.querySelector(`li[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
}

function row(f, i) {
  const wait = waitingFor({ feature: f.id })
  const loose = looseOf(f)
  const on = weak.of.get(f.id)
  const state = wait ? t('waits') : stateWord(f) || (loose ? t('ends free') : on ? t('on a guess') : '')
  const why = [
    loose ? tn(loose, '{n} end of the wall no longer reaches the part: open it to carry it on anew.', '{n} ends of the wall no longer reach the part: open it to carry them on anew.') : '',
    on ? t('It is made on {name}, which is a guess.', { name: on.join(', ') }) : '',
  ].filter(Boolean)
  const b = make(
    'button',
    { class: 'st-row', 'aria-pressed': 'false', title: (f.message && saySizes(plainly(f.message))) || [f.name, ...why].join('\n') },
    make('span', { class: 'st-no', text: String(i + 1) }),
    picture(kindIcon(f.kind)),
    make('span', { class: 'st-name', text: f.name }),
    session.byAi.has(f.id) ? make('span', { class: 'st-ai', title: session.byAi.get(f.id) === 'agent' ? t('Made or changed by your own AI agent since the part was opened') : t('Made or changed by the AI model since the part was opened'), text: t('AI') }) : null,
    make('span', { class: 'st-state', text: state || kindWord(f.kind) }),
  )
  b.onclick = (e) => {
    // Shift takes all from the one picked to this one, Ctrl this one more.
    const from = markedFeature()
    if ((e.shiftKey || e.ctrlKey || e.metaKey) && from) {
      const ids = features().map((x) => x.id)
      const [a, z] = [ids.indexOf(from), ids.indexOf(f.id)].sort((x, y) => x - y)
      several = e.shiftKey ? new Set(ids.slice(a, z + 1)) : new Set([...(several.size ? several : [from]), f.id])
      return mark()
    }
    several = new Set()
    const again = picked()?.id === f.id && ['feature', 'sketch'].includes(picked()?.type)
    setPicked(again ? null : { type: litAs(f), id: f.id })
  }
  const more = make('button', { class: 'ghost st-more', 'aria-haspopup': 'menu', 'aria-label': t('What to do with {name}', { name: f.name }), title: t('More') }, picture('more'))
  more.onclick = () => featureMenu(f, more)
  const li = make('li', { 'data-id': f.id, class: [f.rolledBack ? 'rolled' : f.status === 'failed' ? 'failed' : f.suppressed || wait?.out ? 'out' : loose ? 'loose' : '', wait && 'waits', folds.has(f.id) && 'in-fold'].filter(Boolean).join(' ') || null, draggable: 'true' }, b, more)
  li.addEventListener('pointerenter', () => lightKin(f.id))
  li.addEventListener('pointerleave', () => lightKin(null))
  dragged(li, () => severalWith(f.id))
  // Two clicks pick it and let it go again: picked, whichever way that ended.
  li.addEventListener('dblclick', (e) => e.target.closest('.st-more') || open(f))
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    featureMenu(f, { x: e.clientX, y: e.clientY })
  })
  return li
}

/** A row that can be dragged to another place, and be dropped on. ids(): what goes with it. */
let carrying = null
const clear = () => list.querySelectorAll('.over-top, .over-foot').forEach((x) => x.classList.remove('over-top', 'over-foot'))
/** Dropped on the features `own`, on the lower half or the upper. */
function dropped(own, below) {
  const moved = carrying
  const after = dropAfter(features().map((f) => f.id), moved, below ? own.at(-1) : own[0], below)
  if (after !== undefined) moveAfter(moved, after)
}
function dragged(li, ids) {
  li.addEventListener('dragstart', (e) => {
    if (session.busy) return e.preventDefault()
    carrying = ids()
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', carrying.map((id) => featureOf(id)?.name).join(', '))
    for (const id of carrying) list.querySelector(`li[data-id="${id}"]`)?.classList.add('dragged')
    li.classList.add('dragged')
  })
  li.addEventListener('dragend', () => {
    carrying = null
    clear()
    list.querySelectorAll('.dragged').forEach((x) => x.classList.remove('dragged'))
  })
  const below = (e) => e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2
  li.addEventListener('dragover', (e) => {
    if (!carrying) return
    e.preventDefault()
    clear()
    li.classList.add(below(e) ? 'over-foot' : 'over-top')
  })
  li.addEventListener('drop', (e) => {
    if (!carrying) return
    e.preventDefault()
    dropped(ids(), below(e))
  })
}

/** The features drawn inside a group. */
let folds = new Set()
function foldRow(g) {
  const all = g.features.map(featureOf)
  const failed = all.filter((f) => f?.status === 'failed').length
  const b = make('button', { class: 'st-row', 'aria-expanded': String(!g.folded), title: g.name }, picture(g.folded ? 'right' : 'down', 14), picture('folder'), make('span', { class: 'st-name', text: g.name }), make('span', { class: 'st-state', text: failed ? tn(failed, '{n} failed', '{n} failed') : tn(all.length, '{n} feature', '{n} features') }))
  b.onclick = () => keepGroups(groups.map((x) => (x.id === g.id ? { ...x, folded: !x.folded } : x)))
  const more = make('button', { class: 'ghost st-more', 'aria-haspopup': 'menu', 'aria-label': t('What to do with {name}', { name: g.name }), title: t('More') }, picture('more'))
  more.onclick = () => groupMenu(g, more)
  const li = make('li', { 'data-group': g.id, class: failed ? 'failed' : null, draggable: 'true' }, b, more)
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    groupMenu(g, { x: e.clientX, y: e.clientY })
  })
  dragged(li, () => g.features)
  return li
}

/** Hold the rebuild, and what waits. */
function drawHold() {
  const el = $('#st-hold')
  if (!features().length && !holding()) return el.replaceChildren()
  const at = focusBy(el)
  const held = el.contains(at) ? at.dataset.hold : null
  const tick = make('input', { type: 'checkbox', id: 'st-hold-on', 'data-hold': 'on', disabled: session.busy })
  tick.checked = holding()
  tick.onchange = () => holdRebuild(tick.checked)
  const some = waits().length > 0
  el.replaceChildren(
    make('label', { title: t('Changes to sizes, order and parameters wait, and are built once when you say so') }, tick, make('span', { text: t('Hold the rebuild') })),
    ...(holding() ? [make('span', { class: 'dim', role: 'status', text: waitingSaid() })] : []),
    ...(some ? [make('button', { class: 'small primary', 'data-hold': 'build', text: t('Build now'), disabled: session.busy, click: () => buildNow() }), make('button', { class: 'link', 'data-hold': 'drop', text: t('Let them go'), click: letGo })] : []),
  )
  if (held) el.querySelector(`[data-hold="${held}"]`)?.focus()
}

function draw() {
  drawHold()
  const at = focusBy(list)?.closest?.('#st-history li')?.dataset.id
  const top = list.scrollTop
  const rows = features()
  const shown = tidied(groups, rows.map((f) => f.id))
  folds = new Set(shown.flatMap((g) => g.features))
  const items = rows.map(row)
  const from = rows.findIndex((f) => f.rolledBack)
  if (from >= 0) {
    const back = make('button', { class: 'link', text: t('Bring all back') })
    back.onclick = bringAllBack
    items[from] = [make('li', { class: 'st-roll' }, make('span', { text: t('rolled back') }), back), items[from]]
  }
  for (const g of shown) {
    const i = rows.findIndex((f) => f.id === g.features[0])
    if (g.folded) for (let k = 0; k < g.features.length; k++) items[i + k] = [items[i + k]].flat().filter((li) => !li.dataset.id)
    items[i] = [foldRow(g), ...[items[i]].flat()]
  }
  list.replaceChildren(...items.flat())
  list.scrollTop = top
  $('#st-history-none').hidden = rows.length > 0
  mark()
  if (at) list.querySelector(`li[data-id="${at}"] .st-row`)?.focus({ preventScroll: true })
}

export function initHistory(el) {
  list = el
  // The room under the last row is the end of the list.
  const under = (e) => carrying && !e.target.closest('li') && features().length > 0
  el.parentElement.addEventListener('dragover', (e) => {
    if (!under(e)) return
    e.preventDefault()
    clear()
    el.lastElementChild.classList.add('over-foot')
  })
  el.parentElement.addEventListener('drop', (e) => {
    if (!under(e)) return
    e.preventDefault()
    dropped([features().at(-1).id], true)
  })
  el.addEventListener('keydown', (e) => {
    const b = e.target.closest('.st-row')
    if (!b) return
    const rows = [...el.querySelectorAll('.st-row')]
    const i = rows.indexOf(b)
    const { group: g, id } = b.closest('li').dataset
    if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      const order = features().map((x) => x.id)
      const ids = g ? groups.find((x) => x.id === Number(g)).features : severalWith(Number(id))
      const next = e.key === 'ArrowUp' ? order[order.indexOf(ids[0]) - 1] : order[order.indexOf(ids.at(-1)) + 1]
      if (next !== undefined && !session.busy) moveAfter(ids, dropAfter(order, ids, next, e.key === 'ArrowDown'))
      return
    }
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key]
    const f = featureOf(Number(b.closest('li').dataset.id))
    if (to !== undefined) {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))]
      next.focus()
      if (next !== b && next.closest('li').dataset.id) next.click()
    } else if (!f) return
    else if (e.key === 'Enter') open(f)
    else if (e.key === 'F2') renameFeature(f)
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) featureMenu(f, b)
    else return
    e.preventDefault()
  })
  on('state', () => (draw(), readWeak()))
  on('ai', draw)
  on('busy', () => (drawHold(), readWeak()))
  on('opened', () => readGroups().then((got) => (groups = groupsWere = got)).then(() => session.state && draw(), () => {}))
  on('ended', (end) => {
    letGo()
    // What was made is gone, and with it what stood in its groups.
    if (end.how === 'discarded') saveGroups(groupsWere).catch(() => {})
  })
  el.addEventListener('focusin', (e) => {
    const id = e.target.closest('li')?.dataset.id
    if (id && e.target.matches('.st-row:focus-visible')) lightKin(Number(id))
  })
  on('picked', mark)
}
