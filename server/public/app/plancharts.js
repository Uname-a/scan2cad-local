// SPDX-License-Identifier: AGPL-3.0-only
// A measuring plan's dimensions across its parts, drawn (server
// plancharts.js, CAPTURE.md Y92): one small chart each, a mark a part in the
// order they were measured, its own ± through it, the limits across; a
// drift towards one said over it, Cp and Cpk under it from thirty parts on.
// How a part came out is in its mark's shape as well as its colour, and every
// value drawn is in the lot's CSV.

import { itemValue } from './measuredwords.js'
import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'

/** As core.js has it, which cannot be read without its page: the tests read this. */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Parts drawn, the last: more would touch. */
export const DRAWN = 60
const W = 540
const H = 128
const EDGE = { left: 60, right: 10, top: 12, bottom: 18 }

const textOf = (d, v) => (d.of === 'angle' ? `${num(v, 2)}°` : len(v, 3))
/** A part as it is called: by its number, or counted. */
export const partName = (p) => (p.number ? t('No. {number}', { number: p.number }) : t('Part {n}', { n: p.no }))
const valueOf = (d, x) => itemValue(d.kind, { kind: d.of, value: x.value, deviationMm: x.value, u: x.u, lower: d.lower, upper: d.upper, tolMm: d.upper })
const says = { in: () => t('within'), out: () => t('outside'), untold: () => t('cannot be told') }

/** Where each part and each value is in a dimension's chart: { x, y, xs }. */
export function placesIn(d, values = d.values.slice(-DRAWN)) {
  const all = [d.lower, d.upper, ...values.flatMap((v) => [v.value - (v.u ?? 0), v.value + (v.u ?? 0)])].filter(Number.isFinite)
  let [low, high] = [Math.min(...all), Math.max(...all)]
  const room = (high - low || Math.abs(high) * 1e-3 || 1) * 0.08
  low -= room
  high += room
  const wide = W - EDGE.left - EDGE.right
  // Few parts stand as close as many would, not strewn across.
  const step = Math.min(24, wide / Math.max(1, values.length))
  return { y: (v) => EDGE.top + ((high - v) / (high - low)) * (H - EDGE.top - EDGE.bottom), xs: values.map((_, i) => EDGE.left + step * (i + 0.5)) }
}

const fix = (v) => v.toFixed(1)
/** One part's mark: a dot within, a ring where it cannot be told, a diamond outside. */
const markOf = (x, y, verdict) => (verdict === 'out' ? `<path class="out" d="M${fix(x)} ${fix(y - 6)}l6 6-6 6-6-6z"/>` : `<circle class="${verdict === 'untold' ? 'untold' : 'in'}" cx="${fix(x)}" cy="${fix(y)}" r="4"/>`)

function drawing(d) {
  const values = d.values.slice(-DRAWN)
  const { y, xs } = placesIn(d, values)
  const at = values.map((v, i) => [xs[i], y(v.value)])
  const limit = (v, name) => (Number.isFinite(v) ? `<line class="limit" x1="${EDGE.left}" x2="${W - EDGE.right}" y1="${fix(y(v))}" y2="${fix(y(v))}"/><text x="${EDGE.left - 6}" y="${fix(y(v) + 4)}" text-anchor="end"><title>${esc(name)}</title>${esc(textOf(d, v))}</text>` : '')
  return `<svg viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="${esc(t('{name}, part by part: {n} values, the last {value}', { name: d.name, n: d.values.length, value: valueOf(d, values.at(-1)).value }))}">
    ${limit(d.upper, t('upper limit'))}${limit(d.lower, t('lower limit'))}
    <polyline points="${at.map(([a, b]) => `${fix(a)},${fix(b)}`).join(' ')}"/>
    <line class="here" y1="${EDGE.top}" y2="${H - EDGE.bottom}" hidden/>
    ${at.map(([a, b], i) => markOf(a, b, values[i].verdict)).join('')}
    ${values.map((v, i) => (v.u ? `<line class="own ${v.verdict}" x1="${fix(xs[i])}" x2="${fix(xs[i])}" y1="${fix(y(v.value + v.u))}" y2="${fix(y(v.value - v.u))}"/>` : '')).join('')}
    <text x="${fix(xs[0] - 4)}" y="${H - 4}">${values[0].no}</text>${values.length > 2 ? `<text x="${fix(xs.at(-1) + 4)}" y="${H - 4}" text-anchor="end">${values.at(-1).no}</text>` : ''}
  </svg>`
}

/** A drift in words. */
export function driftWords(d) {
  const { towards, perPart, over, from, to } = d.drift
  const way = towards === 'upper' ? t('{name} is drifting towards its upper limit', { name: d.name }) : t('{name} is drifting towards its lower limit', { name: d.name })
  const by = d.of === 'angle' ? `${num(Math.abs(perPart), 3)}°` : tu('{v} mm', { v: len(Math.abs(perPart), 4) })
  const when = to <= 1 ? t('the next part may no longer pass') : t('at that rate a part can no longer be told to pass in {from} to {to} parts', { from, to })
  return `${way}: ${t('{by} a part over the last {n}; {when}.', { by, n: over, when })}`
}

