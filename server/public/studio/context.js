// SPDX-License-Identifier: AGPL-3.0-only
// The buttons for what is picked in Studio (STUDIO.md W21, W22): a sketch
// offers Extrude, a face a hole or its deletion, an edge a round, a feature its
// menu's commonest. A tool opens with what is picked filled in; the rest is one
// call. A face or an edge is asked of the engine first, for the view numbers
// its faces its own way.

import { t, tn } from '../i18n.js'
import { ask, fail } from '../ui.js'
import { COMMANDS, available, commandOf } from './commands.js'
import { labelOf, pickResolver } from './formmodel.js'
import { deleteFeature, suppressFeature } from './history.js'
import { lastUsed, withKey } from './keys.js'
import { chosen } from './measure.js'
import { removeElement } from './objects.js'
import { call, on, session, toolDef } from './session.js'
import { run } from './shell-act.js'
import { $, make, picture } from './shell-ui.js'
import { madeOfThese } from './refer.js'
import { regionOffers } from './regionpick.js'
import { nameOf as regionName, pickedRegions } from './regions.js'
import { editFeature, openCommand, openNow, openTool } from './toolbox.js'
import { picked, pickedAll, setPicked, widen } from './view.js'

/** What each pick offers of the ribbon, in order; a list by kind goes before the entries' own needs. */
const OFFER = {
  sketch: ['extrude', 'revolve', 'thin-wall', 'rib', 'sketch-edit'],
  curve: ['sweep', 'curve', 'pattern'],
  face: ['sketch-new', 'hole', 'screw-hole', 'thread', 'move-face', 'delete-face', 'replace-face', 'split-face', 'untrim', 'round', 'chamfer', 'measure'],
  edge: ['round', 'chamfer', 'rounds-read', 'extend', 'measure'],
  element: ['sketch-new', 'hole', 'extract', 'construct', 'dimension', 'thread-read', 'measure'],
  body: ['move-body', 'shell', 'refit-body', 'body-check'],
  // An open surface: no solid to hollow, but one to thicken or to carry on.
  surface: ['thicken', 'extend', 'close-surfaces', 'cut-side', 'move-body', 'body-check'],
  point: ['fit-plane', 'fit-cylinder', 'curvature', 'measure'],
}
/** Those that take one thing only, where several faces, edges or bodies are picked. */
const ONE = new Set(['sketch-new', 'hole', 'screw-hole', 'thread', 'shell', 'body-check', 'rounds-read', 'untrim', 'refit-body'])
/** An element of these kinds does for an entry where the entry's own `takes` is of faces. */
const ELEMENTS = { 'sketch-new': ['plane'], hole: ['cylinder', 'circle', 'line'] }

const isOpen = (id) => session.state?.bodies.some((b) => b.id === id && !b.solid)
const offersFor = (p) => OFFER[p.type === 'body' && isOpen(p.id) ? 'surface' : p.type]

const round = (p) => p.map((x) => Math.round(x * 1e4) / 1e4)
const quietly = (tool, args) => call(tool, args, { quiet: true })

/** What is picked as the fields an entry's form starts with. null: the engine finds no such face or edge. how: which of Round's ways faces are for; seen: takes the faces and edges as they were picked and found. */
async function presetFor(id, p, how, seen) {
  if (id === 'measure') return { of: chosen() }
  if (p.type === 'sketch') return id === 'sketch-edit' ? { id: p.id } : { sketchId: p.id }
  // Another curve from it is one beside it.
  if (p.type === 'curve') return id === 'curve' ? { by: 'offset', curve: p.id } : { path: p.id, ...(id === 'pattern' ? { mode: 'curve' } : {}) }
  if (p.type === 'body' && id === 'thicken') return { sheet: p.id }
  if (p.type === 'body' && (id === 'close-surfaces' || id === 'cut-side')) return { bodies: pickedAll().map((b) => b.id) }
  if (p.type === 'body') return id === 'move-body' ? { bodies: pickedAll().map((b) => b.id) } : { body: p.id }
  if (p.type === 'point') return { at: round(p.point) }
  if (p.type === 'element') {
    if (id === 'sketch-new') return { plane: { kind: 'plane', id: p.id } }
    if (id === 'hole' || id === 'thread-read') return { axis: { kind: 'element', id: p.id } }
    if (id === 'extract') return { element: p.id }
    return { refs: [p.id] }
  }
  const found = (await Promise.all(pickedAll().map((x) => pickResolver(quietly)(p.type, x)))).filter(Boolean)
  if (!found.length) return null
  // One body at a time: the first one's.
  const { body, value } = found[0]
  seen.push(...found.map((x) => ({ ...x, type: p.type })))
  const values = [...new Set(found.filter((x) => x.body === body).map((x) => x.value))]
  if (p.type === 'edge') return { body, edges: values }
  if (id === 'sketch-new') return { plane: { kind: 'bodyFace', body, face: value } }
  if (id === 'hole') return { body, axis: p.kind === 'cylinder' ? { kind: 'face', face: value } : { kind: 'point', face: value, at: round(p.at) } }
  if (id === 'thread') return { body, face: value }
  if (id === 'screw-hole') return { at: p.at, normal: p.normal }
  if (how === 'full') return { body, full: values }
  if (how === 'between') return { body, between: values.map((v) => [v]) }
  // Every edge round the face.
  if (id === 'round' || id === 'chamfer') return { body, edges: values.map((v) => ({ faces: [v] })) }
  return { body, faces: values }
}

