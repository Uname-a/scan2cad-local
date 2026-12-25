// SPDX-License-Identifier: AGPL-3.0-only
// Objects (STUDIO.md W20): what the part is made with — the scan, the
// reference elements, the sketches, the bodies — each with a tick to show or
// hide it in this window, and a menu. A tick changes nothing of the part. The
// parameters stand under them (params.js).

import { num } from '../format.js'
import { t } from '../i18n.js'
import { len, unitWord, volumeNum } from '../lengths.js'
import { ask } from '../ui.js'
import { focusBy } from '../windows.js'
import { guessNote } from './found.js'
import { deleteFeature, featureOf, renameFeature } from './history.js'
import { lookItems, scanMenu } from './looks.js'
import { initParams } from './params.js'
import { pinGroup } from './pins.js'
import { referenceRow } from './reference.js'
import { REGION_HINT, regionRows } from './regionbar.js'
import { now as regions, setTicked } from './regions.js'
import { colourOf } from './labels.js'
import { on, session } from './session.js'
import { run } from './shell-act.js'
import { $, keepFor, kept, make, picture, popMenu, shapeIcon, shapeWord } from './shell-ui.js'
import { editFeature, openCommand, openTool } from './toolbox.js'
import { offBy } from './trustwords.js'
import { askTrust, trustOf, trustTitle } from './trust.js'
import { elementToo, isShown, picked, setPicked, setShown, systemKey } from './view.js'

const busyWhy = () => (session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null)
let box = null

/** The groups folded; the sketches to begin with, which are many and seldom looked for here. */
const folded = new Set((kept('folded') ?? 'sketches').split(',').filter(Boolean))

// ---- the menus

function elementMenu(e, at) {
  const off = busyWhy()
  const hidden = isShown().hiddenElements.has(e.id)
  popMenu(at, [
    { label: t('Rename'), icon: 'rename', run: () => rename(e, 'element_rename', 'element'), off },
    { label: hidden ? t('Show') : t('Hide'), icon: hidden ? 'eye' : 'eyeOff', run: () => setShown({ element: { [e.id]: hidden } }) },
    ...lookItems('element', e, at),
    { label: t('Delete'), icon: 'delete', danger: true, run: () => removeElement(e), off },
  ], { label: e.name })
}
function systemMenu(s, at) {
  popMenu(at, [
    { label: t('Write a STEP in it…'), icon: 'save', run: () => openCommand('write-step', { system: s.name }) },
    { label: t('Delete'), icon: 'delete', danger: true, run: () => run('align_system_remove', { name: s.name }), off: busyWhy() },
  ], { label: s.name })
}
function sketchMenu(f, at) {
  const off = busyWhy()
  popMenu(at, [
    { label: t('Edit'), icon: 'sketchEdit', run: () => editFeature(f.id), off },
    { label: t('Rename'), icon: 'rename', run: () => renameFeature(featureOf(f.id) ?? f), off },
    ...lookItems('sketch', f, at),
    { label: t('Delete'), icon: 'delete', danger: true, run: () => deleteFeature(featureOf(f.id) ?? f), off },
  ], { label: f.name })
}
function bodyMenu(b, at) {
  popMenu(at, [
    { label: t('Check'), icon: 'bodyCheck', run: () => openTool('reverse_body_check', { body: b.id }) },
    { label: t('Rename'), icon: 'rename', run: () => rename(b, 'reverse_body_set', 'body'), off: busyWhy() },
    ...lookItems('body', b, at),
  ], { label: b.name })
}

async function rename(x, tool, key) {
  const name = (await ask(t('Another name for {name}:', { name: x.name }), { input: x.name, ok: t('Rename') }))?.trim()
  if (name && name !== x.name) await run(tool, { [key]: x.id, name })
}
export async function removeElement(e) {
  if (await ask(t('Delete {name}? What is built on it, and its dimensions, go with it. Undo brings them back.', { name: e.name }), { ok: t('Delete'), danger: true })) await run('element_remove', { element: e.id })
}

// ---- the tree

