// SPDX-License-Identifier: AGPL-3.0-only
// The keys that open Studio's tools (STUDIO.md W63), and those the person gave
// them (PARITY.md X42), kept in the settings as ui.toolKeys: { a tool's id: its
// key as it is written, "E" or "Shift+F", or '' where its own was taken off }.
// Only what differs from the app's own is kept. Pure: the server checks what is
// kept with it (src/settings.js), and both windows read it (app/studiokeys.js,
// studio/keys.js).
//
// Taken before these: S, Ctrl+K (the search), F, F6 (the whole part), 1 2 3
// (the looks), Ctrl+Z, Ctrl+Y, Enter, Esc, Delete, F2 (History), and while the
// sketch editor is open S V L R C A U T F, which are its own.

/** Fusion's letters where this window had not used them; Round goes with Shift, for F alone fits the view. */
export const TOOL_KEYS = [
  { letter: 'e', command: 'extrude' },
  { letter: 'h', command: 'hole' },
  { letter: 'i', command: 'measure' },
  { letter: 'm', command: 'move-face' },
  { letter: 'f', shift: true, command: 'round' },
]
const written = (k) => `${k.shift ? 'Shift+' : ''}${k.letter.toUpperCase()}`
const OWN = new Map(TOOL_KEYS.map((k) => [k.command, written(k)]))
/** The keys the window itself has. */
export const WINDOW_KEYS = new Set(['S', 'F'])

/** The key a press is, as it is written, or null where it is none a tool can have: a letter, alone or with Shift. */
export function pressOf({ key, ctrlKey, metaKey, altKey, shiftKey, repeat } = {}) {
  if (ctrlKey || metaKey || altKey || repeat || !/^\p{L}$/u.test(key ?? '')) return null
  const k = `${shiftKey ? 'Shift+' : ''}${key.toUpperCase()}`
  // A letter whose capital is two (ß) has none that could be told again.
  return /^(Shift\+)?\p{L}$/u.test(k) ? k : null
}

/** What is kept, as it should be: ids to keys, no key twice, none of the window's, none that is the app's own anyway. */
export function keptToolKeys(given) {
  const out = {}
  if (!given || typeof given !== 'object' || Array.isArray(given)) return out
  const seen = new Set()
  for (const [id, key] of Object.entries(given)) {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || typeof key !== 'string' || (OWN.get(id) ?? '') === key) continue
    if (key && (WINDOW_KEYS.has(key) || seen.has(key) || !/^(Shift\+)?\p{Lu}$|^(Shift\+)?\p{Lo}$/u.test(key))) continue
    seen.add(key)
    out[id] = key
  }
  return out
}

/** Every tool that has a key: a Map of its id to the key, the app's own with the person's over them. One the person gave another tool is that tool's. */
export function keysOf(kept) {
  const mine = keptToolKeys(kept)
  const given = new Set(Object.values(mine).filter(Boolean))
  const all = new Map([...OWN].filter(([id, k]) => !(id in mine) && !given.has(k)))
  for (const [id, k] of Object.entries(mine)) if (k) all.set(id, k)
  return all
}

/** The kept keys with one tool's changed: key as pressOf writes it, '' for none. { kept, from: the tool that had it, or null }. */
export function withToolKey(kept, id, key) {
  const from = key ? ([...keysOf(kept)].find(([other, k]) => k === key && other !== id)?.[0] ?? null) : null
  const next = { ...keptToolKeys(kept) }
  if (from) next[from] = ''
  delete next[id]
  if ((OWN.get(id) ?? '') !== key) next[id] = key
  return { kept: next, from }
}
/** As the settings are sent: they are laid over those kept, so one that is the app's own again is said too. */
export const sentToolKeys = (next, before) => ({ ...Object.fromEntries(Object.keys(before ?? {}).map((id) => [id, OWN.get(id) ?? ''])), ...next })
