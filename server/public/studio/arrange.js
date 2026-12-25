// SPDX-License-Identifier: AGPL-3.0-only
// Studio's panels moved (PARITY.md X43): Objects and History, the tool's box,
// and Accuracy and Shape, each at the left or the right, or together in a window
// of their own for a second screen; by dragging a panel's head, or by the menu
// on it. Kept for the next time, as the lists' width is.
//
// A panel in the other window is the very same one: its elements are put in that
// window's page (studio-panels.html) and run by the scripts of this one, on this
// one's session (windows.js finds them there). That window closed, they come
// back where they stood; this one closed or loaded afresh, it goes too, and is
// opened again with the next.

import { mark, t } from '../i18n.js'
import { popMenu } from '../popmenu.js'
import { notify } from '../ui.js'
import { docAdded, docGone, find, useDoc } from '../windows.js'
import { jobId } from './api.js'
import { gridOf, home, isUsual, moved, placeAt, read, usual } from './arrangemaths.js'
import { on, session } from './session.js'
import { $, keepFor, kept, make, picture } from './shell-ui.js'

const PANELS = {
  lists: { label: mark('Objects and History'), parts: ['#st-side'], shown: () => true },
  tool: { label: mark('The tool’s box'), parts: ['#st-toolbox'], shown: () => $('#st-toolbox').childElementCount > 0 },
  dock: { label: mark('Accuracy and Shape'), parts: ['#st-dock', '#st-shape'], shown: () => !$('#st-dock').hidden || !$('#st-shape').hidden },
}
const NAMES = Object.keys(PANELS)
const WORDS = { left: mark('At the left'), right: mark('At the right'), window: mark('In a window of its own'), view: mark('Over the view') }

let arr = usual()
/** The window of their own: { view, ready }, or null. */
let other = null
/** The browser did not let it open without being asked: the panels stand at home until it is. */
let refused = false
/** It is going, or this page is: not opened again meanwhile. */
let going = false
let leaving = false
/** The panel just sent there, whose button has the keyboard. */
let sent = null

/** Where each stands now: in the window only once that is there. */
const standing = () => (other?.ready ? arr.at : home(arr).at)
/** Whether the lists stand at the right of the view (main.js: which way their edge is dragged). */
export const listsAtRight = () => standing().lists === 'right'

function keep(next) {
  arr = next
  keepFor('arrange', JSON.stringify(arr))
}
/** A panel put to a place, by its menu or let go there. */
function put(name, to) {
  if (arr.at[name] === to && !(to === 'window' && refused)) return
  refused = false
  sent = to === 'window' && !other?.ready ? name : null
  keep(moved(arr, name, to))
  lay()
  // The keyboard's place was lost on the way.
  find(`[data-stands="${name}"]`)?.focus({ preventScroll: true })
}
function asUsual() {
  refused = false
  keep(usual())
  lay()
}

// ---- laid out

/** An element put before another in what it is not in yet; the lists in it stay as far down as they were. */
function place(el, into, before = null) {
  if (el.parentElement === into) return
  const were = [el, ...el.querySelectorAll('.st-scroll, .tb-body')].map((x) => [x, x.scrollTop])
  into.insertBefore(el, before)
  for (const [x, top] of were) if (x.scrollTop !== top) x.scrollTop = top
}

function lay() {
  const shown = Object.fromEntries(NAMES.map((n) => [n, PANELS[n].shown()]))
  const wanted = NAMES.some((n) => arr.at[n] === 'window' && shown[n])
  if (wanted && !other && !refused && !going) openWindow()
  else if (other && !NAMES.some((n) => arr.at[n] === 'window')) closeWindow()
  const at = standing()
  const work = $('#st-work')
  const host = other?.ready ? other.view.document.querySelector('#sp-panels') : null
  // One after the other in the order of the names, whichever went first: the last put in first.
  for (const n of NAMES.toReversed())
    for (const sel of PANELS[n].parts.toReversed()) {
      const el = $(sel)
      if (at[n] === 'window') place(el, host, NAMES.slice(NAMES.indexOf(n)).flatMap((x) => PANELS[x].parts).map((x) => $(x)).find((x) => x !== el && x.parentElement === host))
      else if (at[n] === 'view') place(el, $('#st-view'), $('#st-canvas').nextElementSibling)
      else place(el, work, n === 'lists' ? $('#st-grip') : sel === '#st-dock' ? $('#st-shape') : null)
      for (const where of ['left', 'right']) el.classList.toggle(`at-${where}`, at[n] === where)
    }
  const as = isUsual({ at })
  document.body.classList.toggle('st-arranged', !as)
  const grid = as ? null : gridOf(Object.fromEntries(NAMES.map((n) => [n, shown[n] ? at[n] : null])))
  const set = (el, k, v) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k))
  set(work, '--ar-columns', grid?.columns)
  set(work, '--ar-rows', grid?.rows)
  set(work, '--st-over', grid && `calc(8px - ${grid.left})`)
  document.body.classList.toggle('st-squeezed', Boolean(grid?.both))
  for (const [n, els] of [...NAMES.map((n) => [n, PANELS[n].parts]), ['view', ['#st-view']], ['grip', ['#st-grip']]]) for (const sel of els) set($(sel), 'grid-area', grid?.areas[n])
  $('#st-grip').classList.toggle('none', at.lists === 'window')
  for (const sel of PANELS.dock.parts) $(sel).classList.toggle('under', Boolean(grid?.areas.dock && !grid.areas.dock.startsWith('1 ')))
  $('#st-usual').hidden = isUsual(arr)
  if (host) said(host, shown)
}

