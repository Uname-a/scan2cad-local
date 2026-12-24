// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard among the tools of both windows (STUDIO.md W66): the arrow keys
// go from button to button in a toolbar and in Studio's ribbon, Home and End to
// its first and last. Tab still stops at each, so a row drawn anew needs
// nothing kept. A button the mouse pressed last leaves the arrows to the page
// (they turn the view, or move a scan): only who came by the keyboard has them.

const ROWS = '[role="toolbar"], #st-tools'
/** What has the arrow keys for itself. */
const OWN = 'input:not([type="checkbox"]), select, textarea, [role="menu"], [role="listbox"], [role="tablist"], [role="slider"], .menu-list'

/** Where a key goes among n in a row, from i; null for a key that is none of these. */
export function stepTo(key, i, n) {
  if (!n) return null
  if (key === 'Home') return 0
  if (key === 'End') return n - 1
  const by = { ArrowRight: 1, ArrowLeft: -1 }[key]
  return by ? (i + by + n) % n : null
}

let clicked = null
document.addEventListener('pointerdown', (e) => (clicked = e.target.closest?.('button, a, summary, input') ?? null), true)
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Tab') clicked = null
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return
    const at = e.target.closest?.('button, a, summary, input')
    const row = at?.closest(ROWS)
    if (!row || at === clicked || at.closest(OWN)) return
    const all = [...row.querySelectorAll('button:not(:disabled), a[href], summary, input[type="checkbox"], select')].filter((x) => x.checkVisibility() && !x.closest('.menu-list, .clean-shows-body'))
    const to = stepTo(e.key, all.indexOf(at), all.length)
    if (to === null) return
    e.preventDefault()
    e.stopPropagation()
    all[to].focus()
  },
  true,
)

// A button pressed by the keyboard that waits while its work is done lets go of the keyboard: it is given back when the
// button is free again, unless the keyboard has gone elsewhere since.
let waits = null
const freed = new MutationObserver(() => {
  if (!waits || waits.disabled) return
  if (document.activeElement === document.body && waits.checkVisibility()) waits.focus({ preventScroll: true })
})
document.addEventListener('focusin', (e) => {
  if (e.target === waits) return
  waits = null
  freed.disconnect()
})
document.addEventListener(
  'click',
  (e) => {
    const b = e.detail === 0 && e.isTrusted ? e.target.closest?.('button') : null
    if (!b || b !== document.activeElement) return
    freed.disconnect()
    waits = b
    freed.observe(b, { attributes: true, attributeFilter: ['disabled'] })
  },
  true,
)
