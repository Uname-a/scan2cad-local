// SPDX-License-Identifier: AGPL-3.0-only
// The slice, seen flat (CLEANUP.md K87): the thin slab of points at the
// cutting plane in a small box beside the view, each scan in its colour and
// the mesh as a line. The wheel zooms, a drag moves, a click measures, with
// the Measure tool's own places and box (measuretool.js).

import { $ } from '../app/core.js'
import { t } from '../i18n.js'
import { lenText } from '../lengths.js'
import { cutLine, fromFlat, nearestFlat, toFlat } from './slicemath.js'

let work = null
let open = false
/** The slab shown: { point, normal, u, v, thick, flat, scan, count }, and the mesh's line in it. */
let slab = null
let line = null
/** The box's middle in the flat, mm, and pixels a mm; null: all of it, fitted. */
let look = null
let asked = 0
let timer = 0
let failed = ''

const canvas = () => $('#cl-slice-view')
/** The slab's thickness, by a slider of even ratios: 0.05 mm … 5 mm. */
const thickNow = () => +(0.05 * 100 ** (Number($('#cl-slice-thick').value) / 100)).toPrecision(2)

function sizeNow() {
  const c = canvas()
  const r = c.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) [c.width, c.height] = [Math.round(r.width * dpr), Math.round(r.height * dpr)]
  return { w: r.width, h: r.height, dpr }
}

function fitted({ w, h }) {
  const lo = [Infinity, Infinity]
  const hi = [-Infinity, -Infinity]
  for (const L of [slab.flat, line ?? []]) for (let i = 0; i < L.length; i++) {
    if (L[i] < lo[i % 2]) lo[i % 2] = L[i]
    if (L[i] > hi[i % 2]) hi[i % 2] = L[i]
  }
  if (!(hi[0] >= lo[0])) return { at: [0, 0], s: 1 }
  return { at: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], s: 0.92 * Math.min(w / Math.max(1e-3, hi[0] - lo[0]), h / Math.max(1e-3, hi[1] - lo[1]), 2000) }
}

function draw() {
  if (!open) return
  const size = sizeNow()
  const { w, h, dpr } = size
  const g = canvas().getContext('2d')
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, h)
  if (!slab || !w) return
  const { at, s } = look ?? fitted(size)
  const X = (a) => w / 2 + (a - at[0]) * s
  const Y = (b) => h / 2 - (b - at[1]) * s
  // The dots as large as the space between them asks for, so a thin layer is a line and not dust.
  const d = Math.max(1.5, Math.min(4, 0.35 * work.spacing() * s))
  const shown = work.shown()
  let last = -1
  for (let i = 0; 2 * i < slab.flat.length; i++) {
    const k = slab.scan[i]
    if (!shown(k)) continue
    const x = X(slab.flat[2 * i])
    const y = Y(slab.flat[2 * i + 1])
    if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue
    if (k !== last) g.fillStyle = `rgb(${work.colour(k)})`
    last = k
    g.fillRect(x - d / 2, y - d / 2, d, d)
  }
  const ink = getComputedStyle(canvas()).color
  if (line?.length) {
    g.strokeStyle = ink
    g.lineWidth = 1
    g.beginPath()
    for (let i = 0; i < line.length; i += 4) {
      g.moveTo(X(line[i]), Y(line[i + 1]))
      g.lineTo(X(line[i + 2]), Y(line[i + 3]))
    }
    g.stroke()
  }
  drawMeasures(g, X, Y)
  // How long a millimetre is here: a round length, a fifth of the box or so.
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].findLast((m) => m * s < w / 3) ?? 0.01
  g.strokeStyle = g.fillStyle = ink
  g.lineWidth = 1.5
  g.beginPath()
  g.moveTo(8, h - 8)
  g.lineTo(8 + step * s, h - 8)
  g.stroke()
  g.font = '11px system-ui, sans-serif'
  g.fillText(lenText(step), 8, h - 13)
}

/** What is measured in this plane, and the places half picked. */
function drawMeasures(g, X, Y) {
  const { measures, picks } = work.measured()
  const near = (p) => Math.abs([0, 1, 2].reduce((sum, i) => sum + (p[i] - slab.point[i]) * slab.normal[i], 0)) <= slab.thick / 2 + 1e-6
  const flatOf = (p) => {
    const [a, b] = toFlat(slab, p)
    return [X(a), Y(b)]
  }
  g.strokeStyle = g.fillStyle = '#7c3aed'
  g.lineWidth = 1.5
  const dots = (pts) => pts.forEach(([x, y]) => g.fillRect(x - 3, y - 3, 6, 6))
  for (const m of measures) {
    if (!m.pts.every(near)) continue
    const pts = m.pts.map(flatOf)
    dots(pts)
    g.beginPath()
    if (m.circle) {
      const [x, y] = flatOf(m.circle.centre)
      g.arc(x, y, Math.hypot(pts[0][0] - x, pts[0][1] - y), 0, 2 * Math.PI)
    } else pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.stroke()
    const [x, y] = flatOf(m.at)
    g.font = 'bold 12px system-ui, sans-serif'
    const wide = g.measureText(m.text).width + 8
    g.fillRect(x - wide / 2, y - 22, wide, 16)
    g.fillStyle = '#fff'
    g.fillText(m.text, x - wide / 2 + 4, y - 10)
    g.fillStyle = '#7c3aed'
  }
  dots(picks.filter(near).map(flatOf))
}

