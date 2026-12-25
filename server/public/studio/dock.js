// SPDX-License-Identifier: AGPL-3.0-only
// The accuracy dock (PARITY.md X29): down the right of Studio, how far the scan
// lies from the part, as a figure, a histogram and the scan's own colours. It
// follows what is being done: while a handle is dragged the scan is read again
// at every step against the light ghost (livefield.js, in live.worker.js), and
// when the drag rests against what the engine built. At rest the share is the
// engine's own; the colours and the bars are the app's measure.

import { legendGradient } from '../deviation.js'
import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { fail } from '../ui.js'
import { rmsReach } from '../mesh/signed.js'
import { focusBy } from '../windows.js'
import { barsEl, drawBars } from './bars.js'
import { severalOf } from './context.js'
import { dockHead, dockPanel, onlyDock } from './dockhead.js'
import { againstRow } from './meshform.js'
import { drawPlaces, leavePlaces } from './places.js'
import { nameOf, pickedRegions, regionSoup } from './regions.js'
import { call, on, session } from './session.js'
import { $, keepFor, kept, make } from './shell-ui.js'
import { facesOf, picked, pickedAll, setAccuracy, viewer } from './view.js'

let shownNow = false
/** The tolerance and the range the colours go by, where the person set them for this window: the part's own tolerance stays as it is. */
const own = { T: null, R: null }
let only = false
/** What the worker answered last: { read, within, rms, bars }, whether of a drag, and of what where not of all. */
let told = null
const parts = {}

export const dockShown = () => shownNow
const limits = () => {
  const d = viewer()?.deviation()
  const T = own.T ?? session.T ?? d?.T ?? 0.1
  return { T, R: Math.max(own.R ?? d?.R ?? 5 * T, 1.2 * T) }
}

// ---- the worker