/** A row: its tick, its picture and name, a number, its menu. */
function row({ key, name, icon, colour, shown, tick, pick, on: isOn = false, note = '', menu, title }) {
  // A region has a colour in place of a tick: they are shown all together.
  const box = tick ? make('input', { type: 'checkbox', 'aria-label': t('Show {name}', { name }), 'data-key': `${key}-tick` }) : make('i', { class: 'st-colour', 'aria-hidden': 'true', style: `background: rgb(${colourOf(colour).join()})` })
  if (tick) {
    box.checked = shown
    box.onchange = () => tick(box.checked)
  }
  const inside = [picture(icon), make('span', { class: 'st-name', text: name }), note ? make('span', { class: 'st-state', text: note }) : null]
  const label = pick ? make('button', { class: 'st-row', title: title ?? name, 'aria-pressed': String(isOn), 'data-key': key }, ...inside) : make('span', { class: 'st-row', title }, ...inside)
  if (pick) label.onclick = pick
  const li = make('li', { class: isOn ? 'on' : null }, box, label)
  if (menu) {
    const more = make('button', { class: 'ghost st-more', 'aria-haspopup': 'menu', title: t('More'), 'aria-label': t('What to do with {name}', { name }), 'data-key': `${key}-more` }, picture('more'))
    more.onclick = () => menu(more)
    li.append(more)
    li.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      menu({ x: e.clientX, y: e.clientY })
    })
  }
  return li
}

/** A group: folded by its name, its tick for all of it. */
function group({ key, name, shown, some = false, tick, rows, none, count = rows.length }) {
  const box = make('input', { type: 'checkbox', 'aria-label': t('Show {name}', { name }), disabled: !rows.length, 'data-key': `${key}-tick` })
  box.checked = shown && rows.length > 0
  box.indeterminate = some
  box.onchange = () => tick(box.checked)
  const open = !folded.has(key)
  const head = make('button', { class: 'st-group', 'aria-expanded': String(open), 'data-key': key }, picture(open ? 'down' : 'right', 14), make('span', { class: 'st-name', text: name }), make('span', { class: 'st-state', text: num(count) }))
  head.onclick = () => {
    if (!folded.delete(key)) folded.add(key)
    keepFor('folded', [...folded].join())
    draw()
  }
  return [make('li', { class: 'st-head-row' }, box, head), ...(!open ? [] : rows.length ? rows : [make('li', { class: 'st-none dim small', text: none })])]
}

/** An element's own size, in a word: Ø of a round one, with its ± once that is known. */
function sizeOf(e) {
  const u = trustOf(e)?.sizes?.diameter?.u
  return e.fit?.radius ? `Ø ${len(2 * e.fit.radius, 3)}${u ? ` ${offBy(u)}` : ''}` : ''
}
const pickOr = (type, x) => () => setPicked(picked()?.type === type && picked().id === x.id ? null : { type, id: x.id, name: x.name, ...(type === 'element' ? { kind: x.kind } : {}) })

