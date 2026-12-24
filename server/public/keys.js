// SPDX-License-Identifier: AGPL-3.0-only
// The app's keys (ROADMAP C7, PLAN PRO-1): what each does, as Help › Keyboard
// lists them, and which a key pressed is. The 3D view's own are the chosen
// CAD program's (navstyles.js). The desktop app's menu shows the same keys
// and leaves them to the page (desktop/main.cjs).

import { mark } from './i18n.js'

export const SHORTCUTS = [
  [mark('Ctrl + O'), mark('add a scan')],
  [mark('Ctrl + S'), mark("save the part: the file on its Save button")],
  [mark('Ctrl + ,'), mark('the settings')],
  [mark('Ctrl + K'), mark('search every command, setting and part')],
  [mark('Ctrl + Z'), mark('take back the last thing done in the open tool, or under Features; else go back to the part as it was before its last change (asked first)')],
  [mark('Ctrl + Y'), mark('put back what was taken back, or go forward to the version gone back from')],
  ['/', mark('search the parts')],
  ['↑ ↓', mark('in the list of parts: the part above or below')],
  [mark('Home / End'), mark('in the list of parts: the first or the last')],
  [mark('Delete'), mark('in the list of parts: delete the part, or those picked')],
  ['F1', mark('the guide')],
]

/** The keys of "Clean the scan" (clean/workspace.js, CLEANUP.md K9, K28): Revo Scan's, where they mean the same. */
export const CLEAN_SHORTCUTS = [
  ['V', mark('turn the view')],
  ['M', mark('select with a rectangle')],
  ['L', mark('select with a polygon (Enter closes it)')],
  ['U', mark('select with a lasso')],
  ['B', mark('select a piece by a click')],
  ['C', mark('clip: select one side of a line')],
  ['I', mark('select an item by a click')],
  ['N', mark('select with a brush')],
  ['S', mark('smooth the mesh with a brush')],
  ['[ ]', mark('a smaller or a larger brush')],
  ['K', mark('the cutting plane')],
  [mark('Ctrl + drag'), mark('turn the view under any tool')],
  [mark('Shift + drag'), mark('move the view under any tool')],
  [mark('Ctrl + Shift or Alt + drag'), mark('take away from the selection')],
  [mark('Delete / Backspace'), mark('delete what is selected')],
  [mark('Esc'), mark('drop a half-drawn shape, then clear the selection')],
  [mark('Ctrl + A'), mark('select everything')],
  [mark('Ctrl + Shift + I'), mark('invert the selection')],
  [mark('Ctrl + Shift + T'), mark('select through, or what is seen only')],
  [mark('Ctrl + Z / Ctrl + Y'), mark('undo or redo a step')],
  [mark('Ctrl + D'), mark('show the whole scan')],
  [mark('Arrows, Page Up / Down'), mark('a scan being moved: along X and Y, up and down (Shift ten times, Alt a tenth); Enter keeps it')],
]

/**
 * What a key pressed asks for, or null: 'open', 'save', 'settings', 'search',
 * 'guide', 'palette', 'undo', 'redo', 'up', 'down', 'first', 'last' or 'delete'.
 * where: typing (in a field: its keys are its own, Ctrl + Z too, but for the
 * others with Ctrl and F1), text (in a field that takes back its own typing:
 * every one typed in but a list to pick from), list (in the list of parts), dialog (one is open:
 * none of these).
 */
export function shortcutOf({ key = '', ctrlKey = false, metaKey = false, shiftKey = false, altKey = false } = {}, { typing = false, text = typing, list = false, dialog = false } = {}) {
  if (dialog) return null
  const ctrl = ctrlKey || metaKey
  // Ctrl + Alt is AltGr on many keyboards: a character.
  if (altKey) return null
  if (ctrl) return shiftKey ? null : ({ o: 'open', s: 'save', ',': 'settings', k: 'palette', z: text ? null : 'undo', y: text ? null : 'redo' }[key.toLowerCase()] ?? null)
  if (key === 'F1') return 'guide'
  if (typing) return null
  // Shift + 7 on some keyboards.
  if (key === '/') return 'search'
  if (!list || shiftKey) return null
  return { ArrowUp: 'up', ArrowDown: 'down', Home: 'first', End: 'last', Delete: 'delete' }[key] ?? null
}

/** The part a step in the list goes to: ids in the list's order, from the one shown. Null where there is none to go to. */
export function stepTo(ids, from, step) {
  if (!ids.length) return null
  const i = ids.indexOf(from)
  if (step === 'first') return ids[0]
  if (step === 'last') return ids.at(-1)
  if (i < 0) return ids[0]
  const to = ids[i + (step === 'down' ? 1 : -1)]
  return to ?? null
}
