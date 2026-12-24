// SPDX-License-Identifier: AGPL-3.0-only
// The strip of tools at the foot of the cleanup's view (STUDIO.md W7, W8), in Revo Scan's order: what is on it at this
// level and for what the tools act on, the keys said under the view, the brush's size. What a tool does is workspace.js.

import { $ } from '../app/core.js'
import { t } from '../i18n.js'
import { smoothKeys } from '../mesh/stroke.js'
import { howOf } from '../mesh/viewmouse.js'

/** The tools that select: points, or with the strip turned to the mesh its triangles (STUDIO.md W11). */
export const SELECTS = ['rect', 'polygon', 'lasso', 'piece', 'line', 'brush', 'item', 'alike']
/** Of those, the ones for points alone. */
export const ON_POINTS = ['item', 'alike']
/** The tools that act on the mesh. */
export const ON_MESH = ['msmooth', 'bridge']
/** Those that take a click, not a drag: the left button held and moved turns the view under them. */
export const CLICKS = new Set(['piece', 'item', 'alike', 'dot', 'base3', 'bridge', 'axes', 'mark3', 'plane3', 'measure'])
/** Those painted with, with a size. */
export const BRUSHES = new Set(['brush', 'msmooth'])

/** Whether a button can be pressed at this level: its own .eng or one round it hides it in Simple. */
export const offered = (b) => Boolean(b) && !b.disabled && !b.closest('[hidden]:not(.clean-stage)') && (document.body.dataset.level === 'engineer' || !b.closest('.eng'))
/** The button of a tool that can be pressed now, or null: a key works only where there is one (W14). */
export const toolButton = (name) => [...document.querySelectorAll(`[data-cl-tool="${name}"]`)].find(offered) ?? null

/** The keys of the tool held, for the line under the view. took: how long the last change to the mesh took, ms. */
export function keysOf(tool, split = false, took = 0) {
  if (split) return t('Click a point in each view · Drag turns · Shift + drag moves · the wheel zooms')
  if (tool === 'orbit') return t('Drag turns · Shift + drag moves · the wheel zooms · Ctrl + D shows the whole scan')
  if (tool === 'polygon') return t('Click the corners, then Enter · Ctrl + drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
  if (tool === 'line') return t('Drag a line: the side its arrow points to is selected · Ctrl + drag turns · Shift + drag moves · Del deletes · Esc lets go')
  if (tool === 'brush') return t('Drag paints · [ and ] change the size · Ctrl + drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
  if (tool === 'msmooth') return smoothKeys(took)
  if (tool === 'piece' || tool === 'item' || tool === 'alike') return t('Click selects · Drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
  if (tool === 'measure') return t('Click to measure · Drag turns · Shift + drag moves · Esc takes back the last place')
  if (CLICKS.has(tool)) return t('Click to pick · Drag turns · Shift + drag moves · Esc starts again')
  return t('Drag selects · Ctrl + drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
}

const KEY = 'cleanBrush'
const kept = () => {
  try {
    return Number(localStorage.getItem(KEY))
  } catch {
    return 0
  }
}
/** The brush's half width on the screen, px. */
let size = Math.min(80, Math.max(4, kept() || 14))
export const brushSize = () => size
export function setBrushSize(px) {
  size = Math.round(Math.min(80, Math.max(4, px)))
  $('#cl-brush-size').value = String(size)
  try {
    localStorage.setItem(KEY, String(size))
  } catch {
    /* for this window only */
  }
}
/** A step of [ or ]: a fifth, one px at least. */
export const stepBrush = (up) => setBrushSize(up ? Math.max(size + 1, size * 1.2) : Math.min(size - 1, size / 1.2))

/** A button's own words, or others over them while the tools act on the mesh. */
function say(b, other) {
  b._title ??= b.title
  b.title = other || b._title
}

// ---- Take away (W64)

let away = false
/** Its keys held down, Ctrl + Shift or Alt. */
let keys = false
const sayAway = () => $('#cl-away').setAttribute('aria-pressed', String(away || keys))
/** Whether the switch is on: a shape or a click takes away from the selection, as with its keys held. */
export const takesAway = () => away
function setTakeAway(on) {
  away = on
  sayAway()
}
/** The switch, shown pressed while its keys are held too. */
export function initTakeAway() {
  $('#cl-away').onclick = () => setTakeAway(!away)
  const held = (on) => {
    if (on === keys) return
    keys = on
    sayAway()
  }
  for (const what of ['keydown', 'keyup']) window.addEventListener(what, (e) => held(howOf(e) === 'remove'), true)
  window.addEventListener('blur', () => held(false))
}

/** The strip as it stands: { tool, target ('points' | 'mesh'), hasMesh, selected (whether anything is), split, took (keysOf) }. */
export function showStrip({ tool, target, hasMesh, selected, split, took }) {
  const mesh = target === 'mesh'
  $('#cl-strip').hidden = split
  $('#cl-target').hidden = !hasMesh
  $('#cl-strip-mesh').hidden = !mesh
  for (const b of document.querySelectorAll('[data-cl-target]')) b.setAttribute('aria-pressed', String(b.dataset.clTarget === target))
  for (const b of document.querySelectorAll('#cl-strip [data-cl-tool]')) {
    b.setAttribute('aria-pressed', String(b.dataset.clTool === tool))
    if (ON_POINTS.includes(b.dataset.clTool)) b.hidden = mesh
  }
  const at = document.activeElement
  for (const id of ['#cl-delete', '#cl-invert', '#cl-keep', '#cl-split-off', '#cl-onto', '#cl-grow', '#cl-shrink', '#cl-away']) $(id).disabled = !selected
  // With nothing left to take from, the next shape selects again.
  if (!selected && away) setTakeAway(false)
  // Its work done, the button waits for the next selection: the keyboard goes on from the tool in hand.
  if (at?.disabled && $('#cl-strip').contains(at)) toolButton(tool)?.focus({ preventScroll: true })
  say($('#cl-grow'), mesh ? t('Grow the selection by one ring of triangles') : '')
  say($('#cl-shrink'), mesh ? t('Shrink the selection by one ring of triangles') : '')
  say($('#cl-plane-fit'), mesh ? t('Lay the plane on the triangles selected: select a flat piece of the mesh') : '')
  $('#cl-fill-row').hidden = !mesh
  $('#cl-split-off').hidden = mesh
  $('#cl-onto').hidden = !mesh
  $('#cl-plane-mesh').hidden = !mesh
  $('#cl-size-row').hidden = split || !BRUSHES.has(tool)
  $('#cl-keys').textContent = keysOf(tool, split, took)
  $('#cl-help').dataset.help = `clean-${tool}`
}
