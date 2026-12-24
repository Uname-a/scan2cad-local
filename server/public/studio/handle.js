// SPDX-License-Identifier: AGPL-3.0-only
// The handle in the view for the open tool's main number (STUDIO.md W62): an
// arrow on an extrude's end or along a coil, a dot on a revolve's turn or where
// a round begins.
// Dragged, the box shows the number; typed, the handle follows. toolbox.js says
// what is open (showHandle) and is asked for the preview.
//
// The engine's preview takes about a second (it builds, exports and measures
// the part), so while the handle moves, and for as long as the number is not
// what is built, the shape is shown as a light ghost; the engine is asked when
// the drag rests or is let go.
//
// Drawn over the view and not in it: it has the same size however near, takes
// the mouse before the view does, and the keyboard reaches it as a slider.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { dragStep } from '../lengthfield.js'
import { inches, lenText } from '../lengths.js'
import { follow as tellDock } from './dock.js'
import { alongLine, angleAt, ghostOf, handleOf, hasHandle, numberFor, stepAt, turned } from './handlemath.js'
import { featureFull, session } from './session.js'
import { $ } from './shell-ui.js'
import { viewer } from './view.js'

/** A drag held still for so long is taken as its number: the engine builds it. */
const REST_MS = 350

/** What toolbox.js last said: { kind, value, given, built, previewed, edge, running(), set, preview, takeBack, ok }, or null. */
let open = null
/** The handle as it stands (handlemath.js handleOf), or null. */
let now = null
/** A drag under way: { was (the number before), previewed (whether a preview stood before), from: the pointer's reach less the handle's, start: [x, y], h }. */
let drag = null
/** The number was dragged and the engine has not been asked for it yet. */
let want = false
/** A drag was taken back that had begun the first preview: it goes again, once the engine has built it. */
let undo = false
let rest = 0
let parts = null

const svg = (tag, props = {}, ...inside) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v)
  el.append(...inside)
  return el
}

function make() {
  const line = svg('path', { class: 'hd-line' })
  const head = svg('path', { class: 'hd-head' })
  const said = svg('text', { class: 'hd-said', 'aria-hidden': 'true' })
  const title = svg('title')
  const grip = svg('g', { class: 'hd-grip', role: 'slider', tabindex: '0' }, title, svg('circle', { class: 'hd-hit', r: 16 }), head)
  const root = svg('svg', { id: 'st-handle', class: 'st-handle' }, line, grip, said)
  $('#st-canvas').after(root)
  grip.addEventListener('pointerdown', press)
  grip.addEventListener('pointermove', move)
  grip.addEventListener('pointerup', release)
  grip.addEventListener('pointercancel', () => drag && giveUp())
  grip.addEventListener('keydown', key)
  viewer().whenDrawn(place)
  return { root, line, head, said, title, grip }
}

const SAYS = { distance: () => t('Distance'), angle: () => t('Angle'), radius: () => t('Radius'), offset: () => t('Offset from the plane'), length: () => t('Length') }
const TIPS = {
  distance: () => t('Drag to set the distance. Hold Alt for fine steps.'),
  angle: () => t('Drag to set the angle. Hold Alt for fine steps.'),
  radius: () => t('Drag to set the radius. Hold Alt for fine steps.'),
  offset: () => t('Drag to set the offset from the plane it goes up to. Hold Alt for fine steps.'),
  length: () => t('Drag to set the length: the number of turns changes, the pitch stays. Hold Alt for fine steps. Preview builds it.'),
}
/** With no more places than it has, two at most. */
const short = (v) => num(v, [0, 1].find((d) => Math.abs(v - +v.toFixed(d)) < 0.005) ?? 2)
/** The number dragged: the field's own, or what stands for it (a coil's length). */
const numberOf = (h) => h.shown ?? h.value
const lengthOf = (h) => (inches() ? lenText(numberOf(h) ?? 0, 2) : `${short(numberOf(h) ?? 0)} mm`)
const written = (h) => (h.shape === 'turn' ? `${short(h.deg)}°` : h.turns !== undefined ? tn(h.turns, '{length}, {n} turn', '{length}, {n} turns', { length: lengthOf(h), n: short(h.turns) }) : lengthOf(h))
/** The step a drag goes by where the handle stands, mm. */
const stepNow = (fine) => dragStep(fine ? 0.01 : stepAt(perPixel(placeOf(now)) * Math.abs(now.scale)))

