// SPDX-License-Identifier: AGPL-3.0-only
// The keys of Studio's commonest tools, and the tools used last (STUDIO.md
// W63). Nothing here draws or opens: main.js hears the keys, context.js opens
// the tool, toolbox.js notes what was opened, palette.js lists it.
// Which key is whose is toolkeys.js's to say; the person's own come from the
// settings (PARITY.md X42).

import { keepFor, kept } from './shell-ui.js'
import { keysOf, pressOf } from '../toolkeys.js'

export { TOOL_KEYS } from '../toolkeys.js'

let keys = keysOf()
/** The person's keys taken up (settings ui.toolKeys). */
export function setToolKeys(given) {
  keys = keysOf(given)
}
/** Every tool with a key: [its id, the key as it is written]. */
export const toolKeys = () => [...keys]

/** The ribbon tool a key press opens, by its id, or null. */
export function commandOfKey(e) {
  const k = pressOf(e)
  return (k && toolKeys().find(([, key]) => key === k)?.[0]) ?? null
}

/** A tool's key as it is written ("E", "Shift+F"), or ''. */
export const keyOfCommand = (id) => keys.get(id) ?? ''
/** A tool's tooltip with its key after it, as the window's other buttons have theirs. */
export const withKey = (tip, id) => (keyOfCommand(id) ? `${tip} (${keyOfCommand(id)})` : tip)

/** Whether a tool may be opened by a key now: nowhere to write, no pick under way, no sketch open, nothing being built. */
export const toolKeysFree = ({ writing, picking, sketching, busy, ended }) => !writing && !picking && !sketching && !busy && !ended

// ---- the tools used last

const LAST = 5
/** The list with this one first, each once. */
export const usedNow = (list, key) => [key, ...list.filter((k) => k !== key)].slice(0, LAST)

/** The tools opened last, the latest first: "c:" and a ribbon tool's id, or "t:" and an engine tool's name. */
export function lastUsed() {
  try {
    const v = JSON.parse(kept('tools.last') ?? '[]')
    return Array.isArray(v) ? v.filter((k) => /^[ct]:./.test(k)) : []
  } catch {
    return []
  }
}
export const noteUsed = (key) => keepFor('tools.last', JSON.stringify(usedNow(lastUsed(), key)))
