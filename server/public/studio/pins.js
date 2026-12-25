// SPDX-License-Identifier: AGPL-3.0-only
// Readings pinned in Studio (PARITY.md X31; server readings.js): each a tag in
// the view with a line to what it measures, and a row under Objects. They are
// read again on each new shape of the part, so a tag follows a change.
// measure.js, the box, shows the one it is making the same way.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { len, lenText } from '../lengths.js'
import { beforeWords, pairWords, valueWords, whyWords } from '../readingwords.js'
import { ask, fail } from '../ui.js'
import { api } from './api.js'
import { emit, on, session, taken } from './session.js'
import { make, popMenu } from './shell-ui.js'
import { offBy } from './trustwords.js'
import { viewer } from './view.js'

/** How far a tag stands off the middle of its line, px: up and to the right, clear of what it says. */
const OFF = [34, -38]
const now = { list: [], hidden: new Set(), all: true, trying: null, asked: 0, busy: false }

export const pins = () => now.list
/** A value with its unit, as every reading is written: "28.020 mm", "90.00°". */
export const valueText = (v, unit) => (typeof v !== 'number' ? '—' : unit === '°' ? `${num(v, 2)}°` : lenText(v, 3))
export const offText = (v) => (v.u ? offBy(v.u, v.unit) : '')
/** The value a tag says: the first of them, on the part where it is there. */
const lead = (r) => r.values[0] ?? null
const short = (v, unit) => (unit === '°' ? `${num(v, 2)}°` : len(v, 3))

/** What the server answers, taken in. */
function take({ pinned, state }) {
  now.list = pinned
  if (state) taken(state)
  lay()
  emit('pins')
}
/** One pinned, renamed ({ name: { id, name } }) or let go ({ drop: id }). pin: { a, b, anchor, name }. */
export async function change(body) {
  take(await api('studio/readings', { body: { ...body, seq: session.shape?.seq ?? null } }))
}
/** Read again, for the part or the scan is another. The later asking counts. */
async function again() {
  const mine = ++now.asked
  try {
    const got = await api('studio/readings', { body: {} })
    if (mine === now.asked && !session.ended) take(got)
  } catch (err) {
    // The next shape asks again; a session that is over says so itself.
    if (err.code !== 'ended') console.warn(err)
  }
}

/** The reading a box is making, shown beside those pinned; null for none. */
export function tryReading(reading) {
  now.trying = reading && { id: 'now', name: '', ...reading }
  lay()
}

// ---- in the view

let layer = null
let lines = null
const SVG = 'http://www.w3.org/2000/svg'
const seen = () => [...(now.all ? now.list.filter((r) => !now.hidden.has(r.id)) : []), ...(now.trying ? [now.trying] : [])].filter((r) => r.feet?.length && r.values.length)
const tags = new Map()

/** The tags and lines made for what is there to be shown; placed at every drawing of the view. */
function lay() {
  if (!layer) return
  layer.querySelectorAll('.pin-tag').forEach((el) => el.remove())
  lines.replaceChildren()
  tags.clear()
  for (const r of seen()) {
    const v = lead(r)
    const both = typeof v.part === 'number' && typeof v.scan === 'number'
    const el = make('button', { class: `pin-tag${r.id === 'now' ? ' trying' : ''}`, title: [r.name, pairWords(r, t), ...r.values.map((x) => `${valueWords(x, r, t)}: ${t('part {part}, scan {scan}', { part: valueText(x.part, x.unit), scan: `${valueText(x.scan, x.unit)} ${offText(x)}`.trim() })}`), r.values.some((x) => x.before) ? beforeWords(t) : ''].filter(Boolean).join('\n') }, make('b', { text: `${r.name ? `${r.name}  ` : ''}${v.what === 'diameter' ? 'Ø ' : ''}${short(both || typeof v.part === 'number' ? v.part : v.scan, v.unit)}` }), both ? make('span', { text: `${t('scan')} ${short(v.scan, v.unit)}${v.u ? ` ${offBy(v.u, v.unit === '°' ? '°' : '')}` : ''}` }) : v.u ? make('span', { text: offBy(v.u, v.unit === '°' ? '°' : '') }) : null)
    el.onclick = (e) => r.id !== 'now' && pinMenu(r, { x: e.clientX, y: e.clientY })
    const line = document.createElementNS(SVG, 'path')
    lines.append(line)
    layer.append(el)
    tags.set(r.id, { r, el, line })
  }
  viewer()?.draw()
}
function place() {
  const stage = viewer()
  if (!layer || !stage || !tags.size) return
  const box = layer.getBoundingClientRect()
  const taken = []
  for (const { r, el, line } of tags.values()) {
    const at = r.feet.map((p) => stage.onPage(p)).map(([x, y]) => [x - box.left, y - box.top])
    const mid = [0, 1].map((k) => at.reduce((s, p) => s + p[k], 0) / at.length)
    const to = [mid[0] + OFF[0], mid[1] + OFF[1]]
    // Clear of those placed before it.
    const [w, h] = (tags.get(r.id).size ??= [el.offsetWidth, el.offsetHeight])
    for (let hit; (hit = taken.find((q) => to[0] < q[0] + q[2] && q[0] < to[0] + w && to[1] > q[1] - q[3] && q[1] > to[1] - h)); ) to[1] = hit[1] - hit[3] - 4
    const gone = mid.some((v) => !Number.isFinite(v)) || mid[0] < 0 || mid[1] < 0 || mid[0] > box.width || mid[1] > box.height
    if (!gone) taken.push([...to, w, h])
    el.hidden = gone
    line.setAttribute('d', gone ? '' : `${at.length > 1 ? `M${at[0].join()}L${at[1].join()}` : ''}M${mid.join()}L${to.join()}${at.map(([x, y]) => `M${x - 3},${y}a3,3 0 1,0 6,0a3,3 0 1,0 -6,0`).join('')}`)
    el.style.transform = `translate(${Math.round(to[0])}px, ${Math.round(to[1])}px) translateY(-100%)`
  }
}

