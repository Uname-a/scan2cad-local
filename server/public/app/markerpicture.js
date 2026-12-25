// SPDX-License-Identifier: AGPL-3.0-only
// The picture of where the markers go (CAPTURE.md Y95, markerplan.js): one
// drawing for each side of the part that has dots, all at one scale, its edges
// and its dots numbered, with a length to read it by. One SVG, in colours of
// its own on white, as it is saved and printed too.

import { t } from '../i18n.js'
import { len, unitWord } from '../lengths.js'

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The six ways of looking: which two axes go right and up (with their sign), and which one faces the eye. */
export const LOOKS = [
  { id: 'top', right: [0, 1], up: [1, 1], to: [2, 1], say: () => t('From above') },
  { id: 'front', right: [0, 1], up: [2, 1], to: [1, -1], say: () => t('From the front') },
  { id: 'right', right: [1, 1], up: [2, 1], to: [0, 1], say: () => t('From the right') },
  { id: 'back', right: [0, -1], up: [2, 1], to: [1, 1], say: () => t('From the back') },
  { id: 'left', right: [1, -1], up: [2, 1], to: [0, -1], say: () => t('From the left') },
  { id: 'bottom', right: [0, 1], up: [1, -1], to: [2, -1], say: () => t('From below') },
]

/** The dots by the side they are drawn from, each with its number: [{ look, dots: [{ n, x, y, up }] }], sides with none left out. */
export function sidesOf(r) {
  const by = LOOKS.map((look) => ({ look, dots: [] }))
  r.dots.forEach((d, i) => {
    let best = 0
    let most = -Infinity
    LOOKS.forEach(({ to }, k) => {
      const f = d.n[to[0]] * to[1] - 0.02 * k
      if (f > most) [best, most] = [k, f]
    })
    const { right, up } = LOOKS[best]
    by[best].dots.push({ n: i + 1, x: d.p[right[0]] * right[1], y: d.p[up[0]] * up[1], up: d.up })
  })
  return by.filter((s) => s.dots.length)
}

const INK = '#343a40'
const FAINT = '#adb5bd'
export const DOT = '#d6336c'
export const UP = '#1c7ed6'

/** The picture: one SVG, each side a drawing in it, at one scale. */
export function pictureOf(r) {
  const sides = sidesOf(r)
  const lines = (list, look) => {
    const at = (o) => [list[o + look.right[0]] * look.right[1], list[o + look.up[0]] * look.up[1]]
    const out = []
    for (let o = 0; o + 5 < list.length; o += 6) out.push([...at(o), ...at(o + 3)])
    return out
  }
  const drawn = sides.map((s) => {
    const part = lines(r.edges, s.look)
    const frame = r.frame ? lines(r.frame, s.look) : []
    const xs = [...part, ...frame].flatMap((l) => [l[0], l[2]]).concat(s.dots.map((d) => d.x))
    const ys = [...part, ...frame].flatMap((l) => [l[1], l[3]]).concat(s.dots.map((d) => d.y))
    const lo = [xs.reduce((a, v) => Math.min(a, v), Infinity), ys.reduce((a, v) => Math.min(a, v), Infinity)]
    const hi = [xs.reduce((a, v) => Math.max(a, v), -Infinity), ys.reduce((a, v) => Math.max(a, v), -Infinity)]
    return { ...s, part, frame, lo, w: hi[0] - lo[0], h: hi[1] - lo[1] }
  })
  // Two beside each other, the widest filling its half.
  const GAP = 40
  const HALF = 480
  const k = HALF / Math.max(...drawn.map((d) => Math.max(d.w, d.h)), 1)
  const f = (v) => v.toFixed(1)
  let y = 0
  let body = ''
  for (let i = 0; i < drawn.length; i += 2) {
    const row = drawn.slice(i, i + 2)
    row.forEach((d, c) => {
      const x0 = GAP + c * (HALF + GAP)
      const y0 = y + 34
      const X = (v) => f(x0 + (v - d.lo[0]) * k)
      const Y = (v) => f(y0 + (d.h - (v - d.lo[1])) * k)
      const path = (list) => list.map(([a, b, e, g]) => `M${X(a)} ${Y(b)}L${X(e)} ${Y(g)}`).join('')
      const rad = Math.max(4, (r.markerMm / 2) * k)
      body += `<text x="${x0}" y="${y + 20}" font-size="15" font-weight="600" fill="${INK}">${esc(d.look.say())}</text>`
      body += `<path d="${path(d.part)}" stroke="${INK}" stroke-width="1" fill="none" stroke-linecap="round"/>`
      if (d.frame.length) body += `<path d="${path(d.frame)}" stroke="${FAINT}" stroke-width="1.2" fill="none"/>`
      for (const p of d.dots) body += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${f(rad)}" fill="${p.up ? UP : DOT}"/><text x="${f(Number(X(p.x)) + rad + 2)}" y="${f(Number(Y(p.y)) + 4)}" font-size="11" fill="${INK}">${p.n}</text>`
    })
    y += 34 + Math.max(...row.map((d) => d.h)) * k + GAP / 2
  }
  const W = 2 * HALF + 3 * GAP
  // A length to read it by: round, about a tenth of the width.
  const mm = [5, 10, 20, 50, 100, 200, 500].find((v) => v * k >= 60) ?? 500
  body += `<path d="M${GAP} ${f(y + 14)}h${f(mm * k)}m0 -5v10M${GAP} ${f(y + 9)}v10" stroke="${INK}" fill="none"/><text x="${f(GAP + mm * k + 8)}" y="${f(y + 18)}" font-size="12" fill="${INK}">${esc(`${len(mm)} ${unitWord()}`)}</text>`
  const H = Math.ceil(y + 36)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" role="img" aria-label="${esc(t('Where each dot goes, side by side'))}"><rect width="${W}" height="${H}" fill="#fff"/>${body}</svg>`
}
