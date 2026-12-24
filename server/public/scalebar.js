// SPDX-License-Identifier: AGPL-3.0-only
// How large the part is, seen (STUDIO.md W47): a scale bar in a 3D view's
// corner that follows the zoom, a plain length long, the same in every view of
// the app; and the part's box as it is said beside its name.
//
// The bar is as long as that length is where the view turns about: in the flat
// view (flatview.js) so everywhere; with perspective what lies nearer is drawn
// a little longer, and what lies behind a little shorter.

import { num } from './format.js'
import { MM_PER_INCH, inches, len, unitWord } from './lengths.js'

/** The bar's most, px: a third of a small view's width. */
const LONGEST = 120

/** The longest plain length (1, 2 or 5, and tens and tenths of them) that is no more than most. */
export function plainLength(most) {
  if (!(most > 0) || !Number.isFinite(most)) return 0
  const ten = 10 ** Math.floor(Math.log10(most) + 1e-9)
  // Read back from its digits: 3 × 0.1 and the like are not left with a tail.
  return Number(((most / ten >= 5 ? 5 : most / ten >= 2 ? 2 : 1) * ten).toPrecision(1))
}

/** The bar for a view where a pixel covers so many mm: { mm, px }, or null where there is none to draw. unitMm: the unit it is plain in, 25.4 for inches. */
export function barFor(mmPerPixel, longest = LONGEST, unitMm = 1) {
  const mm = plainLength((mmPerPixel * longest) / unitMm) * unitMm
  return mm ? { mm, px: mm / mmPerPixel } : null
}

/** A box's sides, mm, as they are said: "110.7 × 42 × 30 mm", to a tenth, or to a hundredth under 10 mm. '' for none. */
export function boxText(size) {
  if (!size?.length || !size.every((v) => Number.isFinite(v))) return ''
  return `${size.map((v) => (inches() ? len(v, 2) : num(Number(v.toFixed(Math.abs(v) < 10 ? 2 : 1))))).join(' × ')} ${unitWord()}`
}
/** The sides of { min, max }. */
export const sidesOf = (box) => (box ? box.max.map((v, i) => v - box.min[i]) : null)

/** The box's text put in an element, which is hidden while there is none. */
export function showBox(el, size) {
  const text = boxText(size)
  if (el.textContent !== text) el.textContent = text
  el.hidden = !text
}

/**
 * The bar in host, the view's element. Returns { sync(camera, target, shown) }: called after each drawing with the
 * view's three.js camera, the place it turns about, and whether anything is shown.
 */
export function scaleBar(host) {
  const el = document.createElement('div')
  el.className = 'scalebar'
  el.hidden = true
  // The part's size is said beside its name: this is for the eye.
  el.setAttribute('aria-hidden', 'true')
  const text = document.createElement('span')
  const line = document.createElement('i')
  el.append(text, line)
  host.append(el)
  let now = ''
  return {
    el,
    sync(camera, target, shown = true) {
      const height = host.clientHeight
      const bar = shown && height ? barFor((2 * camera.position.distanceTo(target) * Math.tan((camera.fov * Math.PI) / 360)) / height, LONGEST, inches() ? MM_PER_INCH : 1) : null
      const next = bar ? `${bar.mm}/${bar.px.toFixed(1)}` : ''
      if (next === now) return
      now = next
      el.hidden = !bar
      if (!bar) return
      text.textContent = `${num(inches() ? Number((bar.mm / MM_PER_INCH).toPrecision(1)) : bar.mm)} ${unitWord()}`
      line.style.width = `${bar.px.toFixed(1)}px`
    },
  }
}