/** The window with nothing to show says why, and not only stands there. */
function said(host, shown) {
  const none = !NAMES.some((n) => arr.at[n] === 'window' && shown[n])
  const p = host.querySelector('.sp-none')
  if (!none) return p?.remove()
  const text = arr.at.tool === 'window' ? t('A tool’s box stands here once one is open.') : t('Accuracy and Shape stand here once one is opened.')
  if (p) p.textContent = text
  else host.append(make('p', { class: 'sp-none', text }))
}

// ---- the window

function openWindow() {
  let at = {}
  try {
    at = JSON.parse(kept('arrange.window')) ?? {}
  } catch {
    /* where the browser puts it */
  }
  const num = (v, or) => Math.round(Number.isFinite(v) ? v : or)
  // The desktop app puts it where it was left itself (desktop/main.cjs), and a browser keeps it on a screen there is.
  const how = `popup,width=${num(at.width, 420)},height=${num(at.height, 860)},left=${num(at.left, screenX + outerWidth - 440)},top=${num(at.top, screenY + 40)}`
  const view = window.open('/studio-panels.html', `studio-panels-${jobId}`, how)
  if (view) other = { view, ready: false }
  else refused = true
}
/** Said by the window's own page once it is there, and again when it is loaded afresh. */
function taken(view) {
  if (leaving || !NAMES.some((n) => arr.at[n] === 'window')) return view.close()
  other = { view, ready: true }
  going = false
  const doc = view.document
  doc.documentElement.lang = document.documentElement.lang
  doc.documentElement.dir = document.documentElement.dir
  named()
  view.scan2cadDo = (what) => (useDoc(doc), window.scan2cadDo(what))
  doc.querySelector('#sp-foot').replaceChildren(make('span', { class: 'dim', text: t('Close this window and its panels go back into Studio’s.') }), make('button', { class: 'ghost', text: t('Usual arrangement'), title: t('Every panel back where it usually stands'), click: asUsual }))
  view.addEventListener('pagehide', () => gone(view))
  docAdded(doc)
  // As the page over Studio's window has it (main.js cover).
  doc.querySelector('#sp-panels').inert = !$('#st-cover').hidden
  lay()
  if (sent) doc.querySelector(`[data-stands="${sent}"]`)?.focus({ preventScroll: true })
  sent = null
}
const named = () => other && (other.view.document.title = [session.name, t('Studio’s panels')].filter(Boolean).join(' · '))

/** Everything of this page's back in it: the panels, and a dialog or a message that stood there. */
function bringHome() {
  if (!other) return
  const { view } = other
  if (view.outerWidth > 0) keepFor('arrange.window', JSON.stringify({ left: view.screenX, top: view.screenY, width: view.innerWidth, height: view.innerHeight }))
  const doc = view.document
  other = null
  going = true
  lay()
  for (const el of doc.querySelectorAll('dialog, #toast, .sr-only')) {
    document.body.append(el)
    if (el.open) el.close()
  }
  docGone(doc)
}
/** Its page went: closed by the person, the panels stay home; only loaded afresh, it says so itself (taken). */
function gone(view) {
  if (other?.view !== view) return
  bringHome()
  if (leaving) return
  const look = (n) => {
    if (leaving || other) return
    if (!view.closed && n < 12) return setTimeout(look, 400, n + 1)
    going = false
    keep(home(arr))
    lay()
  }
  setTimeout(look, 400, 1)
}
function closeWindow() {
  const { view } = other
  bringHome()
  going = false
  view.close()
}

// ---- moved

