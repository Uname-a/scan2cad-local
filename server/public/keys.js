// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's keys (ROADMAP C7, PLAN PRO-1): what each does, as Help › Keyboard
// lists them, and which a key pressed is. The 3D view's own are the chosen
// CAD program's (navstyles.js). The desktop app's menu shows the same keys
// and leaves them to the page (desktop/main.cjs).

import { mark } from './i18n.js'

export const SHORTCUTS = [
  [mark('Ctrl + O'), mark('add a scan')],
  [mark('Ctrl + S'), mark("save the part: the file on its Save button")],
  [mark('Ctrl + ,'), mark('the settings')],
  ['/', mark('search the parts')],
  ['↑ ↓', mark('in the list of parts: the part above or below')],
  [mark('Home / End'), mark('in the list of parts: the first or the last')],
  [mark('Delete'), mark('in the list of parts: delete the part, or those picked')],
  ['F1', mark('the guide')],
]

/**
 * What a key pressed asks for, or null: 'open', 'save', 'settings', 'search',
 * 'guide', 'up', 'down', 'first', 'last' or 'delete'. where: typing (in a
 * field: its keys are its own, but for those with Ctrl and F1), list (in the
 * list of parts), dialog (one is open: none of these).
 */
export function shortcutOf({ key = '', ctrlKey = false, metaKey = false, shiftKey = false, altKey = false } = {}, { typing = false, list = false, dialog = false } = {}) {
  if (dialog) return null
  const ctrl = ctrlKey || metaKey
  // Ctrl + Alt is AltGr on many keyboards: a character.
  if (altKey) return null
  if (ctrl) return shiftKey ? null : ({ o: 'open', s: 'save', ',': 'settings' }[key.toLowerCase()] ?? null)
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