// ---- what is open

// The sketch a feature stands on, read whole once a state.
let sketch = { key: null, whole: null }
/** The sketch of what the form holds, or null; read again when the part changed, the last one meanwhile. */
function sketchOf(value) {
  const f = session.state?.features.find((x) => x.kind === 'sketch' && (x.id === value.sketchId || x.name === value.sketchId))
  if (!f || value.face) return null
  const key = `${f.id}/${session.state.seq}`
  if (sketch.key !== key) {
    const mine = (sketch = { key, id: f.id, whole: sketch.id === f.id ? sketch.whole : null })
    featureFull(f.id)
      .then((whole) => {
        mine.whole = whole
        if (sketch === mine) lay()
      })
      .catch(() => {})
  }
  return sketch.whole
}

/** The tool open now, whenever something of it changed; null: none, or none with a handle. */
export function showHandle(what) {
  open = what && hasHandle(what.kind) && viewer() ? what : null
  if (!open) {
    clearTimeout(rest)
    want = undo = false
    drag = null
  }
  lay()
  if ((want || undo) && !drag) ask()
}

function lay() {
  now = open ? handleOf(open.kind, { ...open, sketch: open.kind === 'fillet' ? null : sketchOf(open.value), elements: session.state?.elements }) : null
  if (!now && !parts) return
  parts ??= make()
  // What is built is seen itself.
  const built = now && open.built && JSON.stringify(open.built) === JSON.stringify(open.value)
  viewer().setGhost(now?.whole && !built ? ghostOf(now) : null)
  tellDock(open, now, Boolean(now?.whole && !built))
  place()
  if (!now) return
  const { grip, title } = parts
  title.textContent = TIPS[now.what]()
  const said = { 'aria-label': SAYS[now.what](), 'aria-valuenow': now.shape === 'turn' ? now.deg : (numberOf(now) ?? 0), 'aria-valuetext': written(now), ...(now.most && !now.asks ? { 'aria-valuemax': now.most } : {}), ...(now.over === undefined ? {} : { 'aria-valuemin': now.over }) }
  for (const k of ['aria-valuemin', 'aria-valuemax']) grip.removeAttribute(k)
  for (const [k, v] of Object.entries(said)) grip.setAttribute(k, v)
}

// ---- where it lies on the page

const add = (p, d, k) => p.map((x, i) => x + d[i] * k)
const placeOf = (h) => (h.shape === 'turn' ? turned(h.turn.start, h.turn, h.deg) : add(h.at, h.dir, h.along))
/** Millimetres to a pixel at a place, across the way one looks. */
function perPixel(p) {
  const [x, y] = viewer().onPage(p)
  const most = Math.max(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((d) => {
    const q = viewer().onPage(add(p, d, 1))
    return Math.hypot(q[0] - x, q[1] - y)
  }))
  return 1 / Math.max(most, 1e-6)
}

