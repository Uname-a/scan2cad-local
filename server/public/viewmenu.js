// SPDX-License-Identifier: AGPL-3.0-only
// The right-click menu of every 3D view (STUDIO.md W49): when a press of the
// right button is a click and not a move of the view, which entries a view
// offers, and the page's own buttons as entries, so a menu does what they do.
// Each view says what its entries do: app/viewmenus.js (the part, and the list
// of parts), clean/menu.js, studio/viewmenu.js.

import { onLongPress } from './fingers.js'
import { t } from './i18n.js'
import { MM_PER_INCH, inches, tu } from './lengths.js'
import { FACES } from './viewcube.js'

const RIGHT = 2
/** A press that moves this far, px, moves the view; as for a click of the left button (viewer.js). */
const DRAG = 4

/**
 * Tells a click of the right button from a drag: hand it each pointer event of the view; true at the release that ends
 * a click. Moved and brought back is a drag too, and so is a press with another button held (FreeCAD turns the view
 * with the middle and the right).
 */
export function clickTeller() {
  let from = null
  return (e) => {
    if (e.type === 'pointerdown') from = e.pointerType !== 'touch' && e.button === 2 && e.buttons === RIGHT ? [e.clientX, e.clientY] : null
    else if (e.type === 'pointermove') {
      if (from && (e.buttons !== RIGHT || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > DRAG)) from = null
    } else {
      const click = e.type === 'pointerup' && e.button === 2 && from !== null && Math.hypot(e.clientX - from[0], e.clientY - from[1]) <= DRAG
      from = null
      return click
    }
    return false
  }
}

/** The six views, as the cube names them. */
export const SIX = ['front', 'back', 'right', 'left', 'top', 'bottom']

/**
 * What a view's menu offers, as groups of entries' names.
 * view: 'part' (the main window's), 'clean' or 'studio'; level: 'simple' or 'engineer' (Studio has no Simple);
 * place: the click met the part or the scan; can: what applies now — hint, ask (the part's), selection (the cleanup's),
 * picked, again (Studio's).
 * Simple gets the shorter list: no point to copy, and no six views, which the cube beside it has.
 */
export function viewEntries({ view, level = 'engineer', place = false, can = {} }) {
  const full = view === 'studio' || level !== 'simple'
  const groups = {
    part: [place ? ['measure', can.hint && 'hint', can.ask && 'ask', full && 'copy'] : []],
    clean: [[can.selection && 'selection']],
    studio: [[can.picked && 'picked'], [can.again && 'again'], [place && 'copy']],
  }[view]
  return [...groups, ['fit', ...(full ? SIX : [])]].map((g) => g.filter(Boolean)).filter((g) => g.length)
}

/** The groups as a menu's items (popmenu.js), a line between two: what(name) gives an entry's item, or a list of them. */
export function itemsOf(groups, what) {
  return groups
    .map((g) => g.flatMap((name) => what(name) ?? []))
    .filter((g) => g.length)
    .flatMap((g, i) => (i ? [{ line: true }, ...g] : g))
}

/** One of the six views as an item: show(name) turns the view to it. null for another name. */
export function sideItem(name, show) {
  const f = FACES.find((x) => x.name === name)
  return f ? { label: f.label(), title: f.title(), run: () => show(name) } : null
}

/** A point as copied: x, y, z in mm, three decimals (in inches four), a full stop in each whatever the language. */
export const pointText = (p) => p.map((v) => (Math.abs(v) < 0.0005 ? 0 : v)).map((v) => (inches() ? (v / MM_PER_INCH).toFixed(4) : v.toFixed(3))).join(', ')
/** "Copy this point"; done(text) and failed(err) say how it went (ui.js notify, fail). */
export function copyItem(point, done, failed) {
  const text = pointText(point)
  return {
    label: t('Copy this point'),
    title: tu('{at} mm, in the part’s axes', { at: text }),
    run: () => navigator.clipboard.writeText(text).then(() => done(tu('Copied: {at} mm, in the part’s axes', { at: text })), failed),
  }
}

// ---- the page's own buttons

/** Not this level's: the engineer's in Simple, or the other way round. */
export const otherLevel = (el) => Boolean(el.closest(document.body.dataset.level === 'simple' ? '.eng' : '.simple-only'))
/** What a button says: its words at this level, without its picture, its arrow or a file's size. */
export function wordsOf(el) {
  const out = []
  const walk = (n) => {
    if (n.nodeType === 3) out.push(n.nodeValue)
    else if (n.nodeType === 1 && !n.matches('svg, .size, [hidden]') && (n === el || !otherLevel(n))) n.childNodes.forEach(walk)
  }
  el.childNodes.forEach(walk)
  return out.join(' ').replace(/▾/g, '').replace(/\s+/g, ' ').trim()
}
/** Buttons, links and lines of the page as items: those offered now at this level, each done by a click on it. */
export const itemsFrom = (els) =>
  [...els]
    .filter((el) => !el.hidden && !otherLevel(el))
    .map((el) => (el.tagName === 'HR' ? { line: true } : { label: wordsOf(el), icon: el.dataset.icon, title: el.title, danger: el.classList.contains('danger'), off: el.disabled ? el.title || ' ' : '', run: () => el.click() }))

// ---- when it opens

/** The menu key, or Shift + F10. */
export const isMenuKey = (e) => e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)
const TEXT = 'textarea, select, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'

/**
 * open({ clientX, clientY }) at a right click on the view el that did not move it, at a finger held still on it (W64), and at the menu key, in the middle of
 * the view, while the keyboard is in area (what stands round the view) or nowhere. when(): whether there is a view to
 * open it on. The browser's own menu is not shown over el; over a text field it stays.
 */
export function menuOn(el, open, { area = el, when = () => true } = {}) {
  const tell = clickTeller()
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    el.addEventListener(type, (e) => tell(e) && when() && open({ clientX: e.clientX, clientY: e.clientY, ...(e.real ? { real: e.real } : {}) }), true)
  }
  onLongPress(el, open, when)
  el.addEventListener('contextmenu', (e) => e.preventDefault())
  document.addEventListener('keydown', (e) => {
    if (!isMenuKey(e) || e.defaultPrevented || document.querySelector('dialog[open]') || !el.getClientRects().length || !when()) return
    if (e.target !== document.body && (!area.contains(e.target) || e.target.closest(TEXT))) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    open({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })
  })
}
