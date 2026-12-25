// SPDX-License-Identifier: AGPL-3.0-only
// Studio's view in two halves (PARITY.md X41) that turn as one. The right one
// is the picture wear.js copies there. What a hand does on it is handed to the
// left one's canvas at the same place in it, so every tool, pick and way of
// moving works in both; which half was pressed last is the one that Objects,
// the looks and the picks go by.

import { t } from '../i18n.js'
import { copyOf, splitOf } from './wearing.js'
import { emit } from './session.js'
import { hasTriangles } from './scan.js'
import { $, make } from './shell-ui.js'
import { setViews, viewer, viewsNow } from './view.js'

let half = null
let picture = null
/** The press under way began on the right one: what is captured then is captured there. */
let mine = false
export const isTwo = () => viewsNow().list.length > 1

const EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel', 'mousedown', 'mouseup', 'mousemove']
const FIELDS = ['bubbles', 'cancelable', 'composed', 'view', 'detail', 'screenX', 'screenY', 'clientY', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'button', 'buttons', 'relatedTarget', 'pointerId', 'width', 'height', 'pressure', 'tiltX', 'tiltY', 'pointerType', 'isPrimary', 'movementX', 'movementY', 'deltaX', 'deltaY', 'deltaZ', 'deltaMode']

/** An event of the right half, given to the left one's canvas where it would be there. real: where it was on the page. */
function handOn(e) {
  if (e.target !== picture) return
  e.stopImmediatePropagation()
  if (e.type === 'pointerdown') {
    mine = true
    choose(1)
  }
  // Not yet the one chosen: nothing is lit up under a hand that only passes.
  if (e.type === 'pointermove' && !e.buttons && viewsNow().chosen !== 1) return
  const { canvas } = viewer()
  const over = picture.getBoundingClientRect().left - canvas.getBoundingClientRect().left
  const copy = new e.constructor(e.type, { ...Object.fromEntries(FIELDS.flatMap((k) => (e[k] === undefined ? [] : [[k, e[k]]]))), clientX: e.clientX - over })
  copy.real = { clientX: e.clientX, clientY: e.clientY }
  if (!canvas.dispatchEvent(copy) && e.cancelable) e.preventDefault()
  if (e.type === 'pointerup' || e.type === 'pointercancel') mine = false
}

/** The half that Objects, the looks and the picks go by: 0 the left, 1 the right. */
export function choose(i) {
  const { list, chosen } = viewsNow()
  if (i === chosen || !list[i]) return
  setViews(list, i)
  sync()
}
function sync() {
  const { chosen } = viewsNow()
  const two = isTwo()
  half.hidden = !two
  $('#st-view').classList.toggle('two', two)
  $('#st-canvas').classList.toggle('chosen', two && chosen === 0)
  half.classList.toggle('chosen', two && chosen === 1)
  $('#st-two').setAttribute('aria-pressed', String(two))
  $('#st-which').textContent = two ? (chosen ? t('right view') : t('left view')) : ''
  viewer().setSecond(two ? picture : null)
  emit('views')
}
/** Two views, or one: the one chosen stays. */
export function setTwo(yes) {
  if (!viewer() || yes === isTwo()) return
  const { list, chosen } = viewsNow()
  yes ? setViews(splitOf(copyOf(list[0]), { mesh: hasTriangles() }), 1) : setViews([list[chosen]], 0)
  sync()
}
/** Views put in the place of those there (looks.js). */
export function putViews(list, chosen) {
  setViews(list, chosen)
  sync()
}

export function initTwo() {
  const stage = viewer()
  if (!stage) return void ($('#st-two').hidden = true)
  picture = make('canvas', { 'aria-hidden': 'true' })
  half = make('div', { class: 'st-canvas st-half', hidden: true }, picture)
  $('#st-canvas').after(half)
  for (const what of EVENTS) addEventListener(what, handOn, { capture: true, passive: false })
  $('#st-canvas').addEventListener('pointerdown', (e) => {
    if (e.real) return
    mine = false
    choose(0)
  }, true)
  for (const el of [stage.canvas, $('#st-canvas'), $('#st-view')]) {
    const [set, release, has] = ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'].map((k) => el[k].bind(el))
    el.setPointerCapture = (id) => (mine ? picture.setPointerCapture(id) : set(id))
    el.hasPointerCapture = (id) => picture.hasPointerCapture(id) || has(id)
    el.releasePointerCapture = (id) => (picture.hasPointerCapture(id) ? picture.releasePointerCapture(id) : has(id) && release(id))
  }
  // What a tool draws over the view (the curves of a network, a lasso) is over both halves.
  const sheet = make('canvas', { class: 'st-over', 'aria-hidden': 'true' })
  half.append(sheet)
  const copySheets = () => {
    requestAnimationFrame(copySheets)
    if (!isTwo()) return
    const own = [...document.querySelectorAll('#st-canvas canvas, #st-view > canvas')].filter((c) => c !== stage.canvas && c.width && !c.hidden)
    if (!own.length && !sheet.width) return
    sheet.width = own.length ? stage.canvas.clientWidth : 0
    sheet.height = stage.canvas.clientHeight
    const pen = sheet.getContext('2d')
    for (const c of own) pen.drawImage(c, 0, 0, sheet.width, sheet.height)
  }
  copySheets()
  $('#st-two').onclick = () => setTwo(!isTwo())
}
