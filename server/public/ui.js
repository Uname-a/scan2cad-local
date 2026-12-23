// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's own questions, messages and menus, in place of the system's
// alert() and confirm() boxes (titled with the page's address): ask() for a
// yes or no, notify() for a message that goes by itself, menu() for a button
// that opens a list.

const $ = (s) => document.querySelector(s)

/**
 * Ask a question in the app's dialog: resolves true for yes. ok names the yes
 * button; danger colours it. With input (its starting text), a text box is
 * asked for: resolves to what was typed, or null when cancelled. safe: the
 * no button has the focus, so Enter, like Esc, takes the safer answer.
 *
 * One question at a time: a second asked while one is open waits for it to be answered. Put in its place, it took the
 * first one's words while the click still answered both, so "Clean up" could remove a model (AUDIT-2026-11-30 U10).
 */
let asking = Promise.resolve()
export function ask(text, opts = {}) {
  const answer = asking.then(() => askNow(text, opts))
  asking = answer.catch(() => {})
  return answer
}
function askNow(text, { ok, cancel, danger = false, input, inputType = 'text', safe = false } = {}) {
  const dlg = $('#ask-dlg')
  $('#ask-text').textContent = text
  const yes = $('#ask-yes')
  const no = $('#ask-no')
  const box = $('#ask-input')
  if (!yes.dataset.ok) yes.dataset.ok = yes.textContent
  if (!no.dataset.cancel) no.dataset.cancel = no.textContent
  yes.textContent = ok ?? yes.dataset.ok
  no.textContent = cancel ?? no.dataset.cancel
  yes.classList.toggle('danger', danger)
  box.hidden = input === undefined
  box.type = inputType
  box.value = input ?? ''
  if (!dlg.dataset.keys) {
    dlg.dataset.keys = '1'
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === box && !e.isComposing) {
        // Enter in the text box is yes: left to the form, it clicks the first button, Cancel (AUDIT-2026-11-30 U1).
        e.preventDefault()
        dlg.close('yes')
      } else if (e.key === 'Escape') {
        // Esc is no, said here and not left to the browser: a dialog opened over another without a click between
        // them is closed together with it on the browser's Esc, as the sketch editor under "Leave the sketch…?" was
        // (AUDIT-2026-11-30 U8).
        e.preventDefault()
        dlg.close()
      }
    })
  }
  dlg.returnValue = ''
  dlg.showModal()
  if (input !== undefined) {
    box.focus()
    box.select()
  } else (safe ? no : yes).focus()
  return new Promise((resolve) =>
    dlg.addEventListener('close', () => resolve(input === undefined ? dlg.returnValue === 'yes' : dlg.returnValue === 'yes' ? box.value : null), { once: true }),
  )
}

let toastTimer = null
/**
 * A message in the corner, gone after a while (an error stays longer). action:
 * { label, run } adds a button (Undo, say), which closes the message when used.
 */
export function notify(text, { bad = false, action = null, ms } = {}) {
  const el = $('#toast')
  // Over a dialog, the message goes into it: left in the page it sat under the dialog's backdrop, dimmed, its buttons
  // out of reach (AUDIT-2026-11-30 U10). The last dialog open in the page's order is the one on top (Settings, the
  // sketch editor and the question come in that order).
  const host = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1) ?? document.body
  if (el.parentElement !== host) host.append(el)
  el.className = `toast${bad ? ' bad' : ''}`
  el.innerHTML = ''
  const span = document.createElement('span')
  span.textContent = String(text)
  el.append(span)
  if (action) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'small'
    b.textContent = action.label
    b.onclick = () => {
      el.hidden = true
      action.run()
    }
    el.append(b)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ghost small'
  close.textContent = '✕'
  close.setAttribute('aria-label', document.querySelector('#s-close')?.getAttribute('aria-label') ?? 'Close')
  close.onclick = () => (el.hidden = true)
  el.append(close)
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), ms ?? (bad ? 12000 : action ? 10000 : 5000))
}
// A dialog closing with the message in it hands it back to the page, still showing for the rest of its time.
document.addEventListener(
  'close',
  (e) => {
    const el = $('#toast')
    if (el && e.target instanceof HTMLDialogElement && e.target.contains(el)) document.body.append(el)
  },
  true,
)

/** An error, as a message; none for one marked quiet (said another way already: a stale token, AUDIT R11). */
export const fail = (err) => (err?.quiet ? undefined : notify(err?.message ?? err, { bad: true }))

/** A list as it opens: within the window, scrolled where it is longer than the room under it, on its button's other side where it would pass the edge. */
function fitMenu(list) {
  Object.assign(list.style, { maxHeight: '', overflowY: '', left: '', right: '' })
  const r = list.getBoundingClientRect()
  // Under the pane's own left edge too, which cuts off what runs past it.
  if (r.left < (list.closest('.pane')?.getBoundingClientRect().left ?? 0) + 4) Object.assign(list.style, { left: '0', right: 'auto' })
  Object.assign(list.style, { maxHeight: `${Math.max(120, innerHeight - r.top - 8)}px`, overflowY: 'auto' })
}

addEventListener('resize', () => document.querySelectorAll('.menu-list:not([hidden])').forEach(fitMenu))

/** A button that opens the list after it; Esc, a click elsewhere or a pick closes it. */
export function menu(wrap) {
  const btn = wrap.querySelector(':scope > button')
  const list = wrap.querySelector('.menu-list')
  const close = () => {
    list.hidden = true
    btn.setAttribute('aria-expanded', 'false')
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    const open = list.hidden
    for (const other of document.querySelectorAll('.menu-list')) if (other !== list) other.hidden = true
    list.hidden = !open
    btn.setAttribute('aria-expanded', String(open))
    if (!open) return
    fitMenu(list)
    list.querySelector('a, button:not([hidden])')?.focus()
  })
  list.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) close()
  })
  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) close()
  })
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !list.hidden) {
      e.stopPropagation()
      close()
      btn.focus()
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !list.hidden) {
      e.preventDefault()
      const items = [...list.querySelectorAll('a, button')].filter((x) => !x.hidden)
      const i = items.indexOf(document.activeElement)
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    }
  })
  return { close }
}
