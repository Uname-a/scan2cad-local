// SPDX-License-Identifier: AGPL-3.0-only
// Small pieces the shell of Studio's window shares: words and pictures for a
// feature's or an element's kind, a menu at a place, an edge to drag, and what
// this window keeps of its layout.

import { mark, t } from '../i18n.js'
import { hasIcon, iconEl } from '../icons.js'

export const $ = (s) => document.querySelector(s)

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
  sheet: [mark('sheet metal'), 'sheet'],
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
  circle: [mark('circle'), 'refCircle'],
  line: [mark('line'), 'refLine'],
  point: [mark('point'), 'refPoint'],
}
/** A reference element's kind. */
export const shapeWord = (kind) => (SHAPES[kind] ? t(SHAPES[kind][0]) : String(kind ?? ''))
export const shapeIcon = (kind) => SHAPES[kind]?.[1] ?? 'refPoint'
/** What kind of surface a face is. */
export const faceWord = (kind) => (SHAPES[kind]?.[2] ? t(SHAPES[kind][2]) : t('curved'))

// ---- a menu at a place

let closeMenu = () => {}
/**
 * A menu by an element or at a place on the page: items [{ label, icon?, run, danger?, off? (why it cannot be used now) } |
 * { line: true } | { say: text }]. Esc, a click elsewhere or a pick closes it; the keyboard goes back where it was.
 */
export function popMenu(at, items, { label = '' } = {}) {
  closeMenu()
  const back = document.activeElement
  const box = make('div', { class: 'menu-list st-pop', role: 'menu', 'aria-label': label || null })
  for (const x of items) {
    if (x.line) box.append(make('hr'))
    else if (x.say) box.append(make('p', { class: 'dim small', text: x.say }))
    else {
      const b = make('button', { role: 'menuitem', class: x.danger ? 'danger' : null, title: x.off || x.title, disabled: Boolean(x.off) }, x.icon ? picture(x.icon) : null, make('span', { text: x.label }), x.mark ? make('span', { class: 'size', text: x.mark }) : null)
      b.onclick = () => {
        close()
        x.run()
      }
      box.append(b)
    }
  }
  function close() {
    if (!box.isConnected) return
    const held = box.contains(document.activeElement)
    box.remove()
    document.removeEventListener('pointerdown', away, true)
    removeEventListener('blur', close)
    removeEventListener('resize', close)
    if (held && back?.isConnected) back.focus()
  }
  const away = (e) => box.contains(e.target) || close()
  closeMenu = close
  document.body.append(box)
  const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }
  const [w, h] = [box.offsetWidth, box.offsetHeight]
  const under = r.bottom + 4 + h <= innerHeight - 8
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`
  box.style.top = `${under ? r.bottom + 4 : Math.max(8, Math.min(r.top - 4 - h, innerHeight - h - 8))}px`
  document.addEventListener('pointerdown', away, true)
  addEventListener('blur', close)
  addEventListener('resize', close)
  const choices = [...box.querySelectorAll('button:not(:disabled)')]
  choices[0]?.focus()
  box.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) choices[(choices.indexOf(document.activeElement) + step + choices.length) % choices.length]?.focus()
    else if (e.key === 'Home') choices[0]?.focus()
    else if (e.key === 'End') choices.at(-1)?.focus()
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else return
    e.preventDefault()
    e.stopPropagation()
  })
}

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
 * across: it moves left and right, else up and down; set(px) lays the size out; size() is it now; range() gives [least, most].
 */
export function dragEdge(grip, { key, usual, across, set, size, range }) {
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
  addEventListener('resize', again)
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const from = { at: across ? e.clientX : e.clientY, size: size() }
    grip.setPointerCapture(e.pointerId)
    grip.classList.add('dragging')
    const move = (m) => lay(from.size + (across ? m.clientX : m.clientY) - from.at)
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
    lay(size() + step)
  })
}
