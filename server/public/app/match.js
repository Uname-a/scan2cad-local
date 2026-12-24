// SPDX-License-Identifier: AGPL-3.0-only
// Words typed, found in a list of names (STUDIO.md W32, W33): the search of
// commands (palette.js) and Settings' "Find a setting" (settings.js) look the
// same way. Every word typed must be there; nothing is guessed at. No page is
// needed here, so the tests read it as it is.

/** As compared: small letters, accents off, so "geometrie" finds "Géométrie". */
const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Where a word stands in a text: 0 at its start, 1 at the start of a word in it, 2 inside one; null where it is not. */
function placeOf(word, text) {
  if (text.startsWith(word)) return 0
  let inside = false
  for (let i = text.indexOf(word); i > 0; i = text.indexOf(word, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(text[i - 1])) return 1
    inside = true
  }
  return inside ? 2 : null
}

/**
 * How well a name answers what was typed: lower is better, null where a word of it is nowhere. more: what else may be
 * searched, where it belongs or its file's name, worse than any place in the name itself.
 */
export function score(query, name, more = '') {
  const [a, b] = [plain(name), plain(more)]
  let sum = 0
  for (const word of plain(query).split(/\s+/).filter(Boolean)) {
    const at = placeOf(word, a)
    const beside = at === null ? placeOf(word, b) : null
    if (at === null && beside === null) return null
    sum += at ?? 3 + beside
  }
  return sum
}

/** Found by its own search (found) and not by its name: after those whose name or place has the words. */
const FOUND_ELSEWHERE = 100

/** The entries { name, more, off, found } that answer it (found: a search of its own, told what was typed), best first and in their own order where alike; those that cannot be used now (off) after the rest. */
export function matching(query, entries) {
  return entries
    .map((entry, i) => ({ entry, i, s: score(query, entry.name, entry.more) ?? (entry.found?.(query) ? FOUND_ELSEWHERE : null) }))
    .filter((x) => x.s !== null)
    .sort((x, y) => Number(Boolean(x.entry.off)) - Number(Boolean(y.entry.off)) || x.s - y.s || x.i - y.i)
    .map((x) => x.entry)
}
