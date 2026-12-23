// SPDX-License-Identifier: AGPL-3.0-only
// The keys of Studio's commonest tools, and the tools used last (STUDIO.md
// W63). Nothing here draws or opens: main.js hears the keys, context.js opens
// the tool, toolbox.js notes what was opened, palette.js lists it.
//
// Taken before these: S, Ctrl+K (the search), F, F6 (the whole part), 1 2 3
// (the looks), Ctrl+Z, Ctrl+Y, Enter, Esc, Delete, F2 (History), and while the
// sketch editor is open S V L R C A U T F, which are its own.

import { keepFor, kept } from './shell-ui.js'

/** Fusion's letters where this window had not used them; Round goes with Shift, for F alone fits the view. */
export const TOOL_KEYS = [
  { letter: 'e', command: 'extrude' },
  { letter: 'h', command: 'hole' },
  { letter: 'i', command: 'measure' },
  { letter: 'm', command: 'move-face' },
  { letter: 'f', shift: true, command: 'round' },
]

/** The ribbon tool a key press opens, by its id, or null. */
export function commandOfKey({ key, ctrlKey, metaKey, altKey, shiftKey, repeat }) {
  if (ctrlKey || metaKey || altKey || repeat || key?.length !== 1) return null
  const letter = key.toLowerCase()
  return TOOL_KEYS.find((k) => k.letter === letter && Boolean(k.shift) === Boolean(shiftKey))?.command ?? null
}

/** A tool's key as it is written ("E", "Shift+F"), or ''. */
export function keyOfCommand(id) {
  const k = TOOL_KEYS.find((x) => x.command === id)
  return k ? `${k.shift ? 'Shift+' : ''}${k.letter.toUpperCase()}` : ''
}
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
