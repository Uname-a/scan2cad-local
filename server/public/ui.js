// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's own questions, messages and menus, in place of the system's
// alert() and confirm() boxes (titled with the page's address): ask() for a
// yes or no, notify() for a message that goes by itself, menu() for a button
// that opens a list.

const $ = (s) => document.querySelector(s)

/** Ask a question in the app's dialog: resolves true for yes. ok names the yes button; danger colours it. */
export function ask(text, { ok, cancel, danger = false } = {}) {
  const dlg = $('#ask-dlg')
  $('#ask-text').textContent = text
  const yes = $('#ask-yes')
  const no = $('#ask-no')
  if (!yes.dataset.ok) yes.dataset.ok = yes.textContent
  if (!no.dataset.cancel) no.dataset.cancel = no.textContent
  yes.textContent = ok ?? yes.dataset.ok
  no.textContent = cancel ?? no.dataset.cancel
  yes.classList.toggle('danger', danger)
  dlg.returnValue = ''
  dlg.showModal()
  yes.focus()
  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true }))
}

let toastTimer = null
/** A message in the corner, gone after a while (an error stays longer, and until closed when long). */
export function notify(text, { bad = false } = {}) {
  const el = $('#toast')
  el.className = `toast${bad ? ' bad' : ''}`
  el.innerHTML = ''
  const span = document.createElement('span')
  span.textContent = String(text)
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ghost small'
  close.textContent = '✕'
  close.setAttribute('aria-label', document.querySelector('#s-close')?.getAttribute('aria-label') ?? 'Close')
  close.onclick = () => (el.hidden = true)
  el.append(span, close)
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), bad ? 12000 : 5000)
}
/** An error, as a message. */
export const fail = (err) => notify(err?.message ?? err, { bad: true })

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
    if (open) list.querySelector('a, button:not([hidden])')?.focus()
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