/** Cp and Cpk in words, with their own ±, or why there are none. */
export function capabilityWords(d, enough) {
  const n = d.values.length
  const k = d.capability
  if (n < enough) return t('Cp and Cpk from {enough} parts on: {n} so far.', { enough, n })
  if (!k) return t('Cp and Cpk cannot be told: its values have no scatter, or no ± of their own.')
  const figure = (v, u) => `${num(v, 2)} ± ${num(u, 2)}`
  const verdict = { in: t('both at least {asked}: capable', { asked: num(k.asked, 2) }), out: t('not both at least {asked}: not capable', { asked: num(k.asked, 2) }), untold: t('whether both are {asked} or more cannot be told from {n} parts', { asked: num(k.asked, 2), n }) }[k.verdict]
  return `${k.cp === null ? '' : `Cp ${figure(k.cp, k.cpU)}, `}Cpk ${figure(k.cpk, k.cpkU)}, Ppk ${figure(k.ppk, k.ppkU)}; ${verdict}.`
}

const figure = (d, enough, i) => {
  const last = d.values.at(-1)
  const less = [d.others ? tn(d.others, '{n} part measured to other limits, datums or CAD part is left out', '{n} parts measured to other limits, datums or CAD part are left out') : '', d.unread ? tn(d.unread, '{n} part had too little scan there', '{n} parts had too little scan there') : '', d.values.length > DRAWN ? t('the last {n} are drawn', { n: DRAWN }) : ''].filter(Boolean)
  return `<figure data-chart="${i}">
    <figcaption><b>${esc(d.name)}</b> <span class="dim small">${esc(valueOf(d, last ?? { value: null }).limits)}</span>${last ? `<span class="mp-last">${esc(valueOf(d, last).value)}</span>` : ''}</figcaption>
    ${d.drift ? `<p class="n-warn small"><span aria-hidden="true">⚠</span> ${esc(driftWords(d))}</p>` : ''}
    ${last ? drawing(d) : ''}
    <p class="dim small">${esc(capabilityWords(d, enough))}${less.length ? ` ${esc(`${less.join('; ')}.`)}` : ''}</p>
  </figure>`
}

/** The charts put in box; open(job) shows a part. */
export function drawCharts(box, charts, { open }) {
  const some = charts.dimensions.filter((d) => d.values.length || d.others || d.unread)
  box.hidden = !some.length || charts.parts.length < 2
  if (box.hidden) {
    box.innerHTML = ''
    return
  }
  const key = (cls, text) => `<span><svg viewBox="0 0 16 16" aria-hidden="true">${cls === 'limit' ? '<line class="limit" x1="0" x2="16" y1="8" y2="8"/>' : markOf(8, 8, cls)}</svg>${esc(text)}</span>`
  box.innerHTML = `<p class="mp-key dim small">${key('in', t('within'))}${key('untold', t('cannot be told'))}${key('out', t('outside'))}${key('limit', t('limit'))}<span>${esc(t('the line through a mark is its own ±'))}</span></p>${some.map((d, i) => figure(d, charts.enough, i)).join('')}<div class="mp-tip" role="status" hidden></div>`
  const tip = box.querySelector('.mp-tip')
  for (const fig of box.querySelectorAll('figure')) {
    const svg = fig.querySelector('svg')
    if (!svg) continue
    const d = some[Number(fig.dataset.chart)]
    const values = d.values.slice(-DRAWN)
    const { xs } = placesIn(d, values)
    const here = svg.querySelector('.here')
    let now = null
    const show = (i) => {
      now = i
      here.toggleAttribute('hidden', i === null)
      tip.hidden = i === null
      if (i === null) return
      for (const a of ['x1', 'x2']) here.setAttribute(a, xs[i])
      const v = values[i]
      const part = charts.parts[v.no - 1]
      tip.innerHTML = `<b>${esc(valueOf(d, v).value)}</b> ${esc(says[v.verdict]?.() ?? '')}<br><span class="dim">${esc([partName(part), part.scan].join(' · '))}</span>`
      const s = svg.getBoundingClientRect()
      const b = box.getBoundingClientRect()
      const x = s.left - b.left + (xs[i] / W) * s.width
      tip.style.top = `${s.top - b.top + 4}px`
      tip.style.left = `${Math.max(0, Math.min(b.width - tip.offsetWidth, x + (xs[i] > W / 2 ? -tip.offsetWidth - 10 : 10)))}px`
    }
    svg.onpointermove = (e) => {
      const r = svg.getBoundingClientRect()
      const x = ((e.clientX - r.left) / r.width) * W
      show(xs.reduce((best, at, i) => (Math.abs(at - x) < Math.abs(xs[best] - x) ? i : best), 0))
    }
    svg.onpointerleave = () => document.activeElement !== svg && show(null)
    svg.onblur = () => show(null)
    svg.onfocus = () => show(now ?? xs.length - 1)
    const go = () => now !== null && open(charts.parts[values[now].no - 1].job)
    svg.onclick = go
    svg.onkeydown = (e) => {
      const to = { ArrowLeft: (now ?? xs.length) - 1, ArrowRight: (now ?? -1) + 1, Home: 0, End: xs.length - 1 }[e.key]
      if (to !== undefined) show(Math.max(0, Math.min(xs.length - 1, to)))
      else if (e.key === 'Enter') go()
      else return
      e.preventDefault()
    }
  }
}
