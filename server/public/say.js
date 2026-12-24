// SPDX-License-Identifier: AGPL-3.0-only
// Said to a screen reader and not shown (STUDIO.md W66): what changed somewhere
// else than where the keyboard is, once, when it is done. What the page writes
// down for everyone is marked role="status" where it stands instead.

let el = null
let timer = 0

/** Say it, after what is being said. The same twice is said twice. */
export function tell(text) {
  if (!text) return
  if (!el) {
    el = document.createElement('div')
    el.className = 'sr-only'
    el.setAttribute('role', 'status')
  }
  // Over a dialog the page under it is silent: it is said from inside.
  const host = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1) ?? document.body
  if (el.parentElement !== host) host.append(el)
  el.textContent = ''
  clearTimeout(timer)
  timer = setTimeout(() => (el.textContent = text), 60)
}

/**
 * A text written where the page says it out loud (role="status", aria-live), only where it is another one: written
 * again as it stood, it is said again.
 */
export function write(el, text) {
  if (el.textContent !== text) el.textContent = text
}

/**
 * The keyboard's place in a list about to be drawn anew: call it before, and what it answers after. The same control of
 * the same row again (rows known by the attribute key), else of the row that has taken its place, else the list's last;
 * no row left, the list itself.
 */
export function holdPlace(list, key) {
  const at = document.activeElement
  const row = list.contains(at) ? at.closest(`[${key}]`) : null
  if (!row) return () => {}
  const inRow = (r) => [...r.querySelectorAll('button, input, a[href], [tabindex="0"]')]
  const id = row.getAttribute(key)
  const i = [...list.querySelectorAll(`[${key}]`)].indexOf(row)
  const k = inRow(row).indexOf(at)
  return () => {
    const rows = [...list.querySelectorAll(`[${key}]`)]
    const to = rows.find((r) => r.getAttribute(key) === id) ?? rows[Math.min(i, rows.length - 1)]
    if (!to) {
      list.tabIndex = -1
      return list.focus({ preventScroll: true })
    }
    const all = inRow(to)
    const same = all[k]
    ;(same && !same.disabled ? same : all.find((x) => !x.disabled))?.focus({ preventScroll: true })
  }
}
