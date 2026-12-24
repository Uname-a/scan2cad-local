// SPDX-License-Identifier: AGPL-3.0-only
// Before and after by a line to drag (CLEANUP.md K84): the view drawn twice,
// the scan as read on the line's left, what the steps left on its right, from
// the same way of looking. The line is a slider: the pointer drags it, and with
// the keyboard on it the arrows move it.

import { t } from '../i18n.js'

/** The line over a view (el, its canvas under it). Returns { shown(on), draw(renderer, before, after) }. */
export function wipeOver(el) {
  let at = 0.5
  let on = false
  const line = document.createElement('div')
  line.className = 'clean-wipe'
  line.hidden = true
  line.tabIndex = 0
  line.setAttribute('role', 'slider')
  line.setAttribute('aria-label', t('Before on its left, after on its right: drag it across'))
  line.title = t('Before on its left, after on its right: drag it across')
  line.setAttribute('aria-valuemin', '0')
  line.setAttribute('aria-valuemax', '100')
  for (const [cls, words] of [['before', t('Before')], ['after', t('After')]]) {
    const b = document.createElement('span')
    b.className = cls
    b.textContent = words
    line.append(b)
  }
  el.append(line)
  function put(x) {
    at = Math.min(0.98, Math.max(0.02, x))
    line.style.left = `${(100 * at).toFixed(2)}%`
    line.setAttribute('aria-valuenow', String(Math.round(100 * at)))
  }
  put(at)
  // The view's own drags and tools do not get what the line does.
  line.addEventListener('pointerdown', (e) => {
    if (e.button) return
    e.preventDefault()
    e.stopPropagation()
    line.focus({ preventScroll: true })
    line.setPointerCapture(e.pointerId)
    const move = (m) => {
      const r = el.getBoundingClientRect()
      put((m.clientX - r.left) / r.width)
    }
    const end = () => {
      line.removeEventListener('pointermove', move)
      line.removeEventListener('pointerup', end)
      line.removeEventListener('pointercancel', end)
    }
    line.addEventListener('pointermove', move)
    line.addEventListener('pointerup', end)
    line.addEventListener('pointercancel', end)
  })
  line.addEventListener('dblclick', (e) => {
    e.stopPropagation()
    put(0.5)
  })
  line.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -0.02, ArrowRight: 0.02, PageDown: -0.1, PageUp: 0.1 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    put(at + by)
  })
  return {
    /** The line there or not; put back in the middle where asked; before: what stands on its left, where that is not the scan as read. */
    shown(want, { middle = false, before = null } = {}) {
      on = want
      line.hidden = !want
      if (middle) put(0.5)
      line.querySelector('.before').textContent = before ?? t('Before')
    },
    get on() {
      return on
    },
    /** The view drawn, by before() left of the line and by after() right of it. */
    draw(renderer, before, after) {
      const [w, h] = [el.clientWidth, el.clientHeight]
      const x = Math.round(at * w)
      renderer.setScissorTest(true)
      renderer.setScissor(0, 0, x, h)
      before()
      renderer.setScissor(x, 0, w - x, h)
      after()
      renderer.setScissorTest(false)
    },
  }
}