function menu(name, at) {
  const now = standing()[name]
  const places = name === 'tool' ? ['view', 'left', 'right', 'window'] : ['left', 'right', 'window']
  popMenu(
    at,
    [
      ...places.map((to) => ({ label: t(WORDS[to]), mark: to === now ? '✓' : '', run: () => put(name, to) })),
      { line: true },
      { label: t('Usual arrangement'), title: t('Every panel back where it usually stands'), icon: 'undo', off: isUsual(arr) ? t('Every panel stands where it usually does.') : null, run: asUsual },
    ],
    { label: t(PANELS[name].label), back: () => find(`[data-stands="${name}"]`) },
  )
}
/** The button in a panel's head that says where it stands. */
export const standsButton = (name, cls = '') =>
  make('button', { class: `ghost st-stands${cls ? ` ${cls}` : ''}`, 'data-stands': name, 'aria-haspopup': 'menu', 'aria-label': t('Where this panel stands'), title: t('Where this panel stands: at the left, at the right, or in a window of its own. Its head can be dragged there too'), click: (e) => menu(name, e.currentTarget) }, picture('window', 14))

/** Where the pointer is in this window, wherever the panel being dragged stands. */
function pointIn(e, view) {
  if (view === window) return { x: e.clientX, y: e.clientY }
  // Over its own window it is let go where it is.
  if (e.clientX >= 0 && e.clientY >= 0 && e.clientX <= view.innerWidth && e.clientY <= view.innerHeight) return { x: -Infinity, y: 0 }
  const frame = (outerWidth - innerWidth) / 2
  return { x: e.screenX - screenX - frame, y: e.screenY - screenY - (outerHeight - innerHeight - frame) }
}
/**
 * A panel moved by its head. free(e): what follows the pointer over the view, for the box that is dragged about there as
 * long as no edge of the window takes it; dropped(at): put elsewhere, at the place let go at over the view, or null.
 */
export function dragPanel(head, name, { free = null, dropped = null } = {}) {
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input, select, a')) return
    const doc = head.ownerDocument
    const from = { x: e.clientX, y: e.clientY }
    const floats = free && standing()[name] === 'view' ? free(e) : null
    let zones = null
    let to = null
    head.setPointerCapture(e.pointerId)
    const move = (m) => {
      if (!floats && !zones && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 6) return
      floats?.(m)
      to = placeAt(name, pointIn(m, doc.defaultView), { width: innerWidth, height: innerHeight }, Boolean(floats))
      zones ??= showZones(name, Boolean(floats))
      for (const z of zones.children) z.classList.toggle('on', z.dataset.to === to)
    }
    const end = (m) => {
      head.removeEventListener('pointermove', move)
      for (const what of ['pointerup', 'pointercancel']) head.removeEventListener(what, end)
      doc.removeEventListener('keydown', esc, true)
      zones?.remove()
      if (zones && m?.type === 'pointerup' && to && to !== standing()[name]) {
        put(name, to)
        dropped?.(to === 'view' ? pointIn(m, doc.defaultView) : null)
      }
    }
    const esc = (k) => {
      if (k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      end()
    }
    head.addEventListener('pointermove', move)
    for (const what of ['pointerup', 'pointercancel']) head.addEventListener(what, end)
    doc.addEventListener('keydown', esc, true)
  })
}
/** Shown over the work while a panel is dragged: the places, the one it would take lit. */
function showZones(name, free) {
  const middle = name === 'tool' ? 'view' : 'window'
  const el = make('div', { class: `st-zones${free ? ' free' : ''}`, 'aria-hidden': 'true' }, ...['left', middle, 'right'].map((to) => make('div', { 'data-to': to, text: t(WORDS[to]) })))
  const r = $('#st-work').getBoundingClientRect()
  Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
  // The middle of the tool's box says nothing: that is where it is.
  if (free) el.children[1].remove(), el.insertBefore(make('div', { 'data-to': 'window', text: t(WORDS.window) }), el.lastChild)
  document.body.append(el)
  return el
}

export function initArrange() {
  arr = read(kept('arrange'))
  window.scan2cadPanels = taken
  $('#st-pane-objects').prepend(standsButton('lists'))
  for (const id of ['#st-h-objects', '#st-h-history']) dragPanel($(id), 'lists')
  $('#st-usual').onclick = asUsual
  // A tool's box opened or closed, a panel shown or closed: the room it takes.
  const seen = new MutationObserver(() => isUsual(arr) || lay())
  seen.observe($('#st-toolbox'), { childList: true })
  for (const sel of PANELS.dock.parts) seen.observe($(sel), { attributes: true, attributeFilter: ['hidden'] })
  addEventListener('pagehide', () => {
    const view = other?.view
    if (!view) return
    leaving = true
    bringHome()
    if (!view.closed) view.scan2cadLeft?.()
  })
  // Back by the browser's Back button, to the page as it was left.
  addEventListener('pageshow', (e) => e.persisted && ((leaving = going = false), lay()))
  on('opened', () => {
    named()
    if (refused) notify(t('The browser held back the window your panels stand in.'), { ms: 20000, action: { label: t('Open it'), run: () => ((refused = false), lay()) } })
  })
  if (!isUsual(arr)) lay()
}
