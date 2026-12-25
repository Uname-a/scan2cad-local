// SPDX-License-Identifier: AGPL-3.0-only
// What stands under a field of a tool's box (a reading, an offer, a refusal)
// exchanged for something else. Where the keyboard was in it, it stays there:
// the button pressed is gone, and without this the next Tab would begin at the
// top of the window.

/** Puts kids in el in place of what it held; the focus, had it been inside, to the first button now there, else to el itself. */
export function fill(el, ...kids) {
  const inside = el.contains(document.activeElement)
  el.replaceChildren(...kids)
  if (!inside) return
  const next = el.querySelector('button')
  if (!next) el.tabIndex = -1
  ;(next ?? el).focus()
}
