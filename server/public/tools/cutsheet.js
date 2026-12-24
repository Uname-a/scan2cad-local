// SPDX-License-Identifier: AGPL-3.0-only
// The sheet of a cut through a checked part (CAPTURE.md Y51, server cuts.js):
// the CAD part's lines and arcs with the scan beside the cut laid over them,
// one or two of them clicked for a size (tools/named.js). Drawn as the section
// pictures are (server sections.js): the outline dark, each scan point by how
// far it is off, blue inside, green on it, red outside. The wheel zooms.

import { esc } from '../app/core.js'
import { t } from '../i18n.js'

/** A deviation's colour on the ±T scale, as sections.js deviationColour. */
function colourOf(d, T) {
  const stops = [[0, 0, 255], [0, 255, 255], [0, 255, 0], [255, 255, 0], [255, 0, 0]]
  const x = (Math.max(-1, Math.min(1, d / (T || 0.1))) + 1) * 2
  const i = Math.min(3, Math.floor(x))
  return `rgb(${stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * (x - i))).join(',')})`
}

/** What the sheet shows: { x, y, w, h } about all of it, in mm (v up: drawn as −v). */
export function boundsOf(sheet) {
  const all = [...sheet.outline.flatMap((o) => o.pts.flat()), ...sheet.scan]
  if (!all.length) return { x: -10, y: -10, w: 20, h: 20 }
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const [u, v] of all) {
    x0 = Math.min(x0, u)
    x1 = Math.max(x1, u)
    y0 = Math.min(y0, -v)
    y1 = Math.max(y1, -v)
  }
  const pad = 0.04 * Math.max(x1 - x0, y1 - y0, 1)
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad }
}

/** The view zoomed by a factor about a place on it, never wider than the whole. */
export function zoomed(view, whole, by, [px, py]) {
  const k = Math.min(1 / by, whole.w / view.w)
  const next = { w: view.w * k, h: view.h * k }
  const keep = (at, size, all, span) => Math.max(all, Math.min(all + span - size, at))
  return { ...next, x: keep(px - (px - view.x) * k, next.w, whole.x, whole.w), y: keep(py - (py - view.y) * k, next.h, whole.y, whole.h) }
}

/** The sheet drawn into el. picked: the faces clicked so far; onPick(face): one clicked, or chosen by the keyboard. */
export function drawSheet(el, sheet, { picked, onPick }) {
  const whole = boundsOf(sheet)
  // Colours gathered: a path a colour, not a mark a point.
  const dots = new Map()
  for (const [u, v, d] of sheet.scan) {
    const c = colourOf(d, sheet.T)
    dots.set(c, `${dots.get(c) ?? ''}M${u} ${-v}h0`)
  }
  const d = (o) => o.pts.map(([a, b]) => `M${a[0]} ${-a[1]}L${b[0]} ${-b[1]}`).join('')
  let n = 0
  const names = { line: () => t('Line {n}', { n: ++n }), arc: () => t('Arc {n}', { n: ++n }) }
  el.innerHTML = `<svg viewBox="${whole.x} ${whole.y} ${whole.w} ${whole.h}" role="group" aria-label="${esc(t('The cut: click one arc, or two lines or arcs'))}">${[...dots].map(([c, path]) => `<path d="${path}" stroke="${c}" class="cut-dot"/>`).join('')}${sheet.outline
    .map((o) => `<path d="${d(o)}" class="cut-line"/>${o.what ? `<path d="${d(o)}" class="cut-hit" data-face="${o.face}" tabindex="0" role="button" aria-pressed="${picked.includes(o.face)}" aria-label="${esc(names[o.what]())}"/>` : ''}`)
    .join('')}</svg>`
  const svg = el.firstChild
  for (const hit of svg.querySelectorAll('.cut-hit')) {
    const pick = () => onPick(Number(hit.dataset.face))
    hit.onclick = pick
    hit.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick())
  }
  let view = whole
  svg.addEventListener('wheel', (e) => {
    e.preventDefault()
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    view = zoomed(view, whole, e.deltaY < 0 ? 1.25 : 0.8, [at.x, at.y])
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)
  }, { passive: false })
}

/** The lines and arcs picked, marked on the sheet as it stands: its zoom is kept. */
export function markPicked(el, picked) {
  for (const hit of el.querySelectorAll('.cut-hit')) hit.setAttribute('aria-pressed', String(picked.includes(Number(hit.dataset.face))))
}