let worker = null
const waiting = new Map()
let count = 0
function ask(what, args, give = []) {
  if (!worker) {
    worker = new Worker(new URL('./live.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, got, error } }) => {
      const w = waiting.get(id)
      waiting.delete(id)
      if (error) w.no(new Error(error))
      else w.yes(got)
    }
  }
  return new Promise((yes, no) => {
    waiting.set(++count, { yes, no })
    worker.postMessage({ id: count, what, args }, give)
  })
}

// ---- what is dragged

/** The tool open with a handle, as handle.js last said it: { open, h }, or null. */
let tool = null
/** What the worker has: which points and readings (shell-stage.js readings), those a drag begins from (null: the part without what is dragged was never seen), and the shape dragged. */
const NOTHING = { no: null, base: null, field: null }
let sent = NOTHING
/** The rounds' edges as straight pieces with their faces, for one list of edges picked: { key, strips: a list, null, or undefined while asked }. */
let edges = { key: null, strips: null }

const same = (rim, at, dir) => rim.every((r) => r.every((p) => Math.abs(p.reduce((s, x, k) => s + (x - at[k]) * dir[k], 0)) < 1e-3))

/** The edges of a round found in the view: the engine's numbers of them, or the places of their middles. */
async function findEdges(key, { body, edges: list, chain }) {
  const mine = (edges = { key, strips: undefined })
  try {
    const numbers = list.some((e) => typeof e === 'number')
    const all = numbers ? ((await call('reverse_body_describe', { body }, { quiet: true })).json?.bodies?.[0]?.edgeList ?? []) : []
    const places = list.map((e) => (typeof e === 'number' ? all.find((x) => x.index === e)?.mid : (e.mid ?? e.through?.at ?? e.near?.at)))
    mine.strips = places.every(Array.isArray) ? (viewer()?.edgeStrips(places, chain !== false) ?? null) : null
  } catch {
    // The engine is at work: asked again with the next step of the drag.
    if (edges === mine) edges = { key: null, strips: null }
    return
  }
  if (edges === mine) soon()
}

/** What the ghost stands for: { key, what: livefield.js fieldOf's, size, op }; null where it cannot be read as it is dragged. */
function shapeOf({ open: { kind, value }, h }) {
  if (kind === 'fillet') {
    if (!(h.value > 0)) return null
    const key = JSON.stringify([value.body, value.edges, value.chain])
    if (edges.key !== key) findEdges(key, value)
    return edges.key === key && edges.strips?.length ? { key: `r${key}`, what: { shape: 'rounds', strips: edges.strips }, size: { radius: h.value }, op: 'replace' } : null
  }
  if (h.slow || !h.rim?.length || !h.whole) return null
  const op = value.op ?? 'new'
  if (kind === 'revolve' && h.turn) {
    const { centre, axis, start } = h.turn
    return { key: `t${JSON.stringify([h.turn, h.rim.length, h.rim[0][0]])}`, what: { shape: 'turned', centre, axis, start, rim: h.rim }, size: { deg: h.deg }, op }
  }
  if (kind !== 'extrude' || h.moves.length !== 2 || value.draftDeg || Math.abs(h.scale) < 0.9999) return null
  const at = h.rim[0][0]
  // Pushed slantwise its outline is another one at each height.
  if (!same(h.rim, at, h.dir)) return null
  const [from, to] = h.moves.map((m) => m(at).reduce((s, x, k) => s + (x - at[k]) * h.dir[k], 0))
  return { key: `p${JSON.stringify([at, h.dir, h.rim.length, h.rim.map((r) => r[1])])}`, what: { shape: 'prism', at, dir: h.dir, rim: h.rim }, size: { from: Math.min(from, to), to: Math.max(from, to) }, op }
}

/** handle.js: the handle as it is laid, the ghost shown or not; null: none. */
export function follow(open, h, ghost) {
  tool = open && h ? { open, h, ghost } : null
  if (shownNow) soon()
}

// ---- brought up to date, one thing at a time, the last asked for

let busy = false
let again = false
async function soon() {
  again = true
  if (busy) return
  busy = true
  try {
    while (again && shownNow) {
      again = false
      await bring()
    }
  } catch (err) {
    console.error(err)
  } finally {
    busy = false
  }
}

async function bring() {
  const v = viewer()
  const scan = v?.readings()
  if (!scan) {
    told = null
    return draw()
  }
  const open = tool?.open
  // The part without what is dragged: before its first preview, and never for a feature opened again.
  const clean = !open || (!open.previewed && !open.running() && !open.given)
  if (sent.no !== scan.no || (clean && sent.base !== scan.no)) {
    sent = { no: scan.no, base: clean ? scan.no : sent.base, field: clean ? null : sent.field }
    await ask('shape', { P: scan.P, d: scan.d, part: v.soup(), begins: clean })
  }
  const { T, R } = limits()
  // The typical distance by the part's own tolerance, whichever is dragged here: one measure, the report's.
  const near = rmsReach(session.T ?? T)
  v.setDeviation({ T, R })
  const shape = tool?.ghost && sent.base !== null && !open.given ? shapeOf(tool) : null
  if (shape) {
    if (sent.field !== shape.key) {
      sent.field = shape.key
      await ask('field', { what: shape.what })
    }
    told = { ...(await ask('step', { size: shape.size, op: shape.op, T, R, near, only })), live: true, of: only ? t('what is dragged') : null }
  } else {
    const what = only ? meant() : null
    told = { ...(await ask('rest', { T, R, near, only: what?.only ?? null })), live: false, waits: Boolean(tool?.ghost), of: what?.name ?? null }
  }
  if (!shownNow) return
  viewer().setReadingColours(told.colours)
  draw()
}

/** Only what I am working on: { name, only: as the worker takes it }; null where nothing says what that is. */
function meant() {
  if (tool && sent.field) return { name: t('what is dragged'), only: { shape: true } }
  const p = picked()
  const regions = pickedRegions()
  if (regions.length) return { name: regions.length > 1 ? tn(regions.length, '{n} region', '{n} regions') : nameOf(regions[0]), only: { soup: regionSoup(regions.map((r) => r.id)) } }
  if (p?.type === 'face') return { name: p.items ? severalOf(p) : t('Face'), only: { faces: pickedAll().map((x) => x.face) } }
  const faces = p?.type === 'feature' ? facesOf(p.id) : []
  return faces.length ? { name: p.name ?? session.state.features.find((f) => f.id === p.id)?.name, only: { faces } } : null
}

// ---- drawn

function draw() {
  if (!shownNow) return
  const { T, R } = limits()
  const d = told
  const fit = session.shape?.fit
  // The part as it stands, whole, at its own tolerance: the engine's figure.
  const engines = d && !d.live && !d.of && fit && Math.abs(T - session.T) < 1e-9
  const share = engines ? fit.withinT : d?.within
  const none = !d?.read && !engines
  parts.share.textContent = none ? '–' : `${num(share, 1)} %`
  parts.within.textContent = none ? t('Not measured') : tu('within ±{T} mm', { T: len(T) })
  const rms = engines && fit.rms !== null ? fit.rms : d?.rms
  const facts = [d?.read && Number.isFinite(rms) ? tu('typically {rms} mm off', { rms: len(rms, 3) }) : '', d?.read ? tn(d.read, '{n} point', '{n} points') : '']
  parts.facts.textContent = facts.filter(Boolean).join(' · ')
  parts.facts.title = tu('Over the points within {mm} mm of the part, as in the report; those further off count in the share alone.', { mm: len(rmsReach(session.T ?? T)) })
  parts.how.textContent = none ? '' : d.live ? t('As you drag, by the app’s own measure') : d.waits ? t('Coloured again when the drag rests') : engines && session.shape.against !== 'opened' ? t('Measured by the engine') : t('By the app’s own measure')
  const focus = parts.against.contains(document.activeElement) ? document.activeElement.id : null
  parts.against.replaceChildren(...[againstRow('st-dock-against')].filter(Boolean))
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true })
  parts.of.textContent = only ? (d?.of ?? t('Pick a face, a feature or a region, or drag a handle')) : t('The whole part')
  if (d) drawBars(parts.bars, d.bars, T, R)
  parts.scale.style.background = legendGradient(T, R)
  for (const [el, at] of [[parts.gripT, 0.5 + T / (2 * R)], [parts.gripR, 1]]) el.style.left = `${100 * at}%`
  parts.gripT.setAttribute('aria-valuenow', String(+T.toFixed(3)))
  parts.gripR.setAttribute('aria-valuenow', String(+R.toFixed(3)))
  const digits = R < 1 ? 2 : 1
  parts.ticks.replaceChildren(...[[-R, 0], [-T, 0.5 - T / (2 * R)], [T, 0.5 + T / (2 * R)], [R, 1]].map(([v, at]) => {
    const s = make('span', { text: `${v > 0 ? '+' : '−'}${len(Math.abs(v), digits)}` })
    s.style.left = `${100 * at}%`
    return s
  }))
  for (const [el, v] of [[parts.T, T], [parts.R, R]]) if (focusBy(el) !== el) el.value = String(+v.toFixed(3))
  const other = session.T && Math.abs(T - session.T) > 1e-9
  parts.back.hidden = !other
  parts.back.textContent = other ? tu('The part’s own: ±{T} mm', { T: len(session.T) }) : ''
  parts.worst.disabled = !session.shape?.solid || session.busy
}

