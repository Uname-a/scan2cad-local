// SPDX-License-Identifier: AGPL-3.0-only
// The left button in Studio's view (PARITY.md X40): a click takes the nearest
// thing of the kinds the small bar lets through; Shift + drag draws a window,
// to the right for what lies in it, to the left for what it touches too; a
// second click in the same place, or the button held, lists what lies under the
// pointer to choose from. With Ctrl or Shift a click adds. What is taken is
// view.js's; the bar's kinds are takes.js's.

import { fail, notify } from '../ui.js'
import { t } from '../i18n.js'
import { featureOf } from './history.js'
import { kindOf, regionOf } from './regions.js'
import { on, session } from './session.js'
import { $, faceWord, make, picture, popMenu, shapeIcon, shapeWord } from './shell-ui.js'
import { click, lightUp, lying, picked, picking, pickingSeveral, take, takeWindow, takes, viewer, widen } from './view.js'
import { windowOf } from './windowmaths.js'

/** The button held still for so long lists what lies there. */
const HOLD_MS = 550
/** Pressed and let go within so many px is a click. */
const STILL = 4
/** What lies under the pointer, so many at most: more is a part looked at along its length. */
const MOST = 16

// ---- the bar

function draw() {
  const bar = $('#st-takes')
  const had = bar.contains(document.activeElement) ? document.activeElement.dataset.take : null
  bar.replaceChildren(
    ...takes.rows().map((k, i) =>
      make('button', { class: 'ghost', 'data-take': k.id, 'aria-pressed': String(k.on), disabled: k.off, 'aria-label': t(k.label), title: `${t(k.label)} (Alt+${i + 1})\n${t('Shift + click: these alone')}`, click: (e) => (e.shiftKey ? takes.only(k.id) : takes.toggle(k.id)) }, picture(k.icon, 16)),
    ),
    ...(takes.changed() ? [make('button', { class: 'ghost small', 'data-take': 'usual', text: t('As usual'), title: t('A click takes what it usually does'), click: () => takes.usual() })] : []),
  )
  if (had) (bar.querySelector(`[data-take="${had}"]:not(:disabled)`) ?? bar.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true })
}
/** Alt and a number: that kind let through, or no more. True where there is one. */
export function takeKey(e) {
  const i = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey ? Number(/^Digit([1-8])$/.exec(e.code)?.[1]) - 1 : NaN
  const kind = takes.rows()[i]
  if (!kind) return false
  takes.toggle(kind.id)
  return true
}

// ---- what lies under the pointer

/** One of them in words, with its picture. */
function said({ type, value }) {
  const line = (...x) => x.filter(Boolean).join(' · ')
  if (type === 'face') return { icon: 'faces', label: line(t('Face'), faceWord(value.kind), value.by && featureOf(value.by)?.name) }
  if (type === 'edge') {
    const names = (value.faces ?? []).map((i) => faceWord(viewer().faces()[i]?.kind))
    if (value.open !== undefined) return { icon: 'edge', label: t('Open edge of {name}', { name: session.state?.bodies.find((x) => x.id === value.open)?.name ?? t('a surface') }) }
    return { icon: 'edge', label: line(t('Edge'), names.length === 2 ? t('between {a} and {b}', { a: names[0], b: names[1] }) : '') }
  }
  if (type === 'region') return { icon: 'region', label: line(value.name, kindOf(regionOf(value.region ?? value.id) ?? value)) }
  if (type === 'element') return { icon: shapeIcon(value.kind), label: line(value.name, shapeWord(value.kind)) }
  return { icon: type, label: value.name }
}
/** The list of what lies there; false where there are not two things to choose from. */
function list(e) {
  const there = lying(e).slice(0, MOST)
  if (there.length < 2) return false
  popMenu({ x: e.clientX, y: e.clientY }, there.map((got) => ({ ...said(got), upon: () => lightUp(got), run: () => take(got) })), { label: t('What lies here'), over: $('#st-canvas'), closed: () => lightUp(null) })
  return true
}

// ---- the button

/** Where the last click was and the view as it was then: a second one there lists what lies under it. */
let last = null
const looks = () => viewer().camera.matrixWorld.elements.join()

/** Bound to the view's canvas. */
export function initPickBar() {
  draw()
  on('takes', draw)
  for (const [id, how] of [['#st-hint-chain', 'chain'], ['#st-hint-loop', 'loop'], ['#st-hint-feature', 'feature']]) $(id).onclick = () => widen(how)
  // The buttons for what is picked stand over the line at the foot of the view, however many rows that takes.
  const low = $('.st-low')
  new ResizeObserver(() => $('#st-view').style.setProperty('--st-low', `${low.offsetHeight}px`)).observe(low)
  if (!viewer()) return
  const { canvas } = viewer()
  const frame = make('div', { class: 'st-window', hidden: true })
  $('#st-view').append(frame)
  let down = null
  const place = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const over = () => {
    clearTimeout(down?.hold)
    down = null
    frame.hidden = true
  }
  canvas.addEventListener('pointerdown', (e) => {
    over()
    if (e.button !== 0 || !e.isPrimary) return
    const mouse = e.pointerType !== 'touch'
    down = { at: place(e), from: e, moved: false, window: mouse && e.shiftKey && (!picking() || pickingSeveral()) }
    if (down.window) canvas.setPointerCapture(e.pointerId)
    else if (mouse) down.hold = setTimeout(() => down && !down.moved && list(down.from) && over(), HOLD_MS)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!down) return
    const to = place(e)
    if (!down.moved && Math.hypot(to[0] - down.at[0], to[1] - down.at[1]) <= STILL) return
    down.moved = true
    clearTimeout(down.hold)
    if (!down.window) return
    const w = windowOf(down.at, to)
    Object.assign(frame.style, { left: `${w.x0}px`, top: `${w.y0}px`, width: `${w.x1 - w.x0}px`, height: `${w.y1 - w.y0}px` })
    frame.classList.toggle('touch', w.touch)
    frame.hidden = false
  })
  canvas.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || !down) return
    const { at, moved, window: drawn } = down
    over()
    if (moved) {
      last = null
      if (!drawn) return
      takeWindow(windowOf(at, place(e)), e.ctrlKey || e.metaKey)
        .then((n) => n || notify(t('The window takes nothing: nothing of the kinds let through lies in it.')))
        .catch(fail)
      return
    }
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey
    const again = plain && !picking() && picked() && last && Math.hypot(at[0] - last.at[0], at[1] - last.at[1]) <= STILL && last.looks === looks() && last.seq === session.state?.seq
    if (again && list(e)) return
    const asked = picking()
    click(e)
    last = asked ? null : { at, looks: looks(), seq: session.state?.seq }
  })
  canvas.addEventListener('pointercancel', over)
  // Esc lets go of a window half drawn, before the page's own keys hear of it.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !down?.window || !down.moved) return
    over()
    e.preventDefault()
    e.stopPropagation()
  }, true)
}