// ---- under Objects

function pinMenu(r, at) {
  const off = session.ended ? t('The session is over.') : null
  popMenu(at, [
    { label: t('Rename'), icon: 'rename', off, run: async () => {
      const name = (await ask(t('Another name for {name}:', { name: r.name }), { input: r.name, ok: t('Rename') }))?.trim()
      if (name && name !== r.name) await change({ name: { id: r.id, name } }).catch(fail)
    } },
    { label: now.hidden.has(r.id) ? t('Show') : t('Hide'), icon: now.hidden.has(r.id) ? 'eye' : 'eyeOff', run: () => show({ [r.id]: now.hidden.has(r.id) }) },
    { label: t('Delete'), icon: 'delete', danger: true, off, run: () => change({ drop: r.id }).catch(fail) },
  ], { label: r.name })
}
/** Tags shown or not: { [id]: true | false }, or all of them. */
function show(by) {
  if (typeof by === 'boolean') {
    now.all = by
    if (by) now.hidden.clear()
  } else {
    // One ticked while all are off: that one alone.
    if (!now.all && Object.values(by).some(Boolean)) now.list.forEach((r) => now.hidden.add(r.id)), (now.all = true)
    for (const [id, yes] of Object.entries(by)) yes ? now.hidden.delete(Number(id)) : now.hidden.add(Number(id))
  }
  lay()
  emit('pins')
}
/** The group of them for Objects (objects.js group), its rows drawn by row; null with none pinned. */
export function pinGroup(row) {
  if (!now.list.length) return null
  const on = now.all ? now.list.filter((r) => !now.hidden.has(r.id)).length : 0
  const rows = now.list.map((r) => {
    const v = lead(r)
    const said = r.gone ? t('gone') : !v ? '—' : `${v.what === 'diameter' ? 'Ø ' : ''}${short(v.part ?? v.scan, v.unit)}`
    return row({ key: `m${r.id}`, name: r.name, icon: 'probe', note: said, title: [pairWords(r, t), r.gone ? t('What it was measured on is no longer on the part.') : '', ...r.values.map((x) => (x.before ? beforeWords(t) : whyWords(x.why, t)))].filter((x, i, all) => x && all.indexOf(x) === i).join('\n'), shown: now.all && !now.hidden.has(r.id), tick: (yes) => show({ [r.id]: yes }), menu: (at) => pinMenu(r, at) })
  })
  return { key: 'pins', name: t('Readings'), rows, shown: on > 0, some: on > 0 && on < rows.length, tick: (yes) => show(yes), none: '' }
}

export function initPins(view) {
  lines = document.createElementNS(SVG, 'svg')
  lines.setAttribute('aria-hidden', 'true')
  layer = make('div', { class: 'st-pins', id: 'st-pins' })
  layer.append(lines)
  view.insertBefore(layer, view.querySelector('#st-toolbox'))
  viewer()?.whenDrawn(place)
  let first = true
  on('opened', () => (Object.assign(now, { list: [], trying: null }), (first = true)))
  on('shape', () => {
    if (first || now.list.length) again()
    first = false
  })
  on('laid', () => now.list.length && !session.busy && again())
}
