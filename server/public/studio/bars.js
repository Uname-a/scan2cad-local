// SPDX-License-Identifier: AGPL-3.0-only
// A histogram of how far points of the scan lie off, in the scan's own colours:
// in the accuracy dock (dock.js) and in the box of fits held to an intent (asmeant.js).

import { colourOf } from '../deviation.js'
import { BARS } from './livefield.js'

const WIDE = 240
const HIGH = 64
const svg = (tag, props, ...inside) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v)
  el.append(...inside)
  return el
}

export const barsEl = () => svg('svg', { viewBox: `0 0 ${WIDE} ${HIGH}`, preserveAspectRatio: 'none', class: 'dock-bars', 'aria-hidden': 'true' })

/** livefield.js tellOf's bars drawn, by the root of each count: the scan's bulk is in one or two bars, and the rest would not be seen beside them. */
export function drawBars(el, bars, T, R) {
  const most = Math.max(1, ...bars)
  const w = WIDE / BARS
  el.replaceChildren(
    ...bars.slice(1, -1).map((n, i) => {
      const d = -R + ((i + 0.5) * 2 * R) / BARS
      const high = n ? Math.max(1, HIGH * Math.sqrt(n / most)) : 0
      return svg('rect', { x: (i * w).toFixed(2), y: (HIGH - high).toFixed(2), width: (w - 0.6).toFixed(2), height: high.toFixed(2), fill: `rgb(${colourOf(d, T, R).map((x) => Math.round(x * 255)).join(' ')})` })
    }),
  )
}