function draw() {
  const s = session.state
  if (!box || !s) return
  const key = box.contains(focusBy(box)) ? focusBy(box).dataset.key : null
  const see = isShown()
  const p = picked()
  const is = (type, id) => p?.type === type && p.id === id
  const all = (list, yes) => Object.fromEntries(list.map((x) => [x.id, yes]))
  const drawn = s.features.filter((f) => f.kind === 'sketch')
  const curves = s.features.filter((f) => f.kind === 'curve')
  const elements = s.elements.map((e) => {
    const shown = see.elements && !see.hiddenElements.has(e.id)
    const weak = guessNote(e, s.elements)
    return row({
      key: `e${e.id}`, name: e.name, icon: shapeIcon(e.kind), note: weak?.note ?? (sizeOf(e) || shapeWord(e.kind)), title: weak ? `${e.name}\n${weak.title}` : trustTitle(e), shown, on: is('element', e.id), pick: (at) => (at?.shiftKey || at?.ctrlKey ? elementToo({ id: e.id, name: e.name, kind: e.kind }) : pickOr('element', e)()), menu: (at) => elementMenu(e, at),
      tick: (yes) => setShown(yes && !see.elements ? { elements: true, element: { ...all(s.elements, false), [e.id]: true } } : { element: { [e.id]: yes } }),
    })
  })
  const sketches = drawn.map((f) => row({ key: `s${f.id}`, name: f.name, icon: 'sketch', shown: see.sketches.has(f.id), tick: (yes) => setShown({ sketch: { [f.id]: yes } }), on: is('sketch', f.id), pick: pickOr('sketch', f), menu: (at) => sketchMenu(f, at) }))
  const lines = curves.map((f) => row({ key: `s${f.id}`, name: f.name, icon: 'curve', shown: see.sketches.has(f.id), tick: (yes) => setShown({ sketch: { [f.id]: yes } }), on: is('sketch', f.id), pick: pickOr('sketch', f), menu: (at) => sketchMenu(f, at) }))
  const bodies = s.bodies.map((b) =>
    row({
      key: `b${b.id}`, name: b.name, icon: 'body', note: b.solid ? `${volumeNum(b.volume, 0)} ${unitWord('mm³')}` : t('not closed'), shown: see.part && !see.hiddenBodies.has(b.id), on: is('body', b.id), pick: pickOr('body', b), menu: (at) => bodyMenu(b, at),
      tick: (yes) => setShown({ part: true, body: { [b.id]: yes } }),
    }),
  )
  // Shown and hidden as an element is, by a name no element has.
  const systems = (s.systems ?? []).map((x) => {
    const key = systemKey(x.name)
    return row({ key, name: x.name, icon: 'axes', note: t('axes'), title: t('Zero at {at}', { at: x.origin.map((v) => len(v, 2)).join(', ') }), shown: see.elements && !see.hiddenElements.has(key), menu: (at) => systemMenu(x, at), tick: (yes) => setShown({ ...(yes ? { elements: true } : {}), element: { [key]: yes } }) })
  })
  const seen = s.elements.filter((e) => !see.hiddenElements.has(e.id)).length
  const lit = drawn.filter((f) => see.sketches.has(f.id)).length
  const there = s.bodies.filter((b) => !see.hiddenBodies.has(b.id)).length
  const own = regionRows(row, (id) => p?.type === 'region' && p.ids.includes(id))
  const readings = pinGroup(row)
  if (own.more) own.rows.push(make('li', { class: 'st-none dim small', text: t('and {n} smaller', { n: num(own.more) }) }))
  const reference = referenceRow(row, (preset) => openCommand('align-on', preset))
  box.replaceChildren(
    row({ key: 'scan', name: t('Scan'), icon: 'scan', shown: see.scan, tick: (yes) => setShown({ scan: yes }), note: s.scan?.triangles ? t('{n} triangles', { n: num(s.scan.triangles) }) : '', title: s.scan?.fileName ?? '', menu: scanMenu }),
    ...(reference ? [reference] : []),
    ...(s.scan?.triangles ? group({ key: 'regions', name: t('Regions'), rows: own.rows, count: own.count, shown: regions.tab || regions.ticked, tick: (yes) => setTicked(yes), none: t(REGION_HINT) }) : []),
    ...group({ key: 'reference', name: t('Reference'), rows: [...elements, ...systems], shown: see.elements && (seen > 0 || (!s.elements.length && systems.length > 0)), some: see.elements && seen > 0 && seen < s.elements.length, tick: (yes) => setShown({ elements: yes, element: all(s.elements, yes) }), none: t('Fit a plane or a cylinder to the scan and it stands here.') }),
    ...(curves.length ? group({ key: 'curves', name: t('Curves'), rows: lines, shown: curves.some((f) => see.sketches.has(f.id)), some: curves.some((f) => see.sketches.has(f.id)) && !curves.every((f) => see.sketches.has(f.id)), tick: (yes) => setShown({ sketch: all(curves, yes) }), none: '' }) : []),
    ...group({ key: 'sketches', name: t('Sketches'), rows: sketches, shown: lit > 0, some: lit > 0 && lit < drawn.length, tick: (yes) => setShown({ sketch: all(drawn, yes) }), none: t('No sketch yet.') }),
    ...group({ key: 'bodies', name: t('Bodies'), rows: bodies, shown: see.part && there > 0, some: see.part && there > 0 && there < s.bodies.length, tick: (yes) => setShown({ part: yes, body: all(s.bodies, yes) }), none: t('No body yet.') }),
    ...(readings ? group(readings) : []),
  )
  if (key) box.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true })
}

function foldParams() {
  const open = !folded.has('params')
  const b = $('#st-params-head')
  b.setAttribute('aria-expanded', String(open))
  b.querySelector('.ico')?.replaceWith(picture(open ? 'down' : 'right', 14))
  $('#st-params').hidden = !open
}

export function initObjects(el) {
  box = el
  initParams($('#st-params'))
  $('#st-params-head').onclick = () => {
    if (!folded.delete('params')) folded.add('params')
    keepFor('folded', [...folded].join())
    foldParams()
  }
  foldParams()
  for (const what of ['state', 'picked', 'shown', 'regions', 'trust', 'pins', 'reference']) on(what, draw)
  for (const what of ['state', 'busy']) on(what, askTrust)
}
