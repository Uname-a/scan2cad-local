// SPDX-License-Identifier: AGPL-3.0-only
// Small pieces the shell of Studio's window shares: words and pictures for a
// feature's or an element's kind, a menu at a place, an edge to drag, and what
// this window keeps of its layout.

import { mark, t } from '../i18n.js'
import { hasIcon, iconEl } from '../icons.js'
import { everyDoc, find } from '../windows.js'

/** By its selector, in whichever of Studio's windows it stands (arrange.js). */
export const $ = find

/** An element: its tag, what is set on it (class, title, on… excepted), and what is in it. */
export function make(tag, props = {}, ...inside) {
  const el = document.createElement(tag)
  if (tag === 'button') el.type = 'button'
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'text') el.textContent = v
    else if (k === 'click') el.addEventListener('click', v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...inside.filter((x) => x !== null && x !== undefined))
  return el
}

/** An icon as an element, or the plain one where the set has no such name. */
export const picture = (name, size = 16) => iconEl(hasIcon(name) ? name : 'feature', { size })

// ---- kinds

/** As app/tree.js says them. One not listed is shown as it comes. */
const FEATURES = {
  sketch: [mark('sketch'), 'sketch'],
  extrude: [mark('extrude'), 'extrude'],
  revolve: [mark('revolve'), 'revolve'],
  thread: [mark('thread'), 'thread'],
  shell: [mark('shell'), 'shell'],
  fillet: [mark('round'), 'fillet'],
  chamfer: [mark('chamfer'), 'chamfer'],
  hole: [mark('hole'), 'hole'],
  extract: [mark('block'), 'extract'],
  gear: [mark('gear'), 'gear'],
  cutPlane: [mark('cut'), 'cutPlane'],
  mirror: [mark('mirror'), 'mirror'],
  boolean: [mark('combine'), 'boolean'],
  sheet: [mark('sheet'), 'sheet'],
  split: [mark('split'), 'split'],
  loft: [mark('loft'), 'loft'],
  sweep: [mark('sweep'), 'sweep'],
  wrap: [mark('wrap'), 'wrap'],
  thicken: [mark('thicken'), 'thicken'],
  pattern: [mark('pattern'), 'pattern'],
  draft: [mark('face draft'), 'draft'],
  offsetBody: [mark('offset'), 'offsetBody'],
  deleteFace: [mark('delete face'), 'deleteFace'],
  moveFace: [mark('move face'), 'moveFace'],
  moveBody: [mark('move body'), 'moveBody'],
  import: [mark('import'), 'importStep'],
  surface: [mark('surface'), 'surface'],
  extend: [mark('extend'), 'extend'],
  fill: [mark('fill'), 'fillOpening'],
  replaceFace: [mark('replace face'), 'replaceFace'],
  splitFace: [mark('split face'), 'splitFace'],
  curve: [mark('curve'), 'curve'],
  rib: [mark('rib'), 'rib'],
  refitBody: [mark('refit body'), 'refitBody'],
  untrim: [mark('untrim'), 'untrim'],
  network: [mark('freeform'), 'freeform'],
  trim: [mark('trim'), 'trim'],
}
export const kindWord = (kind) => (FEATURES[kind] ? t(FEATURES[kind][0]) : String(kind ?? ''))
export const kindIcon = (kind) => FEATURES[kind]?.[1] ?? 'feature'

const SHAPES = {
  plane: [mark('plane'), 'refPlane', mark('flat')],
  cylinder: [mark('cylinder'), 'refCylinder', mark('round, a cylinder')],
  cone: [mark('cone'), 'refCone', mark('round, a cone')],
  sphere: [mark('sphere'), 'refSphere', mark('round, a sphere')],
  torus: [mark('ring'), 'refSphere', mark('round, a ring')],
  slot: [mark('slot'), 'refSlot'],
  circle: [mark('circle'), 'refCircle'],
  line: [mark('line'), 'refLine'],
  point: [mark('point'), 'refPoint'],
}
/** A reference element's kind. */
export const shapeWord = (kind) => (SHAPES[kind] ? t(SHAPES[kind][0]) : String(kind ?? ''))
export const shapeIcon = (kind) => SHAPES[kind]?.[1] ?? 'refPoint'
/** What kind of surface a face is. */
export const faceWord = (kind) => (SHAPES[kind]?.[2] ? t(SHAPES[kind][2]) : t('curved'))

// ---- a menu at a place: the one both windows have

export { popMenu } from '../popmenu.js'

// ---- what this window keeps

export const kept = (key) => {
  try {
    return localStorage.getItem(`studio.${key}`)
  } catch {
    return null
  }
}
export const keepFor = (key, value) => {
  try {
    localStorage.setItem(`studio.${key}`, String(value))
  } catch {
    /* for this window only */
  }
}

/**
 * An edge dragged, or moved with the arrow keys; a double click for the usual place. grip: a role="separator" element;
 * across: it moves left and right, else up and down; against(): it stands at the far side, and grows the other way; set(px) lays the size out; size() is it now; range() gives [least, most]. Answers what lays it out again, in the room there is.
 */
export function dragEdge(grip, { key, usual, across, set, size, range, against = () => false }) {
  const lay = (px, save = true) => {
    const [least, most] = range()
    const v = Math.round(Math.max(least, Math.min(most, px)))
    set(v)
    grip.setAttribute('aria-valuemin', String(least))
    grip.setAttribute('aria-valuemax', String(Math.round(most)))
    grip.setAttribute('aria-valuenow', String(v))
    if (save) keepFor(key, v)
  }
  const again = () => lay(Number(kept(key)) || usual(), false)
  again()
  everyDoc((d) => d.defaultView.addEventListener('resize', again))
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const from = { at: across ? e.clientX : e.clientY, size: size() }
    grip.setPointerCapture(e.pointerId)
    grip.classList.add('dragging')
    const move = (m) => lay(from.size + (against() ? -1 : 1) * ((across ? m.clientX : m.clientY) - from.at))
    const end = () => {
      grip.classList.remove('dragging')
      grip.removeEventListener('pointermove', move)
      for (const what of ['pointerup', 'pointercancel']) grip.removeEventListener(what, end)
    }
    grip.addEventListener('pointermove', move)
    for (const what of ['pointerup', 'pointercancel']) grip.addEventListener(what, end)
  })
  grip.addEventListener('dblclick', () => lay(usual()))
  grip.addEventListener('keydown', (e) => {
    const step = (across ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: -24, ArrowDown: 24 })[e.key]
    if (!step) return
    e.preventDefault()
    lay(size() + (against() ? -step : step))
  })
  return again
}