function say() {
  const n = slab?.count ?? 0
  $('#cl-slice-mm').textContent = lenText(thickNow())
  $('#cl-slice-note').textContent = failed || (slab && !n && !line?.length ? t('No points at the plane: move it onto the scan.') : t('Click to measure · drag moves · the wheel zooms'))
}

/** The slab asked for once the plane rests: the points off the service, the mesh's line off the page's own triangles. */
function ask() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const plane = work.plane()
    if (!open || !plane) return
    const mine = ++asked
    const thick = thickNow()
    failed = ''
    try {
      const q = new URLSearchParams({ point: plane.point.join(','), normal: plane.normal.join(','), thick })
      const r = await work.get(`slice?${q}`)
      if (mine !== asked || !open) return
      const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
      const next = { ...plane, u: r.u, v: r.v, thick: r.thick, count: r.count, flat: new Float32Array(bytes(r.flat).buffer), scan: bytes(r.scan) }
      // Turned another way, what was looked at is no longer there; moved along, it is.
      if (slab && next.u.some((x, i) => Math.abs(x - slab.u[i]) > 1e-3)) look = null
      slab = next
      const corners = work.mesh()
      line = corners ? cutLine(corners, slab) : null
    } catch (err) {
      if (mine !== asked) return
      failed = err.message
    }
    say()
    draw()
  }, 120)
}

/** The plane moved, taken away or put back, or the points or the mesh changed. */
export function sliceChanged() {
  if (!work) return
  if (!work.plane()) return showSlice(false)
  if (open) ask()
}

/** The same slab drawn again: a scan switched off, something measured. */
export const redrawSlice = () => draw()

function showSlice(on) {
  if (open === on) return
  open = on
  asked++
  slab = line = look = null
  $('#cl-slice').hidden = !on
  $('#cl-plane-slice').setAttribute('aria-pressed', String(on))
  $('.clean-low').classList.toggle('sliced', on)
  if (!on) return
  work.opened()
  say()
  ask()
}

/** Zoomed about a place of the box, px. */
function zoom(by, x, y) {
  if (!slab) return
  const size = sizeNow()
  const { at, s } = look ?? fitted(size)
  const to = Math.min(5000, Math.max(0.05, s * by))
  const a = at[0] + (x - size.w / 2) / s
  const b = at[1] - (y - size.h / 2) / s
  look = { at: [a - (x - size.w / 2) / to, b + (y - size.h / 2) / to], s: to }
  draw()
}

function clicked(x, y) {
  if (!slab) return
  const size = sizeNow()
  const { at, s } = look ?? fitted(size)
  let p = [at[0] + (x - size.w / 2) / s, at[1] - (y - size.h / 2) / s]
  const shown = work.shown()
  // On a point, where one is near: a wall's side is the points', not the finger's.
  const i = nearestFlat(slab.flat, p, 9 / s, (j) => shown(slab.scan[j]))
  if (i >= 0) p = [slab.flat[2 * i], slab.flat[2 * i + 1]]
  work.measure(fromFlat(slab, p))
}

/**
 * lent: { plane() → { point, normal } or null, get(path) → the cleanup's route, mesh() → its corners or null, shown() →
 * whether scan k is shown, colour(k) → 'r,g,b', spacing(), measured() → { measures, picks }, measure(point), opened() }.
 */
export function initSlice(lent) {
  work = lent
  const c = canvas()
  $('#cl-plane-slice').onclick = () => showSlice(!open)
  $('#cl-slice-off').onclick = () => showSlice(false)
  $('#cl-slice-fit').onclick = () => {
    look = null
    draw()
  }
  $('#cl-slice-thick').oninput = () => {
    say()
    ask()
  }
  let from = null
  const here = (e) => {
    const r = c.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  c.onpointerdown = (e) => {
    if (e.button && e.button !== 1) return
    c.setPointerCapture(e.pointerId)
    from = { p: here(e), look: look ?? (slab ? fitted(sizeNow()) : null), moved: e.button === 1 }
  }
  c.onpointermove = (e) => {
    if (!from?.look) return
    const [x, y] = here(e)
    if (!from.moved && Math.hypot(x - from.p[0], y - from.p[1]) < 4) return
    from.moved = true
    look = { at: [from.look.at[0] - (x - from.p[0]) / from.look.s, from.look.at[1] + (y - from.p[1]) / from.look.s], s: from.look.s }
    draw()
  }
  c.onpointerup = () => {
    const was = from
    from = null
    if (was && !was.moved) clicked(...was.p)
  }
  c.onpointercancel = () => (from = null)
  c.addEventListener('wheel', (e) => {
    e.preventDefault()
    zoom(1.0015 ** -e.deltaY, ...here(e))
  }, { passive: false })
  c.onkeydown = (e) => {
    const by = { '+': 1.25, '=': 1.25, '-': 0.8 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const { w, h } = sizeNow()
    zoom(by, w / 2, h / 2)
  }
  new ResizeObserver(draw).observe(c)
}
