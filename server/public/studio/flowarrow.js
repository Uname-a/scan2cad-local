// SPDX-License-Identifier: AGPL-3.0-only
// The arrow that says which way a fitted surface's net runs (PARITY.md X23),
// drawn over the view at the surface's middle and turned by dragging either
// end, or with the arrow keys. The handle that sizes a tool's main number
// (handle.js) stands beside it.

import { t } from '../i18n.js'
import { $ } from './shell-ui.js'
import { viewer } from './view.js'

const svg = (tag, props = {}, ...inside) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v)
  el.append(...inside)
  return el
}

let placed = null
let hooked = false

/** One arrow. set(deg): it was turned to that, whole degrees, tenths with Alt; degAt(ray { from, dir }): how far round the middle a ray through the page points, or null. */
export function flowArrow({ set, degAt }) {
  let now = null
  let drag = false
  const line = svg('path', { class: 'hd-line' })
  const grips = [1, -1].map(() => svg('g', { class: 'hd-grip' }, svg('circle', { class: 'hd-hit', r: 14 }), svg('path', { class: 'hd-head', d: 'M-9 -7L9 0L-9 7Z' })))
  const root = svg('svg', { id: 'st-flow', class: 'st-handle' }, line, ...grips)
  const [first] = grips
  for (const [k, v] of Object.entries({ role: 'slider', tabindex: '0', 'aria-valuemin': '-90', 'aria-valuemax': '90', 'aria-label': t('Which way its net runs') })) first.setAttribute(k, v)
  for (const g of grips) g.prepend(svg('title', {}, t('Drag to turn the net. Hold Alt for fine steps.')))

  function place() {
    root.style.display = now ? '' : 'none'
    if (!now) return
    const r = root.getBoundingClientRect()
    const [a, b] = now.ends.map((p) => viewer().onPage(p).map((x, i) => x - (i ? r.top : r.left)))
    line.setAttribute('d', `M${a.join(' ')}L${b.join(' ')}`)
    const deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
    grips[0].setAttribute('transform', `translate(${b.map((v) => v.toFixed(1)).join(' ')}) rotate(${deg.toFixed(1)})`)
    grips[1].setAttribute('transform', `translate(${a.map((v) => v.toFixed(1)).join(' ')}) rotate(${(deg + 180).toFixed(1)})`)
    first.setAttribute('aria-valuenow', String(now.deg))
    first.setAttribute('aria-valuetext', `${now.deg}°`)
  }
  const to = (deg, fine) => {
    const v = fine ? Math.round(deg * 10) / 10 : Math.round(deg)
    if (v !== now.deg) set(v)
  }
  for (const g of grips) {
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      drag = true
      root.classList.add('by-mouse', 'dragging')
      first.focus({ preventScroll: true })
      g.setPointerCapture(e.pointerId)
    })
    g.addEventListener('pointermove', (e) => {
      const deg = drag && degAt(viewer().rayAt(e))
      if (typeof deg === 'number') to(deg, e.altKey)
    })
    for (const end of ['pointerup', 'pointercancel']) g.addEventListener(end, () => {
      drag = false
      root.classList.remove('dragging')
    })
  }
  first.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 15, PageDown: -15 }[e.key]
    if (!by || !now) return
    root.classList.remove('by-mouse')
    e.preventDefault()
    e.stopPropagation()
    const deg = now.deg + by * (e.altKey ? 0.1 : 1)
    to(deg > 90 ? deg - 180 : deg <= -90 ? deg + 180 : deg, e.altKey)
  })
  $('#st-canvas').after(root)
  placed = place
  if (!hooked) viewer().whenDrawn(() => placed?.())
  hooked = true
  return {
    /** { ends: [a, b], places on the surface; deg }, or null for none. */
    show(next) {
      now = next
      if (root.isConnected) place()
    },
    dispose() {
      now = null
      if (placed === place) placed = null
      root.remove()
    },
  }
}