/** A number of the two set: kept to what makes sense beside the other. */
function set(which, v) {
  if (!(v > 0)) return draw()
  const { T, R } = limits()
  if (which === 'T') own.T = Math.max(0.001, v)
  else own.R = Math.max(1.2 * T, v)
  // The colours go on as far past the tolerance as they did.
  if (which === 'T' && own.T * 1.2 > R) own.R = own.T * 2
  soon()
}
const tidy = (v) => +v.toPrecision(2)

/** A mark on the colour bar dragged, or moved by the arrow keys: the tolerance to where the pointer is, the range by how far it goes. */
function grip(which, label) {
  const el = make('span', { class: `dock-grip ${which}`, role: 'slider', tabindex: '0', 'aria-label': label, title: label, 'aria-valuemin': '0' })
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    const from = { x: e.clientX, ...limits() }
    const box = parts.scale.getBoundingClientRect()
    const move = (m) => set(which, tidy(which === 'T' ? Math.min(from.R / 1.2, Math.max(0.005 * from.R, ((m.clientX - box.left) / box.width - 0.5) * 2 * from.R)) : from.R * 2 ** ((m.clientX - from.x) / 60)))
    const end = () => {
      el.removeEventListener('pointermove', move)
      for (const what of ['pointerup', 'pointercancel']) el.removeEventListener(what, end)
    }
    el.addEventListener('pointermove', move)
    for (const what of ['pointerup', 'pointercancel']) el.addEventListener(what, end)
  })
  el.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1.1, ArrowUp: 1.1, ArrowLeft: 1 / 1.1, ArrowDown: 1 / 1.1 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const v = limits()[which]
    set(which, tidy(v * by) === tidy(v) ? v * by : tidy(v * by))
  })
  return el
}

