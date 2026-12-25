// SPDX-License-Identifier: AGPL-3.0-only
// A menu at a place on the page, the one for every list and view of both
// windows: Studio's rows (studio/shell-ui.js hands it on), and the right-click
// menus of the views and of the list of parts (viewmenu.js).

import { hasIcon, iconEl } from './icons.js'
import { usedDoc } from './windows.js'

let closeMenu = () => {}

/**
 * A menu by an element or at a place on the page ({ x, y }): items [{ label, icon?, title?, run, danger?, off? (why it cannot
 * be used now), upon? (called as the pointer or the keyboard comes to it) } | { line: true } | { say: text }]. Esc, a click elsewhere, a turn of the wheel, a scroll of what it
 * stands on or a pick closes it; the keyboard goes back where it was. While it is open the keys are its own.
 * over: what it stands on, whose scrolling closes it (without it, any). back(): the element the keyboard goes back to,
 * where the one it was on may be made anew meanwhile. closed(): called once it is away, before what was chosen runs.
 */
export function popMenu(at, items, { label = '', over = null, back: backTo = null, closed = null } = {}) {
  closeMenu()
  // In the window it was asked for in.
  const doc = at instanceof Element ? at.ownerDocument : usedDoc()
  const view = doc.defaultView
  const back = doc.activeElement
  const box = document.createElement('div')
  box.className = 'menu-list st-pop'
  box.setAttribute('role', 'menu')
  if (label) box.setAttribute('aria-label', label)
  const add = (to, tag, cls, text) => {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (text !== undefined) el.textContent = text
    to.append(el)
    return el
  }
  const pictures = items.some((x) => x.icon)
  for (const x of items) {
    if (x.line) add(box, 'hr')
    else if (x.say) add(box, 'p', 'dim small', x.say)
    else {
      const b = add(box, 'button', x.danger ? 'danger' : '')
      b.type = 'button'
      b.setAttribute('role', 'menuitem')
      if (x.off || x.title) b.title = x.off || x.title
      b.disabled = Boolean(x.off)
      if (x.icon) b.append(iconEl(hasIcon(x.icon) ? x.icon : 'feature', { size: 16 }))
      // The words in one line down, with a picture or without.
      else if (pictures) add(b, 'span', 'pop-gap')
      add(b, 'span', '', x.label)
      if (x.mark) add(b, 'span', 'size', x.mark)
      b.onclick = () => {
        close()
        x.run()
      }
      if (x.upon) for (const what of ['pointerenter', 'focus']) b.addEventListener(what, () => x.upon())
    }
  }
  function close() {
    if (!box.isConnected) return
    const held = box.contains(doc.activeElement)
    box.remove()
    doc.removeEventListener('pointerdown', away, true)
    doc.removeEventListener('wheel', away, true)
    doc.removeEventListener('scroll', scrolled, true)
    view.removeEventListener('blur', close)
    view.removeEventListener('resize', close)
    const to = backTo?.() ?? back
    if (held && to?.isConnected) to.focus({ preventScroll: true })
    closed?.()
  }
  const away = (e) => box.contains(e.target) || close()
  const scrolled = (e) => box.contains(e.target) || (over && !e.target.contains(over)) || close()
  closeMenu = close
  doc.body.append(box)
  const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }
  const [w, h] = [box.offsetWidth, box.offsetHeight]
  const under = r.bottom + 4 + h <= view.innerHeight - 8
  box.style.left = `${Math.max(8, Math.min(r.left, view.innerWidth - w - 8))}px`
  box.style.top = `${under ? r.bottom + 4 : Math.max(8, Math.min(r.top - 4 - h, view.innerHeight - h - 8))}px`
  doc.addEventListener('pointerdown', away, true)
  doc.addEventListener('wheel', away, { capture: true, passive: true })
  doc.addEventListener('scroll', scrolled, true)
  view.addEventListener('blur', close)
  view.addEventListener('resize', close)
  const choices = [...box.querySelectorAll('button:not(:disabled)')]
  choices[0]?.focus()
  // Let go of, the menu key asks for the browser's own menu, of what has the focus by then.
  box.addEventListener('contextmenu', (e) => e.preventDefault())
  box.addEventListener('keydown', (e) => {
    // The page's keys (the view's, Delete) are not for what lies under an open menu.
    e.stopPropagation()
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) choices[(choices.indexOf(doc.activeElement) + step + choices.length) % choices.length]?.focus()
    else if (e.key === 'Home') choices[0]?.focus()
    else if (e.key === 'End') choices.at(-1)?.focus()
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else return
    e.preventDefault()
  })
}