function fits(entry, p) {
  if (!entry || !available(entry) || (p.items && ONE.has(entry.id))) return false
  if (p.type === 'body' && p.items && ['thicken', 'extend'].includes(entry.id)) return false
  // Sewn or cut, it takes another one with it.
  if (p.type === 'body' && entry.id === 'close-surfaces') return session.state.bodies.filter((b) => !b.solid).length > 1
  if (p.type === 'body' && entry.id === 'cut-side') return session.state.bodies.length > 1
  if (p.type === 'face') return !entry.takes || pickedAll().every((x) => entry.takes.includes(x.kind))
  if (p.type === 'element') {
    const takes = ELEMENTS[entry.id] ?? entry.takes
    return !takes || takes.includes(p.kind)
  }
  // Past a surface's open edge the surface goes on; there is nothing there to round.
  if (p.type === 'edge') return pickedAll().every((x) => x.open !== undefined) === (entry.id === 'extend')
  return p.type !== 'point' || p.on === 'scan'
}

/** What is picked, a sketch or a curve as what it is: picked in the History it is a feature by its row, and the view has a curve as a sketch. */
function pickedNow() {
  const p = picked()
  const kind = p?.type === 'feature' || p?.type === 'sketch' ? session.state?.features.find((f) => f.id === p.id)?.kind : null
  return ['sketch', 'curve'].includes(kind) ? { ...p, type: kind } : p
}

async function openWith(id, how) {
  const p = pickedNow()
  if (!p) return
  try {
    const seen = []
    const preset = await presetFor(id, p, how, seen)
    if (!preset) return fail(new Error(t('The engine finds nothing there: pick it again, a little to the side.')))
    // The buttons are for this one pick: the tool has it now.
    setPicked(null)
    await openCommand(id, preset, p, seen)
  } catch (err) {
    fail(err)
  }
}

// ---- a tool by a key, and the last one again (W63)

/** Open a ribbon tool with what is picked in it, where what is picked is for it; else as the ribbon does. */
export function openFor(id) {
  const p = pickedNow()
  const entry = commandOf(id)
  if (!entry || !available(entry)) return undefined
  return p && (offersFor(p)?.includes(id) || entry.needs === p.type) && fits(entry, p) ? openWith(id) : openCommand(id)
}

/** The tool used last that this engine has: { label, icon, run }, or null. For Enter, and for a menu's "The last tool again". */
export function lastTool() {
  for (const key of lastUsed()) {
    const name = key.slice(2)
    if (key.startsWith('c:')) {
      const c = commandOf(name)
      if (c && available(c)) return { label: t(c.label), icon: c.icon, run: () => openFor(c.id) }
    } else {
      const def = toolDef(name)
      if (def) return { label: def.title ?? labelOf(name), icon: 'tool', run: () => openTool(name) }
    }
  }
  return null
}

async function rename(e) {
  const name = (await ask(t('Another name for {name}:', { name: e.name }), { input: e.name, ok: t('Rename') }))?.trim()
  if (name && name !== e.name) await run('element_rename', { element: e.id, name })
}

