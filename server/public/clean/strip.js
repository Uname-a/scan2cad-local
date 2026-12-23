// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The strip of tools at the foot of the cleanup's view (STUDIO.md W7, W8), in Revo Scan's order: what is on it at this
// level and for what the tools act on, the keys said under the view, the brush's size. What a tool does is workspace.js.

import { $ } from '../app/core.js'
import { t } from '../i18n.js'

/** The tools that select points: put aside while the tools act on the mesh. */
export const SELECTS = ['rect', 'polygon', 'lasso', 'piece', 'line', 'brush', 'item']
/** The tools that act on the mesh. */
export const ON_MESH = ['msmooth', 'bridge']
/** Those that take a click, not a drag: the left button held and moved turns the view under them. */
export const CLICKS = new Set(['piece', 'item', 'dot', 'base3', 'bridge', 'axes', 'mark3', 'plane3'])
/** Those painted with, with a size. */
export const BRUSHES = new Set(['brush', 'msmooth'])

/** Whether a button can be pressed at this level: its own .eng or one round it hides it in Simple. */
export const offered = (b) => Boolean(b) && !b.disabled && !b.closest('[hidden]:not(.clean-stage)') && (document.body.dataset.level === 'engineer' || !b.closest('.eng'))
/** The button of a tool that can be pressed now, or null: a key works only where there is one (W14). */
export const toolButton = (name) => [...document.querySelectorAll(`[data-cl-tool="${name}"]`)].find(offered) ?? null

/** The keys of the tool held, for the line under the view. */
export function keysOf(tool, split = false) {
  if (split) return t('Click a point in each view · Drag turns · Shift + drag moves · the wheel zooms')
  if (tool === 'orbit') return t('Drag turns · Shift + drag moves · the wheel zooms · Ctrl + D shows the whole scan')
  if (tool === 'polygon') return t('Click the corners, then Enter · Ctrl + drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
  if (tool === 'line') return t('Drag a line: the side its arrow points to is selected · Ctrl + drag turns · Shift + drag moves · Del deletes · Esc lets go')
  if (tool === 'brush') return t('Drag paints · [ and ] change the size · Ctrl + drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
  if (tool === 'msmooth') return t('Drag smooths the mesh · [ and ] change the size · Ctrl + drag turns · Shift + drag moves')
  if (tool === 'piece' || tool === 'item') return t('Click selects · Drag turns · Shift + drag moves · Ctrl + Shift takes away · Del deletes · Esc lets go')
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

/** A button's own words kept, and others over them while it cannot be used. */
function say(b, why) {
  b._title ??= b.title
  b.title = why || b._title
}

/** The strip as it stands: { tool, target ('points' | 'mesh'), hasMesh, selected (whether anything is), split }. */
export function showStrip({ tool, target, hasMesh, selected, split }) {
  const mesh = target === 'mesh'
  $('#cl-strip').hidden = split
  $('#cl-target').hidden = !hasMesh
  $('#cl-strip-mesh').hidden = !mesh
  for (const b of document.querySelectorAll('[data-cl-target]')) b.setAttribute('aria-pressed', String(b.dataset.clTarget === target))
  const why = mesh ? t('It works on the points: choose Points first. Selecting the mesh’s triangles comes with the next step.') : ''
  for (const b of document.querySelectorAll('#cl-strip [data-cl-tool]')) {
    b.setAttribute('aria-pressed', String(b.dataset.clTool === tool))
    if (!SELECTS.includes(b.dataset.clTool)) continue
    b.disabled = mesh
    say(b, why)
  }
  for (const id of ['#cl-delete', '#cl-invert', '#cl-keep', '#cl-grow', '#cl-shrink']) $(id).disabled = mesh || !selected
  $('#cl-through').disabled = mesh
  for (const id of ['#cl-delete', '#cl-invert', '#cl-through', '#cl-grow', '#cl-shrink', '#cl-plane-select', '#cl-plane-del']) say($(id), why)
  $('#cl-plane-select').disabled = $('#cl-plane-del').disabled = mesh
  $('#cl-size-row').hidden = split || !BRUSHES.has(tool)
  $('#cl-keys').textContent = keysOf(tool, split)
}