/** The worst places: the engine's review, or, while its mesh is edited and the part measured against the scan as opened, off that scan's own readings. */
async function worst() {
  parts.worst.disabled = true
  parts.places.replaceChildren(make('p', { class: 'dim small', text: t('Looking for the worst places…') }))
  try {
    const { T } = limits()
    const r = session.shape?.against === 'opened' ? { ok: true, json: { tolerance: T, places: await ask('places', { T }) } } : await call('reverse_body_review', { tolerance: T, places: 8, picture: false }, { quiet: true })
    parts.places.replaceChildren()
    if (!r?.ok || !drawPlaces(parts.places, r.json)) parts.places.replaceChildren(make('p', { class: 'dim small', text: r?.ok ? t('No place over tolerance.') : t('The engine could not look for them now.') }))
  } catch (err) {
    parts.places.replaceChildren()
    fail(err)
  } finally {
    draw()
  }
}

function build() {
  const number = (id, label, which) => {
    const input = make('input', { id, 'data-mm': '', type: 'number', min: '0', step: '0.05' })
    input.addEventListener('change', () => (set(which, Number(input.value)), input.blur()))
    parts[which] = input
    return make('label', { class: 'small', for: id }, make('span', { text: label }), make('span', { class: 'dock-num' }, '± ', input, make('span', { class: 'dim', 'data-i18n-skip': '', text: 'mm' })))
  }
  const say = (id, cls, tag = 'p') => (parts[id] = make(tag, { class: cls }))
  parts.bars = barsEl()
  parts.scale = make('div', { class: 'dock-scale' })
  parts.gripT = grip('T', t('The tolerance: drag it'))
  parts.gripR = grip('R', t('Where the colours end: drag it'))
  parts.ticks = make('div', { class: 'dock-ticks' })
  parts.only = make('input', { type: 'checkbox' })
  parts.only.onchange = () => ((only = parts.only.checked), soon())
  parts.back = make('button', { class: 'ghost small', click: () => (Object.assign(own, { T: null, R: null }), soon()) })
  parts.worst = make('button', { class: 'small', text: t('Worst places'), title: t('Lists where the scan lies furthest from the part; click one to see it'), click: worst })
  parts.places = make('div', { class: 'dock-places' })
  $('#st-dock').replaceChildren(
    dockHead('accuracy'),
    make('div', { class: 'dock-figure', role: 'status' }, say('share', 'dock-share', 'strong'), say('within', '', 'span')),
    say('against', '', 'div'),
    say('of', 'small'),
    say('facts', 'dim small'),
    say('how', 'dim small'),
    parts.bars,
    make('div', { class: 'dock-bar', title: t('Above zero the scan stands outside the part, below zero it lies inside it.') }, parts.scale, parts.gripT, parts.gripR, parts.ticks),
    number('st-dock-t', t('Tolerance'), 'T'),
    number('st-dock-r', t('Colours to'), 'R'),
    parts.back,
    make('label', { class: 'dock-only small' }, parts.only, make('span', { text: t('Only what I am working on') })),
    parts.worst,
    parts.places,
  )
}

/** Shown or closed; kept for the next time. */
export function showDock(yes = !shownNow) {
  if (!viewer() || yes === shownNow) return
  if (yes) onlyDock('accuracy')
  shownNow = yes
  keepFor('dock', yes ? '1' : '')
  $('#st-dock').hidden = !yes
  document.body.classList.toggle('st-docked', yes)
  $('#st-dock-open').setAttribute('aria-pressed', String(yes))
  setAccuracy(yes)
  if (yes) {
    if (!parts.share) build()
    draw()
    return soon()
  }
  leavePlaces()
  // Its colours were the dock's: the look of Deviation goes by the part's own tolerance again.
  if (session.T) viewer().setDeviation({ T: session.T, R: viewer().deviation()?.R })
  worker?.terminate()
  worker = null
  waiting.clear()
  sent = NOTHING
  busy = again = false
}

export function initDock() {
  dockPanel({ id: 'accuracy', label: mark('Accuracy'), title: mark('How far the scan lies from the part'), show: showDock })
  $('#st-dock-open').onclick = () => showDock()
  on('shape', () => shownNow && parts.places.replaceChildren())
  // Once the new shape and its readings stand in the view.
  on('laid', () => shownNow && soon())
  on('picked', () => shownNow && only && soon())
  on('busy', () => shownNow && draw())
  if (kept('dock')) on('opened', () => showDock(true))
}
