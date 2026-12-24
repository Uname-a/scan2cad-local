// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard's place in Studio's window (STUDIO.md W66). While the part is
// rebuilt the tools wait, and a button that waits lets go of the keyboard; the
// History and Objects are drawn anew after it. Either way the keyboard would be
// nowhere: here it is given back to where it was, unless it has gone elsewhere.

import { on, session } from './session.js'

let held = null

/** The control as it stands now: itself, or the one drawn in its place. */
export function sameNow(el) {
  if (!el || el.isConnected) return el
  const id = el.closest('li[data-id]')?.dataset.id
  if (id) return document.querySelector(`#st-history li[data-id="${id}"] ${el.matches('.st-more') ? '.st-more' : '.st-row'}`)
  return el.dataset.key ? document.querySelector(`[data-key="${CSS.escape(el.dataset.key)}"]`) : null
}

function give() {
  const at = document.activeElement
  if (!held || session.busy || (at && at !== document.body)) return
  let to = sameNow(held)
  held = null
  // Undone to the first step there is no more to undo: the button beside it.
  if (to?.disabled) to = to.closest('[role="group"]')?.querySelector('button:not(:disabled)')
  to?.focus({ preventScroll: true })
}

/** Keep this one for when the tools are free again. */
export const holdFor = (el) => {
  held = el
  setTimeout(give)
}

/** First of the window's listeners, so that it sees the button before it is made to wait. */
export function initKeyPlace() {
  on('busy', () => {
    const at = document.activeElement
    if (session.busy) {
      if (at && at !== document.body) held = at
    } else setTimeout(give)
  })
}
