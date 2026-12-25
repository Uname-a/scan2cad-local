// SPDX-License-Identifier: AGPL-3.0-only
// "Measure" in Studio (PARITY.md X31): any two things clicked — a face, an
// edge, a corner, a reference element, a point of the scan — and what lies
// between them, on the part and on the scan side by side; one thing alone gives
// its own size. "Pin it" keeps the reading (pins.js).

import { t } from '../i18n.js'
import { thingWords, valueWords, whyWords } from '../readingwords.js'
import { api } from './api.js'
import { on, session } from './session.js'
import { make } from './shell-ui.js'
import { change, offText, tryReading, valueText } from './pins.js'
import { endPick, pick, picked, pickedAll } from './view.js'

/** What was picked as the server takes it (readings.js checkPick). */
export function toPick(p) {
  if (p?.type === 'face') return Number.isInteger(p.face) ? { what: 'face', face: p.face, at: p.at } : null
  if (p?.type === 'edge') return { what: 'edge', near: p.near, faces: p.open === undefined ? p.faces : null }
  if (p?.type === 'point') return { what: 'point', at: p.point, on: p.on }
  return p?.type === 'element' ? { what: 'element', id: p.id } : null
}
/** The first two things picked before the box opened that can be measured. */
export function chosen() {
  const p = picked()
  const all = p?.type === 'element' ? (p.ids ?? [p.id]).map((id) => ({ type: 'element', id })) : pickedAll().map((x) => ({ type: p.type, ...x }))
  return all.map(toPick).filter(Boolean).slice(0, 2)
}

/** The box's form (toolbox.js OWN). */
export function measureForm(el, host) {
  const now = { of: [null, null], reading: null, turn: 0, gone: false, asking: -1 }
  const names = [make('span', { class: 'ms-name' }), make('span', { class: 'ms-name' })]
  const again = [0, 1].map((i) => make('button', { class: 'small', click: () => (now.asking === i ? endPick(null) : take(i)) }))
  const anchor = make('select', { id: 'ms-anchor' }, make('option', { value: 'centre', text: t('Middle') }), make('option', { value: 'near', text: t('Near side') }), make('option', { value: 'far', text: t('Far side') }))
  anchor.onchange = () => read()
  const sides = make('div', { class: 'cut-line', hidden: true }, make('label', { for: 'ms-anchor', text: t('Of what is round, its') }), anchor)
  const table = make('table', { class: 'ms-table', hidden: true })
  const said = make('p', { class: 'cut-said dim', role: 'status' })
  const name = make('input', { id: 'ms-name', type: 'text', maxlength: '60', placeholder: t('as numbered'), autocomplete: 'off' })
  const line = make('div', { class: 'cut-line', hidden: true }, make('label', { for: 'ms-name', text: t('Name') }), name)
  el.append(make('div', { class: 'cut-form' }, ...[0, 1].map((i) => make('div', { class: 'cut-line ms-of' }, make('span', { class: 'dim', text: i ? t('to') : t('From') }), names[i], again[i])), sides, table, said, line))

  function draw() {
    const r = now.reading
    ;[0, 1].forEach((i) => {
      const x = r?.[i ? 'b' : 'a']
      names[i].textContent = now.asking === i ? t('click it in the view…') : now.of[i] ? (x ? thingWords(x, t) : '…') : t('nothing yet')
      again[i].textContent = now.asking === i ? t('Stop') : now.of[i] ? t('Another') : t('Pick')
      again[i].disabled = i === 1 && !now.of[0]
    })
    const rows = r?.values ?? []
    sides.hidden = !rows.some((v) => v.what === 'distance') || !rows.some((v) => v.what === 'diameter')
    table.hidden = !rows.length
    line.hidden = !rows.length
    table.replaceChildren(
      make('thead', {}, make('tr', {}, make('th'), make('th', { text: t('Part') }), make('th', { text: t('Scan') }))),
      make('tbody', {}, ...rows.map((v) => make('tr', {}, make('th', { scope: 'row', text: valueWords(v, r, t) }), make('td', { text: valueText(v.part, v.unit) }), make('td', { title: whyWords(v.why, t) || null }, valueText(v.scan, v.unit), v.u ? make('span', { class: 'dim', text: ` ${offText(v)}` }) : null)))),
    )
    const why = rows.map((v) => whyWords(v.why, t)).find(Boolean)
    said.textContent = !r ? '' : r.gone ? t('What it was measured on is no longer on the part.') : !rows.length ? (now.of[1] ? t('These two cross: there is no distance between them, and no angle.') : t('This has no size of its own: pick a second thing.')) : r.unseen ? t('The scan has no value here: one of them is not a face, an edge or a corner that the scan’s own points lie on.') : (why ?? '')
  }

  /** What stands picked, read. A later asking overtakes it. */
  async function read() {
    const mine = ++now.turn
    const [a, b] = now.of
    now.reading = null
    host.say('')
    if (a) {
      draw()
      try {
        const got = await api('studio/readings', { body: { read: { a, b, anchor: anchor.value }, seq: session.shape?.seq ?? null } })
        if (now.gone || mine !== now.turn) return
        now.reading = got.reading
      } catch (err) {
        if (now.gone || mine !== now.turn) return
        host.say(err.message, { bad: true })
      }
    }
    tryReading(now.reading)
    draw()
    host.sync()
  }
  /** One of the two asked for; then the other, where it is not there yet. */
  async function take(i) {
    now.asking = i
    draw()
    const p = await pick('any', { hint: i ? t('Click the second thing: a face, an edge, a corner, a reference element') : t('Click what to measure: a face, an edge, a corner, a reference element') })
    // Another asking took this one's place.
    if (now.gone || now.asking !== i) return
    now.asking = -1
    host.picked()
    const got = toPick(p)
    if (got) {
      now.of[i] = got
      read()
      if (!i && !now.of[1]) return take(1)
    }
    draw()
  }

  now.of = [...(host.preset?.of ?? []), null, null].slice(0, 2)
  const off = on('shape', () => {
    // A face's number is of the shape it was picked on.
    if (!now.of.some((x) => ['face', 'edge'].includes(x?.what))) return void read()
    now.of = [null, null]
    now.reading = null
    tryReading(null)
    draw()
    host.sync()
  })
  read()
  draw()
  return {
    ready: () => Boolean(now.reading?.values.length),
    enter() {},
    async make() {
      const [a, b] = now.of
      await change({ pin: { a, b, anchor: anchor.value, name: name.value } })
      return { ok: true, json: null }
    },
    focus() {
      el.closest('.tbox')?.querySelector('.tb-foot button')?.focus({ preventScroll: true })
      const next = now.of.indexOf(null)
      if (next >= 0) take(next)
    },
    dispose() {
      now.gone = true
      off()
      endPick(null)
      tryReading(null)
    },
  }
}