/** The buttons that are no ribbon tool. */
function own(p) {
  if (p.type === 'element') {
    const e = session.state.elements.find((x) => x.id === p.id)
    return e ? [{ label: t('Rename'), icon: 'rename', run: () => rename(e) }, { label: t('Delete'), icon: 'delete', run: () => removeElement(e) }] : []
  }
  if (p.type === 'edge' && (p.faces || p.open !== undefined)) return [
    { label: t('Tangent chain'), icon: 'chain', title: t('The edges this one goes on into smoothly, too'), run: () => widen('chain') },
    { label: t('Loop'), icon: 'loop', title: t('Every edge round the face it was picked on; again: round the face on its other side'), run: () => widen('loop') },
  ]
  if (p.type === 'face') return [
    ...(available(commandOf('round')) && pickedAll().every((x) => x.kind === 'plane') ? [{ label: t('Round it whole'), icon: 'fillet', title: t('One round over all of it, from side to side: the top of a wall, a rib or a boss'), run: () => openWith('round', 'full') }] : []),
    ...(available(commandOf('round')) && pickedAll().length === 2 ? [{ label: t('Round between them'), icon: 'fillet', title: t('A round wherever the one meets the other'), run: () => openWith('round', 'between') }] : []),
    ...(p.by ? [{ label: t('Its feature’s faces'), icon: 'feature', title: t('Every face the same feature made, too'), run: () => widen('feature') }] : []),
  ]
  if (!['feature', 'sketch', 'curve'].includes(p.type)) return []
  const list = session.state.features
  const i = list.findIndex((x) => x.id === p.id)
  const f = list[i]
  if (!f) return []
  const last = !list.slice(i + 1).some((x) => !x.rolledBack)
  return [
    ...(p.type !== 'sketch' ? [{ label: t('Edit'), icon: 'parameters', run: () => editFeature(f.id) }] : []),
    f.suppressed ? { label: t('Bring back'), icon: 'eye', run: () => suppressFeature(f, false) } : { label: t('Suppress'), icon: 'suppress', run: () => suppressFeature(f, true) },
    { label: t('Delete'), icon: 'delete', run: () => deleteFeature(f) },
    ...(last ? [] : [{ label: t('Roll back to here'), icon: 'rollback', run: () => run('reverse_feature_rollback', { after: f.id }) }]),
  ]
}

/** Several faces, edges or bodies in words. */
export const severalOf = ({ type, items: { length: n } }) => ({ face: () => tn(n, '{n} face', '{n} faces'), edge: () => tn(n, '{n} edge', '{n} edges'), body: () => tn(n, '{n} body', '{n} bodies') })[type]()
const nameOf = (p) => {
  if (p.type === 'region') return p.ids.length > 1 ? tn(p.ids.length, '{n} region', '{n} regions') : regionName(pickedRegions()[0] ?? p)
  if (p.items) return severalOf(p)
  if (p.type === 'face') return t('Face')
  if (p.type === 'edge') return t('Edge')
  if (p.type === 'point') return p.on === 'scan' ? t('Point on the scan') : t('Point on the part')
  const list = { body: session.state.bodies, element: session.state.elements }[p.type] ?? session.state.features
  return list.find((x) => x.id === p.id)?.name ?? ''
}

/** What is picked and what it offers: { name, buttons: [{ label, icon, title?, run }] }, or null. */
export function offered() {
  const p = pickedNow()
  // While a tool is open its own Pick buttons do the picking.
  if (!p || openNow() || session.ended || !session.state) return null
  if (p.type === 'element' && p.ids?.length > 1) {
    const buttons = madeOfThese(p.ids)
    return buttons.length ? { name: tn(p.ids.length, '{n} element', '{n} elements'), buttons } : null
  }
  if (p.type === 'region') {
    const buttons = regionOffers(openCommand, (id) => Boolean(commandOf(id)))
    return buttons.length ? { name: nameOf(p), buttons } : null
  }
  const more = COMMANDS.filter((c) => c.needs === p.type).map((c) => c.id)
  const ids = [...new Set([...(offersFor(p) ?? []), ...(OFFER[p.type] ? [] : more)])]
  const buttons = [...ids.map(commandOf).filter((c) => fits(c, p)).map((c) => ({ label: t(c.label), icon: c.icon, title: withKey(t(c.tip), c.id), run: () => openWith(c.id) })), ...own(p)]
  return buttons.length ? { name: nameOf(p), buttons } : null
}

function draw() {
  const el = $('#st-context')
  const had = el.contains(document.activeElement) ? document.activeElement.textContent : null
  const now = offered()
  el.replaceChildren()
  if (!now) return
  const bar = make('div', { class: 'ctx', role: 'toolbar', 'aria-label': t('For what is picked') }, make('span', { class: 'ctx-name dim', text: now.name }))
  for (const b of now.buttons) bar.append(make('button', { class: 'small', title: b.title, disabled: session.busy, click: b.run }, picture(b.icon, 16), make('span', { text: b.label })))
  el.append(bar)
  if (had) [...bar.querySelectorAll('button')].find((b) => b.textContent === had)?.focus()
}

/** Listens to what is picked and draws its buttons into #st-context. */
export function initContext() {
  for (const what of ['picked', 'state', 'busy', 'tool', 'ended', 'regions']) on(what, draw)
  draw()
}