/** Laid over the view as the camera has it now. */
function place() {
  if (!parts) return
  parts.root.style.display = now ? '' : 'none'
  if (!now) return
  const r = parts.root.getBoundingClientRect()
  const on = (p) => viewer().onPage(p).map((x, i) => x - (i ? r.top : r.left))
  const end = placeOf(now)
  const [x, y] = on(end)
  const path = (pts) => `M${pts.map((p) => on(p).map((v) => v.toFixed(1)).join(' ')).join('L')}`
  if (now.shape === 'turn') {
    const n = Math.max(2, Math.ceil(now.deg / 5))
    parts.line.setAttribute('d', path(Array.from({ length: n + 1 }, (_, i) => turned(now.turn.start, now.turn, (now.deg * i) / n))))
  } else parts.line.setAttribute('d', path([add(now.at, now.dir, now.base), end]))
  // The arrow points the way the end lies from its start; seen end on, a dot.
  const by = now.along < now.base ? -1 : 1
  const tip = now.shape === 'arrow' ? on(add(end, now.dir, by * 20 * perPixel(end))) : [x, y]
  const long = Math.hypot(tip[0] - x, tip[1] - y)
  const arrow = long > 6
  parts.head.setAttribute('d', arrow ? 'M0 -3.5H12V-9L26 0L12 9V3.5H0Z' : 'M-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0')
  parts.grip.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${arrow ? ((Math.atan2(tip[1] - y, tip[0] - x) * 180) / Math.PI).toFixed(1) : 0})`)
  parts.grip.querySelector('.hd-hit').setAttribute('cx', arrow ? 13 : 0)
  parts.said.textContent = written(now)
  // Beside the head, on the side it does not point to.
  const left = arrow && tip[0] < x - 4
  parts.said.setAttribute('text-anchor', left ? 'end' : 'start')
  parts.said.setAttribute('x', (x + (arrow ? ((tip[0] - x) / long) * 32 : 0) + (left ? -6 : 12)).toFixed(1))
  parts.said.setAttribute('y', (y + (arrow ? ((tip[1] - y) / long) * 32 : 0) + 4).toFixed(1))
}

// ---- dragged

/** Where the pointer is on the handle's own scale: mm along its line, or degrees. */
function reachOf(h, e, was) {
  const v = viewer()
  if (h.shape === 'turn') return angleAt(h.turn, was, [e.clientX, e.clientY], v.onPage)
  const at = placeOf(h)
  const mm = perPixel(at)
  const [a, b] = [v.onPage(at), v.onPage(add(at, h.dir, 1))]
  // Looked at along the line, up is on.
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) * mm < 0.15) return h.along + (drag.start[1] - e.clientY) * mm
  return alongLine(v.rayAt(e), h.at, h.dir) ?? was
}

function press(e) {
  if (e.button !== 0 || !now) return
  e.preventDefault()
  e.stopPropagation()
  // Its ring is for who came to it with the keys.
  parts.root.classList.add('by-mouse')
  parts.grip.focus({ preventScroll: true })
  parts.grip.setPointerCapture(e.pointerId)
  drag = { h: now, was: now.value, previewed: open.previewed && !undo, start: [e.clientX, e.clientY], at: now.shape === 'turn' ? now.deg : now.along, by: 0, moved: false }
  drag.by = now.shape === 'turn' ? 0 : reachOf(now, e, drag.at) - now.along
}

let next = null
function move(e) {
  if (!drag) return
  if (!drag.moved && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) < 3) return
  drag.moved = true
  parts.root.classList.add('dragging')
  if (!next)
    requestAnimationFrame(() => {
      const last = next
      next = null
      if (drag && last && open && now) follow(last)
    })
  next = e
}
function follow(e) {
  drag.at = reachOf(drag.h, e, drag.at)
  const step = drag.h.shape === 'turn' ? (e.altKey ? 0.1 : 1) : stepNow(e.altKey)
  put(numberFor(drag.h, drag.at - drag.by, step))
}
/** The number in the box, and the engine asked once it rests. */
function put(v) {
  if (v === now?.value) return
  undo = false
  clearTimeout(rest)
  // A coil takes the engine a minute: its ghost shows it, and Preview builds it.
  want = !now.slow
  if (want) rest = setTimeout(ask, REST_MS)
  open.set(now.path, v)
}

function ask() {
  clearTimeout(rest)
  // Asked again when what is being built is done.
  if (!(want || undo) || !open || open.running() || session.busy) return
  if (undo) {
    undo = false
    if (open.previewed) open.takeBack()
    return
  }
  want = false
  if (now?.whole) open.preview()
}

function release(e) {
  if (!drag) return
  if (next && open && now) follow(e)
  next = null
  drag = null
  parts.root.classList.remove('dragging')
  ask()
}
/** The drag taken back: the box as it was before it. */
function giveUp() {
  const { was, h, previewed } = drag
  drag = null
  next = null
  parts.root.classList.remove('dragging')
  clearTimeout(rest)
  if (!open) return
  // What the drag had built by the way is built again as it was, or goes where nothing was.
  want = !h.slow && previewed && (now?.value !== was || open.running() || want)
  undo = !h.slow && !previewed && (open.previewed || open.running())
  if (now?.value !== was) open.set(h.path, was)
  ask()
}

function key(e) {
  parts.root.classList.remove('by-mouse')
  if (e.key === 'Escape' && drag) giveUp()
  else if (e.key === 'Enter' && !drag && !e.repeat) open?.ok()
  else {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key]
    if (!by || drag || !now || e.ctrlKey || e.metaKey) return
    const turn = now.shape === 'turn'
    const step = turn ? (e.altKey ? 0.1 : 1) : stepNow(e.altKey)
    put(numberFor({ ...now, scale: 1 }, (turn ? now.deg : (numberOf(now) ?? now.along * now.scale)) + by * step, step))
  }
  e.preventDefault()
  e.stopPropagation()
}
